import type { QaItem } from "../../qa";

export default {
  id: "logowanie-cli-czeka-na-potwierdzenie",
  title:
    "Logowanie wiersza poleceń kończy się dopiero, gdy polecenie odbierze token",
  description:
    "Strona /cli-login odsyłała do terminala, gdy na localhost:8085 odpowiedziało cokolwiek, " +
    "nawet proces z wcześniejszego uruchomienia, a polecenie czekało dalej. Teraz czeka na " +
    "potwierdzenie od polecenia, które ją otworzyło, a bez niego pokazuje token do wklejenia w terminalu.",
  steps: [
    "Otwórz link: bez polecenia na porcie 8085 strona po kliknięciu Authorize CLI pokazuje, że nic nie odpowiedziało, i token z przyciskiem Copy token.",
    "Uruchom polecenie, które loguje przez przeglądarkę (np. koryta_uploader --submit), i kliknij Authorize CLI w linku, który wypisze; wklejony token też je loguje.",
  ],
  link: "/cli-login?callback=http://localhost:8085",
  area: "admin",
} satisfies QaItem;
