import { describe, it, expect, vi, beforeEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import NoteEditor from "../../app/components/note/Editor.vue";
import { ref } from "vue";
import { useAuthState } from "~/composables/auth";
import { useNotes } from "~/composables/notes";

// Mocks must be hoisted or at top
vi.mock("~/composables/auth", () => ({
  useAuthState: vi.fn(() => ({ user: ref({ uid: "test-user-id" }) })),
}));

// Only useNotes is stubbed; the kind config the editor renders its buttons from
// is real, so the buttons stay in sync with it.
vi.mock("~/composables/notes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/notes")>()),
  useNotes: vi.fn(() => ({
    userNote: ref(null),
    otherNotes: ref([]),
    saveNote: vi.fn(),
  })),
}));

vi.mock("@plausible-analytics/tracker", () => ({
  init: vi.fn(),
  track: vi.fn(),
}));

describe("NoteEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows add source button when logged in but no note exists", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([]),
      saveNote: vi.fn(),
    });

    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });

    expect(wrapper.text()).toContain("Dodaj źródło");
  });

  it("describes what the note is about, defaulting to a person", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([]),
      saveNote: vi.fn(),
    });

    const person = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });
    expect(person.text()).toContain("na temat tej osoby");

    const company = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123", nodeType: "place" as const },
    });
    expect(company.text()).toContain("na temat tej spółki");
    expect(company.text()).not.toContain("tej osoby");
  });

  it("says who reads a note before somebody writes one", async () => {
    // A note on a person is for signed in readers (firestore.rules), so
    // calling it public would be a promise the page does not keep.
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([]),
      saveNote: vi.fn(),
    });

    /** The section's „(i)”, opened - which is where the sentence lives. */
    const explanationFor = async (nodeType: "person" | "place") => {
      document.body.innerHTML = "";
      const wrapper = await mountSuspended(NoteEditor, {
        props: { nodeId: "node-123", nodeType },
        attachTo: document.body,
      });
      await wrapper.get("[data-testid='section-info']").trigger("click");
      const text = document.body.textContent;
      wrapper.unmount();
      return text;
    };

    const person = await explanationFor("person");
    expect(person).toContain("Notatki o osobach widzą tylko zalogowani");
    expect(person).not.toContain("Notatki są publiczne");

    expect(await explanationFor("place")).toContain("Notatki są publiczne");
  });

  it("asks for the notes knowing whose page they are on", async () => {
    // What lets `useNotes` leave a logged out reader's query for a person's
    // notes unasked, rather than have the rules refuse it.
    await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123", nodeType: "person" as const },
    });
    const [, nodeType] = (useNotes as any).mock.calls.at(-1);
    expect(nodeType.value).toBe("person");
  });

  it("shows the form when add source button is clicked", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([]),
      saveNote: vi.fn(),
    });

    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });

    const addSourceBtn = wrapper
      .findAll("button")
      .find((b) => b.text().includes("Dodaj źródło"));
    await addSourceBtn?.trigger("click");

    expect(wrapper.html()).not.toContain("Notatki pozwalają");
    expect(wrapper.html()).toContain("Zapisz");
  });

  it("calls saveNote when save is clicked", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    const mockSaveNote = vi.fn().mockResolvedValue(undefined);
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([]),
      saveNote: mockSaveNote,
    });

    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });

    // Start editing
    const addSourceBtn = wrapper
      .findAll("button")
      .find((b) => b.text().includes("Dodaj źródło"));
    await addSourceBtn?.trigger("click");

    const saveBtn = wrapper
      .findAll("button")
      .find((b) => b.text().includes("Zapisz"));
    expect(saveBtn).toBeTruthy();

    await saveBtn?.trigger("click");

    expect(mockSaveNote).toHaveBeenCalledWith({
      sources: [{ url: "", note: "", kind: "source" }],
    });
  });

  // Half a sentence on the page and the rest behind the heading's „(i)”:
  // „tekst który wyjaśnia o co chodzi (...) robi straszny bloat na stronie”.
  // Nothing was deleted - the examples an alpha tester was missing are one
  // click away rather than five lines of the page.
  it("leaves one question on the page and the instructions in the bubble", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([]),
      saveNote: vi.fn(),
    });

    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });

    expect(wrapper.get("p.k-lead").text()).toBe(
      "Wiesz więcej na temat tej osoby?",
    );
    expect(wrapper.text()).not.toContain("Wklej tu");

    await wrapper.get("[data-testid='section-info']").trigger("click");
    expect(document.body.textContent).toContain("Wklej tu, co udało Ci się");
    expect(document.body.textContent).toContain("To imiennik");
  });

  // The bubble goes with the lead it belongs to: somebody who has written a
  // note is not still being told how to write one.
  it("drops the bubble once the reader has a note of their own", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote: ref({ sources: [{ url: "", note: "moja", kind: "source" }] }),
      otherNotes: ref([]),
      saveNote: vi.fn(),
    });

    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });

    expect(wrapper.find("p.k-lead").exists()).toBe(false);
    expect(wrapper.find("[data-testid='section-info']").exists()).toBe(false);
  });

  it("offers an entry point for each note kind", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([]),
      saveNote: vi.fn(),
    });

    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });

    expect(wrapper.text()).toContain("Opisz błąd");
    expect(wrapper.text()).toContain("Zgłoś brak");
  });

  // „Nie wiadomo co do tego służy i po co są dwa”, about this button standing
  // under „Zaproponuj zmianę” in the side panel. Its label no longer repeats
  // that one, and hovering it says which queue it writes to.
  it("says what the correction button is for", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([]),
      saveNote: vi.fn(),
    });

    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });

    expect(wrapper.text()).not.toContain("Zgłoś poprawkę");

    const correction = wrapper
      .findAll("button")
      .find((b) => b.text().includes("Opisz błąd"));
    await correction?.trigger("mouseenter");
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        "opisz to własnymi słowami, przeczyta to redakcja",
      ),
    );
  });

  it("records the kind chosen when adding an entry", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    const mockSaveNote = vi.fn().mockResolvedValue(undefined);
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([]),
      saveNote: mockSaveNote,
    });

    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });

    const addChangeBtn = wrapper
      .findAll("button")
      .find((b) => b.text().includes("Opisz błąd"));
    await addChangeBtn?.trigger("click");

    const saveBtn = wrapper
      .findAll("button")
      .find((b) => b.text().includes("Zapisz"));
    await saveBtn?.trigger("click");

    expect(mockSaveNote).toHaveBeenCalledWith({
      sources: [{ url: "", note: "", kind: "change_request" }],
    });
  });

  // The shape of the section, rather than what it does - because "the notes
  // look like they came from another site" was reported twice and both fixes
  // before this one moved the chrome and left the entries alone. The section
  // is `PageSection`, the same component "Zmiany na stanowisku" and "Fakty z
  // artykułów" render through, and the entries stack full width the way every
  // other section on a person's page stacks its own.
  it("draws itself as one of the page's sections, with its entries stacked", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([
        {
          sources: [
            { note: "pierwsza", kind: "source" },
            { note: "druga", kind: "missing" },
          ],
        },
      ]),
      saveNote: vi.fn(),
    });

    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });

    const section = wrapper.get("[data-testid='note-editor']");
    expect(section.element.tagName).toBe("SECTION");
    // The shell's own padding, and no margin of its own: the page that stacks
    // the sections owns the gap, and `mb-4` here left 32px under the notes
    // where their neighbours leave 16.
    expect(section.classes()).toContain("px-2");
    expect(section.classes()).not.toContain("mb-4");
    expect(section.get(".sec-head h3").text()).toBe("Notatki");

    // Two entries, one under another. The two-up grid is what made the section
    // its own layout, and three of the six callers already opted out of it.
    expect(wrapper.find(".v-row").exists()).toBe(false);
    expect(wrapper.findAll(".note-entry")).toHaveLength(2);
    expect(wrapper.get(".note-entry").classes()).toContain("k-card");
    expect(wrapper.get(".note-entries").classes()).not.toContain(
      "note-entries--columns",
    );
  });

  // „Kiedy jest dużo miejsca, to powinny być dwie kolumny (na stronie osoby na
  // komputerze) ale nie w sidepanelu.” The side panel mounts this same
  // component, so the columns are the caller's to ask for rather than the
  // default; the breakpoint itself is CSS, which jsdom does not apply.
  it("puts its entries in two columns only for a caller that asks", async () => {
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote: ref(null),
      otherNotes: ref([
        {
          sources: [
            { note: "pierwsza", kind: "source" },
            { note: "druga", kind: "missing" },
          ],
        },
      ]),
      saveNote: vi.fn(),
    });

    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123", columns: true },
    });

    expect(wrapper.get(".note-entries").classes()).toContain(
      "note-entries--columns",
    );
    expect(wrapper.findAll(".note-entry")).toHaveLength(2);
  });

  it("keeps an entry filed elsewhere on the page while it is open", async () => {
    const own = {
      url: "https://bip.example.pl/oswiadczenie.pdf",
      note: "pierwsza",
      kind: "source" as const,
    };
    const filed = { note: "fakt z artykułu", kind: "source" as const };
    const userNote = ref({ sources: [own] });
    const saved = vi.fn(async (note: { sources: (typeof own)[] }) => {
      userNote.value = { sources: note.sources.map((entry) => ({ ...entry })) };
    });
    (useAuthState as any).mockReturnValue({ user: ref({ uid: "test-user" }) });
    (useNotes as any).mockReturnValue({
      userNote,
      otherNotes: ref([]),
      saveNote: saved,
      attachArticleIds: vi.fn(),
    });
    const wrapper = await mountSuspended(NoteEditor, {
      props: { nodeId: "node-123" },
    });
    const press = async (label: string) => {
      const button = wrapper
        .findAll("button")
        .find((b) => b.text().includes(label));
      await button!.trigger("click");
      await flushPromises();
    };

    await press("Edytuj");
    await wrapper.get("textarea").setValue("pierwsza, poprawiona");
    userNote.value = { sources: [own, filed] };
    await flushPromises();
    // An admin's word on an entry adds none, and the mark that the box of
    // declaration links puts on an address already here comes along.
    const declarationGivenAt = "2026-12-23T18:00:00.000Z";
    userNote.value = {
      sources: [
        { ...own, adminStatus: "resolved", declarationGivenAt } as typeof own,
        filed,
      ],
    };
    await flushPromises();
    await press("Zapisz");

    expect(saved).toHaveBeenCalledWith({
      sources: [
        { ...own, note: "pierwsza, poprawiona", declarationGivenAt },
        filed,
      ],
    });
    expect(wrapper.findAll(".note-entry__text").map((p) => p.text())).toEqual([
      "pierwsza, poprawiona",
      "fakt z artykułu",
    ]);
  });
});
