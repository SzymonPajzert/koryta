/** What /cli-login makes of its link and of the command's answer.
 *
 * The command (data/pipelines/src/stores/auth.py) listens on a localhost port
 * and puts a random `state` in the link. It takes a token posted with that
 * state and answers with it, and only that answer says the token reached the
 * command that opened the page: anything else on the port, such as an earlier
 * run still waiting or a tunnel to another machine, would take a token too. A
 * link without a state comes from a command older than that, and its 2xx is
 * taken at its word. */

/** The command's answer to the post, or that nothing answered at all. */
export type CliAnswer =
  { reached: false } | { reached: true; status: number; state?: unknown };

/** Why the command that opened the page did not get the token. */
export type CliProblem =
  "unreachable" | "another-login" | "refused" | "not-the-command";

export function cliLoginProblem(
  answer: CliAnswer,
  state: string | undefined,
): CliProblem | null {
  if (!answer.reached) return "unreachable";
  if (answer.status === 409) return "another-login";
  if (answer.status < 200 || answer.status >= 300) return "refused";
  if (state !== undefined && answer.state !== state) return "not-the-command";
  return null;
}

/** Why the link's callback cannot be posted to; null for a local address. */
export function callbackProblem(callback: string | undefined): string | null {
  if (!callback) {
    return "The link has no callback. Open the one the command printed.";
  }
  let url: URL;
  try {
    url = new URL(callback);
  } catch {
    return "The link's callback is not an address.";
  }
  // The token goes only to this computer, never to a site.
  if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    return "The link's callback must be on localhost.";
  }
  return null;
}
