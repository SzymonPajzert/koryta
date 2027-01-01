/** What the papers wrote about somebody, for agents: a search of every press
 * article the crawl has read, in an index that stands on one machine.
 *
 * The index is a private file, whole articles in it, so it is neither in the
 * repository nor in a bucket, and a machine without it has to say so: an empty
 * answer there would read as "no paper has written about him".
 *
 * An SQLite file with two tables: `art`, one row per article with its text
 * deflated, and `fts`, an FTS5 index over `art.id` that keeps no text of its
 * own. FTS5 takes the accents off but leaves „ł”, which the builder writes as
 * „l”; a question has to do the same.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

/** Set KORYTA_PRESS_INDEX to read another copy. */
export const pressFile = () =>
  process.env.KORYTA_PRESS_INDEX ||
  join(homedir(), ".cache/koryta/press-archive/archive.db");

const PLAIN: Record<string, string> = {
  ą: "a",
  ć: "c",
  ę: "e",
  ł: "l",
  ń: "n",
  ó: "o",
  ś: "s",
  ź: "z",
  ż: "z",
};

/** Lower case and no Polish letters, one character for one, so that a place
 * found in the folded text is the same place in the text. */
export const fold = (text: string): string =>
  text.toLowerCase().replace(/[ąćęłńóśźż]/g, (letter) => PLAIN[letter]!);

/** What the cases of a Polish name begin with: Kowalska and Kowalskiej with
 * `kowalsk`, Marek with `marek` and, for Marka, `mark`, Agnieszka with
 * `agnieszk` and, for Agnieszce, `agnieszc`. */
export function beginnings(name: string): string[] {
  const word = fold(name);
  const found = [word];
  if (/[aeiouy]$/.test(word)) {
    found[0] = word.slice(0, -1);
    // Not -ska, -cka and -dzka, which go the way of an adjective.
    if (/ka$/.test(word) && !/(?:s|c|dz)ka$/.test(word))
      found.push(`${word.slice(0, -2)}c`);
    if (/ga$/.test(word)) found.push(`${word.slice(0, -2)}dz`);
    if (/ta$/.test(word)) found.push(`${word.slice(0, -2)}c`);
  } else {
    const dropped = /^(.*[^aeiouy])i?[eo]([klcnrm])$/.exec(word);
    if (dropped && word.length > 4) found.push(dropped[1]! + dropped[2]!);
    if (/t$/.test(word)) found.push(`${word.slice(0, -1)}c`);
  }
  return found;
}

/** The endings of a first name, by how the nominative ends. Named one by one,
 * as Jan* is Janina and Janusz too. */
function firstNames(name: string): string[] {
  const word = fold(name);
  const endings = /a$/.test(word)
    ? ["a", "y", "i", "ie", "e", "o", "ze", "zie"]
    : /[iy]$/.test(word)
      ? ["i", "y", "ego", "iego", "emu", "iemu", "im", "ym"]
      : ["", "a", "o", "owi", "em", "iem", "ie", "zie", "u", "e", "ze"];
  return beginnings(name).flatMap((start) =>
    endings.map((ending) => start + ending),
  );
}

const SURNAME_ENDINGS =
  "(?:i?(?:a|e|u|em|owi|ow|om|owie|ami|ach|ego|emu|ej|ch|mi|m)?|[oy]|ym|ych|ymi|ze|zie)";

/** The parts of „Jan Maria Kowalski-Nowak” that count: Jan, Kowalski, Nowak.
 * Letters alone, as FTS5 takes a hyphen or an apostrophe for a mistake. */
function partsOf(name: string): { first: string; last: string[] } {
  const [first, ...others] = name
    .normalize("NFC")
    .split(/\s+/)
    .map((word) => word.match(/\p{L}{2,}/gu) ?? [])
    .filter((parts) => parts.length);
  if (!first) throw new Error(`No name in „${name}”.`);
  return { first: first[0]!, last: others.at(-1) ?? [] };
}

/** FTS5's question for a person: the first name beside the surname, either
 * way round, with room for a second name. NEAR takes no OR inside it. */
export function personQuery(name: string): string {
  const { first, last } = partsOf(name);
  const surnames = last.reduce<string[]>(
    (rows, part) =>
      rows.flatMap((row) =>
        beginnings(part).map((start) => `${row} ${start}*`),
      ),
    [""],
  );
  return firstNames(first)
    .flatMap((form) => surnames.map((surname) => `NEAR(${form}${surname}, 2)`))
    .join(" OR ");
}

/** The same person in a folded text. */
function personPattern(name: string): RegExp {
  const { first, last } = partsOf(name);
  const given = `(?:${firstNames(first).join("|")})`;
  const surname = last
    .map((part) => `(?:${beginnings(part).join("|")})${SURNAME_ENDINGS}`)
    .join("[\\s-]+");
  // A second name, an initial or the first half of a double surname.
  const between =
    "[\\s-]+(?:(?!(?:oraz|fot)\\b)(?:[a-z]{3,}|[a-z]\\.)[\\s-]+)?";
  const either = surname
    ? `(?:${given}${between}${surname}|${surname}\\s+${given})`
    : given;
  return new RegExp(`(?<![a-z])${either}(?![a-z])`, "g");
}

/** The words of an FTS5 question, for finding the place to quote. */
function wordsPattern(query: string): RegExp | undefined {
  const words = fold(query.replace(/\b(?:AND|OR|NOT|NEAR)\b/g, " "))
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2);
  return words.length
    ? new RegExp(`(?<![a-z0-9])(?:${words.join("|")})`, "g")
    : undefined;
}

export interface ArticlesQuestion {
  /** „Jan Kowalski”, in the nominative. */
  person?: string;
  /** FTS5: words, word*, "a phrase", AND, OR, NOT, NEAR(a b, 12). */
  query?: string;
  /** Days, YYYY-MM-DD; an article with no date is left out by either, and the
   * answer says how many were. */
  since?: string;
  until?: string;
  /** Part of the address: `gazetalubuska.pl`. */
  site?: string;
  newest?: boolean;
  limit?: number;
  /** One article, whole. */
  id?: number;
}

interface Article {
  id: number;
  url: string;
  date: string;
  title: string;
  z: Uint8Array;
  copies: number;
}

/** How much of one article `id` gives. */
const LONGEST = 12_000;
const AROUND = 280;
/** How many of the articles found are read for a place to quote: Dec* finds
 * every Decyk too. */
const MOST_READ = 5_000;

const textOf = (article: Article) =>
  inflateSync(article.z).toString("utf8").replace(/\s+/g, " ").trim();

const headOf = ({ id, url, date, title, copies }: Article) =>
  `[${id}] ${date || "no date"} ${/^https?:/.test(url) ? "" : "https://"}${url} | ${title}` +
  (copies > 1 ? ` (+${copies - 1} copies elsewhere)` : "");

/** Two places that answer the question and were not quoted before: a paper's
 * pages carry the same headlines of other articles. Undefined where there is
 * none, as where the words the index found do not stand together as a name. */
function quote(
  text: string,
  pattern: RegExp | undefined,
  quoted: Set<string>,
): string | undefined {
  if (!pattern) return text.slice(0, AROUND * 2);
  const plain = fold(text);
  const places: number[] = [];
  for (const { index } of plain.matchAll(pattern)) {
    const words = plain.slice(index, index + 90);
    const known = quoted.has(words);
    quoted.add(words);
    if (known || index - (places.at(-1) ?? -Infinity) <= AROUND) continue;
    places.push(index);
    if (places.length === 2) break;
  }
  if (!places.length) return undefined;
  return places
    .map((place) => text.slice(Math.max(0, place - AROUND), place + AROUND))
    .join(" […] ");
}

/** A day as the index writes it. They are compared as text, so any other
 * spelling would find nothing, or everything. */
function dayOf(day?: string): string | undefined {
  if (!day || /^\d{4}-\d\d-\d\d$/.test(day)) return day;
  throw new Error(`Nothing was searched: write „${day}” as YYYY-MM-DD.`);
}

/** A paper as the index writes it: no scheme, and hardly ever a www. */
const siteOf = (site = "") =>
  site
    .trim()
    .toLowerCase()
    .replace(/^(?:https?:\/\/)?(?:www\.)?/, "");

const NOT_HERE = (file: string) =>
  `Nothing was searched: there is no press index on this machine (${file}). ` +
  "It stands on predator alone. This is not an answer that no paper wrote " +
  "about them.";

export function articlesSearch(
  question: ArticlesQuestion,
  file = pressFile(),
): string {
  if (!existsSync(file)) throw new Error(NOT_HERE(file));
  // Not imported at the top: a Node without it would then start no tool at all.
  const sqlite = process.getBuiltinModule("node:sqlite") as
    typeof import("node:sqlite") | undefined;
  if (!sqlite) {
    throw new Error(`Nothing was searched: no SQLite in ${process.version}.`);
  }
  const db = new sqlite.DatabaseSync(file, { readOnly: true });
  try {
    const { person, query, since, until, site, newest, limit = 8 } = question;
    if (question.id !== undefined) {
      const article = db
        .prepare("SELECT * FROM art WHERE id = ?")
        .get(question.id) as unknown as Article | undefined;
      if (!article) return `No article ${question.id}.`;
      const text = textOf(article);
      return [
        headOf(article),
        text.slice(0, LONGEST) + (text.length > LONGEST ? " […]" : ""),
      ].join("\n");
    }
    const match = [person && `(${personQuery(person)})`, query && `(${query})`]
      .filter(Boolean)
      .join(" AND ")
      .replace(/[łŁ]/g, "l");
    if (!match) throw new Error("Ask for a `person`, a `query` or an `id`.");

    const conditions = [
      ["fts MATCH ?", match],
      ["art.date >= ?", dayOf(since)],
      // An article with no date has an empty one, which is before every day.
      ["art.date BETWEEN '1' AND ?", dayOf(until)],
      ["instr(lower(art.url), ?) > 0", siteOf(site)],
    ].filter((pair): pair is [string, string] => Boolean(pair[1]));
    const values = conditions.map(([, value]) => value);
    const from = `FROM fts JOIN art ON art.id = fts.rowid WHERE ${conditions
      .map(([condition]) => condition)
      .join(" AND ")}`;
    const total = db.prepare(`SELECT count(*) AS n ${from}`).get(...values) as {
      n: number;
    };
    const undated = db.prepare(
      "SELECT count(*) AS n FROM fts JOIN art ON art.id = fts.rowid " +
        "WHERE fts MATCH ? AND instr(lower(art.url), ?) > 0 AND art.date = ''",
    );
    const leftOut =
      since || until
        ? (undated.get(match, siteOf(site)) as { n: number }).n
        : 0;
    // By number, and each read only when its turn comes: most are not needed.
    const ids = db
      .prepare(
        `SELECT art.id ${from} ORDER BY ${newest ? "art.date DESC" : "rank"} LIMIT ${MOST_READ}`,
      )
      .all(...values) as unknown as Pick<Article, "id">[];
    const whole = db.prepare("SELECT * FROM art WHERE id = ?");
    const pattern = person ? personPattern(person) : wordsPattern(query!);
    const shown: string[] = [];
    const quoted = new Set<string>();
    let read = 0;
    for (const { id } of ids) {
      const article = whole.get(id) as unknown as Article;
      read++;
      const found = quote(textOf(article), pattern, quoted);
      if (found) shown.push(`${headOf(article)}\n    ${found}`);
      if (shown.length === limit) break;
    }
    const asked = [person, query].filter(Boolean).join(" and ");
    return [
      `${total.n} articles for ${asked}, ${read} read, ${shown.length} quoted` +
        (leftOut ? `. ${leftOut} more have no date, so were left out` : ""),
      ...shown,
    ].join("\n\n");
  } finally {
    db.close();
  }
}
