import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  baseNodeFields,
  withoutInternalFields,
} from "../../../../server/utils/revisions";
import { getUser } from "../../../../server/utils/auth";
import handler from "../../../../server/api/revisions/create.post";
import { BLOG_EDITOR_ONLY } from "../../../../shared/blog";

const mockSet = vi.fn();
const mockCommit = vi.fn();
const mockDoc = vi.fn();
/** What `revisions/<deterministic id>` holds. Empty unless a test says the
 * caller has proposed this before. */
const mockGet = vi.fn();
/** The pages that carry each KRS number, as the duplicate check queries them.
 * None unless a test puts one there. */
let pagesByKrs: Record<
  string,
  { id: string; data: Record<string, unknown> }[]
> = {};
const mockWhere = vi.fn((_field: string, _op: string, krs: string) => ({
  get: async () => ({
    docs: (pagesByKrs[krs] ?? []).map((page) => ({
      id: page.id,
      data: () => page.data,
    })),
  }),
}));
const mockDb = {
  collection: vi.fn(() => ({ doc: mockDoc, where: mockWhere })),
  batch: vi.fn(() => ({ set: mockSet, commit: mockCommit })),
};

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(() => mockDb),
  Timestamp: { now: () => "timestamp" },
}));

vi.mock("firebase-admin/app", () => ({ getApp: vi.fn() }));

vi.mock("../../../../server/utils/auth", () => ({
  getUser: vi.fn().mockResolvedValue({ uid: "test-user-id" }),
}));

vi.mock("../../../../server/utils/revisions", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../../server/utils/revisions")
  >()),
  baseNodeFields: vi.fn().mockResolvedValue({}),
}));

const { mockReadBody } = vi.hoisted(() => {
  const mockReadBody = vi.fn();
  globalThis.readBody = mockReadBody;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) => err;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
  return { mockReadBody };
});

/** The revision document the handler wrote. */
function writtenRevision() {
  return mockSet.mock.calls[0]![1];
}

/** The node document the handler wrote, when it created one. The revision is
 * written first, so the node is the second `set`. */
function writtenNode() {
  return mockSet.mock.calls[1]?.[1];
}

describe("api/revisions/create, place edits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue({ exists: false });
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "generated-id",
      get: mockGet,
    }));
  });

  it("records who answered the ownership question", async () => {
    // The marker is what stops the next company ingest, which has no way of
    // seeing a spółka akcyjna's shareholders, from writing its guess over this.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Małopolska Agencja Rozwoju Regionalnego",
      isPublic: false,
    });
    mockReadBody.mockResolvedValue({
      node_id: "marr",
      name: "Małopolska Agencja Rozwoju Regionalnego",
      isPublic: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      type: "place",
      isPublic: true,
      isPublicSource: "manual",
    });
  });

  it("leaves an unanswered question unanswered", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Ministerstwo Infrastruktury",
    });
    // The description is what this proposal is really for. Something has to
    // change, or the handler turns it down as a restatement of the entry.
    mockReadBody.mockResolvedValue({
      node_id: "ministerstwo",
      name: "Ministerstwo Infrastruktury",
      content: "Resort odpowiedzialny za kolej.",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).not.toHaveProperty("isPublic");
    expect(writtenRevision().data).not.toHaveProperty("isPublicSource");
  });

  it("records that a person set the categories, so an ingest leaves them", async () => {
    // The pipelines derive categories from PKD codes, and a code says what a
    // company does rather than what sector it is in. Whoever corrected it on
    // the page outranks them, and the marker is what `ingest/company` checks.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "PKP Informatyka",
      categories: [],
    });
    mockReadBody.mockResolvedValue({
      node_id: "pkp-informatyka",
      name: "PKP Informatyka",
      categories: ["koleje"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      type: "place",
      categories: ["koleje"],
      categoriesSource: "manual",
    });
  });

  it("pins an emptied category set as firmly as a filled one", async () => {
    // Clearing is the only way to correct a company the pipelines filed under
    // the wrong sector - Kopalnia Wapienia Czatkowice declares rail freight
    // because it owns a siding - so an empty array has to set the marker too.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Kopalnia Wapienia Czatkowice",
      categories: ["koleje"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "czatkowice",
      name: "Kopalnia Wapienia Czatkowice",
      categories: [],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      categories: [],
      categoriesSource: "manual",
    });
  });

  it("does not claim a person set categories they never mentioned", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Szpital Powiatowy",
      categories: ["szpitale"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "szpital",
      name: "Szpital Powiatowy w Wołowie",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    // The stored set is still carried through - a revision is a whole snapshot
    // - but nothing claims a person decided it.
    expect(writtenRevision().data).toMatchObject({ categories: ["szpitale"] });
    expect(writtenRevision().data).not.toHaveProperty("categoriesSource");
  });

  it("keeps the owner the entry carries, whatever the proposal says of it", async () => {
    // „Skarb Państwa” follows Prokuratoria's list, so what a person proposes
    // is the sectors. A tab opened before the form stopped offering the owner
    // can still send it - here unticked, beside a sector added.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "PGE Polska Grupa Energetyczna",
      categories: ["energetyka", "skarb-panstwa"],
      categoriesSource: "manual",
    });
    mockReadBody.mockResolvedValue({
      node_id: "pge",
      name: "PGE Polska Grupa Energetyczna",
      categories: ["energetyka", "cieplownictwo"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      categories: ["energetyka", "cieplownictwo", "skarb-panstwa"],
      categoriesSource: "manual",
    });
  });

  it("does not let a proposal file a company under the Treasury", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Wodociągi Miasta Krakowa",
      categories: ["wodociagi"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "wodociagi-krakow",
      name: "Wodociągi Miasta Krakowa",
      categories: ["wodociagi", "skarb-panstwa"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    // Still filed: it states the sectors, which pins them.
    expect(writtenRevision().data).toMatchObject({
      categories: ["wodociagi"],
      categoriesSource: "manual",
    });
  });

  it("gives a proposed new company no owner", async () => {
    // There is no entry to keep one from, and the list is what gives one.
    mockReadBody.mockResolvedValue({
      type: "place",
      name: "Nowa Spółka",
      categories: ["skarb-panstwa"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({ categories: [] });
  });

  it("turns down a proposal that changes nothing but the owner", async () => {
    // Unticking „Skarb Państwa” in an old tab is the one way to send it, and
    // what it asks for is not the proposal's to give.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "PGE Polska Grupa Energetyczna",
      categories: ["energetyka", "skarb-panstwa"],
      categoriesSource: "manual",
    });
    mockReadBody.mockResolvedValue({
      node_id: "pge",
      name: "PGE Polska Grupa Energetyczna",
      categories: ["energetyka"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
      message: "Ta propozycja niczego nie zmienia - wpis już to zawiera.",
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("marks a person's parties as decided by hand", async () => {
    // `ingest/person` unions the parties it was handed into the stored ones,
    // so without the marker a removal is undone by the next nightly run.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Edward Delewicz",
      parties: ["SLD", "Nowoczesna"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "delewicz",
      name: "Edward Delewicz",
      parties: ["Nowoczesna"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      parties: ["Nowoczesna"],
      partiesSource: "manual",
    });
  });

  it("pins an emptied party list as firmly as a filled one", async () => {
    // "This person is in no party" is an answer, and it is the one the union
    // is least able to represent on its own.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Edward Delewicz",
      parties: ["SLD"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "delewicz",
      name: "Edward Delewicz",
      parties: [],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      parties: [],
      partiesSource: "manual",
    });
  });

  it("pins the parties when a proposal states a main or a connected party", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Józef Pilch",
      parties: ["PSL", "PiS"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "pilch",
      name: "Józef Pilch",
      mainParty: "PSL",
      connectedParties: ["PiS", "PO"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    // A party held directly is not also a connected one.
    expect(writtenRevision().data).toMatchObject({
      parties: ["PSL", "PiS"],
      mainParty: "PSL",
      connectedParties: ["PO"],
      partiesSource: "manual",
    });
  });

  it("refuses a main party the person does not hold", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Józef Pilch",
      parties: ["PSL", "PiS"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "pilch",
      name: "Józef Pilch",
      parties: ["PSL"],
      mainParty: "PiS",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
      message: "Partia główna musi być jedną z partii tej osoby.",
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("clears a main party with an empty one rather than dropping the field", async () => {
    // A revision is a whole snapshot, and one leaving a field out erases it,
    // which the night's checks read as a loss.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Józef Pilch",
      parties: ["PSL", "PiS"],
      mainParty: "PiS",
    });
    mockReadBody.mockResolvedValue({
      node_id: "pilch",
      name: "Józef Pilch",
      mainParty: "",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      mainParty: "",
      partiesSource: "manual",
    });
  });

  it("confirms only a party the person has, and drops one that goes", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Barbara Przykładowa",
      parties: ["PO", "PSL"],
      confirmedParties: ["PSL"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "przykladowa",
      name: "Barbara Przykładowa",
      parties: ["PO"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      parties: ["PO"],
      confirmedParties: [],
      partiesSource: "manual",
    });
  });

  it("keeps the name of a page an edit does not mention", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Barbara Przykładowa",
      parties: ["PO", "PSL"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "przykladowa",
      parties: ["PO"],
      connectedParties: ["PSL"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      name: "Barbara Przykładowa",
      parties: ["PO"],
      connectedParties: ["PSL"],
    });
  });

  it("does not claim a person set parties they never mentioned", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Edward Delewicz",
      parties: ["SLD"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "delewicz",
      name: "Edward Delewicz Jr",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({ parties: ["SLD"] });
    expect(writtenRevision().data).not.toHaveProperty("partiesSource");
  });

  describe("an empty party list, which the form sends whatever was done with it", () => {
    /** The revision left by an edit of a page that stores `stored`. */
    async function edited(
      stored: Record<string, unknown>,
      sent: Record<string, unknown>,
    ) {
      vi.mocked(baseNodeFields).mockResolvedValueOnce({
        type: "person",
        name: "Jan Testowy",
        ...stored,
      });
      mockReadBody.mockResolvedValue({
        node_id: "testowy",
        name: "Jan Testowy",
        ...sent,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await handler({} as any);
      return writtenRevision().data;
    }

    it.each([
      ["an empty list", { parties: [] }],
      ["no list at all", {}],
      ["an empty list and an empty main party", { parties: [], mainParty: "" }],
    ])("is no answer on a page with %s", async (_, stored) => {
      expect(
        await edited(stored, { parties: [], birthDate: "1971-03-02" }),
      ).not.toHaveProperty("partiesSource");
    });

    it("changes nothing on its own, so the save is turned down", async () => {
      await expect(
        edited({ parties: [] }, { parties: [] }),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: "Ta propozycja niczego nie zmienia - wpis już to zawiera.",
      });
      expect(mockCommit).not.toHaveBeenCalled();
    });

    it("keeps the mark on a list somebody emptied before", async () => {
      expect(
        await edited(
          { parties: [], partiesSource: "manual" },
          { parties: [], birthDate: "1980-01-01" },
        ),
      ).toMatchObject({ parties: [], partiesSource: "manual" });
    });

    it("is an answer over a list stored the old way, as a map", async () => {
      expect(
        await edited({ parties: { "0": "SLD" } }, { parties: [] }),
      ).toMatchObject({ parties: [], partiesSource: "manual" });
    });

    it("goes with a pale tag somebody makes, which is an answer", async () => {
      expect(
        await edited(
          { parties: [] },
          { parties: [], connectedParties: ["PSL"] },
        ),
      ).toMatchObject({ connectedParties: ["PSL"], partiesSource: "manual" });
    });
  });

  it("still pins a party list a person restates", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Jan Testowy",
      parties: ["PSL"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "testowy",
      name: "Jan Testowy",
      parties: ["PSL"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      parties: ["PSL"],
      partiesSource: "manual",
    });
  });

  describe("a Wikipedia link", () => {
    const WIKI = "https://pl.wikipedia.org/wiki/";

    /** The revision a proposal leaves, of the link an entry stores and the
     * one sent. The description changes too, so that there is always
     * something to review. */
    async function proposed(
      type: "person" | "place",
      stored: string | undefined,
      sent: string | undefined,
    ) {
      vi.mocked(baseNodeFields).mockResolvedValueOnce({
        type,
        name: "Jan Testowy",
        ...(stored === undefined ? {} : { wikipedia: stored }),
      });
      mockReadBody.mockResolvedValue({
        node_id: "testowy",
        name: "Jan Testowy",
        content: "Nowy opis.",
        ...(sent === undefined ? {} : { wikipedia: sent }),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await handler({} as any);
      return writtenRevision().data;
    }

    it.each(["person", "place"] as const)(
      "is marked as set by hand where a %s proposal changes it",
      async (type) => {
        expect(
          await proposed(
            type,
            `${WIKI}Jan_Testowy`,
            `${WIKI}Jan_Testowy_(polityk)`,
          ),
        ).toMatchObject({
          wikipedia: `${WIKI}Jan_Testowy_(polityk)`,
          wikipediaSource: "manual",
        });
      },
    );

    it("is marked where a proposal adds it", async () => {
      expect(
        await proposed("person", undefined, `${WIKI}Jan_Testowy`),
      ).toMatchObject({ wikipediaSource: "manual" });
    });

    it("is marked where a proposal takes it off", async () => {
      // "Not this article" is an answer too, and the next payload would put
      // the same one back.
      expect(await proposed("person", `${WIKI}Jan_Testowy`, "")).toMatchObject({
        wikipedia: "",
        wikipediaSource: "manual",
      });
    });

    it.each([
      // The form sends the field with every edit, filled in from the page.
      ["sends back", `${WIKI}Jan_Testowy`, `${WIKI}Jan_Testowy`],
      ["leaves empty", undefined, ""],
      ["does not mention", `${WIKI}Jan_Testowy`, undefined],
    ])("is not marked where a proposal %s it", async (_, stored, sent) => {
      expect(await proposed("person", stored, sent)).not.toHaveProperty(
        "wikipediaSource",
      );
    });

    it("stays marked through a proposal that changes something else", async () => {
      vi.mocked(baseNodeFields).mockResolvedValueOnce({
        type: "person",
        name: "Jan Testowy",
        wikipedia: `${WIKI}Jan_Testowy`,
        wikipediaSource: "manual",
      });
      mockReadBody.mockResolvedValue({
        node_id: "testowy",
        name: "Jan Testowy",
        content: "Nowy opis.",
        wikipedia: `${WIKI}Jan_Testowy`,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await handler({} as any);

      expect(writtenRevision().data).toMatchObject({
        wikipediaSource: "manual",
      });
    });

    it("is marked on a page a person creates with one", async () => {
      mockReadBody.mockResolvedValue({
        type: "person",
        name: "Jan Testowy",
        wikipedia: `${WIKI}Jan_Testowy`,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await handler({} as any);

      expect(writtenRevision().data).toMatchObject({
        wikipediaSource: "manual",
      });
    });
  });

  it("rejects a category the site does not offer", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Port Lotniczy Poznań-Ławica",
    });
    mockReadBody.mockResolvedValue({
      node_id: "lawica",
      name: "Port Lotniczy Poznań-Ławica",
      categories: ["lotniska"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
      message: "Nieznana kategoria",
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("does not let a person edit smuggle in a category", async () => {
    // `personEditSchema` has no `categories`, and parsing against the schema is
    // what strips it - the same guard that stops `revision_id` being smuggled.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Jan Kowalski",
    });
    mockReadBody.mockResolvedValue({
      node_id: "jan",
      name: "Jan Kowalski",
      content: "Poseł.",
      categories: ["koleje"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).not.toHaveProperty("categories");
    expect(writtenRevision().data).not.toHaveProperty("categoriesSource");
  });

  it("does not let a person edit smuggle in an ownership flag", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Jan Kowalski",
    });
    mockReadBody.mockResolvedValue({
      node_id: "jan",
      name: "Jan Kowalski",
      content: "Poseł.",
      isPublic: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).not.toHaveProperty("isPublic");
    expect(writtenRevision().data).not.toHaveProperty("isPublicSource");
  });

  it("stores REGON and NIP for a place that is not in KRS", async () => {
    // The only identifiers a wojewódzki fundusz, a ministry or an urząd has:
    // none of them register with a court, so `krsNumber` stays empty forever.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "WFOŚiGW Zielona Góra",
    });
    mockReadBody.mockResolvedValue({
      node_id: "wfosigw",
      name: "WFOŚiGW Zielona Góra",
      // Accepted as printed, stored as bare digits.
      regonNumber: "123 456 785",
      nipNumber: "PL 526-025-02-74",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      regonNumber: "123456785",
      nipNumber: "5260250274",
    });
  });

  it.each(["KRS 81135", " 0000081135", "\t0000081135"])(
    "stores the KRS number %j in the ten digits the register prints",
    async (krsNumber) => {
      // The form both ingests look a company up by.
      vi.mocked(baseNodeFields).mockResolvedValueOnce({
        type: "place",
        name: "Therma",
      });
      mockReadBody.mockResolvedValue({
        node_id: "therma",
        name: "Therma",
        krsNumber,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await handler({} as any);

      expect(writtenRevision().data).toMatchObject({ krsNumber: "0000081135" });
    },
  );

  it("rejects a KRS number that is not one", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Therma",
    });
    mockReadBody.mockResolvedValue({
      node_id: "therma",
      name: "Therma",
      krsNumber: "brak",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
      message: "Numer KRS jest niepoprawny",
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("rejects an identifier whose check digit does not match", async () => {
    // Both registers checksum their numbers, so a typo is caught here rather
    // than stored as a plausible number that resolves to nobody.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "WFOŚiGW Zielona Góra",
    });
    mockReadBody.mockResolvedValue({
      node_id: "wfosigw",
      name: "WFOŚiGW Zielona Góra",
      regonNumber: "123456784",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
      message: "Numer REGON jest niepoprawny",
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("keeps the fields it was not given", async () => {
    // A revision is a whole snapshot written with `set`, so anything the form
    // does not carry has to come from the stored node.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Tramwaje Śląskie",
      krsNumber: "0000145278",
      activity: ["49.31.Z"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "tramwaje",
      name: "Tramwaje Śląskie",
      krsNumber: "0000145278",
      isPublic: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      krsNumber: "0000145278",
      activity: { "0": "49.31.Z" },
    });
  });

  it("marks a company's name as given by hand when a person changes it", async () => {
    // The marker is what stops the next company ingest putting the register's
    // capitals, and the town it adds, back over what somebody typed.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "STAWY MILICKIE (Ruda Sułowska)",
      krsNumber: "0000378062",
    });
    mockReadBody.mockResolvedValue({
      node_id: "stawy",
      name: "Stawy Milickie",
      krsNumber: "0000378062",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      name: "Stawy Milickie",
      nameSource: "manual",
    });
  });

  it("does not pin a name the proposal passes through unchanged", async () => {
    // The form always sends the name. Pinning every name stated would freeze
    // the register's spelling on every page anybody has answered anything on,
    // and a company renamed in KRS would keep its old name here for good.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "CAPITAL PARTNERS (Warszawa)",
      isPublic: false,
    });
    mockReadBody.mockResolvedValue({
      node_id: "capital",
      name: "CAPITAL PARTNERS (Warszawa)",
      isPublic: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({ isPublic: true });
    expect(writtenRevision().data).not.toHaveProperty("nameSource");
  });

  describe("whether a seat is paid", () => {
    // An association of gminy the pipelines marked unpaid from its statute,
    // which a reader finds pays its board per-diems.
    const zwiazek = {
      type: "place",
      name: "Związek Gmin Pomorskich",
      paidSeats: false,
      paidSeatsReason: "Statut nie przewiduje wynagrodzenia",
    };

    it("records a changed answer as a person's, with its reason", async () => {
      vi.mocked(baseNodeFields).mockResolvedValueOnce({ ...zwiazek });
      mockReadBody.mockResolvedValue({
        node_id: "zgp",
        name: zwiazek.name,
        paidSeats: true,
        paidSeatsReason: "Statut, par. 21: diety i ryczałt dla zarządu",
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await handler({} as any);

      expect(writtenRevision().data).toMatchObject({
        paidSeats: true,
        paidSeatsReason: "Statut, par. 21: diety i ryczałt dla zarządu",
        paidSeatsSource: "manual",
      });
    });

    it("turns down a changed answer that keeps the old reason", async () => {
      vi.mocked(baseNodeFields).mockResolvedValueOnce({ ...zwiazek });
      mockReadBody.mockResolvedValue({
        node_id: "zgp",
        name: zwiazek.name,
        paidSeats: true,
        paidSeatsReason: zwiazek.paidSeatsReason,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 400,
      });
    });

    it("turns down a changed answer with no reason", async () => {
      vi.mocked(baseNodeFields).mockResolvedValueOnce({ ...zwiazek });
      mockReadBody.mockResolvedValue({
        node_id: "zgp",
        name: zwiazek.name,
        paidSeats: true,
        paidSeatsReason: "  ",
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 400,
      });
    });

    it("does not pin the pipelines' answer on an edit of something else", async () => {
      vi.mocked(baseNodeFields).mockResolvedValueOnce({ ...zwiazek });
      mockReadBody.mockResolvedValue({
        node_id: "zgp",
        name: zwiazek.name,
        content: "Stowarzyszenie gmin województwa pomorskiego.",
        paidSeats: zwiazek.paidSeats,
        paidSeatsReason: zwiazek.paidSeatsReason,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await handler({} as any);

      expect(writtenRevision().data).toMatchObject({ paidSeats: false });
      expect(writtenRevision().data).not.toHaveProperty("paidSeatsSource");
    });
  });

  it("stores a company's other names, each once", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)",
    });
    mockReadBody.mockResolvedValue({
      node_id: "giek",
      name: "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)",
      aliases: [" PGE GiEK ", "GiEK", "pge giek", ""],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      aliases: ["PGE GiEK", "GiEK"],
    });
  });

  it("takes a company's other names off with an empty list", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "TELEWIZJA POLSKA W LIKWIDACJI (Warszawa)",
      aliases: ["TVP"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "tvp",
      name: "TELEWIZJA POLSKA W LIKWIDACJI (Warszawa)",
      aliases: [],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({ aliases: [] });
  });

  it("keeps the other names a proposal does not mention", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "TELEWIZJA POLSKA W LIKWIDACJI (Warszawa)",
      aliases: ["TVP"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "tvp",
      name: "TELEWIZJA POLSKA W LIKWIDACJI (Warszawa)",
      content: "Nadawca publiczny.",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({ aliases: ["TVP"] });
  });

  it.each([
    [Array.from({ length: 11 }, (_, i) => `Nazwa ${i}`), "Najwyżej 10 nazw"],
    [["x".repeat(101)], "Najwyżej 100 znaków na nazwę"],
  ])("turns down other names past the limits", async (aliases, message) => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)",
    });
    mockReadBody.mockResolvedValue({
      node_id: "giek",
      name: "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)",
      aliases,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
      message,
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("does not let a person edit carry other names", async () => {
    // Whether a person has any is a decision still open.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Jan Kowalski",
    });
    mockReadBody.mockResolvedValue({
      node_id: "jan",
      name: "Jan Kowalski",
      content: "Poseł.",
      aliases: ["Janek"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).not.toHaveProperty("aliases");
  });

  it("does not mark a person's name, which no ingest overwrites", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Edward Delewicz",
    });
    mockReadBody.mockResolvedValue({
      node_id: "delewicz",
      name: "Edward Delewicz Jr",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).not.toHaveProperty("nameSource");
  });
});

describe("api/revisions/create, proposing a new entry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue({ exists: false });
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "generated-id",
      get: mockGet,
    }));
  });

  it("creates a place with the fields a place has", async () => {
    // Every new entry used to be written as a person whatever the form said,
    // so a proposed company lost its KRS number and turned up as a politician.
    mockReadBody.mockResolvedValue({
      type: "place",
      name: "Lubelskie Koleje sp. z o.o.",
      krsNumber: "0000999888",
      isPublic: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      type: "place",
      name: "Lubelskie Koleje sp. z o.o.",
      krsNumber: "0000999888",
      isPublic: true,
      isPublicSource: "manual",
      // Named by the person who created it, so an upload of the company
      // the KRS number points at does not rename it.
      nameSource: "manual",
    });
  });

  it("gives a new entry the stats that make it findable", async () => {
    // Not cosmetic. /api/search sorts on `stats.nodeGroupSize`, and Firestore's
    // orderBy drops a document that does not carry the field at all - so a
    // person somebody had just created was invisible to the very picker that
    // created them, and stayed invisible until /api/stats/computeNodes next
    // ran. Verified against the emulator: adding the field, even as 0, is what
    // makes them come back.
    mockReadBody.mockResolvedValue({ type: "person", name: "Zenon Nowy" });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenNode()).toMatchObject({
      name: "Zenon Nowy",
      published: false,
      stats: { isApproved: false, nodeGroupSize: 0 },
    });
  });

  it("does not pin the empty party list a new person is created with", async () => {
    // What the form sends for a person nobody picked a party for.
    mockReadBody.mockResolvedValue({
      type: "person",
      name: "Jan Testowy",
      parties: [],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({ parties: [] });
    expect(writtenRevision().data).not.toHaveProperty("partiesSource");
    expect(writtenNode()).not.toHaveProperty("partiesSource");
  });

  it("pins the parties a new person is created with", async () => {
    mockReadBody.mockResolvedValue({
      type: "person",
      name: "Jan Testowy",
      parties: ["PSL"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      parties: ["PSL"],
      partiesSource: "manual",
    });
    expect(writtenNode()).toMatchObject({ partiesSource: "manual" });
  });

  it("creates an article with the address it lives at", async () => {
    mockReadBody.mockResolvedValue({
      type: "article",
      name: "Żona byłego sekretarza generalnego PiS w radzie nadzorczej",
      sourceURL: "https://wiadomosci.wp.pl/lubelskie-koleje",
      shortName: "WP",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      type: "article",
      sourceURL: "https://wiadomosci.wp.pl/lubelskie-koleje",
      shortName: "WP",
    });
  });

  it("insists an article carries a usable address", async () => {
    mockReadBody.mockResolvedValue({
      type: "article",
      name: "Artykuł",
      sourceURL: "wiadomosci.wp.pl",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("falls back to a person for a type nobody may propose", async () => {
    // Regions come from TERYT and carry the ids the rest of the data joins on.
    mockReadBody.mockResolvedValue({
      type: "region",
      name: "Województwo Wymyślone",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({ type: "person" });
  });

  it("still defaults to a person when no type is given", async () => {
    mockReadBody.mockResolvedValue({ name: "Sylwia Sobolewska" });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({ type: "person" });
  });
});

describe("api/revisions/create, proposing a removal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue({ exists: false });
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "generated-id",
      get: mockGet,
    }));
  });

  it("keeps the removal and its reason", async () => {
    // Both fields were stripped by the edit schema, so "zaproponuj usunięcie"
    // filed a revision identical to the entry it wanted taken down.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Jan Kowalski",
    });
    mockReadBody.mockResolvedValue({
      node_id: "jan",
      deleted: true,
      delete_reason: "Duplikat",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      type: "person",
      name: "Jan Kowalski",
      deleted: true,
      delete_reason: "Duplikat",
    });
    expect(writtenRevision().status).toBe("pending");
  });

  it("insists on a reason", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "person",
      name: "Jan Kowalski",
    });
    mockReadBody.mockResolvedValue({
      node_id: "jan",
      deleted: true,
      delete_reason: "  ",
    });

    // Falls through to the edit schema, which wants a name it was not given.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});

describe("api/revisions/create, an admin's own edit", () => {
  /** The topic from the report, as stored: live, approved, with counters and
   * votes of its own that no revision carries. */
  const bielsko = () => ({
    type: "topic",
    name: "Bielsko Biała",
    content: "",
    description: "Przykłady koryciarstwa w Bielsko-Białej od lipca 2026 roku",
    published: true,
    revision_id: "revisions/before",
    stats: { nodeGroupSize: 3, isApproved: true },
    votes: { interesting: 2 },
  });

  const corrected = {
    node_id: "bb",
    name: "Bielsko-Biała",
    content: "",
    description: "Przykłady koryciarstwa w Bielsku-Białej od lipca 2026 roku",
  };

  const mockClear = vi.fn();

  /** Reads of `nodes/bb`, however they were made. */
  const nodeReads = vi.fn();

  /** `bb` is stored as `stored`; nothing else exists yet, which is what a
   * proposal's deterministic id finds on its first filing. The proposal path
   * reads the node through `baseNodeFields`, the admin path directly. */
  function given(stored: Record<string, unknown>) {
    vi.mocked(baseNodeFields).mockImplementation(async () => {
      nodeReads();
      return withoutInternalFields(stored);
    });
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "generated-id",
      // `createRevisionTransaction` asks which collection its target is in.
      parent: { id: "nodes" },
      get: () => {
        if (id === "bb") nodeReads();
        return Promise.resolve(
          id === "bb"
            ? { exists: true, id, data: () => stored }
            : { exists: false },
        );
      },
    }));
  }

  const asAdmin = () =>
    vi
      .mocked(getUser)
      .mockResolvedValueOnce({ uid: "admin-uid", admin: true } as never);

  /** The node document the handler wrote, when it wrote one. */
  const nodeWrite = () =>
    mockSet.mock.calls.find(([ref]) => ref.id === "bb")?.[1];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("useStorage", () => ({ clear: mockClear }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    // Back to what the other blocks expect of it.
    vi.mocked(baseNodeFields).mockResolvedValue({});
  });

  it("puts an admin's edit on the page at once, when asked", async () => {
    // The report's lead was corrected in the database by hand, because no
    // page could do it - and filed as a proposal, an admin's correction only
    // waits in /admin/rewizje for the same admin to approve it.
    given(bielsko());
    asAdmin();
    mockReadBody.mockResolvedValue({ ...corrected, apply: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result).toEqual({
      id: "generated-id",
      node_id: "bb",
      duplicate: false,
      applied: true,
    });
    expect(writtenRevision()).toMatchObject({
      node_id: "bb",
      status: "approved",
      update_user: "admin-uid",
      review_user: "admin-uid",
      update_automatic: false,
      data: {
        type: "topic",
        name: "Bielsko-Biała",
        description:
          "Przykłady koryciarstwa w Bielsku-Białej od lipca 2026 roku",
      },
    });
    // The page says it now, and keeps everything it owns rather than states.
    expect(nodeWrite()).toMatchObject({
      name: "Bielsko-Biała",
      description: "Przykłady koryciarstwa w Bielsku-Białej od lipca 2026 roku",
      published: true,
      stats: { nodeGroupSize: 3, isApproved: true },
      votes: { interesting: 2 },
    });
    expect(nodeWrite().revision_id).toMatchObject({ id: "generated-id" });
    expect(mockCommit).toHaveBeenCalledTimes(1);
    expect(mockClear).toHaveBeenCalledWith("nitro:handlers");
    // One read serves both the layering base and the fields the node owns.
    expect(nodeReads).toHaveBeenCalledTimes(1);
  });

  it("does not take an empty field for a change", async () => {
    // The form sends every field it shows, so a page that never had a
    // `content` gets `content: ""` back from a save that touched nothing -
    // which, applied, was an approved revision changing nothing anybody sees.
    const { content: _content, ...withoutContent } = bielsko();
    given(withoutContent);
    asAdmin();
    mockReadBody.mockResolvedValue({
      node_id: "bb",
      name: "Bielsko Biała",
      content: "",
      description: "Przykłady koryciarstwa w Bielsko-Białej od lipca 2026 roku",
      apply: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("still takes emptying a field that had something in it", async () => {
    given(bielsko());
    asAdmin();
    mockReadBody.mockResolvedValue({
      node_id: "bb",
      name: "Bielsko Biała",
      content: "",
      description: "",
      apply: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result).toMatchObject({ applied: true });
    expect(nodeWrite()).toMatchObject({ description: "" });
  });

  it("keeps what the edit does not mention, the name included", async () => {
    given({
      type: "place",
      name: "Firma Testowa",
      regonNumber: "000331501",
      isPublic: true,
      published: true,
      revision_id: "revisions/before",
    });
    asAdmin();
    mockReadBody.mockResolvedValue({
      node_id: "bb",
      content: "Spółka miejska",
      apply: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result).toMatchObject({ applied: true });
    expect(nodeWrite()).toMatchObject({
      name: "Firma Testowa",
      regonNumber: "000331501",
      isPublic: true,
      content: "Spółka miejska",
    });
    expect(nodeWrite()).not.toHaveProperty("nameSource");
    expect(nodeWrite()).not.toHaveProperty("isPublicSource");
  });

  it("does not let an edit take the name away", async () => {
    given(bielsko());
    asAdmin();
    mockReadBody.mockResolvedValue({ node_id: "bb", name: "", apply: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("keeps a draft a draft", async () => {
    // Rewording a topic nobody has published yet is not publishing it.
    given({ ...bielsko(), published: false, revision_id: undefined });
    asAdmin();
    mockReadBody.mockResolvedValue({ ...corrected, apply: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(nodeWrite()).toMatchObject({
      description: "Przykłady koryciarstwa w Bielsku-Białej od lipca 2026 roku",
      published: false,
    });
  });

  it("files anybody else's as a proposal, whatever they ask for", async () => {
    given(bielsko());
    mockReadBody.mockResolvedValue({ ...corrected, apply: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result).toMatchObject({ duplicate: false, applied: false });
    expect(writtenRevision().status).toBe("pending");
    expect(nodeWrite()).toBeUndefined();
    expect(mockClear).not.toHaveBeenCalled();
  });

  it("leaves an admin's proposal a proposal when they do not ask", async () => {
    // Every other page that opens the dialog promises its reader a review,
    // admins included, and it is for those pages to change that.
    given(bielsko());
    asAdmin();
    mockReadBody.mockResolvedValue(corrected);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result).toMatchObject({ applied: false });
    expect(writtenRevision().status).toBe("pending");
    expect(nodeWrite()).toBeUndefined();
  });

  it("never takes a page down on the spot", async () => {
    // A removal is decided in the queue, even an admin's.
    given(bielsko());
    asAdmin();
    mockReadBody.mockResolvedValue({
      node_id: "bb",
      deleted: true,
      delete_reason: "Duplikat",
      apply: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result).toMatchObject({ applied: false });
    expect(writtenRevision()).toMatchObject({
      status: "pending",
      data: { deleted: true, delete_reason: "Duplikat" },
    });
    expect(nodeWrite()).toBeUndefined();
  });

  it("never puts a new entry live", async () => {
    // A new entry is reviewed by being published, so there is nothing for the
    // claim to let it skip.
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "generated-id",
      get: () => Promise.resolve({ exists: false }),
    }));
    asAdmin();
    mockReadBody.mockResolvedValue({
      type: "topic",
      name: "Afera powodziowa",
      apply: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result).toMatchObject({ applied: false });
    expect(writtenRevision().status).toBe("pending");
    expect(writtenNode()).toMatchObject({ published: false });
  });

  it("still turns down an edit that changes nothing", async () => {
    given(bielsko());
    asAdmin();
    mockReadBody.mockResolvedValue({
      node_id: "bb",
      name: "Bielsko Biała",
      content: "",
      description: "Przykłady koryciarstwa w Bielsko-Białej od lipca 2026 roku",
      apply: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("does not make a page out of an id nothing stores", async () => {
    // Written approved, it would be a new entry nobody reviewed.
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "generated-id",
      parent: { id: "nodes" },
      get: () => Promise.resolve({ exists: false, data: () => undefined }),
    }));
    asAdmin();
    mockReadBody.mockResolvedValue({
      node_id: "nikt",
      name: "Temat, którego nie ma",
      apply: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("does not rewrite a page that has been removed", async () => {
    // A merged-away duplicate is removed too, and its readers are sent on to
    // the page it was merged into - the tombstone is not the page to edit.
    given({ ...bielsko(), deleted: true, merged_into: "survivor" });
    asAdmin();
    mockReadBody.mockResolvedValue({ ...corrected, apply: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("puts a person's party right on the page, pinned against the next ingest", async () => {
    // `ingest/person` unions the parties it is handed into the stored ones,
    // so a fix without the marker would be undone by the next run.
    given({
      type: "person",
      name: "Jan Kowalski",
      parties: ["Partia A"],
      published: true,
      revision_id: "revisions/before",
      stats: { nodeGroupSize: 2, isApproved: true },
    });
    asAdmin();
    mockReadBody.mockResolvedValue({
      node_id: "bb",
      name: "Jan Kowalski",
      parties: ["Partia B"],
      apply: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result).toMatchObject({ applied: true });
    expect(writtenRevision()).toMatchObject({
      status: "approved",
      data: { type: "person", parties: ["Partia B"], partiesSource: "manual" },
    });
    expect(nodeWrite()).toMatchObject({
      parties: ["Partia B"],
      partiesSource: "manual",
      published: true,
      stats: { nodeGroupSize: 2, isApproved: true },
    });
  });

  it("puts a company's owner and sectors right on the page, keeping the register's facts", async () => {
    given({
      type: "place",
      name: "Firma Testowa",
      categories: ["koleje", "skarb-panstwa"],
      published: true,
      revision_id: "revisions/before",
    });
    asAdmin();
    mockReadBody.mockResolvedValue({
      node_id: "bb",
      name: "Firma Testowa",
      isPublic: true,
      categories: ["energetyka"],
      apply: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result).toMatchObject({ applied: true });
    expect(nodeWrite()).toMatchObject({
      isPublic: true,
      isPublicSource: "manual",
      categories: ["energetyka", "skarb-panstwa"],
      categoriesSource: "manual",
      published: true,
    });
  });
});

describe("api/revisions/create, a blog post", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue({ exists: false });
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "generated-id",
      get: mockGet,
    }));
  });

  it.each([
    [
      "an edit",
      {
        node_id: "post-1",
        name: "Wzór grupy",
        sourceURL: "https://example.pl/inny-adres",
        content: "<iframe></iframe>",
      },
    ],
    [
      "a removal",
      { node_id: "post-1", deleted: true, delete_reason: "Duplikat" },
    ],
  ])("leaves %s to the blog editor", async (_what, request) => {
    // Approved from the queue, either would skip the editor's checks.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "article",
      name: "Wzór grupy",
      sourceURL: "https://koryta.pl/blog/wzor-grupy",
      content: "Tekst wpisu.",
      blog: { slug: "wzor-grupy" },
    });
    mockReadBody.mockResolvedValue(request);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 409,
      message: BLOG_EDITOR_ONLY,
    });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("leaves an admin's edit to the blog editor too, applied at once or not", async () => {
    // `apply` reads the post itself, not through `baseNodeFields`.
    vi.mocked(getUser).mockResolvedValueOnce({
      uid: "admin-uid",
      admin: true,
    } as never);
    mockGet.mockResolvedValue({
      exists: true,
      data: () => ({
        type: "article",
        name: "Wzór grupy",
        sourceURL: "https://koryta.pl/blog/wzor-grupy",
        content: "Tekst wpisu.",
        blog: { slug: "wzor-grupy" },
        published: true,
      }),
    });
    mockReadBody.mockResolvedValue({
      node_id: "post-1",
      content: "<iframe></iframe>",
      apply: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 409,
      message: BLOG_EDITOR_ONLY,
    });
    expect(mockSet).not.toHaveBeenCalled();
  });
});

describe("api/revisions/create, the same change twice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue({ exists: false });
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "generated-id",
      get: mockGet,
    }));
  });

  /** The id the handler addresses a restatement by. Written by the same
   * proposer, against the same entry, saying the same thing. */
  function proposedRevisionId() {
    return mockDoc.mock.calls
      .map(([id]) => id)
      .find((id) => typeof id === "string" && id.startsWith("proposal_"));
  }

  it("files a first proposal under an id derived from what it says", async () => {
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Tramwaje Śląskie",
    });
    mockReadBody.mockResolvedValue({
      node_id: "tramwaje",
      name: "Tramwaje Śląskie S.A.",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    const id = proposedRevisionId();
    expect(id).toMatch(/^proposal_tramwaje_test-user-id_/);
    expect(result).toMatchObject({ id, duplicate: false });
    expect(mockCommit).toHaveBeenCalled();
  });

  it("hands back the waiting proposal instead of filing it again", async () => {
    // What went wrong on /instytucja: the page showed no trace of the change
    // that had just been proposed, so the same correction was sent several
    // times and the queue filled up with copies of it.
    mockGet.mockResolvedValue({
      exists: true,
      id: "proposal_tramwaje_test-user-id_abcdefghij",
      data: () => ({ status: "pending" }),
    });
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Tramwaje Śląskie",
    });
    mockReadBody.mockResolvedValue({
      node_id: "tramwaje",
      name: "Tramwaje Śląskie S.A.",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result).toEqual({
      id: "proposal_tramwaje_test-user-id_abcdefghij",
      node_id: "tramwaje",
      duplicate: true,
      applied: false,
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("lets a rejected proposal be made again, without overwriting it", async () => {
    // The rejection is a record with a reason in it, and the contributor is
    // entitled to ask a second time - so the restatement is its own document.
    mockGet.mockResolvedValue({
      exists: true,
      id: "proposal_tramwaje_test-user-id_abcdefghij",
      data: () => ({ status: "rejected", reject_reason: "brak źródła" }),
    });
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Tramwaje Śląskie",
    });
    mockReadBody.mockResolvedValue({
      node_id: "tramwaje",
      name: "Tramwaje Śląskie S.A.",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(result.id).toBe("generated-id");
    expect(result.duplicate).toBe(false);
    expect(mockCommit).toHaveBeenCalled();
  });

  it("turns down a proposal that says what the entry already says", async () => {
    // The form arrives prefilled, so "Zaproponuj" pressed after changing
    // nothing filed a revision a reviewer had to open to find empty.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Tramwaje Śląskie",
      categories: ["koleje"],
      categoriesSource: "manual",
    });
    mockReadBody.mockResolvedValue({
      node_id: "tramwaje",
      name: "Tramwaje Śląskie",
      categories: ["koleje"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
      message: "Ta propozycja niczego nie zmienia - wpis już to zawiera.",
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("still takes a restatement that pins a pipeline's guess", async () => {
    // Same categories, but saying them by hand is what sets
    // `categoriesSource: "manual"` and stops the next ingest overwriting them.
    // That is a change, and turning it down would take the only way of
    // confirming what a pipeline guessed.
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Tramwaje Śląskie",
      categories: ["koleje"],
    });
    mockReadBody.mockResolvedValue({
      node_id: "tramwaje",
      name: "Tramwaje Śląskie",
      categories: ["koleje"],
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenRevision().data).toMatchObject({
      categories: ["koleje"],
      categoriesSource: "manual",
    });
  });

  it("addresses a new entry by nothing in particular", async () => {
    // There is no entry to restate a proposal about, and two people proposing
    // the same company are proposing two of them.
    mockReadBody.mockResolvedValue({ type: "place", name: "Nowa Spółka" });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await handler({} as any);

    expect(proposedRevisionId()).toBeUndefined();
    expect(result.id).toBe("generated-id");
  });
});

describe("api/revisions/create, a node id that is a path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue({ exists: false });
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "generated-id",
      get: mockGet,
    }));
  });

  it.each(["x/y/z", "x/y", "jan/", ".", "..", "__name__"])(
    "refuses %j before reading anything",
    async (node_id) => {
      // `collection("nodes").doc("x/y/z")` is `nodes/x/y/z`, and its `.id` is
      // `z`. So a signed in caller read the base of a proposal from below a
      // node, found nothing there, and filed what was left - a person's fields
      // and nothing else - as a pending change to node `z`, whatever `z` was.
      mockReadBody.mockResolvedValue({ node_id, name: "Jan Kowalski" });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(mockDoc).not.toHaveBeenCalled();
      expect(baseNodeFields).not.toHaveBeenCalled();
      expect(mockCommit).not.toHaveBeenCalled();
    },
  );
});

describe("api/revisions/create, a KRS number another page already has", () => {
  const therma = {
    id: "uploaded",
    data: {
      type: "place",
      name: 'PRZEDSIĘBIORSTWO KOMUNALNE "THERMA"',
      krsNumber: "0000081135",
      published: true,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    pagesByKrs = {};
    mockGet.mockResolvedValue({ exists: false });
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "generated-id",
      get: mockGet,
    }));
  });

  it("refuses a new company page for a number the site has, naming the page that has it", async () => {
    pagesByKrs["0000081135"] = [therma];
    mockReadBody.mockResolvedValue({
      type: "place",
      name: "Therma",
      krsNumber: "81135",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 409,
      message:
        'Ten numer KRS ma już strona „PRZEDSIĘBIORSTWO KOMUNALNE "THERMA"”.',
      data: {
        node_id: "uploaded",
        url: "/instytucja/przedsiebiorstwo-komunalne-therma-uploaded",
      },
    });
    // Asked by the number as the register prints it, not as typed.
    expect(mockWhere).toHaveBeenCalledWith("krsNumber", "==", "0000081135");
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("refuses giving an existing page a number another page has", async () => {
    pagesByKrs["0000081135"] = [therma];
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Therma Bielsko",
    });
    mockReadBody.mockResolvedValue({
      node_id: "by-hand",
      name: "Therma Bielsko",
      krsNumber: "0000081135",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({ statusCode: 409 });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it("refuses to trim a number no lookup found onto one another page has", async () => {
    // Trimmed, a draft sorting first would take the uploads off that page.
    pagesByKrs["0000081135"] = [therma];
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Therma",
      krsNumber: " 0000081135",
    });
    mockReadBody.mockResolvedValue({
      node_id: "by-hand",
      name: "Therma",
      krsNumber: " 0000081135",
      isPublic: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(handler({} as any)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("lets a page of an existing pair be edited without its number standing in the way", async () => {
    pagesByKrs["0000081135"] = [therma];
    vi.mocked(baseNodeFields).mockResolvedValueOnce({
      type: "place",
      name: "Therma",
      krsNumber: "0000081135",
    });
    mockReadBody.mockResolvedValue({
      node_id: "by-hand",
      name: "Therma",
      krsNumber: "0000081135",
      isPublic: true,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(mockWhere).not.toHaveBeenCalled();
    expect(mockCommit).toHaveBeenCalled();
  });

  it("does not hold a number against a new page when the only page with it was removed", async () => {
    pagesByKrs["0000081135"] = [
      { id: "removed", data: { ...therma.data, deleted: true } },
    ];
    mockReadBody.mockResolvedValue({
      type: "place",
      name: "Therma",
      krsNumber: "0000081135",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(writtenNode()).toMatchObject({ krsNumber: "0000081135" });
  });

  it("creates a page for a number nobody has", async () => {
    mockReadBody.mockResolvedValue({
      type: "place",
      name: "Lubelskie Koleje sp. z o.o.",
      krsNumber: "0000999888",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler({} as any);

    expect(mockWhere).toHaveBeenCalledWith("krsNumber", "==", "0000999888");
    expect(writtenNode()).toMatchObject({ krsNumber: "0000999888" });
  });
});
