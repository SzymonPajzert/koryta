<template>
  <!-- Every person paid in 2025 is a tile whose area is their pay, grouped by
       party. The tiles are pointer shortcuts only: the list beside the
       mosaic carries the same people for the keyboard and for screen
       readers. -->
  <div
    ref="root"
    class="mosaic"
    @pointermove="onMove"
    @pointerleave="hide"
    @pointerdown="onDown"
    @click="onClick"
  >
    <!-- One layout per shape of screen, picked by CSS: the server has no
         width to pick with. -->
    <div
      v-for="layout in layouts"
      :key="layout.name"
      v-memo="[layout]"
      class="mosaic__layout"
      :class="`mosaic__layout--${layout.name}`"
    >
      <div
        class="mosaic__canvas"
        :style="{ aspectRatio: `${layout.width} / ${layout.height}` }"
        aria-hidden="true"
      >
        <div
          v-for="group in layout.groups"
          :key="group.key"
          class="mosaic__group"
          :style="place(group.box)"
        >
          <a
            v-for="tile in group.tiles"
            :key="tile.row.person.id"
            :href="tile.row.href"
            tabindex="-1"
            class="mosaic__tile"
            :class="{ 'mosaic__tile--under-tag': tile.underTag }"
            :style="{
              ...place(tile.box),
              background: group.background,
              color: group.ink,
            }"
            :data-i="tile.index"
          >
            <!-- Whole or not at all, as a cut name or figure reads as a
                 different one; and the figure and the company only under
                 the name they belong to. -->
            <span v-if="tile.labelled" class="mosaic__label">
              <span class="mosaic__fit">
                <span
                  class="mosaic__block"
                  :class="{ 'mosaic__block--parts': tile.parts.length > 1 }"
                >
                  <!-- A double surname may break after its hyphen, so a big
                       tile is not left blank for want of one line's width. -->
                  <span class="mosaic__name">
                    <span v-for="(part, p) in tile.parts" :key="p">{{
                      part
                    }}</span>
                  </span>
                  <span class="mosaic__more">
                    <span class="mosaic__line mosaic__line--pay">
                      <span>{{ tile.pay }}</span>
                    </span>
                    <span class="mosaic__line mosaic__line--company">
                      <span>{{ tile.company }}</span>
                    </span>
                  </span>
                </span>
              </span>
            </span>
          </a>
          <span v-if="group.tagged" class="mosaic__tag">{{ group.label }}</span>
        </div>
      </div>
      <!-- The groups with no room for their name inside, in the mosaic's
           order. -->
      <p v-if="layout.key.length" class="mosaic__key">
        <span
          v-for="group in layout.key"
          :key="group.key"
          class="mosaic__key-party"
        >
          <PartyChip
            :party="group.party"
            :paint="coalitionPartyPaint(group.party)"
          />
          <!-- Two groups can wear the same grey: their sums tell them
               apart, and the eye finds the block of that size. -->
          <span class="mosaic__key-total">{{ compactTotal(group.total) }}</span>
        </span>
      </p>
    </div>

    <div v-if="tip" class="mosaic__tip" :style="tipStyle" aria-hidden="true">
      <p class="mosaic__tip-name">{{ tip.row.person.name }}</p>
      <p class="mosaic__tip-seat"><HomePaySeatLine :row="tip.row" /></p>
      <p class="mosaic__tip-pay">
        <strong>{{ formatPay(tip.row.pay, tip.row.documented) }}</strong>
        <span>{{ tip.row.documented ? "z dokumentu" : "szacunek" }}</span>
      </p>
      <p class="mosaic__tip-meta">
        <PartyChip
          :party="tip.row.person.party"
          :paint="coalitionPartyPaint(tip.row.person.party)"
        />
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  coalitionPartyPaint,
  formatMillions,
  formatPay,
  formatThousands,
  type CoalitionParty,
  type PayRow,
} from "~~/shared/coalitionPay";

const { rows } = defineProps<{
  /** The people paid in 2025, largest first. */
  rows: PayRow[];
}>();

const emit = defineEmits<{
  /** A tile tapped on a touch screen: the page shows its proof. */
  pick: [row: PayRow];
}>();

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Placed {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The two shapes, in the pixels they are laid out at: the desktop column
 * beside the totals, and a phone. Each scales to its real width, from
 * `minScale` (a 960 desktop, a 320 phone) to `maxScale` (a tablet's single
 * column, the widest phone layout). */
/** The one shape the mosaic is drawn in, from a computer's width: a phone
 * gets the party bar instead (decision on 2026-11-30). */
const SHAPES = [
  { name: "wide", width: 812, height: 590, minScale: 0.64, maxScale: 1.15 },
] as const;

/** Gaps between parties and between people, in layout pixels. */
const GROUP_GAP = 3;
const TILE_GAP = 1;

/** The smallest tile a tap opens: a finger's width. Smaller ones are part of
 * the picture, and the list under it names every one of them. */
const TARGET = 44;

/** Squarified treemap (Bruls, Huijsing, van Wijk 2000): rows of boxes laid
 * along the shorter side while that keeps them closer to squares. `values`
 * come largest first. */
function squarify(values: number[], box: Box): Box[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!total) return values.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));
  const scale = (box.w * box.h) / total;
  const areas = values.map((value) => value * scale);
  const out: Box[] = [];
  let { x, y, w, h } = box;
  let i = 0;
  while (i < areas.length) {
    const side = Math.min(w, h);
    const row = [areas[i]!];
    let next = i + 1;
    while (
      next < areas.length &&
      worst([...row, areas[next]!], side) <= worst(row, side)
    ) {
      row.push(areas[next]!);
      next += 1;
    }
    const sum = row.reduce((total, area) => total + area, 0);
    if (w >= h) {
      const width = h ? sum / h : 0;
      let top = y;
      for (const area of row) {
        const height = width ? area / width : 0;
        out.push({ x, y: top, w: width, h: height });
        top += height;
      }
      x += width;
      w -= width;
    } else {
      const height = w ? sum / w : 0;
      let left = x;
      for (const area of row) {
        const width = height ? area / height : 0;
        out.push({ x: left, y, w: width, h: height });
        left += width;
      }
      y += height;
      h -= height;
    }
    i = next;
  }
  return out;
}

/** The worst aspect ratio in a row of areas laid along `side`. */
function worst(row: number[], side: number): number {
  const sum = row.reduce((total, area) => total + area, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  const s2 = sum * sum;
  const w2 = side * side;
  return Math.max((w2 * max) / s2, s2 / (w2 * min));
}

/** The box less half a gap on each side it shares with a neighbour: boxes
 * stand `size` apart and stay flush with the outer edge. */
function inset(box: Box, outer: Box, size: number): Box {
  const half = size / 2;
  const near = 0.01;
  const left = box.x > outer.x + near ? half : 0;
  const top = box.y > outer.y + near ? half : 0;
  const right = box.x + box.w < outer.x + outer.w - near ? half : 0;
  const bottom = box.y + box.h < outer.y + outer.h - near ? half : 0;
  return {
    x: box.x + left,
    y: box.y + top,
    w: Math.max(0, box.w - left - right),
    h: Math.max(0, box.h - top - bottom),
  };
}

function percent(box: Box, width: number, height: number): Placed {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return {
    left: round((box.x / width) * 100),
    top: round((box.y / height) * 100),
    width: round((box.w / width) * 100),
    height: round((box.h / height) * 100),
  };
}

function place(box: Placed) {
  return {
    left: `${box.left}%`,
    top: `${box.top}%`,
    width: `${box.width}%`,
    height: `${box.height}%`,
  };
}

/** A group's sum in the key: „1,3 mln”, „213 tys.”. */
function compactTotal(total: number): string {
  return (total >= 1_000_000 ? formatMillions(total) : formatThousands(total))
    .replace(/\s*zł$/, "")
    .replace(/ /g, "\u00a0");
}

/** A surname as it may break: after the hyphen of a double one. */
function surnameParts(row: PayRow): string[] {
  const surname = row.person.name.trim().split(/\s+/).at(-1) ?? "";
  return surname.split(/(?<=-)/);
}

/** „2,4 mln”, „944 tys.”, with „ok.” in front of an estimate: a tile has no
 * room for the „zł” the whole section is in. */
function compactPay(row: PayRow): string {
  const figure = (
    row.pay >= 1_000_000 ? formatMillions(row.pay) : formatThousands(row.pay)
  ).replace(/\s*zł$/, "");
  return row.documented ? figure : `ok.\u00a0${figure}`;
}

/** The seat a tile names, and how many more paid the person: the tile's
 * figure sums them all. */
function companyLine(row: PayRow): string {
  const others = row.person.seats.filter((seat) => seat.pay > 0).length - 1;
  return others > 0
    ? `${row.company.name} +${others} ${plural(others, "posada", "posady", "posad")}`
    : row.company.name;
}

interface Group {
  key: string;
  label: string;
  party: CoalitionParty;
  /** A CSS background, a colour or Trzecia Droga's stripes. */
  background: string;
  ink: string;
  total: number;
  members: { row: PayRow; index: number }[];
}

const groups = computed<Group[]>(() => {
  const byKey = new Map<string, Group>();
  rows.forEach((row, index) => {
    const party = row.person.party;
    let group = byKey.get(party);
    if (!group) {
      const paint = coalitionPartyPaint(party);
      group = {
        key: party,
        label: party,
        party,
        background: paint.background,
        ink: paint.color,
        total: 0,
        members: [],
      };
      byKey.set(party, group);
    }
    group.members.push({ row, index });
    group.total += row.pay;
  });
  return [...byKey.values()].sort((a, b) => b.total - a.total);
});

/** A group's tag in px: 12px bold runs about 7.2px a letter, plus the
 * tag's padding. */
function tagWidth(group: Group): number {
  return group.label.length * 7.2 + 12;
}

/** Room at the smallest scale for its tag and its 5px inset. */
function fitsTag(group: Group, box: Box, scale: number): boolean {
  return box.w * scale >= tagWidth(group) + 10 && box.h * scale >= 30;
}

/** A tile in the corner its group's tag covers at the smallest scale. */
function underTag(tile: Box, group: Group, scale: number): boolean {
  return tile.x < (tagWidth(group) + 5) / scale && tile.y < 28 / scale;
}

const layouts = computed(() =>
  SHAPES.map((shape) => {
    const outer = { x: 0, y: 0, w: shape.width, h: shape.height };
    const boxes = squarify(
      groups.value.map((group) => group.total),
      outer,
    );
    const placed = groups.value.map((group, g) => {
      const box = inset(boxes[g]!, outer, GROUP_GAP);
      const inner = { x: 0, y: 0, w: box.w, h: box.h };
      const tiles = squarify(
        group.members.map((member) => member.row.pay),
        inner,
      );
      const tagged = fitsTag(group, box, shape.minScale);
      return {
        key: group.key,
        label: group.label,
        party: group.party,
        total: group.total,
        background: group.background,
        ink: group.ink,
        tagged,
        box: percent(box, shape.width, shape.height),
        tiles: group.members.map((member, t) => {
          const tile = inset(tiles[t]!, inner, TILE_GAP);
          return {
            row: member.row,
            index: member.index,
            box: percent(tile, box.w, box.h),
            // Only where a line could ever show: the rest are colour.
            labelled:
              tile.w * shape.maxScale >= 30 && tile.h * shape.maxScale >= 22,
            parts: surnameParts(member.row),
            underTag: tagged && underTag(tile, group, shape.minScale),
            pay: compactPay(member.row),
            company: companyLine(member.row),
          };
        }),
      };
    });
    return {
      ...shape,
      groups: placed,
      key: placed.filter((group) => !group.tagged),
    };
  }),
);

const root = ref<HTMLElement>();
const tip = ref<{
  row: PayRow;
  x: number;
  y: number;
  left: boolean;
  up: boolean;
} | null>(null);
let frame = 0;
let pointer = "";

function tileAt(target: EventTarget | null): HTMLAnchorElement | null {
  return target instanceof Element
    ? target.closest<HTMLAnchorElement>("a[data-i]")
    : null;
}

/** A mouse only: on a touch screen the tile opens the proof instead. */
function onMove(event: PointerEvent) {
  if (event.pointerType !== "mouse") return;
  const tile = tileAt(event.target);
  const { clientX, clientY } = event;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    const box = root.value?.getBoundingClientRect();
    const row = tile ? rows[Number(tile.dataset.i)] : undefined;
    if (!box || !row) {
      tip.value = null;
      return;
    }
    const x = clientX - box.left;
    const y = clientY - box.top;
    tip.value = {
      row,
      x,
      y,
      left: x > box.width - 290,
      up: y > box.height - 150,
    };
  });
}

/** Where the tooltip goes, as a transform from the mosaic's corner: 14px
 * below and right of the pointer, or above and to its left where it would
 * run out of the mosaic. Moved with `left` and `top` it was a layout shift on
 * every frame the mouse moved, and pointer moves are not input to Chrome's
 * layout-shift count: a few seconds over the tiles scored 0.13 against the
 * home page, more than Google allows a whole visit. */
const tipStyle = computed(() => {
  const at = tip.value;
  if (!at) return undefined;
  const x = at.left ? `calc(${at.x}px - 100% - 14px)` : `${at.x + 14}px`;
  const y = at.up ? `calc(${at.y}px - 100% - 14px)` : `${at.y + 14}px`;
  return { transform: `translate(${x}, ${y})` };
});

function hide() {
  cancelAnimationFrame(frame);
  tip.value = null;
}

function onDown(event: PointerEvent) {
  pointer = event.pointerType;
}

/** A mouse follows the tile's link, with the tooltip to say whose it is. A
 * tap shows the person and the proof, from a tile a finger can hit; a tap
 * on a smaller one does nothing rather than open its neighbour. A click with
 * a modifier is the browser's: a new tab, a new window. */
function onClick(event: MouseEvent) {
  const tile = tileAt(event.target);
  if (!tile) return;
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const row = rows[Number(tile.dataset.i)];
  if (!row) return;
  event.preventDefault();
  // A mouse opens the figure's proof too: the person's page has no 2025
  // figure on it. A small tile only for a mouse, a finger's for a tap.
  const box = tile.getBoundingClientRect();
  if (pointer === "mouse" || (box.width >= TARGET && box.height >= TARGET))
    emit("pick", row);
}

onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>

<style scoped>
.mosaic {
  position: relative;
}

.mosaic__canvas {
  background: rgb(var(--v-theme-surface));
  border-radius: 10px;
  overflow: hidden;
  position: relative;
  width: 100%;
}

.mosaic__group {
  position: absolute;
}

.mosaic__tile {
  container: mtile / size;
  cursor: pointer;
  display: block;
  overflow: hidden;
  position: absolute;
  text-decoration: none;
}

/* On a touch screen a hover sticks after the tap: the outline only where a
   pointer can hover. */
@media (hover: hover) {
  .mosaic__tile:hover {
    box-shadow: inset 0 0 0 2px rgb(var(--v-theme-ink-strong));
  }
}

.mosaic__label {
  --line: 15px;
  --lines: 1;
  --padx: 5px;
  display: none;
  font-size: 12px;
  left: 0;
  padding: 3px var(--padx);
  pointer-events: none;
  position: absolute;
  right: 0;
  top: 0;
}

/* Under its group's tag, the label starts below it. */
.mosaic__tile--under-tag .mosaic__label {
  top: 26px;
}

/* The block of lines shows whole or not at all: it wraps onto a second flex
   line when the name is wider than the tile, and the second line is cut
   off. The empty first item holds the first line open; `--lines` is how
   many of the block's lines a tile has room for. */
.mosaic__fit {
  align-content: flex-start;
  display: flex;
  flex-wrap: wrap;
  height: calc(var(--lines) * var(--line));
  line-height: var(--line);
  overflow: hidden;
}

.mosaic__fit::before {
  content: "";
  height: calc(var(--lines) * var(--line));
}

.mosaic__block {
  display: flex;
  flex: none;
  flex-direction: column;
}

.mosaic__name {
  display: flex;
  flex-wrap: wrap;
  font-weight: 700;
}

.mosaic__name > span {
  white-space: nowrap;
}

/* A double surname's block may narrow to the tile, its halves then on two
   lines; any other name stays whole or goes (above). */
.mosaic__block--parts {
  flex: 0 1 auto;
  max-width: 100%;
  min-width: min-content;
}

/* No width of its own, so the name alone decides whether the block fits;
   each line in it then shows whole or not at all across the tile. */
.mosaic__more {
  width: 0;
}

.mosaic__line {
  display: none;
  flex-wrap: wrap;
  font-weight: 500;
  height: var(--line);
  overflow: hidden;
  width: calc(100cqw - 2 * var(--padx));
}

.mosaic__line::before {
  content: "";
  height: var(--line);
}

.mosaic__line > span {
  flex: none;
  white-space: nowrap;
}

.mosaic__line--pay {
  font-variant-numeric: tabular-nums;
}

/* A computer: a surname from 22px tall. */
@media (min-width: 960px) {
  @container mtile (min-height: 22px) {
    .mosaic__label {
      display: block;
    }
  }
}

/* A touch layout: only the tiles a tap opens are named, so a name is what
   a finger aims at. */

/* The figure under the name from 38px tall. */
@container mtile (min-height: 38px) {
  .mosaic__label {
    --lines: 2;
  }

  .mosaic__line--pay {
    display: flex;
  }
}

/* The few big tiles, where the story is: larger, and the company. */
@container mtile (min-width: 108px) and (min-height: 68px) {
  .mosaic__label {
    --line: 16px;
    --lines: 3;
    --padx: 8px;
    font-size: 13px;
    padding-block: 6px;
  }

  .mosaic__line--company {
    display: flex;
    font-size: 12px;
  }
}

/* The few largest, where the story is: the type grows with the tile. */
@container mtile (min-width: 140px) and (min-height: 120px) {
  .mosaic__label {
    --line: 22px;
    font-size: 15px;
  }

  .mosaic__line--pay {
    font-size: 20px;
    font-weight: 700;
  }
}

/* Under a tag, the tag's 28px come off the room for lines. */
@container mtile (max-height: 87.98px) {
  .mosaic__tile--under-tag .mosaic__label {
    --lines: 2;
  }
}

@container mtile (max-height: 63.98px) {
  .mosaic__tile--under-tag .mosaic__label {
    --lines: 1;
  }
}

@container mtile (max-height: 47.98px) {
  .mosaic__tile--under-tag .mosaic__label {
    display: none;
  }
}

.mosaic__tag {
  background: rgba(var(--v-theme-surface), 0.94);
  border-radius: 4px;
  color: rgb(var(--v-theme-ink-strong));
  font-size: 12px;
  font-weight: 700;
  left: 5px;
  line-height: 18px;
  padding: 0 6px;
  pointer-events: none;
  position: absolute;
  top: 5px;
  white-space: nowrap;
}

.mosaic__key-party {
  align-items: center;
  display: inline-flex;
  gap: 4px;
}

.mosaic__key-total {
  color: rgb(var(--v-theme-ink-neutral));
  font-variant-numeric: tabular-nums;
}

.mosaic__key {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  font-size: 13px;
  gap: 6px 8px;
  margin: 8px 0 0;
}

.mosaic__tip {
  background: rgb(var(--v-theme-surface));
  border-radius: 10px;
  box-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.08),
    0 8px 24px rgba(0, 0, 0, 0.14);
  color: rgb(var(--v-theme-ink-strong));
  max-width: 280px;
  padding: 10px 12px;
  pointer-events: none;
  position: absolute;
  left: 0;
  top: 0;
  width: max-content;
  z-index: 3;
}

.mosaic__tip-name {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.3;
  margin: 0;
}

.mosaic__tip-seat {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 13px;
  line-height: 1.35;
  margin: 2px 0 0;
}

.mosaic__tip-pay {
  align-items: baseline;
  display: flex;
  flex-wrap: wrap;
  font-size: 13px;
  gap: 0 8px;
  margin: 6px 0 0;
}

.mosaic__tip-pay strong {
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}

.mosaic__tip-pay span {
  color: rgb(var(--v-theme-ink-neutral));
}

.mosaic__tip-meta {
  align-items: center;
  color: rgb(var(--v-theme-ink-neutral));
  display: flex;
  flex-wrap: wrap;
  font-size: 12px;
  gap: 6px;
  margin: 8px 0 0;
}
</style>
