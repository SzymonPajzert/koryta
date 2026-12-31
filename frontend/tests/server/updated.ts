/** The document `stored` is once `update` has written `fields` onto it, for a
 * test that asks about the page rather than the write. `gone` is what the
 * file's fake answers for `FieldValue.delete()`. */
export function updated(
  stored: Record<string, unknown>,
  fields: Record<string, unknown>,
  gone?: unknown,
): Record<string, unknown> {
  const after = { ...stored };
  for (const [path, value] of Object.entries(fields)) {
    const names = path.split(".");
    const last = names.pop()!;
    let holder = after;
    for (const name of names) {
      const inner = { ...(holder[name] as Record<string, unknown>) };
      holder[name] = inner;
      holder = inner;
    }
    if (gone !== undefined && value === gone) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete holder[last];
    } else {
      holder[last] = value;
    }
  }
  return after;
}
