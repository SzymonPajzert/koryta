import { describe, it, expect } from "vitest";
import { searchMenuSize } from "~/utils/searchMenu";

describe("searchMenuSize", () => {
  it("keeps the six rows a menu always had where they fit", () => {
    // The app bar's field on a computer.
    expect(searchMenuSize(56, 900, 1440)).toEqual({ maxHeight: 310 });
  });

  it("holds the menu to the room under the field, short of the margin", () => {
    // The home page's field on a 1366x768 laptop, whose window is 657 tall.
    expect(searchMenuSize(444, 657, 1366)).toEqual({ maxHeight: 201 });
  });

  it("stops at what the reader can see, a pixel short rather than over", () => {
    // A phone's keyboard leaves 470 of 852 px to see; the field ends at 200.4.
    expect(searchMenuSize(200.4, 470, 393).maxHeight).toBe(257);
  });

  it("holds the menu to two rows, and lets it be when not even they fit", () => {
    expect(searchMenuSize(200, 308, 393).maxHeight).toBe(96);
    // A phone on its side with the keyboard up, over the field or near it.
    expect(searchMenuSize(176, 180, 852).maxHeight).toBe(310);
    expect(searchMenuSize(176, 283, 852).maxHeight).toBe(310);
  });

  it("opens a phone's menu as wide as the screen allows", () => {
    expect(searchMenuSize(200, 852, 393).width).toBe(369);
    expect(searchMenuSize(200, 852, 599).width).toBe(520);
  });

  it("leaves the width to the field from Vuetify's sm up", () => {
    expect(searchMenuSize(200, 852, 600).width).toBeUndefined();
  });
});
