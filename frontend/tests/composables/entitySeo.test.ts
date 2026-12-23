import { describe, it, expect } from "vitest";
import {
  entityDescription,
  entityOgType,
  regionDescription,
  truncateDescription,
  type EntityNode,
} from "../../app/composables/entitySeo";
import type { EdgeNode } from "../../app/composables/edges";

function node(fields: Record<string, unknown>): EntityNode {
  return fields as unknown as EntityNode;
}

/** A row the way `useEdges` hands it over: the far end spread into `richNode`. */
function edge(
  fields: Record<string, unknown> & { richNode: Record<string, unknown> },
): EdgeNode {
  return {
    source: "a",
    target: "b",
    label: typeof fields.name === "string" ? fields.name : "",
    ...fields,
  } as unknown as EdgeNode;
}

const person = (name: string, parties?: string[]) => ({
  id: name,
  name,
  type: "person",
  parties,
});
const company = (name: string, extra: Record<string, unknown> = {}) => ({
  id: name,
  name,
  type: "place",
  ...extra,
});

describe("truncateDescription", () => {
  it("leaves a description that already fits alone", () => {
    expect(truncateDescription("Krótki opis", 40)).toBe("Krótki opis");
  });

  it("cuts on a word boundary and marks the cut", () => {
    expect(truncateDescription("jeden dwa trzy cztery", 16)).toBe(
      "jeden dwa trzy…",
    );
  });

  it("cuts mid-word rather than return almost nothing", () => {
    // An article headline can be one unbroken token; falling back to the last
    // space would leave an empty string.
    expect(truncateDescription("aaaaaaaaaaaaaaaaaaaa b", 10)).toBe(
      "aaaaaaaaa…",
    );
  });

  it("does not leave punctuation stranded before the ellipsis", () => {
    expect(truncateDescription("jeden dwa, trzy cztery", 15)).toBe(
      "jeden dwa…",
    );
  });
});

describe("entityDescription", () => {
  it("counts a person's relations, and declines the count", () => {
    expect(
      entityDescription(node({ type: "person", name: "Jan Kowalski" }), 2),
    ).toContain("2 powiązania");
    expect(
      entityDescription(node({ type: "person", name: "Jan Kowalski" }), 5),
    ).toContain("5 powiązań");
    expect(
      entityDescription(node({ type: "person", name: "Jan Kowalski" }), 1),
    ).toContain("1 powiązanie");
  });

  it("names the person's parties when it knows them", () => {
    const text = entityDescription(
      node({ type: "person", name: "Jan Kowalski", parties: ["PSL", "PiS"] }),
      3,
    );
    expect(text).toContain("Jan Kowalski (PSL, PiS)");
  });

  /** „Inne” says there is a political tie and not whose - in a search result
   * „(Inne)” reads as a typo, so it is named on the page and not here. */
  it("leaves „Inne” out of the parties it names", () => {
    expect(
      entityDescription(
        node({
          type: "person",
          name: "Jan Kowalski",
          parties: ["Inne", "PiS"],
        }),
        3,
      ),
    ).toContain("Jan Kowalski (PiS) w bazie");
    expect(
      entityDescription(
        node({ type: "person", name: "Jan Kowalski", parties: ["Inne"] }),
        3,
      ),
    ).toContain("Jan Kowalski w bazie");
  });

  it("promises nothing about a page with no relations yet", () => {
    const text = entityDescription(
      node({ type: "person", name: "Jan Kowalski" }),
      0,
    );
    expect(text).not.toContain("0");
    expect(text).toContain("Jan Kowalski");
  });

  it("promises no people on a company page with no rows", () => {
    expect(
      entityDescription(node({ type: "place", name: "Orlen S.A." }), 12),
    ).toBe("Orlen S.A. w bazie Koryta.pl.");
  });

  it("describes a region by its name", () => {
    expect(
      entityDescription(node({ type: "region", name: "Kraków" }), 0),
    ).toContain("Kraków");
  });

  it("does not repeat the headline an article page already titles itself", () => {
    const headline = "Zarzuty wobec byłego dyrektora generalnego";
    expect(
      entityDescription(node({ type: "article", name: headline }), 4),
    ).not.toContain(headline);
  });

  it("stays inside what a link preview will show", () => {
    const longName = "Wojewódzki ".repeat(30);
    for (const type of ["person", "place", "region", "article"] as const) {
      const text = entityDescription(node({ type, name: longName }), 7);
      expect(text.length).toBeLessThanOrEqual(160);
    }
  });
});

describe("entityDescription for a company, from its rows", () => {
  const bionanopark = node({ type: "place", name: "BIONANOPARK (Łódź)" });
  const bosakowski = edge({
    type: "employed",
    name: "Zarząd",
    start_date: "2026-08-28",
    richNode: person("Romuald Bosakowski", ["PO"]),
  });
  const fronczak = edge({
    type: "employed",
    name: "Rada Nadzorcza",
    start_date: "2004-01-12",
    end_date: "2008-05-16",
    richNode: person("Adam Fronczak", ["PSL"]),
  });

  it("names who holds the posts now and for which party, then who did", () => {
    // The page Google quoted as "Zarząd1 osoba. RB. Romuald BosakowskiPO."
    expect(entityDescription(bionanopark, 2, [fronczak, bosakowski])).toBe(
      "BIONANOPARK (Łódź). Zarząd: Romuald Bosakowski (PO), od 28 sierpnia 2026. Wcześniej: Adam Fronczak (PSL), Rada Nadzorcza 2004–2008.",
    );
  });

  it("puts the board before the supervisors, as Obecny skład does", () => {
    const seat = edge({
      type: "employed",
      name: "Rada Nadzorcza",
      start_date: "2027-01-01",
      richNode: person("Jan Nowak"),
    });
    const text = entityDescription(bionanopark, 2, [seat, bosakowski]);
    expect(text.indexOf("Zarząd:")).toBeLessThan(
      text.indexOf("Rada Nadzorcza:"),
    );
    // A person with no party is named as they are, with nothing after it.
    expect(text).toContain("Rada Nadzorcza: Jan Nowak, od 1 stycznia 2027.");
  });

  it("counts the people a long board leaves no room for", () => {
    const board = Array.from({ length: 9 }, (_, i) =>
      edge({
        type: "employed",
        name: "Rada Nadzorcza",
        start_date: `2020-01-0${i + 1}`,
        richNode: person(`Członkini Rady Numer ${i + 1}`, ["PiS"]),
      }),
    );
    const text = entityDescription(bionanopark, 9, board);
    expect(text.length).toBeLessThanOrEqual(160);
    expect(text).toMatch(/ i jeszcze \d+ os(oba|oby|ób)\.$/);
    // Newest appointment first, and no date for a list of several.
    expect(text).toContain("Rada Nadzorcza: Członkini Rady Numer 9 (PiS), ");
    expect(text).not.toContain(" od ");
  });

  it("says who used to hold a post when nobody holds one now", () => {
    expect(entityDescription(bionanopark, 1, [fronczak])).toBe(
      "BIONANOPARK (Łódź). Dawniej: Adam Fronczak (PSL), Rada Nadzorcza 2004–2008.",
    );
  });

  it("names somebody once however many spells they had", () => {
    const again = edge({
      ...fronczak,
      start_date: "2010-01-01",
      end_date: "2012-01-01",
    });
    const text = entityDescription(bionanopark, 2, [fronczak, again]);
    expect(text.match(/Adam Fronczak/g)).toHaveLength(1);
  });

  it("names somebody once in an organ, however many copies are stored", () => {
    const copy = edge({ ...bosakowski });
    // A post with no role, beside the seat that has one.
    const roleless = edge({ ...bosakowski, name: "", start_date: undefined });
    // Somebody whose only post has no role is still listed.
    const nowak = edge({
      type: "employed",
      name: "",
      richNode: person("Jan Nowak"),
    });
    expect(
      entityDescription(bionanopark, 4, [bosakowski, copy, roleless, nowak]),
    ).toBe(
      "BIONANOPARK (Łódź). Zarząd: Romuald Bosakowski (PO), od 28 sierpnia 2026. Inne funkcje: Jan Nowak.",
    );
  });

  it("names somebody under each organ they sit on", () => {
    const supervising = edge({ ...bosakowski, name: "Rada Nadzorcza" });
    expect(entityDescription(bionanopark, 2, [bosakowski, supervising])).toBe(
      "BIONANOPARK (Łódź). Zarząd: Romuald Bosakowski (PO), od 28 sierpnia 2026. Rada Nadzorcza: Romuald Bosakowski (PO), od 28 sierpnia 2026.",
    );
  });

  it("calls a hospital's supervisory seat by the organ's own name", () => {
    const hospital = node({
      type: "place",
      name: "SZPITAL MIEJSKI",
      supervisoryBody: "rada-spoleczna",
    });
    const seat = edge({
      type: "employed",
      name: "Rada Nadzorcza",
      richNode: person("Anna Kowalska", ["KO"]),
    });
    expect(entityDescription(hospital, 1, [seat])).toBe(
      "SZPITAL MIEJSKI. Rada Społeczna: Anna Kowalska (KO).",
    );
  });

  it("keeps a name the register broke across two lines on one", () => {
    const hospital = node({
      type: "place",
      name: "WOJEWÓDZKI SZPITAL SPECJALISTYCZNY \nNR 3 W RYBNIKU",
    });
    expect(entityDescription(hospital, 1, [bosakowski])).toMatch(
      /^WOJEWÓDZKI SZPITAL SPECJALISTYCZNY NR 3 W RYBNIKU\. Zarząd: /,
    );
  });

  it("dates a lone former post by what the register holds", () => {
    const leftOnly = edge({ ...fronczak, start_date: undefined });
    expect(entityDescription(bionanopark, 1, [leftOnly])).toContain(
      "Adam Fronczak (PSL), Rada Nadzorcza do 2008.",
    );
    const oneYear = edge({ ...fronczak, start_date: "2008-01-02" });
    expect(entityDescription(bionanopark, 1, [oneYear])).toContain(
      "Adam Fronczak (PSL), Rada Nadzorcza 2008.",
    );
  });

  it("does not end the company's name on two stops", () => {
    const orlen = node({ type: "place", name: "Orlen S.A." });
    expect(entityDescription(orlen, 1, [bosakowski])).toMatch(
      /^Orlen S\.A\. Zarząd: /,
    );
  });

  it("counts only people where a long name leaves room for none of them", () => {
    const long = node({
      type: "place",
      name: `${"WOJEWÓDZKI SZPITAL ".repeat(5)}W ŁODZI`,
    });
    const seat = edge({
      type: "seat",
      richNode: { name: "Łódź", type: "region" },
    });
    const posts = [bosakowski, fronczak].map((post) =>
      edge({ ...post, richNode: person(`Jan ${"Nowak-".repeat(10)}Nowak`) }),
    );
    const text = entityDescription(long, 3, [...posts, seat]);
    expect(text).toMatch(/^Kto pracuje i pracował w /);
    expect(text).toContain("2 powiązania");
  });
});

describe("entityDescription for a company with nobody to name", () => {
  const place = (name: string, extra: Record<string, unknown> = {}) =>
    node({ id: "x", type: "place", name, krsNumber: "0000047341", ...extra });
  const owner = (name: string, extra: Record<string, unknown> = {}) =>
    edge({
      type: "owns",
      source: name,
      target: "x",
      richNode: company(name),
      ...extra,
    });
  const owned = (name: string, extra: Record<string, unknown> = {}) =>
    edge({
      type: "owns",
      source: "x",
      target: name,
      richNode: company(name),
      ...extra,
    });
  const seat = (town: string) =>
    edge({
      type: "seat",
      source: town,
      target: "x",
      richNode: { id: town, name: town, type: "region" },
    });

  it("says who owns it and its register number", () => {
    expect(
      entityDescription(place("GDN AIRPORT SERVICES (Gdańsk)"), 2, [
        owner('PRZEDSIĘBIORSTWO PAŃSTWOWE "PORTY LOTNICZE" (Warszawa)'),
        seat("Gdańsk"),
      ]),
    ).toBe(
      'GDN AIRPORT SERVICES (Gdańsk). Właściciel: PRZEDSIĘBIORSTWO PAŃSTWOWE "PORTY LOTNICZE" (Warszawa). KRS 0000047341.',
    );
  });

  it("does not count its seat as a tie to anybody", () => {
    expect(
      entityDescription(place("MAŁOPOLSKI CECH ZDUNÓW (Kraków)"), 1, [
        seat("Kraków"),
      ]),
    ).toBe("MAŁOPOLSKI CECH ZDUNÓW (Kraków). KRS 0000047341.");
  });

  it("says where it sits when its name does not", () => {
    expect(
      entityDescription(place("SZPITAL POWIATOWY"), 1, [seat("Wałbrzych")]),
    ).toBe("SZPITAL POWIATOWY. Siedziba: Wałbrzych. KRS 0000047341.");
  });

  it("calls it public where there is no owner to say so", () => {
    const hospital = place("SZPITAL (Łódź)", { isPublic: true });
    expect(entityDescription(hospital)).toBe(
      "SZPITAL (Łódź). Instytucja publiczna. KRS 0000047341.",
    );
    expect(entityDescription(hospital, 1, [owner("Gmina Łódź")])).toBe(
      "SZPITAL (Łódź). Właściciel: Gmina Łódź. KRS 0000047341.",
    );
  });

  it("names each owner once, and what it owns after them", () => {
    expect(
      entityDescription(place("SPÓŁKA (Łódź)"), 4, [
        owner("ŻURAW (Gdynia)"),
        owner("Gmina Łódź"),
        owner("Gmina Łódź"),
        owned("CÓRKA (Łódź)"),
      ]),
    ).toBe(
      "SPÓŁKA (Łódź). Właściciele: Gmina Łódź, ŻURAW (Gdynia). Podmiot zależny: CÓRKA (Łódź). KRS 0000047341.",
    );
  });

  it("calls 10% or less a stake, as the page does", () => {
    expect(
      entityDescription(place("RAFAKO (Racibórz)", { isPublic: true }), 1, [
        owner("Skarb Państwa", { share: 0.0000148105 }),
      ]),
    ).toBe("RAFAKO (Racibórz). Udział: Skarb Państwa. KRS 0000047341.");
    expect(
      entityDescription(place("PETROBALTIC (Gdańsk)"), 3, [
        owner("Skarb Państwa", { share: 0.01 }),
        owner("ORLEN (Płock)", { share: 99.99 }),
        // Nobody says how much, so it is an owner like any other.
        owner("Gmina Gdańsk"),
        owned("CÓRKA (Łódź)", { share: 10 }),
      ]),
    ).toBe(
      "PETROBALTIC (Gdańsk). Właściciele: Gmina Gdańsk, ORLEN (Płock). Udział: Skarb Państwa. KRS 0000047341.",
    );
  });

  it("names a former owner with the year, and not what the company sold", () => {
    const orlen = owner("ORLEN (Płock)", { end_date: "2023-06-01" });
    expect(
      entityDescription(place("UNIMOT TERMINALE (Czechowice)"), 2, [
        orlen,
        owned("CÓRKA (Łódź)", { end_date: "2020-01-01" }),
      ]),
    ).toBe(
      "UNIMOT TERMINALE (Czechowice). Właściciel: ORLEN (Płock), do 2023. KRS 0000047341.",
    );
    expect(
      entityDescription(place("UNIMOT TERMINALE (Czechowice)"), 2, [
        orlen,
        owner("UNIMOT INVESTMENTS (Zawadzkie)"),
      ]),
    ).toBe(
      "UNIMOT TERMINALE (Czechowice). Właściciele: UNIMOT INVESTMENTS (Zawadzkie), ORLEN (Płock) (do 2023). KRS 0000047341.",
    );
  });

  it("calls it public where the one owner it names has left", () => {
    expect(
      entityDescription(place("SPÓŁKA (Łódź)", { isPublic: true }), 1, [
        owner("ORLEN (Płock)", { end_date: "2023-06-01" }),
      ]),
    ).toBe(
      "SPÓŁKA (Łódź). Instytucja publiczna. Właściciel: ORLEN (Płock), do 2023. KRS 0000047341.",
    );
  });

  it("counts the owners there is no room to name", () => {
    expect(
      entityDescription(
        place("SPÓŁKA (Łódź)"),
        4,
        ["A", "B", "C", "D"].map((letter) => owner(letter.repeat(40))),
      ),
    ).toBe(
      `SPÓŁKA (Łódź). Właściciele: ${"A".repeat(40)}, ${"B".repeat(40)} i jeszcze 2. KRS 0000047341.`,
    );
  });

  it("calls whoever set a foundation up its founder", () => {
    expect(
      entityDescription(
        place("FUNDACJA ZOO (Kraków)", { legalForm: "FUNDACJA" }),
        1,
        [owner("Gmina Kraków", { founder: true })],
      ),
    ).toBe("FUNDACJA ZOO (Kraków). Fundator: Gmina Kraków. KRS 0000047341.");
  });

  it("keeps the register number where the owner's name does not fit", () => {
    expect(
      entityDescription(place("SPÓŁKA (Łódź)"), 1, [owner("A".repeat(140))]),
    ).toBe("SPÓŁKA (Łódź). KRS 0000047341.");
  });
});

describe("entityDescription for a person, from their rows", () => {
  const bosakowski = node({
    type: "person",
    name: "Romuald Bosakowski",
    parties: ["PO"],
  });
  const now = edge({
    type: "employed",
    name: "Zarząd",
    start_date: "2026-08-28",
    richNode: company("BIONANOPARK (Łódź)"),
  });
  const fabryka = edge({
    type: "employed",
    name: "Rada Nadzorcza",
    start_date: "2025-09-04",
    end_date: "2026-03-18",
    richNode: company("FABRYKA PRZEWODÓW ENERGETYCZNYCH (Będzin)"),
  });
  const pkp = edge({
    type: "employed",
    name: "Zarząd",
    start_date: "2011-06-06",
    end_date: "2012-04-20",
    richNode: company("POLSKIE KOLEJE PAŃSTWOWE (Warszawa)"),
  });

  it("says where they hold a post now, then where they held one", () => {
    expect(entityDescription(bosakowski, 2, [pkp, now])).toBe(
      "Romuald Bosakowski (PO). Obecnie: BIONANOPARK (Łódź, Zarząd), od 28 sierpnia 2026. Wcześniej: POLSKIE KOLEJE PAŃSTWOWE (Warszawa), Zarząd 2011–2012.",
    );
  });

  /** „Rada Nadzorcza w ZAKŁAD UNIESZKODLIWIANIA ODPADÓW” is what „w” in front
   * of a register name made of it: the name does not decline. */
  it("names the post after the company, not with „w” in front of it", () => {
    const at = (name: string, role: string) =>
      edge({ type: "employed", name: role, richNode: company(name) });
    expect(
      entityDescription(bosakowski, 1, [at("SZPITAL PUCKI", "Rada Nadzorcza")]),
    ).toBe("Romuald Bosakowski (PO). Obecnie: SZPITAL PUCKI (Rada Nadzorcza).");
    // A role somebody typed in is kept as they typed it.
    expect(
      entityDescription(bosakowski, 1, [
        at("WFOŚIGW Gdańsk", "zastępca prezesa"),
      ]),
    ).toBe(
      "Romuald Bosakowski (PO). Obecnie: WFOŚIGW Gdańsk (zastępca prezesa).",
    );
    // A post with no role is just the company.
    expect(
      entityDescription(bosakowski, 1, [at("BIONANOPARK (Łódź)", "")]),
    ).toBe("Romuald Bosakowski (PO). Obecnie: BIONANOPARK (Łódź).");
  });

  it("names a company once, with every role held there", () => {
    const roleless = edge({ ...now, name: "", start_date: undefined });
    const typedIn = edge({ ...now, name: "zarząd", start_date: undefined });
    const director = edge({
      ...now,
      name: "dyrektor finansowy",
      start_date: "2026-01-15",
    });
    // Dated from the first of them: since when they hold a post there.
    expect(
      entityDescription(bosakowski, 4, [roleless, typedIn, director, now]),
    ).toBe(
      "Romuald Bosakowski (PO). Obecnie: BIONANOPARK (Łódź, Zarząd, dyrektor finansowy), od 15 stycznia 2026.",
    );
  });

  it("does not date a post the register gave only a month for", () => {
    const monthOnly = edge({ ...now, start_date: "2025-12" });
    expect(entityDescription(bosakowski, 1, [monthOnly])).toBe(
      "Romuald Bosakowski (PO). Obecnie: BIONANOPARK (Łódź, Zarząd).",
    );
  });

  it("counts the employers there is no room to name, latest first", () => {
    const text = entityDescription(bosakowski, 3, [pkp, fabryka, now]);
    expect(text.length).toBeLessThanOrEqual(160);
    expect(text).toContain(
      "Wcześniej: FABRYKA PRZEWODÓW ENERGETYCZNYCH (Będzin) i jeszcze 1 instytucja.",
    );
  });

  it("gives up the start date before it gives up a name", () => {
    const long = edge({
      ...now,
      richNode: company(
        "PRZEDSIĘBIORSTWO WODOCIĄGÓW I KANALIZACJI W OKRĘGU PRZEMYSŁOWYM MIASTA STOŁECZNEGO",
      ),
    });
    const text = entityDescription(
      node({
        type: "person",
        name: "Jan Maria Rokita-Zawadzka",
        parties: ["PiS", "SLD", "PSL"],
      }),
      1,
      [long],
    );
    expect(text).toContain("MIASTA STOŁECZNEGO (Zarząd).");
    expect(text).not.toContain(" od ");
  });

  it("names where they stood for election, latest first", () => {
    const ballot = (where: string, day: string) =>
      edge({
        type: "election",
        name: "kandydatura",
        start_date: day,
        end_date: day,
        richNode: { name: where, type: "region" },
      });
    const text = entityDescription(
      node({
        type: "person",
        name: "Zdzisław Wolski",
        parties: ["Nowa Lewica"],
      }),
      3,
      [
        ballot("Częstochowa", "2002-10-27"),
        ballot("Łódź", "2010-06-20"),
        ballot("Częstochowa", "2006-11-12"),
      ],
    );
    expect(text).toBe(
      "Zdzisław Wolski (Nowa Lewica). Starty w wyborach: Łódź (2010), Częstochowa (2002, 2006).",
    );
  });

  it("keeps the stock sentence for somebody with nothing but acquaintances", () => {
    const friend = edge({
      type: "connection",
      name: "znajomy",
      richNode: person("Jan Nowak"),
    });
    expect(entityDescription(bosakowski, 1, [friend])).toContain(
      "w bazie koryciarstwa",
    );
  });

  describe("a party only a PKW backing ties them to", () => {
    const backed = (fields: Record<string, unknown> = {}) =>
      edge({
        type: "election",
        name: "kandydatura",
        start_date: "2024-01-01",
        party: "PO",
        supported_by:
          "popierany przez partię polityczną: Polskie Stronnictwo Ludowe",
        backing_parties: ["PSL"],
        richNode: { name: "Powiat wołomiński", type: "region" },
        ...fields,
      });
    const kowalski = node({
      type: "person",
      name: "Jan Kowalski",
      parties: ["PO", "PSL"],
    });

    it("is left out of the parties beside the name", () => {
      expect(entityDescription(kowalski, 1, [backed()])).toBe(
        "Jan Kowalski (PO). Starty w wyborach: Powiat wołomiński (2024).",
      );
    });

    it("stays once somebody has confirmed it as their own", () => {
      expect(
        entityDescription(node({ ...kowalski, confirmedParties: ["PSL"] }), 1, [
          backed(),
        ]),
      ).toContain("Jan Kowalski (PO, PSL).");
    });

    it("is left out of the stock sentence too", () => {
      // An undated run gives the description no facts to state.
      const text = entityDescription(kowalski, 1, [
        backed({ start_date: undefined }),
      ]);
      expect(text).toContain("Jan Kowalski (PO) w bazie");
    });

    it("stays where a row the reader is shown names it otherwise", () => {
      expect(
        entityDescription(kowalski, 2, [
          backed(),
          backed({
            party: "PSL",
            supported_by: undefined,
            backing_parties: undefined,
            start_date: "2023-01-01",
          }),
        ]),
      ).toContain("Jan Kowalski (PO, PSL).");
    });
  });
});

describe("regionDescription", () => {
  const people = Array.from({ length: 10 }, (_, i) => ({
    id: `p${i}`,
    name: `Anna Nowakowska-Przykładowa ${"ABCDEFGHIJ"[i]}`,
    published: true,
    line: "",
  }));
  const page = { people, peopleTotal: 1109, companies: [], moreSeated: 0 };

  it("counts everybody the region has, not the ten its page lists", () => {
    const text = regionDescription("Miasto Warszawa", page);
    const named = text.match(/Nowakowska/g)!.length;
    expect(text).toContain(`i jeszcze ${1109 - named} osób`);
  });

  it("counts the companies the page only counts too", () => {
    const companies = Array.from({ length: 9 }, (_, i) => ({
      id: `c${i}`,
      name: `Przedsiębiorstwo Wodociągów i Kanalizacji ${i}`,
      categories: [],
      published: true,
    }));
    const text = regionDescription("Powiat x", {
      people: [],
      peopleTotal: 0,
      companies,
      moreSeated: 23,
    });
    const named = text.match(/Przedsiębiorstwo/g)!.length;
    expect(text).toContain(`jeszcze ${9 + 23 - named}`);
  });
});

describe("entityOgType", () => {
  it("files each kind of page as what it is", () => {
    expect(entityOgType(node({ type: "article", name: "x" }))).toBe("article");
    expect(entityOgType(node({ type: "person", name: "x" }))).toBe("profile");
    expect(entityOgType(node({ type: "place", name: "x" }))).toBe("website");
    expect(entityOgType(node({ type: "region", name: "x" }))).toBe("website");
  });
});
