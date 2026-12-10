/** For a fake query's `get`: throws what the SDK does when a read breaks off and
 * it goes on after the last document it got. It needs that document's value of
 * every field the query is ordered by, and a projected read got only what it
 * selected. */
export function expectResumable(ordered: string[], selected = ordered) {
  const missing = ordered.find((field) => !selected.includes(field));
  if (missing) {
    throw new Error(
      `Field "${missing}" is missing in the provided DocumentSnapshot.`,
    );
  }
}
