import { describe, expect, it } from "vitest";
import { DECLARATION_ACTOR } from "~~/shared/declarations";
import { approvedRevisionId } from "~~/shared/model";
import {
  BORN,
  candidacy,
  DAY,
  declarationQueueSuite,
  drain,
  extract,
  job,
  kowalska,
  LATER,
  matchPages,
  NOON,
  pagePublications,
  person,
  put,
  queued,
  read,
  removalRequest,
  revision,
  state,
  stored,
  UNIT,
} from "./declarationQueueWorld";

declarationQueueSuite(
  "declarations, a settled reading and the queue: publishing a queued page",
  "declaration_queue_publish",
  () => {
    describe("publishing a queued page", () => {
      it("publishes the page, its candidacy and its KRS jobs, and nothing else", async () => {
        await queued();
        // A namesake's run in Warsaw, and a job at a company still in draft.
        put("nodes/teryt1465", {
          type: "region",
          name: "Warszawa",
          published: true,
        });
        candidacy("kowalska-warsaw", "kowalska", {
          target: "teryt1465",
          position: "Rada miasta",
          start_date: "2018-01-01",
        });
        job("kowalska-draft-job", "kowalska", "draftco");

        const result = await drain();

        expect(result).toMatchObject({
          skipped: null,
          published: ["kowalska"],
          held: [],
          capReached: false,
        });
        const page = read("nodes/kowalska")!;
        expect(page.published).toBe(true);
        expect(typeof page.content_changed_at).toBe("string");
        // The import's revision, approved by the automation on the way up.
        expect(read("revisions/rev-kowalska")).toMatchObject({
          status: "approved",
          review_user: DECLARATION_ACTOR,
        });
        // Then „Inne”, as her KWW run named no party: in a revision of its own,
        // which the page now shows.
        expect(page.parties).toEqual(["Inne"]);
        const shownBy = `revisions/${approvedRevisionId(page.revision_id)}`;
        expect(shownBy).not.toBe("revisions/rev-kowalska");
        expect(read(shownBy)).toMatchObject({
          node_id: "kowalska",
          data: {
            type: "person",
            name: "Anna Kowalska",
            birthDate: BORN,
            parties: ["Inne"],
          },
          status: "approved",
          update_user: DECLARATION_ACTOR,
          update_automatic: true,
          review_user: DECLARATION_ACTOR,
        });
        const audit = [...stored.entries()]
          .filter(([path]) => path.startsWith("audit/"))
          .map(([, row]) => row);
        expect(audit).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              action: "approve",
              target_id: "kowalska",
              user: DECLARATION_ACTOR,
            }),
            expect.objectContaining({
              action: "publish",
              collection: "nodes",
              target_id: "kowalska",
              user: DECLARATION_ACTOR,
            }),
          ]),
        );
        // Nobody pressed for her: the publication is the automation's alone.
        expect(pagePublications()).toEqual([
          { user: DECLARATION_ACTOR, pressedBy: undefined },
        ]);

        expect(read("edges/kowalska-run")).toMatchObject({ published: true });
        expect(read("revisions/rev-kowalska-run")).toMatchObject({
          status: "approved",
          review_user: DECLARATION_ACTOR,
        });
        expect(read("edges/kowalska-job")).toMatchObject({ published: true });
        expect(read("edges/kowalska-warsaw")!.published).toBe(false);
        expect(read("edges/kowalska-draft-job")!.published).toBe(false);

        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "published",
          autoPublished: true,
          day: DAY,
          approvedRevision: "rev-kowalska",
          edges: {
            published: ["kowalska-run", "kowalska-job"],
            held: [{ id: "kowalska-draft-job", reason: "company_draft" }],
          },
        });
        expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
          count: 1,
        });
      });

      it("leaves a job the import's rule would leave, and says why", async () => {
        await queued();
        job("kowalska-hand-job", "kowalska", "wodociagi", {
          start_date: "2021-01-01",
        });
        put("revisions/rev-kowalska-hand-job", {
          ...read("revisions/rev-kowalska-hand-job")!,
          update_automatic: false,
          update_user: "reader-uid",
        });

        await drain();

        expect(read("edges/kowalska-hand-job")!.published).toBe(false);
        expect(read("declarationPublications/kowalska")).toMatchObject({
          edges: { held: [{ id: "kowalska-hand-job", reason: "by_hand" }] },
        });
      });

      describe("the party she goes up with", () => {
        /** Her page, run, job and crop, with `content` on the page, queued. */
        async function queuedWith(content: Data) {
          person("kowalska", {}, content);
          candidacy("kowalska-run", "kowalska");
          job("kowalska-job", "kowalska", "wodociagi");
          extract("kowalska-crop", { personIds: ["kowalska"] });
          await matchPages("kowalska-crop", NOON);
        }

        const revisionsOfHers = () =>
          [...stored.entries()].filter(
            ([path, row]) =>
              path.startsWith("revisions/") && row.node_id === "kowalska",
          );

        it("keeps a party the page names", async () => {
          await queuedWith({ parties: ["PSL"] });

          expect((await drain()).published).toEqual(["kowalska"]);

          const page = read("nodes/kowalska")!;
          expect(page.parties).toEqual(["PSL"]);
          expect(`revisions/${approvedRevisionId(page.revision_id)}`).toBe(
            "revisions/rev-kowalska",
          );
          expect(revisionsOfHers()).toHaveLength(1);
        });

        it("leaves a list a person set, an empty one too", async () => {
          await queuedWith({ parties: [], partiesSource: "manual" });

          expect((await drain()).published).toEqual(["kowalska"]);

          expect(read("nodes/kowalska")!.parties).toEqual([]);
          expect(revisionsOfHers()).toHaveLength(1);
        });

        it("names no party where no paid post goes up with her", async () => {
          await queuedWith({});
          // Her one job is a person's to settle, so the page goes up without it.
          put("revisions/rev-kowalska-job", {
            ...read("revisions/rev-kowalska-job")!,
            update_automatic: false,
            update_user: "reader-uid",
          });

          expect((await drain()).published).toEqual(["kowalska"]);

          expect(read("edges/kowalska-job")!.published).toBe(false);
          expect(read("nodes/kowalska")!.parties).toBeUndefined();
          expect(revisionsOfHers()).toHaveLength(1);
        });

        it("counts a paid post that is up already", async () => {
          await queuedWith({});
          put("edges/kowalska-job", {
            ...read("edges/kowalska-job")!,
            published: true,
          });

          await drain();

          expect(read("nodes/kowalska")!.parties).toEqual(["Inne"]);
        });

        it("files it once, however often a pass comes", async () => {
          await queuedWith({});
          await drain();
          const before = state();

          await drain(3, LATER);

          expect(state()).toBe(before);
        });
      });

      it("leaves the pipeline's committee proposal on the candidacy pending", async () => {
        await queued();
        put("revisions/proposal_kowalska-run_x", {
          ...revision("kowalska-run", "edges", {
            ...(read("revisions/rev-kowalska-run")!.data as Data),
            committee: "KWW Razem dla Strzelina",
          }),
          update_time: "2026-10-02T02:00:00.000Z",
        });

        const result = await drain();

        expect(result.published).toEqual(["kowalska"]);
        expect(read("edges/kowalska-run")).toMatchObject({ published: true });
        expect(read("revisions/proposal_kowalska-run_x")!.status).toBe(
          "pending",
        );
      });

      describe("holds the page", () => {
        async function holds(reason: string) {
          const result = await drain();
          expect(result.held).toEqual([{ personId: "kowalska", reason }]);
          expect(result.published).toEqual([]);
          expect(read("nodes/kowalska")!.published).toBe(false);
          expect(read("edges/kowalska-run")!.published).toBe(false);
          expect(read("edges/kowalska-job")!.published).toBe(false);
          expect(read("declarationPublications/kowalska")).toMatchObject({
            status: "held",
            reason,
          });
          // The slot is given back.
          expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
            count: 0,
          });
        }

        function edit(path: string, fields: Data) {
          put(path, { ...read(path)!, ...fields });
        }

        it("marked as two people", async () => {
          await queued();
          edit("nodes/kowalska", {
            needs_split: { reason: "dwie osoby", at: "", user: "admin" },
          });
          await holds("needs_split");
        });

        it("merged into another page since it was queued", async () => {
          await queued();
          edit("nodes/kowalska", { merged_into: "other", deleted: true });
          await holds("needs_split");
        });

        it("approved and kept hidden by an admin", async () => {
          await queued();
          edit("revisions/rev-kowalska", {
            status: "approved",
            review_user: "admin-uid",
          });
          edit("nodes/kowalska", {
            revision_id: "revisions/rev-kowalska",
          });
          await holds("kept_hidden");
        });

        it("taken off the site before", async () => {
          await queued();
          put("audit/earlier", {
            action: "unpublish",
            collection: "nodes",
            target_id: "kowalska",
            user: "admin-uid",
            at: "2026-10-01T10:00:00.000Z",
          });
          await holds("kept_hidden");
        });

        it("whose newest revision is a person's proposal", async () => {
          await queued();
          put("revisions/proposal-by-reader", {
            ...revision("kowalska", "nodes", {
              type: "person",
              name: "Anna Kowalska-Nowak",
              birthDate: BORN,
            }),
            update_user: "reader-uid",
            update_automatic: false,
            update_time: "2026-10-20T10:00:00.000Z",
          });
          await holds("pending_proposal");
        });

        it("with a person's proposal filed after this automation approved it", async () => {
          await queued();
          // A pass approved the import's revision and stopped before publishing.
          edit("revisions/rev-kowalska", {
            status: "approved",
            review_user: DECLARATION_ACTOR,
          });
          edit("nodes/kowalska", {
            revision_id: "revisions/rev-kowalska",
          });
          put("revisions/proposal-by-reader", {
            ...revision("kowalska", "nodes", {
              type: "person",
              name: "Anna Kowalska-Nowak",
              birthDate: BORN,
            }),
            update_user: "reader-uid",
            update_automatic: false,
            update_time: "2026-10-20T10:00:00.000Z",
          });
          await holds("pending_proposal");
        });

        it("with a reader's request to remove it waiting", async () => {
          await queued();
          // Never a revision the page would go up with, so never the newest one
          // `latestPublishableRevision` names.
          removalRequest();
          await holds("pending_proposal");
          expect(read("revisions/removal-by-reader")!.status).toBe("pending");
        });

        it("with a person's correction older than the import's newest revision", async () => {
          await queued();
          put("revisions/proposal-by-reader", {
            ...revision("kowalska", "nodes", {
              type: "person",
              name: "Anna Kowalska-Nowak",
              birthDate: BORN,
            }),
            update_user: "reader-uid",
            update_automatic: false,
            update_time: "2026-10-05T10:00:00.000Z",
          });
          // The import wrote over the page since, knowing nothing of it.
          edit("revisions/rev-kowalska", {
            update_time: "2026-10-10T02:00:00.000Z",
          });
          await holds("pending_proposal");
        });

        it("whose newest revision a reviewer turned down", async () => {
          await queued();
          // The page holds the import's newest revision, which an admin rejected;
          // an older one of the import's says the same birth date.
          edit("nodes/kowalska", { parties: ["PiS"] });
          edit("revisions/rev-kowalska", {
            data: {
              type: "person",
              name: "Anna Kowalska",
              birthDate: BORN,
              parties: ["PiS"],
            },
            update_time: "2026-10-10T02:00:00.000Z",
            status: "rejected",
            review_user: "admin-uid",
            reject_reason: "to nie ta osoba",
          });
          put(
            "revisions/rev-kowalska-old",
            revision("kowalska", "nodes", {
              type: "person",
              name: "Anna Kowalska",
              birthDate: BORN,
            }),
          );
          await holds("revision_rejected");
          expect(read("revisions/rev-kowalska-old")!.status).toBe("pending");
          expect(read("nodes/kowalska")!.parties).toEqual(["PiS"]);
        });

        it("that no longer shows its newest revision", async () => {
          await queued();
          // Written over outside a revision: approving the revision would take
          // this off the page on its way up.
          edit("nodes/kowalska", {
            wikipedia: "https://pl.wikipedia.org/wiki/Anna_Kowalska",
          });
          await holds("no_revision");
        });

        it("with no revision to approve", async () => {
          await queued();
          stored.delete("revisions/rev-kowalska");
          await holds("no_revision");
        });

        it("whose revision says another birth date", async () => {
          await queued();
          edit("revisions/rev-kowalska", {
            data: {
              type: "person",
              name: "Anna Kowalska",
              birthDate: "1980-01-02",
            },
          });
          await holds("no_revision");
        });

        it("whose birth date changed while it waited", async () => {
          await queued();
          edit("nodes/kowalska", { birthDate: "1980-01-02" });
          await holds("no_longer_matches");
        });

        it("where readers agreed on another name", async () => {
          kowalska();
          edit("declarationExtracts/kowalska-crop", {
            agreedName: "Jan Nowak",
          });
          await matchPages("kowalska-crop", NOON);
          await holds("name_differs");
        });

        it("with nobody paying for a public post on it", async () => {
          await queued();
          // Her only employer is a place nobody could show the public sector
          // owns, which `isPublic: false` says rather than denies.
          edit("nodes/wodociagi", { isPublic: false });
          await holds("no_public_post");
        });

        it("whose only public post somebody took off the graph", async () => {
          await queued();
          edit("edges/kowalska-job", { deleted: true });
          await holds("no_public_post");
        });

        it("whose only public seat is one nobody is paid to sit on", async () => {
          await queued();
          // As an SPZOZ hospital's rada społeczna is: its members are the
          // founding authority's delegates, and the seat is stored under the
          // "Rada Nadzorcza" every supervisory edge carries.
          edit("nodes/wodociagi", { supervisoryBody: "rada-spoleczna" });
          await holds("no_public_post");
        });

        it("holds it ahead of asking about the candidacies", async () => {
          await queued();
          edit("nodes/wodociagi", { isPublic: false });
          // Two candidacies that could be the declaration's: a page with no
          // public post would be held whichever of them was chosen.
          candidacy("kowalska-run-2", "kowalska", { position: "Samorząd" });
          await holds("no_public_post");
        });

        it("without the candidacy the declaration was filed for", async () => {
          await queued();
          edit("edges/kowalska-run", { start_date: "2018-01-01" });
          await holds("no_candidacy_on_page");
        });

        it("with two candidacies that could be it", async () => {
          await queued();
          candidacy("kowalska-run-2", "kowalska", { position: "Samorząd" });
          await holds("ambiguous_candidacy");
        });

        it("whose candidacy a reviewer rejected", async () => {
          await queued();
          put("revisions/rejected", {
            ...revision("kowalska-run", "edges", {}),
            status: "rejected",
            update_time: "2026-10-03T02:00:00.000Z",
          });
          await holds("candidacy_reviewed");
        });

        it("whose candidacy has a person's correction waiting", async () => {
          await queued();
          put("revisions/proposal-by-reader", {
            ...revision("kowalska-run", "edges", { elected: false }),
            update_user: "reader-uid",
            update_automatic: false,
            update_time: "2026-10-03T02:00:00.000Z",
          });
          await holds("candidacy_reviewed");
        });

        it("whose draft candidacies stand in two places, neither of them hers", async () => {
          await queued();
          // Two namesakes' 2018 runs, attached as every uncontradicted PKW
          // record is, and none of hers that year: her declaration says
          // nothing about which, if either, is hers.
          candidacy("kowalska-namesake", "kowalska", {
            target: "teryt0401",
            start_date: "2018-01-01",
          });
          candidacy("kowalska-namesake-2", "kowalska", {
            target: "teryt1465",
            position: "Rada miasta",
            start_date: "2018-01-01",
          });
          await holds("two_places");
          expect(read("edges/kowalska-namesake")!.published).toBe(false);
          expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();
        });

        it("whose run elsewhere somebody has reviewed", async () => {
          await queued();
          candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
          put("revisions/rev-kowalska-namesake", {
            ...read("revisions/rev-kowalska-namesake")!,
            status: "approved",
            review_user: "admin-uid",
          });
          await holds("two_places");
          expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();
        });

        it("whose run elsewhere has a person's correction waiting", async () => {
          await queued();
          candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
          put("revisions/proposal-by-reader", {
            ...revision("kowalska-namesake", "edges", { elected: false }),
            update_user: "reader-uid",
            update_automatic: false,
            update_time: "2026-10-03T02:00:00.000Z",
          });
          await holds("two_places");
          expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();
        });

        it("and takes no run off a page it holds", async () => {
          await queued();
          edit("nodes/wodociagi", { isPublic: false });
          candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
          await holds("no_public_post");
          expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();
        });

        it("with another declaration of hers read as another birth date", async () => {
          await queued();
          extract("kowalska-crop-2", {
            agreed: { value: "1981-02-03", kind: "date", by: "readers" },
            declarationYear: 2022,
          });
          await matchPages("kowalska-crop-2", NOON);
          expect(read(`notes/kowalska_${DECLARATION_ACTOR}`)).toBeDefined();
          await holds("conflicting_reading");
        });

        it("once another page the crop names has the date too", async () => {
          kowalska();
          person("kowalska-2", {}, { birthDate: "" });
          edit("declarationExtracts/kowalska-crop", {
            personIds: ["kowalska", "kowalska-2"],
          });
          await matchPages("kowalska-crop", NOON);
          expect(read("declarationPublications/kowalska")!.status).toBe(
            "queued",
          );
          // The import brings the second page the same date, and the crop has
          // not been compared again yet.
          edit("nodes/kowalska-2", { birthDate: BORN });
          await holds("two_pages");
        });

        it("that would stand in two places in one election", async () => {
          kowalska();
          // The same crop filed for a council in another powiat, in the same
          // local election.
          edit("declarationExtracts/kowalska-crop", {
            units: [
              UNIT,
              {
                ...UNIT,
                teryt: "040100",
                level: "powiat",
                office: "Rada powiatu",
              },
            ],
          });
          candidacy("kowalska-run-2", "kowalska", {
            target: "teryt0401",
            position: "Rada powiatu",
          });
          await matchPages("kowalska-crop", NOON);
          await holds("two_places");
        });
      });

      it("publishes a page the import approved and left a draft", async () => {
        await queued();
        // `autoapprove` approves the import's revision without publishing the
        // page: nobody decided to keep it hidden.
        put("revisions/rev-kowalska", {
          ...read("revisions/rev-kowalska")!,
          status: "approved",
          review_user: "pipeline-people-import",
        });
        put("nodes/kowalska", {
          ...read("nodes/kowalska")!,
          revision_id: "revisions/rev-kowalska",
        });

        const result = await drain();

        expect(result.published).toEqual(["kowalska"]);
        // Approved already, so nothing is approved again.
        expect(read("declarationPublications/kowalska")).toMatchObject({
          approvedRevision: null,
        });
      });

      it("is not held for a request to remove her a reviewer turned down", async () => {
        await queued();
        removalRequest();
        put("revisions/removal-by-reader", {
          ...read("revisions/removal-by-reader")!,
          status: "rejected",
          review_user: "admin-uid",
          reject_reason: "osoba publiczna",
        });

        const result = await drain();

        expect(result.published).toEqual(["kowalska"]);
      });

      it("is not held for a namesake's run a reviewer rejected", async () => {
        await queued();
        candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
        put("revisions/rev-kowalska-namesake", {
          ...read("revisions/rev-kowalska-namesake")!,
          status: "rejected",
          review_user: "admin-uid",
        });

        const result = await drain();

        expect(result.published).toEqual(["kowalska"]);
        expect(read("edges/kowalska-run")!.published).toBe(true);
        expect(read("edges/kowalska-namesake")!.published).toBe(false);
      });

      describe("the paid public post it needs on the page", () => {
        /** Her page, queued, with her board seat replaced by `fields`. */
        async function withJob(fields: Data, company: Data = {}) {
          await queued();
          put("nodes/wodociagi", { ...read("nodes/wodociagi")!, ...company });
          put("edges/kowalska-job", {
            ...read("edges/kowalska-job")!,
            ...fields,
          });
        }

        it("counts a post that has ended", async () => {
          await withJob({ start_date: "2015-01-01", end_date: "2019-12-31" });

          const result = await drain();

          expect(result.published).toEqual(["kowalska"]);
        });

        it("counts a post with no dates on record", async () => {
          await withJob({ start_date: null });

          const result = await drain();

          expect(result.published).toEqual(["kowalska"]);
        });

        it("counts a job at a place supervised by an unpaid organ", async () => {
          // The hospital's salaried kierownik, not a seat on its rada społeczna:
          // the organ is unpaid, the role is not a seat on it.
          await withJob(
            { name: "Zarząd" },
            { supervisoryBody: "rada-spoleczna" },
          );

          const result = await drain();

          expect(result.published).toEqual(["kowalska"]);
        });

        it("counts a post at a public company the site has not published", async () => {
          await queued();
          // Her only public post is at a company still in draft: the page goes
          // up, and the relation waits for the company's page.
          put("edges/kowalska-job", {
            ...read("edges/kowalska-job")!,
            deleted: true,
          });
          job("kowalska-draft-job", "kowalska", "draftco");

          const result = await drain();

          expect(result.published).toEqual(["kowalska"]);
          expect(read("edges/kowalska-draft-job")!.published).toBe(false);
          expect(read("declarationPublications/kowalska")).toMatchObject({
            edges: {
              published: ["kowalska-run"],
              held: [{ id: "kowalska-draft-job", reason: "company_draft" }],
            },
          });
        });

        it("does not hold a page that is public already", async () => {
          // A pass cut short after the page went up finishes its relations; the
          // rule is about publishing a draft, and the page is not one.
          await queued();
          put("nodes/wodociagi", {
            ...read("nodes/wodociagi")!,
            isPublic: false,
          });
          await drain();
          expect(read("declarationPublications/kowalska")).toMatchObject({
            status: "held",
            reason: "no_public_post",
          });

          // Somebody publishes her by hand, and the automation meets her again.
          put("nodes/kowalska", {
            ...read("nodes/kowalska")!,
            published: true,
          });
          put("declarationPublications/kowalska", {
            ...read("declarationPublications/kowalska")!,
            status: "queued",
          });

          const result = await drain(3, LATER);

          expect(result.held).toEqual([]);
          expect(result.confirmed).toEqual(["kowalska"]);
        });
      });

      describe("her jobs, by where her birth date came from", () => {
        /** Her page linking register entry 123, as the import's revision does. */
        async function linked(link = "https://rejestr.io/osoby/123") {
          await queued();
          put("nodes/kowalska", {
            ...read("nodes/kowalska")!,
            rejestrIo: link,
          });
          const own = read("revisions/rev-kowalska")!;
          put("revisions/rev-kowalska", {
            ...own,
            data: { ...(own.data as Data), rejestrIo: link },
          });
        }

        /** An older revision that carried the date first. */
        function first(fields: Data, data: Data = {}) {
          put("revisions/first", {
            ...revision("kowalska", "nodes", {
              type: "person",
              name: "Anna Kowalska",
              birthDate: BORN,
              rejestrIo: "https://rejestr.io/osoby/123",
              ...data,
            }),
            status: "approved",
            review_user: "pipeline-people-import",
            update_time: "2026-09-01T02:00:00.000Z",
            ...fields,
          });
        }

        it("publishes them where it came with the entry, however the link is spelled", async () => {
          await linked("https://rejestr.io/osoby/123/anna-kowalska");
          first({});

          const result = await drain();

          expect(result.published).toEqual(["kowalska"]);
          expect(read("edges/kowalska-job")!.published).toBe(true);
        });

        it("holds them where a person typed it", async () => {
          await linked();
          first({
            update_user: "editor-uid",
            update_automatic: false,
            review_user: "admin-uid",
          });

          const result = await drain();

          // The page and the candidacy the declaration is about go up.
          expect(result.published).toEqual(["kowalska"]);
          expect(read("edges/kowalska-run")!.published).toBe(true);
          expect(read("edges/kowalska-job")!.published).toBe(false);
          expect(read("declarationPublications/kowalska")).toMatchObject({
            edges: {
              published: ["kowalska-run"],
              held: [{ id: "kowalska-job", reason: "date_not_from_entry" }],
            },
          });
        });

        it("holds them where it came with another entry", async () => {
          await linked();
          first({}, { rejestrIo: "https://rejestr.io/osoby/999" });

          await drain();

          expect(read("edges/kowalska-job")!.published).toBe(false);
          expect(read("declarationPublications/kowalska")).toMatchObject({
            edges: {
              held: [{ id: "kowalska-job", reason: "date_not_from_entry" }],
            },
          });
        });
      });

      it("publishes a page this automation approved before a pass was cut short", async () => {
        await queued();
        put("revisions/rev-kowalska", {
          ...read("revisions/rev-kowalska")!,
          status: "approved",
          review_user: DECLARATION_ACTOR,
        });
        put("nodes/kowalska", {
          ...read("nodes/kowalska")!,
          revision_id: "revisions/rev-kowalska",
        });

        const result = await drain();

        expect(result.published).toEqual(["kowalska"]);
        expect(read("nodes/kowalska")!.published).toBe(true);
      });

      it("only links a page somebody published while it waited, and gives the slot back", async () => {
        await queued();
        put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
        put("audit/by-admin", {
          action: "publish",
          collection: "nodes",
          target_id: "kowalska",
          user: "admin-uid",
          at: "2026-10-29T11:00:00.000Z",
        });

        const result = await drain();

        expect(result.confirmed).toEqual(["kowalska"]);
        expect(read("edges/kowalska-run")!.published).toBe(false);
        expect(read("declarationPublications/kowalska")).toMatchObject({
          status: "confirmed",
        });
        expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
          count: 0,
        });
      });
    });
  },
);
