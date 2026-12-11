import { describe, it, expect } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import Mosaic from "../../../../app/components/home/pay/Mosaic.vue";
import { summarisePay, type PayPerson } from "../../../../shared/coalitionPay";

const person = (name: string, pay: number): PayPerson => ({
  id: name,
  name,
  party: "KO",
  seats: [
    {
      krs: "1",
      role: "prezes zarządu",
      start: "2024-05-01",
      pay,
      basis: "sprawozdanie",
    },
  ],
});

describe("home pay mosaic", () => {
  it("lets a double surname break after its hyphen, and no other", async () => {
    const { rows } = summarisePay(
      [
        person("Anna Zmyślona-Wymyślona", 900_000),
        person("Jan Zmyślony", 800_000),
      ],
      { "1": { name: "Spółka" } },
    );
    const wrapper = await mountSuspended(Mosaic, { props: { rows } });

    const names = wrapper
      .findAll(".mosaic__name")
      .map((name) => name.findAll("span").map((part) => part.text()));
    expect(names).toEqual([["Zmyślona-", "Wymyślona"], ["Zmyślony"]]);
  });
});
