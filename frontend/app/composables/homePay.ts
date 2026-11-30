/** The person whose card is open on the home page's 2025 pay tab, by id: a
 * tile of the mosaic (`HomePayPanel`) and a name in the list beside it
 * (`HomePaySide`) open the same card, which the panel draws. */
export function usePayPick() {
  return useState<string | null>("home-pay-picked", () => null);
}
