import { describe, it, expect, vi, afterEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ref } from "vue";
import PlaceDetailView from "../../../app/components/place/DetailView.vue";
import CompanySummary from "../../../app/components/card/CompanySummary.vue";
import ConnectionList from "../../../app/components/card/ConnectionList.vue";
import EmploymentHistory from "../../../app/components/card/EmploymentHistory.vue";
import AddRelationDialog from "../../../app/components/form/AddRelationDialog.vue";
import { authFetch, useAuthState } from "~/composables/auth";
import { useEdges, type EdgeNode } from "~/composables/edges";
import type { EdgeType, Node } from "../../../shared/model";

vi.mock("~/composables/auth", () => ({
  useAuthState: vi.fn(() => ({ user: ref(null), isAdmin: ref(false) })),
  authFetch: vi.fn(),
}));

vi.mock("~/composables/edges", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/edges")>()),
  useEdges: vi.fn(),
}));

// Even mounted shallow, the page starts the graph's lazy import - its canvas,
// v-network-graph and the simulation store. Nothing here looks at the graph,
// and that import can finish after the file's environment is torn down, which
// fails the run after every test has passed. An empty component answers it.
vi.mock("~/components/graph/Container.vue", () => ({
  default: { name: "GraphContainer", render: () => null },
}));

vi.mock("@plausible-analytics/tracker", () => ({
  init: vi.fn(),
  track: vi.fn(),
}));

const COMPANY = "skm";

/** An edge into the company from a region or a company, the shape `useEdges`
 * hands the page. */
function into(
  id: string,
  type: EdgeType,
  from: { id: string; name: string; type: "region" | "place" },
): EdgeNode {
  return {
    id,
    type,
    source: from.id,
    target: COMPANY,
    label: type,
    visibility: true,
    richNode: { ...from } as unknown as Node,
  };
}

const GDYNIA = { id: "teryt2262", name: "Gdynia", type: "region" as const };
const GDANSK = {
  id: "teryt2261011",
  name: "Gmina Gdańsk",
  type: "region" as const,
};

async function mountWith(
  sources: EdgeNode[],
  fields: Record<string, unknown> = {},
) {
  vi.mocked(authFetch).mockReturnValue({
    data: ref({
      node: {
        id: COMPANY,
        type: "place",
        name: "PKP SKM",
        published: true,
        ...fields,
      },
    }),
    status: ref("success"),
    refresh: vi.fn(),
  } as never);
  vi.mocked(useEdges).mockResolvedValue({
    sources: ref(sources),
    targets: ref([]),
    referencedIn: ref([]),
    refresh: vi.fn(),
  } as never);
  return mountSuspended(PlaceDetailView, {
    props: { nodeId: COMPANY },
    // Every child stubbed: the lists, the graph and the notes each fetch on
    // their own, and what is under test is what the page hands them. The
    // card's content is still drawn, since the lists sit inside it.
    shallow: true,
    global: { renderStubDefaultSlot: true },
  });
}

describe("place/DetailView", () => {
  it("reads the location off the seat, not off a region that owns the company", async () => {
    // PKP SKM is registered in Gdynia and part owned by Gmina Gdańsk, whose
    // `owns` edge came back first - and was printed as „Lokalizacja".
    const page = await mountWith([
      into("edge_teryt2261011_skm_owns", "owns", GDANSK),
      into("seat1", "seat", GDYNIA),
    ]);
    expect(page.findComponent(CompanySummary).props("location")).toBe("Gdynia");
  });

  it("lists the owners, and not the town the company is registered in", async () => {
    // A gmina that owns the company it seats is an owner by its `owns` edge.
    // Gdynia only seats it, and was listed as an owner too (report tBhGtaiK,
    // on a company registered in Warsaw).
    const page = await mountWith([
      into("seat1", "seat", GDANSK),
      into("edge_teryt2261011_skm_owns", "owns", GDANSK),
      into("seat2", "seat", GDYNIA),
    ]);
    const owners = page
      .findAllComponents(ConnectionList)
      .find((list) => list.props("title") === "Właściciele")!;
    expect(owners.props("edges").map((e: EdgeNode) => e.id)).toEqual([
      "edge_teryt2261011_skm_owns",
    ]);
    // The header says where the company sits, so the seat is no row of the
    // history underneath either.
    expect(page.findComponent(EmploymentHistory).props("edges")).toEqual([]);
  });

  it("lists whoever holds 10% or less under „Udział”", async () => {
    const owner = (id: string, fields: Partial<EdgeNode> = {}) => ({
      ...into(id, "owns", { id, name: id, type: "place" }),
      ...fields,
    });
    const page = await mountWith([
      owner("orlen", { share: 99.99 }),
      owner("skarb", { share: 0.01 }),
      owner("nieznany"),
      owner("dawny", { end_date: "2022-10-19" }),
    ]);
    const listed = (title: string) =>
      page
        .findAllComponents(ConnectionList)
        .find((list) => list.props("title") === title)!
        .props("edges")
        .map((e: EdgeNode) => e.id);

    expect(listed("Właściciele")).toEqual(["orlen", "nieznany", "dawny"]);
    expect(listed("Udział")).toEqual(["skarb"]);
  });

  it("tells the add dialog that the company's page is live", async () => {
    const page = await mountWith([]);
    expect(page.findComponent(AddRelationDialog).props("nodePublished")).toBe(
      true,
    );
  });

  it("prints no location for a company with a gmina owner and no seat", async () => {
    const page = await mountWith([
      into("edge_teryt2261011_skm_owns", "owns", GDANSK),
    ]);
    expect(page.findComponent(CompanySummary).props("location")).toBe(
      undefined,
    );
  });

  it("says that a removed page was removed", async () => {
    const REMOVED = "Strona usunięta - widzą ją tylko administratorzy.";
    expect((await mountWith([], { deleted: true })).text()).toContain(REMOVED);
    expect((await mountWith([])).text()).not.toContain(REMOVED);
  });
});

/** An admin's edit of the company is its own review, so the page lets it go
 * live on saving - see `apply` on /api/revisions/create. */
describe("place/DetailView, an admin's edit of the company", () => {
  const signedIn = (admin: boolean) =>
    vi.mocked(useAuthState).mockReturnValue({
      user: ref({ uid: "reader" }),
      isAdmin: ref(admin),
    } as never);

  afterEach(() => {
    vi.mocked(useAuthState).mockImplementation(
      () => ({ user: ref(null), isAdmin: ref(false) }) as never,
    );
  });

  it("lets an admin's edit go live, and nobody else's", async () => {
    signedIn(true);
    const admin = await mountWith([]);
    expect(admin.findComponent(CompanySummary).props("canApply")).toBe(true);

    signedIn(false);
    const contributor = await mountWith([]);
    expect(contributor.findComponent(CompanySummary).props("canApply")).toBe(
      false,
    );
  });

  it("reads the company again once the edit went live", async () => {
    signedIn(true);
    const page = await mountWith([]);
    const { refresh } = vi.mocked(authFetch).mock.results.at(-1)!.value as {
      refresh: ReturnType<typeof vi.fn>;
    };

    page.findComponent(CompanySummary).vm.$emit("applied");

    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
