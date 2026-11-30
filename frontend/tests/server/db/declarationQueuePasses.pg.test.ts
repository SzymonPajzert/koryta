import { describe, expect, it, vi } from "vitest";
import {
  inPeopleImportWindow,
  STUCK_PUBLISHING_MS,
} from "~~/server/utils/declarationRules";
import { DECLARATION_ACTOR, publishLimitOf } from "~~/shared/declarations";
import {
  ADMIN,
  adminDecides,
  BORN,
  candidacy,
  DAY,
  declarationQueueSuite,
  drain,
  extract,
  iso,
  kowalska,
  LONG_AGO,
  matchAndDrain,
  matchPages,
  NOON,
  pagePublications,
  person,
  press,
  publishPage,
  put,
  queued,
  read,
  readingsOfAnotherDay,
  requeueCrops,
  state,
  UNIT,
  upHere,
  world,
} from "./declarationQueueWorld";

declarationQueueSuite(
  "declarations, a settled reading and the queue: passes, limits and presses",
  "declaration_queue_passes",
  () => {
    describe("the daily limit", () => {
      it("publishes oldest first and stops at the limit", async () => {
        await queued("kowalska");
        await queued("nowak");
        // Queued first, so published first.
        put("declarationPublications/nowak", {
          ...read("declarationPublications/nowak")!,
          queuedAt: iso(new Date("2026-10-28T12:00:00Z")),
        });

        const result = await drain(1);

        expect(result).toMatchObject({
          published: ["nowak"],
          capReached: true,
        });
        expect(read("declarationPublications/kowalska")!.status).toBe("queued");
        expect(read("nodes/kowalska")!.published).toBe(false);
        expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
          count: 1,
        });

        // The next day has slots again.
        const tomorrow = await drain(1, new Date("2026-10-30T12:00:00Z"));
        expect(tomorrow.published).toEqual(["kowalska"]);
      });

      it("publishes nothing at a limit of 0", async () => {
        await queued();
        const before = state();

        const result = await drain(0);

        expect(result).toMatchObject({ skipped: "off", published: [] });
        expect(state()).toBe(before);
      });

      it("gives a held page's slot to the next one in line", async () => {
        await queued("kowalska");
        await queued("nowak");
        put("nodes/kowalska", {
          ...read("nodes/kowalska")!,
          needs_split: { reason: "dwie osoby", at: "", user: "admin" },
        });
        put("declarationPublications/kowalska", {
          ...read("declarationPublications/kowalska")!,
          queuedAt: iso(new Date("2026-10-28T12:00:00Z")),
        });

        const result = await drain(1);

        expect(result.held).toEqual([
          { personId: "kowalska", reason: "needs_split" },
        ]);
        expect(result.published).toEqual(["nowak"]);
        expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
          count: 1,
        });
      });

      it("publishes nothing while a people import is running", async () => {
        await queued();
        world.peopleImport = "running";
        const before = state();

        const result = await drain();

        expect(result).toMatchObject({ skipped: "import", published: [] });
        expect(state()).toBe(before);
      });

      it("publishes nothing when it cannot tell whether one is running", async () => {
        await queued();
        world.peopleImport = "unknown";
        vi.spyOn(console, "error").mockImplementationOnce(() => {});

        const result = await drain();

        expect(result).toMatchObject({ skipped: "import", published: [] });
        expect(read("nodes/kowalska")!.published).toBe(false);
      });

      it("publishes nothing while the people import may be running", async () => {
        await queued();
        const before = state();

        // 01:00 and 06:59 in Warsaw are in the window.
        for (const now of ["2026-10-29T00:00:00Z", "2026-10-29T05:59:00Z"]) {
          const result = await drain(3, new Date(now));
          expect(result.skipped).toBe("night");
        }
        expect(state()).toBe(before);

        // 07:00 is not.
        const morning = await drain(3, new Date("2026-10-29T06:00:00Z"));
        expect(morning.published).toEqual(["kowalska"]);
      });
    });

    describe("a pass that was cut short", () => {
      /** Claimed at `claimedAt` by a pass that never finished, its slot taken. */
      async function stuck(claimedAt: Date) {
        await queued();
        put("declarationPublications/kowalska", {
          ...read("declarationPublications/kowalska")!,
          status: "publishing",
          claimedAt: iso(claimedAt),
          day: DAY,
        });
        put(`declarationPublishLimits/${DAY}`, { day: DAY, count: 1 });
      }

      it("is taken up again under the slot it holds", async () => {
        await stuck(new Date(NOON.getTime() - STUCK_PUBLISHING_MS - 60_000));

        const result = await drain(1);

        expect(result.published).toEqual(["kowalska"]);
        expect(read("declarationPublications/kowalska")!.status).toBe(
          "published",
        );
        expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
          count: 1,
        });
      });

      it("is left alone while it may still be running", async () => {
        await stuck(new Date(NOON.getTime() - 5 * 60_000));

        const result = await drain(3);

        expect(result.published).toEqual([]);
        expect(read("declarationPublications/kowalska")!.status).toBe(
          "publishing",
        );
      });

      it("finishes the relations of a page it had put up already", async () => {
        await stuck(new Date(NOON.getTime() - STUCK_PUBLISHING_MS - 60_000));
        put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
        put("audit/ours", {
          action: "publish",
          collection: "nodes",
          target_id: "kowalska",
          user: DECLARATION_ACTOR,
          at: "2026-10-29T11:40:00.000Z",
        });

        const result = await drain(1);

        expect(result.published).toEqual(["kowalska"]);
        expect(read("edges/kowalska-run")!.published).toBe(true);
        expect(read("edges/kowalska-job")!.published).toBe(true);
      });

      it("leaves off a candidacy that stands in two places since the page went up", async () => {
        await stuck(LONG_AGO);
        upHere();
        candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });

        const result = await drain(1);

        expect(result.published).toEqual(["kowalska"]);
        expect(read("edges/kowalska-run")!.published).toBe(false);
        expect(read("edges/kowalska-job")!.published).toBe(true);
        expect(read("declarationPublications/kowalska")).toMatchObject({
          edges: {
            published: ["kowalska-job"],
            held: [{ id: "kowalska-run", reason: "two_places" }],
          },
        });
      });

      it("keeps the slot of a page it put up that was marked as two people since", async () => {
        await stuck(LONG_AGO);
        upHere();
        put("nodes/kowalska", {
          ...read("nodes/kowalska")!,
          needs_split: { reason: "dwie osoby", at: "", user: "admin" },
        });
        await queued("nowak");

        const result = await drain(1);

        // The page is up, so it went up under the day's one slot; nothing more
        // goes up with it, and the next page waits for tomorrow.
        expect(result).toMatchObject({
          published: ["kowalska"],
          held: [],
          capReached: true,
        });
        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "published",
          edges: {
            published: [],
            held: [
              { id: "kowalska-run", reason: "needs_split" },
              { id: "kowalska-job", reason: "needs_split" },
            ],
          },
        });
        expect(read("edges/kowalska-run")!.published).toBe(false);
        expect(read("declarationPublications/nowak")!.status).toBe("queued");
        expect(read("nodes/nowak")!.published).toBe(false);
        expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
          count: 1,
        });
      });

      it("finishes a page it put up even at a limit of 0", async () => {
        await stuck(LONG_AGO);
        upHere();

        const result = await drain(0);

        expect(result).toMatchObject({
          skipped: "off",
          published: ["kowalska"],
        });
        expect(read("edges/kowalska-run")!.published).toBe(true);
        expect(read("edges/kowalska-job")!.published).toBe(true);
        expect(read("declarationPublications/kowalska")!.status).toBe(
          "published",
        );
      });

      it("leaves one it had not put up yet at a limit of 0", async () => {
        await stuck(LONG_AGO);
        const before = state();

        const result = await drain(0);

        expect(result).toMatchObject({ skipped: "off", published: [] });
        expect(state()).toBe(before);
      });

      it("gives no slot back once another pass has taken the page up", async () => {
        await stuck(LONG_AGO);
        put("nodes/kowalska", {
          ...read("nodes/kowalska")!,
          needs_split: { reason: "dwie osoby", at: "", user: "admin" },
        });
        // As this pass takes the page up, a second one takes it up again.
        await world.sql`INSERT INTO test_flags VALUES ('second_pass', ${iso(
          new Date(NOON.getTime() + 1_000),
        )})`;

        const result = await drain(1);

        expect(result.held).toEqual([
          { personId: "kowalska", reason: "needs_split" },
        ]);
        // The second pass's to finish: its record and its slot stay as they are.
        expect(read("declarationPublications/kowalska")!.status).toBe(
          "publishing",
        );
        expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
          count: 1,
        });
      });

      it("holds a page a second page with its date came to in the meantime", async () => {
        await stuck(LONG_AGO);
        person("kowalska-2");
        extract("crop-b", { personIds: ["kowalska", "kowalska-2"] });
        await matchPages("crop-b", NOON);
        // Left for the pass that holds the slot, to hold the page and give the
        // slot back.
        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "publishing",
          reason: "two_pages",
        });
        expect(read("declarationPublications/kowalska-2")).toMatchObject({
          status: "held",
          reason: "two_pages",
        });

        const result = await drain(1);

        expect(result.held).toEqual([
          { personId: "kowalska", reason: "two_pages" },
        ]);
        expect(read("nodes/kowalska")!.published).toBe(false);
        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "held",
          reason: "two_pages",
        });
        expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
          count: 0,
        });
      });

      it("leaves off a candidacy a reviewer rejected after the page went up", async () => {
        await stuck(new Date(NOON.getTime() - STUCK_PUBLISHING_MS - 60_000));
        put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
        put("audit/ours", {
          action: "publish",
          collection: "nodes",
          target_id: "kowalska",
          user: DECLARATION_ACTOR,
          at: "2026-10-29T11:40:00.000Z",
        });
        put("revisions/rev-kowalska-run", {
          ...read("revisions/rev-kowalska-run")!,
          status: "rejected",
        });

        const result = await drain(1);

        expect(result.published).toEqual(["kowalska"]);
        expect(read("edges/kowalska-run")!.published).toBe(false);
        expect(read("revisions/rev-kowalska-run")!.status).toBe("rejected");
        expect(read("edges/kowalska-job")!.published).toBe(true);
        expect(read("declarationPublications/kowalska")).toMatchObject({
          edges: {
            published: ["kowalska-job"],
            held: [{ id: "kowalska-run", reason: "rejected" }],
          },
        });
      });
    });

    // The overview's button publishes past the automatic limit, also while the
    // automatic publication is off: publishing from the queue is an admin's
    // decision. Through the same checks, outside the import's way, and in none
    // of the automation's places of the day.
    describe("an admin's press of „Opublikuj z kolejki”", () => {
      const needsSplit = (id: string) =>
        put(`nodes/${id}`, {
          ...read(`nodes/${id}`)!,
          needs_split: { reason: "dwie osoby", at: "", user: "admin" },
        });

      it("publishes the queue at a limit of 0, in the admin's name and in no place of the day", async () => {
        await queued();

        const result = await press(0);

        expect(result).toMatchObject({
          skipped: null,
          published: ["kowalska"],
          held: [],
          capReached: false,
          waiting: 0,
        });
        expect(read("nodes/kowalska")!.published).toBe(true);
        expect(read("edges/kowalska-run")!.published).toBe(true);
        expect(read("edges/kowalska-job")!.published).toBe(true);
        const record = read("declarationPublications/kowalska")!;
        expect(record).toMatchObject({
          status: "published",
          pressedBy: ADMIN,
          // So her page never says the site published it on its own.
          autoPublished: false,
        });
        // No place of the day was taken: none is counted, none is named.
        expect(record.day).toBeUndefined();
        expect(read(`declarationPublishLimits/${DAY}`)).toBeUndefined();
        // The checks and the writes are still the automation's, which is what a
        // later pass recognises as its own to finish or put back. The admin is
        // named beside it: the activity counts the publication as theirs.
        expect(pagePublications()).toEqual([
          { user: DECLARATION_ACTOR, pressedBy: ADMIN },
        ]);
      });

      it("goes past a limit already reached and leaves the automation's count as it was", async () => {
        await queued("kowalska");
        await queued("nowak");
        put(`declarationPublishLimits/${DAY}`, { day: DAY, count: 2 });
        expect(await drain(2)).toMatchObject({
          published: [],
          capReached: true,
        });

        const result = await press(2);

        expect(result).toMatchObject({
          published: ["kowalska", "nowak"],
          capReached: false,
          waiting: 0,
        });
        expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
          count: 2,
        });
      });

      it("publishes nobody inside the people import's night window", async () => {
        await queued();
        const before = state();

        for (const now of ["2026-10-29T00:00:00Z", "2026-10-29T05:59:00Z"]) {
          expect(await press(0, new Date(now))).toMatchObject({
            skipped: "night",
            published: [],
            waiting: 1,
          });
        }
        expect(state()).toBe(before);
      });

      it("publishes nobody while a people import runs, or when it cannot tell", async () => {
        await queued();
        const before = state();

        world.peopleImport = "running";
        expect(await press()).toMatchObject({
          skipped: "import",
          published: [],
          waiting: 1,
        });

        world.peopleImport = "unknown";
        vi.spyOn(console, "error").mockImplementationOnce(() => {});
        expect(await press()).toMatchObject({
          skipped: "import",
          published: [],
        });
        expect(state()).toBe(before);
      });

      it("holds a page a check stops, and has no place of the day to give back", async () => {
        await queued("kowalska");
        await queued("nowak");
        needsSplit("kowalska");
        // The automation's one place today, taken by a page of its own.
        put(`declarationPublishLimits/${DAY}`, { day: DAY, count: 1 });

        const result = await press(1);

        expect(result.held).toEqual([
          { personId: "kowalska", reason: "needs_split" },
        ]);
        expect(result.published).toEqual(["nowak"]);
        expect(read("nodes/kowalska")!.published).toBe(false);
        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "held",
          reason: "needs_split",
          pressedBy: ADMIN,
        });
        expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
          count: 1,
        });
      });

      it("takes up only the queue: a held page stays for somebody to decide", async () => {
        kowalska();
        person("kowalska-2");
        extract("kowalska-crop", { personIds: ["kowalska", "kowalska-2"] });
        await matchPages("kowalska-crop", NOON);
        const before = state();

        expect(await press()).toMatchObject({
          published: [],
          held: [],
          waiting: 0,
        });
        expect(state()).toBe(before);
      });

      it("takes up a batch at most, and says how many still wait", async () => {
        for (const id of ["a", "b", "c"]) await queued(id);

        const result = await press(0, NOON, { maxPages: 2 });

        expect(result).toMatchObject({ published: ["a", "b"], waiting: 1 });
        expect(read("declarationPublications/c")!.status).toBe("queued");
      });

      describe("cut short", () => {
        /** Her page taken up by a press whose request died. */
        async function pressedAndStuck() {
          await queued();
          put("declarationPublications/kowalska", {
            ...read("declarationPublications/kowalska")!,
            status: "publishing",
            claimedAt: iso(LONG_AGO),
            pressedBy: ADMIN,
          });
          // The automation's one place today is another page's.
          put(`declarationPublishLimits/${DAY}`, { day: DAY, count: 1 });
        }

        it("is finished as the admin's by the automation's next pass, in no place", async () => {
          await pressedAndStuck();

          const result = await drain(1);

          expect(result.published).toEqual(["kowalska"]);
          const record = read("declarationPublications/kowalska")!;
          expect(record).toMatchObject({
            status: "published",
            pressedBy: ADMIN,
            autoPublished: false,
          });
          expect(record.day).toBeUndefined();
          expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
            count: 1,
          });
          expect(pagePublications()).toEqual([
            { user: DECLARATION_ACTOR, pressedBy: ADMIN },
          ]);
        });

        it("gives no place back when it is held on the second try", async () => {
          await pressedAndStuck();
          needsSplit("kowalska");

          const result = await drain(1);

          expect(result.held).toEqual([
            { personId: "kowalska", reason: "needs_split" },
          ]);
          expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
            count: 1,
          });
        });
      });

      it("is forgotten when the automation itself claims a page queued again", async () => {
        await queued();
        // Pressed for once and found public by then; a draft again since, and
        // queued anew with the press still on its record.
        put("declarationPublications/kowalska", {
          ...read("declarationPublications/kowalska")!,
          pressedBy: ADMIN,
        });

        expect((await drain(3)).published).toEqual(["kowalska"]);

        const record = read("declarationPublications/kowalska")!;
        expect(record).toMatchObject({ autoPublished: true, day: DAY });
        expect(record.pressedBy).toBeUndefined();
        expect(pagePublications()).toEqual([
          { user: DECLARATION_ACTOR, pressedBy: undefined },
        ]);
      });

      it("forgets the place of the day an earlier claim left on a page queued again", async () => {
        await queued();
        put("declarationPublications/kowalska", {
          ...read("declarationPublications/kowalska")!,
          day: "2026-10-20",
        });

        expect((await press()).published).toEqual(["kowalska"]);

        expect(read("declarationPublications/kowalska")!.day).toBeUndefined();
      });
    });

    describe("the readers' queue after a reading", () => {
      /** Another declaration of hers, cut and waiting for readers. */
      function open(id: string, fields: Data = {}) {
        put(`declarationExtracts/${id}`, {
          status: "open",
          priority: 0,
          answerCount: 0,
          rand: 0.5,
          personIds: ["kowalska"],
          units: [UNIT],
          ...fields,
        });
      }
      const priorityOf = (id: string) =>
        read(`declarationExtracts/${id}`)?.priority;

      it("sends her other crops to the last tier once a reading reaches her, and leaves another person's", async () => {
        kowalska();
        open("hers-2022");
        open("hers-2021", {
          priority: 0.5,
          machine: { birthDate: "1981-02-03" },
        });
        // A council's file that names Jan Nowak too, who has no reading yet and
        // no paid post on his draft.
        person("nowak", {}, { name: "Jan Nowak" });
        open("theirs", { personIds: ["kowalska", "nowak"] });

        await matchAndDrain(["kowalska-crop"], NOON, 0);

        expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
          pageMatch: "same",
        });
        expect(priorityOf("hers-2022")).toBe(4);
        expect(priorityOf("hers-2021")).toBe(4);
        expect(priorityOf("theirs")).toBe(2);

        // Nothing left to move.
        const before = world.writes;
        expect(await requeueCrops(["kowalska", "nowak"])).toBe(0);
        expect(world.writes).toBe(before);
      });

      it("sends a crop of two people last once both have a reading", async () => {
        kowalska();
        person("nowak", {}, { name: "Jan Nowak" });
        // His own declaration, read and compared some time ago.
        extract("nowak-crop", {
          personIds: ["nowak"],
          pageMatch: "same",
          pageOutcomes: { nowak: "queued" },
        });
        open("theirs", { personIds: ["kowalska", "nowak"] });

        await matchAndDrain(["kowalska-crop"], NOON, 0);

        expect(priorityOf("theirs")).toBe(4);
      });

      it("counts a reading of another day as reaching her too", async () => {
        kowalska();
        extract("kowalska-crop", {
          agreed: {
            value: "1980-01-01",
            kind: "date",
            by: "readers",
            readers: 2,
          },
        });
        open("hers-2022");

        await matchAndDrain(["kowalska-crop"], NOON, 0);

        expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
          pageMatch: "different",
        });
        expect(priorityOf("hers-2022")).toBe(4);
      });

      it("never fails what moved it", async () => {
        kowalska();
        open("hers-2022");
        await world.sql`INSERT INTO test_flags VALUES ('queue_down', NULL)`;
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});

        await expect(
          matchAndDrain(["kowalska-crop"], NOON, 0),
        ).resolves.toMatchObject({ matched: [{ pageMatch: "same" }] });
        expect(priorityOf("hers-2022")).toBe(0);
        expect(spy).toHaveBeenCalled();
        spy.mockRestore();
      });
    });

    describe("what an admin does about a held page", () => {
      const record = (id = "kowalska") =>
        read(`declarationPublications/${id}`)!;
      /** Her page, held because another of her declarations reads another day. */
      async function heldForAnotherReading() {
        await queued();
        extract("kowalska-crop-2", {
          agreed: { value: "1981-02-03", kind: "date", by: "readers" },
          declarationYear: 2022,
        });
        await matchPages("kowalska-crop-2", NOON);
        await drain();
        expect(record()).toMatchObject({
          status: "held",
          reason: "conflicting_reading",
        });
      }

      describe("readingsOfAnotherDay", () => {
        it("is what the page was held for: a crop named on it, or flagged on it", async () => {
          await heldForAnotherReading();
          // Flagged on her page, and no longer naming it.
          extract("flagged", {
            agreed: { value: "1990-01-01", kind: "date", by: "readers" },
            personIds: ["nowak"],
          });
          put(`notes/kowalska_${DECLARATION_ACTOR}`, {
            sources: [{ declarationExtractId: "flagged" }],
          });

          const crops = await readingsOfAnotherDay("kowalska", BORN);

          expect(crops.map((crop) => crop.id).sort()).toEqual([
            "flagged",
            "kowalska-crop-2",
          ]);
        });

        it("leaves out a crop with the page's date, and one no longer settled", async () => {
          await heldForAnotherReading();
          adminDecides("kowalska-crop-2", null);

          await expect(readingsOfAnotherDay("kowalska", BORN)).resolves.toEqual(
            [],
          );
        });
      });
    });

    describe("publishLimitOf", () => {
      it("reads the limit as a whole number, and anything else as off", () => {
        expect(publishLimitOf({ declarationsDailyPublishLimit: 0 })).toBe(0);
        expect(publishLimitOf({})).toBe(0);
        // An environment override arrives as whatever destr made of the string.
        expect(publishLimitOf({ declarationsDailyPublishLimit: "10" })).toBe(
          10,
        );
        expect(publishLimitOf({ declarationsDailyPublishLimit: 2.7 })).toBe(2);
        expect(publishLimitOf({ declarationsDailyPublishLimit: -1 })).toBe(0);
        expect(publishLimitOf({ declarationsDailyPublishLimit: "dużo" })).toBe(
          0,
        );
      });
    });

    describe("inPeopleImportWindow", () => {
      it("is 01:00 to 07:00 on a Warsaw clock, in summer time too", () => {
        expect(inPeopleImportWindow(new Date("2026-10-28T23:59:00Z"))).toBe(
          false,
        );
        expect(inPeopleImportWindow(new Date("2026-10-29T00:00:00Z"))).toBe(
          true,
        );
        expect(inPeopleImportWindow(new Date("2026-10-29T06:00:00Z"))).toBe(
          false,
        );
        // 01:30 in Warsaw is 23:30 UTC the day before in July.
        expect(inPeopleImportWindow(new Date("2026-06-30T23:30:00Z"))).toBe(
          true,
        );
        expect(inPeopleImportWindow(new Date("2026-07-01T05:00:00Z"))).toBe(
          false,
        );
      });
    });

    describe("publishPage", () => {
      it("holds a page with nothing queued for it", async () => {
        kowalska();
        expect(await publishPage("kowalska", NOON)).toEqual({
          status: "held",
          reason: "no_longer_matches",
        });
      });
    });
  },
);
