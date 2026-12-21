import { describe, it, expect } from "vitest";
// @ts-expect-error - the extension is plain JS with no types of its own.
import * as staff from "../../../extension/staff.js";

const FORM =
  "https://orka.sejm.gov.pl/WspP10.nsf/0/0123456789ABCDEF0123456789ABCDEF/%24File/WSP10_999.004.pdf";

const list = (rows: object[], extra: object = {}) => ({
  nr: "999",
  name: "Anna Przykładowa",
  club: "Klub Testowy",
  district: "26 Słupsk",
  url: "https://www.sejm.gov.pl/Sejm10.nsf/posel.xsp?id=999&type=A",
  rows,
  ...extra,
});

const person = {
  name: "Jan Andrzej Testowy",
  kind: "Asystent społeczny",
  date: "2024-04-23",
  pdf: FORM,
};

describe("formFileName", () => {
  it("reads the file name out of the form's address", () => {
    expect(staff.formFileName(FORM)).toBe("WSP10_999.004.pdf");
  });

  it("gives nothing for an address that is not a pdf", () => {
    expect(staff.formFileName("https://orka.sejm.gov.pl/WspP10.nsf/0/X")).toBe(
      "",
    );
    expect(staff.formFileName("not a url")).toBe("");
  });
});

describe("a pass", () => {
  it("resumes after Stop and starts anew after the last MP", () => {
    let state = staff.startStaff(staff.emptyStaff(), 100);
    expect(state.run).toBe(100);
    state = staff.startStaff(staff.stopStaff(state), 200);
    expect(state.run).toBe(100);
    state = staff.startStaff(staff.finishStaff(state), 300);
    expect(state).toMatchObject({ run: 300, running: true, finished: false });
  });

  it("is done with an MP only once every form of this pass is saved", () => {
    let state = staff.startStaff(staff.emptyStaff(), 100);
    state = staff.mergeList(state, list([person]), "t1");
    expect(staff.mpDone(state, "999")).toBe(false);
    expect(staff.pendingForms(state.mps["999"])).toHaveLength(1);

    state = staff.markSaved(state, "999", "WSP10_999.004.pdf", "t2");
    expect(staff.mpDone(state, "999")).toBe(true);
    expect(staff.pendingForms(state.mps["999"])).toHaveLength(0);

    // The next pass reads every list again, and saves no form twice.
    state = staff.startStaff(staff.finishStaff(state), 200);
    expect(staff.mpDone(state, "999")).toBe(false);
    state = staff.mergeList(state, list([person]), "t3");
    expect(staff.mpDone(state, "999")).toBe(true);
  });

  it("does not wait for forms when they are not wanted", () => {
    let state = staff.startStaff(staff.emptyStaff(), 100);
    state = staff.mergeList({ ...state, pdfs: false }, list([person]), "t1");
    expect(staff.mpDone(state, "999")).toBe(true);
  });

  it("keeps the rows read before when a list fails to load, and counts failures", () => {
    let state = staff.startStaff(staff.emptyStaff(), 100);
    state = staff.mergeList(state, list([person]), "t1");
    state = staff.mergeList(
      state,
      list([], { error: "nie wczytał się" }),
      "t2",
    );
    expect(state.mps["999"].rows).toHaveLength(1);
    expect(state.failStreak).toBe(1);
    expect(staff.mpDone(state, "999")).toBe(false);

    state = staff.mergeList(state, list([person]), "t3");
    expect(state.failStreak).toBe(0);
  });
});

describe("a refusal from the site", () => {
  const URL_999 = "https://www.sejm.gov.pl/Sejm10.nsf/posel.xsp?id=999&type=A";
  const MINUTE = 60000;

  it("waits longer after each refusal in a row, then stops", () => {
    let state = staff.startStaff(staff.emptyStaff(), 100, 7);
    const waits: number[] = [];
    for (let i = 0; i < staff.BLOCK_WAITS.length; i++) {
      state = staff.blockStaff(state, 0, 7, URL_999);
      waits.push(state.retryAt / MINUTE);
      expect(state).toMatchObject({
        running: true,
        retryUrl: URL_999,
        tabId: 7,
      });
    }
    expect(waits).toEqual(staff.BLOCK_WAITS);
    state = staff.blockStaff(state, 0, 7, URL_999);
    expect(state).toMatchObject({ running: false, blocks: 0, retryAt: 0 });
  });

  it("is forgotten once a list loads, or when Start is pressed", () => {
    let state = staff.startStaff(staff.emptyStaff(), 100, 7);
    state = staff.blockStaff(state, 0, 7, URL_999);
    state = staff.mergeList(
      state,
      list([], { error: "nie wczytał się" }),
      "t1",
    );
    expect(state.blocks).toBe(1);
    state = staff.mergeList(state, list([person]), "t2");
    expect(state).toMatchObject({ blocks: 0, retryAt: 0 });

    state = staff.blockStaff(state, 0, 7, URL_999);
    state = staff.startStaff(staff.stopStaff(state), 200, 9);
    expect(state).toMatchObject({ blocks: 0, retryAt: 0, tabId: 9, run: 100 });
  });
});

describe("staffCsv", () => {
  it("writes a line per person and quotes what needs quoting", () => {
    let state = staff.startStaff(staff.emptyStaff(), 100);
    state = staff.mergeList(
      state,
      list([
        person,
        { ...person, name: 'Anna "Ania" Nowak, młodsza', pdf: "" },
      ]),
      "t1",
    );
    state = staff.markSaved(state, "999", "WSP10_999.004.pdf", "t2");
    const lines = staff.staffCsv(state).trim().split("\n");
    expect(lines[0]).toBe(
      "nr_posla,posel,klub,okreg,osoba,typ,data_dokumentu,plik,pobrany,adres_pdf,blad",
    );
    expect(lines[1]).toBe(
      `999,Anna Przykładowa,Klub Testowy,26 Słupsk,Jan Andrzej Testowy,Asystent społeczny,2024-04-23,WSP10_999.004.pdf,tak,${FORM},`,
    );
    expect(lines[2]).toContain('"Anna ""Ania"" Nowak, młodsza"');
    expect(lines[2]).toContain(",,nie,,");
  });

  it("keeps an MP whose list never loaded, with the reason", () => {
    let state = staff.startStaff(staff.emptyStaff(), 100);
    state = staff.mergeList(
      state,
      list([], { error: "nie wczytał się" }),
      "t1",
    );
    const lines = staff.staffCsv(state).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe(
      "999,Anna Przykładowa,Klub Testowy,26 Słupsk,,,,,,,nie wczytał się",
    );
  });
});

describe("wanted people", () => {
  const wanted = staff.wantedSets({
    files: ["WSP10_999.007.pdf"],
    people: {
      "marek wzorcowy": ["jan"],
      "ewa próbna": [""],
      "anna przykładowa-nowak": ["maria", "zofia"],
    },
  });
  const row = (name: string, file = "WSP10_999.001.pdf") => ({
    name,
    kind: "Asystent społeczny",
    date: "2024-01-01",
    pdf: `https://orka.sejm.gov.pl/WspP10.nsf/0/X/%24File/${file}`,
    file,
  });

  it("wants a listed form by its file name", () => {
    expect(staff.isWanted(wanted, row("Ktoś Inny", "WSP10_999.007.pdf"))).toBe(
      true,
    );
  });

  it("matches a name with or without middle names, unless they disagree", () => {
    expect(staff.isWanted(wanted, row("Marek Wzorcowy"))).toBe(true);
    expect(staff.isWanted(wanted, row("Marek Jan Wzorcowy"))).toBe(true);
    expect(staff.isWanted(wanted, row("Marek Paweł Wzorcowy"))).toBe(false);
    // A namesake with no second name on record keeps any middle name in.
    expect(staff.isWanted(wanted, row("Ewa Maria Próbna"))).toBe(true);
    expect(staff.isWanted(wanted, row("Anna Zofia Przykładowa - Nowak"))).toBe(
      true,
    );
    expect(staff.isWanted(wanted, row("Piotr Wzorcowy"))).toBe(false);
    expect(staff.isWanted(undefined, row("Marek Wzorcowy"))).toBe(false);
  });

  it("looks a double surname up by each part, as KRS often has one", () => {
    expect(staff.isWanted(wanted, row("Ewa Próbna-Kowalska"))).toBe(true);
    expect(staff.isWanted(wanted, row("Ewa Kowalska - Próbna"))).toBe(true);
    expect(staff.isWanted(wanted, row("Marek Paweł Wzorcowy-Nowak"))).toBe(
      false,
    );
    expect(staff.isWanted(wanted, row("Ewa Kowalska-Nowak"))).toBe(false);
  });

  it("fetches wanted forms with the forms switched off, and only those", () => {
    let state = staff.startStaff(staff.emptyStaff(), 100);
    state = { ...state, pdfs: false };
    state = staff.mergeList(
      state,
      list([
        person,
        { ...person, name: "Marek Wzorcowy", pdf: FORM.replace("004", "005") },
      ]),
      "t1",
    );
    const mp = state.mps["999"];
    expect(staff.formsToFetch(state, mp, wanted).map((r) => r.name)).toEqual([
      "Marek Wzorcowy",
    ]);
    expect(staff.mpDone(state, "999", wanted)).toBe(false);
    expect(staff.wantedForms(state, wanted)).toMatchObject([
      { name: "Marek Wzorcowy", nr: "999", file: "WSP10_999.005.pdf" },
    ]);

    state = staff.markSaved(state, "999", "WSP10_999.005.pdf", "t2");
    expect(staff.mpDone(state, "999", wanted)).toBe(true);
    expect(staff.wantedForms(state, wanted)).toEqual([]);
  });
});

describe("fetching from the lists read", () => {
  it("lists every unsaved form by MP, the wanted ones among them", () => {
    let state = staff.startStaff(staff.emptyStaff(), 100);
    state = staff.mergeList(
      state,
      list([
        person,
        { ...person, name: "Ewa Próbna", pdf: FORM.replace("004", "005") },
      ]),
      "t1",
    );
    state = staff.mergeList(
      state,
      list([{ ...person, pdf: FORM.replace("999.004", "998.001") }], {
        nr: "998",
      }),
      "t1",
    );
    state = staff.markSaved(state, "999", "WSP10_999.004.pdf", "t2");
    expect(staff.unsavedForms(state).map((r) => [r.nr, r.file])).toEqual([
      ["998", "WSP10_998.001.pdf"],
      ["999", "WSP10_999.005.pdf"],
    ]);
    const wanted = staff.wantedSets({ people: { "ewa próbna": [""] } });
    expect(staff.wantedForms(state, wanted).map((r) => r.file)).toEqual([
      "WSP10_999.005.pdf",
    ]);
  });
});

describe("downloadOutcome", () => {
  const done = { state: "complete", mime: "application/pdf", fileSize: 81234 };

  it("counts a finished pdf as saved, whatever binary type it came as", () => {
    expect(staff.downloadOutcome(done)).toBe("saved");
    expect(
      staff.downloadOutcome({ ...done, mime: "application/octet-stream" }),
    ).toBe("saved");
    expect(staff.downloadOutcome({ ...done, mime: "" })).toBe("saved");
  });

  it("takes a page or an empty file in place of the form as a refusal", () => {
    expect(
      staff.downloadOutcome({ ...done, mime: "text/html", fileSize: 2100 }),
    ).toBe("refused");
    expect(
      staff.downloadOutcome({ ...done, mime: "application/xhtml+xml" }),
    ).toBe("refused");
    expect(staff.downloadOutcome({ ...done, fileSize: 0 })).toBe("refused");
    expect(
      staff.downloadOutcome({
        state: "interrupted",
        error: "SERVER_FORBIDDEN",
      }),
    ).toBe("refused");
  });

  it("fails without blaming the site when the download breaks or hangs", () => {
    expect(
      staff.downloadOutcome({ state: "interrupted", error: "NETWORK_FAILED" }),
    ).toBe("failed");
    expect(staff.downloadOutcome({ state: "in_progress" })).toBe("failed");
    expect(staff.downloadOutcome(undefined)).toBe("failed");
  });
});
