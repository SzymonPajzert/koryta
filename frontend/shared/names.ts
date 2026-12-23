import { GIVEN_NAMES } from "./givenNames";

/** A person's name reduced to what two spellings of the same person share.
 *
 * The extraction pipeline writes the name as the article spelled it, and the
 * graph stores whatever the register did. Joining a fact to the person node the
 * mention matcher confirmed means comparing those two strings, and comparing
 * them verbatim fails on the things that carry no meaning: case, the diacritics
 * a newsroom CMS sometimes drops, and whether a double surname was hyphenated.
 *
 * Deliberately looser than `createSlug`, which has to stay a url segment: this
 * only has to be stable enough that "Rafał Trzaskowski" and "Rafal
 * Trzaskowski" land on the same key. It does not try to be clever about
 * initials, middle names or declension - a fact naming somebody differently
 * from the graph is left unmatched rather than matched to a guess.
 */
export function normalizePersonName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // ą ć ę ń ó ś ź ż lose their marks
    .replace(/[łŁ]/g, "l") // ł is its own codepoint, so NFD leaves it alone
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ") // hyphens, dots and quotes are word breaks
    .trim();
}

/** The text with its Polish letters written plain: "Żelewski" is "Zelewski".
 * Case and everything else as it was, unlike `normalizePersonName`. */
export function withoutDiacritics(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L");
}

/** Whether two spellings name one person, as far as names alone can say.
 *
 * The same once folded (`normalizePersonName`), or one with given names
 * written into the other (`addsMiddleNames`): "Łukasz Żelewski", "Lukasz
 * Zelewski" and "Łukasz Jan Żelewski" agree; "Jan Adam Nowak" and "Jan Piotr
 * Nowak" do not - a middle name each, and not the same one.
 *
 * Never enough on its own to say who somebody is: the ingest pairs it with a
 * full birth date (`lookupPersonDoc`). `names_agree` in
 * `data/pipelines/src/util/polish.py` is the same rule, and predicts that
 * match against the export.
 */
export function namesAgree(one: string, other: string): boolean {
  const a = normalizePersonName(one);
  const b = normalizePersonName(other);
  if (!a || !b) return false;
  return a === b || addsMiddleNames(a, b) || addsMiddleNames(b, a);
}

/** Whether `full` is `short` with given names written in after the first.
 *
 * rejestr.io spells one register entry the way each company's filing has it,
 * with the middle name and without - "Antoni Atrapoń" at one company, "Antoni
 * Ignacy Atrapoń" at the next - and a page made from the short form used to stay
 * short. The longer one is the same name, more of it: it begins and ends with
 * the words `short` does and keeps every one of them, in order and exactly as
 * written, adding words only in between. A spelling that changes anything -
 * another surname, a typo, the case of a word - is a different spelling, and
 * the page's may be a reviewer's.
 *
 * A word the register typed twice is not a middle name either: "Mirosław Próbniak
 * Próbniak" is a filing's slip, not a man whose middle name is his surname.
 *
 * `adds_middle_names` in `data/pipelines/src/util/polish.py` is the same rule,
 * and the two have to agree: the ingest renames a page by this one, and the
 * pipeline's `--only-changed` predicts the rename by that one.
 */
export function addsMiddleNames(full: string, short: string): boolean {
  const longer = full.split(/\s+/).filter(Boolean);
  const shorter = short.split(/\s+/).filter(Boolean);
  if (shorter.length < 2 || longer.length <= shorter.length) return false;
  if (longer[0] !== shorter[0] || longer.at(-1) !== shorter.at(-1)) {
    return false;
  }
  const added: string[] = [];
  let kept = 0;
  for (const word of longer) {
    if (kept < shorter.length && word === shorter[kept]) kept += 1;
    else added.push(word);
  }
  if (kept < shorter.length) return false;
  return !added.some((word) => word === shorter[0] || word === shorter.at(-1));
}

/** The name with the hyphens of its surname written as spaces: "Anna Maria
 * Nowak-Rudnik" is "Anna Maria Nowak Rudnik". Any other name comes back
 * exactly as it was.
 *
 * The register keeps a double surname as two fields, and rejestr.io and the
 * odpis print them with a space between, so 430 pages of 2026-10-11 were
 * titled "Nowak Rudnik"; PKW and Wikipedia write the hyphen, and the pipeline
 * takes it from them. This is how a page titled the register's way is still
 * found under the hyphenated name, and renamed to it (`learnsName`). The
 * surname is the last word, after a first name: a hyphen anywhere else -
 * "Jan-Paweł" - is not one.
 *
 * `spaced_surname` in `data/pipelines/src/util/polish.py` is the same rule.
 */
export function spacedSurname(name: string): string {
  const words = name.trim().split(/\s+/);
  const surname = words.at(-1) ?? "";
  if (words.length < 2 || !/^[^-]+(-[^-]+)+$/.test(surname)) return name;
  return [...words.slice(0, -1), ...surname.split("-")].join(" ");
}

/** Whether an upload naming `name` renames a page titled `stored`.
 *
 * Only to write something into the stored name, never to rewrite it, since
 * the stored spelling may be a reviewer's: given names after the first
 * (`addsMiddleNames`), and the hyphen of a double surname the page writes
 * with a space (`spacedSurname`) - "Anna Nowak Rudnik" becomes "Anna
 * Nowak-Rudnik". Szymon, 2026-10-11: a title carries the hyphen PKW or
 * Wikipedia gives, and the register cannot write one.
 *
 * The two at once as well, "Anna Maria Nowak-Rudnik" over "Anna Nowak
 * Rudnik": each is a change taken on its own, and refused together the page
 * would no longer learn the middle name it takes from a payload without the
 * hyphen - 8 pages of 2026-10-11. Every word as written otherwise, case
 * included, and nothing a page hyphenates is ever spaced again.
 *
 * A title in one case, "ANNA NOWAK" or "anna nowak", is no spelling anybody
 * settled, so there the case of a word does not count: "Anna Nowak" and "Anna
 * Maria Nowak" both rename it.
 *
 * `learns_name` in `data/pipelines/src/util/polish.py` is the same rule:
 * `updatedPerson` renames by this one, and `--only-changed` predicts the
 * rename by that one.
 */
export function learnsName(name: string, stored: string): boolean {
  const words = (text: string) => text.split(/\s+/).filter(Boolean).join(" ");
  if (inOneCase(stored) && !inOneCase(name)) {
    name = name.toLowerCase();
    stored = stored.toLowerCase();
    if (words(name) === words(stored)) return true;
  }
  if (addsMiddleNames(name, stored)) return true;
  const spaced = spacedSurname(name);
  if (spaced === name) return false;
  return spaced === words(stored) || addsMiddleNames(spaced, stored);
}

/** Whether a name is all in capitals, or all in lower case. */
function inOneCase(name: string): boolean {
  return name === name.toUpperCase() || name === name.toLowerCase();
}

/** The keys a fact's spelling of a person may meet their page's name under.
 *
 * A page carries every given name the register knows, and an article almost
 * never does: it writes "Antoni Atrapoń" about Antoni Ignacy Atrapoń, and matched
 * on the whole name alone the fact was left off his page. So besides the whole
 * name, the name without its second word - "Urszula Lucyna Wzór Modelak" is
 * Urszula Wzór Modelak in print, a double surname written with a space - and
 * the first word with the last.
 *
 * Loose, and only where looseness is safe: the keys are compared against the
 * handful of people a matcher has already confirmed an article is about, and
 * a key two of them share names neither (`matchPeopleByName`). Words are taken
 * as they are spaced, so a hyphenated surname is never cut in half.
 *
 * `_person_name_keys` in the article pipeline is the same rule, so a fact the
 * pipeline keeps as matched is one this links.
 */
export function personNameKeys(name: string): string[] {
  const words = name.split(/\s+/).filter(Boolean);
  const spellings = [name];
  if (words.length > 2) {
    spellings.push([words[0], ...words.slice(2)].join(" "));
    spellings.push([words[0], words.at(-1)].join(" "));
  }
  return [...new Set(spellings.map(normalizePersonName))].filter(Boolean);
}

/** A person's name without the given names after the first, for a view with
 * no room for them.
 *
 * A page carries every given name the register knows - "Antoni Ignacy Atrapoń" -
 * and a label on the graph has room for about two words. The middle names are
 * what a reader can spare: the first name and the surname are what the press
 * uses, and the surname is what tells two Antonis apart.
 *
 * Which words are middle names the string does not say - "Zuzanna Klekt
 * Przykładna" is a double surname written with a space - so a word is dropped
 * only while it is a given name somebody in the register is called
 * (`GIVEN_NAMES`), and only after a first word that is one as well: "ks. Jan
 * Przykładowy" keeps both. A name it cannot read that way comes back whole.
 */
export function shortPersonName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const given = (word: string) => GIVEN_NAMES.has(word.toLowerCase());
  if (words.length < 3 || !given(words[0]!)) return words.join(" ");
  let surname = 1;
  while (surname < words.length - 1 && given(words[surname]!)) surname += 1;
  return [words[0], ...words.slice(surname)].join(" ");
}
