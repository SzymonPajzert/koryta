import {
  appendResponseHeader,
  defineEventHandler,
  getCookie,
  sendRedirect,
  setCookie,
  setResponseHeader,
  setResponseHeaders,
} from "h3";
import {
  AUTOPUSH_COOKIE,
  autopushDoorPage,
  ownAddress,
} from "~~/server/utils/autopushDoor";

/** What answers without the click: the API, the pictures pages load and
 * robots.txt. The files of the build are served before any middleware runs. */
const OPEN = /^\/(?:api\/|_ipx\/|robots\.txt(?:\?|$))/;

const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** Opens the pages of autopush.koryta.pl after one click on a button, which the
 * browser remembers for a year (decision on 2027-01-02).
 *
 * autopush reads the production database, and strangers who do not heed its
 * robots.txt made about 740 thousand reads a day there in December 2026. They
 * load pages, and crawlers send no forms, so a page asked for without the
 * cookie is answered here, before the page cache and the database.
 *
 * It saves reads and hides nothing: /api stays open to everybody.
 *
 * nuxt.config.ts puts it in front of every address. */
export default defineEventHandler((event) => {
  if (process.env.K_SERVICE !== "autopush") return;
  // The server asking itself, as it does to draw an error page. Nuxt tells
  // these requests apart the same way.
  if ("__unenv__" in event.node.req) return;
  if (OPEN.test(event.path)) return;

  // The edge cache keeps `/` and /eksploruj by address alone, and would hand
  // them to people who have not clicked. It keeps nothing that varies by
  // cookie.
  appendResponseHeader(event, "Vary", "Cookie");

  // As the browser sent it: `event.path` is decoded.
  const address = ownAddress(event.node.req.originalUrl ?? event.path);

  if (event.method === "POST") {
    setCookie(event, AUTOPUSH_COOKIE, "1", {
      maxAge: YEAR_SECONDS,
      secure: true,
      httpOnly: true,
      sameSite: "lax",
    });
    setResponseHeader(event, "Cache-Control", "no-store");
    return sendRedirect(event, address, 303);
  }

  if (getCookie(event, AUTOPUSH_COOKIE)) return;

  setResponseHeaders(event, {
    "Content-Type": "text/html;charset=utf-8",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
  });
  return autopushDoorPage(address);
});
