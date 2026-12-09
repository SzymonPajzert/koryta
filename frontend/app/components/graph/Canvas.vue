<template>
  <v-network-graph
    v-if="ready && (!large || mounted)"
    ref="graph"
    :key="`${focusNodeId}-${Object.keys(nodes).length}-${(edges ?? []).length}`"
    v-model:selected-nodes="selectedNodes"
    v-model:zoom-level="zoomLevel"
    :nodes="nodes"
    :edges="edges"
    :configs="configs"
    :layouts="layouts"
    :event-handlers="eventHandlers"
    @touchstart.passive="startPinch"
    @touchmove.capture.passive="holdPinch"
    @touchend.passive="endPinch"
    @touchcancel.passive="endPinch"
  >
    <!-- The whole node is drawn here rather than left to the library, because
         a coloured disc says only "somebody" and a grey square says only
         "something". The glyph inside says which, at every zoom, without
         reading the label - which at two hops is the difference between a
         picture and a word cloud.

         `override-node` and not `node`: the slot this component used to declare
         does not exist. v-network-graph passes any other slot name through to
         its layer machinery, so the circles and rectangles written there were
         never mounted, and the default renderer drew the nodes all along. -->
    <template #override-node="{ nodeId, scale, config }">
      <g :opacity="dimmed(nodeId) ? 0.18 : 1">
        <!-- The page's subject, ringed. It is pinned at the origin, but so is
             the reader's attention only until the layout settles. -->
        <circle
          v-if="nodeId === focusNodeId"
          :r="haloRadius(config) * scale"
          fill="none"
          :stroke="FOCUS_RING"
          :stroke-width="2 * scale"
          stroke-opacity="0.6"
        />
        <circle
          v-if="config.type === 'circle'"
          :r="config.radius * scale"
          :fill="config.color"
          :stroke="config.strokeColor"
          :stroke-width="config.strokeWidth * scale"
        />
        <rect
          v-else
          :x="(-config.width * scale) / 2"
          :y="(-config.height * scale) / 2"
          :width="config.width * scale"
          :height="config.height * scale"
          :rx="config.borderRadius * scale"
          :fill="config.color"
          :stroke="config.strokeColor"
          :stroke-width="config.strokeWidth * scale"
        />
        <path
          :d="entityGlyph(nodes[nodeId]?.entityType)"
          :fill="readableInk(nodes[nodeId]?.color)"
          :transform="glyphTransform(config, scale)"
        />
      </g>
    </template>

    <!-- v-network-graph decides its layer list in a computed whose only test
         is `"edge-label" in $slots`, and that computed does not track the
         slots object - so a `v-if` here decided the question once, at first
         mount, when the toggle is off. Turning the descriptions on then
         flipped a prop over a layer that had never been mounted, and no text
         ever appeared.

         The slot is therefore always declared and the guard moved inside it:
         the layer exists from the start, and "off" still draws nothing rather
         than empty text on every line. -->
    <template #edge-label="slotProps">
      <v-edge-label
        v-if="edgeLabels"
        v-bind="slotProps"
        :text="edgeText(slotProps.edge)"
        align="center"
        vertical-align="above"
      />
    </template>
  </v-network-graph>

  <div
    v-else
    class="graph-loading d-flex justify-center align-center ga-3 h-100"
  >
    <v-progress-circular indeterminate />
    Ładuję...
  </div>
</template>

<script setup lang="ts">
import * as d3 from "d3-force";
import { defineConfigs, SimpleLayout } from "v-network-graph";
import type {
  EventHandlers,
  Instance,
  NodeEvent,
  ShapeStyle,
} from "v-network-graph";
import { useSimulationStore } from "@/stores/simulation";
import { settledPositions } from "~~/shared/graph/simulation";
import type { Node as GraphNode, NodeStats, Edge } from "~~/shared/graph/model";
import { edgeStyle } from "~~/shared/graph/edges";
import { GRAPH_INK } from "~~/shared/graph/nodes";
import { role } from "~~/shared/colors";
import { displayRole } from "~~/shared/companyBodies";
import { personLabel, wrapLabel } from "~/utils/graphLabel";
import { entityGlyph } from "~/utils/entityIcon";
import { graphNodeDestination, readableInk } from "~/utils/graphNode";

/** A node as it arrives: `getNodes` stamps the group headcount onto it, and the
 * spec for this component mounts nodes without one.
 *
 * v-network-graph hands a config callback the node object and nothing else, so
 * everything the styling below keys off - the id, the ring, the kind - has to
 * be on the node itself. It all is; see `shared/graph/model.ts`. */
type CanvasNode = GraphNode & { stats?: NodeStats };

const props = defineProps<{
  nodes: Record<string, CanvasNode>;
  edges: Edge[];
  ready: boolean;
  focusNodeId?: string;
  /** Draw what kind of relation each line is, along the line. Off unless the
   * reader asked for it on the bar above. */
  edgeLabels?: boolean;
}>();

const simulationStore = useSimulationStore();
const router = useRouter();

const emit = defineEmits<{
  (e: "select", nodeId: string | undefined): void;
}>();

/** Sage, a shade darker than the theme's primary, which is too pale to read as
 * a ring against a white canvas. */
const FOCUS_RING = role.focusRing;

/** How wide a node is drawn, by how far it is from the page's subject.
 *
 * The subject is largest, its own relations next, and the ring beyond them
 * small enough to read as background. A flat two hop graph is forty equal dots
 * and no way to tell whose page you are on. */
const RING_WIDTH: Record<number, number> = { 0: 46, 1: 34, 2: 24 };
const RING_LABEL: Record<number, number> = { 0: 13, 1: 11.5, 2: 9.5 };

function ringOf(node: GraphNode): number {
  return Math.min(node.depth ?? 1, 2);
}

function nodeWidth(node: GraphNode): number {
  return (node.sizeMult ?? 1) * (RING_WIDTH[ringOf(node)] ?? 34);
}

/** Past this many nodes, with no subject to centre on, the graph is laid out
 * once before it is drawn instead of animated (`settledPositions`). Only an
 * article's or a topic's graph gets here: the server cuts a neighbourhood well
 * short of it. */
const LARGE_ABOVE = 200;

const large = computed(
  () =>
    !props.focusNodeId &&
    // `?? {}` despite `nodes` being declared required: the layout watcher
    // below reads this immediately, before a lazily rendered parent has
    // anything to pass, and the spec mounts this with no props at all.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    Object.keys(props.nodes ?? {}).length > LARGE_ABOVE,
);

/** A large graph is drawn in the browser only, once mounted: the server would
 * pay for the layout on every render, and hydrating its markup against
 * positions worked out here would leave the server's in place. */
const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});

const layouts = computed(() => {
  if (props.focusNodeId) {
    return { nodes: { [props.focusNodeId]: { x: 0, y: 0, fixed: true } } };
  }
  if (large.value && mounted.value) {
    return {
      nodes: settledPositions(d3, Object.keys(props.nodes), props.edges),
    };
  }
  return {};
});

/** What the reader has clicked. The library maintains this itself; the watch
 * below holds it to one at a time, because the point of a selection here is to
 * answer "and what is this one attached to", and two overlapping answers is the
 * crowd the highlight exists to cut through. Shift-clicking is how a second one
 * gets in. */
const selectedNodes = ref<string[]>([]);
const hoveredNode = ref<string | undefined>(undefined);

watch(selectedNodes, (ids) => {
  if (ids.length > 1) {
    selectedNodes.value = [ids[ids.length - 1]!];
    return;
  }
  emit("select", ids[0]);
});

/** The node the canvas is answering "and what is this one attached to" about:
 * whatever is under the pointer, or failing that whatever was last clicked.
 * Named once, because the nodes and the edges both dim against it, and dimming
 * them by two copies of the rule is how they come to disagree. */
const activeId = computed(() => hoveredNode.value ?? selectedNodes.value[0]);

/** The active node and everything one relation from it. Everything else on the
 * canvas is dimmed to the point of being background, which is the only way a
 * name in the middle of a two hop graph can be read at all. */
const highlighted = computed<Set<string> | undefined>(() => {
  const id = activeId.value;
  if (!id) return undefined;
  const near = new Set<string>([id]);
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  for (const edge of props.edges ?? []) {
    if (edge.source === id) near.add(edge.target);
    if (edge.target === id) near.add(edge.source);
  }
  return near;
});

function dimmed(nodeId: string | undefined): boolean {
  return !!highlighted.value && !!nodeId && !highlighted.value.has(nodeId);
}

function dimmedEdge(edge: Edge): boolean {
  const id = activeId.value;
  if (!id) return false;
  return edge.source !== id && edge.target !== id;
}

/** The ring drawn around the page's subject, just outside its shape. */
function haloRadius(config: ShapeStyle): number {
  const half =
    config.type === "circle"
      ? config.radius
      : Math.max(config.width, config.height) / 2;
  return half + 6;
}

/** Places the 24x24 material path at the middle of the node, scaled to sit
 * inside it with room to spare. */
function glyphTransform(config: ShapeStyle, scale: number): string {
  const box =
    config.type === "circle"
      ? config.radius * 2
      : Math.min(config.width, config.height);
  const size = box * 0.56 * scale;
  return `translate(${-size / 2} ${-size / 2}) scale(${size / 24})`;
}

/** What a line says when the labels are switched on.
 *
 * `edge.label` and not a table of our own: `shared/graph/util.ts` already
 * settles this as `edge.name ?? edgeLabel[edge.type]`, so a relation somebody
 * named - an employment's job title - says that, and an unnamed one falls back
 * to the same word the rest of the site uses for its kind. A second table here
 * would be a second answer to the same question.
 *
 * Except that every supervisory seat is stored as "Rada Nadzorcza", so a line
 * to a hospital or an association is named after the organ the institution
 * really has, as the history beside the graph names it (`displayRole`). */
function edgeText(edge: Edge): string {
  return displayRole(edge.label, props.nodes[edge.target]) ?? "";
}

/** Opening a node's page, on a double click.
 *
 * A single click is not bound at all: the library's own selection handles it
 * (`selectable: true` below), and selecting is what draws the highlight. This
 * used to be bound to `node:click` as well, behind an `event.detail !== 2`
 * guard - but v-network-graph builds the second click and the double click from
 * one init object and dispatches both, so the navigation ran twice.
 */
const handleNodeDoubleClick = ({ node }: NodeEvent<MouseEvent>) => {
  const nodeWhole = props.nodes[node];
  if (!nodeWhole) return;

  const destination = graphNodeDestination(nodeWhole);
  if (!destination) return;
  router.push({ path: `/entity/${destination}/${node}` });
};

const eventHandlers: EventHandlers = {
  "node:dblclick": handleNodeDoubleClick,
  "node:pointerover": ({ node }) => {
    hoveredNode.value = node;
  },
  "node:pointerout": () => {
    hoveredNode.value = undefined;
  },
};

/** Whether the pan and zoom knows how far apart the fingers of this pinch
 * started.
 *
 * It does not when the second one landed outside the graph. It then goes by
 * the last pinch's distance, or by none, which makes a scale the browser
 * refuses. So do two fingers that start at one point. */
let pinchMeasured = false;

function startPinch(event: TouchEvent) {
  const first = event.touches[0];
  const second = event.touches[1];
  pinchMeasured =
    !!first &&
    !!second &&
    (first.clientX !== second.clientX || first.clientY !== second.clientY);
}

/** Runs in the capture phase, ahead of the pan and zoom. */
function holdPinch(event: TouchEvent) {
  if (event.touches.length > 1 && !pinchMeasured) event.stopPropagation();
}

function endPinch(event: TouchEvent) {
  if (event.touches.length < 2) pinchMeasured = false;
}

/** The shape of a node, `grow` pixels wider than it is drawn at rest.
 *
 * `document` is not a shape v-network-graph knows - it always fell through to
 * the rectangle branch by accident. Said out loud here so a region is a
 * rectangle on purpose, told apart from a company by its glyph and its colour
 * rather than by nothing at all.
 *
 * Circles are sized by `radius`, rectangles by `width`/`height`, and only the
 * latter were ever set - so `sizeMult` did nothing to a person and the
 * library's default 16px radius drew every one of them the same size.
 */
function nodeShape(grow: number) {
  const across = (node: CanvasNode) => nodeWidth(node) + grow;
  return {
    type: (node: CanvasNode) =>
      node.type === "circle" ? ("circle" as const) : ("rect" as const),
    radius: (node: CanvasNode) => across(node) / 2,
    width: across,
    height: (node: CanvasNode) =>
      across(node) * (node.type === "document" ? 0.8 : 1),
    borderRadius: (node: CanvasNode) => (node.type === "document" ? 2 : 7),
    color: (node: CanvasNode) => node.color,
  };
}

const configs = reactive(
  defineConfigs<CanvasNode, Edge>({
    node: {
      normal: {
        ...nodeShape(0),
        // A hairline of the page background, so two nodes the layout pushed
        // together still read as two.
        strokeWidth: (node) => (node.depth === 0 ? 2 : 1.5),
        strokeColor: (node) =>
          node.depth === 0 ? FOCUS_RING : GRAPH_INK.paper,
      },
      hover: {
        ...nodeShape(6),
        strokeWidth: 2.5,
        strokeColor: FOCUS_RING,
      },
      selectable: true,
      focusring: {
        visible: true,
        width: 3,
        padding: 3,
        color: FOCUS_RING,
      },
      // The subject over its own relations, and those over the outer ring, so
      // that where they overlap the nearer one is the one you can read.
      zOrder: {
        enabled: true,
        zIndex: (node) => 10 - ringOf(node),
        bringToFrontOnHover: true,
        bringToFrontOnSelected: true,
      },
      label: {
        // Point at a node and the rest of the canvas gives up its names. At two
        // hops there are more labels than there is room for them, and this is
        // what makes any one of them legible.
        visible: (node) => !dimmed(node.id),
        fontSize: (node) => RING_LABEL[ringOf(node)] ?? 11.5,
        color: GRAPH_INK.label,
        // Labels are drawn over whatever the layout put underneath them, and a
        // dense graph puts a lot there: without a plate behind the text, a name
        // crossing an edge or another name is unreadable rather than merely
        // crowded.
        background: {
          visible: true,
          color: GRAPH_INK.labelPlate,
          padding: { vertical: 1, horizontal: 3 },
          borderRadius: 3,
        },
        lineHeight: 1.1,
        margin: 5,
        directionAutoAdjustment: true,
        // A headcount for whatever holds people - an institution, or a region
        // through the institutions it owns. Not for a person: there it read as
        // a score nobody had defined, "Jan Kowalski (1)", because the same
        // group walk that counts who works at a company also counts who a
        // person knows.
        text: (node) => {
          // The outer ring is drawn narrow enough that a name has to give
          // something up; `personLabel` gives up the middle names rather than
          // the surname, which is what a reader is looking for.
          const width =
            ringOf(node) === 2 ? { maxChars: 14, maxLines: 2 } : undefined;
          if (node.type === "circle") return personLabel(node.name, width);

          const people = node.stats?.people ?? 0;
          const name = people ? `${node.name} (${people})` : node.name;
          return wrapLabel(name, width);
        },
      },
    },
    edge: {
      normal: {
        color: (edge) =>
          dimmedEdge(edge) ? GRAPH_INK.dimmedEdge : edgeStyle(edge).color,
        width: (edge) => edgeStyle(edge).width,
        dasharray: (edge) => edgeStyle(edge).dasharray ?? 0,
      },
      hover: {
        color: (edge) => edgeStyle(edge).color,
        width: (edge) => edgeStyle(edge).width + 1,
        dasharray: (edge) => edgeStyle(edge).dasharray ?? 0,
      },
      marker: {
        // Only ownership has a direction worth an arrowhead: a region owns a
        // company, never the other way about. Employment and acquaintance read
        // the same from either end.
        target: {
          type: ([edge]) => (edge.type === "owns" ? "arrow" : "none"),
          width: 3,
          height: 3,
          margin: 1,
          offset: 0,
          units: "strokeWidth",
          color: null,
        },
      },
      label: {
        fontSize: 11,
        color: GRAPH_INK.edgeLabel,
      },
    },

    view: {
      autoPanAndZoomOnLoad: "center-zero",
      scalingObjects: true,
      doubleClickZoomEnabled: false,
      minZoomLevel: 0.2,
      maxZoomLevel: 4,
    },
  }),
);

function applyLayoutHandler() {
  if (!configs.view) return;
  // A large graph has a position for every node in `layouts`, so the simple
  // layout only keeps them where they are. It must never be handed a node
  // without one: its own placement is cubic (see `settledPositions`).
  if (large.value) {
    configs.view.layoutHandler = new SimpleLayout();
  } else {
    configs.view.layoutHandler = simulationStore.newForceLayout();
  }
}

/** `immediate`, and this is the whole bug it fixes.
 *
 * Both of these used to wait for a change. A page that already had its graph in
 * hand when it first rendered - a reload, where the server sends the data with
 * the markup - therefore changed neither: the nodes arrived with the first
 * render and the focus node is pinned by a `key`, so it never moves either.
 * Nothing installed a layout handler, v-network-graph fell back to its default,
 * and every node without an explicit position was drawn at the same spot, one
 * circle on top of another.
 *
 * It looked like the force simulation pulling nodes together. It was the
 * simulation never being asked to run. The giveaway was that it only happened
 * on a refresh, and never on the topic page - which fetches its layout lazily,
 * so its data always arrives after mount and always trips the watcher.
 */
watch([() => props.nodes, () => props.focusNodeId], applyLayoutHandler, {
  immediate: true,
});

const graph = ref<Instance | null>(null);
const zoomLevel = ref(1);

/** How far in the automatic framing is allowed to go.
 *
 * `fitToContents` on a graph of five nodes zooms until those five fill the
 * canvas, and with `scalingObjects` the nodes grow with it - a person and two
 * employers came out the size of coins. Past this the view is centred instead
 * of magnified. */
const MAX_AUTO_ZOOM = 1.25;

/** Put the whole graph in frame.
 *
 * `autoPanAndZoomOnLoad: "center-zero"` puts the origin in the middle and stops
 * there, which was right when the canvas held a node and its handful of
 * relations. Two hops out the layout spreads well past the viewport, and the
 * subject - pinned at the origin - ends up in the middle of a picture whose
 * edges are off screen.
 */
async function fitView() {
  const instance = graph.value;
  if (!instance) return;
  await instance.fitToContents({ margin: "8%" });
  if (zoomLevel.value > MAX_AUTO_ZOOM) {
    zoomLevel.value = MAX_AUTO_ZOOM;
    await instance.panToCenter();
  }
}

/** The force layout animates for a second or so after the data lands, so the
 * frame is taken once it has stopped moving rather than around the positions it
 * started from.
 *
 * On the node count as well as on `ready`, because the two things that change
 * the picture after the first render - switching the reach in the bar, and
 * expanding a node - never make it not-ready, and both leave a graph that no
 * longer fits the frame taken for the old one. */
let fitTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  () => [props.ready, Object.keys(props.nodes ?? {}).length] as const,
  ([isReady]) => {
    if (!isReady || !import.meta.client) return;
    clearTimeout(fitTimer);
    fitTimer = setTimeout(() => void fitView(), 1600);
  },
  { immediate: true },
);
onBeforeUnmount(() => clearTimeout(fitTimer));

defineExpose({ fitView });
</script>
