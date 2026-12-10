import { asArray } from "~~/shared/model";
import { OTHER_PARTY } from "~~/shared/misc";

/** What PKW says on a candidacy beyond the list it was on: who backed it and
 * which party the candidate declared, read by the pipeline
 * (`scrapers/pkw/affiliations.py`) and stored on the edge by the ingest. */
type Statements = {
  type?: string;
  party?: string;
  committee?: string;
  supported_by?: string;
  backing_parties?: string[];
  party_member?: string;
  member_parties?: string[];
};

/** Who backed a candidacy, where PKW says more than the row does: the site's
 * parties its statement names, or the backer's own name where it names none
 * of them - an association, a local committee, or a party the site files
 * under „Inne”, which says there is one and not which.
 *
 * Undefined where PKW says nothing new: nothing at all, only parties the row
 * draws in full already (a PO list or a PO member, backed by PO), or the
 * committee's own name again. */
export function backingOf(
  edge: Statements,
): { parties: string[]; name?: string; said: string } | undefined {
  if (edge.type !== "election" || !edge.supported_by) return undefined;
  const said = edge.supported_by;
  if (NOBODY.test(backerName(said))) return undefined;
  const listed = asArray<string>(edge.backing_parties);
  const own = [edge.party, ...membershipOf(edge)];
  // „Inne” on the row and „Inne” in the backing need not be one party.
  const parties = listed.filter(
    (party) => party === OTHER_PARTY || !own.includes(party),
  );
  if (listed.length && !parties.length) return undefined;
  if (parties.some((party) => party !== OTHER_PARTY)) {
    return { parties, name: undefined, said };
  }
  const name = backerName(said);
  if (edge.committee && folded(name) === folded(edge.committee)) {
    return undefined;
  }
  return { parties: [], name, said };
}

/** What PKW's files write in the backer's column for nobody: „Nie zgłoszono
 * przynależności do partii”, „pop. przez: brak oznaczenia”. */
const NOBODY = /^(?:nie zgłoszono|nie należy|brak)\b/i;

/** A committee's name as PKW's files spell it one way or another: „KOMITET
 * WYBORCZY "NASZ REGION"” and „Komitet Wyborczy Nasz Region” are one, and
 * so are „KWW Jana Kowalskiego” and the words it stands for. */
function folded(name: string): string {
  return name
    .toLocaleLowerCase("pl")
    .replace(/[\s"„”']+/g, " ")
    .trim()
    .replace(/^kww /, "komitet wyborczy wyborców ")
    .replace(/^kkw /, "koalicyjny komitet wyborczy ")
    .replace(/^kw /, "komitet wyborczy ");
}

/** The parties a candidate declared they belong to, less the one the row
 * already names for the list: a PO member on a PO list says nothing new.
 *
 * None where the same cell says they belong to none. PKW has written a backing
 * into that column („nie należy do partii politycznej, popierany przez Sojusz
 * Lewicy Demokratycznej”), and the party read off it is no membership. */
export function membershipOf(edge: Statements): string[] {
  if (edge.type !== "election" || saysNoParty(edge)) return [];
  return asArray<string>(edge.member_parties).filter(
    (party) => party !== edge.party,
  );
}

/** Whether PKW records the candidate as belonging to no party. Not shown on
 * the row (decision on 2026-11-17), only kept from counting as a membership. */
function saysNoParty(edge: Statements): boolean {
  return /nie należy/i.test(edge.party_member ?? "");
}

/** The backer as PKW names it, without the words around the name:
 * „popierany przez organizację: Mareckie Stowarzyszenie Gospodarcze” is
 * „Mareckie Stowarzyszenie Gospodarcze”, and so is „popierany przez Mareckie
 * Stowarzyszenie Gospodarcze”, as some files have it. The older files hold
 * the bare name. */
export function backerName(said: string): string {
  const named = said.match(/^(?:popiera\S*|pop\.)\s+przez(?:[^:]*:)?\s*(.+)$/i);
  return (named?.[1] ?? said).trim();
}

/** The person's parties that their candidacies name only through a backing:
 * never as the list they stood on, nor as a party they declared. Read off the
 * rows the reader is shown. */
export function partiesOnlyBacked(edges: readonly Statements[]): Set<string> {
  const backed = new Set<string>();
  const otherwise = new Set<string>();
  for (const edge of edges) {
    if (edge.type !== "election") continue;
    for (const party of asArray<string>(edge.backing_parties))
      backed.add(party);
    if (edge.party) otherwise.add(edge.party);
    for (const party of membershipOf(edge)) otherwise.add(party);
  }
  return new Set([...backed].filter((party) => !otherwise.has(party)));
}

/** The parties only a backing ties the person to, with the years it did.
 *
 * On a live page off the live rows alone, though a signed-in reader is handed
 * the drafts too: the tags they correct are the ones everybody sees. */
export function backedParties(
  edges: readonly (Statements & {
    start_date?: string;
    visibility?: boolean;
  })[],
  { live }: { live: boolean },
): Record<string, string[]> {
  const shown = edges.filter((edge) => !live || edge.visibility !== false);
  return Object.fromEntries(
    [...partiesOnlyBacked(shown)].map((party) => [
      party,
      backingYears(shown, party),
    ]),
  );
}

/** The years each backed party is recorded in, for a chip's tooltip. */
export function backingYears(
  edges: readonly (Statements & { start_date?: string })[],
  party: string,
): string[] {
  const years = new Set<string>();
  for (const edge of edges) {
    if (edge.type !== "election") continue;
    if (!asArray<string>(edge.backing_parties).includes(party)) continue;
    if (edge.start_date) years.add(edge.start_date.slice(0, 4));
  }
  return [...years].sort();
}
