import { describe, expect, it } from "vitest";
import {
  backedParties,
  backerName,
  backingOf,
  backingYears,
  membershipOf,
  partiesOnlyBacked,
} from "../../app/utils/partyStatements";

const run = (fields: Record<string, unknown>) => ({
  type: "election",
  ...fields,
});

describe("backerName", () => {
  it.each([
    [
      "popierany przez organizację: Mareckie Stowarzyszenie Gospodarcze",
      "Mareckie Stowarzyszenie Gospodarcze",
    ],
    [
      "popierana przez partię polityczną: Prawo i Sprawiedliwość",
      "Prawo i Sprawiedliwość",
    ],
    ["pop. przez: KW OBS", "KW OBS"],
    // Some files leave the colon out.
    ["popierany przez Ruch Społeczny AWS", "Ruch Społeczny AWS"],
    // The 2018 files hold the bare name.
    [
      "Mareckie Stowarzyszenie Gospodarcze",
      "Mareckie Stowarzyszenie Gospodarcze",
    ],
  ])("reads %s as %s", (said, name) => {
    expect(backerName(said)).toBe(name);
  });
});

describe("backingOf", () => {
  it("gives the parties a backing names, and no name beside them", () => {
    expect(
      backingOf(
        run({
          supported_by: "popierana przez partię polityczną: PSL",
          backing_parties: ["PSL"],
        }),
      ),
    ).toEqual({
      parties: ["PSL"],
      name: undefined,
      said: "popierana przez partię polityczną: PSL",
    });
  });

  it("gives the backer's name where it names no party", () => {
    expect(
      backingOf(
        run({ supported_by: "popierany przez organizację: Miasto Jest Nasze" }),
      ),
    ).toMatchObject({ parties: [], name: "Miasto Jest Nasze" });
  });

  it("says nothing where PKW says nothing, or of a job", () => {
    expect(backingOf(run({}))).toBeUndefined();
    expect(
      backingOf({ type: "employed", supported_by: "PSL" }),
    ).toBeUndefined();
  });

  it("says nothing where the backing names only the list's own party", () => {
    expect(
      backingOf(
        run({
          party: "PO",
          supported_by: "Platforma Obywatelska RP",
          backing_parties: ["PO"],
        }),
      ),
    ).toBeUndefined();
  });

  it("says nothing where the candidate belongs to the party that backed them", () => {
    // A mayor on a committee of their own, as their party's member.
    expect(
      backingOf(
        run({
          party_member: "członek partii politycznej: Platforma Obywatelska RP",
          member_parties: ["PO"],
          supported_by: "Platforma Obywatelska RP",
          backing_parties: ["PO"],
        }),
      ),
    ).toBeUndefined();
    // Not a member, says the same cell: the backing is all there is.
    expect(
      backingOf(
        run({
          party_member: "nie należy do partii politycznej, popierany przez PO",
          member_parties: ["PO"],
          supported_by: "PO",
          backing_parties: ["PO"],
        }),
      ),
    ).toMatchObject({ parties: ["PO"] });
  });

  it.each([
    "Nie zgłoszono przynależności do partii",
    "Nie należy do żadnej partii",
    "pop. przez: brak oznaczenia",
  ])("says nothing of a backer's cell that names nobody: %s", (said) => {
    expect(backingOf(run({ supported_by: said }))).toBeUndefined();
  });

  it("keeps a party the list does not name, less the one it does", () => {
    expect(
      backingOf(
        run({
          party: "PO",
          supported_by: "popierany przez: PO, PSL",
          backing_parties: ["PO", "PSL"],
        }),
      ),
    ).toMatchObject({ parties: ["PSL"], name: undefined });
  });

  it("names a backer filed under „Inne”, on any list, „Inne” too", () => {
    for (const party of ["Inne", "PiS", undefined]) {
      expect(
        backingOf(
          run({
            party,
            supported_by: "pop. przez: Prawicę Marka Jurka",
            backing_parties: ["Inne"],
          }),
        ),
      ).toEqual({
        parties: [],
        name: "Prawicę Marka Jurka",
        said: "pop. przez: Prawicę Marka Jurka",
      });
    }
  });

  it("keeps „Inne” as a chip beside a party the backing names", () => {
    expect(
      backingOf(
        run({
          party: "PO",
          supported_by: "PSL, Unia Pracy",
          backing_parties: ["PSL", "Inne"],
        }),
      ),
    ).toMatchObject({ parties: ["PSL", "Inne"], name: undefined });
  });

  it("says nothing where the backer is the committee itself", () => {
    expect(
      backingOf(
        run({
          committee: 'KOMITET WYBORCZY "NASZ REGION"',
          supported_by: "Komitet Wyborczy Nasz Region",
        }),
      ),
    ).toBeUndefined();
    expect(
      backingOf(
        run({
          committee: "Komitet Wyborczy Wyborców Jana Przykładowego",
          supported_by: "KWW JANA PRZYKŁADOWEGO",
        }),
      ),
    ).toBeUndefined();
    // A different committee is still news.
    expect(
      backingOf(
        run({
          committee: "Komitet Wyborczy Akcja Wyborcza Solidarność",
          supported_by: "Ruch Społeczny AWS",
          backing_parties: ["Inne"],
          party: "Inne",
        }),
      ),
    ).toMatchObject({ name: "Ruch Społeczny AWS" });
  });
});

describe("membershipOf", () => {
  it("leaves out the party the list already names", () => {
    expect(
      membershipOf(run({ party: "PO", member_parties: ["PO", "Nowoczesna"] })),
    ).toEqual(["Nowoczesna"]);
  });

  it("names none where the cell says the candidate belongs to none", () => {
    // PKW wrote a backing into the membership column once.
    expect(
      membershipOf(
        run({
          party_member:
            "nie należy do partii politycznej, popierany przez Sojusz Lewicy Demokratycznej",
          member_parties: ["SLD"],
        }),
      ),
    ).toEqual([]);
  });
});

describe("partiesOnlyBacked", () => {
  it("keeps a party only a backing names", () => {
    expect(
      partiesOnlyBacked([
        run({ party: "PO", backing_parties: ["PSL"] }),
        run({ party: "PO" }),
      ]),
    ).toEqual(new Set(["PSL"]));
  });

  it("counts a backing that repeats the list's party as the list's", () => {
    // The row draws it once now, and it was never backed only.
    expect(
      partiesOnlyBacked([run({ party: "PO", backing_parties: ["PO"] })]),
    ).toEqual(new Set());
  });

  it("drops one a list or a membership names too", () => {
    expect(
      partiesOnlyBacked([
        run({ backing_parties: ["PO", "Nowoczesna"] }),
        run({ party: "PO" }),
        run({ member_parties: ["Nowoczesna"] }),
      ]),
    ).toEqual(new Set());
  });

  it("counts a backing written into the membership column as no membership", () => {
    expect(
      partiesOnlyBacked([
        run({ backing_parties: ["SLD"] }),
        run({
          party_member:
            "nie należy do partii politycznej, popierany przez Sojusz Lewicy Demokratycznej",
          member_parties: ["SLD"],
        }),
      ]),
    ).toEqual(new Set(["SLD"]));
  });
});

describe("backedParties", () => {
  const runs = [
    run({ start_date: "2018-10-21", backing_parties: ["PSL"] }),
    run({
      start_date: "2024-04-07",
      backing_parties: ["PSL", "Polska 2050"],
      visibility: false,
    }),
    run({ start_date: "2024-04-07", party: "PSL", visibility: false }),
  ];

  it("reads a live page's live rows alone, which is what everybody sees", () => {
    expect(backedParties(runs, { live: true })).toEqual({ PSL: ["2018"] });
  });

  it("reads every row of a draft page", () => {
    expect(backedParties(runs, { live: false })).toEqual({
      "Polska 2050": ["2024"],
    });
  });
});

describe("backingYears", () => {
  it("gives each year a party backed a run, once and in order", () => {
    expect(
      backingYears(
        [
          run({ start_date: "2018-01-01", backing_parties: ["PSL"] }),
          run({ start_date: "2006-01-01", backing_parties: ["PSL", "PO"] }),
          run({ start_date: "2018-01-01", backing_parties: ["PSL"] }),
          run({ start_date: "2010-01-01", backing_parties: ["PO"] }),
        ],
        "PSL",
      ),
    ).toEqual(["2006", "2018"]);
  });
});
