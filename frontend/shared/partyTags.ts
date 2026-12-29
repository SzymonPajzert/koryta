import { mainPartyOf, partyTies, type PartyFields } from "./mainParty";
import { asArray, type Person } from "./model";

/** The party fields a person's tags are drawn from and saved to. */
export type TaggedPerson = PartyFields &
  Partial<Record<keyof Pick<Person, "confirmedParties">, unknown>>;

/** What a pale tag somebody made by hand says of itself. */
export const TIE_NOTE = "Powiązanie z partią, nie członkostwo";

/** What the two kinds of tag are called, in the tag's menu and in the pencil's
 * form (decision on 2026-12-29). A full one is a direct tie, a list the person
 * stood on for one, and need not be a membership. */
export const TAG_NAMES = {
  own: "bezpośrednie powiązanie",
  tie: "poparcie, relacja",
};

/** One party tag beside a person's name: full for a party of their own, pale
 * with a `tie` (decision on 2026-12-10). */
export type PartyTag = { party: string; tie?: "backing" | "connected" };

/** Parties of the person's that somebody confirmed as their own. */
function confirmedParties(person: TaggedPerson | null | undefined): string[] {
  const { direct } = partyTies(person);
  return asArray(person?.confirmedParties as string[] | undefined).filter(
    (party) => direct.includes(party),
  );
}

/** Whether a party is the person's own, drawn full: one they hold directly,
 * less one that only a backing PKW recorded names (`onlyBacked`), unless
 * somebody confirmed it. */
export function isOwnParty(
  person: TaggedPerson | null | undefined,
  party: string,
  onlyBacked: readonly string[],
): boolean {
  return (
    partyTies(person).direct.includes(party) &&
    (!onlyBacked.includes(party) || confirmedParties(person).includes(party))
  );
}

/** A person's party tags in the order their page draws them: the main party
 * first (decision on 2026-11-28), then their own, then the pale ones. */
export function partyTags(
  person: TaggedPerson | null | undefined,
  onlyBacked: readonly string[] = [],
): PartyTag[] {
  const { direct, connected } = partyTies(person);
  const own = direct.filter((party) => isOwnParty(person, party, onlyBacked));
  const tags: PartyTag[] = [
    ...own.map((party) => ({ party })),
    ...direct
      .filter((party) => !own.includes(party))
      .map((party) => ({ party, tie: "backing" as const })),
    ...connected.map((party) => ({ party, tie: "connected" as const })),
  ];
  const main = mainPartyOf(person);
  // `sort`, not `toSorted`: functions/ builds shared/ too, for an ES2022 that
  // does not have it.
  return tags.sort(
    (a, b) => Number(b.party === main) - Number(a.party === main),
  );
}

/** What a page stores for its tags to read as `full` and `pale` say.
 *
 * A party PKW only backs is pale by itself, so it stays among the person's
 * own and is only no longer confirmed; any other pale one is a connected
 * party (decisions on 2026-11-28 and 2026-12-10). A main party on neither
 * list is cleared, with "" as `/api/revisions/create` clears one. */
export function partyFieldsFor(
  person: TaggedPerson | null | undefined,
  { full, pale }: { full: readonly string[]; pale: readonly string[] },
  onlyBacked: readonly string[] = [],
) {
  const { direct } = partyTies(person);
  const backed = pale.filter(
    (party) => direct.includes(party) && onlyBacked.includes(party),
  );
  const main = person?.mainParty;
  return {
    parties: [
      ...direct.filter(
        (party) => full.includes(party) || backed.includes(party),
      ),
      ...full.filter((party) => !direct.includes(party)),
    ],
    connectedParties: pale.filter(
      (party) => !backed.includes(party) && !full.includes(party),
    ),
    confirmedParties: full.filter(
      (party) =>
        onlyBacked.includes(party) || confirmedParties(person).includes(party),
    ),
    mainParty:
      typeof main === "string" && (full.includes(main) || pale.includes(main))
        ? main
        : "",
  };
}

/** Of the fields `partyFieldsFor` gives, the ones a save states: each with
 * something to say, now or before.
 *
 * Not only those that change: a proposal is laid over the live page, so one
 * made while another still waits has to say again what that one did. */
export function statedPartyFields(
  person: TaggedPerson | null | undefined,
  fields: ReturnType<typeof partyFieldsFor>,
): Partial<typeof fields> {
  return Object.fromEntries(
    Object.entries(fields).filter(([key, said]) => {
      const stored = person?.[key as keyof typeof fields];
      const held =
        typeof stored === "string" ? stored : asArray(stored as string[]);
      return key === "parties" || said.length > 0 || held.length > 0;
    }),
  );
}
