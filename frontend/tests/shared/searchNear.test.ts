import { describe, it, expect } from "vitest";
import {
  generateChunksLower,
  indexedWords,
  nameMatchesTokens,
  searchTokens,
} from "~~/shared/search";
import {
  liveSpellings,
  nearMisses,
  oneLetterApart,
  withoutEmptyWords,
  withoutGroupPrefix,
  type NearIndex,
} from "~~/shared/searchNear";

type Page = { name: string; type: string };
const person = (name: string): Page => ({ name, type: "person" });
const place = (name: string): Page => ({ name, type: "place" });
const region = (name: string): Page => ({ name, type: "region" });

/** The index over `pages` as near reads it, by the rules the real one follows:
 * the places and regions, the chunks they carry, and the search's check of a
 * name against what was typed. A person on the list is never read. */
function indexOf(pages: Page[]): NearIndex<Page> {
  const places = pages.filter((page) => page.type !== "person");
  const carrying = new Map<string, Page[]>();
  for (const page of places) {
    for (const chunk of generateChunksLower(page.name, page.type)) {
      carrying.set(chunk, [...(carrying.get(chunk) ?? []), page]);
    }
  }
  return {
    search: async (text) =>
      places.filter((page) => nameMatchesTokens(page.name, searchTokens(text))),
    isLive: async (chunk) => carrying.has(chunk),
    placeWords: async (chunk) =>
      (carrying.get(chunk) ?? []).flatMap((page) =>
        indexedWords(page.name, page.type),
      ),
  };
}

const near = async (query: string, pages: Page[]) => {
  const answer = await nearMisses(query, indexOf(pages));
  return { near: answer?.near, names: answer?.hits.map((hit) => hit.name) };
};

const nothing = { near: undefined, names: undefined };

describe("withoutEmptyWords", () => {
  const kept = (text: string) => withoutEmptyWords(searchTokens(text));

  it("drops a postal code, a house number and a NIP", () => {
    expect(kept("72-320 trzebiatów")).toEqual(["trzebiatów"]);
    expect(kept("wodociągi 12")).toEqual(["wodociągi"]);
    expect(kept("521-041-42-65")).toEqual([]);
  });

  it("keeps a word that only starts with digits", () => {
    expect(kept("20ca rozliczeń")).toEqual(["20ca", "rozliczeń"]);
  });

  it("drops what the search leaves of a legal form", () => {
    expect(kept("huta łabędy sa")).toEqual(["huta", "łabędy"]);
    expect(kept("cargotor sp")).toEqual(["cargotor"]);
    expect(kept("cargotor sp. z o")).toEqual(["cargotor"]);
    expect(kept("cargotor sp. zo")).toEqual(["cargotor"]);
  });

  it("keeps „spółka”, a word of names", () => {
    expect(kept("polska spółka gazownictwa")).toEqual([
      "polska",
      "spółka",
      "gazownictwa",
    ]);
  });

  it("drops the word for a kind of place", () => {
    expect(kept("miasto otwock")).toEqual(["otwock"]);
    expect(kept("m. otwock")).toEqual(["otwock"]);
    expect(kept("m.st. warszawa")).toEqual(["warszawa"]);
    expect(kept("miasto stołeczne warszawa")).toEqual(["warszawa"]);
    expect(kept("gmina trzebiatów")).toEqual(["trzebiatów"]);
    expect(kept("powiat otwocki")).toEqual(["otwocki"]);
  });

  it("keeps the letters that stand by themselves", () => {
    expect(kept("a nowak")).toEqual(["a", "nowak"]);
    expect(kept("szpital w o")).toEqual(["szpital", "w", "o"]);
  });

  it("drops the label in front of a number with the number", () => {
    expect(kept("krs 0000029741")).toEqual([]);
    expect(kept("nip 5210414265")).toEqual([]);
  });
});

describe("withoutGroupPrefix", () => {
  it("drops a group's name wherever it is typed", () => {
    expect(withoutGroupPrefix(["pkp", "cargotor"])).toEqual(["cargotor"]);
    expect(withoutGroupPrefix(["cargotor", "pkp"])).toEqual(["cargotor"]);
    expect(withoutGroupPrefix(["huta", "łabędy"])).toEqual(["huta", "łabędy"]);
  });
});

describe("liveSpellings", () => {
  const spellings = (word: string, ...chunks: string[]) => {
    const live = new Set(
      chunks.flatMap((chunk) =>
        Array.from({ length: chunk.length }, (_, n) => chunk.slice(0, n + 1)),
      ),
    );
    return liveSpellings(word, async (chunk) => live.has(chunk));
  };

  it.each([
    ["pomoże", "pomorze", "ż for rz"],
    ["pomorze", "pomoże", "rz for ż"],
    ["gura", "góra", "u for ó"],
    ["góra", "gura", "ó for u"],
    ["hełm", "chełm", "h for ch"],
    ["chełm", "hełm", "ch for h"],
    ["dombrowa", "dąbrowa", "om for ą"],
    ["dąbrowa", "dombrowa", "ą for om"],
    ["wiencbork", "więcbork", "en for ę"],
    ["więcbork", "wiencbork", "ę for en"],
    ["wloclawek", "włocławek", "l for ł"],
    ["włocławek", "wloclawek", "ł for l"],
    ["lodz", "łódź", "three accents left off"],
    ["zakłądy", "zakłady", "an accent too many"],
    ["lódż", "łódź", "ż for ź"],
  ])("finds %s as %s: %s", async (typed, written) => {
    expect(await spellings(typed, written)).toEqual([written]);
  });

  it("answers with a prefix of a longer word", async () => {
    expect(await spellings("zakłą", "zakłady")).toEqual(["zakła"]);
  });

  it("does not take rz for a plain z", async () => {
    expect(await spellings("burza", "buza")).toEqual([]);
    expect(await spellings("buza", "burza")).toEqual([]);
  });

  it("does not take a final sz for rz, which only surnames needed", async () => {
    expect(await spellings("kołniesz", "kołnierz")).toEqual([]);
  });

  it("gives the word as typed first, where it is live", async () => {
    expect(await spellings("kos", "koś", "kos")).toEqual(["kos", "koś"]);
  });

  it("does not know a sound the table lacks", async () => {
    expect(await spellings("lipa", "liba")).toEqual([]);
  });

  it("gives every spelling the index holds", async () => {
    expect(
      (await spellings("gorka", "górka", "gurka", "gorką")).sort(),
    ).toEqual(["gorką", "górka"]);
  });

  it("names each last-letter spelling once", async () => {
    const asked: string[] = [];
    await liveSpellings("kola", async (chunk) => {
      asked.push(chunk);
      return true;
    });
    expect(asked).toEqual([...new Set(asked)]);
  });

  it("stops at the first prefix nothing begins with", async () => {
    const asked: string[] = [];
    await liveSpellings("xenofobia", async (chunk) => {
      asked.push(chunk);
      return false;
    });
    expect(new Set(asked)).toEqual(new Set(["xe", "xę"]));
  });
});

describe("oneLetterApart", () => {
  it.each([
    ["szpial", "szpital", "a letter dropped"],
    ["kartogrraficzne", "kartograficzne", "a letter doubled"],
    ["rafinefia", "rafineria", "a letter wrong"],
    ["budowalno", "budowlano", "two neighbours swapped"],
  ])("takes %s for %s: %s", (a, b) => {
    expect(oneLetterApart(a, b)).toBe(true);
    expect(oneLetterApart(b, a)).toBe(true);
  });

  it("does not take a word for itself, nor two mistakes for one", () => {
    expect(oneLetterApart("szpital", "szpital")).toBe(false);
    expect(oneLetterApart("wytrównia", "wytwórnia")).toBe(false);
    expect(oneLetterApart("szpial", "szpitala")).toBe(false);
  });
});

describe("nearMisses, words that name nothing", () => {
  it("retries without a postal code", async () => {
    expect(
      await near("72-320 trzebiatów", [
        region("Gmina Trzebiatów"),
        place('ZAKŁAD BUDYNKÓW KOMUNALNYCH "TRZEBIATÓW"'),
      ]),
    ).toEqual({
      near: "words",
      names: ["Gmina Trzebiatów", 'ZAKŁAD BUDYNKÓW KOMUNALNYCH "TRZEBIATÓW"'],
    });
  });

  it("retries without a kind of place", async () => {
    expect(await near("miasto otwock", [region("Gmina Otwock")])).toEqual({
      near: "words",
      names: ["Gmina Otwock"],
    });
  });

  it("retries without the „sa” the search keeps at the end", async () => {
    expect(
      await near("huta łabędy sa", [place("HUTA ŁABĘDY (Gliwice)")]),
    ).toEqual({ near: "words", names: ["HUTA ŁABĘDY (Gliwice)"] });
  });

  it("retries without the group, for a company that does not carry it", async () => {
    expect(await near("pkp cargotor", [place("CARGOTOR (Warszawa)")])).toEqual({
      near: "words",
      names: ["CARGOTOR (Warszawa)"],
    });
  });

  it("drops a legal form and a group together", async () => {
    expect(
      await near("pkp cargotor sp. z o.o.", [place("CARGOTOR (Warszawa)")]),
    ).toEqual({ near: "words", names: ["CARGOTOR (Warszawa)"] });
  });

  it("keeps the group where only the legal form stood in the way", async () => {
    expect(
      await near("pkp cargo sa", [
        place("PKP CARGO (Warszawa)"),
        place("CARGO SERVICE (Gdynia)"),
      ]),
    ).toEqual({ near: "words", names: ["PKP CARGO (Warszawa)"] });
  });

  it("takes no town or other company for what follows a group's name", async () => {
    const pages = [
      region("Wrocław"),
      place("WROCŁAWSKIE CENTRUM PRASOWE"),
      place("ARENA WROCŁAW"),
    ];
    expect(await near("orlen wrocław", pages)).toEqual(nothing);
  });

  it("never offers a person, however well the rest fits", async () => {
    const pages = [person("Anna Otwock"), person("Jan Trzebiatów")];
    expect(await near("miasto otwock", pages)).toEqual(nothing);
    expect(await near("72-320 trzebiatów", pages)).toEqual(nothing);
    expect(await near("pkp trzebiatów", pages)).toEqual(nothing);
    expect(await near("ann otwock", pages)).toEqual(nothing);
  });

  it("does not fall back on a bare given name", async () => {
    const pages = [place("MAŁGORZATA (Lublin)")];
    expect(await near("małgorzata miasto", pages)).toEqual(nothing);
    expect(await near("małgorzata 1965", pages)).toEqual(nothing);
    expect(await near("małgorzata s.a.", pages)).toEqual(nothing);
  });

  it("does not search for a word too short to mean anything", async () => {
    expect(await near("pl.2021", [place("PLASTBOX")])).toEqual(nothing);
  });

  it("finds nothing in what was only numbers", async () => {
    const index = indexOf([place("ORLEN")]);
    expect(await nearMisses("5210414265", index)).toBeUndefined();
    expect(await nearMisses("krs 0000029741", index)).toBeUndefined();
    expect(await nearMisses("", index)).toBeUndefined();
  });

  it("holds a word left alone whole, and goes on to the spelling", async () => {
    expect(
      await near("gmina trzebiatow", [
        place("KANCELARIA TRZEBIATOWSKA (Kraków)"),
        region("Gmina Trzebiatów"),
      ]),
    ).toEqual({ near: "spelling", names: ["Gmina Trzebiatów"] });
  });
});

describe("nearMisses, spelling", () => {
  it("corrects a word of a company", async () => {
    expect(
      await near("krajowa grupa spozywcza", [
        place("KRAJOWA GRUPA SPOŻYWCZA (Toruń)"),
      ]),
    ).toEqual({
      near: "spelling",
      names: ["KRAJOWA GRUPA SPOŻYWCZA (Toruń)"],
    });
  });

  it("puts accents back by the places alone, whatever people are called", async () => {
    expect(
      await near("holding lodz", [
        place("HOLDING ŁÓDŹ"),
        person("Jan Lodzik"),
        person("Anna Holding"),
      ]),
    ).toEqual({ near: "spelling", names: ["HOLDING ŁÓDŹ"] });
  });

  it("takes the last word of a company as a beginning", async () => {
    expect(
      await near("zakłądy artykułów techni", [
        place('ZAKŁADY ARTYKUŁÓW TECHNICZNYCH "ARTECH" (Łódź)'),
      ]),
    ).toEqual({
      near: "spelling",
      names: ['ZAKŁADY ARTYKUŁÓW TECHNICZNYCH "ARTECH" (Łódź)'],
    });
  });

  it("keeps the beginning of a word beside the one it corrects", async () => {
    // „kom” can also be written „ką”, which begins Kąty.
    expect(
      await near("miejskie przedsiebiorstwo kom", [
        place("MIEJSKIE PRZEDSIĘBIORSTWO KOMUNIKACYJNE (Wrocław)"),
        region("Gmina Kąty Wrocławskie"),
      ]),
    ).toEqual({
      near: "spelling",
      names: ["MIEJSKIE PRZEDSIĘBIORSTWO KOMUNIKACYJNE (Wrocław)"],
    });
  });

  it("corrects a word of a company though the register misspells it too", async () => {
    expect(
      await near("przedsiebiorstwo energetyki", [
        place("PRZEDSIEBIORSTWO ROBÓT DROGOWYCH"),
        place("PRZEDSIĘBIORSTWO ENERGETYKI CIEPLNEJ (Łask)"),
      ]),
    ).toEqual({
      near: "spelling",
      names: ["PRZEDSIĘBIORSTWO ENERGETYKI CIEPLNEJ (Łask)"],
    });
  });

  it("puts two words right at once", async () => {
    // „przedsiebiorstwo” is live as typed, in a company the register misspells,
    // so the rewrite that changes both words is the last of six.
    expect(
      await near("przedsiebiorstwo wodociagow", [
        place("PRZEDSIEBIORSTWO BUDOWLANE"),
        place("PRZEDSIĘBIORSTWO WODOCIĄGÓW I KANALIZACJI (Konin)"),
        place("WODOCIĄGOWE ZAKŁADY"),
        place("WODOCIAGÓW NIE MA"),
      ]),
    ).toEqual({
      near: "spelling",
      names: ["PRZEDSIĘBIORSTWO WODOCIĄGÓW I KANALIZACJI (Konin)"],
    });
  });

  it("does not take a word alone for the beginning of a place", async () => {
    expect(await near("kamien", [region("Gmina Kamieńsk")])).toEqual(nothing);
    expect(await near("kamien", [region("Gmina Kamień Pomorski")])).toEqual({
      near: "spelling",
      names: ["Gmina Kamień Pomorski"],
    });
    expect(await near("lodz", [region("Gmina Łódź")])).toEqual({
      near: "spelling",
      names: ["Gmina Łódź"],
    });
  });

  it("wants a place beside a given name to hold every word whole", async () => {
    expect(await near("anna gorka", [place("SKLEP ANNA GÓRKOWSKA")])).toEqual(
      nothing,
    );
    expect(await near("anna gorka", [place("SKLEP ANNA GÓRKA")])).toEqual({
      near: "spelling",
      names: ["SKLEP ANNA GÓRKA"],
    });
  });

  it("does not respell three letters, or into three", async () => {
    expect(await near("pół", [place("POL AIRPORT SERVICES")])).toEqual(nothing);
    expect(await near("aoch", [place("GRUPA AOH")])).toEqual(nothing);
  });
});

describe("nearMisses, one wrong letter", () => {
  const hospitals = Array.from({ length: 6 }, (_, n) =>
    place(`SZPITAL KLINICZNY NR ${n + 1}`),
  );

  it("corrects a common word of a place typed alone", async () => {
    const answer = await near("szpial", hospitals);
    expect(answer.near).toBe("spelling");
    expect(answer.names).toHaveLength(6);
  });

  it("corrects a word beside others that back it up", async () => {
    expect(
      await near("rafinefia nafty", [place("RAFINERIA NAFTY JEDLICZE")]),
    ).toEqual({ near: "spelling", names: ["RAFINERIA NAFTY JEDLICZE"] });
    expect((await near("szpital kliniczy", hospitals)).names).toHaveLength(6);
  });

  it("reaches a slip at the start of a word through the words beside it", async () => {
    expect(
      await near("wojkowa specjalistyczna przychodnia", [
        place("WOJSKOWA SPECJALISTYCZNA PRZYCHODNIA LEKARSKA (Świdwin)"),
      ]),
    ).toEqual({
      near: "spelling",
      names: ["WOJSKOWA SPECJALISTYCZNA PRZYCHODNIA LEKARSKA (Świdwin)"],
    });
  });

  it("does the spelling and the letter together", async () => {
    expect(
      await near("zakłądy przemysłu pasmateryjnego", [
        place('ZAKŁADY PRZEMYSŁU PASMANTERYJNEGO "LENORA" W LIKWIDACJI (Łódź)'),
      ]),
    ).toEqual({
      near: "spelling",
      names: ['ZAKŁADY PRZEMYSŁU PASMANTERYJNEGO "LENORA" W LIKWIDACJI (Łódź)'],
    });
  });

  it("does not correct a word alone to the name of one company", async () => {
    expect(await near("dworzec", [place('PIEKARNIA "DWORZEK"')])).toEqual(
      nothing,
    );
  });

  it("does not correct a short word alone", async () => {
    const pages = Array.from({ length: 6 }, (_, n) => place(`IDEA ${n + 1}`));
    expect(await near("ideas", pages)).toEqual(nothing);
  });

  it("never corrects a word into a given name", async () => {
    const schools = Array.from({ length: 6 }, (_, n) =>
      place(`SZKOŁA NR ${n + 1} IM. STANISŁAWA STASZICA`),
    );
    expect(await near("stanisłwa", schools)).toEqual(nothing);
  });

  it("does not correct a word into one of three letters", async () => {
    expect(await near("zakład karn", [place("ZAKŁAD KAN (Opole)")])).toEqual(
      nothing,
    );
  });

  it("puts no letter right beside a given name", async () => {
    expect(
      await near("anna szpial", [place("ANNA SZPITAL"), ...hospitals]),
    ).toEqual(nothing);
  });
});

describe("nearMisses, what is too much to respell", () => {
  /** Everything `query` asks of the index. */
  const askedBy = async (query: string) => {
    const index = indexOf([place("ORLEN")]);
    const asked: string[] = [];
    const noted =
      <Answer>(ask: (chunk: string) => Promise<Answer>) =>
      (chunk: string) => {
        asked.push(chunk);
        return ask(chunk);
      };
    await nearMisses(query, {
      search: noted(index.search),
      isLive: noted(index.isLive),
      placeWords: noted(index.placeWords),
    });
    return asked;
  };

  it("leaves a pasted name alone", async () => {
    expect(await askedBy("jeden dwa trzy cztery pięć sześć siedem")).toEqual(
      [],
    );
  });

  it("asks nothing about a word no name could hold", async () => {
    expect(await askedBy("xq".repeat(16))).toEqual([]);
    expect(await askedBy(`orlen ${"xq".repeat(16)} s.a.`)).toEqual([]);
  });

  it("goes on asking about a word as long as a name's", async () => {
    expect(await askedBy("xq".repeat(15))).not.toEqual([]);
  });

  it("asks nothing about what is longer than a name", async () => {
    // Words short enough, and few enough once the numbers are off, so that only
    // the length of the whole stops this: a hyphen holds it together as one word
    // of the search, past what Firestore takes.
    expect(await askedBy(`orlen ${"12345 ".repeat(40)}`)).toEqual([]);
    expect(await askedBy(`${"aa-".repeat(600)}bb s.a.`)).toEqual([]);
  });

  it("goes on asking about a query as long as a name", async () => {
    const pasted = `orlen ${"1 ".repeat(90)} s.a.`;
    expect(pasted.length).toBeLessThanOrEqual(200);
    expect(await askedBy(pasted)).not.toEqual([]);
  });

  it("looks for the longest live beginning of a lost word by halves", async () => {
    const asked = await askedBy("orlenxxxxxxxxxxxxxxxxxxxx");
    const probes = asked.filter((chunk) => chunk.startsWith("orlenx"));
    expect(probes.length).toBeLessThanOrEqual(6);
  });
});
