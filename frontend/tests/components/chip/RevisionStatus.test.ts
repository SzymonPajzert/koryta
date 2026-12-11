import { afterEach, describe, it, expect, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createVuetify } from "vuetify";
import * as components from "vuetify/components";
import * as directives from "vuetify/directives";
import RevisionStatus from "../../../app/components/chip/RevisionStatus.vue";
import { proposalStatusHints } from "../../../shared/proposals";
import { openTooltips, stubPointer, tap } from "../../pointer";

const vuetify = createVuetify({ components, directives });

let mounted: VueWrapper | undefined;

async function mountStatus() {
  mounted = mount(RevisionStatus, {
    global: { plugins: [vuetify] },
    props: { status: "pending", derived: true },
  });
  // Each tooltip finds its chip, and listens to it, a tick after mounting.
  await flushPromises();
  return mounted;
}

const status = (wrapper: VueWrapper) =>
  wrapper.get("[data-testid='revision-status']");
const derived = (wrapper: VueWrapper) =>
  wrapper.get("[data-testid='revision-status-derived']");

describe("ChipRevisionStatus", () => {
  afterEach(() => {
    mounted?.unmount();
    vi.unstubAllGlobals();
  });

  it("keeps the explanation open after a tap", async () => {
    stubPointer({ hovers: false });
    const wrapper = await mountStatus();

    await tap(status(wrapper));

    expect(openTooltips()).toEqual([proposalStatusHints.pending]);
  });

  it("keeps the note on a derived status open after a tap", async () => {
    stubPointer({ hovers: false });
    const wrapper = await mountStatus();

    await tap(derived(wrapper));

    expect(openTooltips()).toEqual([
      "Status odczytany z wpisu (rewizja sprzed wprowadzenia recenzji).",
    ]);
  });

  it("opens the explanation on hover, and a click leaves it open", async () => {
    stubPointer({ hovers: true });
    const wrapper = await mountStatus();

    await tap(status(wrapper));
    expect(openTooltips()).toEqual([proposalStatusHints.pending]);

    await status(wrapper).trigger("mouseleave");
    expect(openTooltips()).toEqual([]);
  });
});
