import type { NearKind } from "../../../shared/searchNear";

/** What /api/search/near answers „tauron dystrybcja” with in the visual test of
 * the menu of a search that found nothing: the company one letter off what was
 * typed, as the endpoint sends it. The name is the register's, the id made
 * up. */
export const nearTauron: {
  id: string;
  name: string;
  type: string;
  published: boolean;
  near: NearKind;
}[] = [
  {
    id: "tauron-dystrybucja",
    name: "TAURON DYSTRYBUCJA (Kraków)",
    type: "place",
    published: true,
    near: "spelling",
  },
];
