import {
  CROP_ID,
  PLANTED,
  SETTLED_CROP_ID,
  TODAY,
  type Planted,
} from "./planted";
import { ANONYMOUS_READER_ID, CONTRIBUTOR, type Reader } from "./readers";

/** Who reads what of the site, and who may change it: a row for every route of
 * the server, every collection of the databases and every callable function.
 *
 * tests/rules/access.rules.test.ts asks each row as each of the six readers,
 * and tests/server/access-table.test.ts fails on anything that has no row. A
 * route for everybody that says a word of `PLANTED` is a decision of the
 * owner's, so its row names the day of it. */

/** The planted words an answer says, under the first reader told them. */
type Says = Partial<Record<Reader, Planted[]>>;

export type Row = {
  /** The first of `READERS` it answers. It refuses everybody before. */
  from: Reader;
  /** The addresses asked, below /api/. */
  ask: string[];
  /** What a POST is asked with: enough for it to look at who is asking. */
  body?: Record<string, unknown>;
  says: Says;
};

const read = (from: Reader, ask: string | string[], says: Says = {}): Row => ({
  from,
  ask: [ask].flat(),
  says,
});
const write = (
  from: Reader,
  address: string,
  body: Record<string, unknown> = {},
  says: Says = {},
): Row => ({ from, ask: [address], body, says });

/** What a signed-in reader is shown of the drafts on a graph. */
const DRAFTS_ON_A_GRAPH: Planted[] = [
  "draft",
  "draftParty",
  "draftRun",
  "added",
  "addedPost",
  "hiddenTie",
  "account",
  "decision",
];

export const ROUTES: Record<string, Row | Row[]> = {
  "_sitemap-urls/[source].ts": read(
    "logged out",
    ["person", "place", "article", "topic", "blog"].map(
      (source) => `_sitemap-urls/${source}`,
    ),
  ),
  "activity/feed.get.ts": read("free account", "activity/feed", {
    "free account": ["draft", "added"],
    admin: ["account", "name"],
  }),

  // The blog's editor.
  "admin/blog/group.get.ts": read("trial admin", "admin/blog/group?id=post"),
  "admin/blog/group.post.ts": write("trial admin", "admin/blog/group", {
    id: "post",
  }),
  "admin/blog/post.get.ts": read("trial admin", "admin/blog/post?id=post", {
    "trial admin": ["post"],
  }),
  "admin/blog/posts.get.ts": read("trial admin", "admin/blog/posts", {
    "trial admin": ["post"],
  }),
  "admin/blog/preview.post.ts": write("trial admin", "admin/blog/preview", {
    content: "Wpis.",
  }),
  "admin/blog/publish.post.ts": write("admin", "admin/blog/publish", {
    id: "post",
    published: true,
  }),
  "admin/blog/save.post.ts": write("trial admin", "admin/blog/save"),

  // The owner's campaigns and the searches.
  "admin/mail/audience.get.ts": read("owner", "admin/mail/audience", {
    owner: ["account", "email", "name", "subscriber"],
  }),
  "admin/mail/campaigns.get.ts": read("owner", "admin/mail/campaigns", {
    owner: ["account", "campaign"],
  }),
  "admin/mail/deliveries.get.ts": read(
    "owner",
    "admin/mail/deliveries?id=nowiny",
  ),
  "admin/mail/save.post.ts": write("owner", "admin/mail/save"),
  "admin/mail/send.post.ts": write("owner", "admin/mail/send"),
  "admin/mail/test.post.ts": write("owner", "admin/mail/test"),
  "admin/searches.get.ts": read("owner", "admin/searches", {
    owner: ["search"],
  }),

  "admin/summary.get.ts": read("trial admin", "admin/summary", {
    "trial admin": ["draft", "note", "account", "report"],
    owner: ["request"],
  }),
  "admin/waiting.get.ts": read(
    "trial admin",
    ["admin/waiting", "admin/waiting?people=true"],
    { "trial admin": ["account"] },
  ),

  "articles/[id]/mentions.post.ts": write(
    "free account",
    "articles/article/mentions",
    { add: ["anna"] },
  ),
  "articles/[id]/notes.get.ts": read("free account", "articles/article/notes", {
    "free account": ["draft", "note", "account"],
  }),
  "articles/[id]/relations.get.ts": read(
    "logged out",
    ["articles/article/relations", "articles/anna/relations"],
    { "free account": ["draft", "draftSource"] },
  ),
  "articles/[id]/topics.post.ts": write(
    "free account",
    "articles/article/topics",
    { add: ["topic"] },
  ),
  "articles/topics.get.ts": read("logged out", "articles/topics", {
    "free account": ["draftSource"],
  }),

  "blog/[slug].get.ts": read("logged out", [
    "blog/wpis-o-grupie",
    "blog/szkic-wpisu",
  ]),
  "blog/[slug]/group.get.ts": read(
    "logged out",
    ["blog/wpis-o-grupie/group", "blog/szkic-wpisu/group"],
    { "free account": ["draft", "draftParty"] },
  ),
  "blog/index.get.ts": read("logged out", "blog"),

  "comments/create.post.ts": write("free account", "comments/create", {
    nodeId: "anna",
    content: "Test",
  }),
  "comments/list.get.ts": read(
    "free account",
    ["comments/list?nodeId=draft", "comments/list?onlyLeads=true"],
    { "free account": ["comment", "account"] },
  ),

  // Reading the crops is open to everybody (decision on 2026-10-29).
  "declarations/[id]/answer.post.ts": write(
    "logged out",
    `declarations/${CROP_ID}/answer`,
    { verdict: "unreadable" },
  ),
  "declarations/[id]/images.get.ts": read(
    "free account",
    `declarations/${CROP_ID}/images`,
    { "free account": ["crop"] },
  ),
  "declarations/[id]/settle.post.ts": write(
    "trial admin",
    `declarations/${CROP_ID}/settle`,
    { verdict: "unreadable" },
  ),
  "declarations/[id]/withdraw.post.ts": write(
    "trial admin",
    `declarations/${CROP_ID}/withdraw`,
  ),
  "declarations/claim.post.ts": write("free account", "declarations/claim", {
    readerId: ANONYMOUS_READER_ID,
  }),
  "declarations/found.get.ts": read("free account", "declarations/found"),
  "declarations/next.get.ts": read("logged out", "declarations/next", {
    "logged out": ["crop", "form"],
  }),
  "declarations/overview.get.ts": read("trial admin", "declarations/overview", {
    "trial admin": ["draft", "form", "reading"],
  }),
  "declarations/people.get.ts": read("logged out", "declarations/people"),
  "declarations/progress.get.ts": read("logged out", "declarations/progress"),
  "declarations/publications/[id]/crops.get.ts": read(
    "trial admin",
    "declarations/publications/draft/crops",
  ),
  "declarations/publications/[id]/decline.post.ts": write(
    "trial admin",
    "declarations/publications/draft/decline",
  ),
  "declarations/publications/[id]/recheck.post.ts": write(
    "trial admin",
    "declarations/publications/draft/recheck",
  ),
  "declarations/publications/[id]/restore.post.ts": write(
    "trial admin",
    "declarations/publications/draft/restore",
  ),
  "declarations/publish-queued.post.ts": write(
    "trial admin",
    "declarations/publish-queued",
  ),
  "declarations/sweep.post.ts": write("data group", "declarations/sweep"),

  "edges/[id]/references.get.ts": read(
    "logged out",
    ["edges/job/references", "edges/hiddenJob/references"],
    { "free account": ["draftSource"] },
  ),
  "edges/[id]/references.post.ts": write(
    "free account",
    "edges/job/references",
    { add: ["article"] },
  ),
  "edges/byNode.get.ts": read(
    "trial admin",
    ["edges/byNode?nodeId=anna", "edges/byNode?nodeId=draft"],
    {
      "trial admin": [
        "draftParty",
        "hiddenTie",
        "addedPost",
        "draftSource",
        "post",
      ],
    },
  ),
  "edges/byReference.get.ts": read(
    "logged out",
    "edges/byReference?articleId=article",
    { "free account": ["draft", "added", "hiddenTie"] },
  ),
  "edges/create.post.ts": write("free account", "edges/create", {
    type: "connection",
    source: "anna",
    target: "draft",
  }),
  // On trial an administrator takes off drafts alone (decision on 2026-12-29).
  "edges/delete.post.ts": [
    write("admin", "edges/delete", { edge_id: "job", reason: "Test" }),
    write("trial admin", "edges/delete", {
      edge_id: "draftJob",
      reason: "Test",
    }),
  ],
  "edges/publish.post.ts": write("trial admin", "edges/publish", {
    edge_ids: ["job"],
    published: false,
  }),
  "edges/recentEmployments.get.ts": read(
    "logged out",
    "edges/recentEmployments",
  ),
  // A company's board names whoever an import or a reviewer put on it, their
  // page published or not (decision on 2026-10-24), and never says a draft's
  // party (2026-12-09).
  "edges/successions.get.ts": read(
    "logged out",
    [
      "edges/successions?companyId=firm",
      "edges/successions?personId=anna",
      "edges/successions?personId=draft",
    ],
    {
      "logged out": ["draft"],
      "free account": ["draftParty", "added", "addedPost"],
    },
  ),
  "edges/unpublished.get.ts": read("trial admin", "edges/unpublished", {
    "trial admin": ["addedPost"],
  }),
  "edges/update.post.ts": write("free account", "edges/update", {
    edge_id: "job",
    name: "Prezes",
  }),

  "extractions/[id].get.ts": read("free account", "extractions/fact", {
    "free account": ["fact"],
  }),
  // How many there are, for the stranger the page asks to sign in.
  "extractions/index.get.ts": read("logged out", "extractions", {
    "free account": ["fact"],
  }),

  "feedback/admin.post.ts": write("trial admin", "feedback/admin"),
  "feedback/create.post.ts": write("logged out", "feedback/create", {
    kind: "bug",
    message: "Test",
    context: { route: "/" },
  }),
  // A request from /rodo is the owner's to read.
  "feedback/list.get.ts": read("trial admin", "feedback/list", {
    "trial admin": ["account", "report", "contact"],
    owner: ["request", "requester"],
  }),

  "graph/article/[id].get.ts": read("logged out", "graph/article/article", {
    "free account": DRAFTS_ON_A_GRAPH,
  }),
  "graph/local/[id].get.ts": read(
    "logged out",
    [
      "graph/local/anna?distance=2&expand=draft",
      "graph/local/draft",
      "graph/local/added",
      "graph/local/firm",
    ],
    { "free account": DRAFTS_ON_A_GRAPH },
  ),
  "graph/local/[id].post.ts": write(
    "logged out",
    "graph/local/anna",
    { subjects: ["draft", "added"], distance: 2, latest: true },
    { "free account": DRAFTS_ON_A_GRAPH },
  ),
  "graph/topic/[id].get.ts": read("logged out", "graph/topic/topic", {
    "free account": DRAFTS_ON_A_GRAPH,
  }),

  // A site's icon, which our server fetches so that no browser asks Google.
  "icons/[domain].get.ts": read("logged out", "icons/example.pl"),

  "ingest/article.post.ts": write("free account", "ingest/article", {
    url: "https://example.com/nowy",
  }),
  "ingest/company.post.ts": write("data group", "ingest/company", {
    krs: "0000000002",
    name: "Nowa",
  }),
  "ingest/declarations.post.ts": write("data group", "ingest/declarations"),
  "ingest/declarations/facts.post.ts": write(
    "data group",
    "ingest/declarations/facts",
  ),
  "ingest/extraction.post.ts": write("data group", "ingest/extraction", {
    articles: [],
  }),
  // Turned away as an empty page, past the check and short of the bucket.
  "ingest/page.post.ts": write("data group", "ingest/page", {
    url: "https://example.com/a",
    html: "!",
  }),
  "ingest/pay-evidence.post.ts": write("data group", "ingest/pay-evidence"),
  "ingest/person.post.ts": write("data group", "ingest/person", {
    name: "Nowa Osoba",
    companies: [],
  }),

  "interactions/mine.get.ts": read("free account", "interactions/mine"),
  "mail/unsubscribe.get.ts": read("logged out", "mail/unsubscribe"),
  // For whoever holds the token of the mail.
  "mail/unsubscribe.post.ts": write("logged out", "mail/unsubscribe", {
    u: CONTRIBUTOR.uid,
    t: PLANTED.unsubscribeToken,
    k: "recentPeople",
  }),
  "newsletter/confirm.post.ts": write("logged out", "newsletter/confirm", {
    s: "subscriber",
    t: PLANTED.unsubscribeToken,
  }),
  "newsletter/subscribe.post.ts": write("logged out", "newsletter/subscribe", {
    email: "nowy@example.com",
    where: "home",
  }),

  "nodes/[id].get.ts": read(
    "logged out",
    ["anna", "firm", "draft", "added", "removed", "post"].map(
      (id) => `nodes/${id}`,
    ),
    {
      "free account": [
        "draft",
        "draftParty",
        "added",
        "proposal",
        "account",
        "decision",
      ],
      "trial admin": ["removed"],
    },
  ),
  "nodes/[id]/declaration-crops.get.ts": read(
    "free account",
    "nodes/draft/declaration-crops",
    { "free account": ["form"] },
  ),
  "nodes/[id]/declaration-links.post.ts": write(
    "free account",
    "nodes/draft/declaration-links",
    { url: "https://bip.example.com/podany.pdf" },
    { "free account": ["form"] },
  ),
  "nodes/[id]/declarations.get.ts": read("logged out", [
    "nodes/anna/declarations",
    "nodes/draft/declarations",
    "nodes/added/declarations",
  ]),
  "nodes/[id]/mentions.get.ts": read(
    "logged out",
    ["nodes/anna/mentions", "nodes/draft/mentions"],
    { "free account": ["draftSource"] },
  ),
  // The bait in front of a login: the name and one post, the party hidden
  // (decisions on 2026-10-14 and 2026-12-09).
  "nodes/[id]/teaser.get.ts": read(
    "logged out",
    ["nodes/draft/teaser", "nodes/added/teaser", "nodes/removed/teaser"],
    { "logged out": ["draft"] },
  ),
  "nodes/[id]/url.get.ts": read(
    "logged out",
    ["anna", "draft", "added", "removed", "post"].map(
      (id) => `nodes/${id}/url`,
    ),
  ),
  "nodes/homeLinks.get.ts": read("logged out", "nodes/homeLinks"),
  "nodes/index.get.ts": read(
    "logged out",
    [
      "nodes?type=person",
      "nodes?type=place",
      "nodes?type=article",
      "nodes?type=person&limit=10",
      "nodes?type=person&limit=10&visibility=private",
      "nodes?type=person&limit=10&place=firm",
      "nodes?type=person&limit=1&id=draft",
    ],
    {
      "free account": [
        "draft",
        "draftParty",
        "added",
        "hiddenTie",
        "draftSource",
        "account",
        "decision",
      ],
    },
  ),
  "nodes/merge.post.ts": write(
    "trial admin",
    "nodes/merge",
    {
      duplicate_id: "added",
      survivor_id: "anna",
      reason: "Test",
      dry_run: true,
    },
    { "trial admin": ["added"] },
  ),
  "nodes/publish.post.ts": write("trial admin", "nodes/publish", {
    node_id: "added",
    published: true,
  }),
  "nodes/revisions.get.ts": read("free account", "nodes/revisions", {
    "free account": [
      "draft",
      "draftParty",
      "added",
      "hiddenTie",
      "draftSource",
      "account",
      "decision",
    ],
    "trial admin": ["removed"],
  }),
  "nodes/split.post.ts": write("trial admin", "nodes/split", {
    node_id: "anna",
    reason: "Test",
    mark_only: true,
  }),

  "notes/admin.get.ts": read("trial admin", "notes/admin", {
    "trial admin": ["draft", "note", "companyNote", "account"],
  }),
  "notes/admin.post.ts": write("trial admin", "notes/admin"),

  "ops/jobs.get.ts": read("data group", "ops/jobs", {
    "data group": ["capture", "job"],
  }),
  "ops/jobs/requests.get.ts": read(
    "data group",
    "ops/jobs/requests?node=draft",
  ),
  "ops/jobs/requests.post.ts": write("data group", "ops/jobs/requests"),
  "ops/jobs/runs/[id].get.ts": read(
    "data group",
    ["ops/jobs/runs/bieg", "ops/jobs/runs/capture"],
    { "data group": ["capture", "job"] },
  ),
  "ops/jobs/runs/[id]/dispatch.post.ts": write(
    "data group",
    "ops/jobs/runs/bieg/dispatch",
  ),
  "ops/tasks/create.post.ts": write("owner", "ops/tasks/create"),
  "ops/tasks/list.get.ts": read("owner", "ops/tasks/list", { owner: ["task"] }),
  "ops/tasks/read.get.ts": read("owner", "ops/tasks/read?id=zadanie", {
    owner: ["task"],
  }),
  "ops/tasks/update.post.ts": write("owner", "ops/tasks/update"),
  "ops/tasks/words.get.ts": read("owner", "ops/tasks/words"),

  "pages/[id].get.ts": read("data group", "pages/capture", {
    "data group": ["account", "capture"],
  }),
  "pages/index.get.ts": read("data group", "pages", {
    "data group": ["account", "capture"],
  }),
  "pay-2025.get.ts": read("logged out", "pay-2025"),
  "pay-evidence/[id].get.ts": read(
    "logged out",
    "pay-evidence/sprawozdanie-2025",
  ),
  "qa/order.get.ts": read("logged out", "qa/order"),

  "revisions/[id].get.ts": read(
    "free account",
    ["ofDraft", "ofAdded", "ofJob", "ofRemoved", "ofPost", "turnedDown"].map(
      (id) => `revisions/${id}`,
    ),
    {
      "free account": [
        "draft",
        "draftParty",
        "added",
        "proposal",
        "rejected",
        "account",
      ],
      "trial admin": ["removed", "post"],
    },
  ),
  "revisions/approve.post.ts": write("trial admin", "revisions/approve", {
    revision_id: "ofAdded",
  }),
  "revisions/byNode.get.ts": read(
    "free account",
    ["anna", "draft", "added", "removed", "post"].map(
      (id) => `revisions/byNode?nodeId=${id}`,
    ),
    {
      "free account": [
        "draft",
        "draftParty",
        "added",
        "proposal",
        "rejected",
        "account",
      ],
      "trial admin": ["removed", "post"],
    },
  ),
  "revisions/create.post.ts": write("free account", "revisions/create", {
    node_id: "anna",
    name: "Anna Nowak",
    content: "Opis.",
  }),
  "revisions/mine.get.ts": read("free account", "revisions/mine"),
  "revisions/node.get.ts": read(
    "free account",
    ["anna", "draft", "added", "removed", "post", "job"].map(
      (id) => `revisions/node?nodeId=${id}`,
    ),
    {
      "free account": [
        "draft",
        "draftParty",
        "added",
        "proposal",
        "rejected",
        "account",
      ],
      "trial admin": ["removed", "post", "email", "name"],
    },
  ),
  "revisions/pendingEdges.get.ts": read(
    "trial admin",
    "revisions/pendingEdges",
    { "trial admin": ["proposal", "account"] },
  ),
  "revisions/queue.get.ts": read(
    "trial admin",
    ["revisions/queue", "revisions/queue?status=all&automatic=all"],
    {
      "trial admin": [
        "draft",
        "draftParty",
        "added",
        "addedPost",
        "removed",
        "proposal",
        "rejected",
        "post",
        "account",
        "email",
        "name",
      ],
    },
  ),
  "revisions/reject.post.ts": write("trial admin", "revisions/reject", {
    revision_id: "ofAdded",
    reason: "Test",
  }),
  "revisions/relations.get.ts": read(
    "trial admin",
    ["revisions/relations?nodeId=anna", "revisions/relations?nodeId=draft"],
    {
      "trial admin": [
        "draftRun",
        "addedPost",
        "hiddenTie",
        "draftSource",
        "proposal",
        "post",
        "account",
        "email",
        "name",
      ],
    },
  ),

  // The search names people whose pages are not published to whoever types a
  // name (decision on 2026-10-20), and lists none where nothing is typed.
  "search.get.ts": [
    read(
      "logged out",
      ["Szkicow", "Dopisan", "Zdjet", "UkrytaSpolk", "SzkicWpis", "Nowak"].map(
        (typed) => `search?q=${typed}`,
      ),
      { "logged out": ["draft", "added"], "free account": ["hiddenTie"] },
    ),
    read("logged out", "search?q=", {
      "free account": ["draft", "added", "hiddenTie"],
    }),
  ],
  "search/log.post.ts": write("logged out", "search/log", {
    query: "nowak",
    results: 1,
    unverified: 0,
    outcome: "abandon",
  }),

  // Contributors go by the name they chose, or by none.
  "stats/activity.get.ts": read("logged out", "stats/activity", {
    "trial admin": ["account", "email", "name"],
  }),
  "stats/automatic.get.ts": read("logged out", "stats/automatic"),
  "stats/computeNodes.post.ts": write("data group", "stats/computeNodes"),
  "stats/contributions.get.ts": read("free account", "stats/contributions"),
  "stats/database.get.ts": read("logged out", "stats/database"),
  "stats/homeTimeline.get.ts": read("logged out", "stats/homeTimeline"),
  "stats/hospitals.get.ts": read("logged out", "stats/hospitals"),
  "stats/partyStack.get.ts": read("logged out", "stats/partyStack"),
  // Counted behind a filter, one person's draft gives its party away.
  "stats/progress.get.ts": [
    read("logged out", "stats/progress"),
    read("free account", "stats/progress?place=firm&parties=PSL"),
  ],
  "stats/queueTiers.get.ts": read("logged out", "stats/queueTiers"),
  "stats/regions.get.ts": read("logged out", "stats/regions"),
  "stats/searchEntries.get.ts": read("logged out", "stats/searchEntries"),

  "topics/[id].get.ts": read(
    "logged out",
    ["topics/topic", "topics/draftTopic"],
    { "free account": ["draftSource", "account"] },
  ),
  "topics/[id]/approve.post.ts": write("trial admin", "topics/topic/approve"),
  "topics/index.get.ts": read("logged out", "topics", {
    "free account": ["draftSource"],
  }),
  "users/lookup.get.ts": read(
    "trial admin",
    `users/lookup?uids=${CONTRIBUTOR.uid}`,
    { "trial admin": ["email", "name"] },
  ),
};

/** The functions a browser calls, by the first reader each works for. */
export const CALLABLES: Record<string, Reader> = {
  getPageMeta: "free account",
};

/** What answers a browser past server/api, a route or a middleware, by its file
 * below server/ and the first reader it is for. Nothing does yet. */
export const PAST_THE_API: Record<string, Reader> = {};

/** A collection as the database rules leave it to a browser, past the API. */
export type Shelf = {
  /** A document stored there, somebody else's where they are anybody's. */
  document: string;
  /** The first reader given it. Nobody is, where this is absent. */
  read?: Reader;
  /** One of the reader's own, which any account may write and read back. */
  own?: (uid: string) => { document: string; data: Record<string, unknown> };
};

/** Collections no browser reads or writes, whoever is signed in. */
const shut = (...documents: string[]): Record<string, Shelf> =>
  Object.fromEntries(
    documents.map((document) => [document.split("/")[0]!, { document }]),
  );
const { uid } = CONTRIBUTOR;

export const COLLECTIONS: Record<string, Shelf | Shelf[]> = {
  // Notes on a person are for whoever is signed in, as the drafts are. One on
  // anything else is public, and its id and `userUid` name its author's account.
  notes: [
    {
      document: `notes/draft_${uid}`,
      read: "free account",
      own: (reader) => ({
        document: `notes/anna_${reader}`,
        data: { nodeId: "anna", userUid: reader, sources: [] },
      }),
    },
    { document: `notes/firm_${uid}`, read: "logged out" },
  ],
  // The scoring models' scores are votes too. The data group's upload looks them
  // up and replaces them (writes.rules.test.ts), so it is given everybody's.
  votes: {
    document: `votes/draft_${uid}`,
    read: "data group",
    own: (reader) => ({
      document: `votes/anna_${reader}`,
      data: {
        nodeId: "anna",
        userUid: reader,
        categoryVotes: { interesting: 1 },
      },
    }),
  },
  users: {
    document: `users/${uid}`,
    own: (reader) => ({
      document: `users/${reader}`,
      data: { publicProfile: true },
    }),
  },
  qaChecks: {
    document: `qaChecks/wpis_${uid}`,
    read: "free account",
    own: (reader) => ({
      document: `qaChecks/wpis_${reader}`,
      data: { itemId: "wpis", userUid: reader, status: "ok" },
    }),
  },
  extractions: { document: "extractions/fact", read: "data group" },
  articlePages: { document: "articlePages/capture", read: "data group" },

  ...shut(
    "activityDaily/2020-01-01",
    "audit/published",
    "comments/onDraft",
    `declarationAnswers/${SETTLED_CROP_ID}_${uid}`,
    "declarationCandidacies/candidacy",
    `declarationExtractImages/${CROP_ID}`,
    `declarationExtracts/${CROP_ID}`,
    "declarationLinks/given",
    "declarationPeople/meta",
    "declarationPublications/draft",
    `declarationPublishLimits/${TODAY}`,
    `declarationReaderFinds/${uid}_draft`,
    `declarationReaderLimits/${TODAY}_${uid}`,
    "edges/job",
    "edgeStatsDirty/anna",
    "feedback/report",
    `feedbackLimits/${TODAY}`,
    `mail/campaign_nowiny_${uid}`,
    "mailCampaigns/nowiny",
    `mailTokens/${uid}`,
    `newsletterLimits/${TODAY}`,
    "newsletterSubscribers/subscriber",
    "nodeContentDirty/anna",
    "nodes/anna",
    "payEvidenceImages/sprawozdanie-2025",
    "qaReleases/local",
    "revisions/ofDraft",
    "stats/search_entry_people",
  ),
};

/** The collections of the owner's database, `agent-tasks`. */
export const OPS_COLLECTIONS: Record<string, Shelf> = shut(
  "jobRuns/bieg",
  "jobs/nightly",
  "searchQueries/szukane",
  "tasks/zadanie",
);
