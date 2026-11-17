import { describe, expect, it } from "vitest";
import { gdprDaysLeft, gdprDueDate } from "../../shared/gdprRequest";

describe("gdprDueDate", () => {
  it("ends on the same date a month later", () => {
    expect(gdprDueDate(new Date("2026-11-17T10:00:00Z"))).toBe("2026-12-17");
  });

  it("carries a December request into the next year", () => {
    expect(gdprDueDate(new Date("2026-12-15T10:00:00Z"))).toBe("2027-01-15");
  });

  // Art. 3 ust. 2 lit. c of Regulation 1182/71: a month with no such date
  // ends on its last day, which is fewer than 30 days after the 31st.
  it.each([
    ["2027-01-31T10:00:00Z", "2027-02-28"],
    ["2028-01-31T10:00:00Z", "2028-02-29"],
    ["2026-03-31T10:00:00Z", "2026-04-30"],
    ["2026-08-31T10:00:00Z", "2026-09-30"],
  ])("ends a request of %s on the month's last day, %s", (sent, due) => {
    expect(gdprDueDate(new Date(sent))).toBe(due);
  });

  it("counts from the day in Warsaw, not in UTC", () => {
    // 00:30 on 1 December in Warsaw is still 30 November in UTC.
    expect(gdprDueDate(new Date("2026-11-30T23:30:00Z"))).toBe("2027-01-01");
  });
});

describe("gdprDaysLeft", () => {
  const now = new Date("2026-11-17T10:00:00Z");

  it("counts whole days to the deadline", () => {
    expect(gdprDaysLeft("2026-12-17", now)).toBe(30);
    expect(gdprDaysLeft("2026-11-18", now)).toBe(1);
  });

  it("is 0 on the last day and negative after it", () => {
    expect(gdprDaysLeft("2026-11-17", now)).toBe(0);
    expect(gdprDaysLeft("2026-11-13", now)).toBe(-4);
  });

  it("does not drift a day across the change of time", () => {
    // Warsaw moves to winter time on 25 October 2026.
    expect(gdprDaysLeft("2026-11-01", new Date("2026-10-20T10:00:00Z"))).toBe(
      12,
    );
  });
});
