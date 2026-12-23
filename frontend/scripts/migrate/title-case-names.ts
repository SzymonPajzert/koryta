import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  Timestamp,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { withoutInternalFields } from "../../server/utils/revisions";
import { reportRemaining } from "./remaining";

/**
 * Put the stored names out of capitals: „TRAMWAJE WARSZAWSKIE (Warszawa)” is
 * „Tramwaje Warszawskie (Warszawa)”, and „ANNA NOWAK” is „Anna Nowak”.
 *
 * The register spells a company in capitals, and the pipelines sent the names
 * as they came until `title_case` in data/pipelines/src/entities/company.py.
 * They write the new ones right, but the night's import keeps the name a page
 * has (`--max-company-renames`), so the stored ones wait for this. Run it
 * before raising that cap: until then every company reads as renamed.
 *
 * An institution's new name comes from `--input`, a file of `{krs, name}`
 * records - the shape `CompaniesPayloads` emits - so the rule has no second
 * copy here. It is taken only where it is the stored name in another case: a
 * company the register renamed is the import's to rename. A name a person
 * typed (`nameSource: "manual"`) is left alone, and so is one the pipelines
 * leave in capitals, unsure of a word in it. Without the file only people are
 * looked at.
 *
 * A person's name is put into case here: 30 pages an upload made in capitals
 * before 2026-09-12, and the few a reader typed all in lower case.
 *
 * Each change gets a revision, approved where the page has an approved one,
 * as the ingest files it. A page renamed since it was read is left out.
 *
 * Usage. Produce the names from the pipelines, on a build with `title_case`:
 *   cd data/pipelines && .venv/bin/koryta CompaniesPayloads --no-backup \
 *     --refresh :Companies --output stderr 2> /tmp/companies.jsonl
 * then, against the running dev:prod-data emulator:
 *   npx tsx scripts/migrate/title-case-names.ts --input /tmp/companies.jsonl
 *   npx tsx scripts/migrate/title-case-names.ts --input ... --commit
 * Against production:
 *   npx tsx scripts/migrate/title-case-names.ts --input ... --prod
 *   npx tsx scripts/migrate/title-case-names.ts --input ... --prod --commit
 */

const AUTHOR = "migration:title-case-names";

type Stored = {
  type?: unknown;
  name?: unknown;
  nameSource?: unknown;
  krsNumber?: unknown;
};

const krsKey = (krs: unknown) => String(krs).trim().padStart(10, "0");

const sameWords = (one: string, other: string) =>
  one.toLocaleUpperCase("pl") === other.toLocaleUpperCase("pl");

/** The names the pipelines give, by KRS number. Lines that are no record are
 * passed over: the pipeline prints its own beside them. */
export function readNames(text: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const line of text.split("\n")) {
    if (!line.startsWith("{")) continue;
    const { krs, name } = JSON.parse(line) as Record<string, unknown>;
    if (krs && typeof name === "string" && name) names.set(krsKey(krs), name);
  }
  return names;
}

/** A person's name with every word that shouts put into case, and one typed
 * all in lower case with its capitals. */
export function personInCase(name: string): string {
  const flat = name === name.toLowerCase();
  return name.replace(/\p{L}{2,}/gu, (word) =>
    flat || word === word.toUpperCase()
      ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
      : word,
  );
}

/** What the page should be called, or undefined where it stays as it is. */
export function newName(
  node: Stored,
  names: Map<string, string>,
): string | undefined {
  const { type, name, nameSource, krsNumber } = node;
  if (typeof name !== "string" || !name || nameSource === "manual") return;
  if (type === "person") {
    const cased = personInCase(name);
    return cased === name ? undefined : cased;
  }
  const given = type === "place" ? names.get(krsKey(krsNumber)) : undefined;
  return given && given !== name && sameWords(given, name) ? given : undefined;
}

async function main() {
  const isProd = process.argv.includes("--prod");
  const commit = process.argv.includes("--commit");
  const at = process.argv.indexOf("--input");
  const input = at === -1 ? undefined : process.argv[at + 1];
  if (!isProd) {
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  const db = getFirestore(
    initializeApp({ projectId: "koryta-pl" }),
    "koryta-pl",
  );
  const names = readNames(input ? readFileSync(input, "utf8") : "");
  console.log(
    `Connecting to ${isProd ? "PRODUCTION" : "local emulator"} Firestore` +
      (commit ? "" : " (dry run - pass --commit to apply)") +
      (input
        ? `; ${names.size} names in ${input}`
        : "; no --input, so people only"),
  );

  const changes: { doc: QueryDocumentSnapshot; to: string }[] = [];
  const count = { person: 0, place: 0 };
  let published = 0;
  let inCapitals = 0;
  for (const type of ["person", "place"] as const) {
    const nodes = await db.collection("nodes").where("type", "==", type).get();
    for (const doc of nodes.docs) {
      const data = doc.data();
      if (data.deleted === true || data.merged_into) continue;
      const to = newName(data, names);
      if (to) {
        changes.push({ doc, to });
        count[type]++;
        if (data.published === true) published++;
        console.log(`${doc.id}\t${data.name}\t->\t${to}`);
      } else if (type === "place") {
        const own = String(data.name).replace(/\s*\([^()]*\)\s*$/, "");
        if (own && own === own.toUpperCase()) inCapitals++;
      }
    }
  }
  console.log(
    `\n${count.place} institutions and ${count.person} people to rename, ` +
      `${published} of them published; ${inCapitals} institutions stay in capitals.`,
  );
  if (!commit) {
    reportRemaining({ institutions: count.place, people: count.person });
    return;
  }

  let written = 0;
  for (let i = 0; i < changes.length; i += 200) {
    const chunk = changes.slice(i, i + 200);
    const snapshots = await db.getAll(...chunk.map(({ doc }) => doc.ref));
    const batch = db.batch();
    chunk.forEach(({ to }, index) => {
      const snapshot = snapshots[index]!;
      const data = snapshot.data();
      if (!data || newName(data, names) !== to) return;
      const approved = !!data.revision_id;
      const now = Timestamp.now();
      const revision = db.collection("revisions").doc();
      batch.set(revision, {
        node_id: snapshot.id,
        collection: "nodes",
        data: { ...withoutInternalFields(data), name: to },
        update_time: now,
        update_user: AUTHOR,
        update_automatic: true,
        status: approved ? "approved" : "pending",
        ...(approved ? { review_user: AUTHOR, review_time: now } : {}),
      });
      batch.update(snapshot.ref, {
        name: to,
        ...(approved ? { revision_id: revision } : {}),
      });
      written++;
    });
    await batch.commit();
  }
  console.log(
    `Renamed ${written} pages; ${changes.length - written} changed meanwhile.`,
  );
}

if (process.argv[1]?.endsWith("title-case-names.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
