/** The waits of the search fields (OmniSearch, EntityPicker), read on every
 * use: a test shortens them instead of sleeping through them.
 *
 * `debounceMs`: after the last keystroke, before the field asks the server.
 * `clearPickMs`: after the search box is emptied, before the picked row is
 * let go, so that the menu does not jump while it closes. */
export const searchTiming = { debounceMs: 300, clearPickMs: 300 };
