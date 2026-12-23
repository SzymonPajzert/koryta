import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import { removeEdgeInBatch } from "../../server/utils/edgeRemoval";
import { pageIsPublic } from "../../shared/model";
import {
  commitSchema,
  recording,
  undoing,
  type CommitReceipt,
} from "./receipt";
import { reportRemaining } from "./remaining";

/**
 * Take a powiat off a company's owners where it stood in for a gmina.
 *
 * The company ingest files an owner whose gmina has no node under the powiat
 * above it (`findRegionByTeryt` in server/api/ingest/company.post.ts): 131
 * links on 115 public pages on the 2026-12-23 export. /api/ingest/region gives
 * every gmina its node, each night before the companies go up, so no more come.
 * The import then draws the gmina's own link, and the powiat's stays beside it
 * as a second owner.
 *
 * Which links go is a list's to say, each checked against the register: a link
 * the register does give to a powiat looks the same. A list can also name a
 * gmina's link, where the register means the town of the same name beside it.
 * The script finds no work of its own, so once a list is done it stays here:
 * what is in archive/ runs without arguments.
 *
 * A page is one commit, through the removal of the admin's button
 * (`removeEdgeInBatch`), and only once every gmina listed for it stands there
 * as an owner a reader sees: on most of these pages the powiat is the only
 * owner shown. The import finds a removed link and draws no other (`findEdge`).
 * Neither the seat, a link of its own, nor `isPublic` depends on an owner's.
 *
 * Each page's receipt is saved beside the list before its commit, and `--undo`
 * puts back what the receipt names (`undoing` in receipt.ts).
 *
 * Usage, from frontend/ after `npx nuxt prepare`, with the list and the receipt
 * kept out of the repository:
 *   run() { npx tsx --tsconfig .nuxt/tsconfig.server.json scripts/migrate/take-powiat-owners-off.ts "$@"; }
 *   run --input list.json                  # dry run, emulator
 *   run --input list.json --prod           # dry run, PRODUCTION
 *   run --input list.json --prod --commit
 *   run --undo list-receipt-<time>.json --prod --commit
 */

const AUTHOR = { uid: "migration:take-powiat-owners-off" };

/** A link to take off. Anything else a list says is for its reader. */
const linkSchema = z.object({
  /** The company's page. */
  page: z.string().min(1),
  edge: z.string().min(1),
  /** The region the link is from. */
  region: z.string().min(1),
  /** The gminy the register names instead, by TERYT code. */
  gminy: z.array(z.string().regex(/^\d{7}$/, "a gmina's TERYT code")).min(1),
});

const receiptSchema = z.object({
  target: z.string(),
  at: z.string(),
  pages: z.array(commitSchema),
});

type Link = z.infer<typeof linkSchema>;
type Fields = Record<string, unknown>;

/** A list, a receipt or a command line this cannot act on. */
class UsageError extends Error {}

function parseAs<T>(schema: z.ZodType<T>, text: string): T {
  const { data, error } = schema.safeParse(JSON.parse(text));
  if (!error) return data;
  const { path, message } = error.issues[0]!;
  throw new UsageError(`${path.join(".")}: ${message}`);
}

function parseList(text: string): Link[] {
  const links = parseAs(z.array(linkSchema).min(1), text);
  if (new Set(links.map(({ edge }) => edge)).size < links.length) {
    throw new UsageError("Two rows are the same link");
  }
  return links;
}

/** What the removal says in the link's history. */
export function removalReason(gminy: string[], region: string): string {
  // A city with powiat rights: the powiat goes by the city's name.
  if (gminy.length === 1 && gminy[0] === `Gmina ${region}`) {
    return `To samo miasto co ${gminy[0]}.`;
  }
  const names = new Intl.ListFormat("pl").format(gminy);
  const are = gminy.length === 1 ? "Właścicielem jest" : "Właścicielami są";
  return `${are} ${names}, nie ${region}.`;
}

type Removal = { edge: string; stored: Fields; reason: string };

/** What one page's commit takes off, or why it is left as it is. */
async function planPage(
  db: Firestore,
  page: string,
  links: readonly Link[],
): Promise<{ name: string; off: Removal[]; already: number; why: string[] }> {
  const [company, found] = await Promise.all([
    db.collection("nodes").doc(page).get(),
    db
      .collection("edges")
      .where("target", "==", page)
      .where("type", "==", "owns")
      .get(),
  ]);
  const owners = new Map(found.docs.map((doc) => [doc.id, doc.data()]));
  const sources = new Set([...owners.values()].map((edge) => edge.source));
  const regions = new Map<string, Fields>();
  if (sources.size > 0) {
    const refs = [...sources].map((id) => db.collection("nodes").doc(id));
    for (const doc of await db.getAll(...refs)) {
      regions.set(doc.id, doc.data() ?? {});
    }
  }

  /** The owners a reader sees that are regions, by TERYT code. */
  const shown = new Map<string, string>();
  for (const edge of owners.values()) {
    const region = regions.get(edge.source)!;
    if (region.teryt && pageIsPublic(edge) && pageIsPublic(region)) {
      shown.set(String(region.teryt), String(region.name));
    }
  }

  const off: Removal[] = [];
  const why: string[] = [];
  let already = 0;
  for (const { edge, region, gminy } of links) {
    const stored = owners.get(edge);
    const missing = gminy.filter((teryt) => !shown.has(teryt));
    if (stored?.source !== region) {
      why.push(`${edge} is not a link of ${region} to this page`);
    } else if (stored.deleted === true) {
      already++;
    } else if (missing.length > 0) {
      why.push(`${missing.join(", ")} not an owner there yet`);
    } else {
      const names = gminy.map((teryt) => shown.get(teryt)!);
      const reason = removalReason(names, String(regions.get(region)!.name));
      off.push({ edge, stored, reason });
    }
  }
  const name = String(company.data()?.name ?? page);
  return { name, off, already, why };
}

type Outcome = {
  pages: number;
  /** Links taken off or put back; on a dry run, those that would be. */
  links: number;
  already: number;
  refused: { page: string; name: string; why: string }[];
};

type Save = (receipt: CommitReceipt) => void;

/** Takes the listed links off, page by page. `save` gets a page's receipt
 * before its commit; without one, only says what would go. */
async function takeOff(
  db: Firestore,
  links: readonly Link[],
  save?: Save,
): Promise<Outcome> {
  const outcome: Outcome = { pages: 0, links: 0, already: 0, refused: [] };
  for (const page of new Set(links.map((link) => link.page))) {
    const own = links.filter((link) => link.page === page);
    const { name, off, already, why } = await planPage(db, page, own);
    outcome.already += already;
    if (why.length > 0) {
      outcome.refused.push({ page, name, why: why.join("; ") });
      continue;
    }
    if (off.length === 0) continue;
    if (save) {
      const { batch, commit } = recording(db);
      for (const { edge, stored, reason } of off) {
        const ref = db.collection("edges").doc(edge);
        await removeEdgeInBatch(db, batch, AUTHOR, ref, stored, reason);
      }
      await commit({ page, name }, save);
    }
    outcome.pages++;
    outcome.links += off.length;
    console.log(`${name}  ${linkTo(page)}`);
    for (const { reason } of off) console.log(`    ${reason}`);
  }
  return outcome;
}

/** Puts back the commits of a receipt; without `commit`, only says which. */
async function putBack(
  db: Firestore,
  commits: readonly CommitReceipt[],
  commit: boolean,
): Promise<Outcome> {
  const outcome: Outcome = { pages: 0, links: 0, already: 0, refused: [] };
  for (const receipt of commits) {
    const { page, name } = receipt;
    const { work, back, already, kept } = await undoing(db, receipt);
    outcome.already += already;
    for (const { path, why } of kept) {
      outcome.refused.push({ page, name, why: `${path} ${why}` });
    }
    if (back === 0) continue;
    if (commit) await work.commit({ page, name }, () => {});
    outcome.pages++;
    outcome.links += back;
    console.log(`${name}, links: ${back}  ${linkTo(page)}`);
  }
  return outcome;
}

function linkTo(page: string): string {
  return `https://autopush.koryta.pl/instytucja/${page}`;
}

function report(outcome: Outcome, did: string): void {
  const { pages, links, already, refused } = outcome;
  if (refused.length > 0) console.log("\nLeft alone:");
  for (const { page, name, why } of refused) {
    console.log(`  ${name}: ${why}  ${linkTo(page)}`);
  }
  console.log(
    `\n${did}: ${links} links on ${pages} pages. ` +
      `Already done: ${already}. Left alone: ${refused.length}.`,
  );
}

/** Saves a receipt beside the list at `path`, whole after every commit. */
function savingBeside(path: string, target: string): Save {
  const at = new Date().toISOString();
  const stamp = at.replace(/\D/g, "").slice(0, 14);
  const file = `${path.replace(/\.json$/, "")}-receipt-${stamp}.json`;
  const pages: CommitReceipt[] = [];
  return (receipt) => {
    if (pages.length === 0) console.log(`Receipt: ${file}\n`);
    pages.push(receipt);
    writeFileSync(`${file}.part`, JSON.stringify({ target, at, pages }));
    renameSync(`${file}.part`, file);
  };
}

export async function main(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      input: { type: "string" },
      undo: { type: "string" },
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
    },
  });
  const { input, undo, prod, commit } = values;
  const path = input ?? undo;
  if (!path || (input && undo)) {
    throw new UsageError("Name --input <list> or --undo <receipt>");
  }
  const text = readFileSync(path, "utf8");

  if (!prod) {
    process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  // The shared server code logs every write, which would bury the report.
  console.info = () => {};
  const db = getFirestore(
    initializeApp({ projectId: "koryta-pl" }),
    "koryta-pl",
  );
  const target = prod ? "PRODUCTION" : "emulator";
  console.log(`${target}${commit ? "" : ", dry run"}\n`);

  let outcome: Outcome;
  if (undo) {
    const receipt = parseAs(receiptSchema, text);
    if (receipt.target !== target) {
      throw new UsageError(`That receipt is from ${receipt.target}`);
    }
    outcome = await putBack(db, receipt.pages, commit);
    report(outcome, commit ? "Put back" : "Would put back");
  } else {
    const save = commit ? savingBeside(path, target) : undefined;
    outcome = await takeOff(db, parseList(text), save);
    report(outcome, commit ? "Took off" : "Would take off");
  }
  if (commit) {
    console.log("Readers may see the old pages for up to six hours.");
  } else {
    reportRemaining({ links: outcome.links });
    console.log("\nDry run. Re-run with --commit to apply.");
  }
}

if (process.argv[1]?.endsWith("take-powiat-owners-off.ts")) {
  main(process.argv.slice(2))
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error instanceof UsageError ? error.message : error);
      process.exit(1);
    });
}
