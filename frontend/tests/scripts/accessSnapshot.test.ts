// @vitest-environment node
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshot } from "../../scripts/ops/access-snapshot";

const TOKEN = "ya29.token";
const HASH = "hash-of-a-password";
const ADDRESS = "czytelnik@example.com";
const rules = readFileSync(
  fileURLToPath(new URL("../../../firestore.rules", import.meta.url)),
  "utf8",
);

const policy = (role: string, ...members: string[]) => ({
  bindings: [{ role, members }],
});

const UNGUARDED = { "run.googleapis.com/invoker-iam-disabled": "true" };
const service = (name: string, annotations = {}) => ({
  metadata: {
    name,
    labels: { "cloud.googleapis.com/location": "europe-west4" },
    annotations,
  },
});

/** What Google answers, by the end of the address; anything else is a 403. */
const ANSWERS: Record<string, unknown> = {
  "v1/projects/koryta-pl:getIamPolicy": policy("roles/owner", "user:o@x.pl"),
  "projects/koryta-pl/serviceAccounts?pageSize=100": {
    accounts: [{ name: "projects/koryta-pl/serviceAccounts/a", email: "a@x" }],
  },
  "serviceAccounts/a:getIamPolicy": policy("roles/iam.user", "user:o@x.pl"),
  "serviceAccounts/a/keys?keyTypes=USER_MANAGED": { keys: [{ name: "k" }] },
  "roles?view=FULL": {},
  "b?project=koryta-pl&projection=full": { items: [{ name: "obrazy" }] },
  "b/obrazy/iam?optionsRequestedPolicyVersion=3": policy(
    "roles/storage.objectViewer",
    "allUsers",
  ),
  "locations/-/services": {
    items: [service("strona"), service("otwarta", UNGUARDED)],
  },
  "services/otwarta:getIamPolicy": {},
  "accounts:batchGet?maxResults=1000": {
    users: [
      {
        localId: "uid-admin",
        email: ADDRESS,
        passwordHash: HASH,
        customAttributes: '{"admin":true,"datascience":true}',
      },
    ],
    nextPageToken: "2",
  },
  "accounts:batchGet?maxResults=1000&nextPageToken=2": {
    users: [{ localId: "uid-reader", email: ADDRESS, passwordHash: HASH }],
  },
  "projects/koryta-pl/releases": {
    releases: [
      {
        name: "projects/koryta-pl/releases/cloud.firestore/koryta-pl",
        rulesetName: "projects/koryta-pl/rulesets/now",
        createTime: "2026-10-24",
      },
      {
        name: "projects/koryta-pl/releases/firebase.storage/obrazy",
        rulesetName: "projects/koryta-pl/rulesets/old",
        createTime: "2025-08-01",
      },
    ],
  },
  "rulesets/now": { source: { files: [{ content: rules }] } },
  "rulesets/old": { source: { files: [{ content: "allow read, write;" }] } },
};

let folder: string;
let asked: { url: string; method: string }[];
let said: string[];

async function take(answers: Record<string, unknown>) {
  asked = [];
  said = [];
  vi.stubGlobal("fetch", async (url: string, { method }: RequestInit) => {
    asked.push({ url, method: method! });
    const found = Object.keys(answers).find((end) => url.endsWith(end));
    return found
      ? new Response(JSON.stringify(answers[found]))
      : new Response("no", { status: 403 });
  });
  await snapshot(folder, TOKEN, (line) => said.push(line));
}

beforeEach(async () => {
  folder = join(mkdtempSync(join(tmpdir(), "access-")), "now");
  await take(ANSWERS);
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(join(folder, ".."), { recursive: true });
});

const saved = (name: string) =>
  JSON.parse(readFileSync(join(folder, name), "utf8"));

describe("the snapshot of who holds which rights", () => {
  it("only reads", () => {
    expect(asked.length).toBeGreaterThan(10);
    for (const { url, method } of asked) {
      if (method !== "GET") {
        expect([method, url]).toEqual([
          "POST",
          expect.stringMatching(/:getIamPolicy$/),
        ]);
      }
    }
  });

  it("writes for its owner alone, and nobody's secret", () => {
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    const files = readdirSync(folder);
    expect(files.length).toBeGreaterThan(8);
    for (const file of files) {
      expect(statSync(join(folder, file)).mode & 0o777, file).toBe(0o600);
      const text = readFileSync(join(folder, file), "utf8");
      for (const secret of [TOKEN, HASH, ADDRESS]) {
        expect(text, file).not.toContain(secret);
      }
    }
    expect(saved("site-roles.json")).toEqual([
      {
        uid: "uid-admin",
        disabled: false,
        claims: { admin: true, datascience: true },
      },
    ]);
  });

  it("shows counts, what is open to everybody and which rules are deployed", () => {
    expect(said).toEqual([
      "project: 1 members in 1 roles",
      "service accounts: 1, 1 with a key somebody made",
      "buckets: 1",
      "  open to everybody: obrazy (roles/storage.objectViewer)",
      "services: 2",
      "  open to everybody: otwarta",
      "site accounts: 2",
      "  admin: 1",
      "  newAdmin: 0",
      "  datascience: 1",
      "  owner: 0",
      "rules released: 2",
      "  cloud.firestore/koryta-pl: of 2026-10-24, the same as firestore.rules here",
      "  firebase.storage/obrazy: of 2025-08-01, DIFFERENT from storage.rules here",
      "1 reads refused, listed in refused.json",
    ]);
  });

  it("goes on past a read it is refused, and says which", () => {
    expect(saved("refused.json")).toEqual([
      {
        url: expect.stringContaining("services/strona:getIamPolicy"),
        status: 403,
        answer: "no",
      },
    ]);
    expect(saved("services.json")).toMatchObject([
      { name: "strona", policy: null },
      { name: "otwarta", unguarded: true },
    ]);
  });

  it("does not call nothing what it was not let read", async () => {
    await take({});
    expect(said).toEqual([
      "project: refused",
      "service accounts: refused",
      "buckets: refused",
      "services: refused",
      "site accounts: refused",
      "rules released: refused",
      "7 reads refused, listed in refused.json",
    ]);
  });
});
