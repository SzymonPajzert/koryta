import { getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { getUser, requireDatascience } from "~~/server/utils/auth";
import {
  createRevisionTransaction,
  revisionChangesNothing,
  withoutInternalFields,
} from "~~/server/utils/revisions";
import {
  companyRequestSchema,
  type CompanyRequest as Request,
} from "#shared/api";
import {
  approvedRevisionId,
  asArray,
  pageIsPublic,
  type EdgeType,
} from "#shared/model";
import { withRegisterFactsFrom } from "#shared/companyCategories";
import {
  edgeDocumentId,
  findEdge,
  findEdgeMatches,
} from "~~/server/utils/edges";
import { lookupCompanyByKrs } from "~~/server/utils/companies";

/** The site's „Skarb Państwa" node.
 *
 * A Firestore document id in the source, which is not something to do lightly -
 * but it is the only handle this node has. The Treasury is not in KRS, so it
 * has no `krsNumber`; it is not a territory, so it has no `teryt`; and matching
 * on the name would silently stop linking the day somebody renames it, which is
 * exactly the failure this is meant to end. The id cannot change: it is what
 * every `owns` edge already stored against it points at.
 *
 * Hardcoded on this side of the wire rather than sent in the payload, because a
 * document id is the site's business and the pipelines have no way to know it.
 * `entities.company_bodies` and `scrapers.map.jst` name the Treasury with a
 * sentinel instead, and `owner_skarb_panstwa` carries it here.
 */
export const SKARB_PANSTWA_NODE_ID = "qMsAXmM5nDGNdUqmQpWR";

/** The name the pipelines give the Treasury where an owner has to have one. */
const SKARB_PANSTWA = "SKARB PANSTWA";

/** The pages of the owners that are in neither KRS nor TERYT, by the name the
 * pipelines give each. By id for the reasons above. KOWR and KZN hold their
 * companies' shares for the Treasury, and the company names the body (decision
 * on 2026-12-23). `scripts/seed-emulator.ts` has none of the three. */
export const OWNER_BODIES: Record<string, string> = {
  [SKARB_PANSTWA]: SKARB_PANSTWA_NODE_ID,
  KOWR: "etKUYxK5UkYlmPrysKX6",
  KZN: "ndXpZ7SVpZkqr79yiyhO",
};

export default defineEventHandler(async (event) => {
  console.info("Handling ingest/company.post");
  const body: Request = await readValidatedBody(event, (body) =>
    companyRequestSchema.parse(body),
  );
  // The same gate as /api/ingest/person. What this writes goes straight onto
  // the node under an automatic revision nobody reviews, so without it any
  // signed-in account could rename or publish a company. The only caller is
  // `data/pipelines/src/uploader.py`, with a datascience token.
  const user = requireDatascience(await getUser(event));
  const db = getFirestore(getApp(), "koryta-pl");

  const {
    ref: nodeRef,
    publish,
    stored,
  } = await findCompanyByKRS(db, body.krs, true);
  // Layered over what is already stored: a payload carries only the fields the
  // scrapers found, and the revision is written to the node wholesale. Taken
  // from the document the KRS lookup has already read, rather than asking for
  // it a second time.
  const revisionData: Record<string, unknown> = {
    ...withoutInternalFields(stored ?? {}),
    name: body.name,
    type: "place",
    krsNumber: body.krs,
  };
  // A name a person gave the company wins, on the terms `isPublic` and
  // `categories` do below. The pipelines send the register's name with the
  // town, so a payload would put "Stawy Milickie (Ruda Sułowska)" back over
  // the "Stawy Milickie" somebody typed, and "Polskie LNG (Świnoujście)" over
  // the "Polskie LNG (wykreślone)" that says what the register no longer does.
  // `nameSource` is set by `/api/revisions/create` when a proposal changes the
  // name, and on a page a person creates.
  if (revisionData.nameSource === "manual" && stored?.name) {
    revisionData.name = stored.name;
  }
  if (body.activity && body.activity.length > 0) {
    revisionData.activity = body.activity;
  }
  // Worked out by the pipelines rather than here - see
  // `data/pipelines/src/entities/company_categories.py`. An empty array is a
  // real answer ("this company is in no sector we track") and is written; an
  // absent one means the payload did not compute categories at all and leaves
  // whatever is stored alone.
  //
  // A human answer wins permanently, on the same terms as `isPublic` below:
  // the pipelines see PKD codes, and a code is a claim about activity, not
  // about a sector. Only about the sectors, though. „Skarb Państwa” comes from
  // Prokuratoria's list, which is no less right on a page somebody has edited,
  // so the payload's owner replaces the stored one even there - PGE was pinned
  // to „Energetyka” by hand before the category existed, and no upload could
  // have filed it under the Treasury. The same goes for „W likwidacji” and „W
  // upadłości”, which the register's name says.
  if (body.categories !== undefined) {
    revisionData.categories =
      revisionData.categoriesSource === "manual"
        ? withRegisterFactsFrom(
            asArray<string>(revisionData.categories as string[] | undefined),
            body.categories,
          )
        : body.categories;
  }
  // Which organ supervises the company, on the same terms as `categories`: an
  // empty string is a real answer and an absent one leaves the stored value
  // alone. No `...Source: "manual"` escape hatch, unlike `categories` and
  // `isPublic` below - those exist because a person can know something the
  // register cannot show, and here the register *is* the answer. The value
  // follows from `formaPrawna`, so a wrong one is a bug in
  // `entities/company_bodies.py` rather than something to correct per company.
  //
  // Cleared rather than stored as "": absent is what every ordinary company
  // says, so writing an empty marker onto 3,900 nodes would be a field that
  // means nothing on all but 103 of them.
  if (body.supervisory_body !== undefined) {
    if (body.supervisory_body === "") {
      delete revisionData.supervisoryBody;
    } else {
      revisionData.supervisoryBody = body.supervisory_body;
    }
  }
  // `formaPrawna` verbatim, for display beside a hospital's board on
  // /eksploruj/szpitale. Nothing on the site reads it and decides anything -
  // what follows from the form about pay is `supervisoryBody` above, and about
  // sector is `categories`, both worked out by the pipelines.
  if (body.legal_form) revisionData.legalForm = body.legal_form;
  // The organ the register itself names, as opposed to the one the form
  // implies. Reported, never used as a rule: it is "brak" for most SPZOZ,
  // whose rada społeczna is created by statute and never filed, so it can say
  // a board is unpaid but never that one is paid. See `shared/companyOrgans.ts`
  // for why that keeps it separate from `supervisoryBody`.
  //
  // No "a human answer wins" guard, unlike `isPublic` below, and the
  // difference is where the value comes from. Ownership is something the
  // scrapers *infer* and often cannot see at all, so a human's answer has to
  // outrank theirs. The supervisory organ is something KRS publishes outright
  // and the scrapers only transcribe: there is no form on the site that writes
  // one, so there is no human answer to protect, and if the register is wrong
  // the fix belongs in the register.
  //
  // What it does need is the presence check every ingest field needs: the
  // revision is written to the node wholesale, so a payload from a pipeline
  // that predates the field must leave what is stored alone rather than clear
  // it.
  if (body.supervisory_organ)
    revisionData.supervisoryOrgan = body.supervisory_organ;
  // The company's own Wikipedia article, as the pipelines matched it by KRS
  // number - `wiki_article_for` in data/pipelines/src/analysis/interesting.py.
  // On the terms a person's link is (`updatedPerson` in ingest/person.post.ts):
  // written whenever a payload has one, but not over a link a person set or
  // took off.
  if (body.wikipedia && revisionData.wikipediaSource !== "manual") {
    revisionData.wikipedia = body.wikipedia;
  }
  // A human answer wins. KRS cannot see who owns a spółka akcyjna, so the
  // scrapers' `false` is "no evidence" rather than "privately owned", and
  // re-running an ingest must not undo somebody who knew better.
  if (
    body.is_public !== undefined &&
    revisionData.isPublicSource !== "manual"
  ) {
    revisionData.isPublic = body.is_public;
  }
  // Whether a seat here is paid, with the reason, on the same terms: a person
  // who read the statute outranks the pipelines. The empty string is the
  // pipelines withdrawing an answer of their own, so it clears the pair.
  if (
    body.paid_seats !== undefined &&
    revisionData.paidSeatsSource !== "manual"
  ) {
    if (body.paid_seats === "") {
      delete revisionData.paidSeats;
      delete revisionData.paidSeatsReason;
    } else {
      revisionData.paidSeats = body.paid_seats === "paid";
      if (body.paid_seats_reason) {
        revisionData.paidSeatsReason = body.paid_seats_reason;
      } else {
        delete revisionData.paidSeatsReason;
      }
    }
  }

  const batch = db.batch();
  // `CompaniesPayloads` re-submits every company the site already has, and most
  // runs learn nothing about most of them - the register has not moved, and the
  // categories are worked out from codes that have not moved either. Layered
  // over what is stored, such a payload produces a revision word for word the
  // same as the one the node already carries, and writing it cost a revision
  // document and a rewrite of the node per company per run. See
  // `revisionChangesNothing`, which also refuses to skip where the write would
  // repair something.
  const options = {
    automatic: true,
    approve: publish,
    stored,
    published: publish,
  };
  const changed = !revisionChangesNothing(nodeRef, revisionData, options);
  if (changed) {
    createRevisionTransaction(db, batch, user, nodeRef, revisionData, options);
  }

  const dbb = { db, batch, user, added: new Set<string>() };

  // Who holds shares, per dział 1 of the register. A company owner is looked up
  // by KRS; a gmina, powiat or województwo has no KRS and arrives as the TERYT
  // code its register name was resolved to.
  const owners = await drawOwners(
    dbb,
    body.krs,
    nodeRef.id,
    publish,
    {
      krss: body.owners,
      teryts: body.owner_teryts,
      bodies: [
        ...(body.owner_skarb_panstwa ? [SKARB_PANSTWA] : []),
        ...(body.owner_bodies ?? []),
      ],
    },
    (owner) => {
      const share = body.owner_shares?.[owner];
      return share === undefined ? {} : { share };
    },
  );
  // Which public owner it had before it was sold. After the owners, so that one
  // the register lists again is drawn as the owner it is.
  let ownersWritten = owners.written;
  for (const { krs, teryt, body: name, until } of body.former_owners ?? []) {
    const former = await drawOwners(
      dbb,
      body.krs,
      nodeRef.id,
      publish,
      {
        krss: krs ? [krs] : [],
        teryts: teryt ? [teryt] : [],
        bodies: name ? [name] : [],
      },
      () => ({ end_date: until }),
    );
    ownersWritten += former.written;
  }
  // Who set it up, where a public body did: a foundation or an association
  // holds no shares, so its founder is all the register would have to say
  // about who stands behind it, and the register does not say it. The
  // pipelines name it by hand (`PUBLIC_FOUNDERS` in
  // data/pipelines/src/scrapers/krs/researched_owners.py). Drawn as an
  // ownership edge marked `founder`, so everything that reads `owns` as "is
  // behind" (the graph, a region's companies, the public flag) reads it so too,
  // and the page lists it under „Właściciele” labelled as the founder.
  const founders = await drawOwners(
    dbb,
    body.krs,
    nodeRef.id,
    publish,
    {
      krss: body.founders,
      teryts: body.founder_teryts,
      bodies: body.founder_skarb_panstwa ? [SKARB_PANSTWA] : [],
    },
    () => ({ founder: true }),
  );
  ownersWritten += founders.written;

  // Where the company is registered. A `seat` edge, not an `owns` one: until
  // the register's shareholder lists were ingested the two were the same type
  // and it did not matter, but a region now points at both the companies seated
  // in it and the ones it holds shares in, and only one of those says where a
  // company is.
  let region: "added" | "existing" | "unknown" | undefined;
  if (body.teryt) {
    const regionNodeId = (await findRegionByTeryt(db, body.teryt))?.id;
    if (regionNodeId) {
      // A company has one registered seat, so a second one from a different
      // region is not a second fact - it is a disagreement. 13 companies on the
      // site have one: their stored seat predates the current register and is
      // simply wrong (ELZAT of Mikołów is filed under Tarnów, Centrum Medyczne
      // Żelazna of Warsaw under Olsztyn), and the register now resolves them
      // correctly.
      //
      // The correct one is reported and NOT written, rather than the stale one
      // being deleted. Deleting takes an edge's revisions with it, and
      // `functions/src/revisions.ts` creates a typeless phantom node under the
      // edge's id when the last revision for it goes - so a fix for 13 rows
      // would introduce a worse problem. They need a hand, or a migration that
      // knows about revisions; either way not silently, in an ingest.
      const conflicting = await findSeatFromAnotherRegion(
        db,
        nodeRef.id,
        regionNodeId,
      );
      if (conflicting) {
        console.warn(
          `Company krs=${body.krs} is already seated in ${conflicting}; the register says ${regionNodeId}. Leaving the stored seat alone.`,
        );
        region = "existing";
      } else {
        const added = await createEdge(
          dbb,
          regionNodeId,
          nodeRef.id,
          "seat",
          publish,
        );
        region = added ? "added" : "existing";
      }
    } else {
      // A company whose registered seat has no region node is still worth
      // ingesting for its other fields, so this is reported, not fatal.
      console.warn(
        `No region node for TERYT ${body.teryt} (krs=${body.krs}), skipping location`,
      );
      region = "unknown";
    }
  }

  await batch.commit();

  // What the request did to the company itself, so a caller submitting a few
  // thousand of them can tell a run that changed nothing from one that did. An
  // owner drawn or a stake written counts, as the page says it; the seat is
  // reported separately, and a company can be left alone while one is added.
  const company = !stored
    ? "created"
    : changed || ownersWritten > 0
      ? "updated"
      : "unchanged";

  // `unknownOwners` is reported rather than merely counted: a run in which it
  // jumps is a run where the register started naming shareholders the site does
  // not track, and the per-owner warnings above are one line each in a log of
  // 3,928 uploads. Omitted when nought, so the ordinary response is unchanged.
  return {
    id: nodeRef.id,
    code: 200,
    region,
    company,
    ...(owners.unknown > 0 ? { unknownOwners: owners.unknown } : {}),
    ...(founders.unknown > 0 ? { unknownFounders: founders.unknown } : {}),
  };
});

type DBB = {
  db: FirebaseFirestore.Firestore;
  batch: FirebaseFirestore.WriteBatch;
  user: { uid: string };
  /** Edge ids already added to this request's batch, so a payload listing the
   * same owner twice does not write the link - and a second revision of it -
   * twice over. A lookup cannot catch that: the batch is not committed yet. */
  added: Set<string>;
};

/** Links two nodes, at most once.
 *
 * The edge id is derived from what the edge represents, matching the scheme the
 * region pipeline already uses (`edge_<source>_<target>_<type>`), so re-running
 * an ingest cannot create a second copy of the same link. Edges written before
 * this carried random ids, so an existing link is looked up by its fields
 * rather than by id - an equality-only query, which Firestore serves by merging
 * single field indexes.
 *
 * Returns whether a new edge was added to the batch.
 */
async function createEdge(
  dbb: DBB,
  source: string,
  target: string,
  type: EdgeType,
  publish: boolean,
): Promise<boolean> {
  const { db, batch, user, added } = dbb;
  const edgeData = { source, target, type };

  const edgeId = edgeDocumentId(edgeData);
  if (added.has(edgeId)) {
    return false;
  }
  if (await findEdge(db, edgeData)) {
    return false;
  }
  // A seat that predates the `owns`/`seat` split is stored as `owns`, and
  // `scripts/migrate/split-seat-edges.ts` will retype it. Until that has run
  // the pair already carries the fact, so writing a `seat` edge beside it would
  // give 3,939 companies two seats - and the ingest runs nightly, so it would
  // win the race against the migration. Left alone rather than retyped here:
  // retyping is the migration's job, and it has the revisions to move too.
  if (
    type === "seat" &&
    (await findEdge(db, { source, target, type: "owns" }))
  ) {
    return false;
  }
  added.add(edgeId);

  const edgeRef = db.collection("edges").doc(edgeId);
  // Only reached when no such edge exists, so there is nothing stored to carry.
  createRevisionTransaction(db, batch, user, edgeRef, edgeData, {
    automatic: true,
    approve: publish,
    published: publish,
  });
  return true;
}

/** What an ownership edge says beyond its two ends: that it is the one from
 * whoever set up a foundation or an association, how much the owner holds, or
 * when it left. None of it takes part in the edge's id: an `owns` edge is one
 * fact per pair (`edgeSemantics`), so a stake that changed is an update of the
 * edge that is there. */
type OwnerFacts = { founder?: true; share?: number; end_date?: string };

/** Draws the edges from a company's owners, its founders or a former owner to
 * it, each with what `factsOf` says of the owner under the name the payload
 * gives it.
 *
 * Returns how many company owners it named that the site does not hold, and how
 * many edges it wrote.
 */
async function drawOwners(
  dbb: DBB,
  krs: string,
  target: string,
  publish: boolean,
  owners: { krss?: string[]; teryts?: string[]; bodies?: string[] },
  factsOf: (owner: string) => OwnerFacts,
): Promise<{ unknown: number; written: number }> {
  const { db } = dbb;
  let unknown = 0;
  let written = 0;
  const draw = async (source: string, facts: OwnerFacts) => {
    if (await drawOwner(dbb, source, target, publish, facts)) written += 1;
  };
  for (const parent of owners.krss ?? []) {
    if (!parent) continue;
    let parentRef;
    try {
      ({ ref: parentRef } = await findCompanyByKRS(db, parent, false));
    } catch {
      // The register names 238 companies as shareholders that koryta.pl does
      // not track. `findCompanyByKRS` throws a 404 for those, and the throw
      // used to escape the handler - so a company whose parent is missing was
      // rejected whole, losing its categories and its seat along with the one
      // edge that could not be drawn. 266 of 3,928 in a real run.
      //
      // Skipped rather than created: minting a place node as a side effect of
      // an ownership edge would add those 238 companies to the site, and that
      // is a decision about what the site covers, not about this request.
      console.warn(
        `Owner KRS ${parent} is not on the site (krs=${krs}), skipping the edge`,
      );
      unknown += 1;
      continue;
    }
    await draw(parentRef.id, factsOf(parent));
  }
  // The Treasury, KOWR and KZN: the owners that can only be named by a node id.
  // They have no KRS number - they are not in the register - and are not
  // territories, so there is no TERYT to resolve either. The pipeline therefore
  // sends a name and the ids live here, on the side of the wire that already
  // deals in node ids.
  for (const body of owners.bodies ?? []) {
    const bodyNodeId = OWNER_BODIES[body];
    // Checked rather than assumed. The ids are stable on production, but a
    // local stack seeded by `scripts/seed-emulator.ts` has no such nodes, and an
    // edge pointing at a document that does not exist is worse than no edge: it
    // draws on the graph as a nameless dot and `computeNodes` folds it into
    // every employee's `targetNodeIds`.
    if (
      bodyNodeId &&
      (await db.collection("nodes").doc(bodyNodeId).get()).exists
    ) {
      await draw(bodyNodeId, factsOf(body));
    } else {
      console.warn(
        `No node for the owner ${body} (${bodyNodeId}); skipping its edge for krs=${krs}`,
      );
    }
  }
  const regions = [];
  for (const owner of owners.teryts ?? []) {
    if (!owner) continue;
    const region = await findRegionByTeryt(db, owner);
    if (!region) {
      // 985 gminy have a region node because they own something; a code that
      // resolves to no node is one the region ingest has not reached yet.
      // Reported rather than fatal, the same way an unknown seat is.
      console.warn(`No region node for owner TERYT ${owner} (krs=${krs})`);
      continue;
    }
    regions.push({ ...region, facts: factsOf(owner) });
  }
  // A gmina without a page is drawn on its powiat's, and nothing of its own is
  // written there: neither its stake nor the day it left is the powiat's. Last,
  // so that a powiat which is an owner itself is drawn as one.
  regions.sort((a, b) => Number(b.exact) - Number(a.exact));
  for (const { id, exact, facts } of regions) {
    if (exact || facts.founder) await draw(id, facts);
    else if (
      !facts.end_date &&
      (await createEdge(dbb, id, target, "owns", publish))
    ) {
      written += 1;
    }
  }
  return { unknown, written };
}

/** Draws one owner's edge, or writes onto the one the pair has a stake it does
 * not say. Returns whether it wrote anything.
 *
 * An edge keeps its review state as its stake changes, and one an admin removed
 * is left as it is. A payload without a stake says nobody stated one, so the
 * stored one stands. No form writes a stake or an end onto ownership, so there
 * is no person's to keep.
 *
 * An end goes only onto an edge drawn with it, and comes off once the payload
 * names the owner again. A pair without one keeps it so: the register strikes an
 * owner out for falling under 10% as for selling, and an owner the payload no
 * longer names is not touched either; the ones the site still shows are ended
 * by hand (decision on 2026-12-23).
 */
async function drawOwner(
  dbb: DBB,
  source: string,
  target: string,
  publish: boolean,
  facts: OwnerFacts,
): Promise<boolean> {
  const { db, batch, user, added } = dbb;
  const edge = { source, target, type: "owns" as const, ...facts };
  const edgeId = edgeDocumentId(edge);
  if (added.has(edgeId)) return false;
  added.add(edgeId);

  const { same, documents } = await findEdgeMatches(db, edge);
  // Of two copies the one still shown, if either is.
  const storedId =
    same.find((id) => documents.get(id)!.deleted !== true) ?? same[0];
  if (!storedId) {
    // No such edge exists, so there is nothing stored to carry.
    createRevisionTransaction(
      db,
      batch,
      user,
      db.collection("edges").doc(edgeId),
      edge,
      { automatic: true, approve: publish, published: publish },
    );
    return true;
  }
  const stored = documents.get(storedId)!;
  const learnsStake = facts.share !== undefined && facts.share !== stored.share;
  const isBack = !!stored.end_date && !facts.end_date && !facts.founder;
  if (stored.deleted === true || !(learnsStake || isBack)) return false;
  const data = { ...withoutInternalFields(stored), ...facts };
  if (isBack) delete data.end_date;
  createRevisionTransaction(
    db,
    batch,
    user,
    db.collection("edges").doc(storedId),
    data,
    {
      automatic: true,
      approve:
        pageIsPublic(stored) ||
        approvedRevisionId(stored.revision_id) !== undefined,
      stored,
    },
  );
  return true;
}

/** Locate the company node for a KRS number.
 *
 * `publish` tells the caller whether the new revision should be approved and
 * published. To keep a migration safe, an existing company keeps its current
 * visibility: an already-public company stays public, while a still-pending
 * one is not force-published by a re-ingest. A brand-new company is published
 * as before.
 *
 * `stored` is the document as it is now, and is undefined for a company being
 * created. The caller needs it twice over - as the base the payload's fields
 * are layered onto, and as the state to carry through the `set` that writes the
 * revision - and this query has already read it, so returning it saves a second
 * read of every company in the pipeline.
 *
 * Past a removed or merged-away page with the number (`lookupCompanyByKrs`). */
async function findCompanyByKRS(
  db: FirebaseFirestore.Firestore,
  krs: string,
  createNew: boolean,
): Promise<{
  ref: FirebaseFirestore.DocumentReference;
  publish: boolean;
  stored?: Record<string, unknown>;
}> {
  const doc = await lookupCompanyByKrs(db, krs);

  if (doc) {
    const stored = doc.data() ?? {};
    return { ref: doc.ref, publish: pageIsPublic(stored), stored };
  } else if (createNew) {
    return { ref: db.collection("nodes").doc(), publish: true };
  } else {
    throw createError({
      statusCode: 404,
      message: `Company with KRS ${krs} not found`,
    });
  }
}

/** Region node for a company's TERYT code, or null when there is none.
 *
 * Codes longer than a powiat are truncated to one, which is the level the
 * region nodes are complete at. Returns null rather than throwing so a bulk
 * ingest is not aborted by a single unmappable seat. */
/** The region already recorded as this company's seat, if it is a different one.
 *
 * Returns null when there is no seat yet or when the stored seat is the region
 * about to be written - the ordinary case, which `createEdge` then skips on its
 * own.
 */
async function findSeatFromAnotherRegion(
  db: FirebaseFirestore.Firestore,
  placeId: string,
  regionNodeId: string,
): Promise<string | null> {
  const snapshot = await db
    .collection("edges")
    .where("target", "==", placeId)
    .where("type", "==", "seat")
    .get();
  for (const doc of snapshot.docs) {
    const data = doc.data();
    // A seat somebody has removed through /api/edges/delete is not a competing
    // claim - it is one an admin has already ruled on. Without this the ingest
    // would keep refusing to write the correct seat on the strength of a
    // relation that is no longer on the graph.
    if (data.deleted === true) continue;
    if (data.source && data.source !== regionNodeId) {
      return data.source as string;
    }
  }
  return null;
}

async function findRegionByTeryt(
  db: FirebaseFirestore.Firestore,
  terytArg: string,
): Promise<{ id: string; exact: boolean } | null> {
  // The exact code first, then the powiat above it. Which one answers depends
  // on where the code came from, and both callers are real:
  //
  //   an owner TERYT is resolved from the register by `scrapers.map.jst` and is
  //     exact - 7 characters for a gmina, and 706 gminy have a node precisely
  //     because they own something. Truncating it to 4 would file every gmina
  //     shareholder under its powiat and collapse the co-owners of a company
  //     back into one, which is the bug the resolver exists to fix.
  //
  //   a seat TERYT comes from `get_teryt`, which reads geonames, and that
  //     column is six digits: WOJ+POW+GMI with no RODZ. It therefore matches no
  //     node at all - `Regions` mints gminy as WOJ+POW+GMI+RODZ - and falls
  //     through to the powiat, which is where the site records a seat anyway.
  const candidates =
    terytArg.length > 4 ? [terytArg, terytArg.slice(0, 4)] : [terytArg];
  for (const teryt of candidates) {
    const exact = teryt === terytArg;
    const regionNodeId = `teryt${teryt}`;
    if ((await db.collection("nodes").doc(regionNodeId).get()).exists) {
      return { id: regionNodeId, exact };
    }
    const snapshot = await db
      .collection("nodes")
      .where("teryt", "==", teryt)
      .limit(1)
      .get();
    if (!snapshot.empty && snapshot.docs[0]) {
      return { id: snapshot.docs[0].id, exact };
    }
  }

  return null;
}
