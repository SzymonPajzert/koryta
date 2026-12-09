import { describe, it, expect, vi, afterEach } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import { createError, getQuery } from "h3";
import { usePlaceFilterOnDemand } from "../../app/composables/placeFilter";
import { useQueryFilters } from "../../app/composables/queryFilters";

const { reader } = vi.hoisted(() => ({
  reader: { value: null as unknown },
}));

// A signed in reader brings `useAuthState`'s user document with them.
vi.mock("vuefire", async (importOriginal) => {
  const actual = await importOriginal<typeof import("vuefire")>();
  return {
    ...actual,
    useFirebaseApp: vi.fn(() => ({ name: "[DEFAULT]" })),
    useFirebaseAuth: vi.fn(() => ({ currentUser: null })),
    useCurrentUser: vi.fn(() => ref(reader.value)),
    useIsCurrentUserLoaded: vi.fn(() => ref(true)),
    useDocument: vi.fn(() => ref(null)),
  };
});
vi.mock("firebase/firestore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase/firestore")>();
  return {
    ...actual,
    getFirestore: vi.fn(() => ({})),
    collection: vi.fn(() => ({})),
    doc: vi.fn(() => ({})),
  };
});

// A harness left mounted follows the next test's route, and asks for its
// places too.
enableAutoUnmount(afterEach);

/** Every request the endpoints below answered, in order: `list` for the list
 * of every place, a node id for one page. `:latest` where it was asked for. */
const asked: string[] = [];

/** Holds the list back until a test lets it go, so the loading state can be
 * seen. */
let releaseList: (() => void) | undefined;
let holdList = false;
let failList = false;

const place = (id: string, name: string, krsNumber?: string) => ({
  id,
  name,
  type: "place",
  krsNumber,
  published: true,
  visibility: true,
});

registerEndpoint("/api/nodes", async (event) => {
  const query = getQuery(event);
  asked.push(`list:${query.type}${query.latest ? ":latest" : ""}`);
  if (holdList) await new Promise<void>((resolve) => (releaseList = resolve));
  if (failList) throw createError({ statusCode: 500 });
  return {
    nodes: {
      zaklad: place("zaklad", "Zakład Testowy"),
      firma1: place("firma1", "Firma Testowa", "0000000001"),
    },
  };
});
registerEndpoint("/api/nodes/firma1", (event) => {
  asked.push(`firma1${getQuery(event).latest ? ":latest" : ""}`);
  return { node: place("firma1", "Firma Testowa", "0000000001") };
});
// A page nobody has published yet: a 404 for a guest, as the server answers.
registerEndpoint("/api/nodes/szkic", (event) => {
  const latest = !!getQuery(event).latest;
  asked.push(`szkic${latest ? ":latest" : ""}`);
  if (!latest) throw createError({ statusCode: 404 });
  return { node: { ...place("szkic", "Szkic Spółki"), published: false } };
});

type Filter = ReturnType<typeof usePlaceFilterOnDemand>;

async function mountFilter(route: string): Promise<Filter> {
  let filter: Filter | undefined;
  await mountSuspended(
    defineComponent({
      setup() {
        const { arrayFilter, setQuery } = useQueryFilters();
        filter = usePlaceFilterOnDemand(arrayFilter, setQuery);
        return () => h("div");
      },
    }),
    { route },
  );
  await flushPromises();
  return filter!;
}

afterEach(() => {
  asked.length = 0;
  holdList = false;
  failList = false;
  releaseList?.();
  releaseList = undefined;
  reader.value = null;
});

describe("usePlaceFilterOnDemand", () => {
  /** The list is megabytes, and 3 readers in 100 pick an employer. */
  it("asks for no list of places until the employer field wants it", async () => {
    const filter = await mountFilter("/eksploruj/tabela?teryt=1261");

    expect(asked).toEqual([]);
    expect(filter.availableCompanies.value).toEqual([]);
    expect(filter.companiesLoading.value).toBe(false);

    holdList = true;
    filter.loadCompanies();
    await vi.waitFor(() => expect(asked).toEqual(["list:place"]));
    expect(filter.companiesLoading.value).toBe(true);

    releaseList!();
    await vi.waitFor(() => expect(filter.companiesLoading.value).toBe(false));
    expect(filter.availableCompanies.value).toEqual([
      { title: "Firma Testowa", value: "firma1" },
      { title: "Zakład Testowy", value: "zaklad" },
    ]);
  });

  it("asks for the list once, however often the field gets focus", async () => {
    const filter = await mountFilter("/eksploruj/tabela");

    filter.loadCompanies();
    await vi.waitFor(() => expect(asked).toEqual(["list:place"]));
    await flushPromises();
    filter.loadCompanies();
    filter.loadCompanies();
    await flushPromises();

    expect(asked).toEqual(["list:place"]);
  });

  it("asks again after a list that failed to arrive", async () => {
    failList = true;
    const filter = await mountFilter("/eksploruj/tabela");

    filter.loadCompanies();
    await vi.waitFor(() => expect(asked).toContain("list:place"));
    await vi.waitFor(() => expect(filter.companiesLoading.value).toBe(false));
    expect(filter.availableCompanies.value).toEqual([]);
    // ofetch sends a failed GET once more by itself.
    const failed = asked.length;

    failList = false;
    filter.loadCompanies();
    await vi.waitFor(() =>
      expect(filter.availableCompanies.value).toHaveLength(2),
    );
    expect(asked).toHaveLength(failed + 1);
  });

  /** What the chips, the summary card and the hidden count read, a few
   * kilobytes where the list is megabytes. */
  it("names a place the link picks from its own page", async () => {
    const filter = await mountFilter("/eksploruj/tabela?place=firma1");

    await vi.waitFor(() =>
      expect(filter.pickedPlaces.value.firma1?.name).toBe("Firma Testowa"),
    );
    expect(filter.availableCompanies.value).toEqual([
      { title: "Firma Testowa", value: "firma1" },
    ]);
    expect(asked).toEqual(["firma1"]);
  });

  it("offers a picked place once when the list arrives", async () => {
    const filter = await mountFilter("/eksploruj/tabela?place=firma1");
    await vi.waitFor(() => expect(asked).toEqual(["firma1"]));

    filter.loadCompanies();
    await vi.waitFor(() =>
      expect(filter.availableCompanies.value).toHaveLength(2),
    );
    expect(filter.availableCompanies.value).toEqual([
      { title: "Firma Testowa", value: "firma1" },
      { title: "Zakład Testowy", value: "zaklad" },
    ]);
  });

  it("leaves out a place the reader may not see", async () => {
    const filter = await mountFilter("/eksploruj/tabela?place=szkic");

    await vi.waitFor(() => expect(asked).toEqual(["szkic"]));
    await flushPromises();
    expect(filter.pickedPlaces.value).toEqual({});
  });

  it("asks a signed in reader's places with latest, which a draft needs", async () => {
    reader.value = {
      uid: "redaktor",
      getIdToken: () => Promise.resolve("token"),
    };
    const filter = await mountFilter("/eksploruj/tabela?place=szkic");

    await vi.waitFor(() =>
      expect(filter.pickedPlaces.value.szkic?.name).toBe("Szkic Spółki"),
    );
    expect(asked).toEqual(["szkic:latest"]);
  });

  /** A link from before employers were keyed on node ids names them by KRS
   * number, and only the list can say which node that is. */
  it("asks for the list at once for a krs link, and names what it maps to", async () => {
    const filter = await mountFilter("/eksploruj/tabela?krs=0000000001");

    await vi.waitFor(() =>
      expect(filter.filterPlace.value).toEqual(["firma1"]),
    );
    await vi.waitFor(() =>
      expect(filter.pickedPlaces.value.firma1?.name).toBe("Firma Testowa"),
    );
    await flushPromises();
    expect(asked).toEqual(["list:place"]);
  });

  /** A reader who picks one employer after another from the list would
   * otherwise ask for every picked page again with each pick. */
  it("reads no page for a place the list already holds", async () => {
    const filter = await mountFilter("/eksploruj/tabela");
    filter.loadCompanies();
    await vi.waitFor(() =>
      expect(filter.availableCompanies.value).toHaveLength(2),
    );

    filter.filterPlace.value = ["zaklad"];
    await vi.waitFor(() =>
      expect(filter.pickedPlaces.value.zaklad?.name).toBe("Zakład Testowy"),
    );
    await flushPromises();
    expect(asked).toEqual(["list:place"]);
  });
});
