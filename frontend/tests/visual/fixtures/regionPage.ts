import type { RegionPage } from "../../../shared/regionPage";
import { nameInPowiat } from "../../../shared/teryt";

/** What a region's page is drawn from in its visual tests. The seed has no
 * gmina, and no region with people, companies and regions inside it at once.
 *
 * The places are real, the people and the companies made up. */
export type RegionFixture = {
  /** What /api/nodes/[id] answers. */
  node: { id: string; type: "region"; name: string; teryt: string };
  /** What /api/nodes/[id]/region answers. */
  page: RegionPage;
};

const region = (teryt: string, name: string) => ({
  id: `teryt${teryt}`,
  type: "region" as const,
  name,
  teryt,
  published: true,
});

/** The gminy of powiat wejherowski, two of them one town and the villages
 * around it. */
const GMINY = [
  ["2215011", "Gmina Reda"],
  ["2215021", "Gmina Rumia"],
  ["2215031", "Gmina miejska Wejherowo"],
  ["2215042", "Gmina Choczewo"],
  ["2215052", "Gmina Gniewino"],
  ["2215062", "Gmina Linia"],
  ["2215072", "Gmina Luzino"],
  ["2215082", "Gmina Łęczyce"],
  ["2215092", "Gmina Szemud"],
  ["2215102", "Gmina wiejska Wejherowo"],
];

/** A powiat with everything a page can have. Among the people: two parties on
 * one row, a party held through somebody else, no party, and a line longer
 * than its two rows; among the companies a name of several rows. */
export const powiat: RegionFixture = {
  node: region("2215", "Powiat wejherowski"),
  page: {
    title: "Powiat wejherowski",
    above: [{ id: "teryt22", name: "Województwo pomorskie" }],
    inside: GMINY.map(([teryt, name]) => ({
      id: `teryt${teryt}`,
      name: name!,
    })),
    people: [
      {
        id: "vis-region-p1",
        name: "Anna Przykładowa",
        parties: ["PiS"],
        line: "Rada Nadzorcza od 2025 · ZAKŁAD WODOCIĄGÓW I KANALIZACJI TESTOWO",
      },
      {
        id: "vis-region-p2",
        name: "Jan Testowy",
        parties: ["PO"],
        line: "Zarząd od 2024 · CIEPŁOWNIA TESTOWO",
      },
      {
        id: "vis-region-p3",
        name: "Ewa Wzorcowa",
        parties: ["PSL", "Polska 2050"],
        line: "Rada Nadzorcza od 2024 · PRZEDSIĘBIORSTWO GOSPODARKI ODPADAMI PRÓBNO",
      },
      {
        id: "vis-region-p4",
        name: "Krzysztof Zmyślony-Wymyślny",
        parties: [],
        line: "Zarząd od 2023 · „SZPITAL PRZYKŁADOWY”",
      },
      {
        id: "vis-region-p5",
        name: "Maria Próbna",
        parties: [],
        connectedParties: ["Nowa Lewica"],
        line: "Prokurent do 2019 · CIEPŁOWNIA TESTOWO",
      },
      {
        id: "vis-region-p6",
        name: "Piotr Niebyły",
        parties: ["Inne"],
        line: "Zarząd do 2015 · SPÓŁKA KOMUNALNA WZÓR",
      },
    ].map((person) => ({ ...person, published: true })),
    peopleTotal: 61,
    companies: [
      {
        id: "vis-region-c1",
        name: "CIEPŁOWNIA TESTOWO",
        categories: ["cieplownictwo"],
      },
      {
        id: "vis-region-c2",
        name: "PRZEDSIĘBIORSTWO GOSPODARKI ODPADAMI PRÓBNO",
        categories: ["odpady"],
      },
      {
        id: "vis-region-c3",
        name: 'SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ "SZPITAL PRZYKŁADOWY" (Testowo)',
        categories: ["szpitale"],
      },
      {
        id: "vis-region-c4",
        name: "SPÓŁKA KOMUNALNA WZÓR (Wzorcowo)",
        categories: [],
      },
      {
        id: "vis-region-c5",
        name: "ZAKŁAD WODOCIĄGÓW I KANALIZACJI TESTOWO",
        categories: ["wodociagi"],
      },
    ].map((company) => ({ ...company, published: true })),
    moreSeated: 23,
  },
};

/** A gmina with nobody and no company, whose name another gmina has too. */
export const emptyGmina: RegionFixture = {
  node: region("3004052", "Gmina Piaski"),
  page: {
    title: nameInPowiat("Gmina Piaski", "Powiat gostyński"),
    above: [
      { id: "teryt30", name: "Województwo wielkopolskie" },
      { id: "teryt3004", name: "Powiat gostyński" },
    ],
    inside: [],
    people: [],
    peopleTotal: 0,
    companies: [],
    moreSeated: 0,
  },
};
