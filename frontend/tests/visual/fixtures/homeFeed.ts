import type {
  RecentEmployment,
  RecentEmployments,
} from "../../../server/api/edges/recentEmployments.get";
import type { ServiceMilestones } from "../../../server/api/edges/serviceMilestones.get";
import type { BlogPostSummary } from "../../../shared/blog";
import { warsawDate } from "../../../shared/dates";
import { NOW } from "../clock";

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
    image: "/social-card.png",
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

/** What /api/edges/serviceMilestones answers over the seed on ../clock.ts's
 * day: no staż card. The server counts from its own today, and the seed's
 * open posts come round every January and April. */
export const noMilestones: ServiceMilestones = {
  milestones: [],
  scope: "recent",
  total: 0,
  upcoming: 0,
  past: 0,
  nextOffset: null,
  today: warsawDate(NOW),
};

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
