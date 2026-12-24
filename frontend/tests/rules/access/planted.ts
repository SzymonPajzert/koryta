import { Timestamp } from "firebase-admin/firestore";
import { generateChunksLower } from "../../../shared/search";
import { CONTRIBUTOR } from "./readers";

/** One of everything the site keeps, for the readers to look for.
 *
 * Each thing that is not for everybody says a word of its own, which is what
 * the test finds in an answer. The people are made up, and so are the words. */
export const PLANTED = {
  /** An unpublished person an import wrote: the name, the party, the run. */
  draft: "Szkicowa",
  draftParty: "PartiaSzkicowej",
  draftRun: "KomitetSzkicowej",
  /** One a contributor added by hand and nobody has approved. */
  added: "Dopisana",
  /** What an unapproved relation of a published person leads to. */
  hiddenTie: "UkrytaSpolka",
  /** A post a contributor added to a published person by hand. */
  addedPost: "StanowiskoDopisane",
  /** An article and a topic nobody has published. */
  draftSource: "SzkicZrodla",
  /** A person taken down. */
  removed: "Zdjety",
  /** A change to a published page that waits for a reviewer. */
  proposal: "TrescPropozycji",
  rejected: "PowodOdrzucenia",
  /** A contributor's notes, on a person and on a company. */
  note: "NotatkaOSzkicowej",
  companyNote: "NotatkaOFirmie",
  /** A comment under a page, and one that is about none. */
  comment: "TrescKomentarza",
  /** What a model read out of an article. */
  fact: "ZdanieModelu",
  /** What a contributor wrote beside their vote, and with a verdict on /qa. */
  vote: "KomentarzDoGlosu",
  verdict: "UwagaZListyZmian",
  /** Who they are: the account's id, its address, the name on it. */
  account: CONTRIBUTOR.uid,
  email: CONTRIBUTOR.email,
  name: CONTRIBUTOR.displayName,
  /** A reader's report and a request from /rodo, each with the address left
   * with it. */
  report: "TrescZgloszenia",
  contact: "zglaszajacy@example.com",
  request: "TrescWniosku",
  requester: "wnioskodawca@example.com",
  /** An administrator's reason for a decision. */
  decision: "PowodDecyzji",
  /** A crop of a declaration, the address of the form it was cut from, and the
   * date a reader typed off it. */
  crop: Buffer.from("WycinekZData").toString("base64"),
  form: "https://bip.example.com/oswiadczenie.pdf",
  reading: "1972-03-04",
  /** A page somebody's browser captured. */
  capture: "PrzechwyconaStrona",
  /** A blog post nobody has published. */
  post: "SzkicWpisu",
  /** The owner's: tasks, searches, campaigns and who gets them. */
  task: "ZadanieWlasciciela",
  search: "wpisanafraza",
  campaign: "TrescKampanii",
  subscriber: "czytelnik@example.com",
  unsubscribeToken: "TokenWypisu",
  /** What a night's job said went wrong. */
  job: "BladBiegu",
} as const;
export type Planted = keyof typeof PLANTED;

export const CROP_ID = `${"a".repeat(64)}-p0`;
export const SETTLED_CROP_ID = `${"b".repeat(64)}-p0`;
const AGREED_CROP_ID = `${"c".repeat(64)}-p0`;
const AGREED_DRAFT_CROP_ID = `${"d".repeat(64)}-p0`;
export const TODAY = new Date().toISOString().slice(0, 10);
const { uid } = CONTRIBUTOR;

type Doc = Record<string, unknown>;

/** The documents of both databases, by path. */
export function plantedDocuments(): Record<
  "koryta-pl" | "agent-tasks",
  Record<string, Doc>
> {
  const ago = (days: number) =>
    Timestamp.fromMillis(Date.now() - days * 86_400_000);
  const iso = (days: number) => ago(days).toDate().toISOString();

  const page = (type: string, name: string, fields: Doc = {}): Doc => ({
    type,
    name,
    published: true,
    revision_id: "approved",
    nameChunksLower: generateChunksLower(name, type),
    ...fields,
    stats: {
      isApproved: fields.published !== false,
      nodeGroupSize: 1,
      notesCount: 1,
      factsCount: 0,
      votes: { interesting: 1, quality: 0, humanVoted: false },
      ...(fields.stats as Doc | undefined),
    },
  });
  const ties = (...targetNodeIds: string[]) => ({
    targetNodeIds,
    currentlyEmployedTargetNodeIds: targetNodeIds,
    currentlyEmployed: true,
    experienceMonths: 12,
    latestEmploymentStart: iso(400).slice(0, 10),
    seatNodeIds: targetNodeIds,
    elections: [],
  });
  const person = (name: string, fields: Doc = {}) => {
    const approved = ties("firm", "teryt2215", "woj:22");
    return page("person", name, {
      parties: ["PSL"],
      birthDate: "1970-01-01",
      ...fields,
      stats: {
        queueTier: 1,
        edges: { approved, all: approved },
        ...(fields.stats as Doc | undefined),
      },
    });
  };
  const relation = (type: string, source: string, target: string, f: Doc) => ({
    type,
    source,
    target,
    published: true,
    revision_id: "approved",
    ...f,
  });
  const revision = (node_id: string, data: Doc, fields: Doc = {}): Doc => ({
    node_id,
    collection: "nodes",
    data,
    status: "pending",
    update_automatic: false,
    update_user: uid,
    update_time: ago(1),
    ...fields,
  });
  const byImport = { update_automatic: true, update_user: "pipeline" };
  const extract = (fields: Doc): Doc => ({
    personIds: ["draft"],
    priority: 0,
    answerCount: 0,
    rand: 0.5,
    url: PLANTED.form,
    host: "bip.example.com",
    declarationYear: 2024,
    units: [
      {
        unitName: "Wejherowo",
        teryt: "2215",
        office: "Rada gminy",
        year: 2024,
      },
    ],
    imageSize: { date: { width: 10, height: 10 } },
    ...fields,
  });
  const agreed = {
    status: "agreed",
    agreed: { kind: "date", value: "1970-01-01", by: "readers", at: ago(1) },
  };

  return {
    "koryta-pl": {
      "nodes/firm": page("place", "MPWiK", {
        isPublic: true,
        krsNumber: "0000000001",
        categories: ["szpitale"],
        supervisoryOrgan: "rada_nadzorcza",
      }),
      "nodes/UkrytaSpolka": page("place", `${PLANTED.hiddenTie} Energia`, {
        published: false,
        revision_id: null,
      }),
      "nodes/teryt22": page("region", "Województwo pomorskie", { teryt: "22" }),
      "nodes/teryt2215": page("region", "Powiat wejherowski", {
        teryt: "2215",
        stats: { people: 1, edges: { approved: ties("firm") } },
      }),
      "nodes/article": page("article", "Nowy prezes", {
        sourceURL: "https://example.com/a",
        publishedDate: ago(30),
      }),
      "nodes/draftArticle": page("article", `${PLANTED.draftSource} artykuł`, {
        published: false,
        sourceURL: "https://example.com/szkic",
      }),
      "nodes/topic": page("topic", "Temat", { user: uid }),
      "nodes/draftTopic": page("topic", `${PLANTED.draftSource} temat`, {
        published: false,
      }),
      "nodes/anna": person("Anna Nowak", {
        // Kept from before the bookkeeping fields had their names.
        user: uid,
        // As „mark only” of /api/nodes/split leaves it.
        needs_split: { reason: PLANTED.decision, at: iso(1), user: uid },
        stats: {
          edges: {
            approved: ties("firm", "teryt2215", "woj:22"),
            all: ties("firm", "teryt2215", "woj:22", "UkrytaSpolka"),
          },
          searchLine: {
            approved: { what: "MPWiK", ties: ["firm"] },
            all: { what: PLANTED.hiddenTie, ties: ["UkrytaSpolka"] },
          },
        },
        revisions: {
          has_unapproved: true,
          latest_id: `proposal_anna_${uid}_1`,
          latest_time: iso(1),
          total: 2,
        },
      }),
      "nodes/draft": person(`Ewa ${PLANTED.draft}`, {
        published: false,
        revision_id: null,
        parties: [PLANTED.draftParty],
      }),
      "nodes/added": person(`Olga ${PLANTED.added}`, {
        published: false,
        revision_id: null,
      }),
      "nodes/removed": person(`Jan ${PLANTED.removed}`, { deleted: true }),
      "nodes/post": page("article", `${PLANTED.post} o grupie`, {
        published: false,
        content: PLANTED.post,
        sourceURL: "https://koryta.pl/blog/szkic-wpisu",
        blog: {
          slug: "szkic-wpisu",
          description: PLANTED.post,
          date: TODAY,
          authors: ["Redakcja"],
        },
      }),
      "nodes/livePost": page("article", "Wpis o grupie", {
        content: "Wpis.",
        sourceURL: "https://koryta.pl/blog/wpis-o-grupie",
        blog: {
          slug: "wpis-o-grupie",
          description: "Wpis.",
          date: TODAY,
          authors: ["Redakcja"],
        },
      }),

      "edges/job": relation("employed", "anna", "firm", {
        name: "Zarząd",
        start_date: iso(400).slice(0, 10),
        references: ["article", "draftArticle"],
      }),
      "edges/addedPost": relation("employed", "anna", "firm", {
        name: PLANTED.addedPost,
        start_date: iso(50).slice(0, 10),
        published: false,
        revision_id: null,
      }),
      "edges/hiddenJob": relation("employed", "anna", "UkrytaSpolka", {
        name: "Prezes",
        start_date: iso(100).slice(0, 10),
        references: ["article"],
        published: false,
        revision_id: null,
      }),
      "edges/draftJob": relation("employed", "draft", "firm", {
        name: "Rada Nadzorcza",
        start_date: iso(300).slice(0, 10),
        references: ["article"],
        published: false,
        revision_id: null,
      }),
      "edges/draftRun": relation("election", "draft", "teryt2215", {
        name: "kandydatura",
        position: "Rada gminy",
        committee: PLANTED.draftRun,
        start_date: "2024-01-01",
        elected: true,
        published: false,
        revision_id: null,
      }),
      "edges/removedJob": relation("employed", "removed", "firm", {
        name: "Zarząd",
        start_date: iso(500).slice(0, 10),
      }),
      "edges/owner": relation("owns", "teryt2215", "firm", {}),
      "edges/seat": relation("seat", "teryt2215", "firm", {}),
      "edges/tagged": relation("tagged", "article", "topic", {}),
      "edges/taggedDraft": relation("tagged", "article", "draftTopic", {}),
      "edges/draftTagged": relation("tagged", "draftArticle", "topic", {}),
      "edges/named": relation("mentions", "article", "anna", {}),
      "edges/draftNames": relation("mentions", "draftArticle", "anna", {}),
      "edges/draftNamed": relation("mentions", "article", "draft", {
        published: false,
      }),
      "edges/member": relation("mentions", "post", "anna", {
        published: false,
      }),
      "edges/liveMember": relation("mentions", "livePost", "anna", {}),
      "edges/draftMember": relation("mentions", "livePost", "draft", {
        published: false,
      }),
      // Live relations that lead to pages nobody has published.
      "edges/hiddenOwner": relation("owns", "UkrytaSpolka", "firm", {
        references: ["article"],
      }),
      "edges/liveJobOfDraft": relation("employed", "added", "firm", {
        name: "Prokurent",
        start_date: iso(20).slice(0, 10),
        references: ["article"],
      }),
      // A year of service, up today.
      "edges/liveYearOfDraft": relation("employed", "added", "firm", {
        name: "Prokurent",
        start_date: iso(365).slice(0, 10),
        end_date: iso(10).slice(0, 10),
      }),

      "revisions/ofDraft": revision(
        "draft",
        {
          type: "person",
          name: `Ewa ${PLANTED.draft}`,
          parties: [PLANTED.draftParty],
        },
        byImport,
      ),
      "revisions/ofDraftJob": revision("draftJob", {}, byImport),
      "revisions/ofAddedPost": revision(
        "addedPost",
        { source: "anna", target: "firm", name: PLANTED.addedPost },
        { collection: "edges" },
      ),
      "revisions/ofAdded": revision("added", {
        type: "person",
        name: `Olga ${PLANTED.added}`,
      }),
      "revisions/ofRemoved": revision("removed", {
        type: "person",
        name: `Jan ${PLANTED.removed}`,
      }),
      "revisions/ofPost": revision("post", {
        type: "article",
        content: PLANTED.post,
        blog: { slug: "szkic-wpisu" },
      }),
      "revisions/ofJob": revision(
        "job",
        { source: "anna", target: "firm", name: PLANTED.proposal },
        { collection: "edges" },
      ),
      [`revisions/proposal_anna_${uid}_1`]: revision("anna", {
        type: "person",
        name: "Anna Nowak",
        content: PLANTED.proposal,
      }),
      "revisions/turnedDown": revision(
        "anna",
        { type: "person", name: "Anna Nowak" },
        {
          status: "rejected",
          reject_reason: PLANTED.rejected,
          update_time: ago(2),
        },
      ),

      [`notes/draft_${uid}`]: {
        nodeId: "draft",
        userUid: uid,
        sources: [
          {
            kind: "change_request",
            note: PLANTED.note,
            url: "https://example.com/a",
            articleNodeId: "article",
          },
        ],
        createdAt: ago(1),
        updatedAt: ago(1),
      },
      [`notes/firm_${uid}`]: {
        nodeId: "firm",
        userUid: uid,
        sources: [{ kind: "source", note: PLANTED.companyNote }],
        createdAt: ago(1),
        updatedAt: ago(1),
      },
      [`votes/draft_${uid}`]: {
        nodeId: "draft",
        userUid: uid,
        categoryVotes: { interesting: 3 },
        comment: PLANTED.vote,
        updatedAt: iso(1),
      },
      [`qaChecks/wpis_${uid}`]: {
        itemId: "wpis",
        userUid: uid,
        status: "issue",
        note: PLANTED.verdict,
      },
      "extractions/fact": {
        personNodeId: "draft",
        personNodeName: "Ewa",
        person: "Ewa",
        organization: "MPWiK",
        justification: PLANTED.fact,
        fact_type: "employment",
        tag: "v1",
        url: "https://example.com/a",
        articleUrl: "https://example.com/a",
        articleDomain: "example.com",
        createdAt: ago(1),
        stats: { votes: { humanVoted: false } },
      },
      "articlePages/capture": {
        url: "https://example.com/a",
        normalizedUrl: "example.com/a",
        domain: "example.com",
        title: PLANTED.capture,
        status: "done",
        source: "extension",
        capturedBy: uid,
        capturedAt: ago(1),
        updatedAt: ago(1),
      },
      "feedback/report": {
        kind: "bug",
        message: PLANTED.report,
        contact: PLANTED.contact,
        userUid: uid,
        adminStatus: "new",
        createdAt: iso(1),
        context: { route: "/" },
      },
      "feedback/request": {
        kind: "gdpr",
        message: PLANTED.request,
        contact: PLANTED.requester,
        request: { type: "access" },
        adminStatus: "new",
        createdAt: iso(1),
        context: { route: "/rodo" },
      },
      [`feedbackLimits/${TODAY}`]: { count: 1, day: TODAY },
      "audit/published": {
        action: "publish",
        collection: "nodes",
        target_id: "anna",
        user: uid,
        reason: PLANTED.decision,
        at: iso(1),
      },
      [`users/${uid}`]: { publicProfile: false },

      [`mail/campaign_nowiny_${uid}`]: {
        to: PLANTED.email,
        message: { subject: "Nowiny", text: PLANTED.campaign },
        delivery: { state: "SUCCESS" },
      },
      "mailCampaigns/nowiny": {
        subject: "Nowiny",
        body: PLANTED.campaign,
        ctaLabel: "",
        ctaPath: "",
        topic: "recentPeople",
        includeStats: false,
        createdAt: iso(1),
        updatedAt: iso(1),
        createdBy: uid,
        recipients: [uid],
        unsubscribed: [],
        sends: [],
      },
      [`mailTokens/${uid}`]: { token: PLANTED.unsubscribeToken },
      "newsletterSubscribers/subscriber": {
        email: PLANTED.subscriber,
        status: "confirmed",
        topics: { recentPeople: true },
        token: PLANTED.unsubscribeToken,
        confirmedAt: ago(1),
        createdAt: ago(1),
      },
      [`newsletterLimits/${TODAY}`]: { count: 1 },

      "declarationCandidacies/candidacy": {
        personIds: ["draft"],
        year: 2024,
        office: "Rada gminy",
        unitName: "Wejherowo",
        teryt: "221501",
        status: "found",
        files: 1,
        bipUrls: [PLANTED.form],
      },
      [`declarationExtracts/${CROP_ID}`]: extract({ status: "open" }),
      [`declarationExtracts/${SETTLED_CROP_ID}`]: extract({
        status: "disputed",
        answers: { readings: { [PLANTED.reading]: 1 }, unreadable: 1 },
        updatedAt: ago(1),
      }),
      [`declarationExtracts/${AGREED_CROP_ID}`]: extract({
        ...agreed,
        personIds: ["anna"],
        url: "https://bip.example.com/publiczne.pdf",
      }),
      [`declarationExtracts/${AGREED_DRAFT_CROP_ID}`]: extract({
        ...agreed,
        personIds: ["added"],
      }),
      [`declarationExtractImages/${CROP_ID}`]: {
        date: Buffer.from("WycinekZData"),
      },
      [`declarationAnswers/${SETTLED_CROP_ID}_${uid}`]: {
        uid,
        extractId: SETTLED_CROP_ID,
        verdict: "date",
        value: PLANTED.reading,
        counted: true,
        votes: true,
        at: ago(1),
        day: TODAY,
      },
      "declarationPublications/draft": {
        status: "held",
        reason: "needs_split",
        extractIds: [SETTLED_CROP_ID],
        updatedAt: ago(1),
      },
      "declarationPublications/added": {
        status: "confirmed",
        extractIds: [AGREED_DRAFT_CROP_ID],
      },
      "declarationPublications/anna": {
        status: "published",
        autoPublished: true,
        publishedAt: ago(1),
        extractIds: [AGREED_CROP_ID],
      },
      [`declarationPublishLimits/${TODAY}`]: { count: 1 },
      [`declarationReaderLimits/${TODAY}_${uid}`]: { count: 1, day: TODAY },
      [`declarationReaderFinds/${uid}_draft`]: {
        uid,
        personId: "draft",
        extractId: SETTLED_CROP_ID,
        at: ago(1),
      },
      "declarationPeople/meta": { at: iso(1) },
      "payEvidenceImages/sprawozdanie-2025": { image: Buffer.from("RIFF") },

      "activityDaily/2020-01-01": {
        version: 1,
        contributors: { [uid]: { counts: { vote: 1 } } },
      },
      "qaReleases/local": { items: {} },
      "stats/search_entry_people": {
        type: "search_entry_people",
        parties: { PSL: 1 },
        categories: { szpitale: 1 },
      },
      "edgeStatsDirty/anna": { at: ago(1) },
      "nodeContentDirty/anna": { at: ago(1) },
      "comments/onDraft": {
        content: PLANTED.comment,
        authorId: uid,
        authorName: uid,
        createdAt: iso(1),
        nodeId: "draft",
        edgeId: null,
        parentId: null,
      },
      "comments/lead": {
        content: PLANTED.comment,
        authorId: uid,
        authorName: uid,
        createdAt: iso(1),
        nodeId: null,
        edgeId: null,
        parentId: null,
      },
      "declarationLinks/given": {
        personId: "draft",
        url: "https://bip.example.com/podany.pdf",
        host: "bip.example.com",
        uid,
        day: TODAY,
        status: "new",
        createdAt: ago(1),
      },
    },

    "agent-tasks": {
      "tasks/zadanie": {
        title: PLANTED.task,
        kind: "action",
        who: "owner",
        status: "open",
        createdAt: ago(1),
        updatedAt: ago(1),
        createdBy: "owner",
        log: [],
      },
      "jobRuns/bieg": {
        job: "nightly",
        state: "failed",
        startedAt: ago(0),
        heartbeatAt: ago(0),
        finishedAt: ago(0),
        errors: [PLANTED.job],
        request: { target: "person", nodeId: "draft", name: "" },
      },
      "jobs/nightly": { lastRunId: "bieg", lastStartedAt: ago(0) },
      "searchQueries/szukane": {
        query: PLANTED.search,
        results: 0,
        unverified: 0,
        outcome: "abandon",
        signedIn: false,
        at: ago(0),
        expireAt: ago(-180),
      },
    },
  };
}
