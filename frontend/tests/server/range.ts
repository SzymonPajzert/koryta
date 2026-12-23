/** Whether Firestore's range on a text field takes a document in. One without
 * the field is in no range on it. */
export function inRange(stored: unknown, op: string, bound: string): boolean {
  if (typeof stored !== "string") return false;
  if (op === "<") return stored < bound;
  if (op === ">=") return stored >= bound;
  throw new Error(`No fake for ${op}`);
}
