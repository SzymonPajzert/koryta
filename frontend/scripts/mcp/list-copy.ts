/** The task list as last read, in a file that the agent sessions of one machine
 * share: each starts from it and reads only what changed since (`ops-store.ts`).
 *
 * A file that is missing, cut short, of another shape or a day old is no copy,
 * and the list is read whole. A day, because a task changed by hand or brought
 * back from a backup does not show that it changed.
 *
 * Only its user may read it: a task may name a rules hole or research about a
 * person. Sessions on older code use the same file, so another shape of it
 * takes another name.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

const WHOLE_EVERY = 24 * 60 * 60_000;

const copySchema = z.object({
  /** When all of it was last read, in milliseconds by this machine's clock. */
  wholeAt: z.number(),
  /** The moment it shows, by the database's clock. */
  readTime: z.string().datetime(),
  /** Every task as stored, with the fields this code does not know. */
  docs: z.array(
    z.object({ id: z.string(), data: z.record(z.string(), z.unknown()) }),
  ),
});

export type ListCopy = z.infer<typeof copySchema>;

/** The copy in `file`, if it can be started from at `now`. */
export function loadCopy(file: string, now: number): ListCopy | undefined {
  try {
    const copy = copySchema.parse(JSON.parse(readFileSync(file, "utf8")));
    const age = now - copy.wholeAt;
    return age >= 0 && age < WHOLE_EVERY ? copy : undefined;
  } catch {
    return undefined;
  }
}

/** Puts `copy` in the place of the one in `file`, all at once: a session that
 * reads it meanwhile gets the one or the other. */
export function saveCopy(file: string, copy: ListCopy): void {
  const part = `${file}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(part, JSON.stringify(copy), { mode: 0o600 });
    renameSync(part, file);
  } catch {
    // The next read is of everything, as it is without a file.
  }
}
