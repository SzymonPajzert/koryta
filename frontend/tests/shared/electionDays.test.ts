import { describe, it, expect } from "vitest";
import {
  candidacyDay,
  candidacyElection,
  electionKindsIn,
  electionName,
  electionOptions,
  electionResultKey,
  electionResultOptions,
  mandateEnd,
  mandateSpell,
  shownDates,
  UNKNOWN_END_REASON,
} from "../../shared/electionDays";
import { isoDay } from "../../shared/dates";
import { electionPositions } from "../../shared/misc";

describe("candidacyDay", () => {
  it("dates a European candidacy to the European election, not the Sejm's", () => {
    // Paweł Kobyliński's 2019 run (xFCwXT4EuQUrjyN532Zt), shown on 13 October
    // until the day was looked up by the office as well as the year.
    expect(candidacyDay("2019-01-01", "Parlament Europejski")).toBe(
      "2019-05-26",
    );
    expect(candidacyDay("2019-01-01", "Sejm")).toBe("2019-10-13");
    expect(candidacyDay("2019-01-01", "Senat")).toBe("2019-10-13");
  });

  it("tells the European election from the local one in the years of both", () => {
    expect(candidacyDay("2014-01-01", "Parlament Europejski")).toBe(
      "2014-05-25",
    );
    expect(candidacyDay("2014-01-01", "Samorząd")).toBe("2014-11-16");
    expect(candidacyDay("2024-01-01", "Parlament Europejski")).toBe(
      "2024-06-09",
    );
    expect(candidacyDay("2024-01-01", "Samorząd")).toBe("2024-04-07");
  });

  it("dates 2010's local candidacies to the local election", () => {
    // Not to 20 June, the presidential election's day, which the site has no
    // candidacy in.
    expect(candidacyDay("2010-01-01", "Samorząd")).toBe("2010-11-21");
    expect(candidacyDay("2010-01-01")).toBe("2010-11-21");
  });

  it("reads every local office as the local election", () => {
    for (const office of [
      "Sejmik",
      "Rada miasta",
      "Rada gminy",
      "Rada powiatu",
      "Burmistrz",
      "Wójt",
      // A city's prezydent, the only one the site holds.
      "Prezydent",
    ]) {
      expect(candidacyDay("2024-01-01", office)).toBe("2024-04-07");
    }
  });

  describe("a candidacy stored without its office", () => {
    it("is taken for the Sejm's before the European one", () => {
      // 35 of the 42 of 2019 are in PKW's Sejm or Senate lists.
      expect(candidacyDay("2019-01-01")).toBe("2019-10-13");
      expect(candidacyDay("2019-01-01", "")).toBe("2019-10-13");
      expect(candidacyDay("2019-01-01", null)).toBe("2019-10-13");
    });

    it("is taken for the local one before the European one", () => {
      expect(candidacyDay("2014-01-01")).toBe("2014-11-16");
      expect(candidacyDay("2024-01-01")).toBe("2024-04-07");
    });

    it("is the year's only election where there was one", () => {
      expect(candidacyDay("2004-01-01")).toBe("2004-06-13");
      expect(candidacyDay("2023-01-01")).toBe("2023-10-15");
      expect(candidacyDay("2018-01-01")).toBe("2018-10-21");
    });
  });

  it("dates a bare year the way it dates the ingest's", () => {
    // What the edit form stores when a year is all the reader typed.
    expect(candidacyDay("2019", "Parlament Europejski")).toBe("2019-05-26");
    expect(candidacyDay("2001", "")).toBe("2001-09-23");
  });

  it("keeps a date that names a day or a month", () => {
    // A reviewer's correction, a run-off and a by-election typed in by hand:
    // each says when, and none of them is the year's first round.
    expect(candidacyDay("2019-05-26", "Sejm")).toBe("2019-05-26");
    expect(candidacyDay("2024-04-21", "Burmistrz")).toBe("2024-04-21");
    expect(candidacyDay("2022-04-08", "")).toBe("2022-04-08");
    expect(candidacyDay("2010-11", "")).toBe("2010-11");
  });

  it("leaves a by-election at its year", () => {
    // Held on a day of its own, which a year does not say.
    expect(candidacyDay("2019-01-01", "Senat", true)).toBe("2019");
    expect(candidacyDay("2019-01-01", "Senat", false)).toBe("2019-10-13");
  });

  it("leaves a year at the year when no election of the kind was held in it", () => {
    // The first of January would be a day nobody voted on.
    expect(candidacyDay("2027-01-01", "Sejm")).toBe("2027");
    expect(candidacyDay("2014-01-01", "Sejm")).toBe("2014");
    expect(candidacyDay("2022-01-01")).toBe("2022");
  });

  it("dates every election to a real day of its own year", () => {
    // Guards the table against a typo: each day it holds is a calendar day of
    // the year it is filed under, and never the first of January.
    for (let year = 1985; year <= 2030; year++) {
      for (const position of [...electionPositions, undefined]) {
        const day = candidacyDay(`${year}-01-01`, position);
        if (day === String(year)) continue;
        expect(isoDay(day), `${position} ${year}: ${day}`).not.toBeNull();
        expect(day.startsWith(`${year}-`), `${position} ${year}`).toBe(true);
        expect(day, `${position} ${year}`).not.toBe(`${year}-01-01`);
      }
    }
  });
});

describe("electionKindsIn", () => {
  it("names the one election of most years", () => {
    expect(electionKindsIn("2023")).toEqual(["parliament"]);
    expect(electionKindsIn("2009")).toEqual(["european"]);
    expect(electionKindsIn("2018")).toEqual(["local"]);
  });

  it("names both elections of the years that held two", () => {
    expect(electionKindsIn("2019").sort()).toEqual(["european", "parliament"]);
    expect(electionKindsIn("2014").sort()).toEqual(["european", "local"]);
    expect(electionKindsIn("2024").sort()).toEqual(["european", "local"]);
  });

  it("names none in a year without an election the site records", () => {
    // 2020 and 2025 held presidential elections, which the site has no
    // candidacy in.
    expect(electionKindsIn("2020")).toEqual([]);
    expect(electionKindsIn("2025")).toEqual([]);
  });
});

describe("candidacyElection", () => {
  it("files a run under the kind and the year of its election", () => {
    expect(candidacyElection("2023-01-01", "Sejm")).toBe("parliament-2023");
    expect(candidacyElection("2023-01-01", "Senat")).toBe("parliament-2023");
    expect(candidacyElection("2018-01-01", "Rada miasta")).toBe("local-2018");
    expect(candidacyElection("2018-01-01", "Samorząd")).toBe("local-2018");
    expect(candidacyElection("2019-01-01", "Parlament Europejski")).toBe(
      "european-2019",
    );
  });

  /** The same reading `candidacyDay` gives, so a person listed under an
   * election is one whose page dates the run to that election's day. */
  it("files a run stored without an office the way its page dates it", () => {
    expect(candidacyElection("2023-01-01", null)).toBe("parliament-2023");
    expect(candidacyElection("2019-01-01", null)).toBe("parliament-2019");
    expect(candidacyElection("2024-01-01", "")).toBe("local-2024");
    expect(candidacyElection("2004-01-01", undefined)).toBe("european-2004");
  });

  it("counts a date that names a day by its year", () => {
    // A mayor's run-off, typed in by a reviewer.
    expect(candidacyElection("2024-04-21", "Prezydent")).toBe("local-2024");
    expect(candidacyElection("2023", "Sejm")).toBe("parliament-2023");
  });

  it("names no election where there was none to stand in", () => {
    // A by-election is a contest of its own.
    expect(candidacyElection("2023-01-01", "Senat", true)).toBeNull();
    // No Sejm was elected in 2006, and nothing at all in 2022.
    expect(candidacyElection("2006-01-01", "Sejm")).toBeNull();
    expect(candidacyElection("2022-01-01", null)).toBeNull();
    expect(candidacyElection(undefined, "Sejm")).toBeNull();
    expect(candidacyElection("", "Sejm")).toBeNull();
  });
});

describe("electionOptions", () => {
  /** Szymon's pick on the design board (election-filter-r1, 2026-10-27):
   * the chamber as the name, one line, newest first. */
  it("offers every election newest first, by what it elected", () => {
    expect(electionOptions.slice(0, 4).map((option) => option.title)).toEqual([
      "Parlament Europejski 2024",
      "Samorządowe 2024",
      "Sejm i Senat 2023",
      // October's Sejm after May's European Parliament: by day, not by kind.
      "Sejm i Senat 2019",
    ]);
    expect(electionOptions.at(-1)!.title).toBe("Sejm i Senat 1989");
  });

  it("offers each election once, under a key the stats can hold", () => {
    const values = electionOptions.map((option) => option.value);
    expect(new Set(values).size).toBe(values.length);
    for (const { value, title } of electionOptions) {
      expect(electionName(value)).toBe(title);
    }
  });
});

describe("electionName", () => {
  it("names a key the way the menu does", () => {
    expect(electionName("parliament-2023")).toBe("Sejm i Senat 2023");
    expect(electionName("local-2024")).toBe("Samorządowe 2024");
  });

  it("names nothing the list does not offer", () => {
    expect(electionName("sejm-2025")).toBeNull();
    expect(electionName("parliament-2006")).toBeNull();
    expect(electionName("")).toBeNull();
  });
});

describe("the result of an election", () => {
  it("is stored as its own key beside the election's", () => {
    expect(electionResultKey("parliament-2023", "won")).toBe(
      "parliament-2023:won",
    );
    expect(electionResultKey("local-2018", "lost")).toBe("local-2018:lost");
  });

  it("is offered as ran, won, lost - in that order", () => {
    expect(electionResultOptions.map((option) => option.title)).toEqual([
      "Kandydowali",
      "Wygrali",
      "Przegrali",
    ]);
  });
});

describe("shownDates", () => {
  it("shows a candidacy on its election's day, whenever its mandate ended", () => {
    expect(
      shownDates({
        type: "election",
        position: "Rada powiatu",
        start_date: "2024-01-01",
        end_date: "2024-06-04",
      }),
    ).toEqual({ start_date: "2024-04-07", end_date: "2024-04-07" });
  });

  it("shows any other relation's dates as they are stored", () => {
    expect(shownDates({ type: "employed", start_date: "2020-01-01" })).toEqual({
      start_date: "2020-01-01",
      end_date: undefined,
    });
  });
});

describe("mandateEnd", () => {
  // The same table as `test_mandate_end` in
  // data/pipelines/src/tests/pipelines/test_payloads_only_changed.py.
  it.each([
    // A 2024 seat given up two months in.
    ["2024-06-04", "2024-01-01", "Rada powiatu", undefined, "2024-06-04"],
    // The vote day the edit form saved back, under a year or under the day.
    ["2024-04-07", "2024-01-01", "Samorząd", undefined, null],
    ["2024-04-07", "2024-04-07", "Samorząd", undefined, null],
    ["2023-10-15", "2023-10-15", "Sejm", undefined, null],
    ["2024-03-01", "2024-01-01", "Rada gminy", undefined, null],
    ["2024", "2024-01-01", "Rada gminy", undefined, null],
    // The office says which election's day it is.
    ["2024-06-09", "2024-01-01", "Parlament Europejski", undefined, null],
    ["2024-06-09", "2024-01-01", "Rada gminy", undefined, "2024-06-09"],
    // A by-election's day is not known, so only its start bounds the end.
    ["2024-03-01", "2024-01-01", "Wójt", true, "2024-03-01"],
    // A term typed in by hand.
    ["2010-11-21", "2006-11-26", "", undefined, "2010-11-21"],
    ["2024-06-04", undefined, "Rada gminy", undefined, "2024-06-04"],
    ["", "2024-01-01", "Rada gminy", undefined, null],
    [undefined, "2024-01-01", "Rada gminy", undefined, null],
  ])(
    "reads %s on a run from %s for %s",
    (end, start, position, byElection, expected) => {
      expect(mandateEnd(end, start, position, byElection)).toBe(expected);
    },
  );
});

describe("mandateSpell", () => {
  type Run = Parameters<typeof mandateSpell>[0];
  const won = (
    position: string,
    day: string,
    fields: Partial<Run> = {},
  ): Run => ({
    type: "election",
    source: "osoba",
    position,
    start_date: day,
    elected: true,
    ...fields,
  });
  /** The days `run` is drawn over beside the person's `others`. */
  const spell = (run: Run, ...others: Run[]) =>
    mandateSpell(run, [run, ...others]);

  it.each([
    ["Senat", "1989-06-04", "1991-11-25"],
    ["Sejm", "1991-10-27", "1993-05-31"],
    ["Senat", "1993-09-19", "1997-10-20"],
    ["Sejm", "1997-09-21", "2001-10-18"],
    ["Senat", "2001-09-23", "2005-10-18"],
    ["Sejm", "2005-09-25", "2007-11-04"],
    ["Senat", "2007-10-21", "2011-11-07"],
    ["Sejm", "2011-10-09", "2015-11-11"],
    ["Senat", "2015-10-25", "2019-11-11"],
    ["Sejm", "2019-10-13", "2023-11-12"],
    ["Parlament Europejski", "2004-06-13", "2009-07-13"],
    ["Parlament Europejski", "2009-06-07", "2014-06-30"],
    ["Parlament Europejski", "2014-05-25", "2019-07-01"],
    ["Parlament Europejski", "2019-05-26", "2024-07-15"],
    ["Rada gminy", "1990-05-27", "1994-05-27"],
    ["Samorząd", "1994-06-19", "1998-06-19"],
    ["Sejmik", "1998-10-11", "2002-10-11"],
    ["Wójt", "2002-10-27", "2006-10-27"],
    ["Rada miasta", "2006-11-12", "2010-11-12"],
    ["Burmistrz", "2010-11-21", "2014-11-21"],
    ["Rada powiatu", "2014-11-16", "2018-11-16"],
    ["Prezydent", "2018-10-21", "2024-04-30"],
  ])("runs a seat of the %s won on %s to %s", (position, day, end) => {
    expect(spell(won(position, day))).toEqual({ start: day, end });
  });

  it.each([
    ["Sejm", "2023-10-15"],
    ["Senat", "2023-10-15"],
    ["Parlament Europejski", "2024-06-09"],
    ["Rada dzielnicy", "2024-04-07"],
  ])("leaves a seat of the %s won on %s with no end", (position, day) => {
    expect(spell(won(position, day))).toEqual({ start: day, end: undefined });
  });

  it("knows the end of every term but the newest of each kind", () => {
    // A day added to the calendar for the next election needs the end of the
    // term before it: without one, seats of that term read „obecnie”.
    const office = {
      parliament: "Sejm",
      european: "Parlament Europejski",
      local: "Rada gminy",
    } as const;
    for (const [kind, position] of Object.entries(office)) {
      const days = electionOptions
        .filter(({ value }) => value.startsWith(kind))
        .map(({ value }) => candidacyDay(value.split("-")[1]!, position))
        .sort();
      const ends = days.map((day) => spell(won(position, day))?.end);
      expect(ends.pop()).toBeUndefined();
      ends.forEach((end, n) => {
        // Within four months of the next vote, before it or after it.
        const apart = Date.parse(end!) - Date.parse(days[n + 1]!);
        expect(Math.abs(apart) / 86_400_000).toBeLessThan(120);
        expect(end! > days[n]!).toBe(true);
      });
    }
  });

  it("ends on the day the mandate did", () => {
    const left = {
      mandate_end: "2024-10-31",
      end_reason: "zrzeczenie się mandatu",
    };
    expect(spell(won("Rada gminy", "2024-04-07", left))).toEqual({
      start: "2024-04-07",
      end: "2024-10-31",
    });
  });

  it("starts on the day a seat was taken over from the list", () => {
    const taken = { seat_from: "2023-03-23" };
    expect(spell(won("Rada miasta", "2018-10-21", taken))).toEqual({
      start: "2023-03-23",
      end: "2024-04-30",
    });
    expect(
      spell(
        won("Rada miasta", "2018-10-21", {
          ...taken,
          mandate_end: "2023-06-30",
        }),
      ),
    ).toEqual({ start: "2023-03-23", end: "2023-06-30" });
    expect(
      spell(won("Sejmik", "2024-04-07", { seat_from: "2024-09-27" })),
    ).toEqual({ start: "2024-09-27", end: undefined });
  });

  it("draws no days for a seat that ended on a day nobody gives", () => {
    for (const end_reason of ["zrzeczenie się mandatu", UNKNOWN_END_REASON]) {
      expect(
        spell(won("Rada miasta", "2018-10-21", { end_reason })),
      ).toBeUndefined();
    }
  });

  it.each([
    // A councillor elected town head on the same day.
    ["Rada miasta", "2024-04-07", "Burmistrz", "2024-04-07"],
    // Into parliament from a council and from a town hall, and out of it.
    ["Rada powiatu", "2018-10-21", "Sejm", "2019-10-13"],
    ["Wójt", "2018-10-21", "Senat", "2023-10-15"],
    ["Sejm", "2023-10-15", "Prezydent", "2024-04-07"],
    ["Sejm", "2023-10-15", "Parlament Europejski", "2024-06-09"],
  ])(
    "draws no days for a seat of the %s of %s left for %s of %s",
    (from, since, to, day) => {
      const next = won(to, day);
      expect(spell(won(from, since), next)).toBeUndefined();
      expect(spell(next, won(from, since))).toMatchObject({ start: day });
      // Where KBW dates the end, that is the day it is drawn to.
      expect(
        spell(won(from, since, { mandate_end: "2024-07-01" }), next)?.end,
      ).toBe("2024-07-01");
    },
  );

  it("takes no other run for the end of a seat", () => {
    const seat = won("Rada miasta", "2018-10-21");
    const whole = { start: "2018-10-21", end: "2024-04-30" };
    const mayor = won("Burmistrz", "2018-10-21");
    for (const other of [
      // Lost, or somebody else's: a region's list has everybody who ran there.
      { ...mayor, elected: undefined },
      { ...mayor, source: "inna-osoba" },
      // Of the terms before and after this one.
      won("Burmistrz", "2024-04-07"),
      won("Rada miasta", "2014-11-16"),
      won("Sejm", "2015-10-25"),
      won("Parlament Europejski", "2024-06-09"),
      // Another council's on the same day: a namesake's, or stored twice.
      won("Rada powiatu", "2018-10-21"),
      { type: "employed", source: "osoba", start_date: "2019-01-01" },
    ]) {
      expect(spell(seat, other)).toEqual(whole);
    }
    // Won before the person took this seat over.
    expect(
      spell(
        { ...seat, seat_from: "2023-12-04" },
        won("Parlament Europejski", "2019-05-26"),
      ),
    ).toEqual({ start: "2023-12-04", end: "2024-04-30" });
  });

  it("draws no days for anything but a seat won in an election it knows", () => {
    const seat = won("Rada gminy", "2024-04-07");
    expect(spell({ ...seat, elected: false })).toBeUndefined();
    expect(spell({ ...seat, elected: undefined })).toBeUndefined();
    expect(spell({ ...seat, type: "employed" })).toBeUndefined();
    // Its term is the council's, and only the by-election's day is known.
    expect(spell({ ...seat, by_election: true })).toBeUndefined();
    expect(spell(won("Rada gminy", "2023"))).toBeUndefined();
    expect(spell({ ...seat, start_date: undefined })).toBeUndefined();
  });
});
