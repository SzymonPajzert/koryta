import type {
  RecentEmployment,
  RecentEmployments,
} from "../../../server/api/edges/recentEmployments.get";
import type { HomeLinks } from "../../../server/api/nodes/homeLinks.get";
import type { BlogPostSummary } from "../../../shared/blog";

/** A chart for a post's picture, of a link preview's size. Drawn here, and
 * without text, which each machine would set in a font of its own. */
const chart = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#f5faf3" />
    <rect y="614" width="1200" height="16" fill="#a8c79f" />
    ${[90, 130, 120, 190, 240, 220, 300, 330, 400, 450]
      .map(
        (height, i) =>
          `<rect x="${80 + i * 106}" y="${560 - height}" width="76" height="${height}" fill="${i < 7 ? "#a8c79f" : "#46673c"}" />`,
      )
      .join("")}
  </svg>`,
)}`;

/** What /api/blog answers the home page's „Co nowego”: a post with a picture
 * and one without.
 *
 * The build's own posts would move every shot of the home page with each one
 * published, so publishing would mean retaking it. */
export const feedPosts: BlogPostSummary[] = [
  {
    slug: "radni-w-spolkach",
    path: "/blog/radni-w-spolkach",
    title: "Ilu radnych zasiada w zarządach i radach spółek miejskich",
    description:
      "Policzyliśmy radnych, którzy pracują w spółkach należących do gmin, w których zasiadają, i sprawdziliśmy, z jakich są komitetów.",
    date: "2026-08-20",
    authors: ["Zespół Koryta.pl"],
    image: chart,
    draft: false,
    readingMinutes: 6,
  },
  {
    slug: "szpitale-rady",
    path: "/blog/szpitale-rady",
    title: "Rady społeczne szpitali po wyborach",
    description: "Kto zasiadł w radach szpitali powiatowych w ostatnim roku.",
    date: "2026-08-05",
    authors: ["Jan Kowalski", "Anna Nowak"],
    draft: false,
    readingMinutes: 3,
  },
];

const employment = (
  id: string,
  personName: string,
  start_date: string,
  extra: Partial<RecentEmployment> = {},
): RecentEmployment => ({
  id,
  personId: `os${id}`,
  personName,
  parties: [],
  companyId: "wodociagi",
  companyName: "Wodociągi Przykładowe",
  companyIsPublic: true,
  role: "Członek zarządu",
  start_date,
  end_date: null,
  ...extra,
});

/** Five people in new jobs around the two posts above, so that by date the
 * first post falls inside a row of the desktop's two columns and the second
 * between two rows. Everybody here is invented. */
export const feedEmployments: RecentEmployments = {
  employments: [
    employment("z1", "Anna Przykładowa", "2026-08-28", { parties: ["PO"] }),
    employment("z2", "Jan Testowy", "2026-08-18", { role: "Prezes zarządu" }),
    employment("z3", "Ewa Wzorcowa", "2026-08-12", { parties: ["PSL"] }),
    employment("z4", "Piotr Zmyślony", "2026-08-11", {
      role: "Rada Nadzorcza",
    }),
    employment("z5", "Maria Fikcyjna", "2026-08-01"),
  ],
  nextCursor: null,
};

const link = (name: string, i: number) => ({ id: `link${i}`, name });

/** What /api/nodes/homeLinks answers: the names under the feed, which the
 * server changes every hour. Institutions are in capitals with their town, as
 * most are. Everybody and everything here is invented. */
export const homeLinks: HomeLinks = {
  newest: [
    "Anna Niebyła",
    "Tomasz Przykładny",
    "Ewa Wzorcowa",
    "Magdalena Próbna-Zmyślona",
    "Piotr Zmyślony",
    "Krzysztof Nieistniejący",
    "Maria Fikcyjna",
    "Katarzyna Modelowa",
  ].map(link),
  people: [
    "Adam Testowy",
    "Małgorzata Wymyślona",
    "Paweł Nijaki",
    "Stanisław Dowolny",
    "Aleksandra Umowna-Próbna",
    "Jerzy Roboczy",
    "Barbara Szablonowa",
    "Iwona Pomocnicza",
  ].map(link),
  places: [
    "ZAKŁAD ENERGETYKI CIEPLNEJ (Wzorcowo)",
    "TRAMWAJE (Umownów)",
    "MIEJSKIE PRZEDSIĘBIORSTWO KOMUNIKACJI W ZMYŚLONOWIE W LIKWIDACJI (Zmyślonów Dolny)",
    "WODOCIĄGI UMOWNE (Testowo)",
    "GMINNE PRZEDSIĘBIORSTWO KOMUNALNE PRZYKŁADOWICE",
    "MIEJSKI ZAKŁAD GOSPODARKI ODPADAMI KOMUNALNYMI (Niebylin)",
  ].map(link),
};
