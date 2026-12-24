import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Who holds which rights in the project, saved as files for one person.
 *
 * The project's policy, its service accounts, buckets and services with theirs,
 * the accounts that hold a role on the site, and the database and Storage rules
 * that are deployed, with whether they are the ones in this checkout.
 *
 * It only reads: every request is a GET, or the `getIamPolicy` call, which for
 * a project and a service account is a POST. The files go to a new folder below
 * ~/koryta-access, for its owner alone, and never into this public checkout.
 * They name the members of the policies and hold no secret: the token stays in
 * this process, and of a site account only its id and role are kept. The screen
 * gets counts.
 *
 * Usage, from frontend/, where `gcloud` is signed in as the project's owner:
 *   npx tsx scripts/ops/access-snapshot.ts
 */

const PROJECT = "koryta-pl";
const EVERYBODY = ["allUsers", "allAuthenticatedUsers"];
/** A service that is not asked who calls it, whatever its policy says. */
const UNGUARDED = "run.googleapis.com/invoker-iam-disabled";

/** Each release of rules, by how its name starts, and its file here. */
const RULES_FILES = {
  "cloud.firestore/koryta-pl": "firestore.rules",
  "cloud.firestore/agent-tasks": "firestore.ops.rules",
  "firebase.storage/": "storage.rules",
};

type Policy = { bindings?: { role: string; members?: string[] }[] };
type ServiceAccount = { name: string; email: string; disabled?: boolean };
type Service = {
  metadata: {
    name: string;
    labels: Record<string, string>;
    annotations?: Record<string, string>;
  };
};
type SiteAccount = {
  localId: string;
  disabled?: boolean;
  /** JSON: the claims a token of theirs carries. */
  customAttributes?: string;
};
type Release = {
  name: string;
  rulesetName: string;
  createTime: string;
  updateTime?: string;
};

const everybodysRoles = (policy: Policy | null) =>
  (policy?.bindings ?? [])
    .filter(({ members }) => members?.some((m) => EVERYBODY.includes(m)))
    .map(({ role }) => role);

export async function snapshot(
  folder: string,
  token: string,
  say: (line: string) => void,
): Promise<void> {
  mkdirSync(folder, { recursive: true });
  chmodSync(folder, 0o700);
  const save = (name: string, value: unknown) =>
    writeFileSync(
      join(folder, name),
      typeof value === "string" ? value : JSON.stringify(value, null, 2),
      { mode: 0o600 },
    );
  const refused: { url: string; status: number; answer: string }[] = [];

  /** The answer, or null for a refusal, which is noted and not the end. */
  async function read<Answer>(url: string, policy = false) {
    const response = await fetch(url, {
      method: policy ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "x-goog-user-project": PROJECT,
      },
      body: policy ? '{"options":{"requestedPolicyVersion":3}}' : undefined,
    });
    const answer = await response.text();
    if (response.ok) return JSON.parse(answer) as Answer;
    refused.push({ url, status: response.status, answer });
    return null;
  }
  const policyOf = (url: string) => read<Policy>(`${url}:getIamPolicy`, true);

  /** Every page of a list, each item with what `more` reads about it. */
  async function list<Item, Full = Item>(
    url: string,
    field: string,
    more: (item: Item) => Full | Promise<Full> = (item) => item as never,
    next = "pageToken",
  ): Promise<Full[] | null> {
    const found: Item[] = [];
    let page: string | undefined;
    do {
      const address = new URL(url);
      if (page) address.searchParams.set(next, page);
      const answer = await read<Record<string, unknown>>(address.href);
      if (!answer) return null;
      found.push(...((answer[field] as Item[] | undefined) ?? []));
      page = answer.nextPageToken as string | undefined;
    } while (page);
    return Promise.all(found.map(more));
  }

  const project = await policyOf(
    `https://cloudresourcemanager.googleapis.com/v1/projects/${PROJECT}`,
  );
  save("project-policy.json", project);
  const grants = project?.bindings ?? [];
  const members = new Set(grants.flatMap(({ members = [] }) => members));
  say(
    `project: ${project ? `${members.size} members in ${grants.length} roles` : "refused"}`,
  );

  const iam = "https://iam.googleapis.com/v1";
  const accounts = await list(
    `${iam}/projects/${PROJECT}/serviceAccounts?pageSize=100`,
    "accounts",
    async ({ name, email, disabled = false }: ServiceAccount) => ({
      email,
      disabled,
      // Who may act as it, and the keys somebody made for it: when each was
      // made and runs out, which is all the API tells of one.
      policy: await policyOf(`${iam}/${name}`),
      keys: await list(`${iam}/${name}/keys?keyTypes=USER_MANAGED`, "keys"),
    }),
  );
  save("service-accounts.json", accounts);
  save(
    "custom-roles.json",
    await list(`${iam}/projects/${PROJECT}/roles?view=FULL`, "roles"),
  );
  const keyed = accounts?.filter(({ keys }) => keys?.length) ?? [];
  say(
    `service accounts: ${accounts ? `${accounts.length}, ${keyed.length} with a key somebody made` : "refused"}`,
  );

  const storage = "https://storage.googleapis.com/storage/v1/b";
  const buckets = await list(
    `${storage}?project=${PROJECT}&projection=full`,
    "items",
    async (bucket: { name: string }) => ({
      ...bucket,
      policy: await read<Policy>(
        `${storage}/${bucket.name}/iam?optionsRequestedPolicyVersion=3`,
      ),
    }),
  );
  save("buckets.json", buckets);
  say(`buckets: ${buckets?.length ?? "refused"}`);
  for (const { name, policy } of buckets ?? []) {
    const roles = everybodysRoles(policy);
    if (roles.length) say(`  open to everybody: ${name} (${roles.join(", ")})`);
  }

  const run = "https://run.googleapis.com";
  const services = await list(
    `${run}/v1/projects/${PROJECT}/locations/-/services`,
    "items",
    async ({ metadata: { name, labels, annotations } }: Service) => {
      const region = labels["cloud.googleapis.com/location"];
      return {
        name,
        region,
        unguarded: annotations?.[UNGUARDED] === "true",
        policy: await read<Policy>(
          `${run}/v2/projects/${PROJECT}/locations/${region}/services/${name}:getIamPolicy`,
        ),
      };
    },
  );
  save("services.json", services);
  say(`services: ${services?.length ?? "refused"}`);
  for (const { name, unguarded, policy } of services ?? []) {
    if (unguarded || everybodysRoles(policy).length) {
      say(`  open to everybody: ${name}`);
    }
  }

  // The answer holds everybody's address and the hash of their password. None
  // of it is kept.
  const site = await list(
    `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:batchGet?maxResults=1000`,
    "users",
    ({ localId, disabled = false, customAttributes }: SiteAccount) => ({
      uid: localId,
      disabled,
      claims: JSON.parse(customAttributes || "{}") as Record<string, unknown>,
    }),
    "nextPageToken",
  );
  const roles = site?.filter(({ claims }) =>
    Object.values(claims).some(Boolean),
  );
  save("site-roles.json", roles ?? null);
  say(`site accounts: ${site?.length ?? "refused"}`);
  for (const claim of ["admin", "newAdmin", "datascience", "owner"]) {
    const holding = roles?.filter(({ claims }) => claims[claim] === true);
    if (holding) say(`  ${claim}: ${holding.length}`);
  }

  const rules = "https://firebaserules.googleapis.com/v1";
  const releases = await list<Release>(
    `${rules}/projects/${PROJECT}/releases`,
    "releases",
  );
  save("rules-releases.json", releases);
  say(`rules released: ${releases?.length ?? "refused"}`);
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  for (const { name, rulesetName, ...times } of releases ?? []) {
    const release = name.replace(`projects/${PROJECT}/releases/`, "");
    const ruleset = await read<{ source: { files: { content: string }[] } }>(
      `${rules}/${rulesetName}`,
    );
    if (!ruleset) continue;
    const text = ruleset.source.files.map(({ content }) => content).join("\n");
    save(`${release.replaceAll("/", "__")}.rules`, text);
    const file = Object.entries(RULES_FILES).find(([start]) =>
      release.startsWith(start),
    )?.[1];
    const verdict = !file
      ? "no file of this repository"
      : readFileSync(root + file, "utf8").trim() === text.trim()
        ? `the same as ${file} here`
        : `DIFFERENT from ${file} here`;
    say(`  ${release}: of ${times.updateTime ?? times.createTime}, ${verdict}`);
  }

  save("refused.json", refused);
  if (refused.length) {
    say(`${refused.length} reads refused, listed in refused.json`);
  }
}

async function main() {
  const token = execFileSync("gcloud", ["auth", "print-access-token"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
  const now = new Date().toISOString().slice(0, 19).replaceAll(":", "");
  const folder = join(homedir(), "koryta-access", now);
  await snapshot(folder, token, console.log);
  console.log(`Saved in ${folder}`);
}

if (process.argv[1]?.endsWith("access-snapshot.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
