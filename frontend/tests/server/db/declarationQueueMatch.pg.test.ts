import { describe, expect, it } from "vitest";
import { waitsForAdmin } from "~~/server/utils/declarationDecisions";
import { DECLARATION_ACTOR } from "~~/shared/declarations";
import {
  adminDecides,
  BORN,
  confirmedFromStore,
  declarationQueueSuite,
  drain,
  extract,
  iso,
  kowalska,
  LATER,
  matchAndDrain,
  matchPages,
  NOON,
  person,
  put,
  queued,
  read,
  revision,
  state,
  world,
} from "./declarationQueueWorld";

declarationQueueSuite(
  "declarations, a settled reading and the queue: comparing a reading with its pages",
  "declaration_queue_match",
  () => {
    describe("matchPages", () => {
      it("queues a draft born on the day readers agreed on", async () => {
        kowalska();

        const result = await matchPages("kowalska-crop", NOON);

        expect(result).toMatchObject({
          pageMatch: "same",
          outcomes: { kowalska: "queued" },
          changed: true,
        });
        expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
          pageMatch: "same",
          pageOutcomes: { kowalska: "queued" },
          // Nothing left for a later comparison to find.
          pageRecheck: false,
        });
        expect(read("declarationPublications/kowalska")).toMatchObject({
          personId: "kowalska",
          status: "queued",
          reason: null,
          extractIds: ["kowalska-crop"],
          declarations: [
            {
              url: "https://bip.strzelin.pl/download/kowalska-crop",
              year: 2023,
              unit: "Strzelin (gmina miejsko-wiejska)",
              office: "Rada gminy",
            },
          ],
        });
        // The page is not touched until a pass publishes it.
        expect(read("nodes/kowalska")!.published).toBe(false);
      });

      it("changes nothing when it runs again", async () => {
        kowalska();
        await matchPages("kowalska-crop", NOON);
        const before = state();
        const counted = world.writes;

        const again = await matchPages(
          "kowalska-crop",
          new Date("2026-10-30T12:00:00Z"),
        );

        expect(again.changed).toBe(false);
        expect(world.writes).toBe(counted);
        expect(state()).toBe(before);
      });

      it("records a page without a birth date and does nothing else", async () => {
        kowalska();
        put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: "" });

        const result = await matchPages("kowalska-crop", NOON);

        expect(result).toMatchObject({
          pageMatch: "no_date",
          outcomes: { kowalska: "no_date" },
        });
        expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
          pageRecheck: true,
        });
        expect(read("declarationPublications/kowalska")).toBeUndefined();
        expect(read(`notes/kowalska_${DECLARATION_ACTOR}`)).toBeUndefined();
      });

      it("flags another birth date with one note, however often it runs", async () => {
        kowalska();
        put("nodes/kowalska", {
          ...read("nodes/kowalska")!,
          birthDate: "1980-01-02",
        });

        const result = await matchPages("kowalska-crop", NOON);
        await matchPages("kowalska-crop", NOON);

        expect(result.pageMatch).toBe("different");
        const note = read(`notes/kowalska_${DECLARATION_ACTOR}`)!;
        expect(note).toMatchObject({
          userUid: DECLARATION_ACTOR,
          nodeId: "kowalska",
        });
        const entries = note.sources as Data[];
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
          kind: "change_request",
          url: "https://bip.strzelin.pl/download/kowalska-crop",
          declarationExtractId: "kowalska-crop",
        });
        const text = entries[0]!.note as string;
        expect(text).toContain("Strzelin (gmina miejsko-wiejska)");
        expect(text).toContain("za 2023 r.");
        expect(text).toContain("strona 2 pliku");
        expect(text).toContain("Nic nie zostało zmienione ani odpięte");
        // Neither date, and hyphens only: no en or em dash.
        expect(text).not.toMatch(/1979|1980|[\u2013\u2014]/);
        // Nothing detached, nothing queued.
        expect(read("declarationPublications/kowalska")).toBeUndefined();
        expect(read("edges/kowalska-run")!.source).toBe("kowalska");
      });

      it("links the declaration on a page that is public already", async () => {
        kowalska();
        put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });

        const result = await matchPages("kowalska-crop", NOON);

        expect(result.outcomes).toEqual({ kowalska: "confirmed" });
        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "confirmed",
          declarations: [{ year: 2023, office: "Rada gminy" }],
        });
      });

      it("holds both pages when two of them are born that day", async () => {
        kowalska();
        person("kowalska-2");
        extract("kowalska-crop", { personIds: ["kowalska", "kowalska-2"] });

        const result = await matchPages("kowalska-crop", NOON);

        expect(result.outcomes).toEqual({
          kowalska: "held",
          "kowalska-2": "held",
        });
        for (const id of ["kowalska", "kowalska-2"]) {
          expect(read(`declarationPublications/${id}`)).toMatchObject({
            status: "held",
            reason: "two_pages",
            // Stamped as waiting, or the admin list of held pages, ordered by
            // it, would leave them out.
            queuedAt: iso(NOON),
            heldAt: iso(NOON),
          });
        }
        expect((await drain()).published).toEqual([]);
      });

      it("compares a merged page as the page it went into", async () => {
        kowalska();
        put("nodes/old", {
          type: "person",
          deleted: true,
          merged_into: "kowalska",
        });
        extract("kowalska-crop", { personIds: ["old"] });

        const result = await matchPages("kowalska-crop", NOON);

        expect(result.outcomes).toEqual({ kowalska: "queued" });
      });

      it("compares nothing for a reading that is a year alone", async () => {
        kowalska();
        extract("kowalska-crop", {
          agreed: { value: "1979", kind: "year", by: "readers" },
        });

        const result = await matchPages("kowalska-crop", NOON);

        expect(result).toEqual({
          extractId: "kowalska-crop",
          pageMatch: null,
          outcomes: {},
          changed: false,
        });
        expect(world.writes).toBe(0);
      });

      it("never writes the page's birth date onto the publication record", async () => {
        await queued();
        await drain();
        expect(
          JSON.stringify(read("declarationPublications/kowalska")),
        ).not.toMatch(/1979/);
      });
    });

    // The admin chose the date on /admin/oswiadczenia with the pages' dates a
    // click away, so it confirms nothing: until decided otherwise, it holds the
    // page and publishes nobody.
    describe("a date an admin settled", () => {
      function settledByAdmin(id: string) {
        extract(id, { status: "disputed", agreed: null });
        adminDecides(id, BORN);
      }

      it("holds a draft born that day for somebody to publish by hand", async () => {
        kowalska();
        settledByAdmin("kowalska-crop");

        const { matched, drain: pass } = await matchAndDrain(
          ["kowalska-crop"],
          NOON,
          3,
        );

        expect(matched).toMatchObject([
          { pageMatch: "same", outcomes: { kowalska: "held" } },
        ]);
        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "held",
          reason: "admin_decision",
          extractIds: ["kowalska-crop"],
          queuedAt: iso(NOON),
          heldAt: iso(NOON),
        });
        expect(pass.published).toEqual([]);
        expect(read("nodes/kowalska")!.published).toBe(false);
      });

      it("never confirms a page that is public already, nor holds it", async () => {
        kowalska();
        put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
        settledByAdmin("kowalska-crop");

        const result = await matchPages("kowalska-crop", NOON);

        expect(result.outcomes).toEqual({ kowalska: "held" });
        expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
          pageMatch: "same",
          pageOutcomes: { kowalska: "held" },
          pageRecheck: false,
        });
        expect(read("declarationPublications/kowalska")).toBeUndefined();
        const before = state();
        await matchPages("kowalska-crop", LATER);
        expect(state()).toBe(before);
      });

      it("still holds a draft that a public page shares the date with", async () => {
        kowalska();
        put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
        person("kowalska-2");
        settledByAdmin("kowalska-crop");
        put("declarationExtracts/kowalska-crop", {
          ...read("declarationExtracts/kowalska-crop")!,
          personIds: ["kowalska", "kowalska-2"],
        });

        const result = await matchPages("kowalska-crop", NOON);

        expect(result.outcomes).toEqual({
          kowalska: "held",
          "kowalska-2": "held",
        });
        expect(read("declarationPublications/kowalska")).toBeUndefined();
        expect(read("declarationPublications/kowalska-2")).toMatchObject({
          status: "held",
          reason: "admin_decision",
        });
      });

      it("joins no record that readers made, and the pass publishes her on theirs alone", async () => {
        await queued();
        const before = read("declarationPublications/kowalska");
        settledByAdmin("kowalska-2022");

        const result = await matchPages("kowalska-2022", NOON);

        expect(result.outcomes).toEqual({ kowalska: "held" });
        expect(read("declarationPublications/kowalska")).toEqual(before);
        expect((await drain()).published).toEqual(["kowalska"]);
        expect(read("declarationPublications/kowalska")).toMatchObject({
          extractIds: ["kowalska-crop"],
          declarations: [
            { url: "https://bip.strzelin.pl/download/kowalska-crop" },
          ],
        });
      });

      it("gives way to readers who match the page later, without the admin's crop", async () => {
        kowalska();
        settledByAdmin("kowalska-crop");
        await matchPages("kowalska-crop", NOON);
        extract("kowalska-2024", { declarationYear: 2024 });

        const result = await matchPages("kowalska-2024", LATER);

        expect(result.outcomes).toEqual({ kowalska: "queued" });
        const record = read("declarationPublications/kowalska")!;
        expect(record).toMatchObject({
          status: "queued",
          reason: null,
          extractIds: ["kowalska-2024"],
          declarations: [
            {
              url: "https://bip.strzelin.pl/download/kowalska-2024",
              year: 2024,
            },
          ],
          queuedAt: iso(LATER),
        });
        expect((record.declarations as unknown[]).length).toBe(1);
        expect((await drain(3, LATER)).published).toEqual(["kowalska"]);
      });

      it("publishes nobody on a crop an admin corrected to the page's new date", async () => {
        await queued();
        const moved = {
          type: "person",
          name: "Anna Kowalska",
          birthDate: "1980-01-02",
        };
        put("nodes/kowalska", { ...moved, published: false });
        put("revisions/rev-kowalska-2", {
          ...revision("kowalska", "nodes", moved),
          update_time: "2026-10-20T02:00:00.000Z",
        });
        await matchPages("kowalska-crop", NOON);
        adminDecides("kowalska-crop", "1980-01-02");
        await matchPages("kowalska-crop", NOON);

        const pass = await drain();

        expect(pass.published).toEqual([]);
        expect(pass.held).toEqual([
          { personId: "kowalska", reason: "no_longer_matches" },
        ]);
        expect(read("nodes/kowalska")!.published).toBe(false);
      });

      it("flags a page born on another day as any reading does", async () => {
        kowalska();
        put("nodes/kowalska", {
          ...read("nodes/kowalska")!,
          birthDate: "1980-01-02",
        });
        settledByAdmin("kowalska-crop");

        const result = await matchPages("kowalska-crop", NOON);

        expect(result.pageMatch).toBe("different");
        const note = read(`notes/kowalska_${DECLARATION_ACTOR}`)!;
        expect(note.sources).toMatchObject([
          { declarationExtractId: "kowalska-crop" },
        ]);
        expect(read("declarationPublications/kowalska")).toBeUndefined();
        expect(waitsForAdmin(read("declarationExtracts/kowalska-crop"))).toBe(
          true,
        );
      });
    });

    // What /api/nodes/<id>/declarations lists on a public page: the record keeps
    // what matched when it was written, and the crops are read again for it.
    describe("confirmedDeclarations", () => {
      const LINK = "https://bip.strzelin.pl/download/kowalska-crop";
      const shown = () =>
        confirmedFromStore(
          read("declarationPublications/kowalska"),
          read("nodes/kowalska")!,
        );

      /** Her page public, confirmed by her crop; the crop also names a
       * namesake's page with no date, so it is compared again later. */
      async function confirmedWithNamesake() {
        kowalska();
        put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
        put("nodes/namesake", {
          type: "person",
          name: "Anna Kowalska",
          published: false,
        });
        extract("kowalska-crop", { personIds: ["kowalska", "namesake"] });
        await matchPages("kowalska-crop", NOON);
        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "confirmed",
          extractIds: ["kowalska-crop"],
        });
      }

      /** A reviewer corrects her date; the next comparison finds the crop
       * contradicted, and it waits for an admin. */
      async function dateCorrected() {
        put("nodes/kowalska", {
          ...read("nodes/kowalska")!,
          birthDate: "1980-01-02",
        });
        await matchPages("kowalska-crop", LATER);
        expect(waitsForAdmin(read("declarationExtracts/kowalska-crop"))).toBe(
          true,
        );
      }

      it("lists each declaration whose crop confirms the page's date, a file once", async () => {
        await confirmedWithNamesake();
        // A second page of the same file, and her declaration of another year.
        extract("kowalska-crop-p2", { url: LINK, page: 2 });
        extract("kowalska-2024", { declarationYear: 2024 });
        await matchPages("kowalska-crop-p2", NOON);
        await matchPages("kowalska-2024", NOON);

        expect(await shown()).toEqual([
          {
            url: LINK,
            year: 2023,
            unit: "Strzelin (gmina miejsko-wiejska)",
            office: "Rada gminy",
          },
          {
            url: "https://bip.strzelin.pl/download/kowalska-2024",
            year: 2024,
            unit: "Strzelin (gmina miejsko-wiejska)",
            office: "Rada gminy",
          },
        ]);
      });

      it("lists nothing once the page's date is corrected, and lists it again with the date", async () => {
        await confirmedWithNamesake();

        await dateCorrected();
        expect(await shown()).toEqual([]);

        put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: BORN });
        expect(await shown()).toMatchObject([{ url: LINK }]);
      });

      it("lists nothing for a crop an admin withdrew, though the record still names it", async () => {
        await confirmedWithNamesake();
        await dateCorrected();
        // The correction is undone before the admin takes the crop back, so the
        // dates agree again and only the withdrawal can keep the crop off.
        put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: BORN });
        adminDecides("kowalska-crop", null);

        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "confirmed",
          extractIds: ["kowalska-crop"],
        });
        expect(await shown()).toEqual([]);
      });

      it("lists a crop an admin settled again on the page's new date", async () => {
        await confirmedWithNamesake();
        await dateCorrected();
        adminDecides("kowalska-crop", "1980-01-02");
        await matchPages("kowalska-crop", LATER);

        // The crop and the page agree now, on the admin's date: the page shows
        // the declaration (decision on 2026-11-18), and the record readers made
        // is left as it was.
        expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
          agreed: { value: "1980-01-02", by: "admin" },
          pageMatch: "same",
        });
        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "confirmed",
        });
        expect(await shown()).toMatchObject([{ url: LINK }]);
      });

      it("lists nothing on a page without a birth date", async () => {
        await confirmedWithNamesake();
        put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: "" });

        expect(await shown()).toEqual([]);
      });
    });
  },
);
