/**
 * Import function triggers from their respective submodules:
 *
 * import {onCall} from "firebase-functions/v2/https";
 * import {onDocumentWritten} from "firebase-functions/v2/firestore";
 *
 * See a full list of supported triggers at https://firebase.google.com/docs/functions
 */

import * as logger from "firebase-functions/logger";
import * as functions from "firebase-functions";
import axios from "axios";
import { v1 } from "@google-cloud/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { readPage } from "./pageMeta";
import { isHtml } from "../../shared/pageEncoding";

/** The most of a page `getPageMeta` will download: 5 MB. */
const MAX_PAGE_BYTES = 5 * 1024 * 1024;

interface incomingUrl {
  url: string;
}

export const getPageMeta = functions.https.onCall<incomingUrl>(
  {
    region: "europe-west1",
  },
  async (request, _context) => {
    let url = request.data.url;
    if (!url) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        `The function must be called with one argument 'url ' that is a string: ${request}`,
      );
    }
    if (!url.startsWith("https://") && !url.startsWith("http://")) {
      url = "https://" + url;
    }

    try {
      const response = await axios.get<Uint8Array>(url, {
        // Ustawienie User-Agent może pomóc w uniknięciu blokowania przez niektóre serwery
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
        // Ustawienie timeoutu, aby uniknąć zbyt długiego oczekiwania
        timeout: 10000, // 10 sekund
        // The body as bytes, for `readPage` to decode in the charset the page
        // is written in. Left to itself axios reads every body as UTF-8, and a
        // page in ISO-8859-2 had each Polish letter of its title stored as
        // U+FFFD.
        responseType: "arraybuffer",
        // A page is well under this; what is over it is a download - a scan
        // of a register, a video - that there is no title in to read.
        maxContentLength: MAX_PAGE_BYTES,
      });

      const header = response.headers["content-type"];
      const contentType = typeof header === "string" ? header : undefined;
      // A PDF - dozens of the stored articles are one - has no <title> to read,
      // and decoding it as text would only log it as a page in a charset it
      // does not declare.
      if (!isHtml(contentType)) {
        return { title: "" };
      }
      const page = readPage(response.data, contentType);
      if (page.encodingSource === "guess") {
        functions.logger.info(
          `Read ${url} as ${page.encoding}, which it does not declare`,
        );
      }
      const title = page.title;

      let meta: { ldJson?: string } | undefined = undefined;
      const ldJsonScript = page.ldJson;
      if (ldJsonScript) {
        try {
          JSON.parse(ldJsonScript); // Verify it's valid JSON
          meta = { ldJson: ldJsonScript };
        } catch (e: unknown) {
          functions.logger.warn(`Failed to parse ld+json for URL: ${url}: `, e);
        }
      }

      if (!title) {
        // Jeśli tytuł jest pusty, ale strona została pobrana
        functions.logger.warn(`No title found for URL: ${url}`);
        return { title: "", ...(meta ? { meta } : {}) };
      }

      return { title: title, ...(meta ? { meta } : {}) };
    } catch (error: unknown) {
      functions.logger.error(
        `Error fetching page title for URL: ${url}`,
        error,
      );

      // Rzucanie bardziej szczegółowych błędów w zależności od przyczyny
      if (axios.isAxiosError(error)) {
        if (error.response) {
          // Serwer odpowiedział statusem błędu (4xx, 5xx)
          throw new functions.https.HttpsError(
            "unavailable",
            `Failed to fetch the page. Status: ${error.response.status}`,
          );
        } else if (error.request) {
          // Żądanie zostało wysłane, ale nie otrzymano odpowiedzi
          throw new functions.https.HttpsError(
            "deadline-exceeded",
            "No response received from the server.",
          );
        } else {
          // Coś poszło nie tak przy konfiguracji żądania
          throw new functions.https.HttpsError(
            "internal",
            "Error setting up the request.",
          );
        }
      }
      // Inne błędy (np. błąd parsowania, błąd sieciowy nieobsłużony przez axios)
      throw new functions.https.HttpsError(
        "internal",
        "An unexpected error occurred while fetching the page title.",
      );
    }
  },
);

const adminClient = new v1.FirestoreAdminClient();

/**
 * The nightly dump the scrapers read (`snapshot.py`) and `npm run db:pull`
 * seeds the emulator from, taken at 02:00 Warsaw time (decision on 2026-11-20:
 * the night on the VM follows it and is over before the morning).
 *
 * Once a day, not twice, because an export is billed one document read per
 * document exported - 94,103 of them as of 12 August 2026, and the reads do
 * not show up in the console's usage figures, so this was a third of the
 * database's daily cost while being invisible in the place anyone would look
 * for it. Nothing consumes the second run: `latest_export` and `pull-db.sh`
 * both take the newest directory, and the pipelines that read it are daily.
 *
 * Disaster recovery does not rest on this either: the invoice carries a Cloud
 * Firestore Zonal Backup Storage line, so the database also has Firestore's own
 * backup schedule, which is billed by stored size rather than by read.
 */
export const scheduledFirestoreExport = onSchedule(
  {
    // 02:00 in Warsaw, where the people who read the dump are, rather than in
    // UTC - which would be 04:00 for half the year and 03:00 for the other.
    // 02:00 is the hour the clocks change in: on the last Sunday of March the
    // export may come at 03:00 or not at all, in October it may run twice.
    schedule: "every day 02:00",
    timeZone: "Europe/Warsaw",
    region: "europe-west1",
  },
  async (_event: unknown) => {
    const projectId = process.env.GCP_PROJECT || process.env.GCLOUD_PROJECT;
    if (!projectId) {
      logger.error("No project ID found");
      throw new Error("No project ID found");
    }

    const databaseName = adminClient.databasePath(projectId, "koryta-pl");
    const bucketPrefix = "gs://koryta-pl-crawled/hostname=koryta.pl";
    const timestamp = new Date().toISOString();
    const outputUriPrefix = `${bucketPrefix}/date=${timestamp}`;

    try {
      const [response] = await adminClient.exportDocuments({
        name: databaseName,
        outputUriPrefix: outputUriPrefix,
        collectionIds: [
          "comments",
          "edges",
          "nodes",
          "notes",
          "revisions",
          "stats",
          "votes",
          "extractions",
          "feedback",
          // The verdicts given on /qa: a preview of a branch opens its list on
          // what nobody has checked on the site yet (decision on 2026-12-31).
          "qaChecks",
          // The record of what an administrator decided, and the only one:
          // approval is otherwise written onto the revision as `review_user`,
          // which holds the latest verdict and not the history, and
          // publication is written nowhere else at all. Left out of this list
          // when the collection shipped, so `tests/pipelines/test_audit.py`
          // has been reading an empty list and passing vacuously ever since.
          "audit",
          // BIP declarations, without the crops and without who answered
          // what (declarationExtractImages and declarationAnswers stay out):
          // the settled readings, the searches and what was published. The
          // pipeline's join reads them to propose a birth date where the
          // page has none - the site never holds the register's date for
          // those, and the BIP side must never carry it.
          "declarationCandidacies",
          "declarationExtracts",
          "declarationPublications",
          "declarationAnswers",
          // Links to declarations readers found by hand on a draft's page,
          // which the crawl fetches: it reads them from here.
          "declarationLinks",
        ],
      });

      logger.info(`Operation Name: ${response.name}`);
    } catch (err) {
      logger.error(err);
      throw new Error("Export operation failed", { cause: err });
    }
  },
);

/**
 * A daily copy of the owner's task list (`agent-tasks`, written by the agents
 * as ops-writer and by the site) in its own bucket, so a bad write or a
 * migration on the list can be undone. A few thousand documents, so the
 * export's reads cost nothing worth counting. Restore with
 * `gcloud firestore import <prefix> --database=agent-tasks`.
 */
export const scheduledOpsTasksExport = onSchedule(
  {
    schedule: "every day 04:20",
    timeZone: "Europe/Warsaw",
    region: "europe-west1",
  },
  async (_event: unknown) => {
    const projectId = process.env.GCP_PROJECT || process.env.GCLOUD_PROJECT;
    if (!projectId) throw new Error("No project ID found");
    const timestamp = new Date().toISOString();
    try {
      const [response] = await adminClient.exportDocuments({
        name: adminClient.databasePath(projectId, "agent-tasks"),
        outputUriPrefix: `gs://koryta-pl-firestore-backups/agent-tasks/date=${timestamp}`,
      });
      logger.info(`Operation Name: ${response.name}`);
    } catch (err) {
      logger.error(err);
      throw new Error("Export of agent-tasks failed", { cause: err });
    }
  },
);

export { onVoteWritten } from "./votes";
export { onNoteWritten } from "./notes";
export { onEdgeWritten, sweepEdgeStats } from "./edges";
export { onNodeWritten } from "./nodes";
export { onRevisionWritten } from "./revisions";
export { onFeedbackCreated } from "./feedback";
export { releaseCampaignMail } from "./mail";

export * from "./votes";
