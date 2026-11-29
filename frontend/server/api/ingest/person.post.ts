import { getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { logger } from "firebase-functions/logger";
import { getUser, requireDatascience } from "~~/server/utils/auth";
import {
  createRevisionTransaction,
  proposeRevisionTransaction,
  revisionChangesNothing,
  withoutInternalFields,
  type ProposalOutcome,
} from "~~/server/utils/revisions";
import {
  addsOnlyAnnotations,
  addsOnlyRecordedFacts,
  edgeDocumentId,
  edgeIdentity,
  edgeSemantics,
  enrichedEdge,
  findEdgeMatches,
  isDistrictOffice,
  isLocalOffice,
  isSameRun,
  misfiledRunOf,
  misfiledSejmikRunOf,
  preferredCopy,
  removedAsSomebodyElses,
  unnamedLocal,
  withRecordedFacts,
  type EdgeLike,
} from "~~/server/utils/edges";
import {
  approveWaitingEdge,
  edgeRevisions,
} from "~~/server/utils/edgePublication";
import { resolveMergedNode } from "~~/server/utils/merge";
import { lookupCompanyByKrs } from "~~/server/utils/companies";
import { electionPositions } from "~~/shared/misc";
import { partiesAfterImport } from "~~/shared/partyFloor";
import { mainPartyToLearn } from "~~/shared/mainParty";
import type {
  Edge,
  Article,
  Person,
  ElectionPosition,
  NodeType,
} from "~~/shared/model";
import { approvedRevisionId, pageIsPublic } from "~~/shared/model";
import { blogSlugOfUrl } from "~~/shared/blog";
import { registerEntry } from "~~/shared/identifiers";
import {
  learnsName,
  namesAgree,
  spacedSurname,
  withoutDiacritics,
} from "~~/shared/names";
import { indexedWords } from "~~/shared/search";
import {
  personRequestSchema,
  type DroppedChange,
  type EntityResult,
  type ElectionRequest,
  type EmploymentRequest,
  type PersonRequest,
  type UnplacedElection,
  type UnplacedEmployment,
} from "#shared/api";

export default defineEventHandler(async (event) => {
  const body: PersonRequest = await readValidatedBody(event, (body) =>
    personRequestSchema.parse(body),
  );
  const user = requireDatascience(await getUser(event));
  const db = getFirestore(getApp(), "koryta-pl");

  const batch = db.batch();
  const ctx = new Context(db, user, batch, body.autoapprove ?? false);

  /** What the request did to the person node itself. The edges are reported
   * per company and per election; this is the node. */
  let person: "created" | "updated" | "unchanged" = "unchanged";

  const companyIDs = await lookupCompanyIDs(ctx, body.companies);
  // A job is one relation, as a candidacy is (`createElection`): a company the
  // site has no page for is no reason to leave out the person, their other
  // jobs and their candidacies. It used to be - the whole payload was answered
  // with a 404 naming the missing companies, and nothing was written until the
  // uploader had created them and sent the person again. A company the
  // uploader could not create cost the person everything.
  const unplacedEmployments = body.companies.flatMap((employment, index) =>
    companyIDs[index] === undefined ? [unplacedEmployment(employment)] : [],
  );
  if (unplacedEmployments.length > 0 && !body.reportUnplacedEmployments) {
    // An uploader from before 2026-10-14 reads only this; see
    // `reportUnplacedEmployments`.
    const missingKRS = unplacedEmployments.map((job) => job.krs);
    console.info("[404] Missing companies:", missingKRS);
    setResponseStatus(
      event,
      404,
      `Missing companies: ${missingKRS.join(", ")}`,
    );
    return {
      message: `Missing companies: ${missingKRS.join(", ")}`,
      data: missingKRS,
    };
  }
  if (unplacedEmployments.length > 0) {
    console.info(
      `[ingest] ${body.name}: no company page for ` +
        `${[...new Set(unplacedEmployments.map((job) => job.krs))].join(", ")}; ` +
        `placing the rest`,
    );
  }

  try {
    // The document, not just its id: the update below needs the visibility
    // stored on it, and this query has already read it - asking again would be
    // a second read of every person in the payload.
    const personDoc = await lookupPersonDoc(ctx, body, companyIDs);
    let personId: string | undefined = personDoc?.id;
    if (!personId) {
      const personRef = db.collection("nodes").doc();
      personId = personRef.id;
      createRevisionTransaction(
        db,
        batch,
        user,
        personRef,
        createPerson(body),
        {
          automatic: true,
          approve: ctx.autoapprove,
          published: ctx.autoapprove,
        },
      );
      person = "created";
    } else {
      const personRef = db.collection("nodes").doc(personId);
      // The stored document, not just its visibility. A revision is written to
      // its target with `set` and states only the data, so every field the node
      // owns - whether it is published, the counters the listings filter on,
      // the votes - is deleted by an update that does not carry it back. Every
      // re-ingested person came off the site that way, and then out of every
      // listing, which is the one thing a scraper re-run must never do.
      const stored = personDoc?.data() ?? {};
      const published = pageIsPublic(stored);
      const revision = updatedPerson(stored, body, ctx.takenByJob);
      if (revision) {
        const options = {
          automatic: true,
          // A live page's node is a copy of an approved revision, so an update
          // to one has to be approved with it or the page would show data no
          // reviewer ever accepted.
          approve: ctx.autoapprove || published,
          stored,
        };
        // `updatedPerson` decides what the payload has to teach the node, and
        // this decides whether saying it would change the document at all - a
        // narrower question, and the one that governs whether a write is worth
        // making. Two answers rather than one because they are about different
        // things: the first is where `parties` become a union and a blank field
        // in the payload is not a deletion, the second covers the bookkeeping
        // the node owns and the write would restate.
        if (!revisionChangesNothing(personRef, revision, options)) {
          createRevisionTransaction(
            db,
            batch,
            user,
            personRef,
            revision,
            options,
          );
          person = "updated";
        }
      }
    }

    // Track results
    const articlesResult: EntityResult[] = [];
    const electionsResult: EntityResult[] = [];
    const unplacedElections: UnplacedElection[] = [];

    ctx.verifiedEmployments = await verifiedEmployments(
      ctx,
      personDoc,
      body,
      companyIDs,
    );

    // Only the rows whose company has a page, each with the id it was looked
    // up under - by its index, since the lookup answers one per row.
    const placeable = body.companies.flatMap((company, index) => {
      const companyID = companyIDs[index];
      return companyID === undefined ? [] : [{ company, companyID }];
    });
    const companiesResult: EntityResult[] = await Promise.all(
      placeable.map(async ({ company, companyID }) => {
        return await createEmployment(ctx, personId, company, companyID).catch(
          (e) => {
            console.error("Error creating employment", e);
            return {
              nodeId: companyID,
              krs: company.krs,
              created: false,
              edgeId: undefined,
            };
          },
        );
      }),
    );

    for (const article of assertArray(body.sources, "articles")) {
      // Our own post is no source, and a mention pointing at it would make
      // it a hub joining everyone it lists.
      if (blogSlugOfUrl(article)) {
        console.info(`Skipped blog post ${article} in sources of ${personId}`);
        continue;
      }
      articlesResult.push(await createArticle(ctx, personId, article));
    }
    const elections = assertArray(body.elections, "elections");
    for (const election of elections) {
      if (
        isLocalOffice(election.election_type) ||
        election.election_type === "Samorząd"
      ) {
        const year = String(election.election_year ?? "");
        ctx.localRunsByYear.set(year, (ctx.localRunsByYear.get(year) ?? 0) + 1);
      }
    }
    // The candidacies that say they were won are placed before the rest. A row
    // that says nothing about its result fits any stored copy, a won one
    // included, so placed first it could take the copy that is a won row's
    // own and leave that row to enrich or create another (`preferredCopy`).
    // Reported in the payload's order all the same.
    const outcomes: ElectionOutcome[] = [];
    for (const index of placingOrder(elections)) {
      const election = elections[index]!;
      // Per candidacy, the way the employments above are handled per company.
      // A payload is a person, not a transaction: whatever the site cannot
      // make sense of is one relation, and the rest of the person still goes
      // in. Everything dropped comes back in `unplacedElections`.
      outcomes[index] = await createElection(ctx, personId, election).catch(
        (e) => {
          console.error("Error creating candidacy", e);
          return { unplaced: unplaced(election, "rejected", false) };
        },
      );
    }
    for (const outcome of outcomes) {
      if ("placed" in outcome) {
        electionsResult.push(outcome.placed);
      } else {
        unplacedElections.push(outcome.unplaced);
      }
    }

    // Invalidate cache
    await useStorage("cache").clear("nitro:handlers");
    console.info(`Uploaded person ${body.name}`);
    return {
      personId,
      person,
      companies: companiesResult,
      articles: articlesResult,
      elections: electionsResult,
      // Omitted when there are none, so the ordinary response is unchanged.
      // A caller uploading a region wants the total rather than the list, but
      // the list is what makes a total worth anything: 300 candidacies from
      // the 1990s is the shape of the data, and 300 from 2024 is a bug.
      ...(unplacedElections.length > 0 ? { unplacedElections } : {}),
      // The same for the jobs: omitted when every company has a page. The
      // uploader creates the companies these name and sends the person again,
      // which places them.
      ...(unplacedEmployments.length > 0 ? { unplacedEmployments } : {}),
      // Also omitted when there are none, which is the usual case.
      ...(Object.keys(ctx.proposals).length > 0
        ? { proposals: ctx.proposals }
        : {}),
      // And again: what the payload said that the site kept its own value
      // over, for the uploader to log.
      ...(ctx.dropped.length > 0 ? { droppedChanges: ctx.dropped } : {}),
      status: "ok",
    };
  } finally {
    await batch.commit();
  }
});

// TODO get rid of this, just use zod,
function assertArray<T>(vs: T[] | undefined, field: string) {
  if (!vs) {
    return [];
  }
  if (!Array.isArray(vs)) {
    throw badRequest(`${field} must be an array`);
  }
  return vs;
}

function badRequest(message: string) {
  return createError({
    statusCode: 400,
    message: message,
  });
}

/** What to store for a person the database already has, or nothing to do.
 *
 * The edges of a re-ingested person were always updated; the person was not.
 * Everything on the node itself - the parties, the Wikipedia link, the
 * rejestr.io link - was written once when the node was created and never
 * again, so a pipeline that learns something new about one of the 6077 people
 * already stored had no way to say so.
 *
 * A payload carries only what the scrapers found, and a revision is written to
 * the node wholesale, so the new fields are layered over what is there rather
 * than replacing it - the same shape the company ingest uses. A field the
 * payload does not mention keeps its stored value; `parties` is a set union,
 * because two runs can each find a different half of somebody's career and
 * neither is a correction of the other.
 *
 * Returns undefined when the payload says nothing the node does not already
 * say, so an unchanged person does not accrue a revision per run.
 *
 * `storedDoc` is the document as the name lookup read it, rather than a fresh
 * read of it, and the fields a revision may not carry are dropped here - what
 * the node owns is carried through the write itself, not restated as data.
 */
function updatedPerson(
  storedDoc: Record<string, unknown>,
  body: PersonRequest,
  takenByJob: boolean,
): Record<string, unknown> | undefined {
  const stored = withoutInternalFields(storedDoc);
  const learned: Record<string, unknown> = {};

  // A name and one job say whose page it is, not whose runs PKW has under that
  // name. The runs wait for a reviewer, and the parties they name with them: an
  // approved run files its own (server/utils/pageParties.ts). The mark says so
  // to later nights, which find the page by the entry it learns here.
  const partiesByRuns =
    stored.partiesSource === "candidacies" ||
    (takenByJob && stored.partiesSource !== "manual");
  if (partiesByRuns) learned.partiesSource = "candidacies";

  // A set union, so the pipelines can only ever add a party they have found -
  // never silently drop one the register stopped listing. That also means they
  // cannot be allowed near a list somebody curated by hand: a union undoes a
  // removal on the very next run, which is how SLD came back onto a published
  // page an hour after a reviewer took it off. `partiesSource` is the same
  // marker `isPublicSource` is for a company, written by
  // `/api/revisions/create` when a person names a party or takes one off, not
  // for the untouched empty list the form sends.
  if (!partiesByRuns && stored.partiesSource !== "manual") {
    const storedParties = Array.isArray(stored.parties)
      ? (stored.parties as string[])
      : [];
    // By name with „Inne” last, the order the pipeline sends them in. A lone
    // „Inne” gives way to a party the payload names (`partiesAfterImport`).
    const parties = partiesAfterImport(storedParties, body.parties ?? []);
    const same =
      parties.length === storedParties.length &&
      parties.every((party) => storedParties.includes(party));
    if (!same) learned.parties = parties;
  }

  // The party the person is counted under, as the pipeline reads their newest
  // candidacy. A page whose parties a person set keeps the main party they
  // chose; one they left without takes the pipeline's.
  const chosen =
    stored.partiesSource === "manual" &&
    typeof stored.mainParty === "string" &&
    stored.mainParty !== "";
  if (!partiesByRuns && !chosen) {
    const main = mainPartyToLearn({ ...stored, ...learned }, body.mainParty);
    if (main) learned.mainParty = main;
  }

  if (body.content) learned.content = body.content;
  // Not over a link a person set or took off.
  if (body.wikipedia && stored.wikipediaSource !== "manual") {
    learned.wikipedia = body.wikipedia;
  }
  // Over no link, or over this entry spelled another way: a page linking
  // another entry is refused before it gets here (`refuseAnotherEntry`).
  if (body.rejestrIo) learned.rejestrIo = body.rejestrIo;
  // Filled in, never rewritten. A date of birth does not change, so a stored
  // one is either right or is somebody's correction of what the register says -
  // and unlike `wikipedia` there is no version of this that gets better on the
  // next run. Leaving it alone also keeps a re-ingest from writing a revision
  // per person for a value nobody disputed.
  if (body.birthDate && !stored.birthDate) learned.birthDate = body.birthDate;
  // Written into, never rewritten. The pipeline names a person with every given
  // name the register knows, and a page made when it took the shortest spelling
  // instead - "Antoni Sikoń" for Antoni Ignacy Sikoń - stayed short: 492 pages
  // on 2026-10-09, 73 of them live. So did the hyphen of a double surname,
  // which the register cannot write and the pipeline takes from PKW or
  // Wikipedia: 430 pages of 2026-10-11 were titled "Nowak Rudnik", and 99 of
  // them have a payload with the hyphen. A name that only writes those into
  // the stored one is taken (`learnsName`); any other difference is not, since
  // the stored spelling may be a reviewer's and the register's is not the
  // better one by default.
  if (typeof stored.name === "string" && learnsName(body.name, stored.name)) {
    learned.name = body.name;
  }

  const changed = Object.entries(learned).some(
    ([key, value]) => JSON.stringify(value) !== JSON.stringify(stored[key]),
  );
  return changed ? { ...stored, ...learned } : undefined;
}

function createPerson(body: Partial<Person>): Person {
  if (!body.name) throw badRequest("Missing required person name");
  const person: Person = {
    name: body.name,
    type: "person",
    parties: body.parties || [],
  };
  const main = mainPartyToLearn(person, body.mainParty);
  if (main) person.mainParty = main;
  if (body.content) person.content = body.content;
  if (body.wikipedia) {
    person.wikipedia = body.wikipedia;
  }
  if (body.rejestrIo) person.rejestrIo = body.rejestrIo;
  if (body.birthDate) person.birthDate = body.birthDate;
  return person;
}

class Context {
  /** How many edges of each `edgeIdentity` this request has placed so far.
   *
   * A payload routinely carries several ties between the same pair - two spells
   * at one company, two candidacies in one region - and the employments are
   * resolved concurrently. Nothing is committed until the end, so a lookup
   * cannot see what an earlier row just added; counting is what lets the second
   * row be placed as the second edge rather than either colliding with the
   * first or being mistaken for it.
   */
  readonly edgeOccurrences = new Map<string, number>();

  /** Stored edges this request has already matched a payload row onto, and the
   * `edgeIdentity` of the row that took each.
   *
   * Enrichment picks the first stored candidacy that a row could be a
   * better-informed version of, and several rows of one payload routinely have
   * the same candidates - three indistinguishable 2024 bids in one powiat are
   * three candidates for all three rows. Without this the second row would
   * enrich the document the first one just did, and two facts would be written
   * over one.
   *
   * The identity, not just the id, because the exact-match path in
   * `findEdgeOrCreate` has to tell "taken by a row saying something else" from
   * "taken by an earlier row saying exactly this". Only the first excludes an
   * edge; the second is already counted by `edgeOccurrences`, and subtracting
   * it twice is what wrote a duplicate.
   */
  readonly claimedEdgeIds = new Map<string, string>();

  /** Whether each company the payload names is live, by node id, as the
   * company lookup read it. A relation cannot be live while one of its ends is
   * a draft, so this is what an employment's publication waits on. */
  readonly companyPublished = new Map<string, boolean>();

  /** The person's employment edges as stored, by id - present only when the
   * payload may put the person's jobs on the site without a review. See
   * `verifiedEmployments`. */
  verifiedEmployments: Map<string, FirebaseFirestore.DocumentData> | undefined;

  /** What became of each change this request proposed rather than wrote, by
   * outcome. A night re-sends hundreds of people whose candidacies already
   * have a proposal standing, and "filed 3, 40 already waiting, 2 answered by
   * a reviewer" is what tells a re-send from new work. */
  readonly proposals: Partial<Record<ProposalOutcome, number>> = {};

  /** The page was found by a name and a job alone (`lookupByNameAndJob`). */
  takenByJob = false;

  /** What the payload said about a stored job that this request did not
   * write, and why - see `droppedEnd`. */
  readonly dropped: DroppedChange[] = [];

  /** How many local runs the payload states each year, by year. A sejmik run
   * stored at home as „Samorząd” is only moved where it is the year's one
   * (`moveMisfiledCandidacy`): beside a council or mayoral run the copy could
   * be either. */
  readonly localRunsByYear = new Map<string, number>();

  constructor(
    readonly db: FirebaseFirestore.Firestore,
    readonly user: { uid: string },
    readonly batch: FirebaseFirestore.WriteBatch,
    readonly autoapprove: boolean,
  ) {
    this.db = db;
    this.user = user;
    this.batch = batch;
    this.autoapprove = autoapprove;
  }
}

/** The edge one row of `companies` asserts. */
function employmentEdge(
  personId: string,
  employment: EmploymentRequest,
  companyId: string,
): Edge {
  const edgeData: Edge = {
    type: "employed",
    name: employment.role, // TODO check that the role is always populated
    source: personId,
    target: companyId,
  };
  if (employment.start) edgeData.start_date = employment.start;
  if (employment.end) edgeData.end_date = employment.end;
  return edgeData;
}

async function createEmployment(
  ctx: Context,
  personId: string,
  employment: EmploymentRequest,
  companyId: string,
): Promise<EntityResult> {
  const edgeData = employmentEdge(personId, employment, companyId);

  // Both ends have to be live for the relation to be: a company still in
  // draft leaves the job for whoever publishes the company, who reviews its
  // relations in the same dialog.
  const verified =
    ctx.verifiedEmployments !== undefined &&
    ctx.companyPublished.get(companyId) === true;
  const { edgeId, created, published } = await findEdgeOrCreate(
    ctx,
    edgeData,
    false,
    verified,
  );
  // The edge lookup knows which stored job it kept; the row knows the company
  // it named, which is what the uploader's log can be read by.
  for (const change of ctx.dropped) {
    if (change.edgeId === edgeId) change.krs = employment.krs;
  }

  return {
    nodeId: companyId,
    krs: employment.krs,
    created,
    published,
    edgeId,
  };
}

async function createArticle(
  ctx: Context,
  personId: string,
  articleURL: string,
): Promise<EntityResult> {
  let articleId = await lookupNode(ctx, "sourceURL", articleURL);

  let created = false;
  if (!articleId) {
    const articleRef = ctx.db.collection("nodes").doc();
    articleId = articleRef.id;
    const revisionData: Article = {
      name: "",
      type: "article",
      sourceURL: articleURL,
    };
    createRevisionTransaction(
      ctx.db,
      ctx.batch,
      ctx.user,
      articleRef,
      revisionData,
      {
        automatic: true,
        approve: ctx.autoapprove,
        published: ctx.autoapprove,
      },
    );
    created = true;
  }

  // Create Edge: Person -> "appears in" -> Article
  const edgeData: Edge = {
    source: personId,
    target: articleId,
    type: "mentions",
  };
  // `created` stays the article node's: an article is the one row here that
  // can name a node the site does not have yet.
  const { edgeId } = await findEdgeOrCreate(ctx, edgeData);

  return {
    nodeId: articleId,
    created,
    edgeId,
  };
}

/** Elections whose candidacies the scrapers cannot place, and never will.
 *
 * PKW published no constituency mapping for these that `candidacy_teryt` can
 * resolve, so a candidacy from one of them arrives without a `teryt` every
 * time. They are dropped like any other unplaceable candidacy; the list is
 * what tells a reader which drops are the permanent ones and which are worth
 * looking into.
 *
 * It used to do more than that. A candidacy outside this list threw, and the
 * throw escaped the handler - so one 2010 samorząd row PKW had filed without a
 * constituency cost the whole person: their node, their employments and every
 * candidacy after it in the payload. `--company-category szpitale
 * --currently-employed` is a run about board seats, and it was failing on
 * candidacies nobody had asked it for.
 */
const expectedMissingRegion: Partial<ElectionRequest>[] = [
  { election_type: "Samorząd", election_year: "1994" },
  { election_type: "Samorząd", election_year: "1998" },
  { election_type: "Sejm", election_year: "1991" },
  { election_type: "Sejm", election_year: "1993" },
  { election_type: "Sejm", election_year: "1997" },
  { election_type: "Sejm", election_year: "2001" },
  { election_type: "Senat", election_year: "1991" },
  { election_type: "Senat", election_year: "1993" },
  { election_type: "Senat", election_year: "1997" },
  { election_type: "Senat", election_year: "2001" },
  { election_type: "Senat", election_year: "2005" },
];

function isExpectedMissingRegion(election: ElectionRequest): boolean {
  return expectedMissingRegion.some(
    (allowed) =>
      allowed.election_type === election.election_type &&
      (!allowed.election_year ||
        allowed.election_year === String(election.election_year)),
  );
}

/** What to report about a candidacy that is not going to be written. */
function unplaced(
  election: ElectionRequest,
  reason: UnplacedElection["reason"],
  expected: boolean,
): UnplacedElection {
  const record: UnplacedElection = {
    election_type: election.election_type,
    reason,
    expected,
  };
  if (election.election_year) record.election_year = election.election_year;
  if (election.teryt) record.teryt = election.teryt;
  return record;
}

/** Either the candidacy that was written, or a note of why none was. */
type ElectionOutcome =
  { placed: EntityResult } | { unplaced: UnplacedElection };

/** The order to place a payload's candidacies in, as indices into it: the won
 * ones first, otherwise as sent. See the loop in the handler.
 *
 * `_candidacy_changes` in `analysis/payloads/site.py` places them in the same
 * order to predict what a send would write. */
function placingOrder(elections: readonly ElectionRequest[]): number[] {
  return elections
    .map((_, index) => index)
    .sort(
      (a, b) =>
        Number(elections[b]!.elected === true) -
          Number(elections[a]!.elected === true) || a - b,
    );
}

async function createElection(
  ctx: Context,
  personId: string,
  election: ElectionRequest,
): Promise<ElectionOutcome> {
  if (!electionPositions.includes(election.election_type)) {
    // Unreachable through the endpoint as things stand - `election_type` is a
    // zod enum and `electionPositions` currently lists the same eleven - but
    // the two are separate declarations and this is the one place that would
    // notice them drifting. Reported like any other unusable row rather than
    // failing the person, which is what it used to do.
    console.warn(
      `Election type the site does not have: ${election.election_type}`,
    );
    return { unplaced: unplaced(election, "rejected", false) };
  }

  if (!election.teryt) {
    const expected = isExpectedMissingRegion(election);
    if (!expected) {
      console.warn(
        `Election without teryt: ${election.election_type} ${election.election_year ?? "?"}`,
      );
    }
    return { unplaced: unplaced(election, "no-teryt", expected) };
  }
  const regionId = await lookupNode(ctx, "teryt", election.teryt);
  if (!regionId) {
    // Every województwo, powiat, gmina and Warsaw dzielnica has a region node
    // since the region upload (`koryta_uploader --type region`, 2026-11-22),
    // so a code that resolves to none is a fault to look at - a code no region
    // carries, or a region the upload has not reached - and is logged as an
    // error, not a warning (decision on 2026-11-22). Through the logger: Cloud
    // Run gives plain console text no severity at all.
    logger.error(
      `No region node for TERYT ${election.teryt} (${election.election_type} ${election.election_year ?? "?"})`,
      {
        teryt: election.teryt,
        election_type: election.election_type,
        election_year: election.election_year ?? null,
      },
    );
    return { unplaced: unplaced(election, "no-region", false) };
  }

  const edgeData: Edge = {
    source: personId,
    target: regionId,
    type: "election",
    name: "kandydatura",
    position: election.election_type as ElectionPosition,
  };
  if (election.party) edgeData.party = election.party;
  // The electoral committee the person stood for. The pipeline has always sent
  // it and the schema has always dropped it, which is why no stored candidacy
  // has one - and why two candidacies in one town in one year are so often
  // indistinguishable. It is the strongest discriminator the payload carries.
  if (election.committee) edgeData.committee = election.committee;
  // Only a win is written. `false` is what the edit form stores for a box
  // nobody ticked, so an ingested one would claim a named person lost an
  // election PKW may simply have said nothing about - and it says nothing
  // about 70% of the register. See `elected` in shared/api.ts.
  if (election.elected) edgeData.elected = true;
  // A mandate that ended before its term and why, and the day a seat was taken
  // over from the list: recorded facts, written as the result is.
  if (election.end_date) {
    edgeData.end_date = election.end_date;
    if (election.end_reason) edgeData.end_reason = election.end_reason;
  }
  if (election.seat_from) edgeData.seat_from = election.seat_from;
  // PKW's statements of the candidate's party and of who backed them. Written
  // without a reviewer, as the result is: PKW records them, and the parties are
  // read off them through an exact table, as `vouched` committees are.
  if (election.party_member) edgeData.party_member = election.party_member;
  if (election.member_parties?.length) {
    edgeData.member_parties = election.member_parties;
  }
  if (election.supported_by) edgeData.supported_by = election.supported_by;
  if (election.backing_parties?.length) {
    edgeData.backing_parties = election.backing_parties;
  }
  if (election.election_year) {
    edgeData.start_date = `${election.election_year}-01-01`;
  }

  // Whether a change to a candidacy the database already holds is written out
  // or only proposed. The scrapers set this when the committee is one their
  // curated table names, which is a judgement a human has already made about
  // that exact committee - a candidacy carrying one has nothing left to review.
  // An unrecognised committee is usually a one-gmina KWW and harmless, but it
  // is also where a newly-worded national committee hides, so those wait.
  const vouched = election.party_from_committee ?? false;
  const outcome =
    (await moveMisfiledCandidacy(ctx, edgeData, election.teryt, vouched)) ??
    (await findEdgeOrCreate(ctx, edgeData, vouched));
  if (outcome.removed) {
    return { unplaced: unplaced(election, "removed", false) };
  }
  const { edgeId, created, published } = outcome;
  if (!edgeId) {
    console.error(
      `Failed to place ${election.election_type} ${election.election_year ?? "?"} in ${regionId}`,
    );
    return { unplaced: unplaced(election, "rejected", false) };
  }
  return {
    placed: {
      nodeId: regionId,
      edgeId,
      created,
      published,
    },
  };
}

/** A Sejm, Senate, European Parliament or sejmik candidacy stored under the
 * candidate's home, moved to the district the payload places it in. Says what
 * it did as `findEdgeOrCreate` does - an edge it neither created nor put live -
 * or undefined when there is nothing to move and the candidacy takes the
 * ordinary path.
 *
 * Each of these offices is elected by a whole district, which the pipeline
 * files under its województwo, so a run filed under a powiat or a gmina is not
 * where it was stood. It is where the candidate lives: the scrapers read the
 * 2019 European list's residence column as the candidacy's place, earlier
 * uploads filed 2024's under the residence for want of a district, and every
 * upload before 2026-07-30 could file a Sejm or Senate run there too - see
 * `misfiledRunOf`, which says which stored copy is such a run. Left there, the
 * candidacy the payload now places is written beside it - one run, in two
 * places. 80 European runs were stored at home on the 2026-10-11 export, two
 * of them removed as „duplikat” because a misfiled one reads as a copy of any
 * other run of its year and powiat; and on the 2026-10-23 export 168 Sejm and
 * Senate runs had been stored twice already, from before this moved them too
 * (scripts/migrate/archive/merge-national-runs-stored-twice.ts folded those). A sejmik
 * run was stored at home the same way, as „Samorząd”, and is moved where it is
 * the year's only local run (`misfiledSejmikRunOf`); the ones already stored
 * twice are merge-local-runs-stored-twice.ts's.
 *
 * Moved rather than replaced, so a live candidacy stays live and keeps its
 * votes and history. Only one that has not been removed, and only where nothing
 * contradicts: a committee or party that disagrees is somebody else's run and
 * is left for a reviewer, and a removed one stays as its reviewer left it. The
 * payload's other fields go in with the move where the ordinary path would
 * write them straight out (`findEdgeOrCreate`). Otherwise what PKW records -
 * the office and the result - goes in with it, as the ordinary path writes
 * those out too, and the next send offers the rest.
 */
async function moveMisfiledCandidacy(
  ctx: Context,
  edge: Edge,
  /** The code of the region the payload places the run in: its district's
   * województwo. */
  districtTeryt: string | undefined,
  vouched: boolean,
): Promise<EdgeOutcome | undefined> {
  if (!edge.start_date) return undefined;
  // Which stored copies are this run, and which of them is misfiled: a
  // district's own rule, or the sejmik's, which only holds for the year's one
  // local run (`misfiledSejmikRunOf`).
  let sameRunAs: (stored: EdgeLike) => boolean;
  let misfiled: typeof misfiledRunOf;
  if (isDistrictOffice(edge.position)) {
    sameRunAs = (stored) => isSameRun(stored, edge);
    misfiled = misfiledRunOf;
  } else if (
    edge.position === "Sejmik" &&
    ctx.localRunsByYear.get(edge.start_date.slice(0, 4)) === 1
  ) {
    sameRunAs = (stored) =>
      stored.start_date === edge.start_date &&
      (stored.position === "Sejmik" || unnamedLocal(stored));
    misfiled = misfiledSejmikRunOf;
  } else {
    return undefined;
  }
  const snapshot = await ctx.db
    .collection("edges")
    .where("source", "==", edge.source)
    .where("type", "==", "election")
    .get();
  const sameRun = snapshot.docs
    .filter((doc) => sameRunAs(doc.data() as EdgeLike))
    // By code point, as `findEdgeMatches` orders its candidates and the
    // pipeline's prediction of this (`_misfiled_candidacy`) does.
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // Already in its district: the ordinary path finds it there.
  if (sameRun.some((doc) => doc.data().target === edge.target)) {
    return undefined;
  }

  for (const doc of sameRun) {
    const stored = doc.data();
    if (ctx.claimedEdgeIds.has(doc.id)) continue;
    const region = await ctx.db.collection("nodes").doc(stored.target).get();
    const teryt = region.data()?.teryt;
    if (!misfiled(stored as EdgeLike, teryt, edge, districtTeryt)) continue;

    const moved = { ...withoutInternalFields(stored), target: edge.target };
    // What the ordinary path would write out rather than propose: a vouched
    // row, or one adding only what PKW records outright - the result, or the
    // office the copy was for (`namesOffice`) - and otherwise those facts
    // alone (`findEdgeOrCreate`).
    const writeAll =
      vouched || ctx.autoapprove || addsOnlyRecordedFacts(stored, edge);
    createRevisionTransaction(
      ctx.db,
      ctx.batch,
      ctx.user,
      ctx.db.collection("edges").doc(doc.id),
      writeAll
        ? enrichedEdge(moved, edge)
        : (withRecordedFacts(moved, edge) ?? moved),
      // Approved as the correction it is, and published or not as it was.
      { automatic: true, approve: true, stored },
    );
    ctx.claimedEdgeIds.set(doc.id, edgeIdentity(edge));
    console.info(
      `[ingest] moved ${edge.position} candidacy ${doc.id} from ${stored.target} to ${edge.target}`,
    );
    return { edgeId: doc.id, created: false, published: false };
  }
  return undefined;
}

/** The company node each row of `companies` names, by its KRS number, in the
 * rows' order: undefined for a row whose company the site has no page for.
 *
 * One per row rather than only the ones found, so a row and its company stay
 * paired by index when some are missing (`verifiedEmployments` reads them that
 * way). While a missing company 404'd the whole request, the two lists could
 * not differ; now they can, and a list closed up over a gap would put a job
 * at the next row's company.
 *
 * Whether each company is live goes into `ctx.companyPublished` on the way:
 * the lookup reads the document anyway, so knowing it costs nothing more.
 *
 * By `lookupCompanyByKrs`, as the company ingest does, so a job is filed under
 * the page the register's own upload writes to.
 */
async function lookupCompanyIDs(
  ctx: Context,
  employments: EmploymentRequest[],
): Promise<(string | undefined)[]> {
  return await Promise.all(
    employments.map(async (employment) => {
      const node = await lookupCompanyByKrs(ctx.db, employment.krs);
      if (!node) return undefined;
      ctx.companyPublished.set(node.id, pageIsPublic(node.data() ?? {}));
      return node.id;
    }),
  );
}

/** What to report about a job that is not going to be written: the row as the
 * payload sent it, so the uploader can name the company to create. */
function unplacedEmployment(employment: EmploymentRequest): UnplacedEmployment {
  const record: UnplacedEmployment = {
    krs: employment.krs,
    reason: "no-company",
  };
  if (employment.role) record.role = employment.role;
  if (employment.start) record.start = employment.start;
  if (employment.end) record.end = employment.end;
  return record;
}

// TODO move this to general utils
/** Look up a node by the given filtering field and value.
 *
 * @param db
 * @param field
 * @param value
 * @returns
 */
async function lookupNode(
  ctx: Context,
  field: string,
  value: string,
): Promise<string | undefined> {
  return (await lookupNodeDoc(ctx, field, value))?.id;
}

/** The stored node itself, for callers that need more of it than its id.
 *
 * `type` is part of every lookup because a name is not unique across kinds: an
 * article titled "Pawe\u0142 Obermeyer" - his facebook page - is stored beside the
 * person of that name, and an equality query with `limit(1)` and no ordering
 * would hand back whichever of them Firestore reached first. Four such pairs
 * were live when this was written, and matching one of them would have written
 * a person's parties onto an article.
 *
 * A merge is followed the same way the `korytaId` branch below follows one. A
 * tombstone keeps the `name` and the `rejestrIo` that got it matched here - it
 * has to, they are the record of what the page was - so with 171 of them
 * stored, a lookup can perfectly well land on the page a merge took out of use
 * while the survivor sits one document further down the same equality query.
 * `limit(1)` does not choose between them and nothing orders the two, so
 * without this a re-ingest writes the person's jobs onto the tombstone: hidden
 * from every reader, and missing from the page that replaced it.
 */
async function lookupNodeDoc(
  ctx: Context,
  field: string,
  value: string,
  type?: NodeType,
): Promise<FirebaseFirestore.DocumentSnapshot | undefined> {
  let query = ctx.db.collection("nodes").where(field, "==", value);
  if (type) query = query.where("type", "==", type);
  const snap = await query.limit(1).get();
  const doc = snap.docs[0];
  if (!doc) return undefined;
  if (!doc.data().merged_into) return doc;

  const { snapshot } = await resolveMergedNode(ctx.db, doc.id);
  if (!snapshot?.exists) return undefined;
  // Type-checked on the way out for the same reason the `korytaId` branch does
  // it: the survivor is a document this query never filtered.
  if (type && snapshot.data()?.type !== type) return undefined;
  return snapshot;
}

/** The person this payload is about, if the site already has them.
 *
 * The name is not the identity and never was. The pipeline picks it out of a
 * `list_distinct` whose order is a hash, so the same human is "Andrzej
 * Golimont" one run and "Andrzej Marcin Golimont" the next; matching on it
 * exactly filed 170 people under two pages each, and matching on it loosely
 * would file two Micha\u0142 Nowaks under one. `rejestrIo` is the identity - one
 * register entry is one human - and the payload has carried it all along.
 *
 * So, in order:
 *
 * 1. `korytaId`, where the payload carries one: the page's own id, read
 *    directly. `people_merged` sends it only where it matched a page without
 *    having to choose between two, so it is not a guess this has to second-
 *    guess - and it is the one identifier that works for the 868 people with no
 *    register entry at all. Followed through `merged_into`, because a page
 *    merged away since the export the pipeline read is not a page to write to.
 *    Nor does it relink the page: one linking another entry than the
 *    payload's is a 409 (`refuseAnotherEntry`).
 * 2. The register entry. Exact, and enough: two spellings of one entry are one
 *    person whatever they are called. A merge followed from it to a page
 *    linking another entry is a 409 as well.
 * 3. Failing that, with a birth date, the name and the date together
 *    (`lookupByNameAndBirthDate`). It is how a person only an odpis names is
 *    found: the pipeline keys them by their PESEL, which never leaves it, and
 *    sends their name and the date the PESEL gives.
 * 4. Failing that, the name - but only onto a page that has *no* register
 *    entry of its own, and no birth date other than the payload's
 *    (`lookupByName`). 880 people predate the pipeline sending an entry, and
 *    refusing to match them would give every one of them a second page on the
 *    next run. The match adopts the entry, so it happens once per person.
 *    Failing such a page, one of an agreeing name that holds one of the
 *    payload's jobs (`lookupByNameAndJob`).
 *    A payload with neither an entry nor a page id does not get this far
 *    where it has a birth date: a namesake's page that stores none holds it
 *    back instead (`lookupByNameAndBirthDate`).
 *
 * A page whose register entry is a *different* one is never a match, however
 * the two are spelled. That is the whole of the collapse bug: it is what used
 * to put two strangers who share a name on one page, and let the second of
 * them overwrite the first's `rejestrIo` on the way in. Where the `korytaId`
 * or a merge leads to one anyway, that is a 409, nothing written
 * (`refuseAnotherEntry`) - and so is a page the `korytaId` names that stores
 * another birth date than the payload's, short of linking the payload's own
 * entry (`refuseAnotherBirthDate`), which is asked first.
 *
 * A payload with neither a register entry nor a birth date still matches by
 * the name alone, onto the first page of that exact name whatever it links.
 * Nothing else identifies it, and the pipelines are not the only callers.
 */
async function lookupPersonDoc(
  ctx: Context,
  body: PersonRequest,
  companyIDs: (string | undefined)[],
): Promise<FirebaseFirestore.DocumentSnapshot | undefined> {
  if (body.korytaId) {
    const { snapshot } = await resolveMergedNode(ctx.db, body.korytaId);
    // Type-checked like every other lookup here: an id that has come to name a
    // company since the export would otherwise take a person's parties.
    if (snapshot?.exists && snapshot.data()?.type === "person") {
      refuseAnotherBirthDate(snapshot, body);
      refuseAnotherEntry(snapshot, body, "the page the payload names");
      return snapshot;
    }
    console.info(
      `[ingest] korytaId ${body.korytaId} names no person; falling back`,
    );
  }

  if (body.rejestrIo) {
    const byRegister = await lookupNodeDoc(
      ctx,
      "rejestrIo",
      body.rejestrIo,
      "person",
    );
    if (byRegister) {
      // Found by the payload's own link, so only a merge leads anywhere else.
      refuseAnotherEntry(
        byRegister,
        body,
        "the page its entry was merged into",
      );
      return byRegister;
    }
  }

  if (body.birthDate) return lookupByNameAndBirthDate(ctx, body, companyIDs);
  return lookupByName(ctx, body, companyIDs);
}

/** A 409 for a page the payload names by its `korytaId` that stores another
 * birth date than the payload's.
 *
 * `people_merged` sends the id of a page it matched without having to choose
 * between two, and for a page with no register link that match is the name
 * alone (`koryta_candidates`), made until 2026-10-10 without a look at the
 * birth date the page stores. Krzysztof Hetman's is the case this was asked
 * about. His page - the PSL MEP, born 1974-06-27, published, linking
 * Wikipedia and no register entry - was tied by name to rejestr.io entry
 * 1203566, a Krzysztof Hetman born 1963-10-10 who sat on a board at KRS
 * 0000087470 in 2006-2021. Sent as planned on 10-10, the payload would have
 * linked the live page to the namesake in a revision approved because the
 * page is live, and left the namesake's seat on it for a reviewer.
 *
 * Refused whole rather than written in part: a page of somebody born on
 * another day is somebody else's, so nothing the payload says - the link, the
 * date, the name, the jobs - is the page's. Nor does it fall back to the
 * other lookups: the payload was planned onto this page, and a page made for
 * it instead stops the night (`people_import`'s guardrail). A 409 is how the
 * ingest already holds a person back for a reviewer
 * (`lookupByNameAndBirthDate`), and the uploader counts it as failed, prints
 * it and keeps it among the run's errors on /admin/procesy. Reported as a
 * dropped field instead, the person would count as taken, and the night's
 * sent log would leave the payload alone for a month.
 *
 * Not where the page links the payload's own register entry: one entry is
 * one human, and the register lookup would land on that page anyway. The
 * date the page stores is kept there, as it always is (`updatedPerson`).
 * Seven pages of the 10-10 export are reached that way storing another date
 * than their entry's - four of them a namesake's date, a namesake with an
 * entry of his own - and they are a reviewer's to straighten out.
 */
function refuseAnotherBirthDate(
  page: FirebaseFirestore.DocumentSnapshot,
  body: PersonRequest,
) {
  const stored = page.data();
  const entry = registerEntry(body.rejestrIo);
  if (entry !== undefined && registerEntry(stored?.rejestrIo) === entry) return;
  if (!bornAnotherDay(stored?.birthDate, body.birthDate)) return;
  throw conflict(
    `${body.name}, born ${body.birthDate}: the page the payload names ` +
      `(${page.id}) stores ${stored?.birthDate}; held`,
  );
}

/** A 409 for a page linking another rejestr.io entry than the payload's.
 *
 * A `korytaId` is what brings a payload to one: every other lookup passes
 * over such a page, short of the register lookup following a merge to a
 * survivor that links another entry - which none of the 173 merged people of
 * the 2026-10-10 export does. `people_merged` sends the id of the page it
 * matched a row to, and a row holding two entries is filed under one of them
 * (`one_register_entry`), so the page of one person was reached under the
 * other's link. Tadeusz Rozpara's is the case this was asked about. His page -
 * president of Bełchatów in 1994-2002 - links https://rejestr.io/osoby/1220490,
 * whose seats are in Bełchatów's companies and whose birth date, 1953-12-01,
 * the page stores too. The 10-06 `people_merged` grouped him by name and a
 * birth year within one with a namesake born 1952-04-25, entry 670747, and the
 * payload went out under the lower number. Written as it came, his live page
 * would have been linked to a stranger, and the revision approved because the
 * page is live. Of the 9,539 payloads of that run's plan, 12 reached a page
 * under another entry's link this way, every one of them such a row; against
 * the 10-10 `people_merged` and export, none does.
 *
 * Refused whole, as `refuseAnotherBirthDate` refuses, and for its reasons: one
 * register entry is one human, so nothing a payload of another entry says -
 * the date, the name, the jobs - is the page's. Keeping the page's link and
 * writing the rest, as this did first, would have given five of those 12
 * pages (Dzikowska, Matuszewska, Czaja, Wyszyński, Przybylska) the namesake's
 * birth date.
 *
 * Every page that links an entry, not only the live ones. A draft's revision
 * waits for a reviewer, but the document is rewritten with it, and the link
 * is what the page's own entry finds it by: a draft relinked to a stranger
 * gives its own person a second page on the next run. A page linked to the
 * wrong entry is a reviewer's to change, through the edit form.
 *
 * The same entry spelled another way - the person's name after the number, a
 * trailing slash: 20 payloads of the 10-06 plan - is no other entry
 * (`registerEntry`), and the write normalises the link.
 */
function refuseAnotherEntry(
  page: FirebaseFirestore.DocumentSnapshot,
  body: PersonRequest,
  reached: string,
) {
  const stored = page.data();
  if (!linksAnotherEntry(stored?.rejestrIo, body.rejestrIo)) return;
  throw conflict(
    `${body.name}, rejestr.io entry ${registerEntry(body.rejestrIo)}: ` +
      `${reached} (${page.id}) links entry ${registerEntry(stored?.rejestrIo)}; held`,
  );
}

/** The first page of the payload's exact name, as the ingest has always
 * matched one: unless it links another register entry than the payload's, or
 * stores a birth date and the payload's is another.
 *
 * Failing a page of the exact name, a page writing the payload's double
 * surname with a space (`spacedSurname`): the pipeline hyphenates it where
 * PKW or Wikipedia does, and the pages it made before are titled the
 * register's way - "Nowak Rudnik".
 *
 * Failing both, or where the page they find is somebody else's, the page of
 * an agreeing name that holds one of the payload's jobs (`lookupByNameAndJob`).
 *
 * "Another register entry" is another number (`linksAnotherEntry`), as in
 * every other lookup here, not another string. A link pasted from a browser
 * carries the person's name after the number; the register lookup, which asks
 * for the bare link the payload sends, misses such a page, and the payload
 * comes here. Compared as written, the page's own entry was turned away from
 * it and given a second page. 24 live pages of the 2026-10-14 export store
 * their link that way, 5 of them published. */
async function lookupByName(
  ctx: Context,
  body: PersonRequest,
  companyIDs: (string | undefined)[],
): Promise<FirebaseFirestore.DocumentSnapshot | undefined> {
  const spaced = spacedSurname(body.name);
  const byName =
    (await lookupNodeDoc(ctx, "name", body.name, "person")) ??
    (spaced === body.name
      ? undefined
      : await lookupNodeDoc(ctx, "name", spaced, "person"));
  if (!byName) return lookupByNameAndJob(ctx, body, companyIDs);

  const stored = byName.data();
  if (
    body.birthDate &&
    stored?.birthDate &&
    stored.birthDate !== body.birthDate
  ) {
    return lookupByNameAndJob(ctx, body, companyIDs);
  }
  return linksAnotherEntry(stored?.rejestrIo, body.rejestrIo)
    ? lookupByNameAndJob(ctx, body, companyIDs)
    : byName;
}

/** The one page of a name agreeing with the payload's (`namesAgree`) that holds
 * one of its jobs, where the exact name finds no page the payload may land on.
 *
 * A page made before the register reached its person links no entry, stores no
 * birth date and often writes a middle name the payload leaves out, so the
 * night made a draft beside it. A second given name one side leaves out is no
 * difference (decision on 2026-12-23), and two namesakes do not take one seat
 * on one day: a job not removed, at the same company, in the same role and from
 * the same day (`edgeIdentity`) says whose page it is.
 *
 * Never a page linking an entry or storing a birth date: two entries are two
 * people, and a page of the payload's own day was found by the day. Two pages
 * that qualify are a 409, nothing written.
 *
 * `SiteSnapshot._by_name_and_job` in the pipelines is the same rule and
 * predicts it against the export.
 */
async function lookupByNameAndJob(
  ctx: Context,
  body: PersonRequest,
  companyIDs: (string | undefined)[],
): Promise<FirebaseFirestore.DocumentSnapshot | undefined> {
  const jobs = body.companies.flatMap((employment, index) => {
    const companyId = companyIDs[index];
    return employment.start && companyId !== undefined
      ? [{ employment, companyId }]
      : [];
  });
  if (jobs.length === 0) return undefined;

  const pages = new Map<string, FirebaseFirestore.DocumentSnapshot>();
  for (const doc of await namesakes(ctx, body.name)) {
    const found = doc.data();
    if (!isNamesake(found, body)) continue;
    const page = found.merged_into
      ? (await resolveMergedNode(ctx.db, doc.id)).snapshot
      : doc;
    const data = page?.data();
    if (!page || data?.type !== "person" || data.deleted === true) continue;
    if (registerEntry(data.rejestrIo) !== undefined || data.birthDate) continue;
    pages.set(page.id, page);
  }

  const holding: FirebaseFirestore.DocumentSnapshot[] = [];
  for (const page of pages.values()) {
    const stored = await ctx.db
      .collection("edges")
      .where("source", "==", page.id)
      .where("type", "==", "employed")
      .get();
    const held = new Set(
      stored.docs
        .map((doc) => doc.data())
        .filter((edge) => edge.deleted !== true)
        .map((edge) => edgeIdentity(edge as EdgeLike)),
    );
    const holds = jobs.some(({ employment, companyId }) =>
      held.has(edgeIdentity(employmentEdge(page.id, employment, companyId))),
    );
    if (holds) holding.push(page);
  }
  if (holding.length > 1) {
    throw conflict(
      `${body.name}: ${holding.length} pages of an agreeing name hold one of ` +
        `its jobs (${holding.map((page) => page.id).join(", ")}); held`,
    );
  }
  const [page] = holding;
  ctx.takenByJob = page !== undefined;
  // Who the payload is was decided here, on one shared job, and the page's
  // revision says only what was written: this says why.
  if (page) {
    console.info(
      `[ingest] ${body.name} (${body.rejestrIo ?? "no entry"}): page ` +
        `${page.id}, of an agreeing name, holds one of its jobs; taken`,
    );
  }
  return page;
}

/** The page of the person of this name born on this day, if the site has it.
 *
 * Read by the date, which few pages share, and narrowed to the ones whose
 * name agrees with the payload's (`namesAgree`): folded, and past a middle
 * name one side writes and the other does not. A page of the name storing
 * another birth date is somebody else - 26 of the people only an odpis named
 * on 2026-10-09 shared a name only with such pages - so the payload gets a
 * page of its own. A page linking another register entry than the payload's
 * is never a match either.
 *
 * Two pages of that name and day are a 409, nothing written: which of them
 * the payload is about is a reviewer's question.
 *
 * Where no page has the day, a payload with a register entry goes on to the
 * name alone (`lookupByName`), the way 447 entries on 2026-10-09 still
 * reached unlinked pages that store no birth date - 103 of them published.
 * One without an entry - somebody only an odpis names - is held back with a
 * 409 instead wherever a page of the name stores no birth date: that page
 * could be theirs or a namesake's, and a wrong guess hangs a stranger's posts
 * on a real page. 191 people on 2026-10-09; 177 of them wait behind linked
 * pages, which learn their date when their own payload next goes out. The
 * pipeline leaves them out before sending (`SiteSnapshot.resolve`), so this is
 * the guard for a page made since the export it read.
 */
async function lookupByNameAndBirthDate(
  ctx: Context,
  body: PersonRequest,
  companyIDs: (string | undefined)[],
): Promise<FirebaseFirestore.DocumentSnapshot | undefined> {
  const dated = new Map<string, FirebaseFirestore.DocumentSnapshot>();
  const undated = new Set<string>();

  /** Where a page of the name leaves the payload, followed through a merge. */
  async function consider(doc: FirebaseFirestore.DocumentSnapshot) {
    const stored = doc.data();
    if (!isNamesake(stored, body)) return;
    let page: FirebaseFirestore.DocumentSnapshot | undefined = doc;
    if (stored?.merged_into) {
      page = (await resolveMergedNode(ctx.db, doc.id)).snapshot;
    }
    const data = page?.data();
    if (!page || data?.type !== "person") return;
    if (linksAnotherEntry(data.rejestrIo, body.rejestrIo)) return;
    if (!data.birthDate) undated.add(page.id);
    else if (data.birthDate === body.birthDate) dated.set(page.id, page);
  }

  const born = await ctx.db
    .collection("nodes")
    .where("birthDate", "==", body.birthDate)
    .get();
  for (const doc of born.docs) {
    if (doc.data().birthDate === body.birthDate) await consider(doc);
  }
  if (dated.size === 1) return [...dated.values()][0];
  if (dated.size > 1) {
    throw conflict(
      `${body.name}, born ${body.birthDate}: ${dated.size} pages share the name ` +
        `and the date (${[...dated.keys()].join(", ")}); held`,
    );
  }
  if (body.rejestrIo) return lookupByName(ctx, body, companyIDs);

  // Every page of the name, the dated ones again: a merged page found here
  // can stand for a survivor born that day, which the date did not reach.
  for (const doc of await namesakes(ctx, body.name)) await consider(doc);
  if (dated.size === 1 && undated.size === 0) return [...dated.values()][0];
  if (dated.size + undated.size > 0) {
    throw conflict(
      `${body.name}, born ${body.birthDate}: pages of that name store no birth ` +
        `date to tell (${[...undated, ...dated.keys()].join(", ")}); held`,
    );
  }
  return undefined;
}

/** Whether a stored node is a person whose name agrees with the payload's. */
function isNamesake(
  stored: FirebaseFirestore.DocumentData | undefined,
  body: PersonRequest,
): boolean {
  return (
    stored?.type === "person" &&
    typeof stored.name === "string" &&
    namesAgree(stored.name, body.name)
  );
}

/** Whether a page links another register entry than the payload names. */
function linksAnotherEntry(stored: unknown, sent: string | undefined): boolean {
  const page = registerEntry(stored);
  const payload = registerEntry(sent);
  return page !== undefined && payload !== undefined && page !== payload;
}

/** Whether a page's birth date and a payload's are two different days.
 *
 * Compared to the precision both have: a year alone is compared with the
 * year of the other side, so a page storing "1974" is born on another day
 * than a payload born in 1963 but not than one born 1974-06-27. No date, ""
 * and a date in any other shape say nothing, and contradict nothing. Every
 * dated page of the 2026-10-10 export stores a full date (1,833; 106 store
 * ""), and both writers - this ingest and the edit form - take nothing else,
 * so the year is for a page written some other way. */
function bornAnotherDay(stored: unknown, sent: unknown): boolean {
  const page = isoBirthDate(stored);
  const payload = isoBirthDate(sent);
  if (page === undefined || payload === undefined) return false;
  return !page.startsWith(payload) && !payload.startsWith(page);
}

/** `YYYY-MM-DD`, or a bare `YYYY`, as written; undefined for anything else. */
function isoBirthDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const date = value.trim();
  return /^\d{4}(-\d{2}-\d{2})?$/.test(date) ? date : undefined;
}

/** Every node carrying a word the name ends in, as `/api/search` indexes
 * them (`generateChunksLower`): the surname as written and with its Polish
 * letters written plain, so a page typed without them is found too. A page
 * typed with them is found by the plain spelling as well, since the index
 * holds it beside the written one (2026-11-28), so a payload sent without
 * them reaches it. Wider than the namesakes - a surname is a prefix of
 * longer ones, and companies are indexed alike - so the caller narrows them
 * by the name.
 *
 * A double surname by its last part as well: a page titled "Anna Nowak
 * Rudnik" carries "rudnik" and no "nowak-rudnik", and a payload hyphenating
 * it (`spacedSurname`) would miss the page it has to be held back for. The
 * index cuts a hyphenated word into its parts too, so the last part finds
 * the pages written either way; the whole word stays in the query for a page
 * whose index predates that.
 *
 * And the last word as the index holds it (`indexedWords`), which drops an
 * apostrophe or a full stop the way a space would: „D'obyrn” is indexed as „d”
 * and „obyrn”, so the surname as written finds only a page indexed before
 * that, and its last word every page since. */
async function namesakes(
  ctx: Context,
  name: string,
): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
  const surname = name.trim().toLowerCase().split(/\s+/).at(-1);
  if (!surname) return [];
  const lastPart =
    spacedSurname(name).trim().toLowerCase().split(/\s+/).at(-1) || surname;
  const indexedWord = indexedWords(name, "person").at(-1) || lastPart;
  const spellings = [
    ...new Set(
      [surname, lastPart, indexedWord].flatMap((word) => [
        word,
        withoutDiacritics(word),
      ]),
    ),
  ];
  const snapshot = await ctx.db
    .collection("nodes")
    .where("nameChunksLower", "array-contains-any", spellings)
    .get();
  return snapshot.docs;
}

function conflict(message: string) {
  return createError({ statusCode: 409, message });
}

/** The edge recording this fact, creating it if the database has no such edge.
 *
 * Matched on what the edge type says identifies it, not on the pair alone: two
 * spells at the same company are two edges, and the previous `(source, target)`
 * lookup collapsed them - returning an unrelated edge between the same two
 * nodes and quietly dropping the second fact.
 *
 * Where the payload states the same thing twice, that is taken as two facts
 * rather than as a repeat. It has to be: for an `election` the pipeline strips
 * the office, the committee and the run-off round before the ingest sees them,
 * so a burmistrz bid and a rada bid in one town in 2024 arrive as two
 * indistinguishable rows, and keeping only one loses a candidacy. Each row
 * takes one stored edge - the n-th of a job's identity, the copy a candidacy
 * agrees with best (`preferredCopy`) - so re-sending the payload maps each row
 * back onto the edge it made last time and the collection stops at
 * `max(rows in the payload, edges already stored)` - never fewer, never more.
 *
 * Says what it did to the edge as well as which one it is (`EdgeOutcome`),
 * because only this function knows which of the three ways it went.
 */
async function findEdgeOrCreate(
  ctx: Context,
  edge: Edge,
  /** Whether a change to an edge that already exists may be written straight
   * out, rather than left for a reviewer. See `createElection`. */
  vouched: boolean = false,
  /** Whether the relation itself needs no reviewer: a new edge is written
   * approved and live, and a stored one still waiting for its first review is
   * approved and put live as it stands. See `verifiedEmployments`. */
  verified: boolean = false,
): Promise<EdgeOutcome> {
  // Counted before the first await, so the concurrent employments dispatched
  // through Promise.all cannot interleave between the read and the write.
  const identity = edgeIdentity(edge);
  const occurrence = ctx.edgeOccurrences.get(identity) ?? 0;
  ctx.edgeOccurrences.set(identity, occurrence + 1);

  const { same, enrichable, ids, documents } = await findEdgeMatches(
    ctx.db,
    edge,
  );
  // A run in a place and election the page had taken off as somebody else's
  // goes nowhere: not onto the removed copy, not beside it.
  if (removedAsSomebodyElses(edge, documents.values())) {
    return { edgeId: "", created: false, published: false, removed: true };
  }

  let existing: string | undefined;
  /** Further copies of the same fact, which no row of the payload takes. */
  let spare: string[] = [];
  let candidate: { id: string; stored: Record<string, unknown> } | undefined;
  if (edgeSemantics(edge.type).enrichable) {
    // The copy that is this row's own, out of those no earlier row has taken
    // (`preferredCopy`). Position cannot say which that is: for a type that
    // can be enriched, which copies count as `same` depends on what the row
    // says - a won copy is the same as a won row and only enrichable by a
    // blank one - so the n-th row of one identity and the n-th of another are
    // indexing different lists. A claim can be read instead of counted
    // because these rows are placed one after another (`createElection`), not
    // through `Promise.all` as the employments are.
    const copy = preferredCopy(
      edge,
      [
        ...same.map((id) => ({
          id,
          stored: documents.get(id) ?? {},
          relation: "same" as const,
        })),
        ...enrichable.map((c) => ({ ...c, relation: "enriches" as const })),
      ].filter((c) => !ctx.claimedEdgeIds.has(c.id)),
    );
    if (copy?.relation === "same") existing = copy.id;
    else candidate = copy;
  } else if (edgeSemantics(edge.type).kind === "state") {
    // A pair is one fact however often a payload names it - an article cited
    // twice is cited - so every row of it is the edge stored for it, or the one
    // an earlier row of this request wrote. Counted as copies the way a job's
    // rows are, a second row would find no copy left for itself and create a
    // second edge saying the first one's fact; and while every copy of a state
    // edge had the one id, the search below for a free one never ended.
    existing =
      same[0] ??
      [...ctx.claimedEdgeIds].find(([, claim]) => claim === identity)?.[0];
  } else {
    // The n-th row of this identity onto the n-th stored edge that says it,
    // out of those no *other* identity has taken.
    //
    // Both halves are needed and they are about different collisions. Skipping
    // what another row has taken is what stops a bare row re-taking an edge an
    // earlier row of another identity took. Counting by `occurrence` is what
    // tells two rows of the *same* identity apart, and it has to be the
    // counter rather than the claim, because the employments are dispatched
    // through `Promise.all` and both would read the pool before either wrote
    // to it.
    //
    // Applying both to one list was the bug: a same-identity claim advanced
    // the position once by being counted and again by being filtered, so two
    // identical rows against two identical stored edges took the first,
    // skipped the second and wrote a duplicate. Matching k rows needed 2k-1
    // stored edges. Round-tripping the 31 August export found 826 identity
    // groups with a repeat, across 605 people, that a re-upload would have
    // grown by 839 edges before settling.
    const copies = same.filter(
      (id) => (ctx.claimedEdgeIds.get(id) ?? identity) === identity,
    );
    existing = copies[occurrence];
    // Known to the last row of the identity alone: the rows sent off together
    // were all counted before the first got past the read above.
    if (occurrence + 1 === ctx.edgeOccurrences.get(identity)) {
      spare = copies.slice(occurrence + 1);
    }
  }
  if (existing) {
    ctx.claimedEdgeIds.set(existing, identity);
    // A job stored twice ends in both copies. The page shows both, and the one
    // left open would say the job is still held.
    for (const id of spare) {
      const copy = documents.get(id);
      if (copy?.deleted === true || endOf(copy?.end_date) !== null) continue;
      await fillAnnotations(ctx, id, copy, edge, false);
    }
    const published = verified && (await approveVerifiedEdge(ctx, existing));
    await fillAnnotations(
      ctx,
      existing,
      documents.get(existing),
      edge,
      published,
    );
    return { edgeId: existing, created: false, published };
  }

  // Nothing says this, but something may say a poorer version of it. Only
  // reachable for an `enrichable` type, and those are resolved in a sequential
  // loop, so the read above cannot interleave with another row's claim the way
  // the concurrent employments would.
  if (candidate) {
    ctx.claimedEdgeIds.set(candidate.id, identity);
    // A removed copy takes the row and nothing more: whoever removed it said
    // what it is, and a proposal against it would only wait in the queue.
    if (candidate.stored.deleted === true) {
      return { edgeId: candidate.id, created: false, published: false };
    }
    const edgeRef = ctx.db.collection("edges").doc(candidate.id);
    const enriched = enrichedEdge(
      withoutInternalFields(candidate.stored),
      edge,
    );

    // A revision that adds nothing but what PKW records outright - the result,
    // the office a „Samorząd" candidacy was for - is written out rather than
    // proposed: there is no judgement in it for a reviewer to make, and 15,681
    // stored candidacies are waiting to be told what happened to them, 12,941
    // which seat they were. Anything else in the same revision - above all a
    // committee the curated table does not recognise - is proposed, and the
    // recorded facts go out without it (below).
    const recordedOnly = addsOnlyRecordedFacts(candidate.stored, edge);
    if (vouched || recordedOnly || ctx.autoapprove) {
      createRevisionTransaction(
        ctx.db,
        ctx.batch,
        ctx.user,
        edgeRef,
        enriched,
        {
          automatic: true,
          approve: true,
          // Carried across rather than decided here, so learning a committee
          // neither publishes a candidacy that was awaiting review nor hides one
          // that was live - and does not drop the votes cast on it either.
          stored: candidate.stored,
        },
      );
    } else {
      // A reviewer's answer to this offer stands: the same key is the same
      // ask, so one approved or rejected is left as it is rather than asked
      // again on every send. See `proposeRevisionTransaction`.
      const { outcome } = await proposeRevisionTransaction(
        ctx.db,
        ctx.batch,
        ctx.user,
        edgeRef,
        enriched,
        {
          automatic: true,
          // What the edge would assert, not the text it would say it in: PKW
          // writes one committee in whatever case that year's file had, and
          // re-filing the same offer under every spelling is how a review queue
          // fills up with duplicates of itself.
          key: identity,
        },
      );
      ctx.proposals[outcome] = (ctx.proposals[outcome] ?? 0) + 1;

      // The office and the result do not wait for it. They rode in the one
      // proposal until 2026-10-24, so a page kept „Samorząd” for as long as
      // its committee waited for a reviewer; now they are written out as an
      // approved revision, and the proposal stays an offer of the committee
      // on top. Left out where:
      // - a reviewer has answered this offer, and their answer stands for all
      //   of it;
      // - the copy is removed, which stays as its reviewer left it;
      // - the copy would still not say which office it was for - a 2024 one
      //   with none could be the European run - since a candidacy revision
      //   without one is what `test_required_field_present[election.position]`
      //   counts, and a night past its budget holds the upload.
      const recorded = withRecordedFacts(
        withoutInternalFields(candidate.stored),
        edge,
      );
      if (
        recorded?.position &&
        outcome !== "decided" &&
        candidate.stored.deleted !== true
      ) {
        createRevisionTransaction(
          ctx.db,
          ctx.batch,
          ctx.user,
          edgeRef,
          recorded,
          { automatic: true, approve: true, stored: candidate.stored },
        );
      }
    }
    // Written onto with the visibility it had, so nothing went live.
    return { edgeId: edgeRef.id, created: false, published: false };
  }

  // A new document, at an id no other edge holds (`claimFreeEdgeRef`).
  const edgeRef = await claimFreeEdgeRef(ctx, edge, identity, occurrence, ids);
  const published = ctx.autoapprove || verified;
  createRevisionTransaction(ctx.db, ctx.batch, ctx.user, edgeRef, edge, {
    automatic: true,
    approve: published,
    published,
  });
  if (verified) {
    console.info(
      `[ingest] approved employment ${edgeRef.id} on its register entry`,
    );
  }
  return { edgeId: edgeRef.id, created: true, published };
}

/** The document a new edge is written to: the first id from the row's own copy
 * on (`edgeDocumentId`) that no other edge holds, claimed for the row so that
 * no later row takes it.
 *
 * Normally that is the row's own copy. It is not where the id is held already,
 * since `createRevisionTransaction` ends in a `set` and replaces whatever is
 * there:
 * - by an edge between the same pair (`ids`). An enriched edge keeps the id it
 *   was created under while its fields move on, so a later row carrying less
 *   can hash straight back onto it and erase the committee written there.
 * - by an edge between another pair, which only a read by id finds. A split or
 *   a merge moves an edge by re-pointing its end and leaves its id alone, so
 *   `edge_<page>_...` can join another page, and the page it left restating
 *   the fact hashes onto it. Written over, the edge went back, as a draft:
 *   Józef Pilch's 2024 sejmik run went back to his Będzin namesake on
 *   2026-10-08, five weeks after the 08-31 split gave it to him, and on 09-10
 *   a board seat went back to a namesake without its approved revision. Now
 *   the old page gets an edge of its own, which a reviewer removes like any
 *   other, and the moved one stays where it was put. The new one is written as
 *   any new edge is: a draft, or live where the page's register entry vouches
 *   for its jobs (`verifiedEmployments`).
 * - by another row of this request, whose write is still in the batch where no
 *   read sees it. The employments are placed concurrently, so the claim is
 *   looked at again after the read and made before anything else runs.
 */
async function claimFreeEdgeRef(
  ctx: Context,
  edge: Edge,
  identity: string,
  occurrence: number,
  ids: Set<string>,
): Promise<FirebaseFirestore.DocumentReference> {
  for (let copy = occurrence; ; copy++) {
    const id = edgeDocumentId(edge, copy);
    if (ids.has(id) || ctx.claimedEdgeIds.has(id)) continue;
    const edgeRef = ctx.db.collection("edges").doc(id);
    if ((await edgeRef.get()).exists || ctx.claimedEdgeIds.has(id)) continue;
    ctx.claimedEdgeIds.set(id, identity);
    return edgeRef;
  }
}

/** What `findEdgeOrCreate` did with one row.
 *
 * Its callers used to get the edge's id and nothing else, and reported every
 * job and candidacy as `created: false` - so the night's „nowych zatrudnień”
 * read 0 whatever it wrote. On 10-10 it read 0 for a night that created 15
 * pages, and 0 for the KARR request that created 38. The uploader counts
 * what this says.
 */
type EdgeOutcome = {
  edgeId: string;
  /** No stored edge said this, or a poorer version of it, so a new document
   * was written. A stored edge the row only fills in or proposes a change to
   * is not new, and neither is a removed one the row restates. */
  created: boolean;
  /** The request put the edge on the site without a reviewer: a new one
   * written live (`verified` or `autoapprove`), or a stored one still waiting
   * for its first review that `approveWaitingEdge` approved. False for an
   * edge already live, which nothing here changed the visibility of. */
  published: boolean;
  /** Not placed at all, `edgeId` empty: a candidacy in a place and election
   * the page had taken off as somebody else's (`removedAsSomebodyElses`). */
  removed?: boolean;
};

/** Writes onto a stored edge what the row says about the same episode and the
 * edge does not say yet: a job's end, on a job stored while it was held.
 *
 * The row matched the edge on every field that says which episode it is, so
 * the end is not a second spell but this one, closed since. Read as an exact
 * match and nothing more, it was dropped: Anna Konieczyńska's KARR board seat
 * was stored open on 2026-05-28, the register closed it on 2026-08-25, and
 * the payloads saying so left the seat on her page as current. Only blanks
 * are filled (`enrichedEdge`), so an end somebody typed in stands. An end only
 * an import wrote is the register's word as an earlier run read it, and an
 * end the row gives replaces it (`importedEnd`). A removed edge is left as it
 * is.
 *
 * The write keeps the edge's review state. A job that is live, or approved,
 * shows its document, so the revision behind it is approved with the change -
 * as an update to a live person is. A job still waiting for its first review
 * takes the end as a waiting revision it holds, which is the one a reviewer,
 * or `approveWaitingEdge` once the person is verified, then puts live.
 * `published` says `approveWaitingEdge` has just done that in this batch.
 *
 * What it does not write it reports (`droppedEnd`), so a disagreement between
 * the register and the site is logged by the uploader rather than lost.
 */
async function fillAnnotations(
  ctx: Context,
  edgeId: string,
  stored: Record<string, unknown> | undefined,
  edge: Edge,
  published: boolean,
) {
  if (!stored) return;
  const document = published ? { ...stored, published: true } : stored;
  const dropped = droppedEnd(edgeId, stored, edge);
  // A row with no end does not reopen the job: the night's drop check reads a
  // revision without the end as an erased field.
  if (
    dropped?.reason === "kept" &&
    dropped.sent !== null &&
    (await importedEnd(ctx, edgeId, stored))
  ) {
    writeOntoJob(ctx, edgeId, document, {
      ...withoutInternalFields(stored),
      end_date: edge.end_date,
    });
    console.info(
      `[ingest] corrected the end of employment ${edgeId}: ` +
        `${dropped.stored} -> ${dropped.sent}`,
    );
    return;
  }
  if (dropped) ctx.dropped.push(dropped);
  if (stored.deleted === true) return;
  if (!addsOnlyAnnotations(stored, edge)) return;
  writeOntoJob(
    ctx,
    edgeId,
    document,
    enrichedEdge(withoutInternalFields(stored), edge),
  );
}

/** Writes `data` onto a stored job, keeping its review state (`fillAnnotations`). */
function writeOntoJob(
  ctx: Context,
  edgeId: string,
  document: Record<string, unknown>,
  data: Record<string, unknown>,
) {
  createRevisionTransaction(
    ctx.db,
    ctx.batch,
    ctx.user,
    ctx.db.collection("edges").doc(edgeId),
    data,
    {
      automatic: true,
      approve:
        ctx.autoapprove ||
        pageIsPublic(document) ||
        approvedRevisionId(document.revision_id) !== undefined,
      stored: document,
    },
  );
}

/** Whether a stored job's end is one only an import wrote, which the row's
 * may replace (decision on 2026-11-18).
 *
 * Every revision stating the end has `update_automatic`, and at least one
 * does: an end a person wrote or restated stands, and so does one no revision
 * accounts for. A job with a rejected revision is a reviewer's and stays as
 * it is.
 *
 * Most such ends are the spring 2026 uploads', which folded a person's spells
 * at one company into one, from the first start to the last end.
 */
async function importedEnd(
  ctx: Context,
  edgeId: string,
  stored: Record<string, unknown>,
): Promise<boolean> {
  const revisions = await edgeRevisions(ctx.db, edgeId);
  if (revisions.some((revision) => revision.status === "rejected")) {
    return false;
  }
  const kept = endOf(stored.end_date);
  const stating = revisions.filter(
    (revision) =>
      endOf(
        (revision.data as Record<string, unknown> | undefined)?.end_date,
      ) === kept,
  );
  return (
    stating.length > 0 &&
    stating.every((revision) => revision.update_automatic === true)
  );
}

/** The job end a row states that differs from a stored one, if there is one:
 * reported, unless the stored end is one `fillAnnotations` replaces.
 *
 * A job's only: in a register row a blank end is a statement - the register
 * lists the job as current - where a blank `elected` says nothing at all. So a
 * row with no end against a stored one counts as well; it is how an end a
 * crawl once stamped shows up against a register that never said it.
 */
function droppedEnd(
  edgeId: string,
  stored: Record<string, unknown>,
  edge: Edge,
): DroppedChange | undefined {
  if (edge.type !== "employed") return undefined;
  const kept = endOf(stored.end_date);
  const sent = endOf(edge.end_date);
  if (kept === sent) return undefined;
  if (stored.deleted === true) {
    return { edgeId, field: "end_date", stored: kept, sent, reason: "removed" };
  }
  // A blank the row fills in is written, not dropped.
  if (kept === null) return undefined;
  return { edgeId, field: "end_date", stored: kept, sent, reason: "kept" };
}

/** An end as the two sides can be compared by: the edit form's "" is none. */
function endOf(value: unknown): string | null {
  if (value === undefined || value === null || value === "" || value === false)
    return null;
  return String(value);
}

/** The person's stored employments, when this payload may put the person's
 * jobs on the site without a reviewer; undefined when it may not.
 *
 * A person who is already published, and whose page is linked to a register
 * entry, needs nobody to review the jobs that entry lists: the register is the
 * source, and the link is what says the entry is this person. So:
 *
 * 1. The page is live. Publishing a person is a reviewer's decision about who
 *    they are; a draft has had no such decision.
 * 2. The payload is that register entry's: the page's `rejestrIo` names the
 *    payload's entry (`registerEntry`), or the page has none and adopts the
 *    payload's now. A page linking a different entry is never verified,
 *    whatever matched it.
 * 3. The payload restates at least one job the page already shows - the same
 *    company, role and start date as one of its live employments.
 *
 * The third is what makes the second worth anything when the link is new. A
 * page without one gets it from this very request on nothing but a name
 * (`lookupPersonDoc`; `people_merged` sends `korytaId` for a name that fits a
 * single page), and the revision carrying it is approved because the page is
 * live - so "the approved revision has the link" would hold for a namesake as
 * well. That is the case this rule was first asked about: Łukasz Żelewski's
 * page had no register link until the 10-06 run adopted one by name, in the
 * request that added his KGHM seat. What vouched for him was the rest of that
 * payload - four of its seven jobs were on his page already, published since
 * March, and the other three are the ones a reviewer approved by hand within
 * the half hour. A namesake's entry restates nothing a reviewer published, and
 * the right person's nearly always does: of the 970 published pages the 10-06
 * run's payloads reach with the page's own register entry or a new one, 802
 * restate a live job. Of the 572 adopting the link, 135 restate none. Those
 * wait for a reviewer, and once one of their jobs is published the next run
 * takes the rest.
 *
 * The stored employments come back with the answer because they are read for
 * it anyway, and approving a stored edge needs its document.
 *
 * A payload with no register entry - somebody only an odpis names, found by
 * name and birth date - is never verified: the PESEL that identifies them
 * stays in the pipeline, and a name and a date are what a namesake has too.
 */
async function verifiedEmployments(
  ctx: Context,
  personDoc: FirebaseFirestore.DocumentSnapshot | undefined,
  body: PersonRequest,
  companyIDs: (string | undefined)[],
): Promise<Map<string, FirebaseFirestore.DocumentData> | undefined> {
  const stored = personDoc?.data();
  if (!personDoc || !stored || !pageIsPublic(stored)) return undefined;
  if (!body.rejestrIo) return undefined;
  const linked = registerEntry(stored.rejestrIo);
  if (linked && linked !== registerEntry(body.rejestrIo)) return undefined;

  const snapshot = await ctx.db
    .collection("edges")
    .where("source", "==", personDoc.id)
    .where("type", "==", "employed")
    .get();
  const employments = new Map<string, FirebaseFirestore.DocumentData>(
    snapshot.docs.map((doc) => [doc.id, doc.data()]),
  );

  const shown = new Set<string>();
  for (const edge of employments.values()) {
    if (pageIsPublic(edge)) shown.add(edgeIdentity(edge as EdgeLike));
  }
  const restated = body.companies.filter((employment, index) => {
    const companyId = companyIDs[index];
    return (
      companyId !== undefined &&
      shown.has(
        edgeIdentity(employmentEdge(personDoc.id, employment, companyId)),
      )
    );
  }).length;
  if (restated === 0) return undefined;

  console.info(
    `[ingest] ${body.name}: jobs verified by ${body.rejestrIo} (${restated} already published)`,
  );
  return employments;
}

/** Approves and publishes a stored employment the payload restates, if it is
 * still waiting for its first review (`approveWaitingEdge`, which the
 * declarations automation shares).
 *
 * That is how a job left for a reviewer reaches the site once its person is
 * verified: one sent before this rule existed, or before a reviewer published
 * the job that corroborates the link.
 *
 * Whether it published the job, which `fillAnnotations` needs to know: a job
 * learning its end in the same request goes live with it.
 */
async function approveVerifiedEdge(
  ctx: Context,
  edgeId: string,
): Promise<boolean> {
  const stored = ctx.verifiedEmployments?.get(edgeId);
  if (!stored) return false;
  const published = await approveWaitingEdge(
    ctx.db,
    ctx.batch,
    edgeId,
    stored,
    ctx.user,
  );
  if (published) console.info(`[ingest] approved waiting employment ${edgeId}`);
  return published;
}
