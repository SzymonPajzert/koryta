import type { QaItem } from "../../qa";

export default {
  id: "oswiadczenia-odczyty-w-plausible",
  title: "Plausible widzi odczyty i logowanie na /oswiadczenia",
  description:
    "Do Plausible trafia pierwszy odczyt, otwarcie powodu, by się zalogować, i logowanie przyciskiem obok „Sprawdzono”. Widać, ilu odwiedzających czyta i ilu się loguje, także według źródła wejścia.",
  steps: [
    "Bez logowania, z kartą Sieć w narzędziach przeglądarki (filtr „event”), zapisz datę na /oswiadczenia: idzie „oswiadczenia:first-reading” z signed-in no. Druga data już go nie wysyła.",
    "W widoku telefonu kliknij „?” obok „Zaloguj się”: idzie „oswiadczenia:ask-shown” z how opened.",
    "Zaloguj się tym przyciskiem: „login:success” ma from oswiadczenia.",
  ],
  link: "/oswiadczenia",
  area: "admin",
} satisfies QaItem;
