import { asArray } from "./model";
import { partiesAfterImport, partyFloor } from "./partyFloor";
import {
  candidacyParties,
  partiesOnlyFrom,
  possibleParties,
} from "./twoPlaces";

/** A page's party list follows its candidacies as they are settled (decision
 * on 2026-11-28): an approved candidacy's parties join the page's list, and
 * the parties only a run removed as somebody else's named leave it. Draft runs
 * keep counting, as the night's import counts them, so nothing here takes a
 * party off for a run nobody has reviewed yet.
 *
 * A joint list adds no party here: its edge names none (`party_of_candidacy` in
 * data/pipelines/src/analysis/payloads/person.py), and the night's import adds
 * its parties. Taking a run off takes off a joint list's parties too
 * (`possibleParties`). A list a person set (`partiesSource`) is theirs, and
 * left as it is.
 *
 * `floor` is whether the page shows a candidacy and a paid public post
 * (`showsCandidacyAndPaidPost`): then it names „Inne” at least. */

type Person = {
  parties?: string[] | Record<string, string> | null;
  partiesSource?: string | null;
};

/** A stored run, as the rule reads it. */
type Run = { id: string; data: object };

/** The parties a relation's own fields name (`candidacyParties`). */
const partiesOf = (data: object) =>
  candidacyParties(data as Record<string, unknown>);

/** The parties `approved` runs add to a page that names `stored`.
 *
 * Koalicja Obywatelska's lists are stored as PO's, which they are only where
 * nothing names Nowoczesna (decision on 2026-12-09, `list_parties` in
 * data/pipelines/src/analysis/payloads/person.py). */
function partiesAdded(
  stored: readonly string[],
  approved: readonly object[],
): string[] {
  const named = approved.flatMap((run) =>
    partiesOf(onCoalitionList(run) ? { ...run, party: undefined } : run),
  );
  return [...stored, ...named].includes("Nowoczesna")
    ? named
    : approved.flatMap(partiesOf);
}

function onCoalitionList(run: object): boolean {
  const { committee } = run as { committee?: unknown };
  return (
    typeof committee === "string" &&
    committee.toLowerCase().includes("koalicja obywatelska")
  );
}

/** The parties to store once `approved` candidacies are live, or null where
 * the list stays as it is. A lone „Inne” gives way to a party they name, as
 * after an import (`partiesAfterImport`). */
export function partiesAfterApproval(
  person: Person,
  approved: readonly object[],
  floor: boolean,
): string[] | null {
  if (person.partiesSource === "manual") return null;
  const stored = asArray(person.parties);
  const parties = partiesAfterImport(stored, partiesAdded(stored, approved));
  return changed(stored, withFloor(person, parties, floor));
}

/** The parties to store once the runs in `removed` are taken off as somebody
 * else's, or null where the list stays as it is: without those only they name
 * among `runs`, the page's candidacies with the removed ones still in them. */
export function partiesAfterRemoval(
  person: Person,
  runs: readonly Run[],
  removed: ReadonlySet<string>,
  floor: boolean,
): string[] | null {
  if (person.partiesSource === "manual") return null;
  const stored = asArray(person.parties);
  const dropped = partiesOnlyFrom(
    stored,
    runs,
    ({ data }) => possibleParties(data as Record<string, unknown>),
    ({ id }) => removed.has(id),
  );
  const parties = stored.filter((party) => !dropped.includes(party));
  return changed(stored, withFloor(person, parties, floor));
}

function withFloor(person: Person, parties: string[], floor: boolean) {
  if (!floor) return parties;
  return (
    partyFloor({ parties, partiesSource: person.partiesSource }) ?? parties
  );
}

/** `next`, or null where it names the same parties as `stored`. */
function changed(stored: readonly string[], next: string[]): string[] | null {
  return sameParties(stored, next) ? null : next;
}

/** Whether two lists name the same parties, in whatever order. */
export function sameParties(
  a: readonly string[],
  b: readonly string[],
): boolean {
  const first = new Set(a);
  const second = new Set(b);
  return first.size === second.size && [...second].every((p) => first.has(p));
}
