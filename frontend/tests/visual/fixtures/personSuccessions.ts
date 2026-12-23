import type { PersonSuccessions } from "../../../server/api/edges/successions.get";

/** /api/edges/successions for the seeded Jan Kowalski's post at Orlen: taken
 * over from one person, handed on the day two such seats changed hands, and
 * one change the reader is told of without a name. No seeded person has all
 * three. The others are made up. */
export const personSuccessions: PersonSuccessions = {
  posts: [
    {
      companyId: "2",
      companyName: "Orlen",
      role: "Zarząd",
      start: "2023-04-01",
      end: "2024-09-30",
      predecessor: {
        edgeId: "zmiana-przed",
        personId: "z1",
        personName: "Krzysztof Stanisław Wielkopolański",
        parties: ["PSL"],
        start: "2019-05-28",
        end: "2023-04-01",
        published: true,
        gapDays: 0,
      },
      successor: null,
      batchSize: 1,
    },
    {
      companyId: "2",
      companyName: "Orlen",
      role: "Zarząd",
      start: "2023-04-01",
      end: "2024-09-30",
      predecessor: null,
      successor: {
        edgeId: "zmiana-po",
        personId: "z2",
        personName: "Ewa Przykładowa",
        parties: ["PiS"],
        start: "2024-11-15",
        end: null,
        published: true,
        gapDays: 46,
      },
      batchSize: 2,
    },
  ],
  hidden: 1,
};
