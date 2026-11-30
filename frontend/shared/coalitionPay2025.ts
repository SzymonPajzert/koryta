// The people behind the home page's 2025 pay section, hand-edited until the
// figures move into the graph (decision on 2026-11-29). Built from the
// 2026-11-29 table of Rzeczpospolita's „Sami swoi” list plus the people of the
// same profile found on koryta.pl. One row per person, one entry per seat;
// the totals, the party split and the ranking are computed from these rows
// in shared/coalitionPay.ts, so a corrected figure is a one-line change here.
//
// Only people whose page is published (decision on 2026-11-30): anyone still a
// draft is left out, and the repository is public, so their rows stay out of
// it too. The whole list is kept outside the repository, with the script that
// adds people to this file once their page is published
// (~/.cache/koryta/home-pay-2026-11-29/sync_published.py).
//
// `pay` is the seat's pay for 2025 in zł, gross. `basis` says where it comes
// from: „sprawozdanie”, „oświadczenie” and „uchwała” are documents, the rest
// are estimates (see PAY_BASES).

import type { PayCompany, PayPerson } from "./coalitionPay";

// prettier-ignore
export const PAY_COMPANIES: Record<string, PayCompany> = {
  "0000394569": { name: "AMW Rewita", id: "agzixnu1tzCJ3k2p7nsW" },
  "0000392868": { name: "AMW Sinevia", id: "8p76ootzpPEcmL4zzLqC" },
  "0000140528": { name: "AMW TBS Kwatera", id: "F2qFBlmyFPmXPOVDBUXY" },
  "0000037957": { name: "ARP", id: "DwvRBVZcJfSSwzZE19Ib" },
  "0000073983": { name: "Agencja Rozwoju Regionalnego „Arleg”", id: "y4pr8nNpWzYac70jpUcw" },
  "0000015525": { name: "BOŚ Bank", id: "dPB7Ccc38mPN0olzwDhd" },
  "0000144861": { name: "Beskidzki Hurt Towarowy", id: "n8bLxAa2Cgg8lAX0KPXQ" },
  "0000127140": { name: "Centrum Produkcyjne Pneumatyki „Prema”", id: "v5bjvpxjBHqOfZt8pW3d" },
  "0000117491": { name: "Chipolbrok", id: "jHF3w2P3BX9TZ5WVvFRA" },
  "0000852149": { name: "Częstochowa Wiolinowa", id: "WH0wXOtwIyjPlLB3xSVY" },
  "0000020227": { name: "Dalmor", id: "zn2xPezSieQjH02h6Hsu" },
  "0000099256": { name: "Dolnośląskie Centrum Hurtu Rolno-Spożywczego", id: "mubxoKNcawBHLDARSta8" },
  "0000085139": { name: "Dolnośląskie Zakłady Usługowo-Produkcyjne „Dozamel”", id: "rpDWEuwtQf0pounjdbGD" },
  "0000233164": { name: "Dom Hutników w Skierniewicach", id: "1DVZzmlMd2T6MbmNVVW4" },
  "0000012483": { name: "Enea", id: "c0UUePElXYSrTpAX5J2F" },
  "0000162581": { name: "Energop", id: "H3ehhQt18brBqArl1G2l" },
  "0000044577": { name: "Exatel", id: "tUoIduL7rn8er88rWzBT" },
  "0000080451": { name: "Fabryka Obrabiarek do Drewna w likwidacji", id: "Hn03DIwPIEjtxetEoVNU" },
  "0000069315": { name: "Fabryka Przewodów Energetycznych", id: "V8sPEcnwVpchjNmb8b7y" },
  "0000285139": { name: "Fundusz Rozwoju Spółek", id: "hwyY0OKP15jCZF9wyiGt" },
  "0001055483": { name: "Fundusz Transformacji Śląska", id: "lHayYq3t4mKWXYfVeGmO" },
  "0000505781": { name: "Green Lab", id: "trgH5tZFXO9nBk36loUj" },
  "0000075450": { name: "Grupa Azoty", id: "0kZj0od4ZUIULpFKg9KE" },
  "0000015501": { name: "Grupa Azoty Police", id: "kJIORuAjts3kBoXKy0bB" },
  "0000011737": { name: "Grupa Azoty Puławy", id: "T6VztEXM9FtdWZuitwKa" },
  "0000010696": { name: "H. Cegielski Poznań", id: "INLx0GPpqRpdvvwFCOlJ" },
  "0000051416": { name: "Hodowla Zwierząt Zarodowych Osowa Sień", id: "Da74yXnmED9PSjO9suYU" },
  "0000004324": { name: "Huta Stalowa Wola", id: "k4V0WB091h4ozGzB6WEg" },
  "0000114383": { name: "Hutmar w likwidacji", id: "gTtcKRBgYKPQ5zdKb7Li" },
  "0000072093": { name: "JSW", id: "dA2jsjW2Lkf61pzpwStI" },
  "0000445684": { name: "JSW Koks", id: "tGry1wL1Xu0gsxkdoHVD" },
  "0000871972": { name: "Jurajski Agro Fresh Park", id: "4dtbRtFHOGc22IBTXQNZ" },
  "0000023302": { name: "KGHM", id: "NPuJmtwezr7yWOHHYEZK" },
  "0000094881": { name: "KUKE", id: "7f8sZ8f7RIvNcjmtdwfM" },
  "0001072055": { name: "KZN SIM Tarnów", id: "NjQ5na7h3ibgPzcv3vkC" },
  "0001090812": { name: "KZN SIM Ziemia Krakowska", id: "kYEf5fDOyhEq1tWea4GK" },
  "0000106403": { name: "Katowicka SSE", id: "3eACesuLQnQgnXpGFNse" },
  "0000056561": { name: "Koksownia Victoria", id: "jtdPXOB6H9y3p8eSixhA" },
  "0000478929": { name: "Kopalnia Soli Bochnia", id: "FkaHM7Y8XtXfmFmQE2G9" },
  "0000278401": { name: "Kopalnia Soli Wieliczka", id: "vNEk9YaNi1DyfClZssBq" },
  "0000066104": { name: "Kostrzyńsko-Słubicka SSE", id: "0xTkUK9XdoR9wj244gN8" },
  "0000084678": { name: "Krajowa Grupa Spożywcza", id: "w2PL2cKLu0Z3AtdoXSyy" },
  "0000058058": { name: "Krakowski Park Technologiczny", id: "UgI2OxUwPIuFWSNcbuLQ" },
  "0000033018": { name: "Legnicka SSE", id: "oHePIKmJaQ9A1l0NLhxa" },
  "0000184990": { name: "Lotnisko Modlin", id: "pxM1ZPbpSJHNwUsrjOaN" },
  "0000047934": { name: "Lubelski Rynek Hurtowy", id: "7W5QXT3gduh3o4VlSZfr" },
  "0000070348": { name: "Meprozet Kościan", id: "XLRSYnVI9vaDw7viqwh2" },
  "0000051042": { name: "Nadwiślańska Spółka Mieszkaniowa", id: "lwIg4YVnXildRu2hexnx" },
  "0000028860": { name: "Orlen", id: "4e6uIxMgeSumNG2MhTBo" },
  "0000171101": { name: "Orlen Petrobaltic", id: "GOnHtuTPdI3rgrWJDjWi" },
  "0000050916": { name: "Ośrodek Hodowli Zarodowej Dębołęka", id: "AU94Ig0brIUj3TM8t9J4" },
  "0000063875": { name: "Ośrodek Hodowli Zarodowej Lubiana", id: "bknvQF405PX3RB8K29va" },
  "0000041394": { name: "Ośrodek Hodowli Zarodowej Osięciny", id: "uBSc0lZhWdaJxSCDP73N" },
  "0000075325": { name: "Ośrodek Hodowli Zarodowej w Kamieńcu Ząbkowickim", id: "1Xdazeco7v3ZDFLyubhf" },
  "0000044641": { name: "Ośrodek Hodowli Zarodowej „Garzyn”", id: "20aTFS1DC4eqZwnW0yhA" },
  "0000033189": { name: "Ośrodek Hodowli Zarodowej „Głogówek”", id: "MNqeER1ebSPEgqok60u1" },
  "0000142644": { name: "Ośrodek Hodowli Zarodowej „Przerzeczyn Zdrój”", id: "DPQSyfdA60arSvZSERIS" },
  "0000014381": { name: "Ośrodek Hodowli Zwierząt Zarodowych", id: "Twajak2lZ5V6THuY8F3m" },
  "0000109815": { name: "PAIH", id: "CAIkqMhu2ZXqo0hDzoq4" },
  "0000059307": { name: "PGE", id: "4iiXnBPg693G0zqNkIlt" },
  "0000026438": { name: "PKO BP", id: "R7oPxIXkAxpHuhEYWb2u" },
  "0000019193": { name: "PKP", id: "0qGH8AL9bwUCQvrLNwiO" },
  "0000037568": { name: "PKP PLK", id: "aWSKfSnqolFdsSgWGfZD" },
  "0000222666": { name: "PKS Częstochowa w Częstochowie", id: "sdtfTKGHfxcVwizlj7zf" },
  "0000087670": { name: "PKS Gdańsk", id: "zcw0HRZEETI71u1sS7ce" },
  "0000000893": { name: "PKS Zielona Góra", id: "0dAWkchqcdtsLN1NY52p" },
  "0000050306": { name: "PKS w Ostrowcu Świętokrzyskim", id: "AzoYiPvMVOxgCwVhURxE" },
  "0000376721": { name: "PKS „Polonus” w Warszawie", id: "NecRIQ2lb9DOAnCldJh4" },
  "0000293205": { name: "PL.2012+", id: "aDCyclWsX8utpqeZGs9j" },
  "0000056844": { name: "PLL LOT", id: "MZBeYI4kY4IugIIC2d0r" },
  "0000197596": { name: "PSE", id: "imYISN6bCf6dSktJ9MX5" },
  "0000062594": { name: "PWPW", id: "hA90Eym4K7T2T4mNileH" },
  "0000009831": { name: "PZU", id: "KFNyKtPH0yHxTTJCXbXi" },
  "0000940597": { name: "Pałac Saski", id: "BnYILYI4ggn63Ceoxk0y" },
  "0000036476": { name: "Plantico-Hodowla i Nasiennictwo Ogrodnicze Zielonki", id: "Sb5Pd1qbI4vx2qOJuKAH" },
  "0000022693": { name: "Podkarpackie Centrum Hurtowe Agrohurt", id: "isJtnRapuszi9PwuLTu0" },
  "0000008042": { name: "Polbus-PKS", id: "WDaCL9ApUotudDSBdWoy" },
  "0000717327": { name: "Polska Grupa Lotnicza", id: "9qGWUKnaNC9OOqaGydE8" },
  "0000489456": { name: "Polska Grupa Zbrojeniowa", id: "IhKHEYUwMsjWkc7PUvRM" },
  "0000011871": { name: "Polska Żegluga Bałtycka", id: "6Rl846pJvh9HiG1thH1v" },
  "0000383595": { name: "Polski Holding Nieruchomości", id: "qdQtXxULsfwmPOr0jhmx" },
  "0000027151": { name: "Polski Holding Obronny", id: "Au0YBAQbCZnFUq9YobDD" },
  "0000347416": { name: "Polskie Elektrownie Jądrowe", id: "30NIdEY3fAwZnFolbAqt" },
  "0000144370": { name: "Polskie Radio Rzeszów", id: "KU8BCAaZ8B0MUOernZOI" },
  "0000052733": { name: "Pomorska Agencja Rozwoju Regionalnego", id: "pViIjN1wkHRBc2EOWC1Q" },
  "0000033744": { name: "Pomorska SSE", id: "JGH7XDm6z8jgWUTIxcvo" },
  "0000083121": { name: "Pomorskie Hurtowe Centrum Rolno-Spożywcze", id: "6E9VjCIC9gbaIqCrHVuN" },
  "0000040398": { name: "Port Gdańsk", id: "fEzpthhVDtlgN1hLx2Nk" },
  "0000082699": { name: "Port Gdynia", id: "y0eCQuOEmCfZFrL3OhS2" },
  "0000033768": { name: "Porty Szczecin i Świnoujście", id: "SZwnQSygjseaPRR9bi0s" },
  "0000228587": { name: "Południowy Koncern Węglowy", id: "n3J6z1Dtv4TS2LctgVTd" },
  "0000035770": { name: "Przedsiębiorstwo Budownictwa Przemysłowego „Chemobudowa-Kraków”", id: "QeTWzzOeVfaWz54DlJ4g" },
  "0000015995": { name: "Przedsiębiorstwo Budownictwa Wodnego w Warszawie", id: "1oGDoRguHLY3fu75fYHU" },
  "0000066285": { name: "Przedsiębiorstwo Przemysłu Ziemniaczanego Trzemeszno", id: "ZhEDy3xrDMQiZsmyIHJb" },
  "0000148087": { name: "Przedsiębiorstwo Rolne Długie Stare", id: "bftxZo3I6XbsyebjmU3L" },
  "0000037873": { name: "Radio Białystok", id: "WW6lJVAzi2bBUcdbs5NF" },
  "0000195933": { name: "Radio Gdańsk", id: "a0PhGYTVHcP81qt3VRNP" },
  "0000124925": { name: "Radio Kielce", id: "Vo0aPNhMGs1pOEbWTY2p" },
  "0000167073": { name: "Radio Koszalin", id: "C8DMgf9rD5EafqUZ08a7" },
  "0000049387": { name: "Radio Kraków", id: "GlgAWSptuxYIqmjYEaaC" },
  "0000082137": { name: "Radio Zachód", id: "R7e8DOOlaVCsASNGZdKJ" },
  "0000075953": { name: "Radio dla Ciebie", id: "9NORjXOXYnUARuIgOAQb" },
  "0000100887": { name: "Regionalny Fundusz Gospodarczy", id: "xbU3V2YxSMpZAGVLg1oe" },
  "0000025769": { name: "Rolno-Spożywczy Rynek Hurtowy", id: "M0cRa0aumwnZOJ5zvG8B" },
  "0000064518": { name: "Rolno-Spożywczy Rynek Hurtowy „Giełda Elbląska”", id: "uldjQj5PhUzO3gB2kMei" },
  "0001196573": { name: "SIM KZN Kujawy", id: "x53plC16jOvusGPVL8Cl" },
  "0001110059": { name: "SIM KZN Kujawy i Pomorze", id: "vjObU34pfj3AACfKoLBT" },
  "0001109584": { name: "SIM KZN Mazowsze", id: "GDGEpZ4uGERT4H9yNSoa" },
  "0000994076": { name: "SIM KZN Mazowsze Centrum", id: "nZxLLJVfIbThpps68F41" },
  "0001094511": { name: "SIM KZN Pojezierze", id: "xG0rwVqnTS6WeoDXiYZi" },
  "0001137970": { name: "SIM KZN Pomorze Gdańskie", id: "V8ulkFNm9b5aGqnaEH3w" },
  "0001051295": { name: "SIM KZN Południowe Podlasie", id: "UDS3neO3LkNSnI9TkzO3" },
  "0001087957": { name: "SIM KZN Reymontowski", id: "nm1pJVNHSzy5IScRLgwJ" },
  "0001080140": { name: "SIM KZN Zielona Dolina", id: "DqaZck2gyTx40E9YwBwa" },
  "0001065303": { name: "SIM KZN Ziemi Podkarpackiej", id: "ydGcUpH7wen06BnNLk2f" },
  "0000995845": { name: "SIM KZN Łódzkie Centrum", id: "xJZnrFo1nzD4SIpPN0NY" },
  "0001107561": { name: "SIM KZN Świętokrzyski", id: "v73PBASh6I7lpfJpwXdh" },
  "0001002763": { name: "SIM KZN-Podlaskie", id: "wJMOAdahNy0rqAzizBQS" },
  "0000947999": { name: "SIM KZN-Pomorze", id: "P7pB2leLYW0v1algjS2j" },
  "0000928790": { name: "SIM KZN-Północ", id: "zX2KYIsMC3lh4pDmS3ye" },
  "0001005022": { name: "SIM KZN-Warmia i Mazury", id: "xdjrdJBQfEqWHrvCXFzo" },
  "0000980496": { name: "SIM Lubelskie", id: "MrgaNncFtuaBJ8QJAfDz" },
  "0000969709": { name: "SIM Mińsk Mazowiecki", id: "zVE6nSJOC1gmWggvr9Ho" },
  "0000981070": { name: "SIM Opolskie", id: "C898S71JknWop1iZBR77" },
  "0000918262": { name: "SIM Podkarpacie", id: "fZWypZUQ3stQt66pYWfz" },
  "0000912375": { name: "SIM Południe", id: "Zu49MKeP2SiUiSxTMhDz" },
  "0000977492": { name: "SIM Północne Mazowsze", id: "3nCdy57rGIfyBcvd6ct7" },
  "0000906265": { name: "SIM SMS", id: "lSFm3THpDEDwdoMEEKge" },
  "0000968458": { name: "SIM Sudety", id: "VACqMwBxTgtzpSdMyKLU" },
  "0000953679": { name: "SIM Wrocław", id: "9zL3vIaDd1rJqFf37hHS" },
  "0001076629": { name: "SIM Wschód", id: "t9gmzkPazRBDbHQRt5St" },
  "0000967973": { name: "SIM Zagłębie", id: "4dff20jAb5UEH6cQ988A" },
  "0000912786": { name: "SIM w Stalowej Woli", id: "0qKKILgwigkNvcXsL9OP" },
  "0000935844": { name: "SIM Łódzkie", id: "imDi7k5pXo8ytxQZXLgy" },
  "0000924757": { name: "SIM Śląsk", id: "hd4kmR831Xh2SEkBOyRy" },
  "0000960339": { name: "SIM Śląsk Południe", id: "n7YSPQVoc1qdFa9NB5x5" },
  "0000982366": { name: "SIM Śląsk Północ", id: "iO5EFV73unIETYGo6AJI" },
  "0000951883": { name: "SIM „KZN-Bydgoski”", id: "iO7wxfjN06nXjaRNJulK" },
  "0001086684": { name: "SIM „KZN-Kaszuby”", id: "YsLwGKMwu39oWkR3H06Y" },
  "0000959255": { name: "SIM „KZN-Lubuskie Trójmiasto”", id: "edIXauouXKpfmZWF4hew" },
  "0000994904": { name: "SIM „KZN-Nadwarciański”", id: "uhnBHSmScUeiHQDOhXBs" },
  "0000942410": { name: "SIM „KZN-Toruński”", id: "uMhsTQmYF62iEcfe8gS1" },
  "0000991780": { name: "SIM „KZN-Wielkopolska”", id: "RH1yWDYFBpqFrZooZGFJ" },
  "0000936785": { name: "SIM „KZN-Zachodniopomorskie”", id: "TV9BIBlZcCAbCaDws7zh" },
  "0000920074": { name: "SIM „KZN-Zachodni”", id: "sYdgoF6etiA6d4Q2Bea0" },
  "0000072790": { name: "SSE Małej Przedsiębiorczości", id: "VXkcmBrDGkuGC85970Q0" },
  "0000070790": { name: "SSE Starachowice", id: "Z0AIzEOdHPrwJ3pBguDq" },
  "0000673893": { name: "Siarkopol Tarnobrzeg", id: "gpcXFOPHyx3RahWu23fd" },
  "0000027562": { name: "Stadnina Koni Iwno", id: "JwO1b3oQgZlnohEY4Ybn" },
  "0000134644": { name: "Stadnina Koni Prudnik", id: "4nnA4GYGmSgP7oH8K5Bj" },
  "0000045979": { name: "Stadnina Koni „Krasne”", id: "TahYOcUuzb2IdDuJojtf" },
  "0000085336": { name: "Stadnina Koni „Racot”", id: "LGSirLIzZMJqqEYqWN9b" },
  "0000116560": { name: "Stomil-Poznań w likwidacji", id: "4qc3pk03iczcUlPQ9JZ4" },
  "0000044260": { name: "Suwalska SSE", id: "78EB0C5btaHRUDjqh6E0" },
  "0000027471": { name: "Tarchomińskie Zakłady Farmaceutyczne „Polfa”", id: "2NKVZK4YgoTVf5HhDJ4F" },
  "0000056440": { name: "Textilimpex", id: "a7hT2yjaSvwS9ZyIOHi7" },
  "0000007411": { name: "Totalizator Sportowy", id: "pGIAbwAAHL29l5m0Mkuh" },
  "0000002710": { name: "Towarzystwo Finansowe „Silesia”", id: "vhPsdKAUmsMmCYGL5c9b" },
  "0000056964": { name: "Uzdrowisko Krynica-Żegiestów", id: "hivFQ7MtzwiTT5WOXUle" },
  "0000029621": { name: "Wars", id: "TrdgRE5LBAyqIksEzKql" },
  "0000056031": { name: "Warszawski Rolno-Spożywczy Rynek Hurtowy", id: "Xkn8MdNr6ena753WMSj7" },
  "0000059084": { name: "Wałbrzyska SSE", id: "dlsc6ibdR9kNPbDa3REb" },
  "0000108417": { name: "Wałbrzyski Rynek Hurtowy", id: "f9EzQIxVGrjRZIezDe8K" },
  "0000016350": { name: "Widawa", id: "02S8jUlB1yeRrEjELYpp" },
  "0000294679": { name: "Wojskowe Przedsiębiorstwo Handlowe", id: "TByzZDaw0lJM2wVrhhdJ" },
  "0000326587": { name: "Zakłady Artykułów Technicznych „Artech”", id: "IrthkAiPaTcL9yV3iyPz" },
  "0000114136": { name: "Zakłady Ceramiczne „Bolesławiec” w Bolesławcu", id: "7nBxP0bSAw0vJSC3yEXW" },
  "0000006791": { name: "Zakłady Chemiczne „Nitro-Chem”", id: "ys6GjYOLmyUWfgYbAaUp" },
  "0000086641": { name: "Zielonogórski Rynek Rolno-Towarowy", id: "l5hsQITCEwUy8R1xwo8m" },
  "0000014128": { name: "Łódzka SSE", id: "hXkP6sMQFB9lb6rxyG6X" },
};

// prettier-ignore
export const PAY_PEOPLE: PayPerson[] = [
  {
    id: "PQYnCsLbmsdeljMVGQS1", name: "Robert Marian Soszyński", party: "KO", rz: 149,
    seats: [
      { krs: "0000028860", role: "wiceprezes zarządu", start: "2024-06-04", pay: 2416585, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej Orlen za 2025, s. 10", url: "https://www.orlen.pl/content/dam/internet/orlen/pl/pl/relacje-inwestorskie/akcje-i-obligacje/walne-zgromadzenie/dokumenty/09-06-2026/9.%20Sprawozdanie_RN_%20Wynagrodzenia_za_2025.pdf.coredownload.pdf", page: "https://www.orlen.pl/pl/relacje-inwestorskie/archiwum-walnych-zgromadzen/zwyczajne-walne-zgromadzenie-09-06-2026", crop: "sprawozdanie-orlen_2025-s10-soszynski", width: 1200, height: 348, reading: "2 416 584,87 zł, kolumna E (całkowite wynagrodzenie wypłacone w 2025 r.)" } },
    ],
  },
  {
    id: "D2sSCOFtZe3yYBDLaRAn", name: "Ireneusz Sitarski", party: "Lewica", rz: 150,
    seats: [
      { krs: "0000028860", role: "członek zarządu", start: "2024-06-07", pay: 2359939, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej Orlen za 2025, s. 10", url: "https://www.orlen.pl/content/dam/internet/orlen/pl/pl/relacje-inwestorskie/akcje-i-obligacje/walne-zgromadzenie/dokumenty/09-06-2026/9.%20Sprawozdanie_RN_%20Wynagrodzenia_za_2025.pdf.coredownload.pdf", page: "https://www.orlen.pl/pl/relacje-inwestorskie/archiwum-walnych-zgromadzen/zwyczajne-walne-zgromadzenie-09-06-2026", crop: "sprawozdanie-orlen_2025-s10-sitarski", width: 1200, height: 349, reading: "2 359 939,05 zł, kolumna E (całkowite wynagrodzenie wypłacone w 2025 r.)" } },
    ],
  },
  {
    id: "PIv3rATLQVffBOMjdikV", name: "Szymon Krzysztof Midera", party: "KO",
    seats: [
      { krs: "0000026438", role: "rada nadzorcza", start: "2024-02-19", end: "2024-04-23", pay: 0, basis: "sprawozdanie" },
      { krs: "0000026438", role: "prezes zarządu", start: "2024-02-19", pay: 1879000, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej PKO BP za 2025, s. 11", url: "https://www.pkobp.pl/media_files/687122c5-218b-44c6-a8b1-9e4c85b71024.pdf", page: "https://www.pkobp.pl/relacje-inwestorskie/lad-korporacyjny/zasady-ladu-korporacyjnego-pko-banku-polskiego/", crop: "sprawozdanie-pkobp_2025-s11-midera", width: 1200, height: 379, reading: "1 879 tys. zł = 1 879 000 zł, kolumna Łączna wartość wypłaconego wynagrodzenia stałego, zmiennego oraz świadczeń" } },
    ],
  },
  {
    id: "cja1u3175yTcCXP4Dh8R", name: "Adam Leszkiewicz", party: "KO",
    seats: [
      { krs: "0000075450", role: "prezes zarządu", start: "2024-04-10", end: "2025-05-19", pay: 499883, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej Grupy Azoty za 2025, s. 13-16", url: "https://bonnier.pl/static/att/emitent/2026-06/20260603_163157_1061849310_Ad.16_opinia_ws_sprawozd_RN_o_wynagrodz.pdf", page: "https://www.bankier.pl/wiadomosc/GRUPA-AZOTY-SA-Projekty-uchwal-na-Zwyczajne-Walne-Zgromadzenie-Grupy-Azoty-S-A-zwolane-na-dzien-30-czerwca-2026-roku-9145841.html", crop: "sprawozdanie-azoty_2025-s14-leszkiewicz", width: 1200, height: 1033, reading: "499 883,29 zł, Tabela 2, jako prezes zarządu do 19.05.2025" } },
      { krs: "0000075450", role: "rada nadzorcza", start: "2025-05-22", end: "2026-06-19", pay: 119552, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej Grupy Azoty za 2025, s. 13-16", url: "https://bonnier.pl/static/att/emitent/2026-06/20260603_163157_1061849310_Ad.16_opinia_ws_sprawozd_RN_o_wynagrodz.pdf", page: "https://www.bankier.pl/wiadomosc/GRUPA-AZOTY-SA-Projekty-uchwal-na-Zwyczajne-Walne-Zgromadzenie-Grupy-Azoty-S-A-zwolane-na-dzien-30-czerwca-2026-roku-9145841.html", crop: "sprawozdanie-azoty_2025-s14-leszkiewicz", width: 1200, height: 1033, reading: "119 552,40 zł, Tabela 4, w radzie nadzorczej od 22.05.2025" } },
      { krs: "0000489456", role: "prezes zarządu", start: "2025-07-16", pay: 324988, basis: "inny członek" },
    ],
  },
  {
    id: "OzCnI6NNjOwsGeKxmHgB", name: "Anna Sobieraj-Kozakiewicz", party: "PSL",
    seats: [
      { krs: "0000394569", role: "prezes zarządu", start: "2024-08-14", end: "2025-06-11", pay: 179505, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe AMW Rewita za 2025 r., dodatkowe informacje, pkt 26 (KRS 0000394569)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000394569-2025-s3", width: 1200, height: 79, reading: "988 384,32 zł wypłacone członkom zarządu w 2025 r.; M. Modrzejewski i M. Rząsowski przez cały rok, prezes A. Sobieraj-Kozakiewicz do 11.06.2025 (KRS); podział według miesięcy: ok. 179 500 zł; ewentualna odprawa zwiększyłaby jej część" } },
      { krs: "0000023302", role: "wiceprezes zarządu", start: "2025-06-30", pay: 808410, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej KGHM Polska Miedź za 2025, s. 10", url: "https://kghm.com/sites/default/files/2026-05/Sprawozdanie%20o%20wynagrodzeniach%20Zarz%C4%85du%20i%20Rady%20Nadzorczej%20za%202025%20rok.pdf", page: "https://kghm.com/pl/inwestorzy/lad-korporacyjny/walne-zgromadzenie", crop: "sprawozdanie-kghm_2025-s10-sobieraj-kozakiewicz", width: 1200, height: 476, reading: "808 410 zł, kolumna Wynagrodzenie całkowite (781 134 zł stałe + 27 276 zł pozostałe świadczenia), okres 02.06.2025 - 31.12.2025; sprawozdanie podaje kwoty w pełnych złotych brutto (s. 3)" } },
    ],
  },
  {
    id: "o0nvo7Nb1NBV4dndwnlR", name: "Arkadiusz Bąk", party: "PSL", rz: 147,
    seats: [
      { krs: "0000489456", role: "wiceprezes zarządu", start: "2024-04-17", pay: 696404, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.sejmik.kielce.pl/download/112906-arkadiusz-bak/1305-vii-kadencja-lata-2024-2029/16008-oswiadczenia-majatkowe-radnych-wojewodztwa-swietokrzyskiego-zlozone-za-2025-rok.html", page: "https://bip.sejmik.kielce.pl/1305-vii-kadencja-lata-2024-2029/16008-oswiadczenia-majatkowe-radnych-wojewodztwa-swietokrzyskiego-zlozone-za-2025-rok.html", crop: "oswiadczenie-o0nvo7Nb1NBV4dndwnlR-2025", width: 1200, height: 358, reading: "696 403,50 zł (wpisane 696403,5), dochód netto z zasiadania w zarządzie w roku ubiegłym, czyli w 2025" } },
    ],
  },
  {
    id: "ZS4ql4nbZxbcvECrIxbA", name: "Marcin Idzik", party: "KO",
    seats: [
      { krs: "0000489456", role: "wiceprezes zarządu", start: "2024-04-17", end: "2026-04-30", pay: 696404, basis: "inny członek" },
    ],
  },
  {
    id: "1bvh3RB75eV6QKrmLyJ8", name: "Jarosław Siergiej", party: "KO", rz: 173,
    seats: [
      { krs: "0000033768", role: "prezes zarządu", start: "2024-03-11", pay: 818084, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe ZMPSiŚ S.A. za 2025 r., informacja dodatkowa, pkt V.4 (KRS 0000033768)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000033768-2025-s18", width: 1200, height: 181, reading: "2 454 250,70 zł wypłacone w 2025 r. członkom zarządu (trzy osoby przez cały rok według KRS), po równo: ok. 818 100 zł; jako prezes zapewne więcej" } },
    ],
  },
  {
    id: "nHKqeumpytlajYElP7Xb", name: "Alan Marcin Beroud", party: "KO",
    seats: [
      { krs: "0000019193", role: "prezes zarządu", start: "2024-05-09", pay: 941096, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe PKP S.A. za 2025 r., informacja dodatkowa, pkt 5.4 (KRS 0000019193)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000019193-2025-s6", width: 1200, height: 185, reading: "3 764 383,02 zł wypłacone w 2025 r. członkom zarządu PKP S.A. (cztery osoby przez cały rok według KRS), po równo: ok. 941 100 zł; jako prezes zapewne więcej" } },
    ],
  },
  {
    id: "ygg3lf1rxWPMgRr3IucP", name: "Dariusz Grajda", party: "PSL", rz: 165,
    seats: [
      { krs: "0000019193", role: "członek zarządu", start: "2024-05-09", pay: 941096, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe PKP S.A. za 2025 r., informacja dodatkowa, pkt 5.4 (KRS 0000019193)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000019193-2025-s6", width: 1200, height: 185, reading: "3 764 383,02 zł wypłacone w 2025 r. członkom zarządu PKP S.A. (cztery osoby przez cały rok według KRS), po równo: ok. 941 100 zł; jako wiceprezes zapewne mniej niż prezes" } },
    ],
  },
  {
    id: "66i4siV2CaRZbnM1aHIM", name: "Paweł Jan Lisiewicz", party: "KO", rz: 166,
    seats: [
      { krs: "0000019193", role: "członek zarządu", start: "2024-05-09", pay: 941096, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe PKP S.A. za 2025 r., informacja dodatkowa, pkt 5.4 (KRS 0000019193)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000019193-2025-s6", width: 1200, height: 185, reading: "3 764 383,02 zł wypłacone w 2025 r. członkom zarządu PKP S.A. (cztery osoby przez cały rok według KRS), po równo: ok. 941 100 zł; jako członek zarządu zapewne mniej niż prezes" } },
    ],
  },
  {
    id: "s1TRrsB8lVQiiqe6NVFd", name: "Wiesław Witkowski", party: "KO",
    seats: [
      { krs: "0000056561", role: "prezes zarządu", start: "2024-07-22", pay: 479303, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.strzegom.pl/public/getFile?id=625345", page: "https://bip.strzegom.pl/public/?id=230922", crop: "oswiadczenie-s1TRrsB8lVQiiqe6NVFd-2025", width: 1200, height: 425, reading: "479 303,33 zł, pierwsza z dwóch kwot. Kwoty idą w kolejności spółek i mandatów: pierwsza to Wałbrzyskie Zakłady Koksownicze Victoria i zarząd od 13-07-2024, druga (31 481,59 zł) to Zakład Wodociągów i Kanalizacji w Świebodzicach i rada nadzorcza od 10-10-2024" } },
    ],
  },
  {
    id: "d6qPemX6BmIR3CybRaTk", name: "Artur Kapelko", party: "PSL", rz: 110,
    seats: [
      { krs: "0000007411", role: "członek zarządu", start: "2024-04-16", pay: 729715, basis: "widełki" },
    ],
  },
  {
    id: "naXAlyQBaFdcPRg0VeFc", name: "Szymon Daniel Gawryszczak", party: "KO",
    seats: [
      { krs: "0000007411", role: "członek zarządu", start: "2024-04-16", end: "2026-06-23", pay: 729715, basis: "widełki" },
    ],
  },
  {
    id: "vDOoyxKB6WU788hSjXow", name: "Teodor Stępa", party: "PSL", rz: 44,
    seats: [
      { krs: "0000059084", role: "wiceprezes zarządu", start: "2024-06-05", pay: 437873, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip-v1-files.idcom-jst.pl/sites/47062/bip_osoby/23050/oswiadczenia/stepa_teodor_za_2025.pdf", page: "https://bip.powiat-srem.pl/osoby/23050/teodor__stepa", crop: "oswiadczenie-vDOoyxKB6WU788hSjXow-2025", width: 1200, height: 299, reading: "437 873,08 zł w roku ubiegłym, czyli w 2025 = 437 873 zł" } },
    ],
  },
  {
    id: "jM0CrBub6Bi2FJvvezLL", name: "Leszek Jan Świętochowski", party: "PSL", rz: 32,
    seats: [
      { krs: "0000084678", role: "członek zarządu", start: "2025-04-23", pay: 402065, basis: "widełki", evidence: { title: "Uchwała nr 16 NWZ Krajowej Spółki Cukrowej (dziś Krajowa Grupa Spożywcza) z 18.10.2019, s. 2-3", url: "https://www.gov.pl/attachment/77a92e74-404d-4abb-a51b-6b1b7b63857e", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000084678-zarzad", width: 1200, height: 1405, reading: "widełki 7-15 x podstawa, środek 11 x 4 403,78 zł x 8,3 mies. (od 23.04.2025) = 402 065 zł, szacunek" } },
    ],
  },
  {
    id: "HxRS1LI5K3DWsTKqsO3F", name: "Jacek Brzezinka", party: "KO", rz: 211,
    seats: [
      { krs: "0000106403", role: "wiceprezes zarządu", start: "2024-05-17", pay: 392091, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.slaskie.pl/resource/242654/O%25C5%259Bwiadczenie+maj%25C4%2585tkowe+za+2025+rok_Jacek+Brzezinka.pdf", page: "https://bip.slaskie.pl/sejmik_wojewodztwa/oswiadczenia_majatkowe/oswiadczenie-majatkowe-jacek-brzezinka-2.html", crop: "oswiadczenie-HxRS1LI5K3DWsTKqsO3F-2025", width: 1200, height: 330, reading: "pozycja 1/ (Katowicka SSE): 392 090,84 zł dochodu w roku ubiegłym, czyli w 2025 (oświadczenie za 2025, podpisane 24.04.2026); po zaokrągleniu 392 091 zł" } },
    ],
  },
  {
    id: "I4kZkj6cMO80SdvWeKYc", name: "Arkadiusz Edward Grzesikowski", party: "KO", rz: 118,
    seats: [
      { krs: "0000114136", role: "prezes zarządu", start: "2024-10-16", pay: 234629, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe ZC „Bolesławiec” za 2025 r., informacja dodatkowa, tabela 16 (KRS 0000114136)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000114136-2025-s8", width: 1200, height: 237, reading: "401 762,14 zł dla zarządu w 2025 r.; on prezes przez cały rok, W. Huczyński w zarządzie od 16.04.2025 (KRS); podział według miesięcy: ok. 234 600 zł; jako prezes zapewne więcej" } },
    ],
  },
  {
    id: "59ZNDQadYYI31FMsqvTi", name: "Mateusz Ratajczyk", party: "Trzecia Droga", rz: 24,
    seats: [
      { krs: "0000044641", role: "wiceprezes zarządu", start: "2024-08-14", pay: 291015, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe OHZ „Garzyn” za 2025 r., nota V.4 (KRS 0000044641)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000044641-2025-s31", width: 1200, height: 209, reading: "582 030,92 zł wypłacone zarządowi w 2025 r. (dwie osoby przez cały rok według KRS), po równo: ok. 291 000 zł; jako wiceprezes zapewne mniej" } },
    ],
  },
  {
    id: "8y3w1am8JpdQNRD6N4EQ", name: "Bartosz Kusior", party: "Lewica",
    seats: [
      { krs: "0000293205", role: "członek zarządu", start: "2024-04-08", pay: 329688, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe PL.2012+ za 2025 r., nota 44 (KRS 0000293205)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000293205-2025-s32", width: 1200, height: 228, reading: "659 375,82 zł dla członków zarządu w 2025 r. (dwie osoby przez cały rok według KRS), po równo: ok. 329 700 zł" } },
    ],
  },
  {
    id: "bZVVfpFFBLYrzMfxcR4A", name: "Karol Przybyszewski", party: "Lewica",
    seats: [
      { krs: "0000006791", role: "członek zarządu", start: "2024-10-17", pay: 367367, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe ZCh „Nitro-Chem” S.A. za 2025 r., nota 34.1 (KRS 0000006791)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000006791-2025-s52", width: 1200, height: 324, reading: "744 799,65 zł dla zarządu w 2025 r.; on i A. Miszuk przez cały rok, prezes odwołany 10.01.2025 (KRS); podział według miesięcy: ok. 367 400 zł; mniej, jeśli odwołany prezes dostał w 2025 r. odprawę" } },
    ],
  },
  {
    id: "V2F6ZQC4rhW46audFUV3", name: "Marek Rząsowski", party: "KO", rz: 8,
    seats: [
      { krs: "0000394569", role: "członek zarządu", start: "2024-08-14", pay: 404440, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe AMW Rewita za 2025 r., dodatkowe informacje, pkt 26 (KRS 0000394569)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000394569-2025-s3", width: 1200, height: 79, reading: "988 384,32 zł wypłacone członkom zarządu w 2025 r.; M. Modrzejewski i M. Rząsowski przez cały rok, prezes A. Sobieraj-Kozakiewicz do 11.06.2025 (KRS); podział według miesięcy: ok. 404 400 zł" } },
    ],
  },
  {
    id: "Gwbd4QHXXMFIjGmwhPwh", name: "Mariusz Jabłoński", party: "PSL", rz: 18,
    seats: [
      { krs: "0000016350", role: "prezes zarządu", start: "2024-07-03", pay: 208381, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe radnego powiatu namysłowskiego za 2025 r., część VIII", url: "https://bip.namyslow.pl/download/attachment/37042/jablonski-mariusz.pdf?v=1784627994", reading: "208 381,44 zł, umowa o pracę, Widawa Sp. z o.o. w Biestrzykowicach" } },
    ],
  },
  {
    id: "kuwf03W84E2xcP5MfvZO", name: "Michał Modrzejewski", party: "PSL", rz: 7,
    seats: [
      { krs: "0000394569", role: "członek zarządu", start: "2024-08-14", pay: 404440, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe AMW Rewita za 2025 r., dodatkowe informacje, pkt 26 (KRS 0000394569)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000394569-2025-s3", width: 1200, height: 79, reading: "988 384,32 zł wypłacone członkom zarządu w 2025 r.; M. Modrzejewski i M. Rząsowski przez cały rok, prezes A. Sobieraj-Kozakiewicz do 11.06.2025 (KRS); podział według miesięcy: ok. 404 400 zł" } },
    ],
  },
  {
    id: "Mp6hWmPdM6IyJjujIvbt", name: "Paweł Ściubisz", party: "KO",
    seats: [
      { krs: "0000127140", role: "członek zarządu", start: "2024-12-28", pay: 512600, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe CPP „Prema” za 2025 r., informacja dodatkowa, pkt V.3 (KRS 0000127140)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000127140-2025-s13", width: 1200, height: 100, reading: "512 600,04 zł, wynagrodzenie zarządu za 2025 r.; zarząd jednoosobowy przez cały rok (KRS)" } },
    ],
  },
  {
    id: "AnMurCjHbeWcIe34usmK", name: "Piotr Krysiak", party: "Trzecia Droga", rz: 154,
    seats: [
      { krs: "0000162581", role: "członek zarządu", start: "2024-10-09", pay: 122000, basis: "sprawozdanie", evidence: { title: "Jednostkowe sprawozdanie finansowe Energop za 2025 r. (MSSF), nota 33.4 (KRS 0000162581)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000162581-2025-s47", width: 1200, height: 750, reading: "122 tys. zł, krótkoterminowe świadczenia dla zarządu w 2025 r.; zarząd jednoosobowy przez cały rok (nota 1.4)" } },
    ],
  },
  {
    id: "dYDyEJhpEjzpw0EAfYD0", name: "Piotr Smogorzewski", party: "KO",
    seats: [
      { krs: "0000376721", role: "prezes zarządu", start: "2024-11-22", pay: 302359, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe PKS „Polonus” S.A. za 2025 r., informacja dodatkowa, nota 41 (KRS 0000376721)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000376721-2025-s18", width: 1200, height: 445, reading: "604 717,08 zł wypłacone organowi zarządzającemu w 2025 r. (dwie osoby przez cały rok, od 08.11.2024 według sprawozdania), po równo: ok. 302 400 zł; jako prezes zapewne więcej" } },
    ],
  },
  {
    id: "Hx1OgIMyC8NH4NAmr1cM", name: "Przemysław Mikołaj Majewicz", party: "KO", rz: 160,
    seats: [
      { krs: "0000073983", role: "członek zarządu", start: "2024-08-23", pay: 313493, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe ARR „Arleg” S.A. za 2025 r., informacja dodatkowa, pkt 5.4 (KRS 0000073983)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000073983-2025-s13", width: 1200, height: 364, reading: "626 985,78 zł dla członków zarządu w 2025 r. (dwie osoby przez cały rok według KRS), po równo: ok. 313 500 zł; jako członek zarządu zapewne mniej niż prezes" } },
    ],
  },
  {
    id: "ORQjyobLX7vsh9yS7Tb7", name: "Jerzy Adam Woliński", party: "KO",
    seats: [
      { krs: "0000015501", role: "wiceprezes zarządu", start: "2024-05-20", end: "2025-01-21", pay: 0, basis: "sprawozdanie" },
      { krs: "0000445684", role: "prezes zarządu", start: "2025-06-10", end: "2025-12-19", pay: 305182, basis: "widełki", evidence: { title: "Uchwała nr 3/2019 NWZ JSW KOKS z 6.11.2019, s. 1-2", url: "https://www.gov.pl/attachment/6bc92575-f68b-46e5-9280-d2ae4d39061c", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000445684-zarzad", width: 1200, height: 579, reading: "widełki 7-15 x podstawa (prezes zarządu), środek 11 x 4 403,78 zł x 6,3 mies. = 305 182 zł, szacunek" } },
    ],
  },
  {
    id: "Y3dftxu3WXruiZBmE6bU", name: "Łukasz Sadkiewicz", party: "KO",
    seats: [
      { krs: "0000278401", role: "członek zarządu", start: "2024-05-23", pay: 376994, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., część VII", url: "https://bip.malopolska.pl/api/files/4272553", reading: "376 993,85 zł, Kopalnia Soli „Wieliczka”, zarząd od 20.05.2024" } },
    ],
  },
  {
    id: "7vM8oAlsvleRrfzOrIkL", name: "Maciej Rżeński", party: "PSL", rz: 13,
    seats: [
      { krs: "0000080451", role: "członek zarządu", start: "2024-05-29", end: "2025-09-30", pay: 81709, basis: "szacunek" },
    ],
  },
  {
    id: "qhfgTBQtvbt827Kj2ZiN", name: "Michał Szczupaczyński", party: "KO", rz: 194,
    seats: [
      { krs: "0000033744", role: "członek zarządu", start: "2024-11-20", pay: 443856, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe Pomorskiej SSE za 2025 r., informacja dodatkowa, nota 32 (KRS 0000033744)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000033744-2025-s40", width: 1200, height: 227, reading: "1 331 568,85 zł dla organu zarządzającego w 2025 r. (trzy osoby przez cały rok według sprawozdania), po równo: ok. 443 900 zł; jako członek zarządu zapewne mniej niż prezes" } },
    ],
  },
  {
    id: "WscQSdKsVETmsb6xCbdI", name: "Jacek Hynowski", party: "PSL", rz: 125,
    seats: [
      { krs: "0000673893", role: "członek zarządu", start: "2024-10-09", pay: 255337, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.tarnobrzeski.pl/fck_pliki/2026/OM_za_2025/rada/J_Hynowski_za_2025.pdf", page: "https://bip.tarnobrzeski.pl/?c=mdTresc-cmPokaz-262", crop: "oswiadczenie-WscQSdKsVETmsb6xCbdI-2025", width: 1200, height: 374, reading: "dochód w roku ubiegłym 255 336,57 zł; oświadczenie z 29.04.2026, więc za 2025" } },
    ],
  },
  {
    id: "0RuUmKLN7z2j0BldnNi1", name: "Wojciech Krzysztof Huczyński", party: "KO", rz: 119,
    seats: [
      { krs: "0000114136", role: "członek zarządu", start: "2025-04-16", pay: 167133, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe ZC „Bolesławiec” za 2025 r., informacja dodatkowa, tabela 16 (KRS 0000114136)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000114136-2025-s8", width: 1200, height: 237, reading: "401 762,14 zł dla zarządu w 2025 r.; prezes przez cały rok, on w zarządzie od 16.04.2025 (KRS; wcześniej prokurent); podział według miesięcy: ok. 167 100 zł" } },
    ],
  },
  {
    id: "IVfWVloIGqf8jwxAVo1g", name: "Krzysztof Głuc", party: "KO", rz: 114,
    seats: [
      { krs: "0000056964", role: "prokurent", start: "2025-05-08", pay: 245153, basis: "oświadczenie" },
    ],
  },
  {
    id: "iZdiPhVzogMciDRAudr7", name: "Piotr Andrzej Krygier", party: "PSL",
    seats: [
      { krs: "0000041394", role: "prezes zarządu", start: "2024-06-07", pay: 279548, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://mst-lubraniec.rbip.mojregion.info/download/attachment/6438/piotr-krygier.pdf?v=1779447266", page: "https://mst-lubraniec.rbip.mojregion.info/2064/oswiadczenia-majatkowe-zlozone-w-2026-r.html", crop: "oswiadczenie-iZdiPhVzogMciDRAudr7-2025", width: 1200, height: 501 } },
    ],
  },
  {
    id: "PoT0pIpPeWuUcI5QbGeH", name: "Rafał Wardziński", party: "KO",
    seats: [
      { krs: "0000028860", role: "prokurent", start: "2024-09-06", pay: 181390, basis: "szacunek" },
      { krs: "0000171101", role: "rada nadzorcza", start: "2024-09-11", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "9pYPB7hLvcChL8Ta1E3m", name: "Andrzej Adam Kulig", party: "PSL", rz: 198,
    seats: [
      { krs: "0000058058", role: "członek zarządu", start: "2024-07-08", pay: 380266, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe Krakowskiego Parku Technologicznego za 2025 r., nota V.4 (KRS 0000058058)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000058058-2025-s38", width: 1200, height: 211, reading: "1 003 894,32 zł wypłacone zarządowi w 2025 r., minus 242 320,95 zł z oświadczenia K. Jarubasa za 2025 r.; reszta podzielona według miesięcy między niego (prezes przez cały rok) i dwóch wiceprezesów, z których jeden odszedł, a drugi przyszedł 10.07.2025: ok. 380 300 zł" } },
    ],
  },
  {
    id: "PUHTLQ0lDvBy95gP4pz7", name: "Marcin Maciej Bulczak", party: "KO",
    seats: [
      { krs: "0000083121", role: "członek zarządu", start: "2024-10-11", pay: 212343, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., część VII", url: "https://bip.wejherowo.pl/pliki/wejherowo/zalaczniki/14866/m-bulczak-bip.pdf", reading: "212 343,43 zł, Pomorskie Hurtowe Centrum Rolno-Spożywcze S.A., zarząd od 01.10.2024" } },
    ],
  },
  {
    id: "a8sCGsKrCC6OyVDmkOeg", name: "Marzena Słomka", party: "PSL", rz: 128,
    seats: [
      { krs: "0000083121", role: "prezes zarządu", start: "2024-05-17", pay: 332305, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe PHCRS S.A. za 2025 r., informacja dodatkowa (plik DOC), tabela wynagrodzeń (KRS 0000083121)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", reading: "332 304,99 zł dla prezesa zarządu w 2025 r.: 264 216,00 zł wynagrodzenia i 68 088,99 zł nagrody" } },
    ],
  },
  {
    id: "2fuqMS4FqNZnEHLi23Ch", name: "Piotr Marcin Grzybowski", party: "Lewica", rz: 115,
    seats: [
      { krs: "0000100887", role: "prezes zarządu", start: "2024-07-01", pay: 322051, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe RFG S.A. za 2025 r., informacja dodatkowa (KRS 0000100887)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000100887-2025-s10", width: 1200, height: 308, reading: "644 102,16 zł dla zarządu w 2025 r. (dwie osoby przez cały rok według KRS), po równo: ok. 322 100 zł; jako prezes zapewne więcej" } },
    ],
  },
  {
    id: "eejVdjVQze4JjCSHqAfc", name: "Krystian Jarubas", party: "PSL", rz: 199,
    seats: [
      { krs: "0000058058", role: "członek zarządu", start: "2025-01-15", pay: 242321, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe radnego województwa świętokrzyskiego za 2025 r., część VII", url: "https://bip.sejmik.kielce.pl/1305-vii-kadencja-lata-2024-2029/16008-oswiadczenia-majatkowe-radnych-wojewodztwa-swietokrzyskiego-zlozone-za-2025-rok.html", reading: "242 320,95 zł, Krakowski Park Technologiczny, zarząd od 30.12.2024" } },
    ],
  },
  {
    id: "1LGmOVjl4QvQjpqVZuY8", name: "Jarosław Klimas", party: "PSL", rz: 42,
    seats: [
      { krs: "0000871972", role: "wiceprezes zarządu", start: "2024-09-11", pay: 221558, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe Jurajskiego Agro Fresh Park S.A. za 2025 r., informacja dodatkowa, pkt 4 (KRS 0000871972)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000871972-2025-s13", width: 1200, height: 410, reading: "638 025,20 zł dla zarządu w 2025 r., minus kwoty z oświadczeń za 2025 r. R. Nowaka (201 160,58 zł) i M. Karkochy (215 306,54 zł): ok. 221 600 zł" } },
    ],
  },
  {
    id: "fqZYZiqA6pGTrQn9G1NB", name: "Mariusz Rafał Karkocha", party: "KO", rz: 41,
    seats: [
      { krs: "0000871972", role: "wiceprezes zarządu", start: "2024-08-02", pay: 215307, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., część VII", url: "https://powiatmyszkowski-api.bip.net.pl/api/attachments/6576", reading: "215 306,54 zł, Jurajski Agro Fresh Park S.A., od 16.07.2024" } },
    ],
  },
  {
    id: "syxfEKO23bLeS85K8Dm0", name: "Robert Nowak", party: "PSL", rz: 40,
    seats: [
      { krs: "0000871972", role: "prezes zarządu", start: "2024-08-01", pay: 201161, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://www.powiat-czestochowski.4bip.pl/upload/plik,20260609145126,nowak.pdf", page: "https://www.powiat-czestochowski.4bip.pl/index.php?idg=6&id=949&x=20&y=643", crop: "oswiadczenie-syxfEKO23bLeS85K8Dm0-2025", width: 1200, height: 226, reading: "201160,58 zł dochodu w roku ubiegłym, czyli w 2025 (oświadczenie z 22.04.2026), w danych zaokrąglone do 201 161 zł" } },
    ],
  },
  {
    id: "vF3hWNXq2j3OLa6JruHT", name: "Władysław Mańkut", party: "Lewica", rz: 16,
    seats: [
      { krs: "0000015525", role: "rada nadzorcza", start: "2026-06-03", pay: 197500, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Rady Nadzorczej i Zarządu BOŚ za 2025, s. 10", url: "https://bonnier.pl/static/att/emitent/2026-05/20260528_171653_1710500135_Sprawozdanie_z_wynagrodzen_Czlonkow_Rady_Nadzorczej_i_Czlonkow_Zarzadu_Banku_2025.pdf", page: "https://www.bankier.pl/wiadomosc/BOS-SA-Ogloszenie-o-zwolaniu-Zwyczajnego-Walnego-Zgromadzenia-BOS-S-A-na-dzien-24-czerwca-2026-r-oraz-projekty-uchwal-na-ZWZ-9141524.html", crop: "sprawozdanie-bos_2025-s10-mankut", width: 1200, height: 652, reading: "197,5 tys. zł stałe + 0 inne korzyści, wypłacone w 2025 r. = 197 500 zł" } },
    ],
  },
  {
    id: "x6uHWMEk6tE4P86XRwJE", name: "Adam Mazurkiewicz", party: "PSL", rz: 21,
    seats: [
      { krs: "0000036476", role: "wiceprezes zarządu", start: "2024-04-30", pay: 298655, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe PlantiCo za 2025 r., dodatkowe informacje, pkt 4 (KRS 0000036476)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000036476-2025-s16", width: 1200, height: 345, reading: "298 654,68 zł, wiersz „Wiceprezes Zarządu Adam Mazurkiewicz”" } },
    ],
  },
  {
    id: "yLPjF3Y00k9eycet0DYg", name: "Anetta Maria Sałacka", party: "KO", rz: 37,
    seats: [
      { krs: "0000134644", role: "prezes zarządu", start: "2024-07-08", pay: 207667, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe SK Prudnik za 2025 r., informacja dodatkowa, pkt 4.2 (KRS 0000134644)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000134644-2025-s12", width: 1200, height: 406, reading: "415 333,23 zł dla członków zarządu w 2025 r. (dwie osoby przez cały rok według KRS), po równo: ok. 207 700 zł; jako prezes zapewne więcej" } },
    ],
  },
  {
    id: "MGDcXlKcgTGhIV6eMbDY", name: "Marcin Roman Majewski", party: "PSL", rz: 26,
    seats: [
      { krs: "0000050916", role: "prezes zarządu", start: "2024-08-22", pay: 249348, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe OHZ Dębołęka za 2025 r., informacja dodatkowa (plik DOCX), wynagrodzenia roczne członków zarządu (KRS 0000050916)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", reading: "249 347,51 zł brutto (oraz 4 424,94 zł zasiłku chorobowego) dla prezesa M. Majewskiego, w jednej kwocie z wynagrodzeniem uzupełniającym byłego prezesa L. Przybylskiego; rezerwę na roszczenie tego ostatniego rozwiązano w 2025 r. bez wypłaty" } },
    ],
  },
  {
    id: "Ori0iEJTit0Nzd6k702E", name: "Marek Aleksander Błaszczak", party: "PSL", rz: 25,
    seats: [
      { krs: "0000045979", role: "prezes zarządu", start: "2024-06-04", pay: 211381, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe SK „Krasne” za 2025 r., informacja dodatkowa, pkt 4 (KRS 0000045979)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000045979-2025-s12", width: 1200, height: 501, reading: "211 381,44 zł, wynagrodzenia zarządzających (koszty) w 2025 r.; zarząd jednoosobowy przez cały rok (KRS)" } },
    ],
  },
  {
    id: "dH8c1fqeWatPLpblKm9f", name: "Marek Ireneusz Lorych", party: "PSL",
    seats: [
      { krs: "0000148087", role: "prezes zarządu", start: "2024-10-23", pay: 285027, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe PR Długie Stare za 2025 r., informacja dodatkowa, pkt 4 (KRS 0000148087)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000148087-2025-s21", width: 1200, height: 369, reading: "519 296,14 zł dla zarządu w 2025 r.; on prezes przez cały rok, G. Martyn wiceprezes od 07.03.2025 (według sprawozdania); podział według miesięcy: ok. 285 000 zł; jako prezes zapewne więcej" } },
    ],
  },
  {
    id: "e1ePXwiqZPLd9c1sgMmI", name: "Ryszard Józef Mićko", party: "PSL", rz: 29,
    seats: [
      { krs: "0000063875", role: "prezes zarządu", start: "2024-07-04", pay: 289302, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe OHZ Lubiana za 2025 r., informacja dodatkowa, pkt 16 (KRS 0000063875)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000063875-2025-s22", width: 971, height: 489, reading: "508,58 tys. zł dla zarządu w 2025 r., w tym 56 000 zł wynagrodzenia uzupełniającego byłej prezes i byłego wiceprezesa; resztę podzielono według miesięcy z wiceprezesem, który odszedł 25.07.2025 (KRS): ok. 289 300 zł" } },
    ],
  },
  {
    id: "tdbsIHa42dh9FwjOqhbJ", name: "Wacław Dziendziel", party: "PSL",
    seats: [
      { krs: "0000142644", role: "prezes zarządu", start: "2024-09-05", end: "2026-09-25", pay: 233228, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe OHZ „Przerzeczyn Zdrój” za 2025 r., dodatkowe informacje, pkt 4 (KRS 0000142644)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000142644-2025-s14", width: 1200, height: 173, reading: "233 228,23 zł, wiersz „Prezes Zarządu”; prezes przez cały 2025 r. (KRS)" } },
    ],
  },
  {
    id: "D1xY8tp3WnMX9ZGyKACF", name: "Witold Kwapiński", party: "Trzecia Droga", rz: 17,
    seats: [
      { krs: "0000014381", role: "wiceprezes zarządu", start: "2024-05-02", pay: 212042, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe OHZZ Chodeczek za 2025 r., nota 25 (skan, s. 15-16) (KRS 0000014381)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000014381-2025-s15", width: 1200, height: 379, reading: "212 042,00 zł: 123 874,07 zł jako prezes zarządu 1.01-1.08.2025 i 88 167,93 zł jako wiceprezes 1.08-31.12.2025" } },
    ],
  },
  {
    id: "Ye9JZgActQHSp0O2E4tm", name: "Wojciech Wojtowicz", party: "KO",
    seats: [
      { krs: "0000035770", role: "prezes zarządu", start: "2024-08-12", end: "2025-08-20", pay: 238362, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe Chemobudowa-Kraków S.A. za 2025 r., informacja dodatkowa, nota 5.4 (KRS 0000035770)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000035770-2025-s35", width: 1200, height: 113, reading: "1 231 942,75 zł wypłacone członkom zarządu w 2025 r.; on prezes do 15.07.2025, dwóch wiceprezesów przez cały rok, nowy prezes od 06.10.2025 (nota 12 sprawozdania); podział według dni: ok. 238 400 zł" } },
    ],
  },
  {
    id: "eBtsWcOlXzcq383eHBM7", name: "Krzysztof Sylwester Szafraniec", party: "KO", rz: 158,
    seats: [
      { krs: "0000445684", role: "prokurent", start: "2025-01-10", pay: 176855, basis: "szacunek" },
    ],
  },
  {
    id: "YkiSSHdUtdEJ9wyJ22UM", name: "Antoni Józef Sołtys", party: "PSL", rz: 202,
    seats: [
      { krs: "0000066104", role: "członek zarządu", start: "2024-07-24", pay: 354695, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe Kostrzyńsko-Słubickiej SSE S.A. za 2025 r., informacja dodatkowa, pkt 5.4 (KRS 0000066104)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000066104-2025-s15", width: 1200, height: 500, reading: "stałe wynagrodzenie członka zarządu 5,5 × 4 403,78 zł × 12 mies. = 290 649,48 zł (krotności podane w informacji dodatkowej) oraz część wynagrodzenia zmiennego za 2024 r. (449 259,04 zł dla zarządu, wypłacone w 2025 r.) w proporcji do stałego wynagrodzenia z 2024 r.: ok. 64 000 zł; razem ok. 354 700 zł" } },
    ],
  },
  {
    id: "PCzw3ion04Jbn5i9podT", name: "Tomasz Pisarek", party: "KO", rz: 201,
    seats: [
      { krs: "0000066104", role: "członek zarządu", start: "2024-07-24", pay: 386940, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe Kostrzyńsko-Słubickiej SSE S.A. za 2025 r., informacja dodatkowa, pkt 5.4 (KRS 0000066104)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000066104-2025-s15", width: 1200, height: 500, reading: "stałe wynagrodzenie prezesa 6 × 4 403,78 zł × 12 mies. = 317 072,16 zł (krotności podane w informacji dodatkowej) oraz część wynagrodzenia zmiennego za 2024 r. (449 259,04 zł dla zarządu, wypłacone w 2025 r.) w proporcji do stałego wynagrodzenia z 2024 r.: ok. 69 900 zł; razem ok. 386 900 zł" } },
    ],
  },
  {
    id: "cmbe3qs4r7ylSVd1v1Hz", name: "Bolesław Ratajczak", party: "PSL", rz: 35,
    seats: [
      { krs: "0000085336", role: "wiceprezes zarządu", start: "2025-02-27", pay: 184959, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe SK „Racot” za 2025 r., informacja dodatkowa, pkt 4 (s. 20) (KRS 0000085336)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000085336-2025-s20", width: 1200, height: 362, reading: "184 958,76 zł, jedna z trzech nienazwanych pozycji „Zarządzający” (231 381,44, 184 958,76 i 20 000,00 zł); pasuje do wiceprezesa w zarządzie od 27.02.2025 obok prezesa przez cały rok (KRS)" } },
    ],
  },
  {
    id: "dycNVusqrylw7jZsRuR2", name: "Anna Naszkiewicz", party: "KO", rz: 195,
    seats: [
      { krs: "0000044260", role: "członek zarządu", start: "2024-06-19", pay: 155536, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., część VII", url: "https://bip.podlaskie.eu/wojewodztwo/oswiadczenia/oswiadczenia_majatkowe_od_2009/oswiadczenie-majatkowe-anna-naszkiewicz-19.html", reading: "155 536,08 zł, Suwalska SSE, zarząd od 04.2024" } },
    ],
  },
  {
    id: "JsEY4MDPSKvd3fu1rkCo", name: "Arkadiusz Andrzej Dybiec", party: "KO", rz: 210,
    seats: [
      { krs: "0000072790", role: "członek zarządu", start: "2024-06-07", pay: 266374, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe SSE Małej Przedsiębiorczości S.A. za 2025 r., informacja dodatkowa, pkt 5d (KRS 0000072790)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000072790-2025-s11", width: 1200, height: 468, reading: "532 748,70 zł wypłacone członkom zarządu w 2025 r. (dwie osoby przez cały rok według KRS, z wynagrodzeniem zmiennym za 2024 r.), po równo: ok. 266 400 zł; jako prezes zapewne więcej" } },
    ],
  },
  {
    id: "FNEwkqmiT6iJkenN5FCO", name: "Arkadiusz Dąbrowski", party: "PSL", rz: 143,
    seats: [
      { krs: "0000086641", role: "członek zarządu", start: "2024-08-23", pay: 275451, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe ZRRT S.A. za 2025 r., informacja dodatkowa, pkt 4 (KRS 0000086641)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000086641-2025-s12", width: 1200, height: 454, reading: "609 469,51 zł należne członkom zarządu za 2025 r.; prezes przez cały rok, on do 28.10.2025 (KRS); podział według miesięcy: ok. 275 500 zł" } },
    ],
  },
  {
    id: "Mklmd7RyqWUHPSUuCB28", name: "Bartosz Hejmej", party: "KO", rz: 192,
    seats: [
      { krs: "0000033018", role: "wiceprezes zarządu", start: "2024-09-11", pay: 418121, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe Legnickiej SSE S.A. za 2025 r., informacja dodatkowa (plik DOCX) (KRS 0000033018)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", reading: "836 241,79 zł wypłacone w 2025 r. członkom zarządu (dwie osoby przez cały rok według KRS), po równo: ok. 418 100 zł; jako wiceprezes zapewne mniej" } },
    ],
  },
  {
    id: "L2jWzsO9Ot9O3XPYe486", name: "Cezary Cieślukowski", party: "KO",
    seats: [
      { krs: "0000044260", role: "prezes zarządu", start: "2024-06-19", end: "2026-10-12", pay: 277411, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., część VIII", url: "https://bip.podlaskie.eu/wojewodztwo/oswiadczenia/oswiadczenia_majatkowe_od_2009/oswiadczenie-majatkowe-cezary-cieslukowski-21.html", reading: "277 411,09 zł, „działalność wykonywana osobiście”, bez nazwy płatnika; według KRS jedyna jego funkcja w zarządzie w 2025 r. to prezes Suwalskiej SSE" } },
    ],
  },
  {
    id: "RGAYeSqdMeblXxeEAPTo", name: "Kajetan Bator", party: "KO", rz: 191,
    seats: [
      { krs: "0000033018", role: "członek zarządu", start: "2024-09-11", pay: 418121, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe Legnickiej SSE S.A. za 2025 r., informacja dodatkowa (plik DOCX) (KRS 0000033018)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", reading: "836 241,79 zł wypłacone w 2025 r. członkom zarządu (dwie osoby przez cały rok według KRS), po równo: ok. 418 100 zł; jako prezes zapewne więcej" } },
    ],
  },
  {
    id: "qC5kcBprFv4XAhVAP8zk", name: "Krzysztof Andrzej Zięba", party: "KO", rz: 124,
    seats: [
      { krs: "0000478929", role: "prezes zarządu", start: "2024-06-06", pay: 243075, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe Kopalni Soli Bochnia za 2025 r., dodatkowe informacje, pkt 4 (KRS 0000478929)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000478929-2025-s15", width: 1200, height: 479, reading: "243 075,00 zł, wynagrodzenie zarządu od 1.01 do 31.12.2025; zarząd jednoosobowy przez cały rok (KRS)" } },
    ],
  },
  {
    id: "rnqmmfa5yX3ORkV3tlk8", name: "Krzysztof Ferensztajn", party: "PSL", rz: 141,
    seats: [
      { krs: "0000025769", role: "członek zarządu", start: "2024-07-10", pay: 282472, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe RSRH S.A. za 2025 r., informacja dodatkowa, s. 11 (skan) (KRS 0000025769)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000025769-2025-s11", width: 1200, height: 442, reading: "282 472,17 zł wypłacone zarządowi w 2025 r.; zarząd jednoosobowy przez cały rok (KRS)" } },
    ],
  },
  {
    id: "FfUH9dKQqYq4cyEjQeAU", name: "Krzysztof Urbaś", party: "PSL", rz: 133,
    seats: [
      { krs: "0000047934", role: "członek zarządu", start: "2024-06-24", pay: 241978, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe Lubelskiego Rynku Hurtowego S.A. za 2025 r., noty (KRS 0000047934)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000047934-2025-s12", width: 1200, height: 266, reading: "483 955,55 zł wynagrodzenia członków zarządu w 2025 r. (dwie osoby przez cały rok według KRS), po równo: ok. 242 000 zł; jako prezes zapewne więcej" } },
    ],
  },
  {
    id: "ccXYLPX7XuCQXpgufyaD", name: "Patryk Wroński", party: "KO", rz: 136,
    seats: [
      { krs: "0000099256", role: "członek zarządu", start: "2024-06-18", pay: 349262, basis: "sprawozdanie" },
    ],
  },
  {
    id: "kHqthTAbHld3PJhlQ7Cf", name: "Bartłomiej Babuśka", party: "KO", rz: 164,
    seats: [
      { krs: "0000037957", role: "członek zarządu", start: "2025-09-26", end: "2026-06-10", pay: 155013, basis: "widełki", evidence: { title: "Uchwała nr 1 NWZ Agencji Rozwoju Przemysłu z 9.03.2023, s. 2-3", url: "https://www.gov.pl/attachment/6b9fce02-3819-4f06-ace8-cc3a7a83987b", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000037957-zarzad", width: 1200, height: 810, reading: "widełki 7-15 x podstawa wymiaru, środek 11 x 4 403,78 zł (podstawa zamrożona w 2025) x 3,2 mies. (26.09-31.12.2025) = 155 013 zł, szacunek" } },
    ],
  },
  {
    id: "YuVP0HMor3su0N5LAg8B", name: "Cezary Gabryjączyk", party: "PSL", rz: 123,
    seats: [
      { krs: "0000326587", role: "prezes zarządu", start: "2025-01-16", pay: 151930, basis: "widełki", evidence: { title: "Uchwała nr 5 ZZW Zakładów Artykułów Technicznych „ARTECH” z 18.06.2019, s. 1-2", url: "https://www.gov.pl/attachment/36fa302b-94c3-4808-b0c4-f316ca42e380", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000326587-zarzad", width: 1200, height: 895, reading: "widełki 2-4 x podstawa, środek 3 x 4 403,78 zł x 11,5 mies. (od 16.01.2025) = 151 930 zł, szacunek" } },
    ],
  },
  {
    id: "BedHNSmqX2P7rE6bJjYe", name: "Edyta Monika Lipniowiecka", party: "Polska 2050", rz: 85,
    seats: [
      { krs: "0000980496", role: "prokurent", start: "2025-04-01", pay: 150744, basis: "oświadczenie" },
    ],
  },
  {
    id: "HrZUq7l6ynSBgfdFdBTL", name: "Grzegorz Piotr Martyn", party: "Trzecia Droga", rz: 39,
    seats: [
      { krs: "0000148087", role: "członek zarządu", start: "2025-03-28", pay: 234269, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe PR Długie Stare za 2025 r., informacja dodatkowa, pkt 4 (KRS 0000148087)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000148087-2025-s21", width: 1200, height: 369, reading: "519 296,14 zł dla zarządu w 2025 r.; prezes M. Lorych przez cały rok, on wiceprezes od 07.03.2025 (według sprawozdania); podział według miesięcy: ok. 234 300 zł" } },
    ],
  },
  {
    id: "HxM62xhVIYXA4Qhlugm7", name: "Artur Mariusz Choma", party: "Polska 2050", rz: 95,
    seats: [
      { krs: "0001076629", role: "prezes zarządu", start: "2024-07-02", pay: 137931, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://spleczna.bip.e-zeto.eu/bip/79_spleczna/fckeditor/file/Oswiadczenia%20majatkowe/2026/Radni//Artur%20Choma.PDF", page: "https://spleczna.bip.e-zeto.eu/index.php?type=4&name=bt29&func=selectsite&value%5B0%5D=127801", crop: "oswiadczenie-HxM62xhVIYXA4Qhlugm7-2025", width: 1200, height: 257, reading: "137 931,24 zł, dochód z zasiadania w zarządzie w roku ubiegłym, czyli w 2025" } },
    ],
  },
  {
    id: "zlxaigIAtFhOeLFfg6dm", name: "Dobrosława Frączek", party: "Trzecia Droga", rz: 107,
    seats: [
      { krs: "0001137970", role: "prezes zarządu", start: "2024-11-14", pay: 206123, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe SIM KZN Pomorze Gdańskie za 2025 r., informacja dodatkowa, pkt 5.4 (KRS 0001137970)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0001137970-2025-s7", width: 1200, height: 271, reading: "206 123,40 zł, wynagrodzenie zarządu spółki w 2025 r.; zarząd jednoosobowy przez cały rok (KRS)" } },
    ],
  },
  {
    id: "sa1cnnww69L9C7fmIsEb", name: "Grzegorz Adam Sawicki", party: "PSL",
    seats: [
      { krs: "0000981070", role: "prezes zarządu", start: "2024-11-13", end: "2026-08-20", pay: 184959, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe SIM Opolskie za 2025 r., informacja dodatkowa, nota 44 (skan, s. 13) (KRS 0000981070)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000981070-2025-s13", width: 1200, height: 223, reading: "184 958,76 zł dla organu zarządzającego w 2025 r.; jedyny członek zarządu w 2025 r. (KRS: delegowany z rady nadzorczej, potem prezes)" } },
    ],
  },
  {
    id: "ZM3o7JUvJP3Wa9Qn9Bgr", name: "Józef Korpak", party: "KO", rz: 77,
    seats: [
      { krs: "0000982366", role: "prezes zarządu", start: "2024-06-18", pay: 136077, basis: "szacunek" },
    ],
  },
  {
    id: "WlpGc5OSbwl5NQH5PHTQ", name: "Mariusz Wilk", party: "Polska 2050", rz: 83,
    seats: [
      { krs: "0000980496", role: "prezes zarządu", start: "2024-12-03", pay: 187797, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., część VII", url: "https://spswidnik.bip.lubelskie.pl/upload/pliki/0mariusz_wilk.pdf", reading: "187 797,00 zł, SIM Lubelskie, prezes zarządu od 19.11.2024" } },
    ],
  },
  {
    id: "tOSIMZsFSesy7ew71fqc", name: "Agata Binkowska", party: "PSL",
    seats: [
      { krs: "0000070790", role: "prezes zarządu", start: "2024-04-19", end: "2025-10-13", pay: 124187, basis: "widełki", evidence: { title: "Uchwała nr 1/08/2019 NWZ Specjalnej Strefy Ekonomicznej „Starachowice” z 14.08.2019", url: "https://www.gov.pl/attachment/2ec9cbea-c870-4e27-a4bf-bc4c33c2405e", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000070790-zarzad", width: 1200, height: 891, reading: "widełki 2-4 x podstawa, środek 3 x 4 403,78 zł x 9,4 mies. = 124 187 zł, szacunek" } },
    ],
  },
  {
    id: "hrlHSHUnLe5STZ5SVniX", name: "Witold Olszewski", party: "PSL",
    seats: [
      { krs: "0000084678", role: "rada nadzorcza", start: "2024-03-01", pay: 84553, basis: "uchwała", evidence: { title: "Uchwała nr 17 NWZ Krajowej Spółki Cukrowej (dziś Krajowa Grupa Spożywcza) z 18.10.2019, s. 4-5", url: "https://www.gov.pl/attachment/77a92e74-404d-4abb-a51b-6b1b7b63857e", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000084678-rn-przewodniczacy", width: 1200, height: 1445, reading: "1,6 x 4 403,78 zł x 12 mies. = 84 553 zł (przewodniczący)" } },
      { krs: "0000394569", role: "rada nadzorcza", start: "2024-08-14", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "lZyDiu05O8N3oxgLW7Gz", name: "Grzegorz Nowosielski", party: "Polska 2050", rz: 74,
    seats: [
      { krs: "0000969709", role: "prezes zarządu", start: "2024-10-07", pay: 119471, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII, s. 3-4", url: "https://bip.powiat-wyszkowski.pl/pliki/2026/oswadczenia/czerwiec/radni/Grzegorz%20Nowosielski-1.pdf", page: "https://bip.powiat-wyszkowski.pl/index.php?cmd=zawartosc&opt=pokaz&id=17653", crop: "oswiadczenie-lZyDiu05O8N3oxgLW7Gz-2025", width: 1200, height: 753, reading: "119 471,22 zł netto w wierszu SIM Mińsk Mazowiecki pod pytaniem o dochód z tego tytułu w roku ubiegłym, czyli 2025 (oświadczenie za 2025 z 31.03.2026)" } },
    ],
  },
  {
    id: "4wPGvlIggFHHvdKwEJLd", name: "Kazimierz Karolczak", party: "Lewica",
    seats: [
      { krs: "0000037568", role: "rada nadzorcza", start: "2024-10-15", end: "2025-11-06", pay: 85345, basis: "uchwała", evidence: { title: "Uchwała nr 58/2021 NWZ PKP Polskich Linii Kolejowych z 29.09.2021", url: "https://www.gov.pl/attachment/300085de-8a8b-43bc-8a90-0c7165e31a2f", page: "https://www.gov.pl/web/infrastruktura/uchwaly-wzzw-w-sprawie-zasad-ksztaltowania-wynagrodzen-czlonkow-organow-spolek", crop: "uchwala-0000037568-rn", width: 1200, height: 749, reading: "1,9 x podstawa 4 403,78 zł (zamrożona w 2025) x 10,2 mies. = 85 345 zł" } },
      { krs: "0000009831", role: "rada nadzorcza", start: "2025-10-30", end: "2026-05-26", pay: 28130, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej PZU za 2025, s. 10", url: "https://www.pzu.pl/_fileserver/item/1577592", page: "https://www.pzu.pl/relacje-inwestorskie/o-grupie/lad-korporacyjny", crop: "sprawozdanie-pzu_2025-s10-karolczak", width: 1200, height: 320, reading: "28,13 tys. zł w kolumnie Suma wynagrodzeń (tabela podaje kwoty w tys. zł) = 28 130 zł" } },
      { krs: "0000009831", role: "członek zarządu", start: "2026-05-26", pay: 0, basis: "sprawozdanie" },
    ],
  },
  {
    id: "7G8OztIWuHb7ki3M6TDq", name: "Andrzej Rzońca", party: "KO",
    seats: [
      { krs: "0000059307", role: "rada nadzorcza", start: "2024-02-13", pay: 113030, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej PGE za 2025, s. 9", url: "https://www.gkpge.pl/content/download/5a130841d468927831877d1ea9e8608e/file/10.-sprawozdanie-o-wynagrodzeniach-zarzadu-i-rn-2025-pl.pdf?inLanguage=pol-PL&version=2&contentId=257207", page: "https://www.gkpge.pl/dla-inwestorow/lad-korporacyjny/polityka-wynagrodzen", crop: "sprawozdanie-pge_2025-s9-rzonca", width: 1200, height: 385, reading: "113 030,38 zł, kolumna RAZEM, okres 2025.01.01 - 2025.12.31" } },
    ],
  },
  {
    id: "9HHSdKYdDJ8fJuuoeW68", name: "Rafał Jan Wilczek", party: "PSL", rz: 53,
    seats: [
      { krs: "0000928790", role: "członek zarządu", start: "2025-09-30", pay: 101532, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.warmia.mazury.pl/upload/files/oswiadczenia/zlozone_2026/Wilczek_Rafał_oświadczenie_ZA_2025.pdf", page: "https://bip.warmia.mazury.pl/4127/oswiadczenia-majatkowe-zlozone-w-2026-roku.html", crop: "oswiadczenie-9HHSdKYdDJ8fJuuoeW68-2025", width: 1200, height: 262, reading: "pozycja 1 z trzech: 101531,71 zł za zarząd od 07.07.2025. Zarząd to SIM KZN-Północ, spółka nr 1 na liście i spółka, w której zarządzie jest według KRS; pozycja 2 (4782,31 zł) to wcześniejsza rada nadzorcza tej samej spółki, pozycja 3 (9264 zł) rada nadzorcza EKO PASYM" } },
    ],
  },
  {
    id: "p1HPFg4Y63DNYZOeJFtz", name: "Witold Heronim Stępień", party: "KO", rz: 168,
    seats: [
      { krs: "0000037568", role: "rada nadzorcza", start: "2024-05-09", pay: 100406, basis: "uchwała", evidence: { title: "Uchwała nr 58/2021 NWZ PKP Polskich Linii Kolejowych z 29.09.2021", url: "https://www.gov.pl/attachment/300085de-8a8b-43bc-8a90-0c7165e31a2f", page: "https://www.gov.pl/web/infrastruktura/uchwaly-wzzw-w-sprawie-zasad-ksztaltowania-wynagrodzen-czlonkow-organow-spolek", crop: "uchwala-0000037568-rn", width: 1200, height: 749, reading: "1,9 x podstawa 4 403,78 zł (zamrożona w 2025) x 12 mies. = 100 406 zł" } },
    ],
  },
  {
    id: "mVL3ixG7rNLIuHGutREJ", name: "Mirosław Nowak", party: "KO", rz: 92,
    seats: [
      { krs: "0001065303", role: "członek zarządu", start: "2025-05-27", pay: 176302, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe SIM KZN Ziemi Podkarpackiej za 2025 r., informacja dodatkowa (plik DOCX), pkt 4 (KRS 0001065303)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", reading: "293 837,19 zł dla organu zarządzającego w 2025 r.; prezes do 27.05.2025, on od tego dnia jako członek rady nadzorczej delegowany do pełnienia funkcji prezesa (KRS); podział według miesięcy: ok. 176 300 zł" } },
    ],
  },
  {
    id: "UK02PgkThPlJfk3MeJKs", name: "Rafał Ryszczuk", party: "Polska 2050", rz: 87,
    seats: [
      { krs: "0001094511", role: "prezes zarządu", start: "2025-06-03", pay: 79378, basis: "szacunek" },
    ],
  },
  {
    id: "8o1yyKH4kXOjtXMHsyvN", name: "Andrzej Ogłodziński", party: "PSL", rz: 174,
    seats: [
      { krs: "0000033768", role: "rada nadzorcza", start: "2024-02-09", pay: 79268, basis: "uchwała", evidence: { title: "Uchwała nr 4/2022 NWZ Zarządu Morskich Portów Szczecin i Świnoujście z 10.05.2022, s. 1 i 3", url: "https://www.gov.pl/attachment/dc95f102-72ee-47fe-b458-dca908a7223e", page: "https://www.gov.pl/web/infrastruktura/uchwaly-wzzw-w-sprawie-zasad-ksztaltowania-wynagrodzen-czlonkow-organow-spolek", crop: "uchwala-0000033768-rn", width: 1200, height: 1367, reading: "1,50 x 4 403,78 zł (podstawa wymiaru w 2025) x 12 mies. = 79 268 zł" } },
    ],
  },
  {
    id: "iZvQd9dG8ZOo1AkJPxxj", name: "Dorian Piotr Masłowski", party: "PSL", rz: 177,
    seats: [
      { krs: "0000040398", role: "rada nadzorcza", start: "2024-02-09", pay: 79268, basis: "uchwała", evidence: { title: "Uchwała nr 7/2022 NWZ Zarządu Morskiego Portu Gdańsk z 27.04.2022", url: "https://www.gov.pl/attachment/5f8484d8-efb9-4c38-855c-67372026718a", page: "https://www.gov.pl/web/infrastruktura/uchwaly-wzzw-w-sprawie-zasad-ksztaltowania-wynagrodzen-czlonkow-organow-spolek", crop: "uchwala-0000040398-rn", width: 1200, height: 1454, reading: "1,5 x 4 403,78 zł x 12 mies. = 79 268 zł" } },
    ],
  },
  {
    id: "3jRGU1AC8jAzaVWLSwZy", name: "Konrad Grzejszczak", party: "PSL",
    seats: [
      { krs: "0000082699", role: "rada nadzorcza", start: "2024-10-11", pay: 79268, basis: "uchwała", evidence: { title: "Uchwała nr 4 NWZ Zarządu Morskiego Portu Gdynia z 09.05.2022, s. 1-2", url: "https://www.gov.pl/attachment/c12312e5-378f-440e-ba98-6172e0a2faf3", page: "https://www.gov.pl/web/infrastruktura/uchwaly-wzzw-w-sprawie-zasad-ksztaltowania-wynagrodzen-czlonkow-organow-spolek", crop: "uchwala-0000082699-rn", width: 1200, height: 969, reading: "1,50 x 4 403,78 zł x 12 mies. = 79 268 zł (lit. b, pozostali członkowie rady)" } },
    ],
  },
  {
    id: "NgZY4ThT4kxIftqLGY1F", name: "Krzysztof Wrona", party: "PSL",
    seats: [
      { krs: "0000072093", role: "rada nadzorcza", start: "2024-03-11", pay: 79268, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej JSW za 2025, s. 22", url: "https://www.jsw.pl/fileadmin/user_files_ri/raporty-biezace/pl/2026/ZWZ_2/2_Sprawozdanie_o_wynagrodzeniach.pdf", page: "https://www.jsw.pl/relacje-inwestorskie/lad-korporacyjny/dokumenty-spolki", crop: "sprawozdanie-jsw_2025-s22-wrona", width: 1200, height: 274, reading: "79 268,04 zł, kolumna Łączne wynagrodzenie (2+3), Tabela 18, okres 01.01.2025-31.12.2025" } },
    ],
  },
  {
    id: "2BpkJ29pZyJ3wRu0ProF", name: "Marek Andrzej Rutka", party: "Lewica", rz: 178,
    seats: [
      { krs: "0000082699", role: "rada nadzorcza", start: "2024-10-11", pay: 79268, basis: "uchwała", evidence: { title: "Uchwała nr 4 NWZ Zarządu Morskiego Portu Gdynia z 09.05.2022, s. 1-2", url: "https://www.gov.pl/attachment/c12312e5-378f-440e-ba98-6172e0a2faf3", page: "https://www.gov.pl/web/infrastruktura/uchwaly-wzzw-w-sprawie-zasad-ksztaltowania-wynagrodzen-czlonkow-organow-spolek", crop: "uchwala-0000082699-rn", width: 1200, height: 969, reading: "1,50 x 4 403,78 zł x 12 mies. = 79 268 zł (lit. b, pozostali członkowie rady)" } },
    ],
  },
  {
    id: "Aki2regk1W2fpHKPof6O", name: "Mariusz Mieczysław Mandat", party: "PSL", rz: 163,
    seats: [
      { krs: "0000228587", role: "rada nadzorcza", start: "2024-03-06", pay: 79268, basis: "uchwała", evidence: { title: "Uchwała nr 2 NWZ Tauron Wydobycie (dziś Południowy Koncern Węglowy) z 17.03.2023", url: "https://www.gov.pl/attachment/c7607a21-16fc-4b39-9d65-8c3deadd3815", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000228587-rn", width: 1200, height: 988, reading: "1,5 x podstawa wymiaru 4 403,78 zł (2025) x 12 mies. = 79 268 zł" } },
    ],
  },
  {
    id: "ZQKF8ZyEazcq8qaUFome", name: "Michał Gniatkowski", party: "Polska 2050",
    seats: [
      { krs: "0000012483", role: "rada nadzorcza", start: "2024-03-18", end: "2026-07-06", pay: 79268, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej Enea za 2025, s. 8", url: "https://cdn-netpr.pl/file/mediakit/3019629/96/sprawozdanie_o_wynagrodzeniach.pdf", page: "https://ir.enea.pl/lad-korporacyjny", crop: "sprawozdanie-enea_2025-s8-gniatkowski", width: 1200, height: 576, reading: "79.268 = 79 268 zł (kropka oddziela tysiące), kolumna Wynagrodzenie [zł], Tabela nr 5" } },
    ],
  },
  {
    id: "qTDqhLHN8hEhTllqakMB", name: "Wiesław Byczkowski", party: "KO",
    seats: [
      { krs: "0000082699", role: "rada nadzorcza", start: "2024-09-06", end: "2026-07-31", pay: 79268, basis: "uchwała", evidence: { title: "Uchwała nr 4 NWZ Zarządu Morskiego Portu Gdynia z 09.05.2022, s. 1-2", url: "https://www.gov.pl/attachment/c12312e5-378f-440e-ba98-6172e0a2faf3", page: "https://www.gov.pl/web/infrastruktura/uchwaly-wzzw-w-sprawie-zasad-ksztaltowania-wynagrodzen-czlonkow-organow-spolek", crop: "uchwala-0000082699-rn", width: 1200, height: 969, reading: "1,50 x 4 403,78 zł x 12 mies. = 79 268 zł (lit. b, pozostali członkowie rady)" } },
    ],
  },
  {
    id: "WyyvAm2XUwWk4NyfmgN8", name: "Zbigniew Szymczak", party: "Lewica",
    seats: [
      { krs: "0000012483", role: "rada nadzorcza", start: "2024-03-18", end: "2026-07-06", pay: 79268, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej Enea za 2025, s. 8", url: "https://cdn-netpr.pl/file/mediakit/3019629/96/sprawozdanie_o_wynagrodzeniach.pdf", page: "https://ir.enea.pl/lad-korporacyjny", crop: "sprawozdanie-enea_2025-s8-szymczak", width: 1200, height: 535, reading: "79.268 = 79 268 zł (kropka oddziela tysiące), kolumna Wynagrodzenie [zł], Tabela nr 5" } },
    ],
  },
  {
    id: "14OJaGsU2AnplLwktoe7", name: "Łukasz Kadłubowski", party: "KO", rz: 175,
    seats: [
      { krs: "0000033768", role: "rada nadzorcza", start: "2024-07-16", pay: 79268, basis: "uchwała", evidence: { title: "Uchwała nr 4/2022 NWZ Zarządu Morskich Portów Szczecin i Świnoujście z 10.05.2022, s. 1 i 3", url: "https://www.gov.pl/attachment/dc95f102-72ee-47fe-b458-dca908a7223e", page: "https://www.gov.pl/web/infrastruktura/uchwaly-wzzw-w-sprawie-zasad-ksztaltowania-wynagrodzen-czlonkow-organow-spolek", crop: "uchwala-0000033768-rn", width: 1200, height: 1367, reading: "1,50 x 4 403,78 zł (podstawa wymiaru w 2025) x 12 mies. = 79 268 zł" } },
    ],
  },
  {
    id: "iNHTe4igv4DKUvBgBGZY", name: "Rafał Paweł Ryplewicz", party: "KO", rz: 152,
    seats: [
      { krs: "0000144861", role: "prezes zarządu", start: "2025-09-10", pay: 74400, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.slaskie.pl/resource/242759/O%25C5%259Bwiadczenie+maj%25C4%2585tkowe+za+2025+rok_Rafa%25C5%2582+Ryplewicz.pdf", page: "https://bip.slaskie.pl/sejmik_wojewodztwa/oswiadczenia_majatkowe/oswiadczenie-majatkowe-rafal-ryplewicz-2.html", crop: "oswiadczenie-iNHTe4igv4DKUvBgBGZY-2025", width: 1200, height: 437, reading: "pozycja 1) to Beskidzki Hurt Towarowy S.A., Prezes Zarządu od 21.08.2025: 74 399,97 zł w roku ubiegłym, czyli w 2025 = 74 400 zł" } },
    ],
  },
  {
    id: "ssI3kOIG37oKY1L9KtcP", name: "Rafał Henryk Rudka", party: "PSL",
    seats: [
      { krs: "0000222666", role: "rada nadzorcza", start: "2025-01-08", pay: 73712, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.malopolska.pl/api/files/4196212", page: "https://bip.malopolska.pl/spbochnia,a,2484635,rudka-rafal.html", crop: "oswiadczenie-ssI3kOIG37oKY1L9KtcP-2025", width: 1200, height: 183, reading: "73 711,91 zł dochodu w roku ubiegłym, czyli w 2025 (oświadczenie wg stanu na 31.12.2025); po zaokrągleniu 73 712 zł" } },
    ],
  },
  {
    id: "mChWl9kQLf5qLFPO2Cdj", name: "Bartosz Wiśniakowski", party: "KO", rz: 216,
    seats: [
      { krs: "0000062594", role: "rada nadzorcza", start: "2025-03-21", pay: 81206, basis: "uchwała", evidence: { title: "Uchwała nr 2 NWZ Polskiej Wytwórni Papierów Wartościowych z 25.04.2024", url: "https://www.gov.pl/attachment/1b3509f0-c81b-4d0b-b26e-421623db3502", page: "https://www.gov.pl/web/mswia/nadzor-wlascicielski-nad-spolkami-skarbu-panstwa", crop: "uchwala-0000062594-rn", width: 1200, height: 851, reading: "członek 21.03-26.06: 1,5 x 4 403,78 zł x 3,2 mies. + przewodniczący od 27.06: 2,2 x 4 403,78 zł x 6,2 mies. = 81 206 zł" } },
    ],
  },
  {
    id: "pB7GCLO3t9Fc9ERfJd4Q", name: "Maria Iwona Kasprzycka", party: "KO",
    seats: [
      { krs: "0001094511", role: "prezes zarządu", start: "2024-03-15", end: "2025-06-03", pay: 57833, basis: "szacunek" },
    ],
  },
  {
    id: "DumZU6o8h5h95t5xgRF6", name: "Stanisław Gmitruk", party: "PSL", rz: 116,
    seats: [
      { krs: "0000100887", role: "rada nadzorcza", start: "2024-07-01", pay: 55130, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.slaskie.pl/resource/242675/O%25C5%259Bwiadczenie+maj%25C4%2585tkowe+za+2025+rok_Stanis%25C5%2582aw+Gmitruk.pdf", page: "https://bip.slaskie.pl/sejmik_wojewodztwa/oswiadczenia_majatkowe/oswiadczenie-majatkowe-stanislaw-gmitruk-16.html", crop: "oswiadczenie-DumZU6o8h5h95t5xgRF6-2025", width: 1200, height: 344, reading: "dochód w roku ubiegłym 55 129,92 zł; oświadczenie z 7.04.2026, więc za 2025" } },
    ],
  },
  {
    id: "6OL9gtL5TTGWL3M9pIn9", name: "Rafał Łataś", party: "Polska 2050", rz: 52,
    seats: [
      { krs: "0000924757", role: "członek zarządu", start: "2025-08-08", pay: 126829, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe SIM Śląsk za 2025 r., informacja dodatkowa, nota 33 (KRS 0000924757)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000924757-2025-s23", width: 1200, height: 360, reading: "317 072,26 zł wynagrodzenia zarządu I i II kadencji w 2025 r.; on prezes od 08.08.2025 (KRS): 146 z 365 dni, ok. 126 800 zł; odprawa i odszkodowanie (po 52 845,36 zł) przypadły prezesowi I kadencji" } },
    ],
  },
  {
    id: "GO4liegLReYvY8xXtYpU", name: "Anna Mikołajczyk", party: "PSL",
    seats: [
      { krs: "0000033744", role: "rada nadzorcza", start: "2024-05-29", pay: 58130, basis: "uchwała", evidence: { title: "Uchwała nr 19/2019 NZW Pomorskiej Specjalnej Strefy Ekonomicznej z 23.09.2019, z dodatkiem dla przewodniczącego z uchwały nr 3/2017", url: "https://www.gov.pl/attachment/809d0424-3dcb-432c-8062-42a004089d46", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000033744-rn", width: 1200, height: 1358, reading: "1 x podstawa + 10% dla przewodniczącej = 1,1 x 4 403,78 zł x 12 mies. = 58 130 zł" } },
    ],
  },
  {
    id: "WqlgvGWLpV2PPIBarYDg", name: "Bartłomiej Jan Kocurek", party: "KO", rz: 120,
    seats: [
      { krs: "0000278401", role: "rada nadzorcza", start: "2024-04-12", pay: 52845, basis: "uchwała", evidence: { title: "Uchwała nr 9 ZWZ Kopalni Soli „Wieliczka” z 11.06.2019, s. 3-4", url: "https://www.gov.pl/attachment/d6dd332a-a889-49f4-92be-d3cd90634ea7", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000278401-rn", width: 1200, height: 1138, reading: "1 x 4 403,78 zł x 12 mies. = 52 845 zł" } },
    ],
  },
  {
    id: "TWynnn8GYlPdXnWVAaGP", name: "Bożena Borkowska", party: "KO", rz: 113,
    seats: [
      { krs: "0000056964", role: "rada nadzorcza", start: "2024-04-24", pay: 55488, basis: "uchwała" },
    ],
  },
  {
    id: "Dg63A1qperuuL3NE7QGw", name: "Dariusz Dudojć", party: "KO", rz: 200,
    seats: [
      { krs: "0000059084", role: "rada nadzorcza", start: "2024-06-21", end: "2026-11-16", pay: 52845, basis: "uchwała", evidence: { title: "Uchwała nr 879 NZW Wałbrzyskiej Specjalnej Strefy Ekonomicznej „INVEST-PARK” z 06.09.2019", url: "https://www.gov.pl/attachment/4f19cdad-53fd-4fa4-9d16-863babd32a33", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000059084-rn", width: 1200, height: 556, reading: "1 x 4 403,78 zł x 12 mies. = 52 845 zł (podstawa wymiaru z art. 1 ust. 3 pkt 11 ustawy, w 2025 4 403,78 zł)" } },
    ],
  },
  {
    id: "dUw2ncaa9O10IxsYVx7l", name: "Jan Zbigniew Łopata", party: "PSL", rz: 142,
    seats: [
      { krs: "0000056031", role: "rada nadzorcza", start: "2024-08-28", pay: 58130, basis: "uchwała", evidence: { title: "Uchwała nr 7 NWZ Warszawskiego Rolno-Spożywczego Rynku Hurtowego z 23.10.2019 (akt notarialny, s. 18), z dodatkami za funkcje z uchwały nr 4 z 28.12.2016", url: "https://www.gov.pl/attachment/f6766419-7527-4d8d-87c3-a52026252553", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000056031-rn", width: 1200, height: 1656, reading: "1 x podstawa + 10% dla przewodniczącego = 1,1 x 4 403,78 zł x 12 mies. = 58 130 zł" } },
    ],
  },
  {
    id: "ywmZ2l7feXf0Sw9opJid", name: "Jarosław Zawalich", party: "PSL",
    seats: [
      { krs: "0000056031", role: "rada nadzorcza", start: "2024-08-28", pay: 52845, basis: "uchwała", evidence: { title: "Uchwała nr 7 NWZ Warszawskiego Rolno-Spożywczego Rynku Hurtowego z 23.10.2019 (akt notarialny, s. 18), z dodatkami za funkcje z uchwały nr 4 z 28.12.2016", url: "https://www.gov.pl/attachment/f6766419-7527-4d8d-87c3-a52026252553", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000056031-rn", width: 1200, height: 1656, reading: "1 x 4 403,78 zł x 12 mies. = 52 845 zł (członek)" } },
    ],
  },
  {
    id: "3yJsAGvuLGkVmCNBBkiT", name: "Norbert Obrycki", party: "KO", rz: 181,
    seats: [
      { krs: "0000285139", role: "rada nadzorcza", start: "2024-03-15", pay: 52845, basis: "uchwała", evidence: { title: "Uchwała nr 11/2021 ZWZ Funduszu Rozwoju Spółek z 30.09.2021, s. 1-3", url: "https://www.gov.pl/attachment/00827102-f887-49fd-965f-f7513845d975", page: "https://www.gov.pl/web/infrastruktura/uchwaly-wzzw-w-sprawie-zasad-ksztaltowania-wynagrodzen-czlonkow-organow-spolek", crop: "uchwala-0000285139-rn", width: 1200, height: 1333, reading: "1,0 x podstawa 4 403,78 zł (zamrożona w 2025) x 12 mies. = 52 845 zł" } },
    ],
  },
  {
    id: "NOxP3eOGGjxPvPpRLyNS", name: "Piotr Adamski", party: "KO",
    seats: [
      { krs: "0000014128", role: "rada nadzorcza", start: "2024-08-14", pay: 52845, basis: "uchwała", evidence: { title: "Uchwała nr 3 NWZ Łódzkiej Specjalnej Strefy Ekonomicznej z 9.08.2018", url: "https://www.gov.pl/attachment/91a7ca55-e28f-481a-a8a0-5e31ee787e46", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000014128-rn", width: 1200, height: 715, reading: "1 x podstawa 4 403,78 zł (zamrożona w 2025) x 12 mies. = 52 845 zł" } },
    ],
  },
  {
    id: "5wkQwOJxqQxmhRRL4Qpd", name: "Robert Gajda", party: "PSL",
    seats: [
      { krs: "0000109815", role: "rada nadzorcza", start: "2024-07-23", end: "2026-05-19", pay: 50638, basis: "oświadczenie" },
    ],
  },
  {
    id: "dFAqiYbCjz3G8rwVPEFY", name: "Romuald Bosakowski", party: "KO", rz: 190,
    seats: [
      { krs: "0000014128", role: "rada nadzorcza", start: "2024-07-03", pay: 52845, basis: "uchwała", evidence: { title: "Uchwała nr 3 NWZ Łódzkiej Specjalnej Strefy Ekonomicznej z 9.08.2018", url: "https://www.gov.pl/attachment/91a7ca55-e28f-481a-a8a0-5e31ee787e46", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000014128-rn", width: 1200, height: 715, reading: "1 x podstawa 4 403,78 zł (zamrożona w 2025) x 12 mies. = 52 845 zł" } },
    ],
  },
  {
    id: "KuljxxHEBTi0DwnSvKil", name: "Zdzisław Czucha", party: "KO", rz: 130,
    seats: [
      { krs: "0000083121", role: "rada nadzorcza", start: "2024-05-16", pay: 52845, basis: "uchwała", evidence: { title: "Uchwała nr 19 ZWZ Pomorskiego Hurtowego Centrum Rolno-Spożywczego z 1.07.2022, s. 2-3", url: "https://www.gov.pl/attachment/151c4ead-70dd-42c6-b4c9-f86cf21efe81", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000083121-rn", width: 1200, height: 942, reading: "1,0 x 4 403,78 zł x 12 mies. = 52 845 zł" } },
    ],
  },
  {
    id: "PdZFLH2hHgqPu0meIUug", name: "Zygmunt Kucharczyk", party: "KO", rz: 117,
    seats: [
      { krs: "0000100887", role: "rada nadzorcza", start: "2024-07-01", pay: 52845, basis: "uchwała", evidence: { title: "Uchwała nr 9 ZWZ Regionalnego Funduszu Gospodarczego z 11.06.2019 (wypis aktu notarialnego, s. 4-5)", url: "https://www.gov.pl/attachment/9b3553c4-387c-4df4-bedb-f1b093167141", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000100887-rn", width: 1200, height: 1039, reading: "1 x 4 403,78 zł x 12 mies. = 52 845 zł" } },
    ],
  },
  {
    id: "jabydWzG6zktT6yy3YIA", name: "Witold Drożdż", party: "KO",
    seats: [
      { krs: "0000347416", role: "rada nadzorcza", start: "2024-06-12", end: "2025-03-18", pay: 10857, basis: "inny członek" },
      { krs: "0000347416", role: "rada nadzorcza", start: "2025-03-18", pay: 41258, basis: "inny członek" },
    ],
  },
  {
    id: "8lMNIabKX9c3ccbWvVeX", name: "Leszek Bajon", party: "KO", rz: 203,
    seats: [
      { krs: "0000066104", role: "rada nadzorcza", start: "2024-07-19", pay: 49845, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.powiatslubicki.pl/system/pobierz.php?plik=Oswiadcz_maj_L_Bajon.pdf&id=644353ade235c371f2d6e5089656d91c", page: "https://bip.powiatslubicki.pl/oswiadczenia/229/1038/Leszek_Bajon/", crop: "oswiadczenie-8lMNIabKX9c3ccbWvVeX-2025", width: 1200, height: 432, reading: "pozycja 2 w radzie nadzorczej (Kostrzyńsko-Słubicka SSE): 49845,36 zł brutto w roku ubiegłym; oświadczenie z 29.04.2026, więc za 2025" } },
    ],
  },
  {
    id: "tYNxPYf6XEXEBr5InYjJ", name: "Piotr Żuchowski", party: "PSL", rz: 129,
    seats: [
      { krs: "0000083121", role: "rada nadzorcza", start: "2024-05-16", pay: 49845, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.warmia.mazury.pl/upload/files/oswiadczenia/zlozone_2026/Zuchowski_Piotr_oswiadczenie_za_2025.pdf", page: "https://bip.warmia.mazury.pl/4127/oswiadczenia-majatkowe-zlozone-w-2026-roku.html", crop: "oswiadczenie-tYNxPYf6XEXEBr5InYjJ-2025", width: 1200, height: 265, reading: "49 845,36 zł, dochód z rady nadzorczej Pomorskiego Hurtowego Centrum Rolno-Spożywczego w roku ubiegłym (2025)" } },
    ],
  },
  {
    id: "uCaB9YeGbzTkP8rK0W3Z", name: "Robert Karpeta", party: "PSL", rz: 212,
    seats: [
      { krs: "0000106403", role: "rada nadzorcza", start: "2025-02-26", pay: 44919, basis: "uchwała", evidence: { title: "Uchwała nr 6 NWZ Katowickiej Specjalnej Strefy Ekonomicznej z 20.03.2017", url: "https://www.gov.pl/attachment/54c3eba7-ff55-43d3-8693-413004880a0f", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000106403-rn", width: 1200, height: 713, reading: "1,0 x podstawa 4 403,78 zł (zamrożona w 2025) x 10,2 mies. (od 26.02.2025) = 44 919 zł" } },
    ],
  },
  {
    id: "eIDYcRWf2NKYU3TzrCQx", name: "Witold Marek Wróblewski", party: "PSL",
    seats: [
      { krs: "0000064518", role: "rada nadzorcza", start: "2024-04-19", end: "2026-06-03", pay: 44109, basis: "szacunek" },
    ],
  },
  {
    id: "or8psw1hBz0jvcTnmhwy", name: "Witold Łacny", party: "PSL", rz: 43,
    seats: [
      { krs: "0000134644", role: "rada nadzorcza", start: "2024-08-11", pay: 44109, basis: "szacunek" },
    ],
  },
  {
    id: "VxslvYXazr7nCAVCEWnm", name: "Adam Edmund Fronczak", party: "PSL",
    seats: [
      { krs: "0000376721", role: "rada nadzorcza", start: "2024-08-03", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "6YFLxr1YGsAsHuxfub3t", name: "Artur Stanisław Kołosowski", party: "KO", rz: 148,
    seats: [
      { krs: "0000489456", role: "rada nadzorcza", start: "2024-02-26", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "sW1zTgfzvi5QpsgzWOmX", name: "Bartosz Granat", party: "KO",
    seats: [
      { krs: "0000085139", role: "rada nadzorcza", start: "2024-10-25", end: "2026-02-02", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "qRaEAaMqlOUAxkCefxSJ", name: "Beata Juralewicz", party: "Trzecia Droga", rz: 9,
    seats: [
      { krs: "0000394569", role: "rada nadzorcza", start: "2024-05-29", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "0CtYvT2jxTYYc7M9TcRa", name: "Czesław Alfred Kwaśniak", party: "PSL",
    seats: [
      { krs: "0000140528", role: "rada nadzorcza", start: "2024-06-19", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "exuUVsldE4xIjG8HBFYQ", name: "Daniel Łaga", party: "KO", rz: 3,
    seats: [
      { krs: "0000184990", role: "rada nadzorcza", start: "2024-07-18", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "MEohtopy9SoZTjX0vvhp", name: "Dawid Piotr Pierzchała", party: "PSL", rz: 2,
    seats: [
      { krs: "0000140528", role: "rada nadzorcza", start: "2024-08-06", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "Um9a2yKrvhH0iPqwP4tq", name: "Jacek Urbański", party: "PSL", rz: 217,
    seats: [
      { krs: "0000000893", role: "rada nadzorcza", start: "2024-07-24", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "6R5vhv1jV835YCMwZPcW", name: "Jarosław Sobczak", party: "PSL",
    seats: [
      { krs: "0000116560", role: "rada nadzorcza", start: "2024-12-17", end: "2026-01-13", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "iJZpXFCLk1uNIoLsIdgE", name: "Marek Gos", party: "PSL", rz: 1,
    seats: [
      { krs: "0000140528", role: "rada nadzorcza", start: "2024-06-19", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "fCkkuiaztfGdpMpSdJR0", name: "Mateusz Winiarski", party: "PSL",
    seats: [
      { krs: "0000162581", role: "rada nadzorcza", start: "2024-06-12", end: "2026-08-20", pay: 5950, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., część VII", url: "https://splublin.bip.lubelskie.pl/upload/pliki/0p._winiarski.pdf", reading: "5 950,44 zł, Energop, rada nadzorcza od 05.06.2024" } },
    ],
  },
  {
    id: "1gTpeJh06gps7G2wgEaE", name: "Michał Jerzy Sobczak", party: "PSL", rz: 5,
    seats: [
      { krs: "0000392868", role: "rada nadzorcza", start: "2024-06-14", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "0T3jXkeL3wyyNAfjWCiV", name: "Michał Olaf Dzwonnik", party: "PSL", rz: 156,
    seats: [
      { krs: "0000114383", role: "rada nadzorcza", start: "2024-04-25", pay: 27744, basis: "uchwała", evidence: { title: "Uchwała nr 9 ZWZ Hutmar S.A. z 11.06.2019, s. 3-4", url: "https://www.gov.pl/attachment/043e2ab8-3ade-4067-a50a-409929758bcc", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000114383-rn-2019", width: 1200, height: 1591, reading: "0,5 x podstawa + 5% dla wiceprzewodniczącego = 0,525 x 4 403,78 zł x 12 mies. = 27 744 zł" } },
    ],
  },
  {
    id: "SJSF3HtOWVxM9k4ZE6Gm", name: "Mieczysław Marcin Łuczak", party: "PSL", rz: 153,
    seats: [
      { krs: "0000006791", role: "rada nadzorcza", start: "2024-09-30", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "OOxZghRJctJnTGuHhMjC", name: "Piotr Janusz Kosela", party: "PSL", rz: 6,
    seats: [
      { krs: "0000392868", role: "rada nadzorcza", start: "2024-06-14", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "emdduT4wPj4XqnbUje9F", name: "Radosław Tyrakowski", party: "KO", rz: 10,
    seats: [
      { krs: "0000394569", role: "rada nadzorcza", start: "2024-09-11", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "WScjxhOxi6UYaK7HqCK7", name: "Witold Jabłoński", party: "KO", rz: 180,
    seats: [
      { krs: "0000117491", role: "rada nadzorcza", start: "2024-07-23", pay: 42609, basis: "szacunek" },
    ],
  },
  {
    id: "gAusi4SsTw9FSpRGeMZw", name: "Magdalena Anna Piłat", party: "KO",
    seats: [
      { krs: "0000383595", role: "rada nadzorcza", start: "2025-05-21", end: "2025-07-31", pay: 20451, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej PHN za 2025, s. 8-9", url: "https://www.phnsa.pl/sites/default/files/wza/14_sprawozdanie_o_wynagrodzeniach_czlonkow_zarzadu_i_rady_nadzorczej_za_2025.pdf", page: "https://www.phnsa.pl/pl/general-meetings-of-shareholders", crop: "sprawozdanie-phn_2025-s9-pilat", width: 1200, height: 407, reading: "19 229,85 zł (Wynagrodzenie zasadnicze) + 1 221,32 zł (Wynagrodzenie z tyt. pełnienia funkcji) = 20 451,17 zł, Dodatkowe korzyści nd; tabela nr 4, wiersz 12 na s. 9, nagłówki kolumn na s. 8" } },
      { krs: "0000004324", role: "rada nadzorcza", start: "2025-08-14", pay: 19526, basis: "inny członek" },
      { krs: "0000011737", role: "rada nadzorcza", start: "2026-03-23", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "UT2blM0AbpIJqngNtLD9", name: "Grzegorz Andrzej Żmuda", party: "KO", rz: 207,
    seats: [
      { krs: "0000070790", role: "rada nadzorcza", start: "2024-10-04", pay: 39634, basis: "uchwała", evidence: { title: "Uchwała nr 2/08/2019 NWZ Specjalnej Strefy Ekonomicznej „Starachowice” z 14.08.2019 (wyciąg z protokołu, s. 1-2)", url: "https://www.gov.pl/attachment/a8759214-c78f-47e9-bff9-51b26a05faa1", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000070790-rn", width: 1200, height: 905, reading: "0,75 x 4 403,78 zł x 12 mies. = 39 634 zł" } },
    ],
  },
  {
    id: "ZbRpD84xaZ7lrSzKyJvw", name: "Jakub Trenkner", party: "KO", rz: 126,
    seats: [
      { krs: "0000056440", role: "rada nadzorcza", start: "2024-05-13", pay: 39634, basis: "uchwała", evidence: { title: "Uchwała nr 21 ZZW spółki Textilimpex z 26.07.2019", url: "https://www.gov.pl/attachment/17c4ba2e-c43e-43f0-aef6-5b23bfb1a5ba", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000056440-rn", width: 1200, height: 780, reading: "0,75 x 4 403,78 zł (podstawa wymiaru w 2025) x 12 mies. = 39 634 zł" } },
    ],
  },
  {
    id: "0izsdwurMKyVBDGidwqA", name: "Józef Adamczak", party: "KO", rz: 208,
    seats: [
      { krs: "0000070790", role: "rada nadzorcza", start: "2024-10-04", pay: 39634, basis: "uchwała", evidence: { title: "Uchwała nr 2/08/2019 NWZ Specjalnej Strefy Ekonomicznej „Starachowice” z 14.08.2019 (wyciąg z protokołu, s. 1-2)", url: "https://www.gov.pl/attachment/a8759214-c78f-47e9-bff9-51b26a05faa1", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000070790-rn", width: 1200, height: 905, reading: "0,75 x 4 403,78 zł x 12 mies. = 39 634 zł" } },
    ],
  },
  {
    id: "s6vbuJiiHYvUUs3n2IBl", name: "Krzysztof Grzegorek", party: "KO", rz: 209,
    seats: [
      { krs: "0000070790", role: "rada nadzorcza", start: "2024-10-04", pay: 39634, basis: "uchwała", evidence: { title: "Uchwała nr 2/08/2019 NWZ Specjalnej Strefy Ekonomicznej „Starachowice” z 14.08.2019 (wyciąg z protokołu, s. 1-2)", url: "https://www.gov.pl/attachment/a8759214-c78f-47e9-bff9-51b26a05faa1", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000070790-rn", width: 1200, height: 905, reading: "0,75 x 4 403,78 zł x 12 mies. = 39 634 zł" } },
    ],
  },
  {
    id: "POb0IEb9NvVCp83gQued", name: "Paweł Pikula", party: "PSL", rz: 135,
    seats: [
      { krs: "0000047934", role: "rada nadzorcza", start: "2024-05-29", pay: 43597, basis: "uchwała" },
    ],
  },
  {
    id: "8FZlsszd6nBzliextrGh", name: "Ryszard Zygmunt Kwiatkowski", party: "Lewica", rz: 159,
    seats: [
      { krs: "0000020227", role: "rada nadzorcza", start: "2024-07-17", pay: 39634, basis: "uchwała", evidence: { title: "Uchwała nr 3 NWZ spółki Dalmor z 15.11.2019", url: "https://www.gov.pl/attachment/5203ff76-19eb-4959-97b9-d597a05da6c7", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000020227-rn", width: 1200, height: 634, reading: "0,75 x 4 403,78 zł (podstawa wymiaru w 2025) x 12 mies. = 39 634 zł" } },
    ],
  },
  {
    id: "jUuzDHBQJXvEZ81SdVuc", name: "Stanisław Jagiełło", party: "PSL", rz: 134,
    seats: [
      { krs: "0000047934", role: "rada nadzorcza", start: "2024-05-29", pay: 39634, basis: "uchwała", evidence: { title: "Uchwała nr 2 NWZ Lubelskiego Rynku Hurtowego z 7.11.2019, s. 3-4", url: "https://www.gov.pl/attachment/f64daa1b-fc85-4b66-b957-89a526fda597", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000047934-rn", width: 1200, height: 942, reading: "0,75 x 4 403,78 zł x 12 mies. = 39 634 zł (członek)" } },
    ],
  },
  {
    id: "ueJUJrpP2C4u56Zc3Lh2", name: "Sylwia Wojtasik", party: "KO",
    seats: [
      { krs: "0000086641", role: "rada nadzorcza", start: "2024-06-24", end: "2026-10-09", pay: 39634, basis: "uchwała", evidence: { title: "Uchwała nr 5 NWZ Zielonogórskiego Rynku Rolno-Towarowego z 30.12.2019 (protokół NWZ, s. 2-3)", url: "https://www.gov.pl/attachment/dd9e1d50-e9dd-4893-aabd-35cfe199d77d", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000086641-rn", width: 1200, height: 901, reading: "0,75 x 4 403,78 zł x 12 mies. = 39 634 zł" } },
    ],
  },
  {
    id: "BdkFYWNP0PvR46pyQWik", name: "Sławomir Mitros", party: "KO", rz: 196,
    seats: [
      { krs: "0000044260", role: "rada nadzorcza", start: "2024-07-25", pay: 39634, basis: "uchwała", evidence: { title: "Uchwała nr 3/2019 NWZ Suwalskiej Specjalnej Strefy Ekonomicznej z 4.09.2019", url: "https://www.gov.pl/attachment/2b7cc7c7-fc88-40b4-b52f-c214dfa1072d", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000044260-rn", width: 1200, height: 1111, reading: "0,75 x 4 403,78 zł x 12 mies. = 39 634 zł" } },
    ],
  },
  {
    id: "r8Inc4mdz65PFBXk32RY", name: "Wanda Gołębiowska", party: "PSL", rz: 127,
    seats: [
      { krs: "0000051042", role: "rada nadzorcza", start: "2024-06-17", pay: 39634, basis: "uchwała", evidence: { title: "Uchwała nr 7 ZZW Nadwiślańskiej Spółki Mieszkaniowej z 13.06.2019", url: "https://www.gov.pl/attachment/4ec9bb9e-c15e-4399-bb9a-682850cad77f", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000051042-rn", width: 1200, height: 825, reading: "0,75 x 4 403,78 zł x 12 mies. = 39 634 zł" } },
    ],
  },
  {
    id: "ELJgwdRnl1KYRrrd4Lkb", name: "Włodzimierz Okrajek", party: "PSL", rz: 172,
    seats: [
      { krs: "0000015995", role: "rada nadzorcza", start: "2024-03-26", pay: 39634, basis: "uchwała", evidence: { title: "Uchwała nr 5 NWZ Przedsiębiorstwa Budownictwa Wodnego w Warszawie z 21.04.2017, s. 1-2", url: "https://www.gov.pl/attachment/bcd285bf-8dfe-43c3-b927-6b6756c8b2af", page: "https://www.gov.pl/web/infrastruktura/uchwaly-wzzw-w-sprawie-zasad-ksztaltowania-wynagrodzen-czlonkow-organow-spolek", crop: "uchwala-0000015995-rn", width: 1200, height: 764, reading: "0,75 x 4 403,78 zł (podstawa zamrożona w 2025) x 12 mies. = 39 634 zł" } },
    ],
  },
  {
    id: "B3Rf2HWonLu7NxsIWAaI", name: "Bogdan Banaszczak", party: "PSL", rz: 219,
    seats: [
      { krs: "0000029621", role: "rada nadzorcza", start: "2024-08-02", pay: 39276, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip-v1-files.idcom-jst.pl/sites/46458/bip_osoby/21850/oswiadczenia/20260612100256.pdf", page: "https://bip.powiat-plock.pl/osoby/21850/bogdan_banaszczak", crop: "oswiadczenie-B3Rf2HWonLu7NxsIWAaI-2025", width: 1200, height: 379, reading: "39.276,48 zł dochodu w roku ubiegłym, czyli w 2025 (oświadczenie z 24.04.2026), w danych zaokrąglone do 39 276 zł" } },
    ],
  },
  {
    id: "jRdUUF8GJesYud58vNFq", name: "Elżbieta Nawrocka", party: "PSL", rz: 218,
    seats: [
      { krs: "0000029621", role: "rada nadzorcza", start: "2024-08-02", pay: 42276, basis: "uchwała" },
    ],
  },
  {
    id: "a8eMeqilkCDGuFSnulLE", name: "Paweł Piotr Jarosz", party: "PSL",
    seats: [
      { krs: "0000022693", role: "rada nadzorcza", start: "2024-10-11", pay: 38616, basis: "inny członek" },
    ],
  },
  {
    id: "dACwzlZf4dCr9hqx9fMw", name: "Sylwester Kwiecień", party: "Lewica", rz: 205,
    seats: [
      { krs: "0000070790", role: "członek zarządu", start: "2025-10-07", pay: 36992, basis: "widełki", evidence: { title: "Uchwała nr 1/08/2019 NWZ Specjalnej Strefy Ekonomicznej „Starachowice” z 14.08.2019", url: "https://www.gov.pl/attachment/2ec9cbea-c870-4e27-a4bf-bc4c33c2405e", page: "https://www.gov.pl/web/rozwoj-technologia/zasady-ksztaltowania-wynagrodzen-w-spolkach", crop: "uchwala-0000070790-zarzad", width: 1200, height: 891, reading: "widełki 2-4 x podstawa, środek 3 x 4 403,78 zł x 2,8 mies. = 36 992 zł, szacunek" } },
    ],
  },
  {
    id: "z3MT2GPs7UfRSP6yMCV9", name: "Arkadiusz Tomasz Baranowski", party: "KO", rz: 162,
    seats: [
      { krs: "0000073983", role: "rada nadzorcza", start: "2024-11-28", pay: 36634, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://um.bip.legnica.eu/download/107/65662/BaranowskiArkadiusz.pdf", page: "https://um.bip.legnica.eu/uml/rada-miejska/oswiadczenia-majatkowe/39064,Oswiadczenia-majatkowe-radnych-za-2025-rok.html", crop: "oswiadczenie-z3MT2GPs7UfRSP6yMCV9-2025", width: 1200, height: 352, reading: "36 634 zł, dochód z rady nadzorczej ARR „ARLEG” S.A. w roku ubiegłym, czyli 2025 (oświadczenie z 30.04.2026)" } },
    ],
  },
  {
    id: "Q4qgbl72Lu7xD30HAwHs", name: "Sebastian Ziemowit Sadziński", party: "Polska 2050", rz: 108,
    seats: [
      { krs: "0001196573", role: "członek zarządu", start: "2025-09-26", pay: 32164, basis: "sprawozdanie", evidence: { title: "Sprawozdanie finansowe SIM KZN Kujawy za 2025 r. (6.05-31.12.2025), informacja dodatkowa, pkt 3, s. 11 (KRS 0001196573)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0001196573-2025-s11", width: 1186, height: 412, reading: "32 164,00 zł wypłacone członkom zarządu w 2025 r.; prezes od 26.09.2025 i jedyny członek zarządu (KRS)" } },
    ],
  },
  {
    id: "DRclO0sg7W0HreAQQFLg", name: "Eryk Kosiński", party: "KO",
    seats: [
      { krs: "0000059307", role: "rada nadzorcza", start: "2024-02-13", end: "2024-09-18", pay: 0, basis: "sprawozdanie" },
      { krs: "0000059307", role: "członek zarządu", start: "2024-02-23", end: "2024-03-19", pay: 0, basis: "sprawozdanie" },
      { krs: "0000197596", role: "rada nadzorcza", start: "2025-02-24", end: "2026-07-20", pay: 36218, basis: "szacunek" },
      { krs: "0000012483", role: "członek zarządu", start: "2026-07-06", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "Z3Yt3VFwrjnMW4IuNYqY", name: "Tomasz Adam Nawrocki", party: "KO",
    seats: [
      { krs: "0000084678", role: "rada nadzorcza", start: "2025-07-21", pay: 40295, basis: "uchwała", evidence: { title: "Uchwała nr 17 NWZ Krajowej Spółki Cukrowej (dziś Krajowa Grupa Spożywcza) z 18.10.2019, s. 4-5", url: "https://www.gov.pl/attachment/77a92e74-404d-4abb-a51b-6b1b7b63857e", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000084678-rn", width: 1200, height: 1445, reading: "1,5 x 4 403,78 zł x 6,1 mies. (w radzie co najmniej od 30.06.2025, BIP spółki) = 40 295 zł (członek)" } },
    ],
  },
  {
    id: "qjMZFloEDjG8FTU4wR1L", name: "Robert Adach", party: "KO", rz: 99,
    seats: [
      { krs: "0001080140", role: "rada nadzorcza", start: "2024-01-18", pay: 23782, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., część VII", url: "https://www.bip.powiat.trzebnica.pl/api/files/49405", reading: "23 782,44 zł, SIM KZN Zielona Dolina, rada nadzorcza" } },
    ],
  },
  {
    id: "ZZFP0CZCVgD6B6AFMj0U", name: "Elżbieta Krystyna Stępień", party: "KO", rz: 161,
    seats: [
      { krs: "0000073983", role: "rada nadzorcza", start: "2024-08-23", pay: 30922, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII, s. 3-4", url: "https://powiat-legnicki.bip.info.pl/plik.php?id=837987&wer=1", page: "https://powiat-legnicki.bip.info.pl/dokument,iddok,14781,idmp,414,r,r", crop: "oswiadczenie-ZZFP0CZCVgD6B6AFMj0U-2025", width: 1200, height: 416, reading: "30 922,44 zł, dochód z tego tytułu w roku ubiegłym, czyli 2025 (oświadczenie z 29.04.2026, s. 4)" } },
    ],
  },
  {
    id: "wsF5MSf6wXu9382ndQne", name: "Małgorzata Maria Marcińska", party: "PSL",
    seats: [
      { krs: "0000478929", role: "rada nadzorcza", start: "2024-03-27", end: "2025-10-09", pay: 24342, basis: "uchwała", evidence: { title: "Uchwała nr 2 NZW Kopalni Soli Bochnia z 27.12.2016", url: "https://www.gov.pl/attachment/338e5f69-4c0b-42f4-aaf5-06ad7d97527b", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000478929-rn", width: 1200, height: 938, reading: "0,825 x 4 403,78 zł (podstawa zamrożona w 2025) x 6,7 mies. = 24 342 zł (przewodnicząca, co najmniej do 22.07.2025)" } },
    ],
  },
  {
    id: "T860Us6JErQiiESYjz4j", name: "Henryk Łucjan", party: "KO",
    seats: [
      { krs: "0000011737", role: "rada nadzorcza", start: "2024-08-22", end: "2025-06-05", pay: 29551, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej Grupy Azoty Puławy za 2025, s. 12", url: "https://bonnier.pl/static/att/emitent/2026-05/20260529_163359_0354352775_Ad_10_Wyrazenie_opinii_o_sprawozdaniu_z_wynagrodzen_za_2025_rok.pdf", page: "https://www.bankier.pl/wiadomosc/PULAWY-Projekty-uchwal-na-Zwyczajne-Walne-Zgromadzenie-Grupy-Azoty-Zaklady-Azotowe-Pulawy-S-A-zwolane-na-dzien-25-czerwca-2026-roku-9142437.html", crop: "sprawozdanie-azoty_pulawy_2025-s12-lucjan", width: 1200, height: 327, reading: "29 551,32 zł, kolumna Całkowite wynagrodzenie (brutto), Tabela Nr 3, okres 01.01.2025-30.05.2025" } },
    ],
  },
  {
    id: "IueOZCVaAHpy8i7Cqin5", name: "Agnieszka Gloria Kamińska", party: "PSL",
    seats: [
      { krs: "0000184990", role: "rada nadzorcza", start: "2024-07-15", end: "2025-09-04", pay: 28761, basis: "szacunek" },
    ],
  },
  {
    id: "99rEgrDopROiNVhHEE7G", name: "Agnieszka Jędrzejewska", party: "Lewica", rz: 121,
    seats: [
      { krs: "0000294679", role: "rada nadzorcza", start: "2024-10-18", pay: 26423, basis: "uchwała", evidence: { title: "Uchwała nr 11 ZZW Wojskowego Przedsiębiorstwa Handlowego z 14.07.2020, s. 1-2", url: "https://www.gov.pl/attachment/67320fc2-42af-466f-9d46-cfb72df189ed", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000294679-rn", width: 1200, height: 892, reading: "0,5 x 4 403,78 zł x 12 mies. = 26 423 zł" } },
    ],
  },
  {
    id: "42byhIufk4EWN9NnKxcB", name: "Andrzej Włodzimierz Wyrobiec", party: "KO", rz: 186,
    seats: [
      { krs: "0000940597", role: "rada nadzorcza", start: "2025-07-02", pay: 29505, basis: "uchwała", evidence: { title: "Uchwała nr 2 NZW spółki Pałac Saski z 22.12.2021, s. 7", url: "https://www.gov.pl/attachment/dd8462e8-56f2-452c-9230-6be9456d1435", page: "https://www.gov.pl/web/kultura/zasady-wynagradzania-czlonkow-rad-nadzorczych-i-zarzadow", crop: "uchwala-0000940597-rn", width: 1200, height: 676, reading: "1,0 x 4 403,78 zł (podstawa zamrożona w 2025) x 6,7 mies. (w radzie co najmniej od 10.06.2025, BIP spółki) = 29 505 zł" } },
    ],
  },
  {
    id: "zsoLcv8UDethTVBJD72O", name: "Roman Piotr Foksowicz", party: "KO",
    seats: [
      { krs: "0001055483", role: "rada nadzorcza", start: "2024-05-28", pay: 26423, basis: "uchwała", evidence: { title: "Uchwała nr 6 NWZ Funduszu Transformacji Województwa Śląskiego z 13.09.2024, s. 7", url: "https://www.gov.pl/attachment/3626aa6f-293e-4bf4-924a-7c161afe79ef", crop: "uchwala-0001055483-rn", width: 980, height: 999, reading: "0,5 x 4 403,78 zł (podstawa zamrożona w 2025) x 12 mies. = 26 423 zł" } },
    ],
  },
  {
    id: "FTnGw6dSDLxAdC6C7Fmy", name: "Tomasz Ryszard Kacprzak", party: "KO", rz: 187,
    seats: [
      { krs: "0000940597", role: "rada nadzorcza", start: "2025-07-02", pay: 29505, basis: "uchwała", evidence: { title: "Uchwała nr 2 NZW spółki Pałac Saski z 22.12.2021, s. 7", url: "https://www.gov.pl/attachment/dd8462e8-56f2-452c-9230-6be9456d1435", page: "https://www.gov.pl/web/kultura/zasady-wynagradzania-czlonkow-rad-nadzorczych-i-zarzadow", crop: "uchwala-0000940597-rn", width: 1200, height: 676, reading: "1,0 x 4 403,78 zł (podstawa zamrożona w 2025) x 6,7 mies. (w radzie co najmniej od 10.06.2025, BIP spółki) = 29 505 zł" } },
    ],
  },
  {
    id: "xEH5aR5sgjF02SuuiEBB", name: "Tomasz Zbigniew Ciupka", party: "Lewica", rz: 122,
    seats: [
      { krs: "0000294679", role: "rada nadzorcza", start: "2024-10-18", pay: 26423, basis: "uchwała", evidence: { title: "Uchwała nr 11 ZZW Wojskowego Przedsiębiorstwa Handlowego z 14.07.2020, s. 1-2", url: "https://www.gov.pl/attachment/67320fc2-42af-466f-9d46-cfb72df189ed", page: "https://www.gov.pl/web/aktywa-panstwowe/zasady", crop: "uchwala-0000294679-rn", width: 1200, height: 892, reading: "0,5 x 4 403,78 zł x 12 mies. = 26 423 zł" } },
    ],
  },
  {
    id: "17p1pbAJ0ZBZqbUjDtOK", name: "Łukasz Krawiec", party: "Polska 2050", rz: 188,
    seats: [
      { krs: "0001055483", role: "rada nadzorcza", start: "2024-05-28", pay: 26423, basis: "uchwała", evidence: { title: "Uchwała nr 6 NWZ Funduszu Transformacji Województwa Śląskiego z 13.09.2024, s. 7", url: "https://www.gov.pl/attachment/3626aa6f-293e-4bf4-924a-7c161afe79ef", crop: "uchwala-0001055483-rn", width: 980, height: 999, reading: "0,5 x 4 403,78 zł (podstawa zamrożona w 2025) x 12 mies. = 26 423 zł" } },
    ],
  },
  {
    id: "ULWDNMNeRaEhnrNviVCE", name: "Tomasz Szczepaniak", party: "PSL", rz: 96,
    seats: [
      { krs: "0001076629", role: "rada nadzorcza", start: "2024-08-27", pay: 26065, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://spchelm.bip.lubelskie.pl/upload/pliki/t._szczepaniak_.pdf", page: "https://spchelm.bip.lubelskie.pl/index.php?id=211", crop: "oswiadczenie-ULWDNMNeRaEhnrNviVCE-2025", width: 1200, height: 420, reading: "26 064,96 zł z rady nadzorczej = 26 065 zł; 184,00 zł za delegację nie wliczono" } },
    ],
  },
  {
    id: "crjmcvkbylylqZDwwStM", name: "Przemysław Ziemecki", party: "Polska 2050", rz: 106,
    seats: [
      { krs: "0001110059", role: "rada nadzorcza", start: "2025-01-09", pay: 26065, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.kujawsko-pomorskie.pl/download/attachment/90033/przemyslaw-ziemecki-radny-wojewodztwa-oswiadczenie-majatkowe-za-2025-r.pdf?v=1778570051", page: "https://bip.kujawsko-pomorskie.pl/46353/przemyslaw-ziemecki-oswiadczenie-radnego-wojewodztwa-za-2025-r.html", crop: "oswiadczenie-crjmcvkbylylqZDwwStM-2025", width: 1200, height: 389, reading: "26 064,96 zł, dochód z rady nadzorczej SIM KZN Kujawy i Pomorze (od 25.09.2024) w roku ubiegłym, czyli 2025" } },
    ],
  },
  {
    id: "cUBusVlyH6XdVQhOqxKS", name: "Mateusz Matejewski", party: "KO",
    seats: [
      { krs: "0000062594", role: "rada nadzorcza", start: "2024-01-31", end: "2025-04-28", pay: 37784, basis: "uchwała", evidence: { title: "Uchwała nr 2 NWZ Polskiej Wytwórni Papierów Wartościowych z 25.04.2024", url: "https://www.gov.pl/attachment/1b3509f0-c81b-4d0b-b26e-421623db3502", page: "https://www.gov.pl/web/mswia/nadzor-wlascicielski-nad-spolkami-skarbu-panstwa", crop: "uchwala-0000062594-rn", width: 1200, height: 851, reading: "przewodniczący: 2,2 x 4 403,78 zł x 3,9 mies. = 37 784 zł" } },
    ],
  },
  {
    id: "VITu2qCwO5OptI6oRFOi", name: "Tomasz Jakub Kusior", party: "Lewica",
    seats: [
      { krs: "0000070348", role: "rada nadzorcza", start: "2025-05-30", end: "2026-08-24", pay: 25211, basis: "szacunek" },
    ],
  },
  {
    id: "ob7ejisu36mbRK6obnar", name: "Wojciech Jankowiak", party: "PSL", rz: 213,
    seats: [
      { krs: "0000109815", role: "rada nadzorcza", start: "2025-07-11", end: "2026-05-19", pay: 29960, basis: "oświadczenie" },
    ],
  },
  {
    id: "RaGjd8omV5N4XrN3seHa", name: "Jan Wojtowicz", party: "Polska 2050", rz: 100,
    seats: [
      { krs: "0001080140", role: "rada nadzorcza", start: "2025-03-27", pay: 25096, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "http://www.bip.powiatpolkowicki.pl/bip/1_ugpolkowice/fckeditor/file/o%C5%9Bwiadczenia%20zarz%C4%85du/2026/oswiadczenie_majatkowe_wg_stanu_na_31_12_2025_Wojtowicz-1.pdf", page: "http://www.bip.powiatpolkowicki.pl/index.php?func=selectsite&name=bt75&type=4&value%5B0%5D=mnu17&value%5B1%5D=314", crop: "oswiadczenie-RaGjd8omV5N4XrN3seHa-2025", width: 1200, height: 732, reading: "b) SIM KZN Zielona Dolina: 25 096,20 zł w roku ubiegłym, czyli w 2025 = 25 096 zł" } },
    ],
  },
  {
    id: "cbBU7UNKVG7pKM500z8A", name: "Sabina Cebula", party: "Polska 2050", rz: 69,
    seats: [
      { krs: "0000968458", role: "rada nadzorcza", start: "2025-02-05", pay: 24143, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://spswidnica.bip.e-zeto.eu/app/mainScripts/download.php?names=00000001999612_1&mimes=application%2Fpdf&ext=.pdf&oldname=sabina.cebula.anonimiz.pdf", page: "https://spswidnica.bip.e-zeto.eu/index.php?func%3Dselectsite%26type%3D4%26value%255B0%255D%3D18232", crop: "oswiadczenie-cbBU7UNKVG7pKM500z8A-2025", width: 1200, height: 515, reading: "pozycja 1) (SIM Sudety): 17 823,20 zł netto, dochód 24 142,88 zł w roku ubiegłym, czyli w 2025; liczymy dochód, po zaokrągleniu 24 143 zł" } },
    ],
  },
  {
    id: "dDIErHTaBpCNEp4nMQoA", name: "Karol Mac", party: "PSL", rz: 111,
    seats: [
      { krs: "0000010696", role: "rada nadzorcza", start: "2025-07-04", pay: 23824, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.powiat.turek.pl/system/pobierz.php?plik=Oswiadczenie_majatkowe_radnego_Karola_Maca.pdf&id=db818e30bbf176838f7570d1911dd534", page: "https://bip.powiat.turek.pl/oswiadczenia/22/1061/Karol_Mac/", crop: "oswiadczenie-dDIErHTaBpCNEp4nMQoA-2025", width: 1200, height: 330, reading: "dochód w roku ubiegłym 23 824,10 zł; oświadczenie z 28.04.2026, więc za 2025" } },
    ],
  },
  {
    id: "ECn5YP0H7aE8OaAU9h79", name: "Norbert Jakub Rekowski", party: "KO",
    seats: [
      { krs: "0000073983", role: "rada nadzorcza", start: "2024-08-23", end: "2025-08-06", pay: 23780, basis: "uchwała", evidence: { title: "Uchwała nr 8 ZWZ Agencji Rozwoju Regionalnego „ARLEG” z 29.09.2021, s. 1", url: "https://bip.dolnyslask.pl/e,pobierz,get.html?id=213217", crop: "uchwala-0000073983-rn", width: 1200, height: 864, reading: "0,75 x 4 403,78 zł x 7,2 mies. (do 06.08.2025) = 23 780 zł" } },
    ],
  },
  {
    id: "QZbrdfTcbttMBdyTmsbC", name: "Leszek Sierputowicz", party: "PSL",
    seats: [
      { krs: "0001094511", role: "rada nadzorcza", start: "2024-03-15", pay: 23564, basis: "inny członek" },
    ],
  },
  {
    id: "CtX1ap6rAkjtt88USupd", name: "Daniel Słowik", party: "PSL", rz: 50,
    seats: [
      { krs: "0000906265", role: "rada nadzorcza", start: "2024-12-30", pay: 23423, basis: "inny członek" },
    ],
  },
  {
    id: "RkMujKUC4dfBTOvnBEP1", name: "Jakub Eltman", party: "Trzecia Droga", rz: 57,
    seats: [
      { krs: "0000935844", role: "rada nadzorcza", start: "2024-12-23", pay: 23423, basis: "inny członek" },
    ],
  },
  {
    id: "zkpokb6XRDKBOKV0s0Nw", name: "Andrzej Stolpa", party: "PSL", rz: 76,
    seats: [
      { krs: "0000977492", role: "rada nadzorcza", start: "2025-11-26", pay: 23400, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://powiat-plonski.bip.gov.pl/fobjects/download/2277502/oswiadczenie-majatkowe-przewodniczacy-rady-andrzej-stolpa-pdf.html", page: "https://powiat-plonski.bip.gov.pl/radni-powiatu/oswiadczenia-majatkowe-za-2025-rok.html", crop: "oswiadczenie-zkpokb6XRDKBOKV0s0Nw-2025", width: 1200, height: 242, reading: "dochód z rady nadzorczej SIM Północne Mazowsze w roku ubiegłym: 23 400 zł; oświadczenie z 27.04.2026, więc za 2025" } },
    ],
  },
  {
    id: "sumE3IUuiLP4IzsXGzJH", name: "Bartłomiej Lipski", party: "PSL", rz: 102,
    seats: [
      { krs: "0001087957", role: "rada nadzorcza", start: "2024-02-14", pay: 24052, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://www.powiat-brzeziny.4bip.pl/upload/plik,20260603120701,bartlomiej_lipski.pdf", page: "https://www.powiat-brzeziny.4bip.pl/index.php?job=wiad&idg=11&id=565&x=20&n_id=4140", crop: "oswiadczenie-sumE3IUuiLP4IzsXGzJH-2025", width: 1200, height: 367 } },
    ],
  },
  {
    id: "ezeVaUNQ98KOs4GM4lXf", name: "Jacek Kominek", party: "PSL",
    seats: [
      { krs: "0001107561", role: "rada nadzorcza", start: "2024-05-28", pay: 22909, basis: "szacunek" },
    ],
  },
  {
    id: "Y8gTXSyyrGgnYzqb7CB3", name: "Karina Czyżewska", party: "Polska 2050", rz: 93,
    seats: [
      { krs: "0001065303", role: "rada nadzorcza", start: "2024-11-22", pay: 22909, basis: "szacunek" },
    ],
  },
  {
    id: "MvUEE8dmUdGCVpcNyu4S", name: "Karolina Teresa Skrzetuska-Turska", party: "Polska 2050", rz: 47,
    seats: [
      { krs: "0000912786", role: "rada nadzorcza", start: "2024-10-21", pay: 24450, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., części VII i VIII", url: "https://ugkonopnica.bip.lubelskie.pl/upload/pliki/20260811101514925.pdf", reading: "24 450,13 zł, w części VIII „Krajowy Zasób Nieruchomości”, udziałowiec SIM Stalowa Wola; część VII wymienia jej miejsce w radzie nadzorczej tej SIM (od 22.05.2024) bez kwoty" } },
    ],
  },
  {
    id: "MRYA1o8evvYR2C0F9W3c", name: "Marta Łysak", party: "Trzecia Droga", rz: 103,
    seats: [
      { krs: "0001090812", role: "rada nadzorcza", start: "2024-02-28", pay: 26040, basis: "oświadczenie", evidence: { title: "Korekta oświadczenia majątkowego za 2025 r., część VII", url: "https://bip.powiat.kielce.pl/download/Korekta-oswiadczenia-M.-Lysak,56624.pdf", reading: "26 040,00 zł, KZN SIM Ziemia Krakowska, rada nadzorcza od 06.01.2024" } },
    ],
  },
  {
    id: "85evizVQeUzdiI2OngXn", name: "Bartosz Kobus", party: "PSL", rz: 215,
    seats: [
      { krs: "0000109815", role: "rada nadzorcza", start: "2025-01-09", end: "2025-06-11", pay: 23209, basis: "oświadczenie" },
    ],
  },
  {
    id: "eKtQjTohptdEM7QzUOWE", name: "Hanna Kułakowska-Michalak", party: "KO", rz: 105,
    seats: [
      { krs: "0001109584", role: "rada nadzorcza", start: "2025-01-30", pay: 20874, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe zastępcy burmistrza Piaseczna za 2025 r., część VII", url: "https://bip.piaseczno.eu/attachments/download/51423", reading: "20 873,89 zł, SIM KZN Mazowsze, rada nadzorcza od 15.11.2024" } },
    ],
  },
  {
    id: "ZaNUfexQGt0dD0B4zH02", name: "Tomasz Otkała", party: "Polska 2050", rz: 86,
    seats: [
      { krs: "0001051295", role: "rada nadzorcza", start: "2024-12-05", pay: 20471, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, części VII i VIII", url: "https://umchelm.bip.lubelskie.pl/upload/pliki/otkala_tomasz.pdf", page: "https://umchelm.bip.lubelskie.pl/index.php?id=295&action=details&document_id=2049977", crop: "oswiadczenie-ZaNUfexQGt0dD0B4zH02-2025", width: 1200, height: 503, reading: "20470,82 zł dopisane ręcznie w części VIII nad wierszem diety członka SIM KZN Południowe Podlasie, w miejsce skreślonego 20734.92 zł; oświadczenie za 2025 z 28.04.2026, w danych zaokrąglone do 20 471 zł" } },
    ],
  },
  {
    id: "k5f4rHon2H8VAYkDmXMY", name: "Agnieszka Małgorzata Rupniewska", party: "KO", rz: 12,
    seats: [
      { krs: "0000069315", role: "prezes zarządu", start: "2025-12-02", pay: 19740, basis: "ze sprawozdania", evidence: { title: "Sprawozdanie finansowe FPE S.A. za 2025 r., informacja dodatkowa, pkt V.4 (KRS 0000069315)", url: "https://rdf-przegladarka.ms.gov.pl/wyszukaj-podmiot", crop: "rdf-0000069315-2025-s23", width: 1200, height: 136, reading: "240 165,67 zł dla członków zarządu w 2025 r.; prezes do 13.11.2025, delegowany członek rady nadzorczej do 2.12.2025, ona od 2.12.2025 (KRS); podział według dni (30 z 365): ok. 19 700 zł" } },
    ],
  },
  {
    id: "hHYojObSKAxWYhUnEaK3", name: "Andrzej Kimbar", party: "Polska 2050", rz: 90,
    seats: [
      { krs: "0001005022", role: "rada nadzorcza", start: "2024-12-20", pay: 15513, basis: "inny członek" },
    ],
  },
  {
    id: "In2bPhLR1qAQfLjnkLhg", name: "Piotr Mazurkiewicz", party: "KO", rz: 67,
    seats: [
      { krs: "0000959255", role: "rada nadzorcza", start: "2025-04-29", pay: 15464, basis: "szacunek" },
    ],
  },
  {
    id: "Yt5lG9r4sECijBBL4ZWd", name: "Tomasz Budasz", party: "KO",
    seats: [
      { krs: "0000015525", role: "rada nadzorcza", start: "2025-12-12", end: "2026-06-03", pay: 15400, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Rady Nadzorczej i Zarządu BOŚ za 2025, s. 10", url: "https://bonnier.pl/static/att/emitent/2026-05/20260528_171653_1710500135_Sprawozdanie_z_wynagrodzen_Czlonkow_Rady_Nadzorczej_i_Czlonkow_Zarzadu_Banku_2025.pdf", page: "https://www.bankier.pl/wiadomosc/BOS-SA-Ogloszenie-o-zwolaniu-Zwyczajnego-Walnego-Zgromadzenia-BOS-S-A-na-dzien-24-czerwca-2026-r-oraz-projekty-uchwal-na-ZWZ-9141524.html", crop: "sprawozdanie-bos_2025-s10-budasz", width: 1200, height: 323, reading: "15,4 tys. zł stałe + 0 inne korzyści, wypłacone w 2025 r. = 15 400 zł" } },
    ],
  },
  {
    id: "Ih2bvvCWnBcdd8ljcdbn", name: "Juliusz Jakub Młodecki", party: "KO", rz: 65,
    seats: [
      { krs: "0000951883", role: "rada nadzorcza", start: "2024-09-10", pay: 14467, basis: "inny członek" },
    ],
  },
  {
    id: "T2n4MAlY310HgKo3X3As", name: "Tomasz Siemiński", party: "Polska 2050", rz: 81,
    seats: [
      { krs: "0000994904", role: "rada nadzorcza", start: "2025-12-16", end: "2026-11-13", pay: 14439, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII, s. 5-6", url: "https://bip.lubuskie.pl/system/pobierz.php?plik=Sieminski_Tomasz_kolejne.pdf&id=ede8e247f3e2d4186178c35efad8e31d", page: "https://bip.lubuskie.pl/oswiadczenia/343/2561/Tomasz_Sieminski_-_kolejne/", crop: "oswiadczenie-T2n4MAlY310HgKo3X3As-2025", width: 1200, height: 492, reading: "14 439,00 zł, dochód z rady nadzorczej SIM „KZN-Nadwarciański” w roku ubiegłym, czyli 2025 (oświadczenie z 29.04.2026); w radzie od 31.07.2024, więc za cały rok, ok. 1 203 zł mies." } },
    ],
  },
  {
    id: "h4ABa4WLYfv7OxckGVeT", name: "Adam Kajetan Potocki", party: "KO", rz: 104,
    seats: [
      { krs: "0001107561", role: "rada nadzorcza", start: "2025-07-30", pay: 13883, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII, s. 4", url: "https://bip.malopolska.pl/api/files/4143527", page: "https://bip.malopolska.pl/umchrzanow,a,2493973,adam-potocki.html", crop: "oswiadczenie-h4ABa4WLYfv7OxckGVeT-2025", width: 1200, height: 627, reading: "13 883,42 zł, dochód z tego tytułu w roku ubiegłym, czyli 2025 (oświadczenie z 28.04.2026)" } },
    ],
  },
  {
    id: "QNqLyA8ryqfVWTWjDEGU", name: "Anna Maria Kibortt", party: "PSL",
    seats: [
      { krs: "0001107561", role: "rada nadzorcza", start: "2025-06-06", pay: 13173, basis: "szacunek" },
    ],
  },
  {
    id: "nTcbMblCNiE98FzqCnE2", name: "Michał Albert Jurek", party: "KO", rz: 189,
    seats: [
      { krs: "0001055483", role: "rada nadzorcza", start: "2025-07-21", pay: 11890, basis: "uchwała", evidence: { title: "Uchwała nr 6 NWZ Funduszu Transformacji Województwa Śląskiego z 13.09.2024, s. 7", url: "https://www.gov.pl/attachment/3626aa6f-293e-4bf4-924a-7c161afe79ef", crop: "uchwala-0001055483-rn", width: 980, height: 999, reading: "0,5 x 4 403,78 zł (podstawa zamrożona w 2025) x 5,4 mies. (od 21.07.2025) = 11 890 zł" } },
    ],
  },
  {
    id: "xDTpovxG7HN9nK1EfDDM", name: "Marcin Łuczak", party: "PSL", rz: 79,
    seats: [
      { krs: "0000991780", role: "rada nadzorcza", start: "2025-03-19", pay: 11797, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://ostrzeszow.biuletyn.net/fls/bip_pliki/2026_05/BIPF651254D7D3D74Z/2025-roczne-Luczak-Marcin.pdf", page: "https://ostrzeszow.biuletyn.net/?bip=1&bsc=N&cid=181", crop: "oswiadczenie-xDTpovxG7HN9nK1EfDDM-2025", width: 1200, height: 244, reading: "11 796,72 zł, wpisane nad kropkami wiersza z tego tytułu osiągnąłem w roku ubiegłym dochód; każdy wpis w tym formularzu stoi pół wiersza nad swoją linią" } },
    ],
  },
  {
    id: "WhPZuhmaKkpYK6KHLUI4", name: "Przemysław Kazimierz Termiński", party: "Trzecia Droga", rz: 63,
    seats: [
      { krs: "0000942410", role: "rada nadzorcza", start: "2025-02-24", pay: 12958, basis: "uchwała", evidence: { title: "Wystąpienie pokontrolne NIK LBY.410.10.3.2024 w SIM „KZN-Toruński”, s. 12 (uchwała Zgromadzenia Wspólników z 1.07.2021)", url: "https://www.nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lby~p_24_091_202407171232531721212373~id2~01,typ,kj.pdf", page: "https://www.nik.gov.pl/kontrole/P/24/091/LBY/", crop: "uchwala-0000942410-rn", width: 1200, height: 1224, reading: "do 0,25 x podstawa + 10% dla przewodniczącego = 0,275 x 4 403,78 zł x 10,7 mies. (w radzie co najmniej od 8.02.2025, BIP spółki) = 12 958 zł; uchwała podaje pułap, kwota zakłada, że go wypłacono" } },
    ],
  },
  {
    id: "7BnpLoA2jv7OfEMLn8nC", name: "Kamil Ciupak", party: "PSL",
    seats: [
      { krs: "0001080140", role: "rada nadzorcza", start: "2025-10-14", pay: 10962, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "http://www.bip.powiatpolkowicki.pl/bip/1_ugpolkowice/fckeditor/file/o%C5%9Bwiadczenia%20zarz%C4%85du/2026/oswiadczenie_majatkowe_wg_stanu_na_31_12_2025_Ciupak-1.pdf", page: "http://www.bip.powiatpolkowicki.pl/index.php?func=selectsite&name=bt75&type=4&value%5B0%5D=mnu17&value%5B1%5D=314", crop: "oswiadczenie-7BnpLoA2jv7OfEMLn8nC-2025", width: 983, height: 534, reading: "10962 zł (zapis 10962ZŁ), dochód z rady nadzorczej SIM Zielona Dolina (od VII 2025) w roku ubiegłym, czyli 2025" } },
    ],
  },
  {
    id: "6XbXw95HzVa2KovokLJ4", name: "Bogdan Bogdali", party: "PSL",
    seats: [
      { krs: "0001090812", role: "rada nadzorcza", start: "2025-07-11", end: "2026-11-03", pay: 10882, basis: "szacunek" },
    ],
  },
  {
    id: "JCvnDv8OcxcDsOaJyAee", name: "Paweł Długosz", party: "Polska 2050", rz: 88,
    seats: [
      { krs: "0000994076", role: "rada nadzorcza", start: "2025-02-13", pay: 10384, basis: "inny członek" },
    ],
  },
  {
    id: "MSJeQWdKQQyCUIyg0KxZ", name: "Michał Godowski", party: "PSL", rz: 206,
    seats: [
      { krs: "0000070790", role: "prezes zarządu", start: "2025-12-11", pay: 21326, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., część VII", url: "https://bip.powiat.kielce.pl/download/Oswiadczenie-Godowski,52690.pdf", reading: "21 325,91 zł, SSE „Starachowice”, zarząd od 25.11.2025 (wpis w KRS 11.12.2025), czyli ok. 1,2 miesiąca 2025 r." } },
    ],
  },
  {
    id: "k9IwZjergk2qHmmz7SoG", name: "Krystian Jerzy Jendrzejewski", party: "KO", rz: 56,
    seats: [
      { krs: "0000928790", role: "rada nadzorcza", start: "2025-04-30", pay: 8918, basis: "widełki", evidence: { title: "Wystąpienie pokontrolne NIK w SIM KZN-Północ z 21.10.2024, s. 10: uchwała nr 08/2021 NZW z 12.05.2021", url: "https://www.nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lgd~p_24_091_202407171232531721212373~id0~01,typ,kj.pdf", page: "https://www.nik.gov.pl/kontrole/P/24/091/LGD/", crop: "uchwala-0000928790-rn", width: 1200, height: 636, reading: "do 0,25 x podstawa (członek Rady): 0,25 x 4 403,78 zł x 8,1 mies. = 8 918 zł, przy założeniu, że wypłacano górną granicę" } },
    ],
  },
  {
    id: "UEAWqdGBFJMeyjXy9RXT", name: "Radosław Krzemiński", party: "Polska 2050", rz: 54,
    seats: [
      { krs: "0000928790", role: "rada nadzorcza", start: "2025-04-30", pay: 8918, basis: "widełki", evidence: { title: "Wystąpienie pokontrolne NIK w SIM KZN-Północ z 21.10.2024, s. 10: uchwała nr 08/2021 NZW z 12.05.2021", url: "https://www.nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lgd~p_24_091_202407171232531721212373~id0~01,typ,kj.pdf", page: "https://www.nik.gov.pl/kontrole/P/24/091/LGD/", crop: "uchwala-0000928790-rn", width: 1200, height: 636, reading: "do 0,25 x podstawa (członek Rady): 0,25 x 4 403,78 zł x 8,1 mies. = 8 918 zł, przy założeniu, że wypłacano górną granicę" } },
    ],
  },
  {
    id: "WzACoSSawBtWZPVCKsy6", name: "Krzysztof Baranowski", party: "PSL", rz: 62,
    seats: [
      { krs: "0000942410", role: "rada nadzorcza", start: "2025-10-02", pay: 8732, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.lipnowski.powiat.pl/attachments/download/18109", page: "https://bip.lipnowski.powiat.pl/oswiadczenie-majatkowe/16926/baranowski-krzysztof", crop: "oswiadczenie-WzACoSSawBtWZPVCKsy6-2025", width: 1044, height: 618, reading: "8 731,55 zł (SIM Toruń) w roku ubiegłym, czyli w 2025 = 8 732 zł; SIM Toruń to SIM „KZN-Toruński”, jedyna SIM, w której radzie nadzorczej zasiada wg KRS" } },
    ],
  },
  {
    id: "1wpRGJwLYXnD0iIwPiuP", name: "Rafał Gil", party: "PSL", rz: 49,
    seats: [
      { krs: "0000920074", role: "rada nadzorcza", start: "2025-03-11", pay: 7566, basis: "inny członek" },
    ],
  },
  {
    id: "tzuASHrujLxoDpNfmb6N", name: "Sebastian Krzysztof Bryła", party: "Trzecia Droga", rz: 48,
    seats: [
      { krs: "0000920074", role: "rada nadzorcza", start: "2025-03-11", pay: 7566, basis: "inny członek" },
    ],
  },
  {
    id: "rsPksNmtTUTImkxJDxjG", name: "Adam Swat", party: "KO", rz: 59,
    seats: [
      { krs: "0000936785", role: "rada nadzorcza", start: "2025-07-04", pay: 5816, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025 r., część VII", url: "https://eurzad.finn.pl/pzkolobrzeg/server/pobierz_rejestry_zalacznik/1214276", reading: "5 816,16 zł brutto, SIM KZN Zachodniopomorskie, rada nadzorcza od VI 2025" } },
    ],
  },
  {
    id: "8JGvLHrH7OYrt6GJA4UD", name: "Damian Krzysztof Świercz", party: "Lewica", rz: 58,
    seats: [
      { krs: "0000936785", role: "rada nadzorcza", start: "2025-07-04", pay: 6726, basis: "inny członek" },
    ],
  },
  {
    id: "7vwEV75SI6Y4yZfls7Bs", name: "Wojciech Olejniczak", party: "Lewica",
    seats: [
      { krs: "0000009831", role: "rada nadzorcza", start: "2024-03-06", end: "2025-01-22", pay: 6720, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej PZU za 2025, s. 10", url: "https://www.pzu.pl/_fileserver/item/1577592", page: "https://www.pzu.pl/relacje-inwestorskie/o-grupie/lad-korporacyjny", crop: "sprawozdanie-pzu_2025-s10-olejniczak", width: 1200, height: 320, reading: "6,72 tys. zł w kolumnie Suma wynagrodzeń (tabela podaje kwoty w tys. zł) = 6 720 zł" } },
      { krs: "0000009831", role: "członek zarządu", start: "2024-09-10", end: "2024-12-30", pay: 0, basis: "sprawozdanie" },
    ],
  },
  {
    id: "yDucfUkvPtib5Ryhuwde", name: "Andrzej Anczykowski", party: "Polska 2050", rz: 80,
    seats: [
      { krs: "0000991780", role: "rada nadzorcza", start: "2025-03-19", pay: 5999, basis: "inny członek" },
    ],
  },
  {
    id: "AR6bJPaFFT9bltRFsC3o", name: "Małgorzata Magdalena Wesołowska", party: "PSL", rz: 78,
    seats: [
      { krs: "0000991780", role: "rada nadzorcza", start: "2025-03-19", pay: 5999, basis: "inny członek" },
    ],
  },
  {
    id: "8Zhwctp8cBNR3XqWtRjU", name: "Leszek Jan Zegzda", party: "KO", rz: 94,
    seats: [
      { krs: "0001072055", role: "rada nadzorcza", start: "2025-09-29", pay: 5614, basis: "inny członek" },
    ],
  },
  {
    id: "x5Ib827vEWjjjwMWamrS", name: "Jacek Żmuda-Trzebiatowski", party: "KO",
    seats: [
      { krs: "0001086684", role: "rada nadzorcza", start: "2025-02-24", pay: 5414, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.powiatbytowski.pl/pliki/powiatbytowski/zalaczniki/18653/zmuda-trzebiatowski-jacek-1.pdf", page: "https://bip.powiatbytowski.pl/artykul/zmuda-trzebiatowski-jacek-17", crop: "oswiadczenie-x5Ib827vEWjjjwMWamrS-2025", width: 1200, height: 337, reading: "pozycja 2) (SIM KZN-Kaszuby): 5 414,29 zł brutto w roku ubiegłym, czyli w 2025 (część VIII tego oświadczenia podaje dochody w 2025 r.); po zaokrągleniu 5 414 zł" } },
    ],
  },
  {
    id: "yRanKXT5ZPFwnTE4zLXD", name: "Tomasz Soliński", party: "KO",
    seats: [
      { krs: "0000912375", role: "rada nadzorcza", start: "2025-10-14", end: "2026-08-26", pay: 4964, basis: "szacunek" },
    ],
  },
  {
    id: "QurlYnOXNTy6SbPlcF2S", name: "Maciej Goniszewski", party: "Polska 2050", rz: 101,
    seats: [
      { krs: "0001086684", role: "rada nadzorcza", start: "2025-04-23", pay: 4406, basis: "inny członek" },
    ],
  },
  {
    id: "1f8shWZ3WYnvabgWlZit", name: "Robert Szwagierczak", party: "PSL",
    seats: [
      { krs: "0000050306", role: "rada nadzorcza", start: "2025-02-17", pay: 4383, basis: "inny członek" },
    ],
  },
  {
    id: "n7T9d73psoa0QulEtXAB", name: "Andrzej Osiniak", party: "KO", rz: 51,
    seats: [
      { krs: "0000906265", role: "rada nadzorcza", start: "2025-10-27", pay: 4294, basis: "inny członek" },
    ],
  },
  {
    id: "Jsh6992etjywKjvejdlL", name: "Edward Fedko", party: "Trzecia Droga", rz: 68,
    seats: [
      { krs: "0000959255", role: "rada nadzorcza", start: "2026-03-11", pay: 3450, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://bip.lubuskie.pl/system/pobierz.php?plik=Fedko_Edward_kolejne.pdf&id=07de68c0f8a1af8685c96be0aa09548c", page: "https://bip.lubuskie.pl/oswiadczenia/343/2541/Edward_Fedko_-_kolejne/", crop: "oswiadczenie-Jsh6992etjywKjvejdlL-2025", width: 1200, height: 341, reading: "dochód w roku 2025: 3 450,00 zł" } },
    ],
  },
  {
    id: "zsR54ixIvkPhf6S5K4nr", name: "Piotr Wasześcik", party: "Polska 2050", rz: 55,
    seats: [
      { krs: "0000928790", role: "rada nadzorcza", start: "2025-09-30", pay: 3413, basis: "widełki", evidence: { title: "Wystąpienie pokontrolne NIK w SIM KZN-Północ z 21.10.2024, s. 10: uchwała nr 08/2021 NZW z 12.05.2021", url: "https://www.nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lgd~p_24_091_202407171232531721212373~id0~01,typ,kj.pdf", page: "https://www.nik.gov.pl/kontrole/P/24/091/LGD/", crop: "uchwala-0000928790-rn", width: 1200, height: 636, reading: "do 0,25 x podstawa (członek Rady): 0,25 x 4 403,78 zł x 3,1 mies. = 3 413 zł, przy założeniu, że wypłacano górną granicę" } },
    ],
  },
  {
    id: "Moy8w4NDB12PLOiwQkJM", name: "Jędrzej Adam Tomella", party: "KO", rz: 61,
    seats: [
      { krs: "0000942410", role: "rada nadzorcza", start: "2025-10-02", pay: 3303, basis: "uchwała", evidence: { title: "Wystąpienie pokontrolne NIK LBY.410.10.3.2024 w SIM „KZN-Toruński”, s. 12 (uchwała Zgromadzenia Wspólników z 1.07.2021)", url: "https://www.nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lby~p_24_091_202407171232531721212373~id2~01,typ,kj.pdf", page: "https://www.nik.gov.pl/kontrole/P/24/091/LBY/", crop: "uchwala-0000942410-rn", width: 1200, height: 1224, reading: "do 0,25 x 4 403,78 zł x 3,0 mies. = 3 303 zł (członek); uchwała podaje pułap, kwota zakłada, że go wypłacono" } },
    ],
  },
  {
    id: "lFrTbAulc60bHkFpq48n", name: "Jarosław Wójcicki", party: "Polska 2050", rz: 97,
    seats: [
      { krs: "0001076629", role: "rada nadzorcza", start: "2025-11-25", pay: 3100, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://spchelm.bip.lubelskie.pl/upload/pliki/j._wojcicki_.pdf", page: "https://spchelm.bip.lubelskie.pl/index.php?id=211", crop: "oswiadczenie-lFrTbAulc60bHkFpq48n-2025", width: 1200, height: 449, reading: "dochód z rady nadzorczej SIM Wschód w roku ubiegłym: 3100,19 zł; oświadczenie z 24.04.2026, więc za 2025 (część VII przechodzi ze s. 3 na s. 4)" } },
    ],
  },
  {
    id: "RuHg90RU27V22dpL721Z", name: "Andrzej Frejno", party: "PSL",
    seats: [
      { krs: "0000087670", role: "rada nadzorcza", start: "2025-10-30", pay: 2369, basis: "oświadczenie", evidence: { title: "Oświadczenie majątkowe za 2025, część VII", url: "https://eurzad.finn.pl/pzgliwice/server/pobierz_rejestry_zalacznik/1239392", page: "https://eurzad.finn.pl/pzgliwice/#!/rejestry/RORVII/10/1/default/_", crop: "oswiadczenie-RuHg90RU27V22dpL721Z-2025", width: 1200, height: 507, reading: "2 369,35 zł, dochód z rady nadzorczej w roku ubiegłym (2025); w radzie od 30.10.2025, czyli za ok. 2 mies." } },
    ],
  },
  {
    id: "pr5IOFqh6IhmnyxR3gk5", name: "Oktawian Pierożyński", party: "Polska 2050", rz: 89,
    seats: [
      { krs: "0001002763", role: "rada nadzorcza", start: "2025-12-05", pay: 1718, basis: "szacunek" },
    ],
  },
  {
    id: "JzUVJ55KWV6yqDLAshr3", name: "Dariusz Lubera", party: "KO",
    seats: [
      { krs: "0000059307", role: "rada nadzorcza", start: "2025-12-15", end: "2026-02-06", pay: 1172, basis: "sprawozdanie", evidence: { title: "Sprawozdanie o wynagrodzeniach Zarządu i Rady Nadzorczej PGE za 2025, s. 9", url: "https://www.gkpge.pl/content/download/5a130841d468927831877d1ea9e8608e/file/10.-sprawozdanie-o-wynagrodzeniach-zarzadu-i-rn-2025-pl.pdf?inLanguage=pol-PL&version=2&contentId=257207", page: "https://www.gkpge.pl/dla-inwestorow/lad-korporacyjny/polityka-wynagrodzen", crop: "sprawozdanie-pge_2025-s9-lubera", width: 1200, height: 540, reading: "1 171,97 zł, kolumna RAZEM, okres 2025.12.05 - 2025.12.31" } },
      { krs: "0000059307", role: "członek zarządu", start: "2025-12-15", pay: 0, basis: "sprawozdanie" },
    ],
  },
  {
    id: "a4O3LHVjRHIpTl3pvI5e", name: "Irena Agata Łucka", party: "KO",
    seats: [
      { krs: "0000994904", role: "rada nadzorcza", start: "2025-12-16", end: "2026-11-13", pay: 602, basis: "inny członek" },
    ],
  },
  {
    id: "QeyRAgPpALMQPUSqI7Nm", name: "Łukasz Marek Skóra", party: "Polska 2050", rz: 60,
    seats: [
      { krs: "0000918262", role: "rada nadzorcza", start: "2025-12-22", pay: 585, basis: "inny członek" },
    ],
  },
  {
    id: "NP9t5eXY4Oc56Ck8zbtb", name: "Adam Halwa", party: "PSL", rz: 4,
    seats: [
      { krs: "0000392868", role: "członek zarządu", start: "2026-10-02", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "rAt02xQmvSpvhYbQKH8q", name: "Adrian Tumidański", party: "PSL", rz: 38,
    seats: [
      { krs: "0000142644", role: "członek zarządu", start: "2026-07-31", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "nV4rXzTW9cvUm22UBDb4", name: "Agnieszka Barbara Stolarczyk", party: "PSL",
    seats: [
      { krs: "0000025769", role: "rada nadzorcza", start: "2024-06-07", end: "2024-06-27", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "vEMXZosRd6rizkNVY8IP", name: "Andrzej Janusz Gembara", party: "PSL", rz: 145,
    seats: [
      { krs: "0000086641", role: "rada nadzorcza", start: "2026-10-09", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "Sa8KP3YKB0Po7OVBb0Rm", name: "Anna Drobek", party: "Lewica", rz: 182,
    seats: [
      { krs: "0000167073", role: "rada nadzorcza", start: "2026-05-26", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "dODvGDKfGVaMl5lmysWd", name: "Anna Magdalena Czarnowska", party: "KO", rz: 183,
    seats: [
      { krs: "0000195933", role: "rada nadzorcza", start: "2026-02-23", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "baE18dV3SKaJCoGTZcYZ", name: "Antoni Dragan", party: "Lewica",
    seats: [
      { krs: "0000049387", role: "rada nadzorcza", start: "2026-05-29", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "j3R6MAfDYQaTNmfoG2dm", name: "Bartosz Margul", party: "KO", rz: 98,
    seats: [
      { krs: "0001076629", role: "rada nadzorcza", start: "2026-04-07", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "oMNyUPbZ6YgmjfMbbbfB", name: "Bartłomiej Opaliński", party: "PSL",
    seats: [
      { krs: "0000094881", role: "wiceprezes zarządu", start: "2026-07-15", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "50X4WMmpqA1CFMLWf4GR", name: "Danuta Krystyna Wawrowska", party: "KO", rz: 197,
    seats: [
      { krs: "0000052733", role: "rada nadzorcza", start: "2026-09-18", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "Eim6JBCnU9bhyf2Bb599", name: "Dariusz Frejman", party: "Lewica", rz: 185,
    seats: [
      { krs: "0000082137", role: "rada nadzorcza", start: "2026-05-13", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "UtugUN6vBhw6LEApKD74", name: "Eliza Głowacka-Szprot", party: "PSL",
    seats: [
      { krs: "0000394569", role: "wiceprezes zarządu", start: "2026-08-24", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "ckLD0ZR0CnlvCrP0hgqP", name: "Ewelina Kotkowska", party: "Lewica", rz: 193,
    seats: [
      { krs: "0000033018", role: "rada nadzorcza", start: "2026-02-23", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "t0w8RlIi8GLn4P42qGOJ", name: "Grzegorz Czajka", party: "PSL", rz: 73,
    seats: [
      { krs: "0000967973", role: "rada nadzorcza", start: "2026-08-13", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "PN0QO3y3h7w9RgWNG3bd", name: "Irena Teresa Krzyszkiewicz", party: "KO", rz: 137,
    seats: [
      { krs: "0000099256", role: "członek zarządu", start: "2026-07-24", pay: 0, basis: "widełki" },
    ],
  },
  {
    id: "GBqZ3hQe59kYLwOxCUbm", name: "Jacek Nowak", party: "PSL", rz: 28,
    seats: [
      { krs: "0000051416", role: "wiceprezes zarządu", start: "2026-07-06", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "Mtrqm6RgGt7N7B5KK4mD", name: "Jan Andrykiewicz", party: "PSL", rz: 144,
    seats: [
      { krs: "0000086641", role: "rada nadzorcza", start: "2026-10-09", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "eYWyS3xRX8owJNFvvuC5", name: "Janusz Przetacznik", party: "Lewica",
    seats: [
      { krs: "0000144370", role: "rada nadzorcza", start: "2026-06-09", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "KKh8Z22pRFfyW65c5s7i", name: "Jarosław Adam Babiec", party: "Polska 2050", rz: 72,
    seats: [
      { krs: "0000967973", role: "rada nadzorcza", start: "2026-08-13", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "iZNasvexbSjgNSlh0uDu", name: "Jerzy Domański", party: "Lewica",
    seats: [
      { krs: "0000075953", role: "rada nadzorcza", start: "2026-09-24", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "cx2LuBgzpsxXOZQ0ouUb", name: "Jędrzej Jankowski-Guzy", party: "Lewica",
    seats: [
      { krs: "0000010696", role: "członek zarządu", start: "2026-01-21", pay: 0, basis: "widełki" },
    ],
  },
  {
    id: "8tRX3NhcrFICDEQAeJKT", name: "Katarzyna Jędruszczak", party: "KO",
    seats: [
      { krs: "0000062594", role: "rada nadzorcza", start: "2025-12-31", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "gG3Unq2SbSFZjffxuI9p", name: "Krystian Rafał Ulbin", party: "KO", rz: 146,
    seats: [
      { krs: "0000108417", role: "prezes zarządu", start: "2026-07-27", pay: 0, basis: "widełki" },
    ],
  },
  {
    id: "U4qGBO4MOD96yz61lJ9h", name: "Krzysztof Bil-Jaruzelski", party: "Lewica", rz: 184,
    seats: [
      { krs: "0000037873", role: "rada nadzorcza", start: "2026-06-15", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "IjpbUfURDSHkA3UhfOhF", name: "Krzysztof Piotr Wojciechowski", party: "PSL", rz: 66,
    seats: [
      { krs: "0000981070", role: "prezes zarządu", start: "2026-08-20", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "1JREMCswnoZ6aAp4qJwQ", name: "Leszek Kukla", party: "KO", rz: 71,
    seats: [
      { krs: "0000967973", role: "rada nadzorcza", start: "2026-08-13", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "pGf1gLd9E5K9Wz9wYD2d", name: "Magdalena Roguska", party: "KO",
    seats: [
      { krs: "0000062594", role: "rada nadzorcza", start: "2024-01-31", end: "2024-03-14", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "a3wXDv5QJo6WowaylWKK", name: "Marcin Adam Karlik", party: "Polska 2050", rz: 46,
    seats: [
      { krs: "0000852149", role: "rada nadzorcza", start: "2026-02-25", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "opev2Zf2gu4pYtQ6ylmP", name: "Marcin Bartłomiej Skorupiński", party: "PSL", rz: 167,
    seats: [
      { krs: "0000019193", role: "rada nadzorcza", start: "2026-02-10", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "m2KwrIzahKgk22hxP6j4", name: "Marcin Borys", party: "KO", rz: 64,
    seats: [
      { krs: "0000953679", role: "rada nadzorcza", start: "2026-07-07", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "CFJf0NTkw6tLuzo4Gc4Q", name: "Marcin Ciężkowski", party: "PSL",
    seats: [
      { krs: "0000025769", role: "rada nadzorcza", start: "2026-07-09", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "T5wGaT0OGz8EGF9zMmYH", name: "Marcin Szesza", party: "KO",
    seats: [
      { krs: "0000947999", role: "rada nadzorcza", start: "2026-02-27", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "1uamGQyzcrr4Y3O9NOks", name: "Marek Budzich", party: "Lewica", rz: 140,
    seats: [
      { krs: "0000027151", role: "rada nadzorcza", start: "2026-07-22", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "gdcuJnD9u4roUp9xYRRk", name: "Marek Marcin Słowiński", party: "PSL",
    seats: [
      { krs: "0000058058", role: "rada nadzorcza", start: "2024-02-29", end: "2024-08-13", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "vwTAsQFrFYfmCEz6JQwP", name: "Marek Widuch", party: "Lewica", rz: 169,
    seats: [
      { krs: "0000037568", role: "rada nadzorcza", start: "2026-03-10", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "y60DLdtT0DPIMfzoG9qa", name: "Mariusz Przybyszewski", party: "Trzecia Droga", rz: 75,
    seats: [
      { krs: "0000977492", role: "prezes zarządu", start: "2026-07-06", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "jMErO9420qBLHRAGFUkG", name: "Marta Panicz-Szajnkenig", party: "PSL", rz: 27,
    seats: [
      { krs: "0000051416", role: "prezes zarządu", start: "2026-07-06", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "2GG7U0nS4cWRiXs28C6V", name: "Mateusz Gołębiewski", party: "PSL",
    seats: [
      { krs: "0000033744", role: "członek zarządu", start: "2026-07-09", pay: 0, basis: "widełki" },
    ],
  },
  {
    id: "ZvnyYDwK1p4Sdn1LKzwS", name: "Mateusz Popławski", party: "KO",
    seats: [
      { krs: "0000980496", role: "rada nadzorcza", start: "2026-07-31", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "C2hTk2rMiATmM5ko9vXE", name: "Małgorzata Czwarno-Sieroń", party: "KO", rz: 157,
    seats: [
      { krs: "0000004324", role: "rada nadzorcza", start: "2026-07-27", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "zvjnJ5BJTHRRr3lqmt84", name: "Michał Dziubak", party: "PSL", rz: 214,
    seats: [
      { krs: "0000109815", role: "rada nadzorcza", start: "2026-05-19", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "o2HSy7WYRhpgaMtVeArW", name: "Paweł Grzegorz Kołodziejski", party: "Lewica",
    seats: [
      { krs: "0000056031", role: "rada nadzorcza", start: "2026-07-14", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "aC0Bx3iN0EARMO52vCwi", name: "Paweł Patryk Pudłowski", party: "KO", rz: 15,
    seats: [
      { krs: "0000015525", role: "rada nadzorcza", start: "2026-06-03", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "NfUSSbzyataxW1CM3Ymc", name: "Paweł Wojtunik", party: "KO", rz: 151,
    seats: [
      { krs: "0000028860", role: "członek zarządu", start: "2026-04-07", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "ScOlMBLsPD9Y1smej3xO", name: "Piotr Kraczkowski", party: "KO", rz: 11,
    seats: [
      { krs: "0000085139", role: "członek zarządu", start: "2026-07-08", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "9z8HByVjTn8xiiLVjwbp", name: "Piotr Ludomir Szymanek", party: "PSL",
    seats: [
      { krs: "0000012483", role: "rada nadzorcza", start: "2024-03-18", end: "2024-06-13", pay: 0, basis: "sprawozdanie" },
    ],
  },
  {
    id: "vSoFNbhwuaSvvG84MlcW", name: "Radosław Kycia", party: "PSL",
    seats: [
      { krs: "0000029621", role: "prokurent", start: "2026-11-19", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "Ee313K2H7aV7Vdz1JABh", name: "Rafał Krzemień", party: "KO",
    seats: [
      { krs: "0000007411", role: "prezes zarządu", start: "2024-04-16", end: "2024-11-15", pay: 0, basis: "widełki" },
    ],
  },
  {
    id: "HwWWwvOqv55OvgzLYRCZ", name: "Renata Anna Kwiatkowska", party: "PSL", rz: 14,
    seats: [
      { krs: "0000233164", role: "członek zarządu", start: "2026-05-28", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "VaMWuQKoS2P0pvGEXm6T", name: "Robert Cezary Szczepański", party: "Polska 2050", rz: 91,
    seats: [
      { krs: "0001005022", role: "rada nadzorcza", start: "2026-03-02", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "4NbGEKQ6W4sR7CCRlADa", name: "Sebastian Tomasz Trzeszkowski", party: "Lewica", rz: 45,
    seats: [
      { krs: "0000852149", role: "rada nadzorcza", start: "2026-02-25", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "Dmz4BtSpEFGFJIDY0jQ4", name: "Sylwia Jaskulska", party: "PSL", rz: 155,
    seats: [
      { krs: "0000064518", role: "rada nadzorcza", start: "2026-06-03", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "piCJ6QTlpcYOnNrcUIBo", name: "Sławomir Krawczyk", party: "PSL", rz: 31,
    seats: [
      { krs: "0000075325", role: "wiceprezes zarządu", start: "2026-10-07", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "zowKYMFddAE3YzyMw9py", name: "Sławomir Piotr Jaskólski", party: "Trzecia Droga", rz: 22,
    seats: [
      { krs: "0000505781", role: "rada nadzorcza", start: "2026-07-02", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "7NfYAeCGlZcfeZ0eztio", name: "Tadeusz Aziewicz", party: "KO", rz: 179,
    seats: [
      { krs: "0000082699", role: "rada nadzorcza", start: "2026-07-31", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "djbT5mteVxSTZbYCAmxY", name: "Tomasz Daros", party: "KO", rz: 70,
    seats: [
      { krs: "0000960339", role: "rada nadzorcza", start: "2026-09-11", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "6sAT5B6cj2gw034rNnWs", name: "Tomasz Lech Sieniutycz", party: "Lewica",
    seats: [
      { krs: "0000124925", role: "rada nadzorcza", start: "2026-06-15", pay: 0, basis: "inny członek" },
    ],
  },
  {
    id: "j8tiNgyMOBelwDUM8gRl", name: "Tomasz Sadzyński", party: "KO", rz: 170,
    seats: [
      { krs: "0000037568", role: "rada nadzorcza", start: "2026-03-10", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "LIzwBdJ092o8y0RROJVs", name: "Tomasz Sielicki", party: "PSL",
    seats: [
      { krs: "0001094511", role: "rada nadzorcza", start: "2024-03-15", end: "2024-09-19", pay: 0, basis: "oświadczenie" },
    ],
  },
  {
    id: "6KsSNATo8L3HRA1cFoyS", name: "Tomasz Smolarz", party: "KO",
    seats: [
      { krs: "0000059084", role: "rada nadzorcza", start: "2026-11-16", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "phsP6bgRZdhUl5re9EFT", name: "Witold Pahl", party: "KO", rz: 132,
    seats: [
      { krs: "0000027471", role: "rada nadzorcza", start: "2026-08-03", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "dGiFrp89Gpp52L1IEEgO", name: "Wojciech Legawiec", party: "PSL", rz: 139,
    seats: [
      { krs: "0000084678", role: "rada nadzorcza", start: "2026-08-19", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "KuZFgY2LQnUrE0P1fgJ8", name: "Łukasz Beniamin Kaliński", party: "Trzecia Droga", rz: 23,
    seats: [
      { krs: "0000505781", role: "rada nadzorcza", start: "2026-07-02", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "L2SeuGcfvSIibrZxtArP", name: "Łukasz Mirosław Gieroń", party: "KO",
    seats: [
      { krs: "0000056964", role: "rada nadzorcza", start: "2026-05-13", pay: 0, basis: "uchwała" },
    ],
  },
  {
    id: "CKJ59mk6K2AwozTl0Yvu", name: "Łukasz Sztubecki", party: "PSL", rz: 36,
    seats: [
      { krs: "0000085336", role: "prezes zarządu", start: "2026-09-25", pay: 0, basis: "szacunek" },
    ],
  },
  {
    id: "MMqb1c6h7SR8LAaW2jZz", name: "Łukasz Żelewski", party: "KO",
    seats: [
      { krs: "0000023302", role: "rada nadzorcza", start: "2026-02-09", pay: 0, basis: "inny członek" },
    ],
  },
];
