import { AsyncLocalStorage, AsyncResource } from "node:async_hooks";
import type { Readable } from "node:stream";
import { logger } from "firebase-functions/logger";
import type { App, H3Event } from "h3";
import { withoutTypedText } from "../../shared/sentry";

// Firestore access used to be logged by hand, from the two helpers in
// server/utils/fetch.ts. Every endpoint written since then talks to the SDK
// directly, so most of the reads the bill is made of were invisible. Rather
// than adding a call to every one of them - and to every one written after
// this - the operations are counted where they all end up: on the SDK's own
// methods.
//
// The choke points, from @google-cloud/firestore's internals:
//
//   Query.get                 collection().get(), any where()/limit() query,
//                             and collection group queries
//   Query.stream              the same queries, a document at a time
//   Firestore.getAll          db.getAll(), and DocumentReference.get(), which
//                             is implemented in terms of it
//   AggregateQuery.get        the .count().get() calls
//   Transaction.get/getAll    transactional reads, which take their own path
//                             and reach none of the above
//   WriteBatch._commit        every write there is: batch.commit(), the
//                             doc.set/update/delete/create helpers (each
//                             builds a one-op batch), Transaction.commit() and
//                             each batch a BulkWriter sends
//
// Every prototype is reached through a live Firestore instance rather than
// through the classes firebase-admin exports. The exports are re-exported
// twice over before they arrive, and a bundler that resolves them through the
// ESM shim hands back undefined for each one - which would leave the patch
// silently doing nothing, the exact failure this code exists to end.
//
// Not covered: onSnapshot, listDocuments and listCollections, which nothing on
// the server uses.
//
// scripts/check-firestore-logging.ts exercises all of it against the emulator.

const INSTRUMENTED = Symbol.for("koryta.firestore.instrumented");

type Kind = "read" | "write";

interface OpLog {
  /** Which SDK entry point ran - "query.get", "doc.get", "batch.commit", ... */
  func: string;
  kind: Kind;
  /** "koryta-pl", or "agent-tasks" (`OPS_DATABASE`). */
  database?: string;
  collection: string;
  /** Documents the operation handed back (read) or wrote. */
  size: number;
  /**
   * Reads Firestore charges for, where that differs from `size`: a query with
   * an offset is billed for the documents it skips as well as the ones it
   * returns, a query that finds nothing for one read, and an aggregation per
   * 1000 index entries scanned.
   */
  billed: number;
  args?: string;
  limit?: number;
  offset?: number;
  /** Documents an aggregation matched, as opposed to the reads it cost. */
  matched?: number;
  collectionGroup?: boolean;
  durationMs: number;
}

/** The parts of the SDK internals this file reads. None of them are public. */
interface QueryOptions {
  collectionId?: string;
  allDescendants?: boolean;
  filters?: InternalFilter[];
  limit?: number;
  offset?: number;
}

interface InternalFilter {
  field?: { segments?: string[] };
  filters?: InternalFilter[];
}

type AnyMethod = (...args: unknown[]) => unknown;
type Proto = Record<string, AnyMethod> & { [INSTRUMENTED]?: boolean };

interface DocRefLike {
  path: string;
  parent: { id: string };
}

function filterFields(
  filters: InternalFilter[] | undefined,
  out: string[] = [],
): string[] {
  for (const filter of filters ?? []) {
    if (filter.filters) filterFields(filter.filters, out);
    else if (filter.field?.segments) out.push(filter.field.segments.join("."));
  }
  return out;
}

/** The database a query, a document reference or a batch belongs to. */
function databaseOf(owner: unknown) {
  return (owner as { _firestore?: { databaseId?: string } } | undefined)
    ?._firestore?.databaseId;
}

/** Field names and bounds, so a route's queries can be told apart. No values. */
function describeQuery(query: unknown) {
  const options = ((query as { _queryOptions?: QueryOptions } | undefined)
    ?._queryOptions ?? {}) as QueryOptions;
  const fields = Array.from(new Set(filterFields(options.filters)));
  return {
    database: databaseOf(query),
    collection: options.collectionId ?? "unknown",
    collectionGroup: options.allDescendants || undefined,
    args: fields.join(",") || undefined,
    limit: options.limit,
    offset: options.offset,
  };
}

/** `billed` of a query that handed back `size` documents. */
function billedReads(size: number, offset = 0) {
  return Math.max(1, size + offset);
}

/** Whose a request is, in its query: the author a list is filtered by, the
 * reader an unsubscribe link is for, and the token in that link. */
const WHOSE = /([?&](?:author|excludeAuthor|u|t)=)[^&]+/g;

function getEventSafe() {
  try {
    const event = useEvent();
    const route = event.context.matchedRoute?.path;
    // As it came in: h3 decodes `event.path`, where a space that was typed looks
    // like the end of it.
    const address = event.node.req.originalUrl || event.path;
    const result = {
      // What a reader searched for is not the log's to keep, nor who they are.
      path: (withoutTypedText("path", address) as string).replace(
        WHOSE,
        "$1[Filtered]",
      ),
      route,
      // The label of FirestoreReadSize, a metric made of these lines in the
      // console. Each value is a series of its own, paid for past 150 MiB a
      // month: the route alone, never a query or the address of a page.
      eventPath: route,
    };
    if (result.path && result.route) {
      const queryStr = result.path.split("?", 2)[1];
      if (queryStr) {
        let safeQueryStr = queryStr;
        const paramsToSanitize = ["place", "center", "nodeId", "teryt", "id"];
        for (const param of paramsToSanitize) {
          const regex = new RegExp(`(^|&)(${param}=)[^&]*`, "g");
          safeQueryStr = safeQueryStr.replace(regex, "$1$2id");
        }
        result.route = result.route + "?" + safeQueryStr;
      }
    }
    return result;
  } catch {
    return undefined;
  }
}

/** The request that came in, where `useEvent` has the innermost one: a page
 * being drawn asks /api in process, and its reads would name only that. */
interface OuterRequest {
  /** Its address without the query: of the page, or of the route where the
   * browser asked the API itself. With the time it finds the request in App
   * Hosting's log. */
  page: string;
  /** Whether it brought a sign-in token, good or not. Never whose. Browsers
   * send it to the API alone, so no page is drawn with one. */
  signedIn: boolean;
}

const outerRequest = new AsyncLocalStorage<OuterRequest>();

/** Has every line name the request that came in. Call it once, on the app that
 * answers them. */
export function keepOuterRequest(h3App: App) {
  const { handler, options } = h3App;
  const { onError } = options;
  const within = <T>({ node: { req }, path }: H3Event, answer: () => T) => {
    if (outerRequest.getStore()) return answer();
    return outerRequest.run(
      {
        // h3 takes an encoded question mark for one.
        page: (req.originalUrl || path).split(/\?|%3F/i, 1)[0]!,
        signedIn: !!req.headers.authorization?.startsWith("Bearer "),
      },
      answer,
    );
  };
  h3App.handler = (event) => within(event, () => handler(event));
  // Called once the handler is done, and the error page is drawn from there.
  options.onError = (error, event) =>
    within(event, () => onError?.(error, event));
}

function emit(entry: OpLog) {
  try {
    const event = getEventSafe();
    const label = entry.kind === "read" ? "Firestore Read" : "Firestore Write";
    const where = entry.args
      ? `${entry.collection} ${entry.args}`
      : entry.collection;
    logger.info(
      `[${label}][${entry.func}(${where})] ${entry.size} docs, triggered by: ${event?.path ?? "unknown path"}`,
      { ...entry, ...event, ...outerRequest.getStore() },
    );
  } catch {
    // Never let accounting break the request it is accounting for.
  }
}

/** Emits one line per collection touched, so `size` stays summable. */
function emitByCollection(
  base: Omit<OpLog, "collection" | "size" | "billed">,
  counts: Map<string, number>,
) {
  for (const [collection, size] of counts) {
    emit({ ...base, collection, size, billed: size });
  }
}

function timer() {
  const started = Date.now();
  return () => Date.now() - started;
}

/** Replaces `proto[name]`, once, with a version that logs what it returned. */
function patch(
  proto: Proto | undefined,
  name: string,
  wrap: (original: AnyMethod) => AnyMethod,
): boolean {
  if (typeof proto?.[name] !== "function") return false;
  const original = proto[name]!;
  if ((original as { [INSTRUMENTED]?: boolean })[INSTRUMENTED]) return true;
  const replacement = wrap(original);
  (replacement as { [INSTRUMENTED]?: boolean })[INSTRUMENTED] = true;
  proto[name] = replacement as AnyMethod;
  return true;
}

function countByCollection(refs: DocRefLike[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const ref of refs) {
    counts.set(ref.parent.id, (counts.get(ref.parent.id) ?? 0) + 1);
  }
  return counts;
}

/**
 * Patches the Firestore SDK so every read and write is logged with the route
 * that caused it, and after `keepOuterRequest` with the page. Safe to call more
 * than once. Returns the names of the methods it took over, so the caller can
 * see the patch land - or not.
 */
export function instrumentFirestore(db: FirebaseFirestore.Firestore): string[] {
  const globals = globalThis as { [INSTRUMENTED]?: boolean };
  if (globals[INSTRUMENTED]) return [];
  if (process.env.KORYTA_FIRESTORE_LOGGING === "off") return [];
  globals[INSTRUMENTED] = true;

  // A collection that is never read or written; it exists only as a handle on
  // the prototypes.
  const sample = db.collection("__instrumentation__");
  const docProto = Object.getPrototypeOf(sample.doc("_")) as object;
  const isDocRef = (value: unknown): value is DocRefLike =>
    value != null && Object.prototype.isPrototypeOf.call(docProto, value);

  const firestoreProto = Object.getPrototypeOf(db) as Proto;
  // CollectionReference extends Query, so Query.prototype is one link further.
  const queryProto = Object.getPrototypeOf(
    Object.getPrototypeOf(sample),
  ) as Proto;
  const aggregateProto = Object.getPrototypeOf(sample.count()) as Proto;
  const batchProto = Object.getPrototypeOf(db.batch()) as Proto;

  const patched: string[] = [];
  const record = (name: string, ok: boolean) => {
    if (ok) patched.push(name);
  };

  record(
    "query.get",
    patch(
      queryProto,
      "get",
      (original) =>
        function (this: unknown, ...args: unknown[]) {
          const elapsed = timer();
          return (original.apply(this, args) as Promise<{ size: number }>).then(
            (snapshot) => {
              const described = describeQuery(this);
              emit({
                func: "query.get",
                kind: "read",
                size: snapshot.size,
                billed: billedReads(snapshot.size, described.offset),
                durationMs: elapsed(),
                ...described,
              });
              return snapshot;
            },
          );
        },
    ),
  );

  record(
    "query.stream",
    patch(
      queryProto,
      "stream",
      (original) =>
        function (this: unknown, ...args: unknown[]) {
          const elapsed = timer();
          const stream = original.apply(this, args) as Readable;
          // Counted on the way into the stream. A "data" listener would count
          // too, and set the documents flowing before anybody reads them.
          let size = 0;
          const push = stream.push.bind(stream);
          stream.push = (doc: unknown, encoding) => {
            if (doc !== null) size++;
            return push(doc, encoding);
          };
          // "close" comes once, whether the stream was read to its end, broke
          // off or was left. Bound to the request that asked: by then another
          // may be running.
          stream.once(
            "close",
            AsyncResource.bind(() => {
              const described = describeQuery(this);
              emit({
                func: "query.stream",
                kind: "read",
                size,
                billed: billedReads(size, described.offset),
                durationMs: elapsed(),
                ...described,
              });
            }),
          );
          return stream;
        },
    ),
  );

  record(
    "aggregate.get",
    patch(
      aggregateProto,
      "get",
      (original) =>
        function (this: { query?: unknown }, ...args: unknown[]) {
          const elapsed = timer();
          return (
            original.apply(this, args) as Promise<{
              data: () => { count?: number };
            }>
          ).then((snapshot) => {
            const matched = snapshot.data().count;
            emit({
              func: "aggregate.get",
              kind: "read",
              size: 1,
              // An aggregation reads the index, not the documents: one read per
              // 1000 entries scanned, and never fewer than one.
              billed:
                typeof matched === "number"
                  ? Math.max(1, Math.ceil(matched / 1000))
                  : 1,
              matched,
              durationMs: elapsed(),
              ...describeQuery(this.query),
            });
            return snapshot;
          });
        },
    ),
  );

  // Covers db.getAll() and DocumentReference.get(), which is built on it.
  record(
    "firestore.getAll",
    patch(
      firestoreProto,
      "getAll",
      (original) =>
        function (this: unknown, ...args: unknown[]) {
          // A missing document is still a read, so what is counted is the
          // references asked for, not the snapshots that came back existing.
          const refs = args.filter(isDocRef);
          const elapsed = timer();
          return (original.apply(this, args) as Promise<unknown>).then(
            (snapshots) => {
              emitByCollection(
                {
                  func: refs.length === 1 ? "doc.get" : "getAll",
                  kind: "read",
                  database: databaseOf(refs[0]),
                  durationMs: elapsed(),
                },
                countByCollection(refs),
              );
              return snapshots;
            },
          );
        },
    ),
  );

  // Transactional reads bypass everything above, and Transaction is only
  // reachable once one is running - so patch its prototype off the first
  // transaction the app opens.
  record(
    "firestore.runTransaction",
    patch(
      firestoreProto,
      "runTransaction",
      (original) =>
        function (this: unknown, ...args: unknown[]) {
          const updateFunction = args[0] as (tx: unknown) => Promise<unknown>;
          const wrapped = (tx: unknown) => {
            instrumentTransaction(Object.getPrototypeOf(tx) as Proto, isDocRef);
            return updateFunction(tx);
          };
          return original.apply(this, [
            wrapped,
            ...args.slice(1),
          ]) as Promise<unknown>;
        },
    ),
  );

  // Every write in the SDK is a WriteBatch commit underneath - doc.set() and
  // friends each build a one-operation batch, and a transaction commits the
  // batch it has been accumulating. `_commit` is what both public paths call;
  // `commit` is the fallback if a future SDK drops the underscore method.
  const commitMethod =
    typeof batchProto._commit === "function" ? "_commit" : "commit";
  record(
    `batch.${commitMethod}`,
    patch(
      batchProto,
      commitMethod,
      (original) =>
        function (this: { _ops?: { docPath: string }[] }, ...args: unknown[]) {
          // _commit empties _ops once it has built the request, so read the
          // paths now rather than in the continuation.
          const counts = new Map<string, number>();
          for (const op of this._ops ?? []) {
            const segments = op.docPath.split("/");
            const collection = segments[segments.length - 2] ?? "unknown";
            counts.set(collection, (counts.get(collection) ?? 0) + 1);
          }
          const elapsed = timer();
          return (original.apply(this, args) as Promise<unknown>).then(
            (result) => {
              emitByCollection(
                {
                  func: "batch.commit",
                  kind: "write",
                  database: databaseOf(this),
                  durationMs: elapsed(),
                },
                counts,
              );
              return result;
            },
          );
        },
    ),
  );

  return patched;
}

function instrumentTransaction(
  proto: Proto,
  isDocRef: (value: unknown) => value is DocRefLike,
) {
  patch(
    proto,
    "get",
    (original) =>
      function (this: unknown, refOrQuery: unknown, ...rest: unknown[]) {
        const elapsed = timer();
        return (
          original.apply(this, [refOrQuery, ...rest] as unknown[]) as Promise<{
            size?: number;
          }>
        ).then((snapshot) => {
          const doc = isDocRef(refOrQuery) ? refOrQuery : undefined;
          // A query snapshot counts its documents; a document snapshot is one
          // read whether or not the document turned out to exist.
          const size = doc ? 1 : (snapshot.size ?? 1);
          emit({
            func: doc ? "tx.doc.get" : "tx.query.get",
            kind: "read",
            size,
            billed: billedReads(size),
            durationMs: elapsed(),
            ...(doc
              ? { database: databaseOf(doc), collection: doc.parent.id }
              : describeQuery(
                  (refOrQuery as { query?: unknown }).query ?? refOrQuery,
                )),
          });
          return snapshot;
        });
      },
  );

  patch(
    proto,
    "getAll",
    (original) =>
      function (this: unknown, ...args: unknown[]) {
        const refs = args.filter(isDocRef);
        const elapsed = timer();
        return (original.apply(this, args) as Promise<unknown>).then(
          (snapshots) => {
            emitByCollection(
              {
                func: "tx.getAll",
                kind: "read",
                database: databaseOf(refs[0]),
                durationMs: elapsed(),
              },
              countByCollection(refs),
            );
            return snapshots;
          },
        );
      },
  );
}
