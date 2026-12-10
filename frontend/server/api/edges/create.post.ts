import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { z } from "zod";
import { getUser } from "~~/server/utils/auth";
import { mayApproveOwnChange } from "~~/server/utils/trialAdmins";
import {
  createRevisionTransaction,
  sameStoredValue,
} from "~~/server/utils/revisions";
import { recordAudit } from "~~/server/utils/audit";
import {
  edgeRevisions,
  publishEdgeInBatch,
  resolveEdgeEndpoints,
} from "~~/server/utils/edgePublication";
import { edgeDocumentId } from "~~/server/utils/edges";
import { fileApprovedParties } from "~~/server/utils/pageParties";
import { BLOG_EDITOR_ONLY, BLOG_URL_NOT_A_SOURCE } from "~~/shared/blog";
import { edgeTypes, isBlogPostNode, pageIsPublic } from "~~/shared/model";
import type { Edge, ElectionPosition, ExtractionFact } from "~~/shared/model";
import { factEdgeRule } from "~~/shared/factPromotion";
import { electionPositions } from "~~/shared/misc";

const bodyValidator = z.object({
  /** Checked against the declared types. It used to be any truthy string, so a
   * typo stored an edge of a type nothing renders, nothing dedupes - it falls
   * to the `authored` default in `EDGE_SEMANTICS` - and no migration knows
   * about. */
  type: z.enum(edgeTypes),
  source: z.string().min(1),
  target: z.string().min(1),
  name: z.string().optional(),
  content: z.string().optional(),
  text: z.string().optional(),
  start_date: z.string().nullable().optional(),
  end_date: z.string().nullable().optional(),
  references: z.array(z.string().min(1)).optional(),
  party: z.string().optional(),
  committee: z.string().optional(),
  /** A declared office, or blank. The form sends "" for every box it left
   * empty, so an empty string has to stay acceptable - what is refused is a
   * value that is neither. */
  position: z
    .string()
    .refine(
      (value) =>
        value === "" || electionPositions.includes(value as ElectionPosition),
      "Nieznane stanowisko wyborcze.",
    )
    .optional(),
  elected: z.boolean().optional(),
  end_reason: z.string().optional(),
  term: z.string().optional(),
  by_election: z.boolean().optional(),
  update_automatic: z.boolean().optional(),
  /** The extracted fact this relation is being made from, when it is one.
   *
   * The fact then records which relation it became, so every card that draws
   * it - on the person's page, in the review queue, on the article's page -
   * says so instead of offering the same promotion to the next reader, who
   * would pick the far end afresh and could land a second relation beside the
   * first. */
  extraction: z.string().min(1).optional(),
  /** Puts the relation on the site as it is added, where both its ends are
   * live. Honoured for an admin only: anybody else's stays a draft. */
  publish: z.boolean().optional(),
});

export default defineEventHandler(async (event) => {
  const body = bodyValidator.parse(await readBody(event));

  const user = await getUser(event);

  const db = getFirestore(getApp(), "koryta-pl");

  const revisionData = {
    source: body.source,
    target: body.target,
    type: body.type,
    name: body.name || "",
    content: body.content || body.text || "",
    start_date: body.start_date || null,
    end_date: body.end_date || null,
    references: body.references || [],
    party: body.party || "",
    committee: body.committee || "",
    position: (body.position || "") as ElectionPosition | "",
    // Null rather than false for a box nobody ticked. `false` is the one
    // value here that would read as a claim - "stood and did not take the
    // seat" - about a named person, made by a form the contributor never
    // touched, and 15 stored candidacies say it for that reason alone. And
    // only on a candidacy: the dialog keeps a ticked box across a change of
    // mind, so a win can arrive riding on the employment picked after it.
    elected: body.type === "election" && body.elected === true ? true : null,
    // Why the mandate ended, only with the day it did: the form asks for it
    // beside that day and nowhere else.
    end_reason:
      body.type === "election" && body.end_date
        ? body.end_reason?.trim() || null
        : null,
    term: body.term || "",
    by_election: !!body.by_election,
    update_automatic: body.update_automatic || undefined,
  };

  // Derived from the relation's identity rather than allocated at random, so
  // that stating the same thing twice lands on one document. The form could
  // always be submitted twice, and promoting the same extracted fact twice is a
  // second button that does it - both used to leave two edges saying one thing,
  // which every count and every graph then drew twice. `edgeDocumentId` is the
  // rule the ingest paths already store by.
  // Spelled out rather than handed `revisionData`, which stores `null` for a
  // blank date where `Edge` declares the field optional. `edgeDocumentId` reads
  // undefined, null and "" alike, so the two agree on the id either way; this
  // just says so in the types. Every discriminator any edge type declares is
  // here - see `EDGE_SEMANTICS`.
  const edgeRef = db.collection("edges").doc(
    edgeDocumentId({
      source: revisionData.source,
      target: revisionData.target,
      type: revisionData.type,
      name: revisionData.name,
      content: revisionData.content,
      start_date: revisionData.start_date ?? undefined,
      end_date: revisionData.end_date ?? undefined,
      party: revisionData.party,
      committee: revisionData.committee,
      position: revisionData.position || undefined,
      term: revisionData.term,
    }),
  );

  // A post's mentions are its group, the blog editor's to change, and one
  // pointing at a post would make it a hub joining every member. Tagged into
  // a topic, a post would draw every member into the topic's graph.
  if (body.type === "mentions" || body.type === "tagged") {
    const ends = await db.getAll(
      db.collection("nodes").doc(body.source),
      db.collection("nodes").doc(body.target),
    );
    if (ends.some((end) => isBlogPostNode(end.data()))) {
      throw createError({ statusCode: 409, message: BLOG_EDITOR_ONLY });
    }
  }
  // Nor is a post what a relation rests on, as on /api/edges/[id]/references.
  if (revisionData.references.length > 0) {
    const sources = await db.getAll(
      ...revisionData.references.map((id) => db.collection("nodes").doc(id)),
    );
    if (sources.some((source) => isBlogPostNode(source.data()))) {
      throw createError({ statusCode: 422, message: BLOG_URL_NOT_A_SOURCE });
    }
  }

  // A promotion is checked against the fact before anything is written: the
  // relation has to be the one the fact's kind becomes (`factEdgeRule`, the
  // rule the card offers the button by), from the person the fact was matched
  // to, to a node of the kind that rule asks for that exists. What this stops
  // is a fact marked by a relation it could not have become - a party
  // membership, a relation from somebody else, or one to a made-up id. It does
  // not stop a signed-in caller from tying a fact to another real relation of
  // that person of the same kind, which costs nothing but the fact's button;
  // a relation it creates is a draft an administrator reviews, as ever.
  const factRef = body.extraction
    ? db.collection("extractions").doc(body.extraction)
    : undefined;
  if (factRef) {
    const fact = await factRef.get();
    const factData = fact.data() as ExtractionFact | undefined;
    const rule = factData ? factEdgeRule(factData) : undefined;
    if (
      !factData ||
      !rule ||
      factData.personNodeId !== body.source ||
      rule.edgeType !== body.type
    ) {
      throw createError({
        statusCode: 400,
        message: "Z tego faktu nie powstanie takie powiązanie.",
      });
    }
    const target = await db.collection("nodes").doc(body.target).get();
    if (!target.exists || target.data()?.type !== rule.targetType) {
      throw createError({
        statusCode: 400,
        message: "Nie ma w bazie takiej drugiej strony powiązania.",
      });
    }
  }
  // An array rather than one id: the reader picks the far end, so two readers
  // can make two different relations of one fact, and each should be findable
  // from it. /api/edges/delete takes an id back out when it removes the edge.
  const promoted = { promotedEdgeIds: FieldValue.arrayUnion(edgeRef.id) };

  // The rule /api/edges/publish refuses by. Here it leaves a draft instead:
  // the admin typed a relation, and it waits with the page that is not live.
  const publish =
    body.publish === true &&
    (await mayApproveOwnChange(user)) &&
    (
      await resolveEdgeEndpoints(db, [
        { id: edgeRef.id, source: body.source, target: body.target },
      ])
    ).get(edgeRef.id)?.publishable === true;

  /** What /api/edges/publish does once a relation is live: the parties of a
   * candidacy join its person's page, and the cached answers go. */
  const afterPublishing = async (data: object) => {
    await fileApprovedParties(db, user, [
      { id: edgeRef.id, data: data as Edge },
    ]);
    await useStorage("cache").clear("nitro:handlers");
  };

  // Already there: hand back the id rather than writing over it. A `set`
  // through `createRevisionTransaction` would replace the stored document, and
  // with it whether the relation is published and everything counted on it - so
  // re-adding a live relation would quietly take it off the site. The fact
  // still records a live one: the relation it says is in the graph either way.
  // One an administrator removed is not in the graph, so the fact is left as
  // it was and the caller told why nothing happened - recreating it here would
  // undo the removal without anybody reviewing it.
  const existing = await edgeRef.get();
  if (existing.exists) {
    if (existing.data()?.deleted === true) {
      return { id: edgeRef.id, created: false, deleted: true };
    }
    if (factRef) await factRef.update(promoted);
    const stored = existing.data() ?? {};
    // Only a draft that says all that was typed. Its id leaves out an end date
    // and the sources, and names the ends it was made with: a split or a merge
    // moves a relation without changing it.
    const saysIt = Object.entries(revisionData).every(
      ([field, value]) =>
        !value ||
        (Array.isArray(value) && value.length === 0) ||
        sameStoredValue(value, stored[field]),
    );
    if (publish && saysIt && !pageIsPublic(stored)) {
      const batch = db.batch();
      const revisions = await edgeRevisions(db, edgeRef.id);
      publishEdgeInBatch(db, batch, edgeRef, stored, revisions, user);
      await batch.commit();
      await afterPublishing(stored);
    }
    return { id: edgeRef.id, created: false };
  }

  const batch = db.batch();
  if (factRef) batch.update(factRef, promoted);
  // `published` said out loud on a draft too, not left off. Both readings hide
  // the relation - `pageIsPublic` wants the flag to be `true` - but Firestore
  // matches no filter against a field a document does not have, so an edge
  // written without it is invisible to `where("published", "==", false)` and
  // would never reach the queue in /admin/krawedzie that is supposed to find
  // it. Same reasoning as /api/revisions/create for a brand new node.
  const { revisionRef } = createRevisionTransaction(
    db,
    batch,
    user,
    edgeRef,
    revisionData,
    { approve: publish, published: publish },
  );
  if (publish) {
    recordAudit(
      db,
      {
        action: "publish",
        collection: "edges",
        target_id: edgeRef.id,
        revision_id: revisionRef.id,
        user: user.uid,
      },
      batch,
    );
  }

  await batch.commit();
  if (publish) await afterPublishing(revisionData);

  return { id: edgeRef.id, created: true };
});
