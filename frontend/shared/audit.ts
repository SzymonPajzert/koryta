/** The decisions only an administrator can make, kept as their own record.
 *
 * Everything else a person does to the data leaves a document behind that says
 * who did it: a vote, a note, a revision. The two decisions that settle what
 * the public actually sees did not. Approving was written onto the revision
 * (`review_user`), which holds only the latest verdict — re-approving an older
 * version overwrites who chose the newer one — and publishing was written
 * nowhere at all, so `published` on a node said what the answer is and never
 * who gave it.
 *
 * So these go in a collection of their own, append-only. It is the history the
 * node cannot hold, and it is what shows two admins undoing each other rather
 * than leaving a flag that flipped for no visible reason.
 */
export const auditActions = [
  "approve",
  "reject",
  "publish",
  "unpublish",
  "delete",
  // Two people who were one page, and one person who was two. Both rewrite
  // relations across nodes rather than changing what a single page says, so
  // neither leaves a revision that explains where the graph moved to - the
  // node it moved off may not even be readable afterwards.
  "merge",
  "split",
  // A removal taken back: the relation loses `deleted` and `delete_reason`
  // through an approved revision, which the row names, as a `delete` row
  // names the one that removed it. Only
  // scripts/migrate/restore-removed-edges.ts files one so far.
  "restore",
] as const;

export type AuditAction = (typeof auditActions)[number];

export type AuditEntry = {
  action: AuditAction;
  /** Which collection `target_id` names — `node_id` on a revision holds the id
   * whether the target is a node or an edge, so it cannot be inferred. */
  collection: "nodes" | "edges";
  target_id: string;
  /** The revision approved or turned down. A publish or unpublish row names
   * the revision it went out with when it was filed in the same step as an
   * approval (a relation published from the queue, "zatwierdź i opublikuj");
   * one filed by `/api/nodes/publish` has none. */
  revision_id?: string;
  /** The admin's uid. */
  user: string;
  /** ISO 8601, UTC. A string rather than a Timestamp so the activity scan is a
   * plain range query on one field, the way votes and notes are read. */
  at: string;
  /** Why the suggestion was turned down, the entry removed or put back, or the
   * pages merged or split. Approving, publishing and hiding carry none. */
  reason?: string;
  /** Where a merged page's relations, notes and article facts went, and which
   * ones.
   *
   * A merge is the one action whose undo cannot be read back off the documents
   * it touched: a relation moved onto the surviving page is indistinguishable
   * from one that was always there, so nothing on either page says which of
   * them to hand back, and so is a fact. Only the ids are kept - what each
   * relation said is in its own revisions, which the move leaves alone.
   */
  merge?: {
    into: string;
    moved: string[];
    collapsed: string[];
    /** Relations of the surviving page that were filled in from the
     * duplicate's poorer copy of the same fact, rather than left beside it. */
    enriched?: string[];
    /** Notes by the ids they had on the duplicate, and facts. They follow in
     * commits of their own, so one still on the duplicate did not go. */
    notes?: string[];
    facts?: string[];
  };
  /** The administrator whose press of „Opublikuj z kolejki” on
   * /admin/oswiadczenia put the page up, on a publish row whose `user` is the
   * automation that checked it. The press is their decision, and the activity
   * counts it as theirs; `user` stays the automation's, which is how its next
   * pass knows the publication for its own. */
  pressed_by?: string;
};

/** Whether the action decides visibility rather than content, which is the cut
 * that matters when reading the log back: two admins disagreeing about whether
 * a page should be live is a different conflict from disagreeing about what it
 * should say. */
export function isVisibilityAction(action: AuditAction): boolean {
  return action === "publish" || action === "unpublish";
}

export const auditActionLabels: Record<AuditAction, string> = {
  approve: "Zatwierdzenie rewizji",
  reject: "Odrzucenie rewizji",
  publish: "Opublikowanie strony",
  unpublish: "Ukrycie strony",
  delete: "Usunięcie wpisu",
  merge: "Scalenie duplikatu",
  split: "Rozdzielenie strony",
  restore: "Przywrócenie wpisu",
};
