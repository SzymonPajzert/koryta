import type {
  DocumentData,
  DocumentReference,
  Firestore,
  WriteBatch,
} from "firebase-admin/firestore";
import { withOwnParties } from "~~/shared/mainParty";
import { pageIsPublic, type Edge } from "~~/shared/model";
import {
  partiesAfterApproval,
  partiesAfterRemoval,
} from "~~/shared/pageParties";
import { showsCandidacyAndPaidPost } from "~~/shared/partyFloor";
import { isVerdictRemoval } from "./edges";
import { createRevisionTransaction, withoutInternalFields } from "./revisions";

/** The page side of settling a person's relations by hand (decision on
 * 2026-11-28, rule in shared/pageParties.ts): putting candidacies up adds
 * their parties to the page, and taking one off as somebody else's takes off
 * the parties only it named. Either way a page that shows a candidacy and a
 * paid public post names „Inne” at least, which also gives a page published
 * by hand the floor `publishPage` gives one the automation puts up.
 *
 * The list is filed as an automatic revision, approved as it is written, in
 * the name of whoever settled the relations: it follows from their decision,
 * and nobody typed it. */

type StoredEdge = { id: string; data: Edge };

export type PersonPage = {
  ref: DocumentReference;
  data: DocumentData;
  relations: StoredEdge[];
  companyOf: (id: string) => DocumentData | undefined;
};

/** Files on each person page the parties of its relations in `live`, which
 * were just put up, and „Inne” where it names none while it shows a
 * candidacy and a paid public post. One commit for all of them, after the
 * relations', so the relations it reads are the live ones. The ids of the
 * pages whose list changed. */
export async function fileApprovedParties(
  db: Firestore,
  actor: { uid: string },
  live: readonly StoredEdge[],
): Promise<string[]> {
  const bySource = new Map<string, Edge[]>();
  for (const { data } of live) {
    if (data.type !== "election" && data.type !== "employed") continue;
    if (typeof data.source !== "string" || !data.source) continue;
    bySource.set(data.source, [...(bySource.get(data.source) ?? []), data]);
  }
  const batch = db.batch();
  const changed: string[] = [];
  for (const [personId, approved] of bySource) {
    const page = await readPersonPage(db, personId);
    if (!page || !pageIsPublic(page.data)) continue;
    if (fileAddedParties(db, batch, actor, page, approved)) {
      changed.push(personId);
    }
  }
  if (changed.length > 0) await batch.commit();
  return changed;
}

/** Files into `batch` the parties `approved`, relations of `page` that are
 * live among its own, add to it, and „Inne” as `fileApprovedParties` does. The
 * fields written and the revision that states them, or null where the list
 * stays. */
export function fileAddedParties(
  db: Firestore,
  batch: WriteBatch,
  actor: { uid: string },
  page: PersonPage,
  approved: readonly Edge[],
): ReturnType<typeof fileParties> | null {
  const parties = partiesAfterApproval(
    page.data,
    approved,
    shows(page, () => true),
  );
  return parties && fileParties(db, batch, actor, page, parties);
}

/** Files into `batch` the parties the person page of `removed` keeps once
 * that candidacy is taken off as somebody else's (`isVerdictRemoval`), and
 * „Inne” where it would then name none while it shows a candidacy and a paid
 * public post. Read before the batch commits, so `removed` is still among the
 * page's runs. The list written, or null where it stays as it is. */
export async function fileRemovalParties(
  db: Firestore,
  batch: WriteBatch,
  actor: { uid: string },
  removed: StoredEdge,
  reason: string,
): Promise<string[] | null> {
  if (removed.data.type !== "election" || !isVerdictRemoval(reason)) {
    return null;
  }
  const page = await readPersonPage(db, removed.data.source);
  if (!page) return null;
  const parties = partiesAfterRemoval(
    page.data,
    page.relations.filter(({ data }) => data.deleted !== true),
    new Set([removed.id]),
    pageIsPublic(page.data) && shows(page, ({ id }) => id !== removed.id),
  );
  if (!parties) return null;
  fileParties(db, batch, actor, page, parties);
  return parties;
}

/** A live person page with all of its relations, and the companies its jobs
 * are at; null for anything else. */
export async function readPersonPage(
  db: Firestore,
  personId: string,
): Promise<PersonPage | null> {
  const ref = db.collection("nodes").doc(personId);
  const [snapshot, relations] = await Promise.all([
    ref.get(),
    db.collection("edges").where("source", "==", personId).get(),
  ]);
  const data = snapshot.data();
  if (!data || data.type !== "person" || data.deleted === true) return null;
  if (data.merged_into) return null;
  const stored = relations.docs.map((doc) => ({
    id: doc.id,
    data: doc.data() as Edge,
  }));
  const targets = [
    ...new Set(
      stored
        .filter(({ data }) => data.type === "employed")
        .map(({ data }) => data.target)
        .filter((id): id is string => typeof id === "string" && id !== ""),
    ),
  ];
  const companies = new Map<string, DocumentData>();
  for (let i = 0; i < targets.length; i += 100) {
    const snapshots = await db.getAll(
      ...targets.slice(i, i + 100).map((id) => db.collection("nodes").doc(id)),
    );
    for (const snapshot of snapshots) {
      if (snapshot.exists) companies.set(snapshot.id, snapshot.data() ?? {});
    }
  }
  return {
    ref,
    data,
    relations: stored,
    companyOf: (id) => companies.get(id),
  };
}

/** Whether the page, with the relations `keep` lets through, shows a
 * candidacy and a paid public post. */
function shows(page: PersonPage, keep: (relation: StoredEdge) => boolean) {
  return showsCandidacyAndPaidPost(
    page.relations.filter(keep).map(({ data }) => data),
    page.companyOf,
  );
}

function fileParties(
  db: Firestore,
  batch: WriteBatch,
  actor: { uid: string },
  page: PersonPage,
  parties: string[],
) {
  const fields = withOwnParties(page.data, parties);
  const { revisionRef } = createRevisionTransaction(
    db,
    batch,
    actor,
    page.ref,
    { ...withoutInternalFields(page.data), ...fields },
    // The page has often just gone up, and its counters are being set.
    { automatic: true, approve: true, stored: page.data, onlyChanges: true },
  );
  return { ...fields, revision: revisionRef.id };
}
