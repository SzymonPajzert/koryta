import type { QaItem } from "../../qa";

export default {
  id: "oswiadczenia-wiek-niemozliwy",
  title:
    "Data urodzenia, której nikt w radzie nie może mieć, ostrzega czytelnika i trafia do sporów",
  description:
    "Data wpisana na /oswiadczenia, przy której osoba miałaby mniej niż 18 albo ponad 100 lat w dniu złożenia oświadczenia, dostaje obok daty podpowiedź „Osoba miałaby N lat. Jeśli tak jest na wycinku, zapisz.” (a data bliska złożeniu: „Wygląda na datę złożenia oświadczenia.”); zapisać ją nadal można. Gdy czytelnicy uzgodnią taką datę, wycinek nie idzie do publikacji, tylko na listę sporów w /admin/oswiadczenia, z tagiem „podejrzana data” w zwiniętym wierszu, opisem „Podejrzana data” i datą złożenia odczytaną z dokumentu.",
  steps: [
    "Na /oswiadczenia wpisz 23.02.2024: obok daty pojawia się podpowiedź, że to wygląda na datę złożenia, a przycisk „Zapisz” dalej działa.",
    "Wpisz 01.05.2010: podpowiedź podaje, ile lat miałaby osoba. Wpisz 15.07.1979: podpowiedzi nie ma.",
    "Jako administrator otwórz /admin/oswiadczenia: wycinek, na którym dwie osoby uzgodniły datę sprzed niecałych 18 lat od złożenia, jest w sporach z tagiem „podejrzana data” już w zwiniętym wierszu, a po rozwinięciu z wierszem „Podejrzana data” („osoba miałaby N lat, mniej niż 18”).",
  ],
  area: "contributor",
} satisfies QaItem;
