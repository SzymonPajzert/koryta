/** What Nitro imports by itself into the server utils that scripts read. Only
 * these: tsx imports nothing by itself, so a script that takes any other of
 * Nitro's names without importing it breaks when it runs, and the typecheck
 * has to say so. */
declare const createError: typeof import("h3").createError;
declare const getRequestHeader: typeof import("h3").getRequestHeader;
declare const useEvent: typeof import("nitropack/runtime").useEvent;
