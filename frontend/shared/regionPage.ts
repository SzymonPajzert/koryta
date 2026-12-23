/** What a region's page lists: `/api/nodes/[id]/region` answers it and
 * `region/DetailView.vue` draws it. */

import { asArray } from "./model";
import { isWojewodztwoMarker } from "./teryt";
import type { PartyFields } from "./mainParty";

/** Rows of a list before the rest is only counted. What a region owns is
 * listed whole however long it is: 26 companies at most (2026-12-23). */
export const REGION_ROWS = 10;

/** The one region whose page is still drawn by hand, from lists typed into
 * `composables/stats/useRegionStatistics.ts`. Without this id it gets the page
 * every other region has. */
export const HAND_DRAWN_REGION = "teryt1261";

/** The runs for a gmina's offices, and the companies only seated in it, are
 * filed under its powiat, so a gmina's page says where to look for them. False
 * once they stand on their gmina. */
export const GMINA_DATA_ON_POWIAT = true as boolean;

/** A region named on another region's page. */
export type RegionLink = { id: string; name: string };

export type RegionPageCompany = {
  id: string;
  name: string;
  categories: string[];
  published: boolean;
};

export type RegionPagePerson = {
  id: string;
  name: string;
  published: boolean;
  /** The latest of their posts here: „Rada Nadzorcza od 2024 · WODNIK”. */
  line: string;
} & PartyFields;

export type RegionPage = {
  /** What the page is called: the region's name, with its powiat where another
   * region has the name too. */
  title: string;
  /** The regions it lies in, the widest first. */
  above: RegionLink[];
  /** The powiaty of a województwo, the gminy of a powiat. */
  inside: RegionLink[];
  companies: RegionPageCompany[];
  /** Companies seated in the region beside the ones listed. */
  moreSeated: number;
  people: RegionPagePerson[];
  /** How many the table lists for the region, candidates included. */
  peopleTotal: number;
};

/** What is read off a region's counters; one just created has none. */
type RegionCounters = {
  people?: number;
  edges?: { approved?: { targetNodeIds?: string[] } };
};

/** Whether a region has anything published to show: a person or a company. The
 * sitemap lists such a region and its page is offered to search engines; one
 * with neither is left out of both. Read off the region's own counters, so the
 * two cannot disagree. */
export function regionHasContent(region: { stats?: unknown }): boolean {
  const stats = region.stats as RegionCounters | undefined;
  // The regions inside it, and its województwo's marker, are targets too.
  const places = asArray(stats?.edges?.approved?.targetNodeIds).filter(
    (id) => !isWojewodztwoMarker(id) && !id.startsWith("teryt"),
  );
  return (stats?.people ?? 0) > 0 || places.length > 0;
}
