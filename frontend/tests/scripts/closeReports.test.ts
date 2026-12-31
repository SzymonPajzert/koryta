import { describe, expect, it } from "vitest";
import { planRow, without, type Row } from "../../scripts/ops/close-reports";

const row: Row = { n: 1, id: "report-1", status: "resolved" };

describe("closing the reports of a reviewed list", () => {
  it("sets the status, and the note over the one that was there", () => {
    expect(
      planRow(
        { ...row, note: "Działa." },
        { adminStatus: "in_progress", adminNote: "Sprawdzić." },
      ),
    ).toEqual({
      before: { status: "in_progress", note: "Sprawdzić." },
      after: { status: "resolved", note: "Działa." },
    });
  });

  it("keeps the note that is there where the list has none", () => {
    expect(
      planRow(
        { ...row, status: "wont_fix" },
        { adminStatus: "new", adminNote: "Po redesignie." },
      ),
    ).toMatchObject({ after: { status: "wont_fix", note: "Po redesignie." } });
    expect(planRow(row, { adminStatus: "new" })).toEqual({
      before: { status: "new" },
      after: { status: "resolved" },
    });
  });

  it("leaves alone one that is closed already, or gone", () => {
    expect(planRow(row, { adminStatus: "wont_fix" })).toEqual({
      left: "closed already",
    });
    expect(planRow(row, undefined)).toEqual({ left: "no such report" });
  });

  it("takes struck numbers out, and stops at one that is on no row", () => {
    const rows = [row, { ...row, n: 2, id: "report-2" }];
    expect(without(rows, "")).toEqual(rows);
    expect(without(rows, " 2 ")).toEqual([row]);
    expect(() => without(rows, "2, 7")).toThrow("Not on the list: 7");
  });

  it("stops at a report or a number that is on two rows", () => {
    expect(() => without([row, { ...row, n: 2 }], "")).toThrow(
      "Twice on the list: report-1",
    );
    expect(() => without([row, { ...row, id: "report-2" }], "1")).toThrow(
      "Twice on the list: 1",
    );
  });
});
