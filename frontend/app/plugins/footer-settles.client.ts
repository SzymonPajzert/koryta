/** Hide the site footer in the frame where a client-side navigation draws the
 * next page.
 *
 * The footer is the one thing on screen that outlives a navigation and moves
 * with the page's height: from the long home page to a short person page it
 * jumps from far below the window to its bottom edge. When the next page is
 * drawn more than half a second after the tap - most navigations on a phone -
 * Chrome counts that jump as a layout shift, and charges it to the page the
 * reader first landed on: 0.50 from the home search to a one-row person page
 * on a throttled phone, five times what Google calls good. An element that is
 * not painted in the frame it moves in has not shifted, so the footer is
 * hidden from `page:finish`, which runs after the new page is in the DOM and
 * before that frame is painted, until the frame after it.
 *
 * Not during hydration: the first render moves nothing.
 */
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook("page:finish", () => {
    if (nuxtApp.isHydrating) return;
    const root = document.documentElement;
    root.classList.add("page-settling");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => root.classList.remove("page-settling")),
    );
  });
});
