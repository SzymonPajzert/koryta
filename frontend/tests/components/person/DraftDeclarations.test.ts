import { describe, it, expect, vi, beforeEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ref, type Ref } from "vue";
import PersonDraftDeclarations from "../../../app/components/person/DraftDeclarations.vue";
import type {
  PersonDeclarationCrop,
  PersonDeclarationCrops,
} from "../../../shared/declarations";
import type { Note, NoteSource } from "../../../shared/model";

const { mockAuthRequest, isAdmin, notes } = vi.hoisted(() => ({
  mockAuthRequest: vi.fn(),
  isAdmin: { value: false },
  /** The notes on the page: the reader's own and the others'. */
  notes: {} as {
    userNote: Ref<Note | null>;
    otherNotes: Ref<Note[]>;
    editSources: ReturnType<typeof vi.fn>;
  },
}));

vi.mock("~/composables/auth", () => ({
  authRequest: mockAuthRequest,
  useAuthState: () => ({
    user: ref({ uid: "reader" }),
    isAdmin: ref(isAdmin.value),
  }),
}));

vi.mock("~/composables/notes", () => ({ useNotes: () => notes }));

const PNG = "data:image/png;base64,AAAA";

function crop(
  fields: Partial<PersonDeclarationCrop> = {},
): PersonDeclarationCrop {
  return {
    id: "open-p0",
    status: "open",
    failure: null,
    unit: "Strzelin (gmina miejsko-wiejska)",
    office: "Rada gminy",
    documentUrl: "https://bip.strzelin.pl/download/1",
    answers: 1,
    agreed: null,
    agreedBy: null,
    outcome: null,
    imageSize: {
      date: { width: 950, height: 105 },
      name: { width: 1160, height: 94 },
    },
    ...fields,
  };
}

/** The endpoints, by node: its crops, and every crop's pictures. */
function answer(byNode: Record<string, PersonDeclarationCrops>) {
  mockAuthRequest.mockImplementation(async (url: string) => {
    const node = /^\/api\/nodes\/([^/]+)\/declaration-crops$/.exec(url)?.[1];
    if (node) {
      const found = byNode[node];
      if (found) return found;
      throw Object.assign(new Error("No draft"), { statusCode: 404 });
    }
    if (/^\/api\/declarations\/[^/]+\/images$/.test(url)) {
      return { date: PNG, name: PNG };
    }
    throw new Error(`unexpected ${url}`);
  });
}

/** A link to the declaration, in somebody else's note on the page. */
const givenBefore: Note = {
  userUid: "someone",
  nodeId: "kowalska",
  sources: [
    {
      kind: "source",
      url: "https://bip.strzelin.pl/a.pdf",
      note: "Oświadczenie majątkowe",
      declarationGivenAt: "2026-11-18T10:00:00.000Z",
    },
  ],
};

const imageCalls = () =>
  mockAuthRequest.mock.calls
    .map(([url]) => url as string)
    .filter((url) => url.endsWith("/images"));

async function mount(nodeId: string) {
  const block = await mountSuspended(PersonDraftDeclarations, {
    props: { nodeId, birthDate: "1979-07-15" },
  });
  await flushPromises();
  return block;
}

// Each test asks for its own node: the request is keyed by it.
describe("PersonDraftDeclarations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isAdmin.value = false;
    notes.userNote = ref(null);
    notes.otherNotes = ref([]);
    notes.editSources = vi.fn(
      async (edit: (sources: NoteSource[]) => NoteSource[]) => {
        notes.userNote.value = {
          userUid: "reader",
          nodeId: "kowalska",
          sources: edit(notes.userNote.value?.sources ?? []),
        };
      },
    );
  });

  it("shows nothing for a draft with nothing to say, or when the endpoint refuses", async () => {
    answer({
      empty: { publication: null, crops: [], searches: [] },
    });
    const empty = await mount("empty");
    expect(
      empty.find('[data-testid="person-draft-declarations"]').exists(),
    ).toBe(false);
    const refused = await mount("refused");
    expect(
      refused.find('[data-testid="person-draft-declarations"]').exists(),
    ).toBe(false);
    expect(imageCalls()).toEqual([]);
  });

  it("draws the crop the line is about, and the rest when asked", async () => {
    answer({
      three: {
        publication: null,
        crops: [
          crop(),
          crop({ id: "second-p0", answers: 0 }),
          crop({ id: "third-p0", answers: 0 }),
        ],
        searches: [],
      },
    });
    const block = await mount("three");

    expect(block.find("#ddecl-line").text()).toBe(
      "3 oświadczenia majątkowe czekają na czytelników.",
    );
    expect(block.findAll('[data-testid="draft-declaration"]')).toHaveLength(1);
    expect(imageCalls()).toEqual(["/api/declarations/open-p0/images"]);
    expect(block.find('[data-testid="draft-declaration"]').text()).toContain(
      "czeka na czytelników, 1 odpowiedź",
    );
    expect(block.find("[data-document-link]").attributes("href")).toBe(
      "https://bip.strzelin.pl/download/1",
    );

    await block.find("[data-show-all]").trigger("click");
    await flushPromises();
    expect(block.findAll('[data-testid="draft-declaration"]')).toHaveLength(3);
    expect(imageCalls()).toHaveLength(3);
  });

  it("tells only an admin what to do about a held page", async () => {
    const held: PersonDeclarationCrops = {
      publication: { status: "held", reason: "two_places", paidPost: true },
      crops: [
        crop({
          status: "agreed",
          agreed: "1979-07-15",
          agreedBy: "readers",
          outcome: "queued",
        }),
      ],
      searches: [],
    };
    answer({ held, held2: held });

    const reader = await mount("held");
    expect(reader.find("#ddecl-line").text()).toBe(
      "Automatyczna publikacja wstrzymana: kandydatura w dwóch miejscach naraz.",
    );
    expect(reader.find("[data-admin-note]").exists()).toBe(false);
    // One crop: nothing to fold.
    expect(reader.find("[data-show-all]").exists()).toBe(false);

    isAdmin.value = true;
    const admin = await mount("held2");
    expect(admin.find("[data-admin-note]").text()).toBe(
      "Kandydatury wypadają w dwóch miejscach naraz. Przy publikacji ręcznej zaznacz tylko właściwą.",
    );
  });

  it("lists the elections won and where the crawler looked, for a draft with no crop", async () => {
    answer({
      missing: {
        publication: null,
        crops: [],
        searches: [
          {
            year: 2024,
            office: "Wójt",
            unit: "powiat strzeliński",
            status: null,
            reason: null,
            files: 0,
            bipUrl: null,
          },
          {
            year: 2018,
            office: "Rada gminy",
            unit: "Strzelin (gmina miejsko-wiejska)",
            status: "not_found",
            reason: "unreachable",
            files: 0,
            bipUrl: "https://bip.strzelin.pl/rada",
          },
        ],
      },
    });
    const block = await mount("missing");

    expect(block.find("#ddecl-line").text()).toBe(
      "Nie mamy oświadczenia majątkowego.",
    );
    const rows = block.findAll('[data-testid="draft-declaration-search"]');
    expect(rows.map((row) => row.text().replace(/\s+/g, " "))).toEqual([
      "wybory 2024 Wójt powiat strzeliński jeszcze nie szukaliśmy",
      "wybory 2018 Rada gminy Strzelin (gmina miejsko-wiejska) nie znaleziono: BIP nie odpowiada bip.strzelin.pl",
    ]);
    expect(rows[1]!.find("[data-bip-link]").attributes("href")).toBe(
      "https://bip.strzelin.pl/rada",
    );
    expect(block.find("[data-show-all]").exists()).toBe(false);
    expect(imageCalls()).toEqual([]);
  });

  it("says a declaration nothing was cut from is linked all the same", async () => {
    answer({
      failed: {
        publication: null,
        crops: [
          crop({
            id: "failed-p0",
            status: "failed",
            failure: "blank_field",
            imageSize: null,
          }),
        ],
        searches: [],
      },
    });
    const block = await mount("failed");

    expect(block.find("#ddecl-line").text()).toBe(
      "Z oświadczenia majątkowego nie udało się wyciąć daty urodzenia.",
    );
    const clip = block.find('[data-testid="draft-declaration"]');
    expect(clip.text()).toContain("bez wycinka: puste pole daty");
    expect(clip.text()).not.toContain("Datę odczytał program");
    expect(clip.find("[data-document-link]").exists()).toBe(true);
    expect(imageCalls()).toEqual([]);
  });

  it("puts a link found by hand into the reader's note, and lists it as theirs", async () => {
    answer({
      linking: {
        publication: null,
        crops: [],
        searches: [
          {
            year: 2018,
            office: "Rada gminy",
            unit: "Strzelin (gmina miejsko-wiejska)",
            status: "not_found",
            reason: "not_listed",
            files: 0,
            bipUrl: null,
          },
        ],
      },
    });
    const written = { url: "https://example.pl/a", note: "Ciekawe" };
    notes.userNote.value = {
      userUid: "reader",
      nodeId: "linking",
      sources: [written],
    };
    const block = await mount("linking");
    // What is in the note already is no declaration.
    expect(block.find('[data-testid="draft-declaration-link"]').exists()).toBe(
      false,
    );
    const add = block.find("[data-link-add]");
    expect(add.attributes("disabled")).toBeDefined();

    await block.find("[data-link-field] input").setValue("bip.strzelin.pl");
    expect(add.attributes("disabled")).toBeDefined();

    const url = "https://bip.strzelin.pl/rada/kowalska.pdf";
    await block.find("[data-link-field] input").setValue(`${url} `);
    expect(add.attributes("disabled")).toBeUndefined();
    await block.find('[data-testid="draft-declaration-add"]').trigger("submit");
    await flushPromises();

    expect(notes.userNote.value.sources).toEqual([
      written,
      {
        kind: "source",
        url,
        note: "Oświadczenie majątkowe",
        declarationGivenAt: expect.any(String),
      },
    ]);
    const given = block.findAll('[data-testid="draft-declaration-link"]');
    expect(given).toHaveLength(1);
    expect(given[0]!.text().replace(/\s+/g, " ")).toBe(
      "bip.strzelin.pl/rada/kowalska.pdf dziś, przez Ciebie",
    );
    expect(given[0]!.find("a").attributes("rel")).toBe("noopener nofollow ugc");
    expect(
      (block.find("[data-link-field] input").element as HTMLInputElement).value,
    ).toBe("");
  });

  it("lists somebody else's link, and writes no second note of it", async () => {
    answer({ known: { publication: null, crops: [], searches: [] } });
    notes.otherNotes.value = [givenBefore];
    const block = await mount("known");

    // Enough for the block to show, with no election won.
    expect(
      block
        .find('[data-testid="draft-declaration-link"]')
        .text()
        .replace(/\s+/g, " "),
    ).toBe("bip.strzelin.pl/a.pdf 18 listopada 2026");

    const field = block.find("[data-link-field] input");
    await field.setValue("https://bip.strzelin.pl/a.pdf");
    await block.find('[data-testid="draft-declaration-add"]').trigger("submit");
    await flushPromises();
    expect(notes.editSources).not.toHaveBeenCalled();
    expect((field.element as HTMLInputElement).value).toBe("");
  });

  it("says when a link was not saved, and keeps it in the field", async () => {
    answer({ failing: { publication: null, crops: [], searches: [] } });
    notes.otherNotes.value = [givenBefore];
    notes.editSources.mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    const block = await mount("failing");

    const field = block.find("[data-link-field] input");
    await field.setValue("https://bip.strzelin.pl/b.pdf");
    await block.find('[data-testid="draft-declaration-add"]').trigger("submit");
    await flushPromises();

    expect(block.find("[data-link-field]").text()).toContain(
      "Nie udało się zapisać linku. Spróbuj ponownie.",
    );
    expect((field.element as HTMLInputElement).value).toBe(
      "https://bip.strzelin.pl/b.pdf",
    );
  });

  it("folds under its line, and stays folded on that page and no other", async () => {
    localStorage.removeItem("koryta:osoba:oswiadczenia-zwiniete");
    const three: PersonDeclarationCrops = {
      publication: null,
      crops: [crop({ id: "fold-p0" }), crop({ id: "fold2-p0", answers: 0 })],
      searches: [],
    };
    answer({ folded: three, other: structuredClone(three) });

    const block = await mount("folded");
    const toggle = block.get("[data-fold-toggle]");
    expect(toggle.attributes("aria-expanded")).toBe("true");
    expect(block.find("[data-fold-body]").exists()).toBe(true);

    await toggle.trigger("click");
    await flushPromises();
    expect(toggle.attributes("aria-expanded")).toBe("false");
    // The line stays; the crop and the fold go.
    expect(block.find("#ddecl-line").text()).toBe(
      "2 oświadczenia majątkowe czekają na czytelników.",
    );
    expect(block.find("[data-fold-body]").exists()).toBe(false);
    expect(
      JSON.parse(localStorage.getItem("koryta:osoba:oswiadczenia-zwiniete")!),
    ).toEqual(["folded"]);

    // The same page comes back folded, and asks for no picture.
    mockAuthRequest.mockClear();
    const again = await mount("folded");
    expect(again.get("[data-fold-toggle]").attributes("aria-expanded")).toBe(
      "false",
    );
    expect(imageCalls()).toEqual([]);

    // Another page is open.
    const other = await mount("other");
    expect(other.get("[data-fold-toggle]").attributes("aria-expanded")).toBe(
      "true",
    );

    // Unfolded, the page is open the next time too.
    await again.get("[data-fold-toggle]").trigger("click");
    expect(
      JSON.parse(localStorage.getItem("koryta:osoba:oswiadczenia-zwiniete")!),
    ).toEqual([]);
  });

  it("opens as the page loads where the browser keeps nothing usable", async () => {
    localStorage.setItem("koryta:osoba:oswiadczenia-zwiniete", "{not json");
    answer({
      broken: { publication: null, crops: [crop()], searches: [] },
    });
    const block = await mount("broken");
    expect(block.get("[data-fold-toggle]").attributes("aria-expanded")).toBe(
      "true",
    );
    localStorage.removeItem("koryta:osoba:oswiadczenia-zwiniete");
  });
});
