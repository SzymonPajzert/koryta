/* Walks the MPs' pages on sejm.gov.pl: opens "Wykaz współpracowników", hands the
 * list to the background worker, waits while it downloads the forms one by one,
 * then clicks "Następny". A box in the corner starts and stops it.
 *
 * A content script cannot import a module, so the rules about the collected
 * state live in staff.js and the worker answers for them. README.md has more. */
(() => {
  // Random waits, in ms, so the site sees a person's pace rather than a loop.
  // At 4-10 s between MPs the site refused us after about 35 of them, twice.
  const FORM_PAUSE = [3000, 8000];
  const PAGE_PAUSE = [12000, 30000];
  const SKIP_PAUSE = [800, 2000];
  const LIST_TIMEOUT = 20000;
  // Lists that fail to load one MP after another mean the site is refusing us.
  const MAX_FAILURES = 3;
  // Minutes to wait after a refused form before trying it again, one step per
  // refusal in a row, as BLOCK_WAITS in staff.js does for pages.
  const REFUSAL_WAITS = [20, 40, 80, 120, 120];
  const FETCHES = {
    wanted: { label: "Pobierz wybrane", done: "Wybrane formularze pobrane." },
    all: { label: "Pobierz wszystkie", done: "Wszystkie formularze pobrane." },
  };

  const nr = new URLSearchParams(location.search).get("id");
  if (!nr || !/^\d+$/.test(nr)) return;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const pause = ([min, max]) => sleep(min + Math.random() * (max - min));
  const clean = (text) => (text || "").replace(/\s+/g, " ").trim();
  const text = (selector) =>
    clean(document.querySelector(selector)?.textContent);
  const clock = (ms) =>
    new Date(ms).toLocaleTimeString("pl-PL", {
      hour: "2-digit",
      minute: "2-digit",
    });
  const people = (n) => {
    const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14);
    return `${n} ${n === 1 ? "osoba" : few ? "osoby" : "osób"}`;
  };

  async function send(message) {
    try {
      return await chrome.runtime.sendMessage({ nr, ...message });
    } catch {
      // The extension was reloaded under this page.
      say("Rozszerzenie się zmieniło, odśwież stronę.", true);
      return null;
    }
  }

  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;right:16px;bottom:16px;z-index:2147483647";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      .box { --bg:#fff; --fg:#1c1b1f; --muted:#5f5c66; --line:#e2e0e6; --primary:#6750a4; --on-primary:#fff; --error:#b3261e;
        width: 300px; box-sizing: border-box; padding: 12px 14px; border-radius: 12px;
        background: var(--bg); color: var(--fg); border: 1px solid var(--line);
        box-shadow: 0 4px 16px rgba(0,0,0,.14);
        font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
      @media (prefers-color-scheme: dark) {
        .box { --bg:#1c1b1f; --fg:#e6e1e5; --muted:#cac4d0; --line:#3a383e; --primary:#d0bcff; --on-primary:#381e72; --error:#f2b8b5; }
      }
      h2 { margin: 0 0 8px; font-size: 14px; font-weight: 600; }
      .row { display: flex; gap: 6px; align-items: center; margin-bottom: 8px; }
      button { padding: 5px 12px; border-radius: 999px; border: 1px solid var(--line);
        background: transparent; color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }
      button.primary { background: var(--primary); border-color: var(--primary); color: var(--on-primary); min-width: 64px; }
      button:disabled { opacity: .45; cursor: default; }
      /* The button of whatever is running: the walk's Stop, a fetch's Przerwij. */
      button.busy { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
      button.busy::before { content: ""; display: inline-block; width: 7px; height: 7px; margin-right: 7px;
        border-radius: 50%; background: currentColor; vertical-align: 1px; animation: pulse 1.2s ease-in-out infinite; }
      @keyframes pulse { 50% { opacity: .2; } }
      @media (prefers-reduced-motion: reduce) { button.busy::before { animation: none; } }
      label { cursor: pointer; }
      input { margin: 0; }
      .count, .now, .wanted-count, .all-count { color: var(--muted); }
      .now { min-height: 1.45em; overflow-wrap: anywhere; }
      .now.error { color: var(--error); }
    </style>
    <div class="box" role="region" aria-label="Współpracownicy posłów">
      <h2>Współpracownicy posłów</h2>
      <div class="row">
        <button class="primary" data-act="toggle">Start</button>
        <button data-act="csv">Zapisz CSV</button>
        <button data-act="clear">Wyczyść</button>
      </div>
      <label class="row"><input type="checkbox" data-act="pdfs"> Pobieraj formularze PDF</label>
      <div class="row wanted" hidden>
        <button data-act="wanted">Pobierz wybrane</button>
        <span class="wanted-count"></span>
      </div>
      <div class="row all" hidden>
        <button data-act="all">Pobierz wszystkie</button>
        <span class="all-count"></span>
      </div>
      <div class="count"></div>
      <div class="now" aria-live="polite"></div>
    </div>`;
  document.documentElement.append(host);
  const $ = (selector) => root.querySelector(selector);

  let view = null;
  let walking = false;
  // The kind of fetch under way ("wanted" or "all"), and whether it was asked to stop.
  let fetching = null;
  let stopping = false;

  function render(next) {
    // An error reply carries no summary; the box keeps the last one.
    if (!next?.summary) return;
    view = next;
    const s = next.summary;
    const toggle = $('[data-act="toggle"]');
    toggle.textContent = !next.running
      ? "Start"
      : next.here
        ? "Stop"
        : "Start tutaj";
    markBusy(toggle, next.running && next.here);
    $('[data-act="pdfs"]').checked = next.pdfs;
    $(".count").textContent =
      `Posłowie: ${s.mps} · osoby: ${s.people} · PDF: ${s.saved} z ${s.forms}` +
      (s.errors ? ` · błędy: ${s.errors}` : "");
    toggle.disabled = !!fetching;
    $(".wanted").hidden = !next.wantedSize;
    $(".all").hidden = !s.forms;
    const counts = { wanted: next.wantedPending, all: next.allPending };
    for (const [kind, count] of Object.entries(counts)) {
      $(`.${kind}-count`).textContent = `do pobrania: ${count}`;
      const button = $(`[data-act="${kind}"]`);
      button.textContent = fetching === kind ? "Przerwij" : FETCHES[kind].label;
      markBusy(button, fetching === kind);
      button.disabled = fetching
        ? fetching !== kind
        : !count || (next.running && next.here);
    }
  }

  function markBusy(button, busy) {
    button.classList.toggle("busy", busy);
    button.setAttribute("aria-busy", String(busy));
  }

  /** Waits until `until`, or less if the fetch is stopped meanwhile. */
  async function waitUntil(until) {
    while (!stopping && Date.now() < until) {
      await sleep(Math.min(1000, until - Date.now()));
    }
  }

  /** Forms on lists already read, without walking the MP pages again: the
   * wanted people's, or every one. A refused form is tried again after a
   * wait, as a refused page is; the tab has to stay open meanwhile. */
  async function fetchForms(kind) {
    if (fetching || (view?.running && view.here)) return;
    fetching = kind;
    stopping = false;
    render(view);
    say("Zaczynam…");
    let refusals = 0;
    let failed = 0;
    try {
      const forms =
        (await send({ type: "sejm-staff-forms", kind }))?.forms || [];
      for (let index = 0; index < forms.length && !stopping;) {
        const form = forms[index];
        await pause(FORM_PAUSE);
        if (stopping) break;
        say(
          `Pobieram ${form.file}, ${form.name} (${index + 1} z ${forms.length})`,
        );
        const result = await send({
          type: "sejm-staff-form",
          nr: form.nr,
          url: form.pdf,
        });
        if (!result) return;
        render(result);
        if (result.refused) {
          if (refusals === REFUSAL_WAITS.length) {
            return say(
              `${form.file}: ${result.error}. Serwer odmawia od godzin, przerwane.`,
              true,
            );
          }
          const until = Date.now() + REFUSAL_WAITS[refusals++] * 60000;
          say(`${form.file}: ${result.error}. Wracam o ${clock(until)}.`, true);
          await waitUntil(until);
          continue;
        }
        refusals = 0;
        index++;
        if (!result.ok) {
          failed++;
          say(`Nie pobrałem ${form.file}: ${result.error || "?"}`, true);
        }
      }
      if (stopping) say("Przerwane.");
      else if (!forms.length) say("Nie ma czego pobrać.");
      else if (failed) say(`Nie pobrałem ${failed} z ${forms.length}.`, true);
      else say(FETCHES[kind].done);
    } finally {
      fetching = null;
      stopping = false;
      render(await send({ type: "sejm-staff-state" }));
    }
  }

  function say(message, error = false) {
    const line = $(".now");
    line.textContent = message;
    line.classList.toggle("error", error);
  }

  async function running() {
    const next = await send({ type: "sejm-staff-state" });
    render(next);
    return !!next?.running;
  }

  /** Resolves with the first element matching `selector`, or null after `ms`. */
  function waitFor(selector, ms) {
    return new Promise((resolve) => {
      const found = document.querySelector(selector);
      if (found) return resolve(found);
      const observer = new MutationObserver(() => {
        const element = document.querySelector(selector);
        if (!element) return;
        observer.disconnect();
        clearTimeout(timer);
        resolve(element);
      });
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class"],
      });
      const timer = setTimeout(() => {
        observer.disconnect();
        resolve(null);
      }, ms);
    });
  }

  function parseRows(list) {
    return [...list.querySelectorAll("tbody tr")]
      .map((tr) => {
        const cells = [...tr.querySelectorAll("td")].map((td) =>
          clean(td.textContent),
        );
        const link = tr.querySelector("a[href]");
        return {
          name: cells[0] || "",
          kind: cells[1] || "",
          date: cells[2] || "",
          pdf: link ? link.href : "",
        };
      })
      .filter((row) => row.name);
  }

  /** The page fetches the list only when its link is clicked, and clicking an
   * open list closes it, so it is clicked only while the list is closed. */
  async function readList() {
    const link = document.querySelector('a[id$=":wsp"]');
    if (!link) return { fatal: "Na stronie nie ma wykazu współpracowników." };
    // The page hides its sections once its scripts are ready to load them.
    await waitFor('[id$=":holdWsp"].hidden, [id$=":holdWspInner"]', 8000);
    await pause([1000, 2500]);
    for (let attempt = 1; attempt <= 3; attempt++) {
      const holder = document.querySelector('[id$=":holdWsp"]');
      const open = document.querySelector('[id$=":holdWspInner"]');
      if (!open && (!holder || holder.classList.contains("hidden")))
        link.click();
      say("Otwieram wykaz…");
      const list = await waitFor('[id$=":holdWspInner"]', LIST_TIMEOUT);
      if (list) return { rows: parseRows(list) };
      say(`Wykaz się nie wczytał, próba ${attempt + 1} z 3`, true);
    }
    return { error: "wykaz się nie wczytał" };
  }

  function nextPage() {
    const link = document.querySelector('a[id$=":next"]');
    if (link) {
      say("Przechodzę do następnego posła…");
      link.click();
      return;
    }
    send({ type: "sejm-staff-finish" }).then(async (next) => {
      render(next);
      await saveCsv();
      say("Koniec listy posłów. CSV zapisany.");
    });
  }

  async function walk() {
    if (walking) return;
    walking = true;
    try {
      if (view.done) {
        say("Ten poseł jest już zebrany, idę dalej.");
        await pause(SKIP_PAUSE);
        if (await running()) nextPage();
        return;
      }
      const list = await readList();
      if (list.fatal) return await blocked(list.fatal);
      const meta = {
        nr,
        name: text("#title_content h1") || text("h1"),
        club: text('a[id$=":klub"]'),
        district: text("#okreg"),
        url: location.href,
      };
      const next = await send({
        type: "sejm-staff-list",
        mp: { ...meta, ...list },
      });
      if (!next) return;
      render(next);
      if (list.error && next.failStreak >= MAX_FAILURES) {
        return await blocked(
          `Wykaz nie wczytał się u ${MAX_FAILURES} posłów z rzędu.`,
        );
      }
      if (list.error)
        say(`${meta.name}: wykaz się nie wczytał, idę dalej.`, true);
      else say(`${meta.name}: ${people(list.rows.length)} w wykazie.`);
      // The worker picks the forms: all of them, or wanted people's only.
      const forms = list.error ? [] : next.pending;
      for (const [index, form] of forms.entries()) {
        await pause(FORM_PAUSE);
        if (!(await running())) return say("Zatrzymane.");
        say(`Pobieram ${form.file} (${index + 1} z ${forms.length})`);
        const result = await send({ type: "sejm-staff-form", url: form.pdf });
        render(result);
        if (result?.refused) {
          return await blocked(`${form.file}: ${result.error}.`);
        }
        if (!result?.ok)
          say(`Nie pobrałem ${form.file}: ${result?.error || "?"}`, true);
      }
      await pause(PAGE_PAUSE);
      if (await running()) nextPage();
      else say("Zatrzymane.");
    } finally {
      walking = false;
    }
  }

  /** The site refused a page: the worker brings this tab back to it later. */
  async function blocked(reason) {
    const next = await send({ type: "sejm-staff-blocked", url: location.href });
    render(next);
    if (next?.running && next.waitUntil) {
      say(
        `${reason} Serwer chyba odmawia, wracam o ${clock(next.waitUntil)}.`,
        true,
      );
    } else {
      say(`${reason} Serwer odmawia od godzin, zatrzymane.`, true);
    }
  }

  async function saveCsv() {
    const result = await send({ type: "sejm-staff-csv" });
    if (!result?.csv)
      return say(`Nie zapisałem CSV: ${result?.error || "?"}`, true);
    const url = URL.createObjectURL(
      new Blob(["\ufeff" + result.csv], { type: "text/csv" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "wspolpracownicy.csv";
    root.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  root.addEventListener("click", async (event) => {
    const act = event.target.closest("button")?.dataset.act;
    if (act === "toggle") {
      if (fetching) return;
      const next = await send({
        type: "sejm-staff-control",
        action: view?.running && view.here ? "stop" : "start",
      });
      render(next);
      if (next?.running) walk();
      else say("Zatrzymane.");
    } else if (act === "wanted" || act === "all") {
      if (fetching !== act) return await fetchForms(act);
      stopping = true;
      say("Przerywam…");
    } else if (act === "csv") {
      await saveCsv();
    } else if (act === "clear") {
      if (
        !confirm(
          "Usunąć zebrane wykazy z rozszerzenia? Pobrane pliki zostaną na dysku.",
        )
      )
        return;
      render(await send({ type: "sejm-staff-control", action: "clear" }));
      say("Wyczyszczone.");
    }
  });
  root.addEventListener("change", async (event) => {
    if (event.target.dataset.act !== "pdfs") return;
    render(
      await send({
        type: "sejm-staff-control",
        action: "pdfs",
        value: event.target.checked,
      }),
    );
  });

  send({ type: "sejm-staff-state" }).then((next) => {
    render(next);
    if (!next?.running) return;
    if (!next.here) return say("Zbieranie trwa w innej karcie.");
    if (next.waitUntil) {
      return say(`Serwer odmawiał, wracam o ${clock(next.waitUntil)}.`, true);
    }
    walk();
  });
})();
