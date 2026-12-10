/** The categories a company can be filed under - its sectors, and after
 * them one owner (see `isSector`) - and what to call them.
 *
 * This is the list the category filter on /eksploruj offers, and less its
 * owner, the one the edit form puts in its dropdown. It is *only* the
 * vocabulary: which companies belong to which sector is decided by the
 * pipelines, in `data/pipelines/src/entities/company_categories.py`, and
 * arrives on the node through `/api/ingest/company`.
 *
 * The order matches `COMPANY_CATEGORIES` in the pipelines, because that is the
 * order a company's categories are stored in and the filter reads better when
 * the two agree.
 *
 * It used to be decided here, by matching PKD prefixes against the `activity`
 * codes in the ingest payload. That does not survive contact with the register:
 * KRS carries two vintages of PKD at once (the 2025 revision split passenger
 * rail out of 49.10 into 49.11 and 49.12), a code can be declared because a
 * quarry owns a siding, and the only code that reaches PKP PLK is also carried
 * by road builders - so the mapping needs a per-company override list with a
 * reason against each entry, which is pipeline work with tests against real
 * KRS numbers, not a frontend constant.
 *
 * `categories` is a node field like any other from here on: revisioned, shown
 * in the edit form, and once a person has set it, marked
 * `categoriesSource: "manual"` so the next ingest leaves it alone - the same
 * contract `isPublic` and `isPublicSource` already have. Its sectors, that is:
 * the owner follows Prokuratoria's list and the status the register's name
 * whatever a person set, and the edit form offers neither (see
 * `withRegisterFactsFrom`).
 */

import { withoutDiacritics } from "./names";
import { nameMatchesTokens, searchTokens } from "./search";

export const companyCategories = [
  { value: "szpitale", title: "Szpitale" },
  { value: "przychodnie", title: "Przychodnie i opieka ambulatoryjna" },
  { value: "wodociagi", title: "Wodociągi i kanalizacja" },
  { value: "cieplownictwo", title: "Ciepłownictwo" },
  { value: "energetyka", title: "Energetyka" },
  { value: "odpady", title: "Odpady i recykling" },
  { value: "koleje", title: "Koleje" },
  { value: "komunikacja-miejska", title: "Komunikacja miejska i autobusowa" },
  { value: "sport", title: "Sport i rekreacja" },
  { value: "obronnosc", title: "Obronność" },
  // Not a sector but an owner: the companies on Prokuratoria's list of the
  // Treasury's stakes (Szymon, 2026-10-28). Last, as the pipelines file it
  // after a company's sectors - see `isSector`.
  { value: "skarb-panstwa", title: "Skarb Państwa" },
  // Not sectors either but the register's status: a company being wound up,
  // as its name says, liquidation and bankruptcy apart (decision on
  // 2026-11-20). After the owner, where the pipelines file them.
  { value: "w-likwidacji", title: "W likwidacji" },
  { value: "w-upadlosci", title: "W upadłości" },
] as const satisfies readonly { value: string; title: string }[];

export type CompanyCategory = (typeof companyCategories)[number]["value"];

/** How else a reader writes a category into the search box, besides its
 * title: the cases Polish puts it in. „Skarbu Państwa” is no prefix of „Skarb
 * Państwa”, and „spółki skarbu państwa” is how the phrase is usually said. Each
 * entry is matched like the title (`categoryMatchesQuery`), so a form only needs
 * listing where it is not a prefix of one already here. A record over every
 * category, so a new one does not compile without its forms. */
const CATEGORY_SEARCH_FORMS: Record<CompanyCategory, readonly string[]> = {
  szpitale: ["szpitali", "szpitalach"],
  przychodnie: ["przychodnia", "przychodniach", "opieki ambulatoryjnej"],
  wodociagi: ["wodociągów i kanalizacji", "wodociągach"],
  cieplownictwo: ["ciepłownie", "ciepłownia", "ciepłownictwa"],
  energetyka: ["energetyki", "energetyczne", "energetyczna", "energetycznych"],
  odpady: ["odpadów i recyklingu", "odpadach"],
  koleje: ["kolei", "kolejowe", "kolejowych"],
  "komunikacja-miejska": ["komunikacji miejskiej i autobusowej"],
  sport: ["sportu i rekreacji", "sportowe"],
  obronnosc: ["obronności", "obronne"],
  "skarb-panstwa": [
    "skarbu państwa",
    "spółki skarbu państwa",
    "spółka skarbu państwa",
    "spółek skarbu państwa",
    "spółkach skarbu państwa",
  ],
  "w-likwidacji": ["likwidacja"],
  "w-upadlosci": ["upadłość"],
};

/** Whether `query`, as typed into the search box, names the category `value`:
 * every word typed is the start of a different word of its title, or of one of
 * its forms (`CATEGORY_SEARCH_FORMS`), the rule `nameMatchesTokens` searches
 * names by. With or without Polish letters, as readers type both
 * („spolkach skarbu panstwa” in the search log of 2026-11). */
export function categoryMatchesQuery(value: string, query: string): boolean {
  const tokens = searchTokens(withoutDiacritics(query));
  if (tokens.length === 0) return false;
  const category = companyCategories.find((c) => c.value === value);
  if (!category) return false;
  return [category.title, ...CATEGORY_SEARCH_FORMS[category.value]].some(
    (phrase) => nameMatchesTokens(withoutDiacritics(phrase), tokens),
  );
}

/** The category values, as a tuple, for `z.enum` and for anything that has to
 * check a stored value is still one the site knows about. */
export const companyCategoryValues = companyCategories.map((c) => c.value) as [
  CompanyCategory,
  ...CompanyCategory[],
];

export function categoryTitle(value: string): string {
  return (
    companyCategories.find((c) => c.value === value)?.title ??
    /* A category the pipelines know about and this list does not yet: show the
     * stored value rather than an empty chip, so it is visible that something
     * needs adding here. */
    value
  );
}

/** Where to send a reader who clicks a category.
 *
 * A category is only useful as a way into the rest of the sector - somebody who
 * sees „Koleje” on PKP Intercity wants the other railways, not a label - so the
 * chip on a company page and the filter on /eksploruj have to agree on one
 * address. Kept here rather than built at each call site, because the query
 * parameter's name is the contract between them.
 */
export function categoryFilterUrl(value: string): string {
  return `/eksploruj/tabela?category=${encodeURIComponent(value)}`;
}

/** Whether every value is one the site offers.
 *
 * A stored set can contain a value this list has dropped - the pipelines and
 * the site deploy separately - so reading is tolerant. Writing is not: the edit
 * schema rejects anything off this list, or a typo in a proposal would create a
 * category nothing can ever filter on.
 */
export function isKnownCategory(value: string): value is CompanyCategory {
  return companyCategories.some((c) => c.value === value);
}

/** The categories that say who owns a company rather than what it does.
 * Filed beside a sector, not in place of one, so whatever counts companies by
 * sector leaves them out: the home page's „Branże” would otherwise draw
 * „Skarb Państwa” as a sector, and count a post at PGE under both. */
const OWNERS: readonly string[] = ["skarb-panstwa"];

/** The categories that say a company is being wound up, as the register
 * appends it to the name. Not sectors either, for the same reason: a post at a
 * hospital in liquidation is one post at a hospital. */
const STATUSES: readonly string[] = ["w-likwidacji", "w-upadlosci"];

/** Whether `value` is a sector the site offers, not an owner or a status. */
export function isSector(value: string): value is CompanyCategory {
  return isKnownCategory(value) && !isRegisterFact(value);
}

/** Whether `value` says who owns a company. Not the same as `!isSector`: a
 * value this list does not know is neither. */
export function isOwner(value: string): boolean {
  return OWNERS.includes(value);
}

/** Whether `value` says a company is being wound up. */
export function isStatus(value: string): boolean {
  return STATUSES.includes(value);
}

/** Whether the register decides `value` rather than a person: an owner or a
 * status. A value this list does not know is not one. */
export function isRegisterFact(value: string): boolean {
  return isOwner(value) || isStatus(value);
}

/** `values` once each, in the order the filter lists them, so that one
 * combination is one url and one cache entry however it was put together.
 *
 * Beside a value this list knows, one it does not know is dropped: junk in a
 * url would otherwise be a list of its own to read. Alone it stays, as the
 * chip of a company filed under it links to it. */
export function canonicalCategories(values: readonly string[]): string[] {
  const known = companyCategoryValues.filter((value) => values.includes(value));
  return known.length > 0 ? known : values.filter(Boolean).slice(0, 1);
}

/** Categories picked together, split by what they say of a company: what it
 * does, who owns it, whether it is being wound up. Any one of a group will do,
 * and one company has to be in every group: „Energetyka” and „Koleje” with
 * „Skarb Państwa” are the energy and railway companies the Treasury has a
 * stake in (decision on 2026-10-28). A value this list does not know counts as
 * a sector. */
export function categoryGroups(values: readonly string[]): string[][] {
  return [
    values.filter((value) => !isRegisterFact(value)),
    values.filter(isOwner),
    values.filter(isStatus),
  ].filter((group) => group.length > 0);
}

/** `categories` with its owners and statuses swapped for those in `factsFrom`.
 *
 * The field holds two kinds of fact that answer to different authorities. A
 * sector is a judgement, and a person who corrects it on the page outranks the
 * pipelines, which see only PKD codes - that is what `categoriesSource:
 * "manual"` pins. An owner is not a judgement: „Skarb Państwa” is whatever
 * Prokuratoria's list of the Treasury's stakes says, and a pin set for the
 * sectors must not freeze it (Szymon, 2026-10-28). So `/api/ingest/company`
 * lays the payload's owners over a person's sectors, and
 * `/api/revisions/create` lays the stored owners over a person's proposal. A
 * status is not a judgement either: it is what the register's name says.
 *
 * Owners and statuses go last, where the pipelines file them. Everything else
 * stays on the `categories` side, a value this build does not know included. */
export function withRegisterFactsFrom(
  categories: readonly string[],
  factsFrom: readonly string[],
): string[] {
  return [
    ...categories.filter((value) => !isRegisterFact(value)),
    ...factsFrom.filter(isRegisterFact),
  ];
}
