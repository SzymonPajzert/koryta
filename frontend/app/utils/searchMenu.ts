/** The size the search box's results menu opens at, chosen so that it never
 * has to move or grow sideways once results arrive.
 *
 * They arrive more than half a second after the last key, so whatever the menu
 * does then counts as a layout shift against the page. Left to Vuetify, a menu
 * taller than the room under the field is moved rather than shrunk - flipped
 * over the field or slid up across it - and on a phone a long name widens it
 * to the screen's margins, which moves its left edge. */

/** VAutocomplete's own cap: six rows. */
export const SEARCH_MENU_MAX_HEIGHT = 310;

/** Two rows. With less room than that under the field Vuetify is left to find
 * the menu a place, over the field or above it: a phone on its side with the
 * keyboard up has none. */
export const SEARCH_MENU_MIN_HEIGHT = 96;

/** What Vuetify keeps between an overlay and the edge of the screen. */
export const SEARCH_MENU_MARGIN = 12;

/** A 90-character register name in two lines. */
export const SEARCH_MENU_MAX_WIDTH = 520;

/** Vuetify's `sm`: on a narrower screen the menu takes the screen's width. */
const PHONE_SCREEN = 600;

/** With no `width`, the field's own. */
export type SearchMenuSize = { maxHeight: number; width: number | undefined };

/** The room under the field, as `searchMenuSize` is told of it. */
export function searchMenuRoom(
  fieldBottom: number,
  seenBottom: number,
): number {
  return Math.floor(seenBottom - fieldBottom - SEARCH_MENU_MARGIN);
}

/**
 * @param fieldBottom where the field ends, from the top of the window
 * @param seenBottom where what the reader can see ends, which on a phone is the
 *   top of the keyboard rather than the bottom of the window
 * @param screenWidth the window's width without its scrollbar
 */
export function searchMenuSize(
  fieldBottom: number,
  seenBottom: number,
  screenWidth: number,
): SearchMenuSize {
  const room = searchMenuRoom(fieldBottom, seenBottom);
  const maxHeight =
    room < SEARCH_MENU_MIN_HEIGHT
      ? SEARCH_MENU_MAX_HEIGHT
      : Math.min(SEARCH_MENU_MAX_HEIGHT, room);
  const width =
    screenWidth < PHONE_SCREEN
      ? Math.min(SEARCH_MENU_MAX_WIDTH, screenWidth - 2 * SEARCH_MENU_MARGIN)
      : undefined;
  return { maxHeight, width };
}
