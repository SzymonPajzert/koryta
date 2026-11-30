import { describe, expect, it } from "vitest";
import {
  namesakeRunsOnPagePg,
  recheckPublicationPg,
  requeueSettledTwoPlacesHoldsPg,
} from "~~/server/db/declarationPublish";
import { DECLARATION_ACTOR } from "~~/shared/declarations";
import { approvedRevisionId } from "~~/shared/model";
import {
  ADMIN,
  candidacy,
  declarationQueueSuite,
  drain,
  extract,
  job,
  matchPages,
  NOON,
  person,
  put,
  queued,
  read,
  run,
  stored,
} from "./declarationQueueWorld";

type Data = Record<string, unknown>;

const namesakeRunsOnPage = (id: string) => run(() => namesakeRunsOnPagePg(id));
const recheck = (id = "kowalska") =>
  run(() => recheckPublicationPg(id, ADMIN, NOON));
const requeue = (commit: boolean) =>
  run(() => requeueSettledTwoPlacesHoldsPg(commit, NOON));

declarationQueueSuite(
  "declarations, a settled reading and the queue: a namesake's runs",
  "declaration_queue_namesakes",
  () => {
    describe("a namesake's runs beside hers", () => {
      /** The removals in the audit log. */
      const removals = () =>
        [...stored.entries()]
          .filter(
            ([path, row]) =>
              path.startsWith("audit/") && row.action === "delete",
          )
          .map(([, row]) => row);
      /** The revision that took the edge off. */
      const removal = (id: string) =>
        [...stored.entries()].find(
          ([path, row]) =>
            path.startsWith("revisions/") &&
            row.node_id === id &&
            (row.data as Data).deleted === true,
        )?.[1];
      const REASON =
        "Imiennik. Oświadczenie majątkowe tej osoby jest z innego miejsca: " +
        "Strzelin (gmina miejsko-wiejska).";

      /** Her page with `content`, run with `run`, job and crop, queued. */
      async function queuedWith(content: Data, run: Data = {}) {
        person("kowalska", {}, content);
        candidacy("kowalska-run", "kowalska", run);
        job("kowalska-job", "kowalska", "wodociagi");
        extract("kowalska-crop", { personIds: ["kowalska"] });
        await matchPages("kowalska-crop", NOON);
      }

      it("are taken off where her declaration was filed in the same election", async () => {
        await queued();
        // A namesake's council run in powiat aleksandrowski in 2024, attached
        // as every uncontradicted PKW record is, beside hers in Strzelin.
        candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });

        const result = await drain();

        expect(result.published).toEqual(["kowalska"]);
        expect(read("edges/kowalska-run")!.published).toBe(true);
        expect(read("edges/kowalska-namesake")).toMatchObject({
          published: false,
          deleted: true,
          delete_reason: REASON,
        });
        expect(removal("kowalska-namesake")).toMatchObject({
          status: "approved",
          update_user: DECLARATION_ACTOR,
          update_automatic: true,
          review_user: DECLARATION_ACTOR,
        });
        expect(removals()).toEqual([
          expect.objectContaining({
            collection: "edges",
            target_id: "kowalska-namesake",
            user: DECLARATION_ACTOR,
            reason: REASON,
          }),
        ]);
        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "published",
          edges: {
            published: ["kowalska-run", "kowalska-job"],
            removed: ["kowalska-namesake"],
          },
        });
      });

      it("are taken off in another election she stood in at home", async () => {
        await queued();
        candidacy("kowalska-2018", "kowalska", { start_date: "2018-01-01" });
        candidacy("kowalska-namesake", "kowalska", {
          target: "teryt0401",
          start_date: "2018-01-01",
        });

        expect((await drain()).published).toEqual(["kowalska"]);

        expect(read("edges/kowalska-namesake")!.deleted).toBe(true);
        // Hers stays a draft: her declaration was not filed for it.
        expect(read("edges/kowalska-2018")!.published).toBe(false);
        expect(read("edges/kowalska-2018")!.deleted).toBeUndefined();
      });

      it("take the party only they named with them", async () => {
        await queuedWith({ parties: ["PO", "PiS"] }, { party: "PO" });
        candidacy("kowalska-namesake", "kowalska", {
          target: "teryt0401",
          party: "PiS",
        });

        expect((await drain()).published).toEqual(["kowalska"]);

        const page = read("nodes/kowalska")!;
        expect(page.parties).toEqual(["PO"]);
        expect(
          read(`revisions/${approvedRevisionId(page.revision_id)}`),
        ).toMatchObject({
          data: { parties: ["PO"] },
          status: "approved",
          update_user: DECLARATION_ACTOR,
          update_automatic: true,
        });
      });

      it("leave „Inne” where their party was the page's only one", async () => {
        await queuedWith({ parties: ["PiS"] });
        candidacy("kowalska-namesake", "kowalska", {
          target: "teryt0401",
          member_parties: ["PiS"],
        });

        await drain();

        expect(read("nodes/kowalska")!.parties).toEqual(["Inne"]);
      });

      it("leave a party a run of hers names too", async () => {
        await queuedWith({ parties: ["PiS"] }, { party: "PiS" });
        candidacy("kowalska-namesake", "kowalska", {
          target: "teryt0401",
          party: "PiS",
        });

        await drain();

        const page = read("nodes/kowalska")!;
        expect(page.parties).toEqual(["PiS"]);
        expect(`revisions/${approvedRevisionId(page.revision_id)}`).toBe(
          "revisions/rev-kowalska",
        );
      });

      it("are what a held page is asked for again", async () => {
        await queued();
        candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });

        await expect(namesakeRunsOnPage("kowalska")).resolves.toEqual([
          "kowalska-namesake",
        ]);
        // Nothing written: the question only reads.
        expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();

        candidacy("kowalska-namesake-2", "kowalska", {
          target: "teryt1465",
          position: "Rada miasta",
          start_date: "2018-01-01",
        });
        candidacy("kowalska-namesake-3", "kowalska", {
          target: "teryt0401",
          start_date: "2018-01-01",
        });
        // A 2018 clash with no side in Strzelin: nothing settles it.
        await expect(namesakeRunsOnPage("kowalska")).resolves.toBe(null);
      });

      it("are none on a page whose clash is gone, and not asked of a public one", async () => {
        await queued();
        await expect(namesakeRunsOnPage("kowalska")).resolves.toEqual([]);
        put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
        await expect(namesakeRunsOnPage("kowalska")).resolves.toBe(null);
      });

      it("leave a party list a person set", async () => {
        await queuedWith({ parties: ["PiS"], partiesSource: "manual" });
        candidacy("kowalska-namesake", "kowalska", {
          target: "teryt0401",
          party: "PiS",
        });

        expect((await drain()).published).toEqual(["kowalska"]);

        expect(read("edges/kowalska-namesake")!.deleted).toBe(true);
        expect(read("nodes/kowalska")!.parties).toEqual(["PiS"]);
      });

      it("settle a two-places hold from before the place could settle it", async () => {
        await queued();
        candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
        put("declarationPublications/kowalska", {
          ...read("declarationPublications/kowalska")!,
          status: "held",
          reason: "two_places",
        });

        await expect(recheck()).resolves.toEqual({ outcome: "published" });

        expect(read("nodes/kowalska")!.published).toBe(true);
        expect(read("edges/kowalska-namesake")!.deleted).toBe(true);
      });
    });

    describe("the holds put back in the queue", () => {
      /** Her page held for two places as a pass before the place could
       * settle a hold left it, with `fields` on the record. */
      async function heldForTwoPlaces(id: string, fields: Data = {}) {
        await queued(id);
        put(`declarationPublications/${id}`, {
          ...read(`declarationPublications/${id}`)!,
          status: "held",
          reason: "two_places",
          heldAt: NOON.toISOString(),
          ...fields,
        });
      }

      it("are those the place of their declarations settles", async () => {
        await heldForTwoPlaces("kowalska");
        candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
        // Another page, set aside by an admin.
        await heldForTwoPlaces("nowak", { declinedAt: NOON.toISOString() });
        candidacy("nowak-namesake", "nowak", { target: "teryt0401" });
        // And one whose 2018 clash has no side in Strzelin.
        await heldForTwoPlaces("zielinska");
        for (const [id, target] of [
          ["zielinska-a", "teryt0401"],
          ["zielinska-b", "teryt1465"],
        ]) {
          candidacy(id, "zielinska", { target, start_date: "2018-01-01" });
        }
        const queuedAt = read("declarationPublications/kowalska")!.queuedAt;

        await expect(requeue(false)).resolves.toEqual({
          held: 3,
          declined: 1,
          settled: [{ id: "kowalska", runs: ["kowalska-namesake"] }],
          requeued: 0,
        });
        expect(read("declarationPublications/kowalska")!.status).toBe("held");

        await expect(requeue(true)).resolves.toMatchObject({ requeued: 1 });
        const record = read("declarationPublications/kowalska")!;
        expect(record).toMatchObject({
          status: "queued",
          reason: null,
          queuedAt,
        });
        expect(record).not.toHaveProperty("heldAt");
        expect(read("declarationPublications/nowak")!.status).toBe("held");
        expect(read("declarationPublications/zielinska")!.status).toBe("held");
        // Nothing is taken off until a pass publishes the page.
        expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();
        expect((await drain()).published).toEqual(["kowalska"]);
        expect(read("edges/kowalska-namesake")!.deleted).toBe(true);
      });
    });
  },
);
