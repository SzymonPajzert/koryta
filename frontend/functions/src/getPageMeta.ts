import * as functions from "firebase-functions";
import axios from "axios";
import { onOpenWeb } from "./openWeb";
import { readPage } from "./pageMeta";
import { isHtml } from "../../shared/pageEncoding";

/** The most of a page `getPageMeta` will download: 5 MB. */
const MAX_PAGE_BYTES = 5 * 1024 * 1024;

interface incomingUrl {
  url: string;
}

/** What a page says about itself - its title, its date - for a reader who is
 * adding it as an article. It fetches whatever address it is given, so it
 * works for signed-in readers alone; both forms that call it are behind a
 * login. */
export const getPageMeta = functions.https.onCall<incomingUrl>(
  {
    region: "europe-west1",
  },
  async (request, _context) => {
    if (!request.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Zaloguj się, żeby dodać artykuł.",
      );
    }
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
      // The browser tests serve their page from this machine.
      const open = process.env.FUNCTIONS_EMULATOR !== "true";
      if (open) onOpenWeb.check(url);
      const response = await axios.get<Uint8Array>(url, {
        ...(open && onOpenWeb.request),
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
