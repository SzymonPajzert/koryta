/** What the vi.mock factories of the PersonFacts*.test.ts files hand the
 * section: in a module of its own, with no app code, so that it is loaded
 * before the section is. */
import { vi } from "vitest";
import { ref } from "vue";
import type { Note } from "../../../shared/model";

export const currentUser = ref<{ uid: string } | null>({ uid: "reader" });
/** The listener this section must never open. Spied rather than asserted on by
 * component name: an auto-imported component answers to more than one, and a
 * `findComponent` that never matches passes whatever the section renders. */
export const useVotes = vi.fn();
/** The reader's note, which „Dodaj do notatki” writes into. Stubbed because the
 * real one reaches for a Firebase app this environment has none of; what the
 * entry it writes looks like is `AddToNoteButton.test.ts`. */
export const userNote = ref<Note | null>(null);
export const saveNote = vi.fn().mockResolvedValue(undefined);
