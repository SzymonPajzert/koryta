import { describe, it, expect } from "vitest";
import {
  coalitionPartyPaint,
  formatMillions,
  formatPay,
  heldNow,
  PAY_BASES,
  payPersonHref,
  publicPayPeople,
  roundEstimate,
  summarisePay,
  unpaidLabel,
  type PayCompany,
  type PayPerson,
} from "~~/shared/coalitionPay";
import { PAY_COMPANIES, PAY_PEOPLE } from "~~/shared/coalitionPay2025";
import { partyColors } from "~~/shared/misc";
import { meetsAaText } from "~~/shared/colors";

const COMPANIES: Record<string, PayCompany> = {
  "1": { name: "Orlen", id: "orlenId" },
  "2": { name: "SIM Lubelskie" },
};

function person(
  id: string,
  party: PayPerson["party"],
  seats: PayPerson["seats"],
  extra: Partial<PayPerson> = {},
): PayPerson {
  return { id, name: `Osoba ${id}`, party, seats, ...extra };
}

describe("summarisePay", () => {
  const people = [
    person(
      "a",
      "KO",
      [
        {
          krs: "1",
          role: "prezes zarządu",
          start: "2024-05-01",
          pay: 2_000_000,
          basis: "sprawozdanie",
        },
      ],
      { rz: 1 },
    ),
    person("b", "PSL", [
      {
        krs: "2",
        role: "rada nadzorcza",
        start: "2024-03-01",
        end: "2025-06-30",
        pay: 30_000,
        basis: "uchwała",
      },
      {
        krs: "1",
        role: "członek zarządu",
        start: "2025-07-01",
        pay: 500_000,
        basis: "widełki",
      },
    ]),
    person(
      "c",
      "PSL",
      [
        {
          krs: "2",
          role: "rada nadzorcza",
          start: "2026-02-01",
          pay: 0,
          basis: "szacunek",
        },
      ],
      { rz: 2, draft: true },
    ),
    person(
      "d",
      "Lewica",
      [
        {
          krs: "2",
          role: "rada nadzorcza",
          start: "2024-06-01",
          pay: 530_000,
          basis: "szacunek",
        },
      ],
      { rz: 3 },
    ),
  ];
  const summary = summarisePay(people, COMPANIES);

  it("adds up people, the paid, the seated and the money", () => {
    expect(summary).toMatchObject({
      people: 4,
      paid: 3,
      onBoard: 4,
      total: 3_060_000,
      documentedTotal: 2_030_000,
    });
    expect(summary.documentedShare).toBeCloseTo(2_030_000 / 3_060_000);
    expect(summary.rz).toMatchObject({ people: 3, total: 2_530_000 });
    expect(summary.found).toMatchObject({ people: 1, total: 530_000 });
  });

  it("ranks people by pay, equal pay sharing a rank", () => {
    expect(summary.rows.map((row) => [row.person.id, row.rank])).toEqual([
      ["a", 1],
      ["b", 2],
      ["d", 2],
      ["c", 4],
    ]);
  });

  it("names a person by the seat that paid most, or the latest", () => {
    const b = summary.rows.find((row) => row.person.id === "b")!;
    expect(b.seat.role).toBe("członek zarządu");
    expect(b.company.name).toBe("Orlen");
    expect(b.documented).toBe(false);
    const c = summary.rows.find((row) => row.person.id === "c")!;
    expect(c.seat.start).toBe("2026-02-01");
  });

  it("splits by party, largest total first", () => {
    expect(
      summary.parties.map((p) => [
        p.party,
        p.people,
        p.paid,
        p.total,
        p.average,
      ]),
    ).toEqual([
      ["KO", 1, 1, 2_000_000, 2_000_000],
      ["PSL", 2, 1, 530_000, 530_000],
      ["Lewica", 1, 1, 530_000, 530_000],
    ]);
  });

  it("leaves a draft out of what reaches the browser, sums too", () => {
    const shown = publicPayPeople(people);
    expect(shown.map((p) => p.id)).toEqual(["a", "b", "d"]);
    const parties = summarisePay(shown, COMPANIES).parties;
    expect(parties.find((p) => p.party === "PSL")?.people).toBe(1);
  });

  it("ties only figures printed alike", () => {
    const tied = summarisePay(
      [
        person("x", "KO", [
          {
            krs: "1",
            role: "rada nadzorcza",
            start: "2024-01-01",
            pay: 696_404,
            basis: "oświadczenie",
          },
        ]),
        person("y", "KO", [
          {
            krs: "1",
            role: "rada nadzorcza",
            start: "2024-01-01",
            pay: 696_404,
            basis: "inny członek",
          },
        ]),
        person("z", "KO", [
          {
            krs: "1",
            role: "rada nadzorcza",
            start: "2024-01-01",
            pay: 696_404,
            basis: "inny członek",
          },
        ]),
      ],
      COMPANIES,
    );
    expect(tied.rows.map((row) => row.rank)).toEqual([1, 2, 2]);
  });

  it("orders by the printed figure, so a figure printed alike is one rank", () => {
    const seat = (pay: number, basis: PayPerson["seats"][number]["basis"]) => [
      { krs: "1", role: "rada nadzorcza", start: "2024-01-01", pay, basis },
    ];
    const rows = summarisePay(
      [
        person("est-high", "KO", seat(23_400, "szacunek")),
        person("doc", "KO", seat(23_209, "oświadczenie")),
        person("est-low", "KO", seat(22_800, "szacunek")),
      ],
      COMPANIES,
    ).rows;
    // „23 209 zł” above two „ok. 23 000 zł”, which share a rank.
    expect(rows.map((row) => [row.person.id, row.rank])).toEqual([
      ["doc", 1],
      ["est-high", 2],
      ["est-low", 2],
    ]);
  });

  it("sums paid seats by organ", () => {
    expect(summary.organs).toEqual([
      { organ: "zarząd", seats: 2, total: 2_500_000, average: 1_250_000 },
      { organ: "rada nadzorcza", seats: 2, total: 560_000, average: 280_000 },
    ]);
  });
});

describe("formatting", () => {
  it("prints a document's figure exactly and an estimate rounded", () => {
    // No-break spaces throughout, so a figure never wraps.
    const nb = (text: string) => text.replace(/ /g, "\u00a0");
    expect(formatPay(2_416_585, true)).toBe(nb("2 416 585 zł"));
    expect(formatPay(581_299, false)).toBe(nb("ok. 581 000 zł"));
    expect(formatPay(5_293, false)).toBe(nb("ok. 5300 zł"));
    expect(roundEstimate(9_949)).toBe(9_900);
    expect(formatMillions(36_447_139)).toBe(nb("36,4 mln zł"));
  });

  it("paints KO in PO's colours, Trzecia Droga in PSL's and Polska 2050's", () => {
    expect(coalitionPartyPaint("KO").background).toBe(partyColors.PO);
    expect(coalitionPartyPaint("Agrounia").background).toMatch(/^#/);
    const td = coalitionPartyPaint("Trzecia Droga");
    expect(td.background).toMatch(/^repeating-linear-gradient\(45deg/);
    expect(td.background).toContain(partyColors.PSL);
    expect(td.background).toContain(partyColors["Polska 2050"]);
    // Its ink reads on either stripe.
    expect(meetsAaText(td.color, partyColors.PSL!)).toBe(true);
    expect(meetsAaText(td.color, partyColors["Polska 2050"]!)).toBe(true);
  });

  it("links a person by slug and id", () => {
    expect(
      payPersonHref({
        id: "PQYn",
        name: "Robert Marian Soszyński",
        party: "KO",
        seats: [],
      }),
    ).toBe("/osoba/robert-marian-soszynski-PQYn");
  });

  it("counts a figure worked out from a statement as an estimate", () => {
    expect(PAY_BASES["ze sprawozdania"].documented).toBe(false);
    expect(PAY_BASES["ze sprawozdania"].label).toMatch(/^szacunek /);
  });

  it("says why someone has no 2025 figure", () => {
    const seat = {
      krs: "1",
      role: "rada nadzorcza",
      pay: 0,
      basis: "szacunek" as const,
    };
    const one = (extra: { start: string; end?: string }) =>
      unpaidLabel(person("u", "KO", [{ ...seat, ...extra }]));
    expect(one({ start: "2026-02-01" })).toBe("od 2026");
    expect(one({ start: "2023-01-01", end: "2024-06-30" })).toBe("do 2024");
    expect(one({ start: "2024-01-01" })).toBe("bez pensji w\u00a02025");
  });

  it("holds a seat with no end, or one ending after the data's day", () => {
    const seat = {
      krs: "1",
      role: "rada nadzorcza",
      start: "2024-01-01",
      pay: 0,
      basis: "szacunek" as const,
    };
    expect(heldNow(seat)).toBe(true);
    expect(heldNow({ ...seat, end: "2025-01-01" })).toBe(false);
  });
});

describe("the 2025 data", () => {
  const summary = summarisePay(PAY_PEOPLE, PAY_COMPANIES);

  it("has every seat's company and a known basis", () => {
    for (const p of PAY_PEOPLE) {
      for (const seat of p.seats) {
        expect(PAY_COMPANIES[seat.krs], `${p.name} ${seat.krs}`).toBeDefined();
        expect(PAY_BASES[seat.basis], `${p.name} ${seat.basis}`).toBeDefined();
        expect(seat.pay).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("names each person once", () => {
    const ids = PAY_PEOPLE.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every figure with a crop a title and a link", () => {
    for (const p of PAY_PEOPLE) {
      for (const seat of p.seats) {
        if (!seat.evidence) continue;
        expect(seat.evidence.title, p.name).not.toBe("");
        // Some BIPs serve plain http only.
        expect(seat.evidence.url, p.name).toMatch(/^https?:\/\//);
      }
    }
  });

  it("holds only published people, Rzeczpospolita's apart from the rest", () => {
    expect(PAY_PEOPLE.filter((p) => p.draft)).toEqual([]);
    expect(summary.rz.people).toBeLessThanOrEqual(218);
    expect(summary.people).toBe(summary.rz.people + summary.found.people);
  });
});
