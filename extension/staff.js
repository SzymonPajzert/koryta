/** MPs' office staff, as sejm.gov.pl lists them under "Wykaz współpracowników".
 *
 * `sejm.js` walks the MP pages and reads each list; the background worker keeps
 * what it read in `chrome.storage.local` under STAFF_KEY and downloads the forms.
 * Everything here is pure, so the worker and the tests share one copy.
 *
 * State: { running, pdfs, run, finished, mps: { "018": mp } }, where an mp is
 * { nr, name, club, district, url, run, at, error, rows, saved } and `saved`
 * maps a form's file name to when it was downloaded.
 */

export const STAFF_KEY = "sejmStaff";

/** Where the forms and the CSV land, inside the browser's download folder. */
export const STAFF_DIR = "sejm-wspolpracownicy";

/** Minutes to wait each time the site refuses a page, one step per refusal in
 * a row; after the last one the run stops. */
export const BLOCK_WAITS = [20, 40, 80, 120, 120];

export function emptyStaff() {
  return {
    running: false,
    pdfs: true,
    run: 0,
    finished: false,
    failStreak: 0,
    blocks: 0,
    retryAt: 0,
    retryUrl: "",
    tabId: null,
    mps: {},
  };
}

/** The site refused a page: come back to it later, or give up. */
export function blockStaff(state, now, tabId, url) {
  const blocks = (state.blocks || 0) + 1;
  if (blocks > BLOCK_WAITS.length) {
    return { ...state, running: false, blocks: 0, retryAt: 0 };
  }
  return {
    ...state,
    blocks,
    tabId,
    retryUrl: url,
    retryAt: now + BLOCK_WAITS[blocks - 1] * 60000,
  };
}

/** "WSP10_018.004.pdf" from the form's address on orka.sejm.gov.pl. */
export function formFileName(url) {
  let last;
  try {
    last = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
  } catch {
    return "";
  }
  return /^[\w.-]+\.pdf$/i.test(last) ? last : "";
}

/** Start resumes the pass in progress, so a stopped run picks up where it was. */
/** `tabId` is the tab that walks the pages; another tab on an MP page waits. */
export function startStaff(state, now, tabId = null) {
  const fresh = !state.run || state.finished;
  return {
    ...state,
    running: true,
    finished: false,
    blocks: 0,
    retryAt: 0,
    tabId,
    run: fresh ? now : state.run,
  };
}

export function stopStaff(state) {
  return { ...state, running: false };
}

/** The end of the "Następny" chain. The next Start begins a new pass. */
export function finishStaff(state) {
  return { ...state, running: false, finished: true };
}

/** One MP's list as read now, keeping which of its forms are already saved.
 * A list that failed to load keeps the rows read on an earlier pass. */
export function mergeList(state, mp, at) {
  const old = state.mps[mp.nr];
  const rows = (mp.rows || []).map((row) => ({
    ...row,
    file: formFileName(row.pdf),
  }));
  return {
    ...state,
    failStreak: mp.error ? (state.failStreak || 0) + 1 : 0,
    // A list that loads means the site has let us back in.
    ...(mp.error ? {} : { blocks: 0, retryAt: 0 }),
    mps: {
      ...state.mps,
      [mp.nr]: {
        nr: mp.nr,
        name: mp.name || old?.name || "",
        club: mp.club || old?.club || "",
        district: mp.district || old?.district || "",
        url: mp.url || old?.url || "",
        run: state.run,
        at,
        error: mp.error || "",
        rows: mp.error && old ? old.rows : rows,
        saved: old?.saved || {},
      },
    },
  };
}

export function markSaved(state, nr, file, at) {
  const mp = state.mps[nr];
  if (!mp) return state;
  return {
    ...state,
    mps: { ...state.mps, [nr]: { ...mp, saved: { ...mp.saved, [file]: at } } },
  };
}

/** The rows whose form is still to download. */
export function pendingForms(mp) {
  if (!mp) return [];
  return mp.rows.filter((row) => row.file && !mp.saved[row.file]);
}

const nameTokens = (name) =>
  String(name || "")
    .toLowerCase()
    .replace(/\s*-\s*/g, "-")
    .split(/\s+/)
    .filter(Boolean);

/** The wanted list (sejm-wanted.json, README.md) as sets: forms by file name,
 * and people by first and last name, each with the second names the registers
 * know for them ("" when one of them has none on record). */
export function wantedSets(list) {
  return {
    files: new Set(list?.files || []),
    people: new Map(
      Object.entries(list?.people || {}).map(([key, seconds]) => [
        key,
        new Set(seconds),
      ]),
    ),
  };
}

/** Whether a listed person's form is wanted. A middle name on the list rules
 * out a namesake whose recorded second names are all different. A double
 * surname is looked up whole and by each part, as KRS often has only one. */
export function isWanted(wanted, row) {
  if (!wanted) return false;
  if (row.file && wanted.files.has(row.file)) return true;
  const tokens = nameTokens(row.name);
  if (tokens.length < 2) return false;
  const middle = tokens.slice(1, -1);
  const last = tokens.at(-1);
  return [last, ...last.split("-")].some((surname) => {
    const seconds = wanted.people.get(`${tokens[0]} ${surname}`);
    return (
      !!seconds &&
      (!middle.length || seconds.has("") || middle.some((m) => seconds.has(m)))
    );
  });
}

/** The forms to fetch on an MP's page: every one with the forms switched on,
 * otherwise those of wanted people. */
export function formsToFetch(state, mp, wanted) {
  return pendingForms(mp).filter((row) => state.pdfs || isWanted(wanted, row));
}

/** Every form not saved yet, across every list read so far, by MP. */
export function unsavedForms(state) {
  return Object.values(state.mps)
    .sort((a, b) => a.nr.localeCompare(b.nr))
    .flatMap((mp) => pendingForms(mp).map((row) => ({ ...row, nr: mp.nr })));
}

/** Wanted forms not saved yet, across every list read so far. */
export function wantedForms(state, wanted) {
  return unsavedForms(state).filter((row) => isWanted(wanted, row));
}

/** How a form's download ended, from its chrome.downloads item: "saved",
 * "refused" when the site would not hand it over, or "failed". The bot wall
 * answers with an HTML page, which Chrome saves under the form's name. */
export function downloadOutcome(item) {
  if (item?.state === "interrupted") {
    return /^SERVER_(FORBIDDEN|UNAUTHORIZED)$/.test(item.error || "")
      ? "refused"
      : "failed";
  }
  if (item?.state !== "complete") return "failed";
  if (/^text\/|html|xml/i.test(item.mime || "") || item.fileSize === 0) {
    return "refused";
  }
  return "saved";
}

/** Whether this pass has nothing left to do on the MP's page. */
export function mpDone(state, nr, wanted) {
  const mp = state.mps[nr];
  if (!mp || mp.run !== state.run || mp.error) return false;
  return formsToFetch(state, mp, wanted).length === 0;
}

export function staffSummary(state) {
  const mps = Object.values(state.mps);
  const rows = mps.flatMap((mp) => mp.rows.map((row) => ({ mp, row })));
  return {
    mps: mps.length,
    people: rows.length,
    forms: rows.filter(({ row }) => row.file).length,
    saved: rows.filter(({ mp, row }) => row.file && mp.saved[row.file]).length,
    errors: mps.filter((mp) => mp.error).length,
  };
}

const COLUMNS = [
  "nr_posla",
  "posel",
  "klub",
  "okreg",
  "osoba",
  "typ",
  "data_dokumentu",
  "plik",
  "pobrany",
  "adres_pdf",
  "blad",
];

function csvField(value) {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One line per person, and one empty line for an MP whose list did not load. */
export function staffCsv(state) {
  const lines = [COLUMNS.join(",")];
  const mps = Object.values(state.mps).sort((a, b) => a.nr.localeCompare(b.nr));
  for (const mp of mps) {
    const head = [mp.nr, mp.name, mp.club, mp.district];
    const rows = mp.rows.length ? mp.rows : [null];
    for (const row of rows) {
      const cells = row
        ? [
            row.name,
            row.kind,
            row.date,
            row.file,
            row.file && mp.saved[row.file] ? "tak" : "nie",
            row.pdf,
          ]
        : ["", "", "", "", "", ""];
      lines.push([...head, ...cells, mp.error].map(csvField).join(","));
    }
  }
  return lines.join("\n") + "\n";
}
