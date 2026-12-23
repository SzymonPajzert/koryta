import { describe, it, expect, vi } from "vitest";
import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { mount } from "@vue/test-utils";
import { createVuetify } from "vuetify";
import * as components from "vuetify/components";
import * as directives from "vuetify/directives";
import EmploymentHistory from "../../../app/components/card/EmploymentHistory.vue";
import PartyChip from "../../../app/components/PartyChip.vue";
import ChipPublicCompany from "../../../app/components/chip/PublicCompany.vue";
import ChipRelativeDuration from "../../../app/components/chip/RelativeDuration.vue";
import type { EdgeNode } from "../../../app/composables/edges";
import { UNKNOWN_END_REASON } from "../../../shared/electionDays";

const vuetify = createVuetify({ components, directives });

const { navigateTo } = vi.hoisted(() => ({ navigateTo: vi.fn() }));
mockNuxtImport("navigateTo", () => navigateTo);

function edge(fields: Partial<EdgeNode>): EdgeNode {
  return {
    id: "e1",
    type: "employed",
    label: "Zarząd",
    source: "person",
    target: "place",
    richNode: { id: "place", type: "place", name: "PKP" },
    ...fields,
  } as EdgeNode;
}

async function render(edges: EdgeNode[]) {
  return await mountSuspended(EmploymentHistory, { props: { edges } });
}

describe("CardEmploymentHistory", () => {
  it("shows the period of a dated relation", async () => {
    const wrapper = await render([
      edge({ start_date: "2014-11-06", end_date: "2017-08-25" }),
    ]);
    expect(wrapper.text()).toContain("2014-11-06 - 2017-08-25");
    // Anchors the selector the undated case asserts the absence of.
    expect(
      wrapper.findComponent({ name: "ChipRelativeDuration" }).exists(),
    ).toBe(true);
  });

  it("lets a narrow row break a period between its days only", async () => {
    const wrapper = await render([
      edge({ start_date: "2014-11-06", end_date: "2017-08-25" }),
    ]);

    expect(
      wrapper.findAll(".text-no-wrap").map((piece) => piece.text()),
    ).toEqual(["2014-11-06 -", "2017-08-25"]);
  });

  it("marks a candidacy the person won", async () => {
    // `elected` is set on 2 of the 14,518 stored candidacies and nothing
    // rendered it, so no page could say anybody won anything.
    const wrapper = await render([
      edge({
        id: "won",
        type: "election",
        label: "kandydatura",
        elected: true,
      }),
    ]);
    expect(wrapper.find('[data-testid="edge-elected-won"]').exists()).toBe(
      true,
    );
    expect(wrapper.text()).toContain("Wybrany");
  });

  it("says nothing about a candidacy that carries no win", async () => {
    // `false` is not "lost": `useEdgeEdit` writes it for every box a
    // contributor left unticked, and PKW published no result at all for
    // 68,728 of its 97,748 candidacy rows. Neither case may print a verdict
    // about a named person.
    for (const elected of [false, undefined]) {
      const wrapper = await render([
        edge({ id: "e1", type: "election", label: "kandydatura", elected }),
      ]);
      expect(wrapper.find('[data-testid="edge-elected-e1"]').exists()).toBe(
        false,
      );
      expect(wrapper.text()).not.toContain("Wybrany");
    }
  });

  it("drops the duration bar for a relation that carries no dates", async () => {
    // `connection` has no date fields in the schema, so every one of them would
    // otherwise draw a full-width bar over a span nobody recorded.
    const wrapper = await render([
      edge({ type: "connection", label: "kolega z zarządu" }),
    ]);
    expect(wrapper.text()).toContain("kolega z zarządu");
    expect(
      wrapper.findComponent({ name: "ChipRelativeDuration" }).exists(),
    ).toBe(false);
  });

  it("never renders undefined for an undated employment", async () => {
    const wrapper = await render([edge({ label: "zastępca prezesa" })]);
    expect(wrapper.text()).not.toContain("undefined");
  });

  it("offers no removal to a reader who is not an admin", async () => {
    // Removing takes effect at once rather than joining a review queue, so the
    // control has to be absent rather than merely refused by the server.
    const wrapper = await render([edge({})]);
    expect(wrapper.find('[data-testid="edge-remove-e1"]').exists()).toBe(false);
  });

  it("hands each row's publication state to the badge that draws it", async () => {
    // What decides whether the badge offers „Opublikuj" is the rule
    // /api/edges/publish enforces - neither end still a draft - and the row is
    // where both halves of it are known: the far end off `richNode`, the near
    // one off the page this list belongs to.
    const wrapper = await mountSuspended(EmploymentHistory, {
      props: {
        edges: [
          edge({
            visibility: false,
            richNode: {
              id: "place",
              type: "place",
              name: "PKP",
              visibility: true,
            },
          }),
        ],
        subjectPublished: true,
      },
    });

    const badge = wrapper.findComponent({ name: "ChipEdgeDraftStatus" });
    expect(badge.props()).toMatchObject({
      edgeId: "e1",
      published: false,
      publishable: true,
    });
  });

  it("does not offer publishing a relation whose far end is a draft", async () => {
    const wrapper = await mountSuspended(EmploymentHistory, {
      props: {
        edges: [
          edge({
            visibility: false,
            richNode: {
              id: "place",
              type: "place",
              name: "PKP",
              visibility: false,
            },
          }),
        ],
        subjectPublished: true,
      },
    });

    expect(
      wrapper.findComponent({ name: "ChipEdgeDraftStatus" }).props(),
    ).toMatchObject({ publishable: false });
  });

  it("hands the candidacies of one election in two places their clash", async () => {
    // Jacek Wojciech Kowalski's page, 2026-10-14: powiat gnieźnieński (3003)
    // and powiat kozienicki (1407) in 2002, and only gnieźnieński after.
    const run = (id: string, teryt: string, year: string) =>
      edge({
        id,
        type: "election",
        label: "kandydatura",
        source: "kowalski",
        target: `teryt${teryt}`,
        start_date: `${year}-01-01`,
        position: "Samorząd",
        richNode: { id: `teryt${teryt}`, type: "region", name: teryt },
      });
    const wrapper = await render([
      run("gniezno-2002", "3003", "2002"),
      run("kozienice-2002", "1407", "2002"),
      run("gniezno-2006", "3003", "2006"),
      edge({}),
    ]);

    const clashOf = (id: string) =>
      wrapper
        .findAllComponents({ name: "ChipPlaceClash" })
        .find((chip) => (chip.props("edge") as EdgeNode).id === id)
        ?.props("clash") as { year: string; rows: EdgeNode[] } | undefined;
    expect(clashOf("gniezno-2002")?.year).toBe("2002");
    expect(clashOf("kozienice-2002")?.rows.map((row) => row.id)).toEqual([
      "gniezno-2002",
      "kozienice-2002",
    ]);
    expect(clashOf("gniezno-2006")).toBeUndefined();
    expect(clashOf("e1")).toBeUndefined();
  });

  it("hands one election's runs their clash whatever their offices, and no by-election", async () => {
    // As the publication's hold groups them: a gmina council run and a
    // sejmik run of 2024 are one local election, a by-election is not.
    const run = (
      id: string,
      teryt: string,
      position: EdgeNode["position"],
      byElection = false,
    ) =>
      edge({
        id,
        type: "election",
        label: "kandydatura",
        source: "osoba",
        target: `teryt${teryt}`,
        start_date: "2024-04-07",
        position,
        by_election: byElection,
        richNode: { id: `teryt${teryt}`, type: "region", name: teryt },
      });
    const wrapper = await render([
      run("gmina", "1414", "Rada gminy"),
      run("sejmik", "24", "Sejmik"),
      run("uzupelniajace", "0201", "Rada gminy", true),
    ]);

    const clashOf = (id: string) =>
      wrapper
        .findAllComponents({ name: "ChipPlaceClash" })
        .find((chip) => (chip.props("edge") as EdgeNode).id === id)
        ?.props("clash") as { election: string; rows: EdgeNode[] } | undefined;
    expect(clashOf("gmina")?.election).toBe("local-2024");
    expect(clashOf("sejmik")?.rows.map((row) => row.id)).toEqual([
      "gmina",
      "sejmik",
    ]);
    expect(clashOf("uzupelniajace")).toBeUndefined();
  });

  it("asks the page to remove the row an admin clicked", async () => {
    const wrapper = await mountSuspended(EmploymentHistory, {
      props: { edges: [edge({})], canRemove: true },
    });

    await wrapper.get('[data-testid="edge-remove-e1"]').trigger("click");

    // The edge itself, not its id: the dialog names the relation being removed
    // and needs the far end and the dates to do it.
    expect(wrapper.emitted("remove")?.[0]?.[0]).toMatchObject({ id: "e1" });
  });
});

/** Whose organ names the seat. Both directions of the same rename, because
 * the card is drawn on a person's page and on an institution's and reads the
 * institution off a different end of the row in each. */
describe("EmploymentHistory sectors", () => {
  it("names the sector of an employer and links to the rest of it", async () => {
    const wrapper = await render([
      edge({
        richNode: {
          id: "place",
          type: "place",
          name: "PKP Intercity",
          categories: ["koleje"],
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any,
      }),
    ]);

    expect(wrapper.text()).toContain("Koleje");
    const chip = wrapper
      .findAllComponents({ name: "VChip" })
      .find((c) => c.text() === "Koleje")!;
    // Not a link of its own: the row already is one, to the employer, and a
    // link inside a link is what the browser's parser takes apart.
    expect(chip.element.tagName).not.toBe("A");
    navigateTo.mockClear();
    await chip.trigger("click");
    expect(navigateTo).toHaveBeenCalledWith(
      "/eksploruj/tabela?category=koleje",
    );
  });

  it("says nothing for an employer filed under no sector", async () => {
    const wrapper = await render([edge({})]);

    expect(
      wrapper.findComponent({ name: "ChipCompanyCategories" }).text(),
    ).toBe("");
  });

  it("says nothing for a row whose other end is not a company", async () => {
    // A candidacy points at a region, and `categories` there would be whatever
    // the region document happens to carry.
    const wrapper = await render([
      edge({
        type: "election",
        richNode: {
          id: "teryt1261",
          type: "region",
          name: "Kraków",
          categories: ["koleje"],
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any,
      }),
    ]);

    expect(wrapper.text()).not.toContain("Koleje");
  });
});

describe("EmploymentHistory supervisory seats", () => {
  /** A row as an institution's page draws it: the far end is the person. */
  function seat(fields: Partial<EdgeNode> = {}): EdgeNode {
    return edge({
      label: "Rada Nadzorcza",
      richNode: { id: "p1", type: "person", name: "Jan Kowalski" },
      ...fields,
    } as Partial<EdgeNode>);
  }

  it("names the hospital's own organ on the hospital's page", async () => {
    // The stored edge says "Rada Nadzorcza" - rejestr.io reports every
    // supervisory seat under that one label - and an SPZOZ has no such board.
    const wrapper = await mountSuspended(EmploymentHistory, {
      props: {
        edges: [seat()],
        company: { supervisoryBody: "rada-spoleczna" } as never,
      },
    });

    expect(wrapper.text()).toContain("Rada Społeczna");
    expect(wrapper.text()).not.toContain("Rada Nadzorcza");
  });

  it("still reads the organ off the row on a person's page", async () => {
    // No `company` prop here: the person's page has a different institution on
    // every row, and each row carries its own.
    const wrapper = await mountSuspended(EmploymentHistory, {
      props: {
        edges: [
          seat({
            richNode: {
              id: "h1",
              type: "place",
              name: "Szpital",
              supervisoryBody: "rada-spoleczna",
            },
          } as Partial<EdgeNode>),
        ],
      },
    });

    expect(wrapper.text()).toContain("Rada Społeczna");
  });

  it("names an association's komisja rewizyjna as its register does", async () => {
    // Związek Miast Polskich: a stowarzyszenie, so the form says nothing about
    // the organ, and the register's entry lists a komisja rewizyjna.
    const association = {
      id: "zmp",
      type: "place",
      name: "Związek Miast Polskich",
      supervisoryOrgan: "komisja_rewizyjna",
    };
    const onPersonPage = await mountSuspended(EmploymentHistory, {
      props: {
        edges: [seat({ richNode: association } as Partial<EdgeNode>)],
      },
    });
    const onOwnPage = await mountSuspended(EmploymentHistory, {
      props: { edges: [seat()], company: association as never },
    });

    for (const wrapper of [onPersonPage, onOwnPage]) {
      expect(wrapper.text()).toContain("Komisja Rewizyjna");
      expect(wrapper.text()).not.toContain("Rada Nadzorcza");
    }
  });

  it("leaves a spółka's board alone", async () => {
    const wrapper = await mountSuspended(EmploymentHistory, {
      props: { edges: [seat()], company: {} as never },
    });

    expect(wrapper.text()).toContain("Rada Nadzorcza");
  });
});

/** The shape `useEdges` hands the card, narrowed to what this card reads. */
function candidacy(overrides: Record<string, unknown> = {}) {
  return {
    id: "e1",
    type: "election",
    label: "Kandydował/a w",
    source: "person1",
    target: "teryt1261",
    start_date: "2024-01-01",
    richNode: { id: "teryt1261", type: "region", name: "Kraków" },
    ...overrides,
  };
}

function mountHistory(edges: unknown[]) {
  return mount(EmploymentHistory, {
    global: {
      plugins: [vuetify],
      components: { PartyChip, ChipPublicCompany, ChipRelativeDuration },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    props: { edges: edges as any },
  });
}

describe("EmploymentHistory", () => {
  it("names the party and the committee of a candidacy", () => {
    const wrapper = mountHistory([
      candidacy({
        party: "PiS",
        committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
      }),
    ]);

    expect(wrapper.text()).toContain("Kraków");
    expect(wrapper.text()).toContain("PiS");
    expect(wrapper.text()).toContain("Komitet Wyborczy Prawo i Sprawiedliwość");
  });

  it("names a local committee that maps onto no party", () => {
    const wrapper = mountHistory([
      candidacy({ committee: "Komitet Wyborczy Wyborców Wspólny Kalisz" }),
    ]);

    expect(wrapper.text()).toContain(
      "Komitet Wyborczy Wyborców Wspólny Kalisz",
    );
    expect(wrapper.findComponent(PartyChip).exists()).toBe(false);
  });

  it("does not repeat a committee that is spelled like its party", () => {
    const wrapper = mountHistory([
      candidacy({ party: "PSL", committee: "psl" }),
    ]);

    expect(wrapper.findComponent(PartyChip).exists()).toBe(true);
    expect(wrapper.text()).not.toContain("psl");
  });

  it("draws the party PKW says backed the run as the backing chip, before the committee", () => {
    const wrapper = mountHistory([
      candidacy({
        party: "PO",
        committee: "KKW KOALICJA OBYWATELSKA",
        supported_by:
          "popierana przez partię polityczną: Polskie Stronnictwo Ludowe",
        backing_parties: ["PSL"],
      }),
    ]);

    const chips = wrapper.findAllComponents(PartyChip);
    expect(chips.map((chip) => chip.props("party"))).toEqual(["PO", "PSL"]);
    expect(chips[1]!.props("tie")).toBe("backing");
    expect(chips[1]!.props("note")).toBe(
      "Poparcie kandydatury (PKW: popierana przez partię polityczną: Polskie Stronnictwo Ludowe)",
    );
    expect(wrapper.text().indexOf("PSL")).toBeLessThan(
      wrapper.text().indexOf("KKW KOALICJA OBYWATELSKA"),
    );
  });

  it("names a backer that is no party in a chip of its own", () => {
    const wrapper = mountHistory([
      candidacy({
        committee: "KWW BURMISTRZA JACKA ORYCHA",
        supported_by:
          "popierany przez organizację: Mareckie Stowarzyszenie Gospodarcze",
      }),
    ]);

    const chips = wrapper.findAllComponents(PartyChip);
    expect(chips.map((chip) => chip.props("party"))).toEqual([
      "Mareckie Stowarzyszenie Gospodarcze",
    ]);
    expect(chips[0]!.get(".chip").classes()).toContain("chip--backer");
  });

  it("draws a party once where the candidate belongs to it and it backed them", () => {
    const wrapper = mountHistory([
      candidacy({
        committee: "KWW JANA PRZYKŁADOWEGO",
        party_member: "Platforma Obywatelska RP",
        member_parties: ["PO"],
        supported_by: "Platforma Obywatelska RP",
        backing_parties: ["PO"],
      }),
    ]);

    const chips = wrapper.findAllComponents(PartyChip);
    expect(chips.map((chip) => chip.props("party"))).toEqual(["PO"]);
    expect(chips[0]!.props("tie")).toBeUndefined();
  });

  it("draws the list's own party once where the backing repeats it", () => {
    const wrapper = mountHistory([
      candidacy({
        party: "PO",
        committee: "KKW KOALICJA OBYWATELSKA",
        supported_by: "Platforma Obywatelska RP",
        backing_parties: ["PO"],
      }),
    ]);

    const chips = wrapper.findAllComponents(PartyChip);
    expect(chips.map((chip) => chip.text())).toEqual(["PO"]);
    expect(chips[0]!.get(".chip").classes()).not.toContain("chip--backing");
    expect(wrapper.find('[data-testid="edge-statements-e1"]').exists()).toBe(
      false,
    );
  });

  it("keeps the backing chip of a party the list does not name beside its own", () => {
    const wrapper = mountHistory([
      candidacy({
        party: "PO",
        supported_by: "popierana przez: PO, PSL",
        backing_parties: ["PO", "PSL"],
      }),
    ]);

    const chips = wrapper.findAllComponents(PartyChip);
    expect(chips.map((chip) => chip.props("party"))).toEqual(["PO", "PSL"]);
    expect(chips[1]!.props("tie")).toBe("backing");
  });

  it("names a backer filed under „Inne” instead of a second „Inne”", () => {
    const wrapper = mountHistory([
      candidacy({
        party: "Inne",
        committee: "KWW PRZYKŁADOWE JUTRO",
        supported_by: "popierana przez partię polityczną: Ruch Przykładowy",
        backing_parties: ["Inne"],
      }),
    ]);

    const chips = wrapper.findAllComponents(PartyChip);
    expect(chips.map((chip) => chip.props("party"))).toEqual([
      "Inne",
      "Ruch Przykładowy",
    ]);
    expect(chips[0]!.props("tie")).toBeUndefined();
    expect(chips[1]!.props("tie")).toBe("backing");
    expect(chips[1]!.props("note")).toBe(
      "Poparcie kandydatury (PKW: popierana przez partię polityczną: Ruch Przykładowy)",
    );
  });

  it("does not name a backer that is the committee itself", () => {
    const wrapper = mountHistory([
      candidacy({
        committee: 'KOMITET WYBORCZY "NASZ PRZYKŁAD"',
        supported_by: "Komitet Wyborczy Nasz Przykład",
      }),
    ]);

    expect(wrapper.text()).toContain('KOMITET WYBORCZY "NASZ PRZYKŁAD"');
    expect(wrapper.text()).not.toContain("poparcie");
    expect(wrapper.find('[data-testid="edge-statements-e1"]').exists()).toBe(
      false,
    );
  });

  it("names a party the candidate declared that the list does not", () => {
    const wrapper = mountHistory([
      candidacy({
        party: "PO",
        party_member: "członek partii politycznej: Nowoczesna",
        member_parties: ["Nowoczesna"],
      }),
    ]);

    // As full as the list's party, and with no word before it.
    const chips = wrapper.findAllComponents(PartyChip);
    expect(chips.map((chip) => chip.text())).toEqual(["PO", "Nowoczesna"]);
    expect(chips[1]!.props("tie")).toBeUndefined();
    expect(chips[1]!.props("note")).toBe(
      "PKW: członek partii politycznej: Nowoczesna",
    );
    expect(wrapper.text()).not.toContain("członek");
  });

  it("says nothing of a membership in the list's own party, or of none", () => {
    for (const statement of [
      {
        party_member: "członek partii politycznej: PO",
        member_parties: ["PO"],
      },
      { party_member: "nie należy do partii politycznej" },
    ]) {
      const wrapper = mountHistory([candidacy({ party: "PO", ...statement })]);

      expect(wrapper.find('[data-testid="edge-statements-e1"]').exists()).toBe(
        false,
      );
      expect(wrapper.text()).not.toContain("członek");
      expect(wrapper.text()).not.toContain("bez partii");
    }
  });

  it("leaves a candidacy with neither field as it was", () => {
    const wrapper = mountHistory([candidacy()]);

    expect(wrapper.text()).toContain("Kandydował/a w");
    expect(wrapper.findComponent(PartyChip).exists()).toBe(false);
  });

  it("names the office a candidacy was for", () => {
    // The report: a 2023 row read „kandydatura", the region and the committee,
    // and nothing on it said that the run was for the Senate.
    const wrapper = mountHistory([
      candidacy({ label: "kandydatura", position: "Senat" }),
    ]);

    expect(wrapper.find('[data-testid="edge-office-e1"]').text()).toBe("Senat");
  });

  it("names no office on a relation that is not a candidacy", () => {
    const wrapper = mountHistory([
      candidacy({ type: "employed", label: "Prezes", position: "Senat" }),
    ]);

    expect(wrapper.find('[data-testid="edge-office-e1"]').exists()).toBe(false);
  });

  it("shows no party chip for an employment that carries one", () => {
    const wrapper = mountHistory([
      candidacy({ type: "employed", label: "Prezes", party: "PiS" }),
    ]);

    expect(wrapper.findComponent(PartyChip).exists()).toBe(false);
  });
});

describe("EmploymentHistory, what became of a seat", () => {
  const seat = (overrides: Record<string, unknown> = {}) =>
    candidacy({
      position: "Rada powiatu",
      start_date: "2018-10-21",
      end_date: "2018-10-21",
      elected: true,
      ...overrides,
    });
  /** The line under the row, or nothing where the row has none. */
  const line = (overrides: Record<string, unknown>) => {
    const wrapper = mountHistory([seat(overrides)]);
    const said = wrapper.find('[data-testid="edge-mandate-e1"]');
    return said.exists() ? said.text().replace(/\s+/g, " ") : undefined;
  };
  /** The colour of „Wybrany”, or nothing where the row does not say it. */
  const won = (overrides: Record<string, unknown>) => {
    const chip = mountHistory([seat(overrides)])
      .findAllComponents({ name: "VChip" })
      .find((each) => each.text() === "Wybrany");
    return chip && (chip.props("color") ?? "grey");
  };

  it("says until when it was held and why it ended", () => {
    const left = {
      mandate_end: "2019-05-31",
      end_reason: "zrzeczenie się mandatu",
    };
    expect(line(left)).toBe("Mandat do 2019-05-31 zrzeczenie się mandatu");
    expect(line({ mandate_end: "2019-05-31" })).toBe("Mandat do 2019-05-31");
    expect(won(left)).toBe("grey");
    expect(won({})).toBe("success");
  });

  it("says since when one taken over from the list was held, and not that it was won", () => {
    const taken = { seat_from: "2023-03-23" };
    expect(line(taken)).toMatch(/^Mandat od 2023-03-23/);
    expect(won(taken)).toBeUndefined();
    expect(
      line({ ...taken, mandate_end: "2023-06-30", end_reason: "śmierć" }),
    ).toMatch(/^Mandat 2023-03-23 - 2023-06-30 śmierć/);
  });

  it("says that it ended where the reason is all anybody gives", () => {
    const undated = { end_reason: "wybór na burmistrza" };
    expect(line(undated)).toBe("Mandat wygasł wybór na burmistrza");
    expect(won(undated)).toBe("grey");
    // Not even that: the row says nothing of it.
    expect(line({ end_reason: UNKNOWN_END_REASON })).toBeUndefined();
    expect(won({ end_reason: UNKNOWN_END_REASON })).toBe("success");
  });

  /** What each row draws, in the order the rows stand: the office, or the
   * post, and the days. */
  const drawn = (...edges: Record<string, unknown>[]) =>
    mountHistory(edges.map((each, n) => seat({ id: `row${n}`, ...each })))
      .findAll(".history-row")
      .map((row) => {
        const office = row.find('[data-testid^="edge-office-"]');
        const days = row.get("[data-nosnippet]").text();
        // The phone's copy of them, in the row's own text.
        expect(row.text().replace(/\s+/g, " ")).toContain(days);
        return `${office.exists() ? office.text() : "praca"}: ${days}`;
      });
  const on = (day: string) => ({ start_date: day, end_date: day });

  it("runs a seat won to the end of its term, and to „obecnie” in this one", () => {
    expect(
      drawn(
        { position: "Sejm", ...on("2023-10-15") },
        { position: "Senat", ...on("2019-10-13") },
        // A row with no committee, as some of PKW's lists leave it.
        { position: "Rada gminy", ...on("2010-11-21"), committee: undefined },
        { position: "Rada gminy", ...on("2006-11-12"), elected: undefined },
      ),
    ).toEqual([
      "Sejm: 2023-10-15 - obecnie",
      "Senat: 2019-10-13 - 2023-11-12",
      "Rada gminy: 2010-11-21 - 2014-11-21",
      "Rada gminy: 2006-11-12",
    ]);
  });

  it("starts one taken over on its own day, and says when the vote was", () => {
    const taken = { seat_from: "2023-03-23" };
    // Newest first by the day the row draws, not by the vote.
    expect(
      drawn(taken, {
        type: "employed",
        start_date: "2021-01-01",
        end_date: undefined,
      }),
    ).toEqual([
      "Rada powiatu: 2023-03-23 - 2024-04-30",
      "praca: 2021-01-01 - obecnie",
    ]);
    expect(line(taken)).toBe("Mandat od 2023-03-23 wybory 2018-10-21");
    expect(
      line({ ...taken, mandate_end: "2023-06-30", end_reason: "śmierć" }),
    ).toBe("Mandat 2023-03-23 - 2023-06-30 śmierć wybory 2018-10-21");
  });

  it("stops on the day the mandate ended, and stays on the vote where nobody gives it", () => {
    const end_reason = "zrzeczenie się mandatu";
    expect(drawn({ mandate_end: "2019-05-31", end_reason })).toEqual([
      "Rada powiatu: 2018-10-21 - 2019-05-31",
    ]);
    for (const undated of [end_reason, UNKNOWN_END_REASON]) {
      expect(drawn({ end_reason: undated })).toEqual([
        "Rada powiatu: 2018-10-21",
      ]);
    }
  });

  it("leaves a seat given up for the town hall on the vote, one person at a time", () => {
    const mayor = { position: "Burmistrz" };
    expect(drawn(mayor, {})).toEqual([
      "Burmistrz: 2018-10-21 - 2024-04-30",
      "Rada powiatu: 2018-10-21",
    ]);
    // On a region's list, in the table's drawer, they are two people.
    expect(drawn({ ...mayor, source: "person2" }, {})).toEqual([
      "Burmistrz: 2018-10-21 - 2024-04-30",
      "Rada powiatu: 2018-10-21 - 2024-04-30",
    ]);
  });

  it("says nothing on a run nobody marked as won, or on a job", () => {
    const ended = { mandate_end: "2019-05-31", end_reason: "śmierć" };
    expect(line({ ...ended, elected: undefined })).toBeUndefined();
    expect(line({ ...ended, type: "employed" })).toBeUndefined();
    expect(line({})).toBeUndefined();
  });
});

/** A relation whose far end is another human being, as `useEdges` hands it over.
 * The only kind of row on a person's page that names one. */
function acquaintance(person: Record<string, unknown> = {}) {
  return {
    id: "e2",
    type: "connection",
    label: "Powiązanie z",
    source: "person1",
    target: "person2",
    richNode: { id: "person2", type: "person", name: "Anna Nowak", ...person },
  };
}

describe("EmploymentHistory connections", () => {
  it("names the party of the person a relation leads to", () => {
    const wrapper = mountHistory([acquaintance({ parties: ["PiS"] })]);

    expect(wrapper.text()).toContain("Anna Nowak");
    expect(wrapper.findComponent(PartyChip).props("party")).toBe("PiS");
  });

  it("names the main party alone (decision on 2026-11-28)", () => {
    const chips = (parties: Record<string, unknown>) =>
      mountHistory([acquaintance(parties)])
        .findAllComponents(PartyChip)
        .map((chip) => [chip.props("party"), chip.props("tie")]);

    // The same party renamed is one party.
    expect(chips({ parties: ["SLD", "Nowa Lewica"] })).toEqual([
      ["Nowa Lewica", undefined],
    ]);
    expect(chips({ parties: ["PO", "PiS"], mainParty: "PiS" })).toEqual([
      ["PiS", undefined],
    ]);
    // Nobody has chosen between two yet.
    expect(chips({ parties: ["PO", "PiS"] })).toEqual([
      ["PO", undefined],
      ["PiS", undefined],
    ]);
    expect(chips({ connectedParties: ["PiS"] })).toEqual([
      ["PiS", "connected"],
    ]);
  });

  it("reads a `parties` that was stored as a numbered-key object", () => {
    // What `sanitizeFirestoreData` wrote until 2026-07-28, and still the shape
    // of any nested array - see `asArray`.
    const wrapper = mountHistory([acquaintance({ parties: { 0: "PO" } })]);

    expect(wrapper.findComponent(PartyChip).props("party")).toBe("PO");
  });

  it("says nothing about a person with no party", () => {
    const wrapper = mountHistory([acquaintance()]);

    expect(wrapper.text()).toContain("Powiązanie z");
    expect(wrapper.findComponent(PartyChip).exists()).toBe(false);
  });

  it("leaves a relation to a company alone", () => {
    // `parties` cannot be on a company, but the guard is on the node type
    // rather than on the field, so a stray one must not paint a chip.
    const wrapper = mountHistory([
      { ...acquaintance(), richNode: { id: "p", type: "place", name: "PKP" } },
    ]);

    expect(wrapper.findComponent(PartyChip).exists()).toBe(false);
  });

  it("chips the people on a company's own list too", () => {
    // There every row is a person - the board - and "Obecny skład" directly
    // above this card already names the party of each of them.
    const wrapper = mount(EmploymentHistory, {
      global: {
        plugins: [vuetify],
        components: { PartyChip, ChipPublicCompany, ChipRelativeDuration },
      },
      props: {
        edges: [
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          { ...acquaintance({ parties: ["PiS"] }), type: "employed" } as any,
        ],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        company: { id: "pkp", type: "place", name: "PKP" } as any,
      },
    });

    expect(wrapper.findComponent(PartyChip).props("party")).toBe("PiS");
  });
});

/** The per-row citation button: how many articles a claim rests on, and the way
 * into changing that. */
describe("EmploymentHistory sources", () => {
  function sourcesButton(wrapper: ReturnType<typeof mountHistory>) {
    return wrapper.find('[data-testid="edge-sources-open-e1"]');
  }

  it("counts the articles a relation is cited to", () => {
    const wrapper = mountHistory([
      candidacy({ references: ["a1", "a2"], label: "Prezes" }),
    ]);

    expect(sourcesButton(wrapper).text()).toContain("2");
  });

  it("offers an editor a way in on a relation with no source at all", () => {
    const wrapper = mount(EmploymentHistory, {
      global: {
        plugins: [vuetify],
        components: { PartyChip, ChipPublicCompany, ChipRelativeDuration },
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      props: { edges: [candidacy()] as any, canCite: true },
    });

    expect(sourcesButton(wrapper).exists()).toBe(true);
    expect(sourcesButton(wrapper).text()).toBe("");
  });

  it("says nothing to a reader who cannot cite anything", () => {
    // Every candidacy comes from the register with no `references`, so an
    // anonymous reader would otherwise get a row of dead buttons down the page.
    const wrapper = mountHistory([candidacy()]);

    expect(sourcesButton(wrapper).exists()).toBe(false);
  });

  it("asks for the sources rather than following the row's link", async () => {
    const wrapper = mountHistory([candidacy({ references: ["a1"] })]);

    await sourcesButton(wrapper).trigger("click");

    expect(wrapper.emitted("sources")?.[0]?.[0]).toMatchObject({ id: "e1" });
  });
  // The heading used to open unconditionally, so a page whose only relations
  // were de-duplicated away drew the heading over nothing.
  it("renders nothing at all when there is no relation and no way to add one", async () => {
    const wrapper = await render([]);
    expect(wrapper.text()).not.toContain("Historia powiązań");
    expect(wrapper.find('[data-testid="relations-history"]').exists()).toBe(
      false,
    );
  });

  it("keeps the empty heading for an editor, because Dodaj lives in it", async () => {
    const wrapper = await mountSuspended(EmploymentHistory, {
      props: { edges: [], canAdd: true },
    });
    expect(wrapper.text()).toContain("Historia powiązań");
    expect(
      wrapper.find('[data-testid="add-relation-employment"]').exists(),
    ).toBe(true);
  });
});

/** The report on PZO Gliwice's page: one prokurent listed as „Prokurent" and
 * again without a role, for one appointment stored twice. The row with no role
 * reads „Zatrudniony/a w", the edge type's phrase, which `useEdges` puts in
 * `label` when the edge has no `name`. See shared/rolelessSpells.ts. */
describe("EmploymentHistory role-less copies", () => {
  function janina(fields: Partial<EdgeNode>): EdgeNode {
    return edge({
      source: "janina",
      target: "pzo",
      label: "Zatrudniony/a w",
      richNode: { id: "janina", type: "person", name: "Janina Podwójna" },
      ...fields,
    } as Partial<EdgeNode>);
  }

  const prokura = janina({
    id: "prokurent",
    name: "Prokurent",
    label: "Prokurent",
    start_date: "2026-07-14",
  });

  it("lists a prokura once, not again without its role", async () => {
    const wrapper = await render([
      janina({ id: "bez-funkcji", start_date: "2026-07-14" }),
      prokura,
    ]);

    expect(wrapper.findAll(".history-row")).toHaveLength(1);
    expect(wrapper.text()).toContain("Prokurent");
    expect(wrapper.text()).not.toContain("Zatrudniony/a w");
  });

  it("keeps a role-less stint from years before the prokura", async () => {
    const wrapper = await render([
      janina({
        id: "wczesniej",
        start_date: "2012-03-01",
        end_date: "2015-06-30",
      }),
      prokura,
    ]);

    expect(wrapper.findAll(".history-row")).toHaveLength(2);
    expect(wrapper.text()).toContain("Zatrudniony/a w");
  });
});

describe("EmploymentHistory links to drafts", () => {
  /** Where each row leads, by edge id: the `to` its list item was given. */
  const links = async (unlinkDrafts: boolean) => {
    const wrapper = await mountSuspended(EmploymentHistory, {
      props: {
        unlinkDrafts,
        edges: [
          edge({
            id: "live",
            richNode: {
              id: "pkp",
              type: "place",
              name: "PKP",
              visibility: true,
            },
          } as Partial<EdgeNode>),
          edge({
            id: "draft",
            richNode: {
              id: "spolka",
              type: "place",
              name: "Spółka w Przygotowaniu",
              visibility: false,
            },
          } as Partial<EdgeNode>),
        ],
      },
    });
    return wrapper
      .findAllComponents({ name: "VListItem" })
      .filter((item) => item.classes().includes("history-row"))
      .map((item) => item.props("to"));
  };

  it("links every row by default, drafts included", async () => {
    // A signed in reader opens a draft company like any page.
    const to = await links(false);
    expect(to).toHaveLength(2);
    expect(to.every((link) => typeof link === "string" && !!link)).toBe(true);
  });

  it("draws a row whose far end is a draft without a link when asked", async () => {
    // The teaser of an unpublished person: following the link would only be a
    // second wall for a logged out reader.
    const to = await links(true);
    expect(to.filter((link) => !link)).toHaveLength(1);
    expect(to.filter((link) => typeof link === "string")).toHaveLength(1);
  });
});
