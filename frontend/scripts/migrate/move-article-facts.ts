import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import {
  FieldValue,
  getFirestore,
  type Firestore,
} from "firebase-admin/firestore";
import { z } from "zod";
import type { ExtractionFact, Node } from "../../shared/model";
import { recording, type CommitReceipt } from "./receipt";
import { savingTo, undoRun } from "./receiptFile";
import { reportRemaining } from "./remaining";

/**
 * Take the facts read in articles about somebody else off a person's page.
 *
 * The extractor settles whose a fact is by first name and surname, among the
 * people the matcher found in the article (`matchPeopleByName` in
 * api/ingest/extraction.post.ts), so a page can hold facts about somebody else
 * of its person's name. „To nie ta osoba” only marks a fact and sorts it last.
 *
 * The list says for each page which facts are not its person's, read one by
 * one, and whose page they belong on where there is one. A fact nobody's page
 * claims stays in the collection, as one the matcher found nobody for, and
 * /ekstrakcje still shows it, under first name and surname: the pipeline wrote
 * the page's whole name on it, middle name and all, where the article has none.
 *
 * WHAT IT LEAVES ALONE, and reports: a fact that has moved since the list was
 * made, one a relation was made from, and a page to move to that is gone.
 *
 * `stats.factsCount`, which the table sorts by and shows, follows with the next
 * recount (/api/stats/computeNodes, every night).
 *
 * Every page is a commit of its own, saved to a receipt before it is made, and
 * `--undo` puts back what a receipt names. The list and the receipts name
 * people: they stay outside the repository.
 *
 * Usage, from frontend/ after `npx nuxt prepare`:
 *   run() { npx tsx --tsconfig .nuxt/tsconfig.server.json scripts/migrate/move-article-facts.ts "$@"; }
 *   run --input <list>                     # dry run, emulator
 *   run --input <list> --prod              # dry run, PRODUCTION
 *   run --input <list> --prod --commit     # apply, prints the receipt
 *   ... --drop 3,17                        # leave these numbers out
 *   run --undo <receipt> --prod --commit   # put them back
 *   ... --receipts <folder>                # not ~/.cache/koryta/article-facts
 */

const caseSchema = z.object({
  n: z.number().int().positive(),
  page: z.string(),
  name: z.string(),
  /** Who the facts are about, for the report. */
  who: z.string(),
  /** That person's page, where they have one. */
  to: z.string().optional(),
  facts: z.array(z.string()).min(1),
});
const listSchema = z.array(caseSchema);

export type Case = z.infer<typeof caseSchema>;

type Fact = Pick<
  ExtractionFact,
  "personNodeId" | "personNodeName" | "person" | "subject"
> & {
  promotedEdgeIds?: string[];
};
type Page = Partial<Pick<Node, "type" | "name">> & {
  deleted?: boolean;
  merged_into?: string;
};

/** A Firestore commit takes 500 writes. */
const MOST_IN_A_COMMIT = 400;

export type Move = {
  fact: string;
  to: { id: string; name: string } | null;
  /** The name to write on a fact that goes to nobody's page. */
  named?: Pick<Fact, "person" | "subject">;
};
export type Left = { fact: string; why: string };

/** The name on a fact, without the middle name the page put there. */
function shortNamed(fact: Fact, name: string): Move["named"] {
  const words = name.trim().split(/\s+/);
  if (words.length < 3) return undefined;
  const short = `${words[0]} ${words.at(-1)}`;
  if (fact.person === name) return { person: short };
  if (fact.subject === name) return { subject: short };
  return undefined;
}

/** What to do with one page's facts, from the documents as they are stored. */
export function planMoves(
  { page, name, to, facts }: Case,
  stored: ReadonlyMap<string, Fact | undefined>,
  target: Page | undefined,
): { moves: Move[]; left: Left[]; done: number } {
  const moves: Move[] = [];
  const left: Left[] = [];
  let done = 0;
  const gone =
    to !== undefined &&
    (target?.type !== "person" ||
      target.deleted === true ||
      target.merged_into !== undefined);
  for (const id of facts) {
    const fact = stored.get(id);
    if (!fact) {
      left.push({ fact: id, why: "is gone" });
    } else if (fact.personNodeId === to) {
      done++;
    } else if (fact.personNodeId !== page) {
      left.push({ fact: id, why: "is on another page by now" });
    } else if (gone) {
      left.push({ fact: id, why: `the page to move it to (${to}) is gone` });
    } else if ((fact.promotedEdgeIds ?? []).length > 0) {
      left.push({ fact: id, why: "a relation was made from it" });
    } else {
      const named = to === undefined ? shortNamed(fact, name) : undefined;
      moves.push({
        fact: id,
        to: to === undefined ? null : { id: to, name: target!.name! },
        ...(named ? { named } : {}),
      });
    }
  }
  return { moves, left, done };
}

/** The list without the numbers struck from it. A number that is not on it is
 * a slip, and stops the run. */
export function without(cases: readonly Case[], drop: string): Case[] {
  const struck = drop
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean)
    .map(Number);
  const known = new Set(cases.map(({ n }) => n));
  const unknown = struck.filter((n) => !known.has(n));
  if (unknown.length > 0) {
    throw new Error(`Not on the list: ${unknown.join(", ")}`);
  }
  return cases.filter(({ n }) => !struck.includes(n));
}

async function readFacts(
  db: Firestore,
  ids: readonly string[],
): Promise<Map<string, Fact | undefined>> {
  const found = new Map<string, Fact | undefined>();
  for (let i = 0; i < ids.length; i += MOST_IN_A_COMMIT) {
    const refs = ids
      .slice(i, i + MOST_IN_A_COMMIT)
      .map((id) => db.collection("extractions").doc(id));
    for (const doc of await db.getAll(...refs)) {
      found.set(doc.id, doc.data() as Fact | undefined);
    }
  }
  return found;
}

async function move(
  db: Firestore,
  cases: readonly Case[],
  save: ((receipt: CommitReceipt) => void) | undefined,
): Promise<void> {
  const total = { off: 0, moved: 0, done: 0, left: 0 };
  const pages = new Set<string>();
  for (const entry of cases) {
    const { n, page, name, who, to, facts } = entry;
    const stored = await readFacts(db, facts);
    const target = to
      ? ((await db.collection("nodes").doc(to).get()).data() as Page)
      : undefined;
    const { moves, left, done } = planMoves(entry, stored, target);
    total.done += done;
    total.left += left.length;
    if (moves.length + left.length > 0) {
      const where = to ? `to ${target?.name ?? "?"} (${to})` : "off the page";
      console.log(
        `${n}. ${name} (${page}): ${moves.length} ${where}, about ${who}`,
      );
    }
    for (const { fact, why } of left) {
      console.log(`     left: ${fact} ${why}`);
    }
    if (moves.length === 0) continue;
    pages.add(page);
    total[to ? "moved" : "off"] += moves.length;
    if (!save) continue;
    for (let i = 0; i < moves.length; i += MOST_IN_A_COMMIT) {
      const { batch, commit } = recording(db);
      for (const { fact, to: person, named } of moves.slice(
        i,
        i + MOST_IN_A_COMMIT,
      )) {
        batch.update(db.collection("extractions").doc(fact), {
          personNodeId: person?.id ?? FieldValue.delete(),
          personNodeName: person?.name ?? FieldValue.delete(),
          ...named,
        });
      }
      await commit({ page, name }, save);
    }
  }
  console.log(
    `\n${save ? "Changed" : "Would change"} ${pages.size} pages: ` +
      `${total.off} facts off, ${total.moved} to the right page. ` +
      `Already done: ${total.done}. Left alone: ${total.left}.`,
  );
  if (save) return;
  reportRemaining({ facts: total.off + total.moved });
  console.log("\nDry run. Re-run with --commit to apply.");
}

async function main() {
  const { values } = parseArgs({
    options: {
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
      input: { type: "string" },
      drop: { type: "string", default: "" },
      undo: { type: "string" },
      receipts: {
        type: "string",
        default: join(homedir(), ".cache/koryta/article-facts"),
      },
    },
  });
  const { prod, commit, input, drop, undo, receipts } = values;
  if (!prod) {
    process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  const app = initializeApp({ projectId: "koryta-pl" });
  const db = getFirestore(app, "koryta-pl");
  const target = prod ? "PRODUCTION" : "emulator";
  console.log(`${target}, ${commit ? "writing" : "dry run"}`);
  if (undo) {
    await undoRun(db, undo, target, commit);
  } else if (input) {
    const cases = listSchema.parse(JSON.parse(readFileSync(input, "utf8")));
    const save = commit ? savingTo(receipts, target) : undefined;
    await move(db, without(cases, drop), save);
  } else {
    throw new Error("Say which list: --input <file>, or --undo <receipt>");
  }
}

// Importable by the tests, which check the planning without Firestore.
if (process.argv[1]?.endsWith("move-article-facts.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
