import type { Page } from "@playwright/test";
import { partyColors } from "../../../shared/misc";

/** A seeded article that no other spec writes to, answered here as one that
 * names sixty people: the seed holds nobody an article names, and an article's
 * graph waits for a click above fifty. Opened by a navigation in the browser
 * (../openInApp.ts), or the server would answer for the seed. */
export const BIG_ARTICLE = "/artykul/artykul-placeholder-5-a5";
const ID = "a5";

/** Made-up people: ten first names, each with six words that are nobody's. */
const FIRST_NAMES = [
  "Adam",
  "Barbara",
  "Czesław",
  "Dorota",
  "Emil",
  "Felicja",
  "Grzegorz",
  "Halina",
  "Ignacy",
  "Justyna",
];
const SURNAMES = [
  "Makieta",
  "Szablon",
  "Przykład",
  "Atrapa",
  "Pierwowzór",
  "Odbitka",
];
const PARTIES = ["PO", "PiS", "PSL", "Konfederacja", "Nowa Lewica", undefined];

const people = FIRST_NAMES.flatMap((first, i) =>
  SURNAMES.map((surname, j) => ({
    id: `osoba${i * SURNAMES.length + j}`,
    name: `${first} ${surname}`,
    party: PARTIES[(i + j) % PARTIES.length],
  })),
);

const mentions = people.map(({ id, name }) => ({
  edgeId: `mentions-${id}`,
  nodeId: id,
  name,
  nodeType: "person",
  published: true,
}));

/** What the server draws of them: each with two companies of their own, one of
 * eight that several share and one of sixteen gminy, 204 nodes in all. That is
 * past the 200 the canvas lays out once instead of animating. */
function layout() {
  const nodes: Record<string, Record<string, unknown>> = {};
  const edges: Record<string, unknown>[] = [];
  const place = (id: string, name: string) => {
    nodes[id] = {
      id,
      name,
      type: "rect",
      color: "#6b7a83",
      entityType: "place",
      visibility: true,
      stats: { people: 1 },
    };
  };
  const region = (id: string, name: string) => {
    nodes[id] = {
      id,
      name,
      type: "document",
      color: "#3f7d54",
      entityType: "region",
      visibility: true,
      stats: { people: 1 },
    };
  };

  people.forEach(({ id, name, party }, i) => {
    nodes[id] = {
      id,
      name,
      type: "circle",
      color: party ? partyColors[party] : "#898781",
      entityType: "person",
      parties: party ? [party] : [],
      visibility: true,
      stats: { people: 0 },
    };
    const own = [`spolka${i}a`, `spolka${i}b`];
    own.forEach((company, n) =>
      place(company, `SPÓŁKA PRZYKŁADOWA NR ${i * 2 + n + 1}`),
    );
    const shared = `wspolna${i % 8}`;
    place(shared, `ZAKŁAD PRZYKŁADOWY NR ${(i % 8) + 1}`);
    const gmina = `gmina${i % 16}`;
    region(gmina, `Gmina Przykładowa ${(i % 16) + 1}`);
    for (const company of [...own, shared]) {
      edges.push({
        id: `${id}-${company}`,
        source: id,
        target: company,
        type: "employed",
        label: "pracuje",
        visibility: true,
      });
    }
    edges.push({
      id: `${id}-${gmina}`,
      source: id,
      target: gmina,
      type: "election",
      label: "kandydatura",
      visibility: true,
    });
  });
  return { nodes, edges, nodeGroups: [] };
}

/** Answers the article's page with the sixty people, and its graph once the
 * returned function is called. */
export async function answerForTheBigArticle(page: Page) {
  await page.route(`**/api/articles/${ID}/relations**`, (route) =>
    route.fulfill({ json: { topics: [], mentions } }),
  );
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(`**/api/graph/article/${ID}**`, async (route) => {
    await held;
    // A test that is over by now has closed the page.
    await route.fulfill({ json: layout() }).catch(() => {});
  });
  return answer;
}
