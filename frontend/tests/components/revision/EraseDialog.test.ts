import { afterEach, describe, it, expect } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import EraseDialog from "../../../app/components/revision/EraseDialog.vue";
import type { RevisionChange } from "~~/shared/revisionChanges";

/** The confirm between „Zatwierdź” and an approval that takes fields off the
 * entry. */

const erased: RevisionChange[] = [
  {
    field: "birthDate",
    label: "data urodzenia",
    from: "1962-05-14",
    to: "",
  },
  {
    field: "wikipediaSource",
    label: "Wikipedia ustawiona ręcznie",
    from: "tak",
    to: "",
  },
];

let mounted: { unmount: () => void } | undefined;

const mountDialog = async (props: Record<string, unknown> = {}) => {
  const wrapper = await mountSuspended(EraseDialog, {
    props: { modelValue: true, erased, targetName: "Jan Testowy", ...props },
  });
  mounted = wrapper;
  await flushPromises();
  return wrapper;
};

/** The dialog is teleported to the body. */
const dialog = () =>
  document.querySelector<HTMLElement>('[data-testid="erase-dialog"]')!;
const button = (label: string) =>
  Array.from(dialog().querySelectorAll("button")).find(
    (candidate) => candidate.textContent.trim() === label,
  );

afterEach(() => mounted?.unmount());

describe("RevisionEraseDialog", () => {
  it("counts the fields, names the entry and lists what each holds", async () => {
    await mountDialog();

    const title = dialog().querySelector(".v-card-title")!;
    expect(title.textContent.replace(/\s+/g, " ").trim()).toBe(
      "Zatwierdzenie usunie 2 pola",
    );
    expect(dialog().textContent).toContain("Jan Testowy");
    expect(
      Array.from(dialog().querySelectorAll("dl > div")).map((row) => [
        row.querySelector("dt")!.textContent,
        row.querySelector("dd")!.textContent,
      ]),
    ).toEqual([
      ["data urodzenia", "1962-05-14"],
      ["Wikipedia ustawiona ręcznie", "tak"],
    ]);
  });

  it("says what the red button does, publishing included", async () => {
    await mountDialog();
    expect(button("Zatwierdź i usuń")).toBeDefined();
    mounted!.unmount();

    await mountDialog({ publish: true });
    expect(button("Opublikuj i usuń")).toBeDefined();
    expect(button("Zatwierdź i usuń")).toBeUndefined();
  });

  it("confirms on the red button and closes on „Anuluj”", async () => {
    const wrapper = await mountDialog();

    button("Zatwierdź i usuń")!.click();
    expect(wrapper.emitted("confirm")).toHaveLength(1);
    // The caller closes it once the approval went through.
    expect(wrapper.emitted("update:modelValue")).toBeUndefined();

    button("Anuluj")!.click();
    expect(wrapper.emitted("update:modelValue")).toEqual([[false]]);
    expect(wrapper.emitted("confirm")).toHaveLength(1);
  });

  it("holds both buttons while the approval runs", async () => {
    await mountDialog({ loading: true });

    expect(button("Anuluj")!.disabled).toBe(true);
    expect(
      dialog().querySelector('[data-testid="erase-confirm"]')!.classList,
    ).toContain("v-btn--loading");
  });
});
