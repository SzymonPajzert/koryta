import type { BlogPost } from "../../../shared/blog";
import {
  groupTotals,
  type BlogGroup,
  type GroupConnection,
  type GroupJob,
  type GroupMember,
  type GroupPerson,
} from "../../../shared/blogGroup";

/** A blog post that shows a group of people, and the group itself as a logged
 * out and as a signed-in reader get it. Everybody and every company in it is
 * invented.
 *
 * Shaped for the rows' every case: a member with several people tied to them,
 * a job held and one that ended, a tie with no job and one with no word for
 * it, a label most members do not share, a party of two, a party held through
 * somebody else, more members than the list opens on, and some with nobody. */

const person = (
  id: string,
  name: string,
  parties: string[] = [],
  extra: Partial<GroupPerson> = {},
): GroupPerson => ({ id, name, url: `/osoba/${id}`, parties, ...extra });

const job = (
  id: string,
  company: string,
  role: string,
  start: string,
  end: string | null = null,
): GroupJob => ({
  edgeId: `praca${id}`,
  role,
  company: {
    id: `firma${id}`,
    name: company,
    url: `/instytucja/firma${id}`,
    isPublic: true,
  },
  start,
  end,
  current: end === null,
});

const tie = (
  who: GroupPerson,
  relation: string | null,
  held: GroupJob | null,
  extra: Partial<GroupConnection> = {},
): GroupConnection => ({ person: who, relation, job: held, ...extra });

const member = (
  who: GroupPerson,
  connections: GroupConnection[] = [],
  extra: Partial<GroupMember> = {},
): GroupMember => ({
  person: who,
  label: "za",
  connectionCount: connections.length,
  connections,
  ...extra,
});

const members: GroupMember[] = [
  member(person("anna", "Anna Przykładowa", ["PSL"]), [
    tie(
      person("jan", "Jan Przykładowy", ["PSL"]),
      "mąż",
      job("1", "Wodociągi Przykładowe", "Prezes zarządu", "2024-05-13"),
    ),
    tie(
      person("ewa", "Ewa Zmyślona", [], { connectedParties: ["PSL"] }),
      "siostra",
      job(
        "2",
        "Zakład Komunalny w Zmyślonej",
        "Rada Nadzorcza",
        "2018-11-20",
        "2023-06-30",
      ),
    ),
    tie(person("marek", "Marek Fikcyjny"), "szwagier", null),
    tie(
      person("olga", "Olga Testowa"),
      null,
      job("3", "Szpital Powiatowy w Testowie", "Dyrektorka", "2021"),
    ),
  ]),
  member(
    person("barbara", "Barbara Wzorcowa-Zmyślona", ["PO"]),
    [
      tie(
        person("adam", "Adam Wzorcowy"),
        "syn",
        job("4", "Koleje Wzorcowe", "Członek zarządu", "2025-02-03"),
      ),
      tie(
        person("iza", "Izabela Wzorcowa"),
        "synowa",
        job("5", "Port Lotniczy Wzorzec", "Specjalistka", "2025-09-01"),
      ),
    ],
    { label: "wstrzymała się" },
  ),
  // Two parties, one of them the main one: the list draws that one alone.
  member(
    person("cezary", "Cezary Testowy", ["Polska 2050", "PSL"], {
      mainParty: "PSL",
    }),
    [
      tie(
        person("dorota", "Dorota Testowa"),
        "żona",
        job("6", "Centrum Sportu w Testowie", "Kierowniczka", "2024-09-16"),
      ),
    ],
  ),
  ...(
    [
      ["danuta", "Danuta Fikcyjna", "Centrum", "Tomasz Fikcyjny", "brat"],
      ["edward", "Edward Zmyślony", "Nowa Lewica", "Urszula Zmyślona", "córka"],
      ["felicja", "Felicja Przykładna", "PO", "Wiktor Przykładny", "syn"],
      ["grzegorz", "Grzegorz Niebyły", "PSL", "Zofia Niebyła", "siostra"],
      ["halina", "Halina Umyślna", "Polska 2050", "Rafał Umyślny", "mąż"],
      ["ignacy", "Ignacy Wzorzec", "PO", "Paweł Wzorzec", "brat"],
      ["julia", "Julia Domyślna", "Centrum", "Oskar Domyślny", "syn"],
      ["karol", "Karol Pozorny", "PSL", "Renata Pozorna", "żona"],
    ] as const
  ).map(([id, name, party, relative, relation], i) =>
    member(person(id, name, [party]), [
      tie(
        person(`bliski${id}`, relative),
        relation,
        job(
          `b${i}`,
          "Przedsiębiorstwo Energetyki Cieplnej",
          "Rada Nadzorcza",
          `202${i % 6}-04-02`,
        ),
      ),
    ]),
  ),
  member(person("leon", "Leon Bezpowiązany", ["PO"])),
  member(person("maria", "Maria Osobna", ["Centrum"])),
  member(person("norbert", "Norbert Samotny", ["PSL"])),
];

const groupOf = (
  list: GroupMember[],
  extra: Partial<BlogGroup> = {},
): BlogGroup => ({
  members: list,
  totals: groupTotals(list),
  computedAt: "2026-08-28T10:00:00.000Z",
  includesDrafts: false,
  ...extra,
});

/** What a logged out reader gets. */
export const publicGroup = groupOf(members);

/** What a signed-in reader gets: a member whose own page is a draft, and one
 * of whose people is only a draft too. */
export const draftsGroup = groupOf(
  members.map((entry): GroupMember => {
    if (entry.person.id === "barbara") {
      return { ...entry, person: { ...entry.person, draft: true } };
    }
    if (entry.person.id === "cezary") {
      const [first] = entry.connections;
      return { ...entry, connections: [{ ...first!, draft: true }] };
    }
    return entry.person.id === "maria" ? { ...entry, draft: true } : entry;
  }),
  { includesDrafts: true },
);

export const groupPost: BlogPost = {
  slug: "kto-glosowal-za",
  path: "/blog/kto-glosowal-za",
  title: "Kto głosował za, i kto z ich bliskich pracuje w spółkach",
  description:
    "Lista radnych, którzy głosowali za, z osobami, które są z nimi powiązane.",
  date: "2026-08-28",
  authors: ["Zespół Koryta.pl"],
  draft: false,
  // A post that holds a group states no reading time.
  readingMinutes: null,
  body: {
    type: "minimark",
    value: [
      [
        "p",
        {},
        "Przy każdej osobie jest liczba powiązanych z nią osób, a obok ta, która pracuje dziś w publicznej spółce.",
      ],
      [
        "group",
        {
          title: "Radni, którzy głosowali za",
          source: "protokół sesji z 28.08.2026",
        },
      ],
      ["p", {}, "Lista zmienia się, gdy dopisujemy kolejne powiązania."],
    ],
  },
};
