import type { Page } from "@playwright/test";
import type { DeclarationFinds } from "../../../shared/declarations";
import type { ReadingDesk } from "../../visual/fixtures/declarations";

/** /oswiadczenia's endpoints answered from `desk` (and the reader's finds
 * from `finds`), signed in or not, as tests/visual/oswiadczenia.spec.ts
 * does: the seed has no crops. The people snapshot is the seed's own. */
export async function serveDesk(
  page: Page,
  desk: ReadingDesk,
  finds?: DeclarationFinds,
) {
  await page.route(
    (url) => url.pathname.startsWith("/api/declarations/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === "/api/declarations/people") return route.continue();
      if (finds && url.pathname.endsWith("/found")) {
        return route.fulfill({ json: finds });
      }
      if (request.method() === "GET" && url.pathname.endsWith("/next")) {
        const count = Number(url.searchParams.get("count")) || 1;
        return route.fulfill({ json: desk.next(count) });
      }
      const answer = /^\/api\/declarations\/([^/]+)\/answer$/.exec(
        url.pathname,
      );
      const result =
        request.method() === "POST" && answer
          ? desk.answer(decodeURIComponent(answer[1]!), request.postDataJSON())
          : null;
      return result
        ? route.fulfill({ json: result })
        : route.fulfill({ status: 404, json: { statusCode: 404 } });
    },
  );
}
