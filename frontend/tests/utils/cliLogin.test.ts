import { describe, expect, it } from "vitest";
import { callbackProblem, cliLoginProblem } from "~/utils/cliLogin";

describe("cliLoginProblem", () => {
  it("counts the login done when the command sends its state back", () => {
    expect(
      cliLoginProblem({ reached: true, status: 200, state: "s" }, "s"),
    ).toBe(null);
  });

  it("does not, when something else answered on the port", () => {
    // An earlier run's listener answers "OK", with no state at all.
    expect(cliLoginProblem({ reached: true, status: 200 }, "s")).toBe(
      "not-the-command",
    );
    expect(
      cliLoginProblem({ reached: true, status: 200, state: "other" }, "s"),
    ).toBe("not-the-command");
  });

  it("takes a 2xx at its word from a command that sent no state", () => {
    expect(cliLoginProblem({ reached: true, status: 200 }, undefined)).toBe(
      null,
    );
  });

  it("tells a command waiting for another login from a refusal", () => {
    expect(cliLoginProblem({ reached: true, status: 409 }, "s")).toBe(
      "another-login",
    );
    expect(cliLoginProblem({ reached: true, status: 400 }, "s")).toBe(
      "refused",
    );
  });

  it("says so when nothing answered", () => {
    expect(cliLoginProblem({ reached: false }, "s")).toBe("unreachable");
  });
});

describe("callbackProblem", () => {
  it("takes a localhost callback", () => {
    expect(callbackProblem("http://localhost:8085")).toBe(null);
    expect(callbackProblem("http://127.0.0.1:8085")).toBe(null);
  });

  it("refuses a missing, malformed or remote one", () => {
    expect(callbackProblem(undefined)).toMatch(/no callback/);
    expect(callbackProblem("not a url")).toMatch(/not an address/);
    expect(callbackProblem("https://evil.example/collect")).toMatch(
      /on localhost/,
    );
  });
});
