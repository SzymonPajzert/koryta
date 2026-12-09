import { computed, ref, type Ref, type WritableComputedRef } from "vue";
import { useRoute, type LocationQuery } from "vue-router";
import { usePlacesById } from "~/composables/placesById";
import type { QueryPatch } from "~/composables/queryFilters";
import type { Company } from "~~/shared/model";

type SetQuery = (
  patch: QueryPatch,
  opts?: { replace?: boolean; reset?: boolean },
) => unknown;

/** The KRS numbers a link from before the switch to node ids names its
 * employers by. */
function legacyKrsOf(query: LocationQuery): string[] | null {
  const raw = query.krs;
  if (!raw) return null;
  const values = (Array.isArray(raw) ? raw : [raw]).filter(
    (value): value is string => value != null,
  );
  return values.length > 0 ? values : null;
}

/** The employer filter the explore pages share, keyed on place node ids.
 *
 * Companies used to be named by their KRS number here, which left out every
 * institution that is not in the register — a ministry, an urząd, a wojewódzki
 * fundusz — so none of them could be picked, and a link to one carried no
 * filter at all. Node ids name all of them.
 *
 * `krs` is still read, so a link minted before the switch shows its companies
 * as chosen once the place list arrives to map one identifier onto the other,
 * and is still passed to the api meanwhile (it unions the two) so the first
 * render is filtered too. Writing only ever uses node ids, dropping `krs`.
 */
export function usePlaceFilter(
  places: Ref<Record<string, Company> | undefined>,
  arrayFilter: (key: string) => WritableComputedRef<string[] | null>,
  setQuery: SetQuery,
) {
  const route = useRoute();
  const placeParam = arrayFilter("place");

  const legacyKrs = computed(() => legacyKrsOf(route.query));

  const filterPlace = computed<string[] | null>({
    get: () => {
      if (placeParam.value) return placeParam.value;
      if (!legacyKrs.value || !places.value) return null;
      const wanted = new Set(legacyKrs.value);
      const ids = Object.entries(places.value)
        .filter(([, place]) => place.krsNumber && wanted.has(place.krsNumber))
        .map(([id]) => id);
      return ids.length > 0 ? ids : null;
    },
    set: (value) =>
      void setQuery({ place: value, krs: undefined }, { reset: true }),
  });

  /** Options for the employer autocomplete: every place, named by node id. */
  const availableCompanies = computed(() =>
    Object.entries(places.value ?? {})
      .map(([id, place]) => ({ title: place.name, value: id }))
      .sort((a, b) => a.title.localeCompare(b.title)),
  );

  return { filterPlace, legacyKrs, availableCompanies };
}

/** `usePlaceFilter` for a page that asks for the list of every place only
 * when it needs it: 14.7 MB raw, 2.1 MB brotli on 2026-12-09, and 50 of 1,916
 * readers of /eksploruj/tabela from 2026-11-23 to 11-27 picked an employer.
 *
 * The list comes when the employer field gets focus (`loadCompanies`), or
 * when a `krs` link needs it to find the node ids. Until then the places the
 * url names are read one by one, which is enough for their chips, their
 * summary cards and the hidden count (`pickedPlaces`).
 */
export function usePlaceFilterOnDemand(
  arrayFilter: (key: string) => WritableComputedRef<string[] | null>,
  setQuery: SetQuery,
) {
  const route = useRoute();
  const wanted = ref(false);
  const {
    entities: places,
    status,
    refresh,
  } = useEntities(
    "place",
    {},
    {
      server: false,
      enabled: () => wanted.value || legacyKrsOf(route.query) !== null,
    },
  );
  const {
    filterPlace,
    legacyKrs,
    availableCompanies: listed,
  } = usePlaceFilter(places, arrayFilter, setQuery);

  /** Asks once, and again after a list that failed to arrive. */
  function loadCompanies() {
    wanted.value = true;
    if (status.value === "error") void refresh();
  }

  const unlisted = computed(() =>
    (filterPlace.value ?? []).filter((id) => !places.value?.[id]),
  );
  const fetched = usePlacesById(unlisted);
  /** The places the url names, out of the list once it is here. */
  const pickedPlaces = computed(() => {
    const found: Record<string, Company> = {};
    for (const id of filterPlace.value ?? []) {
      const place = places.value?.[id] ?? fetched.value[id];
      if (place) found[id] = place;
    }
    return found;
  });

  /** The list, and before it arrives the places the url names, so that the
   * field's chips carry names rather than node ids. */
  const availableCompanies = computed(() => {
    const picked = Object.entries(pickedPlaces.value)
      .filter(([id]) => !places.value?.[id])
      .map(([id, place]) => ({ title: place.name, value: id }));
    if (picked.length === 0) return listed.value;
    return [...listed.value, ...picked].sort((a, b) =>
      a.title.localeCompare(b.title),
    );
  });

  return {
    filterPlace,
    legacyKrs,
    availableCompanies,
    pickedPlaces,
    companiesLoading: computed(() => status.value === "pending"),
    loadCompanies,
  };
}
