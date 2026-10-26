import { describe, it, expect } from "vitest";
import {
  interleaveByDate,
  packWideCards,
  placesFilled,
} from "../../shared/eventFeed";

type Item = { key: string; date: string };

const at = (key: string, date: string): Item => ({ key, date });

/** The feed's shape, which is all these tests are ever about. */
const keys = (items: Item[]) => items.map((item) => item.key);

describe("interleaveByDate", () => {
  it("puts a guest between the spine events it falls between", () => {
    const spine = [at("e1", "2026-09-10"), at("e2", "2026-09-01")];
    const guests = [at("g1", "2026-09-05")];

    expect(
      keys(interleaveByDate(spine, guests, { spineExhausted: false })),
    ).toEqual(["e1", "g1", "e2"]);
  });

  it("puts a guest above the spine events of its own day", () => {
    // Both readings are defensible; this one keeps the unusual card at the top
    // of its day rather than under a KRS batch that all filed that morning.
    const spine = [at("e1", "2026-09-05"), at("e2", "2026-09-05")];
    const guests = [at("g1", "2026-09-05")];

    expect(
      keys(interleaveByDate(spine, guests, { spineExhausted: false })),
    ).toEqual(["g1", "e1", "e2"]);
  });

  it("holds back a guest older than the last spine event", () => {
    // The one rule worth stating twice: the spine grows downwards as the
    // reader scrolls, so a guest drawn past its end would be correct now and
    // wrong on the next page - and it would visibly jump *up* the page to get
    // there.
    const spine = [at("e1", "2026-09-10")];
    const guests = [at("g1", "2026-08-01")];

    expect(
      keys(interleaveByDate(spine, guests, { spineExhausted: false })),
    ).toEqual(["e1"]);
  });

  it("draws the held-back guests once the spine has run out", () => {
    const spine = [at("e1", "2026-09-10")];
    const guests = [at("g1", "2026-08-02"), at("g2", "2026-08-01")];

    expect(
      keys(interleaveByDate(spine, guests, { spineExhausted: true })),
    ).toEqual(["e1", "g1", "g2"]);
  });

  it("draws a guest again in the same place once more spine arrives", () => {
    // The point of holding it back: the card lands where it will stay.
    const guests = [at("g1", "2026-09-05")];
    const firstPage = [at("e1", "2026-09-10")];
    const secondPage = [...firstPage, at("e2", "2026-09-01")];

    expect(
      keys(interleaveByDate(firstPage, guests, { spineExhausted: false })),
    ).toEqual(["e1"]);
    expect(
      keys(interleaveByDate(secondPage, guests, { spineExhausted: false })),
    ).toEqual(["e1", "g1", "e2"]);
  });

  it("orders the guests among themselves, whatever order they arrived in", () => {
    // They may come from several endpoints, so nobody upstream is in a
    // position to sort them against each other.
    const spine = [at("e1", "2026-09-01")];
    const guests = [
      at("g-old", "2026-09-03"),
      at("g-new", "2026-09-08"),
      at("g-mid", "2026-09-05"),
    ];

    expect(
      keys(interleaveByDate(spine, guests, { spineExhausted: false })),
    ).toEqual(["g-new", "g-mid", "g-old", "e1"]);
  });

  it("breaks a tie on the key rather than on arrival order", () => {
    // Otherwise a refetch that returns the same events could draw them in a
    // different order, and Vue would animate a feed nobody changed.
    const spine = [at("e1", "2026-09-01")];

    expect(
      keys(
        interleaveByDate(
          spine,
          [at("b", "2026-09-05"), at("a", "2026-09-05")],
          {
            spineExhausted: false,
          },
        ),
      ),
    ).toEqual(["a", "b", "e1"]);
  });

  it("leaves the spine in the order it was given", () => {
    // It is a paged stream and its order is the endpoint's, cursor and all.
    // Re-sorting here would hide a feed whose pages do not line up.
    const spine = [at("e1", "2026-09-01"), at("e2", "2026-09-09")];

    expect(keys(interleaveByDate(spine, [], { spineExhausted: true }))).toEqual(
      ["e1", "e2"],
    );
  });

  it("shows nothing but guests when the spine is empty and finished", () => {
    expect(
      keys(
        interleaveByDate([], [at("g1", "2026-09-05")], {
          spineExhausted: true,
        }),
      ),
    ).toEqual(["g1"]);
  });

  it("waits before drawing anything when the spine has not arrived yet", () => {
    // An empty spine with a cursor behind it is a feed still loading, not a
    // feed that ends here - so there is no last position to place a guest at.
    expect(
      keys(
        interleaveByDate([], [at("g1", "2026-09-05")], {
          spineExhausted: false,
        }),
      ),
    ).toEqual([]);
  });

  it("does not mutate what it was handed", () => {
    const guests = [at("g-old", "2026-09-01"), at("g-new", "2026-09-09")];

    interleaveByDate([], guests, { spineExhausted: true });

    expect(keys(guests)).toEqual(["g-old", "g-new"]);
  });
});

describe("packWideCards", () => {
  /** A post is wide; everything else takes one column. */
  const pack = (feed: string[], columns = 2) =>
    packWideCards(feed, (key) => key.startsWith("post"), columns);

  it("leaves a wide card that already starts a row where it is", () => {
    expect(pack(["a", "b", "post", "c"])).toEqual(["a", "b", "post", "c"]);
  });

  it("moves a wide card that would leave a hole past the card that fills it", () => {
    // `post` comes after one card, in the middle of a row: drawn there it
    // would leave the right half of that row empty.
    expect(pack(["a", "post", "b", "c"])).toEqual(["a", "b", "post", "c"]);
  });

  it("puts a wide card first when it is first", () => {
    expect(pack(["post", "a", "b"])).toEqual(["post", "a", "b"]);
  });

  it("keeps two wide cards in a row in their order", () => {
    expect(pack(["a", "post1", "post2", "b", "c"])).toEqual([
      "a",
      "b",
      "post1",
      "post2",
      "c",
    ]);
  });

  it("counts a row afresh after every wide card", () => {
    expect(pack(["a", "b", "post1", "c", "post2", "d"])).toEqual([
      "a",
      "b",
      "post1",
      "c",
      "d",
      "post2",
    ]);
  });

  it("ends on a wide card when nothing is left to finish the row", () => {
    expect(pack(["a", "b", "c", "post"])).toEqual(["a", "b", "c", "post"]);
  });

  it("changes nothing in one column", () => {
    expect(pack(["a", "post", "b"], 1)).toEqual(["a", "post", "b"]);
  });

  it("keeps the cards above a wide one where they are as the feed grows", () => {
    // The next page only ever adds below, so nothing on screen moves.
    const first = pack(["a", "post", "b"]);
    const grown = pack(["a", "post", "b", "c", "d"]);

    expect(grown.slice(0, first.length)).toEqual(first);
  });
});

describe("placesFilled", () => {
  const filled = (feed: string[], columns = 2) =>
    placesFilled(feed, (key) => key.startsWith("post"), columns);

  it("counts a wide card as the whole of its row", () => {
    expect(filled(["a", "b", "post", "c"])).toEqual([1, 2, 4, 5]);
  });

  it("counts the place a wide card leaves empty at the end of the feed", () => {
    expect(filled(["a", "post"])).toEqual([1, 4]);
  });

  it("is the number of cards in one column", () => {
    expect(filled(["a", "post", "b"], 1)).toEqual([1, 2, 3]);
  });
});
