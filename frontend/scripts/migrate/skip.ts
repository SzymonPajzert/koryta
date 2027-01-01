/** The ids every `--skip <id>[,<id>...]` of a command line names: the
 * documents a migration is to leave as they are. */
export function skippedIds(argv: readonly string[]): Set<string> {
  return new Set(
    argv
      .filter((_, i) => argv[i - 1] === "--skip")
      .flatMap((ids) => ids.split(","))
      .map((id) => id.trim())
      .filter(Boolean),
  );
}
