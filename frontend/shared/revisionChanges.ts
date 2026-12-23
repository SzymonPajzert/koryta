/** What one revision proposes, field by field, in words a reader recognises.
 *
 * A revision is a *complete snapshot* of its target, not a patch, so most of
 * what it carries is a copy of what the page already says. The handful of
 * fields that actually differ is the whole of what a reviewer has to decide on
 * and the whole of what its author wants to see - everything else is noise, and
 * rendering the snapshot is what makes `/admin/rewizje/[id]` unreadable once a
 * node has more than three revisions.
 *
 * Kept in `shared/` because both sides read it: the server computes the changes
 * and the browser renders them, and a label that lived on only one side would
 * let the reviewer and the author be shown different words for the same field.
 */

import { editSchemas } from "./api";
import { warsawDate } from "./dates";
import type { Company, Person } from "./model";
import { normalizeUpdateTime } from "./revisions";

/** One field a revision would change.
 *
 * `from` and `to` are already rendered to text - the raw values range over
 * strings, booleans, dates and arrays, and deciding how each of those reads in
 * Polish is this module's job rather than a template's. `null` on either side
 * means the field is absent there, which is not the same as an empty string a
 * contributor deliberately cleared.
 */
export interface RevisionChange {
  field: string;
  label: string;
  from: string | null;
  to: string | null;
}

/** The pins that keep the importers off a value a person set, each written by
 * `/api/revisions/create` beside the field it is named after. A diff leaves
 * them out; `erasedFields` names them, since losing one hands the value back
 * to the importers. */
const pinLabels: Record<string, string> = {
  partiesSource: "partie ustawione ręcznie",
  wikipediaSource: "Wikipedia ustawiona ręcznie",
  nameSource: "nazwa ustawiona ręcznie",
  categoriesSource: "kategorie ustawione ręcznie",
  isPublicSource: "własność ustawiona ręcznie",
  paidSeatsSource: "płatne funkcje ustawione ręcznie",
} satisfies Record<
  Extract<keyof Person | keyof Company, `${string}Source`>,
  string
>;

/** Fields nobody proposes and nobody should read as a change.
 *
 * Three groups. The structural ones say what the document *is* rather than what
 * it claims - an edge restates its own endpoints in every revision - and the
 * pins are bookkeeping (`pinLabels`). Removal is rendered as its own thing, not
 * as `deleted: — → tak`, so both of its fields are dropped too.
 *
 * The rest is `INTERNAL_FIELDS` from `server/utils/revisions.ts`: bookkeeping
 * the document owns rather than states. The stored side already has these
 * stripped, but a revision written before the ingest started stripping them
 * still carries them inside its own `data` - `/admin/rewizje/[id]` deletes
 * `revision_id` from its key list for exactly this reason. Left in, every such
 * revision would report its counters as changes, and `revision_id` decodes to a
 * live DocumentReference that has no readable rendering at all.
 *
 * `tests/server/utils/revisions.test.ts` asserts this stays a superset of
 * `INTERNAL_FIELDS`, so the two partitions cannot drift apart. (The assertion
 * lives there because importing `INTERNAL_FIELDS` pulls in firebase-admin.)
 */
export const skippedChangeFields = new Set([
  "type",
  "source",
  "target",
  ...Object.keys(pinLabels),
  "deleted",
  "delete_reason",
  "stats",
  "revision_id",
  "published",
  "revisions",
  "votes",
  "id",
  "visibility",
  "merged_into",
  "needs_split",
  "nameChunksLower",
  "content_changed_at",
  "offices",
]);

/** How each proposable field reads in Polish.
 *
 * `revisionFieldLabelsCoverEditSchemas` in the tests walks every schema in
 * `editSchemas` and fails when one of its keys is missing here, so a newly
 * editable field cannot ship as a bare English key inside Polish copy. Fields
 * that only the ingest writes are labelled on a best-effort basis - they turn
 * up in the queue when a reviewer looks at pipeline output, which is not the
 * case this is for.
 */
export const revisionFieldLabels: Record<string, string> = {
  // person
  name: "nazwa",
  content: "opis",
  parties: "partie",
  mainParty: "partia główna",
  connectedParties: "powiązania z partiami",
  confirmedParties: "potwierdzone partie",
  birthDate: "data urodzenia",
  education: "wykształcenie",
  wikipedia: "Wikipedia",
  rejestrIo: "rejestr.io",
  ktomaco: "ktomaco",
  // place
  aliases: "inne nazwy",
  krsNumber: "KRS",
  regonNumber: "REGON",
  nipNumber: "NIP",
  isPublic: "w rękach publicznych",
  categories: "kategorie",
  activity: "kody PKD",
  legalForm: "forma prawna",
  supervisoryBody: "organ nadzoru",
  supervisoryOrgan: "organ nadzoru w KRS",
  paidSeats: "płatne funkcje",
  paidSeatsReason: "skąd wiadomo o płatnych funkcjach",
  // article
  sourceURL: "adres źródła",
  shortName: "nazwa skrócona",
  publishedDate: "data publikacji",
  // topic
  description: "opis tematu",
  // edges, which a reader can propose through the relation dialogs
  start_date: "data od",
  end_date: "data do",
  // Only a candidacy carries one - an employment's role is its `name` - and
  // it is the election the run was for: „Sejm", „Senat", „Samorząd". The
  // dialogs call it that too, so the reviewer reads the word the contributor
  // picked it under.
  position: "typ wyborów",
  party: "partia",
  committee: "komitet",
  references: "źródła",
  elected: "wybrany",
  end_reason: "powód końca mandatu",
  seat_from: "mandat od",
  term: "kadencja",
  by_election: "wybory uzupełniające",
  // PKW's statements on a candidacy, which only the ingest writes
  party_member: "członkostwo (PKW)",
  member_parties: "partie członkostwa",
  supported_by: "poparcie (PKW)",
  backing_parties: "partie popierające",
  // stored, and in no form: a public founder's edge, an owner's stake, the
  // 2025 dataset's relations and photos, what the article crawler keeps
  founder: "założyciel",
  share: "udział w procentach",
  text: "treść",
  imageUrl: "zdjęcie",
  meta: "metadane artykułu",
  subtitle: "podtytuł",
  estimates: "szacunki",
};

export function revisionFieldLabel(field: string): string {
  return revisionFieldLabels[field] ?? field;
}

/** The editable fields of every proposable type, for the coverage test. */
export function proposableFieldNames(): string[] {
  const fields = new Set<string>();
  for (const schema of Object.values(editSchemas)) {
    for (const key of Object.keys(schema.shape)) fields.add(key);
  }
  return [...fields];
}

/** A stored value as a line of Polish.
 *
 * Arrays arrive both ways round: Firestore stores a top-level array as one, but
 * `sanitizeFirestoreData` rewrites a nested array into a map keyed by index, so
 * an array field can reach here as `{ 0: "PiS" }`. Both read as a list.
 */
export function renderFieldValue(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? "tak" : "nie";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const items = value.map(renderFieldValue).filter((v) => v !== null);
    return items.length > 0 ? items.join(", ") : "";
  }
  if (typeof value === "object") {
    // A map keyed by index is the sanitized form of an array; anything else is
    // a real nested object, which no proposable field is, and which is more
    // honestly shown as JSON than flattened into something that reads like
    // prose but is not.
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 0 && entries.every(([key]) => /^\d+$/.test(key))) {
      return renderFieldValue(
        entries
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([, item]) => item),
      );
    }
    return JSON.stringify(value);
  }
  return String(value);
}

/**
 * The fields where `proposed` differs from `baseline`.
 *
 * `baseline` is the version the entry is actually serving - its approved
 * revision - rather than whatever the target document happens to hold. Those
 * are not the same thing: `/api/revisions/create` and
 * `createRevisionTransaction` both write the proposal's own data onto the
 * target in the batch that files the proposal, so a stored document routinely
 * already agrees with a revision nobody has reviewed. Diffing against it would
 * report "no changes" for a proposal that is entirely new. See `baselineFor` in
 * `server/utils/revisionQueue.ts`.
 *
 * An empty `baseline` - nothing approved yet - yields every field the proposal
 * states, which is correct: all of it is new.
 */
export function revisionChanges(
  proposed: Record<string, unknown>,
  baseline: Record<string, unknown>,
): RevisionChange[] {
  const fields = new Set([...Object.keys(proposed), ...Object.keys(baseline)]);
  const changes: RevisionChange[] = [];

  for (const field of fields) {
    if (skippedChangeFields.has(field)) continue;

    // A field the proposal does not mention is not a proposal to delete it:
    // partial data reaches `revisions/create` layered over `baseNodeFields`,
    // but the ingest endpoints write whatever the scrapers found. Only fields
    // the proposal actually states are read as claims about them.
    //
    // Except a win. `elected` is stored as `true` or not at all - an unticked
    // „Uzyskano mandat” is written as nothing, never as `false`, see `elected`
    // in shared/api.ts - so a correction that takes a win back off a candidacy
    // says it by leaving the key out. Approving is a `set` and does delete the
    // win, and skipped here that proposal read as an empty diff.
    const winTakenBack = field === "elected" && baseline.elected === true;
    if (!(field in proposed) && !winTakenBack) continue;

    // Compared after rendering rather than by identity: `["PiS"]` and
    // `{ 0: "PiS" }` are the same claim written two ways, and a revision that
    // merely round-tripped through `sanitizeFirestoreData` would otherwise show
    // every array field as changed.
    const from = renderFieldValue(baseline[field]);
    const to = renderFieldValue(proposed[field]);
    if (from === to) continue;

    // A field the entry never carried, stated empty, is not a change. The edit
    // dialog posts every optional field of its form, so a proposal that only
    // fixes a misspelt name still says `birthDate: ""` for a person the
    // pipeline created without one - and rendering that as "— → usunięto"
    // buries the one line that matters under four that say nothing. Clearing a
    // field that *is* stored still reports, so a deliberate deletion is not
    // hidden.
    if (from === null && to === "") continue;

    changes.push({ field, label: revisionFieldLabel(field), from, to });
  }

  // Alphabetical by the Polish label, so the same proposal reads the same way
  // every time - Firestore does not promise a key order and `Object.keys` on a
  // decoded document has followed insertion order more than once.
  return changes.sort((a, b) => a.label.localeCompare(b.label, "pl"));
}

/** Stamps written straight onto documents that no revision states: an old
 * edit path's `update_time`/`update_user`, and the 2025 dataset's `user` and
 * `date` (who created the page, epoch ms). Every approval drops them, and
 * listing them would only teach a reviewer to click past the list. */
const unstatedStamps = new Set(["update_time", "update_user", "user", "date"]);

/** A stored value as text, or null where there is nothing to lose: absent,
 * blank, an empty list or an empty map. A pin's `"manual"` reads as „tak”, a
 * timestamp (or the map one was stored as) as its day, and a reference as its
 * path, which spares `renderFieldValue` stringifying one (that can throw). */
function heldValue(value: unknown): string | null {
  if (value === "manual") return "tak";
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const moment = normalizeUpdateTime(value);
    if (moment) return warsawDate(new Date(moment));
    const { path } = value as { path?: unknown };
    if (typeof path === "string") return path;
    if (Object.keys(value).length === 0) return null;
  }
  const text = renderFieldValue(value);
  return text === null || text.trim() === "" ? null : text;
}

/** The fields `stored` holds that writing `next` over it would delete or
 * blank, each as a change to `""`.
 *
 * Approving writes a revision with `set`, so whatever it lacks goes, and a
 * field it states empty is blanked. `revisionChanges` measures a proposal
 * against the approved revision rather than the document, and skips what the
 * proposal does not mention, so a field that reached the page after the
 * proposal was filed (a birth date from a later import) is erased without
 * ever being shown. This is the list /api/revisions/approve refuses on unless
 * told to go ahead (decision on 2026-11-18).
 *
 * Stated empty counts as erasing: the edit dialog posts every field of its
 * form, so a stale proposal says `birthDate: ""` for a page that had none when
 * it was filed.
 */
export function erasedFields(
  stored: Record<string, unknown>,
  next: Record<string, unknown>,
): RevisionChange[] {
  const erased: RevisionChange[] = [];
  for (const [field, value] of Object.entries(stored)) {
    if (unstatedStamps.has(field)) continue;
    // Any other mark than a person's is the import's to set again.
    if (field in pinLabels && value !== "manual") continue;
    const from = heldValue(value);
    if (from === null || heldValue(next[field]) !== null) continue;
    const label = pinLabels[field] ?? revisionFieldLabel(field);
    erased.push({ field, label, from, to: "" });
  }
  return erased.sort((a, b) => a.label.localeCompare(b.label, "pl"));
}
