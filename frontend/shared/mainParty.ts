import { asArray, type Person } from "./model";
import { canonicalParty, OTHER_PARTY, paintedParty, partyColors } from "./misc";

/** The party fields of a person, as stored or as an endpoint passes them on. */
export type PartyFields = Partial<
  Record<
    keyof Pick<Person, "parties" | "mainParty" | "connectedParties">,
    unknown
  >
>;

/** A stored party list as names: strings only, blanks dropped. */
function partyList(value: unknown): string[] {
  return asArray(value as string[] | Record<string, string> | undefined).filter(
    (party): party is string =>
      typeof party === "string" && party.trim() !== "",
  );
}

/** The person's parties of each kind. A connected party they also hold
 * directly is a direct one. */
export function partyTies(person: PartyFields | null | undefined): {
  direct: string[];
  connected: string[];
} {
  const direct = partyList(person?.parties);
  const connected = partyList(person?.connectedParties).filter(
    (party) => !direct.includes(party),
  );
  return { direct, connected };
}

/** The one named party among these, SLD and Nowa Lewica being one: undefined
 * for none, and for two. */
function soleNamed(held: string[]): string | undefined {
  const named = held.filter((party) => party !== OTHER_PARTY);
  const keys = new Set(named.map(canonicalParty));
  if (keys.size !== 1) return undefined;
  const [key] = keys;
  return named.includes(key!) ? key : named[0];
}

/** The party a person is counted under and painted in (decision on
 * 2026-11-28).
 *
 * The stored `mainParty` while it is still one of their parties. Otherwise
 * whatever their lists leave no choice about: their only named party; for
 * somebody with no named party of their own, their only named connected one;
 * then „Inne”. Undefined for somebody with no party, and where nobody has yet
 * chosen between two. */
export function mainPartyOf(
  person: PartyFields | null | undefined,
): string | undefined {
  const { direct, connected } = partyTies(person);
  const stored = person?.mainParty;
  if (
    typeof stored === "string" &&
    (direct.includes(stored) || connected.includes(stored))
  )
    return stored;

  const named = direct.filter((party) => party !== OTHER_PARTY);
  if (named.length > 0) return soleNamed(named);
  const namedConnected = connected.filter((party) => party !== OTHER_PARTY);
  if (namedConnected.length > 0) return soleNamed(namedConnected);
  return direct.length + connected.length > 0 ? OTHER_PARTY : undefined;
}

/** The main party an import offers, where storing it would say something:
 * one of the person's parties that their lists alone do not settle on.
 * Undefined where it would be no change. */
export function mainPartyToLearn(
  person: PartyFields,
  offered: string | undefined,
): string | undefined {
  if (!offered) return undefined;
  const { direct, connected } = partyTies(person);
  if (!direct.includes(offered) && !connected.includes(offered))
    return undefined;
  return mainPartyOf(person) === offered ? undefined : offered;
}

/** The party fields to store once the person's own parties are `parties`. A
 * main party that goes with them is cleared: "", as `/api/revisions/create`
 * clears one. */
export function withOwnParties(
  person: PartyFields,
  parties: string[],
): { parties: string[]; mainParty?: string } {
  const main = person.mainParty;
  const { direct, connected } = partyTies({ ...person, parties });
  const gone =
    typeof main === "string" &&
    main !== "" &&
    !direct.includes(main) &&
    !connected.includes(main);
  return gone ? { parties, mainParty: "" } : { parties };
}

/** The party whose colour a person is drawn in: their main party's, or as
 * `paintedParty` reads all of them where there is no main one yet. */
export function paintedPartyOf(
  person: PartyFields | null | undefined,
  colors: Record<string, string> = partyColors,
): string | undefined {
  const main = mainPartyOf(person);
  if (main) return paintedParty([main], colors);
  const { direct, connected } = partyTies(person);
  return paintedParty(direct.length > 0 ? direct : connected, colors);
}

/** The person's own parties as their page lists them: the main party first
 * (decision on 2026-11-28), the rest in stored order. */
export function ownPartiesMainFirst(
  person: PartyFields | null | undefined,
): string[] {
  const { direct } = partyTies(person);
  const main = mainPartyOf(person);
  return main && direct.includes(main)
    ? [main, ...direct.filter((party) => party !== main)]
    : direct;
}

export type ListedChip = { party: string; tie?: "connected" };

/** The party chips a list draws beside a person: the main party alone
 * (decision on 2026-11-28), or every party of their own where nobody has
 * chosen one yet. Their page draws the rest. */
export function listedChips(
  person: PartyFields | null | undefined,
): ListedChip[] {
  const { direct, connected } = partyTies(person);
  const chip = (party: string): ListedChip =>
    direct.includes(party) ? { party } : { party, tie: "connected" };
  const main = mainPartyOf(person);
  if (main) return [chip(main)];
  return (direct.length > 0 ? direct : connected).map(chip);
}

/** The party fields an endpoint passes on for `listedChips`, as plain lists. */
export function partyFieldsOf(person: PartyFields | null | undefined): {
  parties: string[];
  mainParty?: string;
  connectedParties?: string[];
} {
  const { direct, connected } = partyTies(person);
  const main = person?.mainParty;
  return {
    parties: direct,
    ...(typeof main === "string" && main ? { mainParty: main } : {}),
    ...(connected.length > 0 ? { connectedParties: connected } : {}),
  };
}
