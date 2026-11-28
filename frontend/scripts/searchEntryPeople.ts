import type { SearchEntryCounts } from "../server/utils/searchEntryStats";

/** People per party and category on the search box's menu, for the emulator
 * seed (scripts/seed-emulator.ts writes it over the recount's
 * search_entry_counts, as /api/stats/computeNodes does each night) and the
 * tests that order the menu by it. Production's counts on the 2026-11-28 export rather than the seeded
 * world's, whose handful of people would tie most entries at none. */
export const SEEDED_SEARCH_ENTRY_PEOPLE: SearchEntryCounts = {
  parties: {
    PO: 1439,
    PiS: 1507,
    PSL: 687,
    "Polska 2050": 235,
    "Nowa Lewica": 66,
    SLD: 344,
    Konfederacja: 22,
    Razem: 1,
    Nowoczesna: 26,
    "Bezpartyjni Samorządowcy": 73,
    Inne: 1219,
  },
  categories: {
    szpitale: 1271,
    przychodnie: 106,
    wodociagi: 1317,
    cieplownictwo: 510,
    energetyka: 508,
    odpady: 495,
    koleje: 372,
    "komunikacja-miejska": 418,
    sport: 306,
    obronnosc: 140,
    "skarb-panstwa": 1656,
    "w-likwidacji": 418,
    "w-upadlosci": 76,
  },
};
