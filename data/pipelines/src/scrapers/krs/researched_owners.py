"""Public owners nothing the pipeline reads can name, found by hand.

KRS names the shareholders of a spółka akcyjna only when there is exactly one,
so an SA held by Poczta Polska and Asseco, or by a city and its voivodeship,
reads as owned by nobody, and REGON's code covers few of them; nor does it
name a shareholder under 10% of a spółka z o.o. Each company here was found by
`CompaniesLikelyPublic` - several people on the site worked there, all of them
scored as koryciarz - or, for SIM "KZN-Wielkopolska", by the BIP NIP list, or
for Wodociągi i Kanalizacja-Zgierz by Szymon asking about it, or for PCO,
PIT-RADWAR and Dezamet by the defence sector (`obronnosc`), or for Energa
Elektrownie Ostrołęka by a reader's note that its owner was missing, or for the
state groups' listed and dispersed S.A.s by the count of people on several state
supervisory boards - and its owners were then read off a source that says so,
given beside it: the company's own shareholder page, its parent's group page, a
stock-exchange disclosure, a NIK audit, a ministry's answer to the Sejm, a
voivodeship's or city's own page, the court gazette (MSiG), the press where
nothing better exists.

Owners are written the way an odpis writes them, so that `CompaniesKRS` treats
them like one: a company by its KRS number becomes an ownership edge, which
also carries the flag down to whatever it owns in turn (Grupa CZH's terminals,
PZU Zdrowie's clinics, the KOWR breeding farms' Green Lab), and a gmina,
powiat, województwo or the Treasury is resolved by name with `JstIndex`.
A public body with neither (KOWR, KZN, PARP) is named for the record only.

Every company here is public by the site's rule - any public stake, minority
included - so `CompaniesKRS` marks it public whatever the owners resolve to.
A mutual insurer (TUW) a state group holds counts the same (decision on
2026-11-19), and so does one a public-law fund holds, KRUS's contribution fund
being a public owner (decision on 2026-11-24). Checked 2026-10-09, the three
defence companies 2026-10-20, Energa Elektrownie Ostrołęka 2026-10-30, the 31
the likely-public read found 2026-11-19, the KRUS fund's two mutuals and the
companies Szymon asked about 2026-11-29, the state groups' S.A.s 2026-12-08,
the last of PGZ's, two found on Każdy Musi Gdzieś Pracować, eight research
institutes and the leads still open 2026-12-23; a sale changes it, so a source
older than a year or two is worth reading again before a page quotes it.
"""

import dataclasses


@dataclasses.dataclass(frozen=True)
class ResearchedOwner:
    #: As an odpis would write it - the name a gmina or the Treasury is resolved
    #: by, and the record of who a company is.
    name: str
    krs: str | None = None
    share: str | None = None


@dataclasses.dataclass(frozen=True)
class Researched:
    owners: tuple[ResearchedOwner, ...]
    source: str


@dataclasses.dataclass(frozen=True)
class Founded:
    """Who set up a foundation or association, where a public body did."""

    founders: tuple[ResearchedOwner, ...]
    source: str


@dataclasses.dataclass(frozen=True)
class FundHolder:
    """Who stands behind an owner the register names without a KRS number."""

    fund: str
    holder: ResearchedOwner
    source: str


#: ARP's stake in the companies it supervises, off its own list of 2026-12-31.
#: Left out: those written out below or naming ARP in the register, and
#: Hawe Telekom S.A., whose number was not found (the sp. z o.o. of that name,
#: struck off on 2026-11-04, was Mediatel's).
ARP_SUPERVISED = {
    "0000245701": "89.58%",  # Polska Grupa Opakowaniowa Opakomet
    "0000055912": "99.44%",  # Agencja Kapitałowo-Rozliczeniowa
    "0000127140": "92.50%",  # Centrum Produkcyjne Pneumatyki "Prema"
    "0000146925": "91.67%",  # Chemar, bankrupt
    "0000049427": "95%",  # Zakłady Górniczo-Metalowe "Zębiec"
    "0000079235": "94.70%",  # Inofama
    "0000219532": "89.22%",  # Kopalnia Soli "Kłodawa"
    "0000107922": "90.39%",  # Zakład Tworzyw Sztucznych "Artgos"
    "0000070851": "92.2%",  # Bydgoskie Zakłady Przemysłu Gumowego "Stomil"
    "0000320810": "86.59%",  # Warszawskie Zakłady Mechaniczne "PZL-WZM"
    "0000069315": "79.20%",  # Fabryka Przewodów Energetycznych
    "0000043944": "52.16%",  # Dolnośląska Agencja Rozwoju Regionalnego
    "0000049617": "35.64%",  # Agencja Rozwoju Regionalnego "MARR"
    "0000055025": "24.31%",  # Agencja Rozwoju Regionalnego "Agroreg"
    "0000044181": "1.22%",  # Tarnowska Agencja Rozwoju Regionalnego
    "0000407094": "11.40%",  # Creotech Instruments, listed
    "0001177677": "6.23%",  # Creotech Quantum, listed
    "0000069600": "0.51%",  # Zakłady Przemysłu Wełnianego "Krepol"
    "0000245948": "99.38%",  # Stocznia Marynarki Wojennej, bankrupt
    "0000060409": "8.81%",  # Stocznia Gdynia, bankrupt
    "0000106418": "9.04%",  # Przedsiębiorstwo Ceramiki Budowlanej
    "0000038544": "2.86%",  # Zakłady Metalurgiczne "Skawina"
}

#: Companies of the PGZ group, off its own list of 2026-12-31, which gives no
#: shares. Left out as above.
PGZ_COMPANIES = (
    "0000010696",  # H. Cegielski - Poznań
    "0000041811",  # Mesko
    "0000071223",  # Wytwórnia Sprzętu Komunikacyjnego "PZL-Kalisz"
    "0000294799",  # Wojskowe Zakłady Motoryzacyjne
    "0000295769",  # Ośrodek Badawczo-Rozwojowy Centrum Techniki Morskiej
    "0000296096",  # Wojskowe Zakłady Łączności nr 1
    "0000296158",  # Wojskowe Zakłady Elektroniczne
    "0000303109",  # Wojskowe Centralne Biuro Konstrukcyjno-Technologiczne
    "0000309337",  # Wojskowe Zakłady Uzbrojenia
)

ARP = ResearchedOwner("AGENCJA ROZWOJU PRZEMYSŁU S.A.", "0000037957")
PFR = ResearchedOwner("POLSKI FUNDUSZ ROZWOJU S.A.", "0000466256")
PGZ = ResearchedOwner("POLSKA GRUPA ZBROJENIOWA S.A.", "0000489456")
GRUPA_AZOTY = ResearchedOwner("GRUPA AZOTY S.A.", "0000075450")
KGHM = ResearchedOwner("KGHM POLSKA MIEDŹ S.A.", "0000023302")
ORLEN = ResearchedOwner("ORLEN S.A.", "0000028860")
PZU = ResearchedOwner("POWSZECHNY ZAKŁAD UBEZPIECZEŃ S.A.", "0000009831")
GPW = ResearchedOwner("GIEŁDA PAPIERÓW WARTOŚCIOWYCH W WARSZAWIE S.A.", "0000082312")
ENEA = ResearchedOwner("ENEA S.A.", "0000012483")
SKARB_PANSTWA = ResearchedOwner("SKARB PAŃSTWA")
KRUS_FUND = ResearchedOwner("FUNDUSZ SKŁADKOWY UBEZPIECZENIA SPOŁECZNEGO ROLNIKÓW")
#: A state legal person outside KRS, so it draws no edge.
LUKASIEWICZ = ResearchedOwner("CENTRUM ŁUKASIEWICZ")

RESEARCHED_OWNERS: dict[str, Researched] = {
    # An entry written out below wins over these two lists.
    **{
        krs: Researched(
            (dataclasses.replace(ARP, share=share),),
            "https://arp.pl/pl/jak-dzialamy/grupa-arp/nadzor-wlascicielski/",
        )
        for krs, share in ARP_SUPERVISED.items()
    },
    **{krs: Researched((PGZ,), "https://grupapgz.pl/spolki/") for krs in PGZ_COMPANIES},
    # POSTDATA S.A. (Bydgoszcz), Poczta Polska's IT company.
    "0000117218": Researched(
        (
            ResearchedOwner("POCZTA POLSKA S.A.", "0000334972", "51%"),
            ResearchedOwner("ASSECO POLAND S.A.", "0000033391", "49%"),
        ),
        "https://www.poczta-polska.pl/o-firmie/grupa-pp/postdata-s-a/",
    ),
    # PZU ZDROWIE S.A.: PZU's own 80% plus PZU Życie's 20%. Its clinics
    # (Elvita Jaworzno III, Centrum Medyczne Medica Płock) follow it.
    "0000395215": Researched(
        (
            ResearchedOwner("POWSZECHNY ZAKŁAD UBEZPIECZEŃ S.A.", "0000009831", "80%"),
            ResearchedOwner(
                "POWSZECHNY ZAKŁAD UBEZPIECZEŃ NA ŻYCIE S.A.", "0000030211", "20%"
            ),
        ),
        "https://www.pzu.pl/grupa-pzu/o-nas/struktura-grupy",
    ),
    # GRUPA CZH S.A. (formerly Centrala Zaopatrzenia Hutnictwa). Its terminals
    # at Sławków and the Obroki wholesale market follow it.
    "0000075706": Researched(
        (
            dataclasses.replace(ARP, share="76%"),
            ResearchedOwner("SKARB PAŃSTWA", share="11%"),
        ),
        "https://czh.pl/o-firmie/historia/",
    ),
    # FUNDUSZ TRANSFORMACJI WOJEWÓDZTWA ŚLĄSKIEGO S.A.
    "0001055483": Researched(
        (
            ResearchedOwner("SKARB PAŃSTWA", share="99.85%"),
            dataclasses.replace(ARP, share="0.15%"),
        ),
        "https://ftws.pl/o-nas/akcjonariusze/",
    ),
    # PORT LOTNICZY LUBLIN S.A.
    "0000092480": Researched(
        (
            ResearchedOwner("GMINA LUBLIN", share="51.5%"),
            ResearchedOwner("WOJEWÓDZTWO LUBELSKIE", share="46.8%"),
            ResearchedOwner("GMINA MIEJSKA ŚWIDNIK", share="1.7%"),
            ResearchedOwner("POWIAT ŚWIDNICKI"),
        ),
        "https://www.lubelskie.pl/aktualnosci/unijna-dotacja-nie-odleci-z-lubelskiego-lotniska/",
    ),
    # PORT LOTNICZY WROCŁAW S.A.
    "0000086071": Researched(
        (
            ResearchedOwner("GMINA WROCŁAW", share="49.15%"),
            ResearchedOwner("WOJEWÓDZTWO DOLNOŚLĄSKIE", share="31.11%"),
            # The state enterprise, struck off since it became this company.
            ResearchedOwner("POLSKIE PORTY LOTNICZE S.A.", "0001025154", "19.74%"),
        ),
        "https://airport.wroclaw.pl/en/about-company/",
    ),
    # GÓRNOŚLĄSKIE TOWARZYSTWO LOTNICZE S.A., Katowice Airport, after the
    # voivodeship and the city bought out Węglokoks in 2025.
    "0000023650": Researched(
        (
            ResearchedOwner("WOJEWÓDZTWO ŚLĄSKIE", share="61.2%"),
            ResearchedOwner("MIASTO KATOWICE", share="21.0%"),
            ResearchedOwner("POLSKIE PORTY LOTNICZE S.A.", "0001025154", "17.3%"),
        ),
        "https://sfpp.org.pl/2025/11/24/wojewodztwo-slaskie-i-katowice-przejmuja-wiekszosciowe-udzialy-w-lotnisku-pyrzowice/",
    ),
    # TS PODBESKIDZIE S.A.
    "0000390966": Researched(
        (ResearchedOwner("GMINA BIELSKO-BIAŁA", share="65%"),),
        "https://tomygorale.pl/wladze-podbeskidzia-prezes-wlasciciel-to-my-gorale/",
    ),
    # WKS ŚLĄSK WROCŁAW S.A., bought back by the city.
    "0000070008": Researched(
        (ResearchedOwner("GMINA WROCŁAW", share="99.11%"),),
        "https://www.radiowroclaw.pl/articles/view/53180/Miasto-ponownie-kontroluje-Slask-Wroclaw-Jest-nowy-udzialowiec",
    ),
    # ZAKSA S.A., the volleyball club (on the site as "ZAK").
    "0000195237": Researched(
        (
            ResearchedOwner(
                "GRUPA AZOTY ZAKŁADY AZOTOWE KĘDZIERZYN S.A.", "0000008993", "91.67%"
            ),
        ),
        "https://zaksa.pl/poznaj-mnie-lepiej-grupa-azoty-zaklady-azotowe-kedzierzyn-s-a/",
    ),
    # GRUPA AZOTY ZAKŁADY AZOTOWE KĘDZIERZYN S.A.
    "0000008993": Researched(
        (dataclasses.replace(GRUPA_AZOTY, share="93.48%"),),
        "https://zak.grupaazoty.com/spolka/akcjonariat",
    ),
    # GRUPA AZOTY POLYOLEFINS S.A. (Police), as of its 2021-22 capital increase.
    "0000577195": Researched(
        (
            ResearchedOwner(
                'GRUPA AZOTY ZAKŁADY CHEMICZNE "POLICE" S.A.', "0000015501", "34.41%"
            ),
            dataclasses.replace(GRUPA_AZOTY, share="30.52%"),
            ResearchedOwner("ORLEN S.A.", "0000028860", "17.3%"),
        ),
        "https://www.money.pl/gielda/zch-police-obejma-akcje-grupy-azoty-polyolefins-za-334-97-mln-zl-6512920674834049a.html",
    ),
    # FABRYKA KOTŁÓW "SEFAKO" S.A.
    "0000029367": Researched(
        (
            ResearchedOwner(
                'TOWARZYSTWO FINANSOWE "SILESIA" SP. Z O.O.', "0000002710", "95.97%"
            ),
        ),
        "https://sedziszow.pl/aktualnosci/fabryka-kotlow-sefako-s-a-ma-nowego-wlasciciela/",
    ),
    # TRAKCJA S.A., taken over by PKP PLK in 2022-24.
    "0000084266": Researched(
        (
            ResearchedOwner("PKP POLSKIE LINIE KOLEJOWE S.A.", "0000037568", "88.39%"),
            dataclasses.replace(ARP, share="5.57%"),
        ),
        "https://www.plk-sa.pl/o-spolce/biuro-prasowe/informacje-prasowe/szczegoly/plk-podpisaly-umowe-objecia-akcji-firmy-trakcja-sa-7222",
    ),
    # TORPOL S.A.: CPK bought TF Silesia's 38%.
    "0000407013": Researched(
        (
            ResearchedOwner(
                "CENTRALNY PORT KOMUNIKACYJNY SP. Z O.O.", "0000759991", "38%"
            ),
        ),
        "https://www.biznesradar.pl/a/115053,cpk-zawarl-przedwstepna-umowe-kupna-38-akcji-torpolu",
    ),
    # WARYŃSKI S.A. GRUPA HOLDINGOWA, through PGZ's MARS FIZ.
    "0000099611": Researched(
        (dataclasses.replace(PGZ, share=">90%"),),
        "https://www.warynski.pl/o-nas/akcjonariusze/",
    ),
    # MS WARYŃSKI DEVELOPMENT S.A.: Waryński's alone until 2013. The register
    # files it as Waryński's dependent company (KSH art. 21(1)) and gives no
    # share. The companies it builds through follow it.
    "0000410394": Researched(
        (ResearchedOwner("WARYŃSKI S.A. GRUPA HOLDINGOWA", "0000099611"),),
        "https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/0000410394?rejestr=P&format=json",
    ),
    # CENTRUM BANKOWO-FINANSOWE "NOWY ŚWIAT" S.A., PGZ's since 2022.
    "0000044482": Researched(
        (dataclasses.replace(PGZ, share="90%"),),
        "https://pl.wikipedia.org/wiki/Centrum_Bankowo-Finansowe_%E2%80%9ENowy_%C5%9Awiat%E2%80%9D",
    ),
    # CENTRUM GIEŁDOWE S.A.
    "0000035062": Researched(
        (
            ResearchedOwner(
                'CENTRUM BANKOWO-FINANSOWE "NOWY ŚWIAT" S.A.', "0000044482", "59.49%"
            ),
            ResearchedOwner(
                "GIEŁDA PAPIERÓW WARTOŚCIOWYCH W WARSZAWIE S.A.", "0000082312", "24.79%"
            ),
            ResearchedOwner(
                "KRAJOWY DEPOZYT PAPIERÓW WARTOŚCIOWYCH S.A.", "0000081582", "15.72%"
            ),
        ),
        "https://pl.wikipedia.org/wiki/Centrum_Gie%C5%82dowe",
    ),
    # PCO S.A., military optics: PGZ's, the rest its employees'. Its own
    # companies (Łucznik, Zakłady Mechaniczne "Tarnów") follow it.
    "0000169830": Researched(
        (dataclasses.replace(PGZ, share="91.48%"),),
        "https://pcosa.com.pl/pl/dla-akcjonariuszy",
    ),
    # PIT-RADWAR S.A., military radars. Its page says it belongs to PGZ and
    # gives no share.
    "0000297470": Researched(
        (PGZ,),
        "https://www.pitradwar.com/o-firmie",
    ),
    # ZURAD, radar equipment: PIT-RADWAR's until it took the company over on
    # 2026-08-25.
    "0000211833": Researched(
        (ResearchedOwner("PIT-RADWAR S.A.", "0000297470", "100%"),),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000211833?rejestr=P&format=json",
    ),
    # WOJSKOWE ZAKŁADY LOTNICZE NR 4: the Treasury's alone until 2014, then in
    # PGZ's group with the Treasury still a shareholder, until nr 2 took it over
    # in 2020.
    "0000295379": Researched(
        (PGZ, SKARB_PANSTWA),
        "https://nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,kgp~p_21_015_202102181033501613640830~id0~01,typ,kj.pdf",
    ),
    # Nr 1 and nr 2: public already, by a hardcoded list, with no owner but the
    # Treasury their articles still name. The shares are of 2021; the Treasury
    # put its last 0.34% and 0.41% into PGZ in 2024
    # (gov.pl/web/aktywa-panstwowe/zbycie-pakietow-akcji-skarbu-panstwa).
    "0000295398": Researched(
        (dataclasses.replace(PGZ, share="94.06%"),),
        "https://nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,kgp~p_21_015_202102181033501613640830~id0~01,typ,kj.pdf",
    ),
    "0000295719": Researched(
        (dataclasses.replace(PGZ, share="86.86%"),),
        "https://nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,kgp~p_21_015_202102181033501613640830~id0~01,typ,kj.pdf",
    ),
    # ZAKŁADY METALOWE "DEZAMET" S.A., artillery ammunition.
    "0000044261": Researched(
        (
            dataclasses.replace(PGZ, share="45.99%"),
            ResearchedOwner("MESKO S.A.", "0000041811", "39.94%"),
        ),
        "https://dezamet.com.pl/dla-akcjonariuszy-2/struktura-wlasnosciowa",
    ),
    # ZAKŁADY MECHANICZNE "TARNÓW" S.A., in the PGZ group.
    "0000036320": Researched(
        (
            ResearchedOwner("PCO S.A.", "0000169830", "66.6%"),
            ResearchedOwner("PIT-RADWAR S.A.", "0000297470", "23.08%"),
            ResearchedOwner("POLSKI HOLDING OBRONNY SP. Z O.O.", "0000027151", "3.17%"),
        ),
        "https://zmt.tarnow.pl/pl/o-firmie/dla-akcjonariuszy/akcjonariat",
    ),
    # PRZEDSIĘBIORSTWO ZBOŻOWO-MŁYNARSKIE "PZZ" W STOISŁAWIU S.A.: the Treasury
    # left the register in 2013 by selling 70% to Krajowa Spółka Cukrowa.
    "0000306013": Researched(
        (ResearchedOwner("KRAJOWA GRUPA SPOŻYWCZA S.A.", "0000084678", "70%"),),
        "https://ekoszalin.pl/artykul/3240-Prywatyzacja-PZZ-Stoislaw",
    ),
    # TOWARZYSTWO BUDOWNICTWA SPOŁECZNEGO "KRAK-SYSTEM" S.A.
    "0000080611": Researched(
        (
            ResearchedOwner('PBP "CHEMOBUDOWA - KRAKÓW" S.A.', "0000035770", "83.0%"),
            ResearchedOwner("GMINA MIEJSKA KRAKÓW", share="17.0%"),
        ),
        "https://krak-system.com.pl/o-spolce/akcjonariat/",
    ),
    # ENERGOMONTAŻ-PÓŁNOC GDYNIA S.A., in ARP's Grupa Przemysłowa Baltic (NIK).
    "0000563117": Researched(
        (
            ResearchedOwner(
                "GRUPA PRZEMYSŁOWA BALTIC SP. Z O.O.", "0000500263", "96.9%"
            ),
            dataclasses.replace(ARP, share="3.1%"),
        ),
        "https://bip.nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,kap~p_22_081_202302081129291675852169~id0~01,typ,kj.pdf",
    ),
    # TRANSGAZ S.A. (Zalesie): PKP Cargo Connect appoints three of the five
    # supervisory board members; the split of the shares is not published.
    "0000061159": Researched(
        (ResearchedOwner("PKP CARGO CONNECT SP. Z O.O.", "0000006291"),),
        "https://wydarzenia.interia.pl/kraj/news-skad-gaz-bierze-polski-gaz-i-kto-teraz-rzadzi-w-transgazie,nId,7898680",
    ),
    # PRZEDSIĘBIORSTWO USŁUG KOMUNALNYCH S.A. (Kalisz): the city's minority,
    # the rest its staff.
    "0000130027": Researched(
        (ResearchedOwner("MIASTO KALISZ", share="39.84%"),),
        "https://www.faktykaliskie.info/artykul/58565,mieszkania-autobusy-i-piekarnia-przeglad-kaliskich-spolek",
    ),
    # PREZERO BIELSKO-BIAŁA S.A., the city's cleaning company, sold to SITA
    # (now PreZero) but for this: the city's report on 2025, p. 81.
    "0000033616": Researched(
        (ResearchedOwner("GMINA BIELSKO-BIAŁA", share="38.98%"),),
        "https://bielsko-biala.pl/sites/default/files/2026-07/1-raport-za-rok-2025.pdf",
    ),
    # ELEKTROCIEPŁOWNIA BIAŁYSTOK S.A., merged into Enea Wytwarzanie in 2014.
    "0000023369": Researched(
        (ResearchedOwner("ENEA WYTWARZANIE S.A.", "0000060541", "100%"),),
        "https://ir.enea.pl/pr/291347/polaczenie-enea-wytwarzanie-s-a-z-elektrocieplownia-bialystok-s-a-elektrowniami-wodnymi-sp-z-o-o-i-dobitt-energia-sp-z-o-o",
    ),
    # ENERGA ELEKTROWNIE OSTROŁĘKA S.A.: public already, by REGON's code and the
    # hardcoded list, but owned by nobody on its page, as the register names no
    # shareholder of an SA. The other 10.36% is not named.
    "0000061837": Researched(
        (ResearchedOwner("ENERGA WYTWARZANIE S.A.", "0000512140", "89.64%"),),
        "https://energaostroleka.pl/elektrownia/kapital-zakladowy",
    ),
    # The two KOWR breeding farms that own Green Lab.
    "0000041394": Researched(
        (ResearchedOwner("KRAJOWY OŚRODEK WSPARCIA ROLNICTWA", share="100%"),),
        "https://www.gov.pl/web/kowr/spolki",
    ),
    "0000044641": Researched(
        (ResearchedOwner("KRAJOWY OŚRODEK WSPARCIA ROLNICTWA", share="100%"),),
        "https://www.gov.pl/web/kowr/spolki",
    ),
    # ENERGOSERWIS KLESZCZÓW: 100% Fundacja Rozwoju Gminy Kleszczów, which the
    # gmina founded, since PGE left on 2025-07-10.
    "0000143043": Researched(
        (ResearchedOwner("FUNDACJA ROZWOJU GMINY KLESZCZÓW", "0000114731", "100%"),),
        "https://rejestr.io/krs/143043/energoserwis-kleszczow",
    ),
    # SKILLSPOLAND: Fundacja Rozwoju Systemu Edukacji (the Treasury's) and PARP.
    "0000899574": Researched(
        (
            ResearchedOwner("FUNDACJA ROZWOJU SYSTEMU EDUKACJI", "0000024777"),
            ResearchedOwner("POLSKA AGENCJA ROZWOJU PRZEDSIĘBIORCZOŚCI"),
        ),
        "https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/0000899574?rejestr=P&format=json",
    ),
    # SPOŁECZNA INICJATYWA MIESZKANIOWA "KZN-ZACHODNI": KZN and the city of Kalisz.
    "0000920074": Researched(
        (
            ResearchedOwner("KRAJOWY ZASÓB NIERUCHOMOŚCI"),
            ResearchedOwner("MIASTO KALISZ"),
        ),
        "https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/0000920074?rejestr=P&format=json",
    ),
    # PGO "EKO-MAZURY": owned by a union of gminas, which `JstIndex` does not
    # place. `public_bodies` names such owners, so the register alone now makes
    # it public in `CompaniesKRS` too; this keeps the source on record.
    "0000289055": Researched(
        (ResearchedOwner('ZWIĄZEK MIĘDZYGMINNY "GOSPODARKA KOMUNALNA"'),),
        "https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/0000289055?rejestr=P&format=json",
    ),
    # SPOŁECZNA INICJATYWA MIESZKANIOWA "KZN-WIELKOPOLSKA": the Treasury through
    # KZN and 22 gminas, as its own page lists its members' meeting. The register
    # names none of them, each holding under 10%.
    "0000991780": Researched(
        (
            ResearchedOwner(
                "SKARB PAŃSTWA REPREZENTOWANY PRZEZ KRAJOWY ZASÓB NIERUCHOMOŚCI"
            ),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA BOJANOWO"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA CZŁOPA"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA DĄBIE"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA KACZORY"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA KROBIA"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA KROTOSZYN"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA KRZYWIŃ"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA ŁOBŻENICA"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA MIEJSKA GÓRKA"),
            ResearchedOwner("GMINA WIEJSKA MIELESZYN"),
            ResearchedOwner("GMINA WIEJSKA MIEŚCISKO"),
            ResearchedOwner("GMINA WIEJSKA OSTROWITE"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA OSTRZESZÓW"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA PLESZEW"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA PRZEDECZ"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA RAWICZ"),
            ResearchedOwner("GMINA WIEJSKA SIEROSZEWICE"),
            ResearchedOwner("GMINA MIEJSKA SŁUPCA"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA SOMPOLNO"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA TRZCIANKA"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA TUCZNO"),
            ResearchedOwner("GMINA MIEJSKO-WIEJSKA WOLSZTYN"),
        ),
        "https://simkzn-wielkopolska.pl/o-nas/",
    ),
    # "WODOCIĄGI I KANALIZACJA-ZGIERZ": the register lists only the water
    # association, the city's own 7.49% being under the 10% it lists. Public
    # through the association's REGON code alone (133, mixed with a public
    # majority); this keeps the city's stake on record and draws its edge.
    "0000046134": Researched(
        (
            ResearchedOwner("ZGIERSKA SPÓŁKA WODNA", share="92.51%"),
            ResearchedOwner("GMINA MIASTO ZGIERZ", share="7.49%"),
        ),
        "https://www.umz.zgierz.pl/bip/?bip_umz_did=164",
    ),
    # Found by the likely-public read of 2026-11-19: S.A.s with several
    # shareholders, which the register does not name, and companies struck off
    # with none listed.
    # GÓRNOŚLĄSKA AGENCJA ROZWOJU REGIONALNEGO: Województwo Śląskie's majority
    # until 2014-04-15, when Fundusz Górnośląski bought it and then took GARR
    # over; struck off 2015-01-26.
    "0000065064": Researched(
        (ResearchedOwner("FUNDUSZ GÓRNOŚLĄSKI S.A.", "0000042922", ">50%"),),
        "https://nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lka~p_14_019_201404250756291398412589~id2~01,typ,kj.pdf",
    ),
    # MORSKA STOCZNIA REMONTOWA "GRYFIA": the rest is its employees'.
    "0000009273": Researched(
        (ResearchedOwner("FUNDUSZ ROZWOJU SPÓŁEK S.A.", "0000285139", "92.36%"),),
        "https://www.nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lsz~p_22_081_202302081129291675852169~01,typ,kk.pdf",
    ),
    # STOCZNIA REMONTOWA NAUTA: the majority MARS took from ARP in 2010; in the
    # PGZ group since 2014. The fund has no KRS number, so it draws no edge.
    "0000047582": Researched(
        (ResearchedOwner("MARS FUNDUSZ INWESTYCYJNY ZAMKNIĘTY"),),
        "https://pl.wikipedia.org/wiki/Stocznia_Remontowa_Nauta",
    ),
    # GAS-TRADING: PGNiG's own 43.41%, ORLEN's since the 2022 merger, and the
    # 36.17% its subsidiary bought from Bartimpex in 2015.
    "0000039178": Researched(
        (
            dataclasses.replace(ORLEN, share="43.41%"),
            ResearchedOwner("GAS ASSETS MANAGEMENT SP. Z O.O.", share="36.17%"),
        ),
        "https://decyzje.uokik.gov.pl/bp/dec_prez.nsf/43104c28a7a1be23c1257eac006d8dd4/565cbc152c4ea48ac1257ec6007ba926/$FILE/DKK1_421_11_15_SZ_GAM_PGNiG_GASTrading_dec.pdf",
    ),
    # KONSORCJUM OLEJÓW PRZEPRACOWANYCH (KOOP), at ORLEN Południe's Jedlicze
    # refinery: on ORLEN's list of its group's companies, which does not say
    # which of them holds it, so no edge is drawn.
    "0000059362": Researched(
        (ResearchedOwner("GRUPA KAPITAŁOWA ORLEN"),),
        "https://www.pzu.pl/_fileserver/item/1566428",
    ),
    # ZAKŁAD MECHANICZNY "BUMAR-MIKULCZYCE", PGZ group.
    "0000126115": Researched(
        (
            ResearchedOwner(
                'ZAKŁADY MECHANICZNE "BUMAR-ŁABĘDY" S.A.', "0000016872", "79.46%"
            ),
            ResearchedOwner(
                "POLSKI HOLDING OBRONNY SP. Z O.O.", "0000027151", "19.88%"
            ),
        ),
        "https://bumar-mikulczyce.pl/dla-akcjonariuszy/akcjonariat/",
    ),
    # CENTRALNE BIURO KONSTRUKCJI KOTŁÓW: Sefako's since 2012, Sefako being
    # Towarzystwo Finansowe Silesia's.
    "0000096004": Researched(
        (ResearchedOwner('FABRYKA KOTŁÓW "SEFAKO" S.A.', "0000029367", "98.5%"),),
        "https://www.cbkk.pl/dla_akcjonariuszy-1-1078.html",
    ),
    "0000900868": Researched(  # GPW LOGISTICS
        (dataclasses.replace(GPW, share="95%"),),
        "https://www.gpw.pl/pub/GPW/files/raporty_roczne/GPW_Group_Integrated_Report_2023.pdf",
    ),
    # POLSKA AGENCJA RATINGOWA, struck off 2026-06-03: a third each of GPW,
    # PFR and BIK in 2019.
    "0000515329": Researched(
        (
            dataclasses.replace(GPW, share="35.86%"),
            dataclasses.replace(PFR, share="33%"),
        ),
        "https://bank.pl/co-dalej-z-polska-agencja-ratingowa/",
    ),
    # RE58 (formerly Sigma BIS): PZU's alone from 2015 to 2019, still in the
    # PZU group's structure in its 2025 report.
    "0000534906": Researched(
        (PZU,),
        "https://annualreport2025.pzu.pl/en/about-pzu-group/group-characteristics/structure-of-the-pzu-group/",
    ),
    # REGIONALNA AGENCJA ROZWOJU I RESTRUKTURYZACJI "ODNOWA", struck off 2007:
    # its liquidation closed at the Ministry of the Treasury, its single founder.
    "0000039459": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000039459?rejestr=P&format=json",
    ),
    "0000061116": Researched(  # TARGI LUBLIN
        (
            ResearchedOwner("GMINA LUBLIN"),
            ResearchedOwner("WOJEWÓDZTWO LUBELSKIE"),
            ResearchedOwner("MIĘDZYNARODOWE TARGI POZNAŃSKIE SP. Z O.O.", "0000202703"),
        ),
        "https://medycyna.lublin.eu/cluster-members/lublin-trade-fairs-s-a/?lang=en",
    ),
    # GORZOWSKI RYNEK HURTOWY: series A and B, 86.9%, are local governments'.
    "0000152226": Researched(
        (
            ResearchedOwner("MIASTO GORZÓW WIELKOPOLSKI", share="34.5%"),
            ResearchedOwner("MIASTO KOSTRZYN NAD ODRĄ"),
        ),
        "https://bip.grh.pl/pobierz/31",
    ),
    # FUNDUSZ ROZWOJU I PROMOCJI WOJEWÓDZTWA WIELKOPOLSKIEGO; its FINANSOWANIE I
    # DORADZTWO follows it.
    "0000094064": Researched(
        (ResearchedOwner("WOJEWÓDZTWO WIELKOPOLSKIE", share="60%"),),
        "https://nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lpo~p_14_019_201404250756291398412589~id0~01,typ,kj.pdf",
    ),
    "0000336380": Researched(  # GKS GIEKSA KATOWICE
        (ResearchedOwner("MIASTO KATOWICE", share="89.75%"),),
        "https://pl.wikipedia.org/wiki/GKS_Katowice_(pi%C5%82ka_no%C5%BCna)",
    ),
    "0000018162": Researched(  # MPEC "TERMAL", Lubin
        (ResearchedOwner("GMINA MIEJSKA LUBIN", share="100%"),),
        "https://nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lwr~p_14_019_201404250756291398412589~id1~01,typ,kj.pdf",
    ),
    "0000516088": Researched(  # MKS ZAGŁĘBIE LUBIN
        (dataclasses.replace(KGHM, share="100%"),),
        "https://pl.wikipedia.org/wiki/Zag%C5%82%C4%99bie_Lubin_(pi%C5%82ka_no%C5%BCna)",
    ),
    # LUBELSKI WĘGIEL "BOGDANKA", listed: Enea's majority. RG "Bogdanka" and
    # Górnik Łęczna follow it.
    "0000004549": Researched(
        (dataclasses.replace(ENEA, share="64.57%"),),
        "https://www.stockwatch.pl/inwestor/enea-sa-wraz-z-enea-wytwarzanie-sp-z-o-o.aspx",
    ),
    # FABRYKA OBRABIAREK RAFAMET, listed: ARP's majority of the capital.
    "0000069588": Researched(
        (dataclasses.replace(ARP, share="50.47%"),),
        "https://www.stockwatch.pl/inwestor/agencja-rozwoju-przemyslu-sa.aspx",
    ),
    # Minority stakes, public by the any-stake rule (decision on 2026-10-07).
    # TELEFONY PODLASKIE: the rest is Orange Polska's TP Invest (89% in 2011).
    "0000033429": Researched(
        (ResearchedOwner("GMINA SOKOŁÓW PODLASKI", share="1.25%"),),
        "https://sokolowpodlaski.biuletyn.net/fls/bip_pliki/2024_05/BIPF61907B9381704Z/Informacja-dodatkowa__korekta_2022.pdf",
    ),
    # GÓRNIK ZABRZE: the city sold the club to LP Holding in 2026 and kept one
    # share, with a seat on the supervisory board.
    "0000106227": Researched(
        (ResearchedOwner("MIASTO ZABRZE", share="1 share"),),
        "https://cms.law/en/pol/news-information/cms-advises-city-of-zabrze-on-gornik-zabrze-privatisation",
    ),
    # WIELKOPOLSKA SIEĆ SZEROKOPASMOWA: the voivodeship's after INEA took up new
    # shares in 2014 (25.17%), cut to 14% from 2016.
    "0000343277": Researched(
        (ResearchedOwner("WOJEWÓDZTWO WIELKOPOLSKIE", share="14%"),),
        "https://www.telepolis.pl/wiadomosci/inea-wiekszosciowym-akcjonariuszem-wss",
    ),
    "0000359854": Researched(  # MOTOR LUBLIN, privately held since 2020
        (ResearchedOwner("MIASTO LUBLIN", share="14.10%"),),
        "https://pl.wikipedia.org/wiki/Motor_Lublin_(pi%C5%82ka_no%C5%BCna)",
    ),
    # PEC W WAŁBRZYCHU: the gmina had sold half of its 29.99% by 2014.
    "0000062924": Researched(
        (ResearchedOwner("GMINA WAŁBRZYCH", share="15%"),),
        "https://nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lwr~p_14_019_201404250756291398412589~id0~01,typ,kj.pdf",
    ),
    # ŁÓDZKI RYNEK HURTOWY "ZJAZDOWA": the city is among the shareholders its
    # own page shows; the stake is not given.
    "0000042894": Researched(
        (ResearchedOwner("MIASTO ŁÓDŹ"),),
        "https://zjazdowa.com.pl/",
    ),
    "0000260820": Researched(  # GÓRNIK ŁĘCZNA, the rest the club association's
        (ResearchedOwner('LUBELSKI WĘGIEL "BOGDANKA" S.A.', "0000004549", "35%"),),
        "https://ri.lw.com.pl/pobierz/5690/sprawozdanie-zarzadu-z-dzialalnosci-grupy-kapitalowej-lw-bogdanka-s-a-za-rok-2008-pdf",
    ),
    # EKSTRAKLASA: each top-flight club holds 5.1555%, PZPN 7.201%. Public
    # through the two clubs the public owns.
    "0000239140": Researched(
        (
            ResearchedOwner("MKS ZAGŁĘBIE LUBIN S.A.", "0000516088", "5.1555%"),
            ResearchedOwner("GKS GIEKSA KATOWICE S.A.", "0000336380", "5.1555%"),
        ),
        "https://pl.wikipedia.org/wiki/Ekstraklasa_SA",
    ),
    # Mutual insurers a state group holds, public by the decision on
    # 2026-11-19. TUW PZUW: PZU is its founding member and has consolidated it
    # at 100% since 2015.
    "0000587260": Researched(
        (PZU,),
        "https://www.bankier.pl/wiadomosc/PZU-utworzy-towarzystwo-ubezpieczen-wzajemnych-3434697.html",
    ),
    # POLSKI GAZ TUW, in liquidation: set up by PGNiG for its group, ORLEN's
    # 100% after the merger, PZU's since 2024.
    "0000643093": Researched(
        (PZU,),
        "https://inwestycje.pl/gielda/pzu-ma-zgode-knf-na-przejecie-polski-gaz-tuw-i-polski-gaz-tuwnz/",
    ),
    # TUW "CUPRUM": KGHM's group held 99.49% at the end of 2022.
    "0000050696": Researched(
        (dataclasses.replace(KGHM, share="93.8%"),),
        "https://raportcsr2022.kghm.com/en/noty_objasniajace/12-11",
    ),
    # Mutual insurers the farmers' contribution fund holds: a public-law fund
    # the President of KRUS runs is a public owner (decision on 2026-11-24).
    # AGRO UBEZPIECZENIA TUW, formerly Pocztowe TUW, Poczta Polska's alone
    # until 2017: KNF let the fund pass half of the votes and capital on
    # 2021-12-29.
    "0000145607": Researched(
        (dataclasses.replace(KRUS_FUND, share="over 50%"),),
        "https://bank.pl/?p=402094",
    ),
    # TUW "TUW": the fund is one of its udziałowcy, beside InterRisk (VIG) and
    # four foundations; the page gives no shares.
    "0000033284": Researched(
        (KRUS_FUND,),
        "https://tuw.pl/wladze-towarzystwa-i-udzialowcy",
    ),
    # GRUPA ZARZĄDZAJĄCA POMERANIA: Agencja Rozwoju Pomorza's alone from 2001
    # (the odpis pełny names it until the 2016 increase, NIK for 2009-2013).
    # PKM then took the 5,767 new series C shares for land, 51%; ARP keeps the
    # rest. The Pomorskie voivodeship owns both.
    "0000005759": Researched(
        (
            ResearchedOwner("POMORSKA KOLEJ METROPOLITALNA S.A.", "0000365210", "51%"),
            ResearchedOwner("AGENCJA ROZWOJU POMORZA S.A.", "0000004441", "49%"),
        ),
        "https://www.imsig.pl/pozycja/2016/140/18567,GRUPA_ZARZ%C4%84DZAJ%C4%84CA_POMERANIA_SP%C3%93%C5%81KA_AKCYJNA",
    ),
    # AGENCJA POSZANOWANIA ENERGII, Łódź, bankrupt in 2011: set up in 1996 on
    # the initiative of three voivodes and the Łódź environmental fund, whose
    # subsidiary the press called it in 2004; the fund's own WARTA merged into
    # it in 2010. A public-law fund is a public owner (decision on 2026-11-24).
    "0000063638": Researched(
        (
            ResearchedOwner(
                "WOJEWÓDZKI FUNDUSZ OCHRONY ŚRODOWISKA I GOSPODARKI WODNEJ W ŁODZI"
            ),
        ),
        "https://www.wprost.pl/kraj/62862/sledztwo-w-sprawie-wfos-zmierza-ku-koncowi.html",
    ),
    # ZAKŁAD GOSPODARKI KOMUNALNEJ in Skwierzyna, struck off 2018-09-19: the
    # gmina's from its first entry to the last.
    "0000193858": Researched(
        (ResearchedOwner("GMINA SKWIERZYNA", share="100%"),),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000193858?rejestr=P&format=json",
    ),
    # USŁUGI KOMUNALNE in Kędzierzyn-Koźle, struck off 2019-05-31: the gmina's
    # until 2017-10-25, then the gminas' union's, and at the end its company's.
    "0000130533": Researched(
        (
            ResearchedOwner(
                "REGIONALNE CENTRUM ZAGOSPODAROWANIA I UNIESZKODLIWIANIA ODPADÓW "
                "CZYSTY REGION",
                "0000443968",
                "100%",
            ),
        ),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000130533?rejestr=P&format=json",
    ),
    # A state enterprise, an SPZOZ or a research institute struck off: its
    # founding organ (organ założycielski) is what it belongs to, and only the
    # odpis pełny names it, the odpis aktualny of a struck-off entry being
    # empty. A wojewoda or a minister founds for the Treasury. Found by the
    # likely-public read of 2026-11-06, each organ read off the register.
    # WZZ HERBAPOL in privatisation: WOJEWODA MAZOWIECKI.
    "0000052831": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000052831?rejestr=P&format=json",
    ),
    # Szpital Wojewódzki OLK in Przemyśl: MINISTER TRANSPORTU I GOSPODARKI MORSKIEJ.
    "0000005169": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000005169?rejestr=S&format=json",
    ),
    # The Brudziński children's hospital, merged into UCK WUM: MINISTER
    # ZDROWIA, then WARSZAWSKI UNIWERSYTET MEDYCZNY.
    "0000158332": Researched(
        (ResearchedOwner("WARSZAWSKI UNIWERSYTET MEDYCZNY"),),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000158332?rejestr=S&format=json",
    ),
    # BZLiP BEZALIN: WOJEWODA ŚLĄSKI.
    "0000062895": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000062895?rejestr=P&format=json",
    ),
    # the Ziętek rheumatology hospital in Ustroń: WOJEWODA KATOWICKI.
    "0000174051": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000174051?rejestr=S&format=json",
    ),
    # PUHiT Kraków: WOJEWODA MAŁOPOLSKI.
    "0000056563": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000056563?rejestr=P&format=json",
    ),
    # SPZOZ w Gostycynie: GMINA GOSTYCYN.
    "0000002454": Researched(
        (ResearchedOwner("GMINA GOSTYCYN"),),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000002454?rejestr=S&format=json",
    ),
    # ZOZ w Lubinie: STAROSTWO POWIATOWE W LUBINIE.
    "0000011395": Researched(
        (ResearchedOwner("POWIAT LUBIŃSKI"),),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000011395?rejestr=S&format=json",
    ),
    # ZOZ w Złotoryi: WOJEWODA LEGNICKI.
    "0000019042": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000019042?rejestr=S&format=json",
    ),
    # PDPS PZL-Bielsko: WOJEWODA ŚLĄSKI.
    "0000021144": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000021144?rejestr=P&format=json",
    ),
    # Wojewódzki Szpital Bródnowski: SAMORZĄD WOJEWÓDZTWA MAZOWIECKIEGO.
    "0000026621": Researched(
        (ResearchedOwner("WOJEWÓDZTWO MAZOWIECKIE"),),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000026621?rejestr=S&format=json",
    ),
    # RPRD w Rybniku: WOJEWODA ŚLĄSKI.
    "0000036343": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000036343?rejestr=P&format=json",
    ),
    # CF "CEFARM" Warszawa: WOJEWODA MAZOWIECKI.
    "0000039792": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000039792?rejestr=P&format=json",
    ),
    # Fabryka Tarcz Ściernych: WOJEWODA WARSZAWSKI.
    "0000041921": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000041921?rejestr=P&format=json",
    ),
    # SPZOZ w Brzezinach: POWIAT ŁÓDZKI WSCHODNI, then POWIAT BRZEZIŃSKI.
    "0000047145": Researched(
        (ResearchedOwner("POWIAT BRZEZIŃSKI"),),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000047145?rejestr=S&format=json",
    ),
    # PP Pracownie Konserwacji Zabytków: MINISTER SKARBU PAŃSTWA.
    "0000065931": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000065931?rejestr=P&format=json",
    ),
    # Kopalnia Siarki "Machów": MINISTER SKARBU PAŃSTWA. The gmina of
    # Tarnobrzeg holds its successor, 0000289714.
    "0000047755": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000047755?rejestr=P&format=json",
    ),
    # OPAKOMET in privatisation: WOJEWODA MAŁOPOLSKI.
    "0000067518": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000067518?rejestr=P&format=json",
    ),
    # Instytut Medycyny Pracy i Zdrowia Środowiskowego: RADA MINISTRÓW, then
    # MINISTER ZDROWIA.
    "0000084423": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000084423?rejestr=P&format=json",
    ),
    # PPKS w Świdwinie: WOJEWODA ZACHODNIOPOMORSKI.
    "0000095659": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000095659?rejestr=P&format=json",
    ),
    # PPKS w Żywcu: WOJEWODA BIELSKI, then WOJEWODA ŚLĄSKI.
    "0000120006": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000120006?rejestr=P&format=json",
    ),
    # Research institutes merged or turned into others, read on 2026-12-23: the
    # seven RAD-on lists as public with no odpis on file, and Instytut Lotnictwa.
    # Instytut Techniki i Aparatury Medycznej: a minister, then PREZES CENTRUM
    # ŁUKASIEWICZ.
    "0000862298": Researched(
        (LUKASIEWICZ,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000862298?rejestr=P&format=json",
    ),
    # Instytut Technologii Elektronowej: PREZES CENTRUM ŁUKASIEWICZ.
    "0000848006": Researched(
        (LUKASIEWICZ,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000848006?rejestr=P&format=json",
    ),
    # Instytut Technologii Materiałów Elektronicznych: PREZES CENTRUM ŁUKASIEWICZ.
    "0000851133": Researched(
        (LUKASIEWICZ,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000851133?rejestr=P&format=json",
    ),
    # Instytut Napędów i Maszyn Elektrycznych KOMEL: PREZES CENTRUM ŁUKASIEWICZ.
    "0000858338": Researched(
        (LUKASIEWICZ,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000858338?rejestr=P&format=json",
    ),
    # Instytut Mechaniki Precyzyjnej: MINISTER GOSPODARKI, last MINISTER
    # PRZEDSIĘBIORCZOŚCI I TECHNOLOGII.
    "0000021795": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000021795?rejestr=P&format=json",
    ),
    # Instytut Lotnictwa, its entry until 2020: the same ministers.
    "0000034960": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000034960?rejestr=P&format=json",
    ),
    # Instytut Gospodarki Przestrzennej i Mieszkalnictwa: MINISTER INFRASTRUKTURY.
    "0000143027": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000143027?rejestr=P&format=json",
    ),
    # Instytut Maszyn Matematycznych, merged into NASK: MINISTER GOSPODARKI, then
    # MINISTER WŁAŚCIWY DO SPRAW INFORMATYZACJI.
    "0000077898": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000077898?rejestr=P&format=json",
    ),
    # The state groups' S.A.s that name no shareholder in the register, read on
    # 2026-12-08 for the count of people on several state supervisory boards.
    # GRUPA AZOTY ZAKŁADY AZOTOWE "PUŁAWY", listed: the Treasury keeps one share.
    "0000011737": Researched(
        (dataclasses.replace(GRUPA_AZOTY, share="95.98%"),),
        "https://www.biznesradar.pl/akcjonariat/PULAWY",
    ),
    # GRUPA AZOTY ZAKŁADY CHEMICZNE "POLICE", listed: the holders at the AGM of
    # 2026-06-26, continued 2026-07-17.
    "0000015501": Researched(
        (
            dataclasses.replace(GRUPA_AZOTY, share="62.86%"),
            dataclasses.replace(ARP, share="13.13%"),
            dataclasses.replace(SKARB_PANSTWA, share="7.47%"),
        ),
        "https://www.biznesradar.pl/akcjonariat/POLICE",
    ),
    # GRUPA AZOTY KOPALNIE I ZAKŁADY CHEMICZNE SIARKI "SIARKOPOL": the state
    # assets ministry's answers to Sejm interpellations 15032 and 15283.
    "0000185170": Researched(
        (dataclasses.replace(GRUPA_AZOTY, share="99.56%"),),
        "https://api.sejm.gov.pl/sejm/term10/interpellations/attachment/ATTDRLJYZ/i15032-o1.pdf",
    ),
    # ORLEN PETROBALTIC: ORLEN's 2025 separate statements, p. 47; the Treasury
    # keeps 0.01%.
    "0000171101": Researched(
        (dataclasses.replace(ORLEN, share="99.99%"),),
        "https://raportroczny.orlen.pl/pliki/ORL_SFS.pdf",
    ),
    # ENERGA: ORLEN's whole since the squeeze-out of 2026-10-05. Its group
    # follows it.
    "0000271591": Researched(
        (dataclasses.replace(ORLEN, share="100%"),),
        "https://www.biznesradar.pl/a/159739,energa-sa-50-2026-zawiadomienie-o-zmianie-stanu-posiadania-akcji-emitenta",
    ),
    # HUTA STALOWA WOLA: PGZ's (NIK had 83.22% in 2021); the Treasury's 5.49% is
    # Prokuratoria's list of 2026-06-30. PGE Obrót and ORLEN hold under 1% each.
    "0000004324": Researched(
        (
            dataclasses.replace(PGZ, share="86.09%"),
            dataclasses.replace(SKARB_PANSTWA, share="5.49%"),
        ),
        "https://en.wikipedia.org/wiki/Huta_Stalowa_Wola",
    ),
    # POJAZDY SZYNOWE PESA BYDGOSZCZ: PFR's fund since 2018, the rest employees'.
    "0000036552": Researched(
        (dataclasses.replace(PFR, share="99.8%"),),
        "https://biznes.interia.pl/gospodarka/news-pesa-przejmuje-niemieckiego-producenta-transakcja-w-duchu-te,nId,22506830",
    ),
    # POLSKIE KOLEJE LINOWE: held through PFR Koleje Linowe sp. z o.o., a PFR
    # fund's company the crawl does not describe.
    "0000429345": Researched(
        (dataclasses.replace(PFR, share="99.77%"),),
        "https://bip.nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,lkr~p_22_065_202207210838011658385481~id1~01,typ,kj.pdf",
    ),
    # POLIMEX MOSTOSTAL, listed: Enea, Energa, PGE and ORLEN Technologie under a
    # shareholder agreement, 57-62% together in 2026-11; the split is not
    # published. Its subsidiaries follow it.
    "0000022460": Researched(
        (
            ENEA,
            ResearchedOwner("ENERGA S.A.", "0000271591"),
            ResearchedOwner("PGE POLSKA GRUPA ENERGETYCZNA S.A.", "0000059307"),
            ResearchedOwner("ORLEN TECHNOLOGIE S.A.", "0000422566"),
        ),
        "https://www.bankier.pl/gielda/notowania/akcje/POLIMEXMS/akcjonariat",
    ),
    # BONDSPOT: GPW's, as its group page lists it.
    "0000022931": Researched(
        (dataclasses.replace(GPW, share="97.23%"),),
        "https://gpw.pl/capital-group",
    ),
    # STOMIL-POZNAŃ, in liquidation since 2026-01-02.
    "0000116560": Researched(
        (
            dataclasses.replace(PGZ, share="85.20%"),
            dataclasses.replace(SKARB_PANSTWA, share="4.47%"),
        ),
        "https://nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,kgp~p_21_015_202102181033501613640830~id0~01,typ,kj.pdf",
    ),
    # HUTA ŁABĘDY: the state assets ministry's answer to Sejm question 3305.
    "0000076693": Researched(
        (
            ResearchedOwner("WĘGLOKOKS S.A.", "0000095342", "98.25%"),
            dataclasses.replace(SKARB_PANSTWA, share="0.99%"),
        ),
        "https://api.sejm.gov.pl/sejm/term10/interpellations/attachment/ATTDTDHRL/z03305-o1.pdf",
    ),
    # ROSOMAK (NIK 2018 and 2021): the rest its employees' and its own shares.
    # The Treasury put its 0.05% into PGZ in 2024.
    "0000231611": Researched(
        (dataclasses.replace(PGZ, share="99.59%"),),
        "https://bip.nik.gov.pl/kontrole/wyniki-kontroli-nik/pobierz,kgp~p_18_017_201809030946211535967981~02,typ,kk.pdf",
    ),
    # POLREGIO: ARP holds 50% and one share, the 16 voivodeships the rest.
    "0000929422": Researched(
        (dataclasses.replace(ARP, share="50% and one share"),),
        "https://www.gov.pl/web/aktywa-panstwowe/polregio-z-umowa-na-nowe-pojazdy-elektryczne-od-polskiego-producenta",
    ),
    # POLSKIE LINIE OCEANICZNE: ARP's, the rest its employees' and the Gdynia
    # shipyard's.
    "0000037312": Researched(
        (dataclasses.replace(ARP, share="98.25%"),),
        "https://xyz.pl/?p=74514",
    ),
    # USŁUGI LOGISTYCZNE (formerly RUCH), in liquidation since 2025-06-27.
    "0000020446": Researched(
        (
            dataclasses.replace(ORLEN, share="65%"),
            dataclasses.replace(PZU, share="14.5%"),
            ResearchedOwner(
                "POWSZECHNY ZAKŁAD UBEZPIECZEŃ NA ŻYCIE S.A.", "0000030211", "14.5%"
            ),
            ResearchedOwner("ALIOR BANK S.A.", "0000305178", "6%"),
        ),
        "https://raportroczny2020.pzu.pl/en/node/5580.html",
    ),
    # BANK OCHRONY ŚRODOWISKA, listed: NFOŚiGW's majority, PFR's fund, and the
    # State Forests' 5.54% that Prokuratoria's list gives the Treasury.
    "0000015525": Researched(
        (
            ResearchedOwner(
                "NARODOWY FUNDUSZ OCHRONY ŚRODOWISKA I GOSPODARKI WODNEJ",
                share="58.05%",
            ),
            dataclasses.replace(PFR, share="8.61%"),
            ResearchedOwner(
                "PAŃSTWOWE GOSPODARSTWO LEŚNE LASY PAŃSTWOWE", share="5.54%"
            ),
        ),
        "https://www.biznesradar.pl/akcjonariat/BOS",
    ),
    # Companies whose own page, or their owner's, lists the shareholders, read on
    # 2026-12-31.
    # POLSKIE TERMINALE, which runs the ferry terminal in Świnoujście.
    "0000047880": Researched(
        (
            ResearchedOwner(
                "ZARZĄD MORSKICH PORTÓW SZCZECIN I ŚWINOUJŚCIE S.A.",
                "0000033768",
                "99.97%",
            ),
        ),
        "https://bip.port.szczecin.pl/artykuly/42/udzialy-w-spolkach",
    ),
    # WAŁBRZYSKI RYNEK HURTOWY: Bank Gospodarstwa Krajowego, a state bank with no
    # entry in the register, holds 10.74%.
    "0000108417": Researched(
        (
            dataclasses.replace(SKARB_PANSTWA, share="62.96%"),
            ResearchedOwner("GMINA WAŁBRZYCH", share="23.48%"),
            ResearchedOwner("BANK GOSPODARSTWA KRAJOWEGO", share="10.74%"),
        ),
        "https://wrh.pl/akcjonariat/",
    ),
    # PRZEMYSKA AGENCJA ROZWOJU REGIONALNEGO: the city's, directly and through
    # four companies it owns alone. Shares worked out from the numbers it gives.
    "0000215398": Researched(
        (
            ResearchedOwner("GMINA MIEJSKA PRZEMYŚL", share="45.45%"),
            ResearchedOwner(
                "PRZEDSIĘBIORSTWO WODOCIĄGÓW I KANALIZACJI SP. Z O.O.",
                "0000092068",
                "17.96%",
            ),
            ResearchedOwner(
                "MIEJSKIE PRZEDSIĘBIORSTWO ENERGETYKI CIEPLNEJ W PRZEMYŚLU SP. Z O.O.",
                "0000127415",
                "16.84%",
            ),
            ResearchedOwner(
                "PRZEDSIĘBIORSTWO GOSPODARKI MIESZKANIOWEJ SP. Z O.O.",
                "0000172080",
                "10.76%",
            ),
            ResearchedOwner(
                "PRZEMYSKA GOSPODARKA KOMUNALNA SP. Z O.O.", "0000113913", "9.00%"
            ),
        ),
        "https://parr.pl/o-nas/9/kapital-spolki-i-akcjonariusze",
    ),
    # GEOTERMIA MAZOWIECKA, as of 2020-11-19: four gminas, three municipal
    # companies and two regional environmental funds; two housing cooperatives
    # and others have 2.1%.
    "0000032217": Researched(
        (
            ResearchedOwner("GMINA MSZCZONÓW", share="21.61%"),
            ResearchedOwner("GMINA OŻARÓW MAZOWIECKI", share="19.05%"),
            ResearchedOwner("GMINA BŁONIE", share="16.26%"),
            ResearchedOwner(
                "WOJEWÓDZKI FUNDUSZ OCHRONY ŚRODOWISKA I GOSPODARKI WODNEJ W WARSZAWIE",
                share="13.57%",
            ),
            ResearchedOwner(
                "WOJEWÓDZKI FUNDUSZ OCHRONY ŚRODOWISKA I GOSPODARKI WODNEJ W ŁODZI",
                share="11.92%",
            ),
            ResearchedOwner("GMINA MIASTO SOCHACZEW", share="6.34%"),
            ResearchedOwner(
                'PRZEDSIĘBIORSTWO GOSPODARKI KOMUNALNEJ "ŻYRARDÓW" SP. Z O.O.',
                "0000153850",
                "3.52%",
            ),
            ResearchedOwner(
                "PRZEDSIĘBIORSTWO ENERGETYKI CIEPLNEJ SOCHACZEW SP. Z O.O.",
                "0000085942",
                "2.99%",
            ),
            ResearchedOwner(
                '"ENERGETYKA CIEPLNA" SP. Z O.O. W SKIERNIEWICACH',
                "0000110800",
                "2.65%",
            ),
        ),
        "https://geotermia.com.pl/aktualnosci/akcjonariusze/",
    ),
    # Minority and joint stakes, public by the any-stake rule (decision on
    # 2026-10-07; the listed ones by decide-state-minority-listed-firms).
    # BANK PEKAO, listed. Its subsidiaries follow it.
    "0000014843": Researched(
        (
            dataclasses.replace(PZU, share="20.00%"),
            dataclasses.replace(PFR, share="12.80%"),
        ),
        "https://www.stockwatch.pl/inwestor/pzu-sa-wraz-z-pfr-sa.aspx",
    ),
    # ALIOR BANK, listed. Meritum Services follows it.
    "0000305178": Researched(
        (dataclasses.replace(PZU, share="31.98%"),),
        "https://www.biznesradar.pl/akcjonariat/ALIOR-BANK",
    ),
    # PKP CARGO, listed, in restructuring. Its subsidiaries follow it.
    "0000027702": Researched(
        (ResearchedOwner("POLSKIE KOLEJE PAŃSTWOWE S.A.", "0000019193", "33%"),),
        "https://pl.wikipedia.org/wiki/PKP_Cargo",
    ),
    # PŁOCKI PARK PRZEMYSŁOWO-TECHNOLOGICZNY: ORLEN and the city, half each.
    "0000212700": Researched(
        (
            dataclasses.replace(ORLEN, share="50%"),
            ResearchedOwner("GMINA MIASTO PŁOCK", share="50%"),
        ),
        "https://raportroczny.orlen.pl/pliki/ORL_SFS.pdf",
    ),
    # Read on 2026-12-23: leads the read of 2026-11-19 left open, and companies
    # other reads led to.
    # ELEKTROWNIA OSTROŁĘKA, the Ostrołęka C project, turned into the sp. z o.o.
    # 0000719342 (now ENERGA STORAGE) on 2018-02-27 and struck off that October.
    # Its own entry names Energa until 2017-02-23, while it was alone; the
    # successor's first entry gives both.
    "0000348557": Researched(
        (
            ResearchedOwner("ENERGA S.A.", "0000271591", "76.21%"),
            dataclasses.replace(ENEA, share="23.79%"),
        ),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000719342?rejestr=P&format=json",
    ),
    # ZAKŁADY METALOWE "ŁUCZNIK", Radom, bankrupt from 2000, the Treasury's until
    # it was struck off in 2016. No odpis of it is on file: the night reads those
    # of public companies.
    "0000081443": Researched(
        (SKARB_PANSTWA,),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000081443?rejestr=P&format=json",
    ),
    # AGENCJA ROZWOJU REGIONALNEGO "KARPATY", Krosno, struck off in 2015: the
    # shareholders a court let call its meeting in 2009, the year its
    # liquidation began.
    "0000187450": Researched(
        (SKARB_PANSTWA, ResearchedOwner("WOJEWÓDZTWO PODKARPACKIE")),
        "https://www.imsig.pl/pozycja/2009/87/5494,AGENCJA_ROZWOJU_REGIONALNEGO_%22KARPATY%22_SP%C3%93%C5%81KA_AKCYJNA",
    ),
    # UNIMOR DEVELOPMENT, the Gdańsk electronics works turned property company,
    # through PGZ's MARS fund: the register of beneficial owners (CRBR, NIP
    # 5830001296) gives PGZ's whole management board.
    "0000061394": Researched(
        (PGZ,),
        "https://eurobuildcee.com/news/19658-mars-polubil-deweloperke",
    ),
    # VEOLIA ENERGIA WARSZAWA, the city's SPEC until 2011: the city kept one
    # share. Veolia Mała Kogeneracja Warszawa 1 follows it.
    "0000146143": Researched(
        (ResearchedOwner("MIASTO STOŁECZNE WARSZAWA", share="1 share"),),
        "https://energiadlawarszawy.pl/kim-jestesmy/dla-akcjonariuszy/",
    ),
    # BESKIDZKI HURT TOWAROWY: the city's report on 2025, p. 76; the Treasury's
    # share is Prokuratoria's list of 2026-06-30.
    "0000144861": Researched(
        (
            ResearchedOwner("GMINA BIELSKO-BIAŁA", share="64.81%"),
            dataclasses.replace(SKARB_PANSTWA, share="28.91%"),
        ),
        "https://bielsko-biala.pl/sites/default/files/2026-07/1-raport-za-rok-2025.pdf",
    ),
    # BIALSKI KLUB SPORTOWY, volleyball: the same page of the report.
    "0000406674": Researched(
        (
            ResearchedOwner("ZAKŁAD GOSPODARKI ODPADAMI S.A.", "0000044393", "56.57%"),
            ResearchedOwner("GMINA BIELSKO-BIAŁA", share="0.03%"),
        ),
        "https://bielsko-biala.pl/sites/default/files/2026-07/1-raport-za-rok-2025.pdf",
    ),
    # MKS LUBLIN, handball, with Akademia Nauk Stosowanych Wincentego Pola; the
    # majority is CRBR's word (NIP 9462560809).
    "0000311899": Researched(
        (ResearchedOwner("GMINA LUBLIN", share="majority"),),
        "https://www.mkslublin.pl/klub/wladze",
    ),
    # WIGRY SUWAŁKI, football: the city's report on 2025, p. 107-108.
    "0000720064": Researched(
        (ResearchedOwner("MIASTO SUWAŁKI", share="200 shares"),),
        "https://bip.um.suwalki.pl/resource/162438/97585/Raport+o+stanie+miasta+2025_v2.pdf",
    ),
}


TOTALIZATOR = ResearchedOwner("TOTALIZATOR SPORTOWY SP. Z O.O.", "0000007411")
KRAKOW = ResearchedOwner("GMINA MIEJSKA KRAKÓW")
#: GUS's list of general-government (S.13) units, 31.12.2024: dane.gov.pl
#: dataset 1609, CC BY 4.0. It names each unit and its subsector, not its
#: founder; S.1311 is central government, S.1313 local government.
GUS_S13 = "https://dane.gov.pl/pl/dataset/1609"

#: Foundations and associations a public body set up, and so public by Szymon's
#: rule of 2026-11-11 ("the public founder counts"), as a public shareholder
#: makes a company public. The register never names a foundation's founder, so
#: each was found by hand: 23 by the koryciarze leads of 2026-10-09, 17 by the
#: likely-public read of 2026-11-19, one by a lead it left open, the rest by GUS
#: counting them in the general-government sector, with the founder read off the
#: source given beside it. One public founder is enough, beside private ones
#: too (decision on 2026-11-19).
#:
#: A founder is not a shareholder, so `CompaniesKRS.add_public_founders` puts
#: it in `founded_by` rather than among the owners: the site lists it under
#: „Właściciele”, labelled as the founder, and nothing that reads the ownership
#: graph takes it for a shareholder. The flag still carries down to what the
#: body itself owns: Progress and Business's incubator, Fundacja Rozwoju Gminy
#: Kleszczów's companies. A founder with neither a KRS number nor a TERYT code
#: (a university, the Polish Academy of Sciences) is named here only.
#:
#: Left out: Zakłady Kórnickie, which GUS counts in S.1311 but the Zamoyskis
#: founded in 1925 (expected_public_companies.csv files it not public), and
#: Polska Fundacja Przedsiębiorczości, also S.1311, whose founder no source
#: names and whose own page traces it to the Canada-Poland Entrepreneurs
#: Foundation: not public, Szymon judged on 2026-11-11, and filed so in the
#: same file. GUS's code alone does not make a body public.
PUBLIC_FOUNDERS: dict[str, Founded] = {
    # Found by the koryciarze leads of 2026-10-09.
    "0000064452": Founded(
        (KRAKOW,),
        "https://www.bip.krakow.pl/zarzadzenia/2007/793/X19UUF9fMTA3NTg=/zp_793_2_07.pdf",
    ),
    # Fundacja CBOS: set up by the Act of 20 February 1997.
    "0000070275": Founded(
        (SKARB_PANSTWA,),
        "https://cbos.bip-e.pl/cbs/status-prawny/1665,Status-prawny.html",
    ),
    "0000042901": Founded(
        (
            ResearchedOwner("UNIWERSYTET JAGIELLOŃSKI"),
            KRAKOW,
            SKARB_PANSTWA,
        ),
        "https://pl.wikipedia.org/wiki/Fundacja_Centrum_Dokumentacji_Czynu_Niepodleg%C5%82o%C5%9Bciowego",
    ),
    # Era Parowozów.
    "0000241695": Founded(
        (ResearchedOwner("PKP CARGO S.A.", "0000027702"),),
        "https://eraparowozow.org.pl/o-nas/",
    ),
    # Fundacja Gdańska, with the Pomorska Izba Przemysłowo-Handlowa.
    "0000052463": Founded(
        (ResearchedOwner("GMINA MIASTA GDAŃSKA"),),
        "https://fundacjagdanska.pl/o-nas/",
    ),
    "0000499069": Founded(
        (ResearchedOwner("POLSKIE KOLEJE PAŃSTWOWE S.A.", "0000019193"),),
        "https://www.pkp.pl/pl/fundacja-aktualnosci/3127-czyn-dobro-i-dziel-sie-dobrem-przekaz-1-podatku-fundacji-grupy-pkp",
    ),
    # Patronus Animalium.
    "0000376820": Founded(
        (
            ResearchedOwner(
                "INSTYTUT ZOOTECHNIKI - PAŃSTWOWY INSTYTUT BADAWCZY", "0000125481"
            ),
        ),
        "https://fundacjaiz.pl/o-fundacji/",
    ),
    # Kaliski Inkubator Przedsiębiorczości.
    "0000064811": Founded(
        (ResearchedOwner("MIASTO KALISZ"),),
        "https://calisia.pl/25-lat-dzialalnosci-kaliskiego-inkubatora-przedsiebiorczosci,42201",
    ),
    "0000154740": Founded((KGHM,), "http://fundacjakghm.pl/en/o-fundacji-kghm"),
    # Fundacja LOTTO im. Haliny Konopackiej.
    "0000345434": Founded((TOTALIZATOR,), "https://www.fundacjalotto.pl/"),
    "0000667056": Founded((PGZ,), "https://fundacjapgz.pl/o-fundacji/statut/"),
    # Fundacja Promocji Kultury Miasta Krakowa.
    "0000251136": Founded((KRAKOW,), "https://www.bip.krakow.pl/?id=44"),
    "0000627669": Founded(
        (
            ResearchedOwner(
                "POLSKA WYTWÓRNIA PAPIERÓW WARTOŚCIOWYCH S.A.", "0000062594"
            ),
        ),
        "https://fundacjapwpw.pl/misja-i-cele/",
    ),
    "0000053778": Founded(
        (ResearchedOwner("POWSZECHNY ZAKŁAD UBEZPIECZEŃ S.A.", "0000009831"),),
        "https://fundacja.pzu.pl/o-fundacji",
    ),
    "0000045713": Founded(
        (ResearchedOwner("UNIWERSYTET GDAŃSKI"),),
        "https://old.ug.edu.pl/uniwersytet/struktura_ug/fundacje_i_spolki",
    ),
    "0000966052": Founded(
        (TOTALIZATOR,),
        "https://www.fundacja.totalizator.pl/Uploads/sprawozdanie-merytoryczne-fts-2024.pdf",
    ),
    # MKS Zagłębie Lubin: the state copper combine's works club, from 1966.
    "0000126455": Founded(
        (KGHM,),
        "https://pl.wikipedia.org/wiki/Zag%C5%82%C4%99bie_Lubin_(pi%C5%82ka_r%C4%99czna_m%C4%99%C5%BCczyzn)",
    ),
    # Polska Fundacja Narodowa: seventeen state companies.
    "0000655791": Founded(
        (
            ResearchedOwner("ORLEN S.A.", "0000028860"),
            ResearchedOwner("PGE POLSKA GRUPA ENERGETYCZNA S.A.", "0000059307"),
            ResearchedOwner(
                "POLSKIE GÓRNICTWO NAFTOWE I GAZOWNICTWO S.A.", "0000059492"
            ),
            ResearchedOwner("POWSZECHNY ZAKŁAD UBEZPIECZEŃ S.A.", "0000009831"),
            ResearchedOwner(
                "POWSZECHNA KASA OSZCZĘDNOŚCI BANK POLSKI S.A.", "0000026438"
            ),
            KGHM,
            ResearchedOwner("TAURON POLSKA ENERGIA S.A.", "0000271562"),
            ResearchedOwner("ENEA S.A.", "0000012483"),
            ResearchedOwner("ENERGA S.A.", "0000271591"),
            GRUPA_AZOTY,
            ResearchedOwner("GRUPA LOTOS S.A.", "0000106150"),
            ResearchedOwner(
                "GIEŁDA PAPIERÓW WARTOŚCIOWYCH W WARSZAWIE S.A.", "0000082312"
            ),
            TOTALIZATOR,
            PGZ,
            ResearchedOwner("POLSKIE KOLEJE PAŃSTWOWE S.A.", "0000019193"),
            ResearchedOwner("POLSKI HOLDING NIERUCHOMOŚCI S.A.", "0000383595"),
            ResearchedOwner(
                "POLSKA WYTWÓRNIA PAPIERÓW WARTOŚCIOWYCH S.A.", "0000062594"
            ),
        ),
        "https://www.phnsa.pl/pl/aktualnosc/podpisanie-aktu-zalozycielskiego-i-statutu-polskiej-fundacji-narodowej",
    ),
    # Polska Fundacja Promocji Kadr, in liquidation.
    "0000094560": Founded(
        (SKARB_PANSTWA, ARP),
        "https://arp.pl/pl/aktualnosci/polska-fundacja-promocji-kadr-weszla-do-klastra-centrum-inzynierii-biomedycznej/",
    ),
    # Unia Metropolii Polskich: an association of seven cities.
    "0000129432": Founded(
        (
            ResearchedOwner("GMINA MIASTA GDAŃSKA"),
            ResearchedOwner("MIASTO KATOWICE"),
            ResearchedOwner("GMINA LUBLIN"),
            ResearchedOwner("MIASTO ŁÓDŹ"),
            ResearchedOwner("GMINA MIASTO SZCZECIN"),
            ResearchedOwner("MIASTO STOŁECZNE WARSZAWA"),
            ResearchedOwner("GMINA WROCŁAW"),
        ),
        "https://metropolie.pl/o-nas/statut",
    ),
    # Fundacja WKS Śląsk Wrocław: the club's company, the city's.
    "0000868751": Founded(
        (
            ResearchedOwner(
                'WROCŁAWSKI KLUB SPORTOWY "ŚLĄSK WROCŁAW" S.A.', "0000070008"
            ),
        ),
        "https://www.slaskwroclaw.pl/fundacja",
    ),
    # Mokotowska Fundacja Warszawianka - Wodny Park.
    "0000039836": Founded(
        (ResearchedOwner("MIASTO STOŁECZNE WARSZAWA"),),
        "https://www.wodnypark.com.pl/o-fundacji/",
    ),
    # Związek Pracodawców Polska Miedź: KGHM and its group, with local
    # governments and public hospitals among the members.
    "0000126828": Founded((KGHM,), "https://pracodawcy.pl/lista-firm-czlonkowskich/"),
    # GUS S.13, 2026-10-14, and Szymon asking about the first on 2026-11-11.
    # Fundacja Agencji Rozwoju Przemysłu: S.1311. No source seen names the
    # founder; ARP's own name is on it.
    "0000765394": Founded((ARP,), GUS_S13),
    # Centrum Europejskie Natolin: "a foundation established by the Polish State".
    "0000021941": Founded((SKARB_PANSTWA,), "https://www.natolin.edu.pl/en/about/"),
    # Orły Sportu: S.1311, which the Sejm sport committee (term 10) heard
    # called a state foundation the finance minister set up.
    "0000037541": Founded((SKARB_PANSTWA,), GUS_S13),
    # Platforma Przemysłu Przyszłości: art. 4 of its Act, Dz.U. 2019 poz. 229.
    "0000784300": Founded(
        (SKARB_PANSTWA,), "https://eli.gov.pl/eli/DU/2019/229/ogl/pol/pdf"
    ),
    # Pro Arte et Historia: S.1311, there to keep ARP's castles at Krasiczyn and
    # Baranów Sandomierski.
    "0000518786": Founded(
        (ARP,),
        "https://www.krasiczyn.com.pl/en/castle/10th-anniversary-of-the-pro-arte-et-historia-foundation",
    ),
    # Progress and Business: AGH, the Jagiellonian University and the Polish
    # Academy of Sciences among its founders, with the Danish Technological
    # Institute.
    "0000155141": Founded(
        (
            ResearchedOwner("AKADEMIA GÓRNICZO-HUTNICZA IM. STANISŁAWA STASZICA"),
            ResearchedOwner("UNIWERSYTET JAGIELLOŃSKI"),
            ResearchedOwner("POLSKA AKADEMIA NAUK"),
        ),
        "https://polsa.gov.pl/baza-podmiotow/progress-and-business-foundation",
    ),
    # Fundacja Solidarności Międzynarodowej (Solidarity Fund PL).
    "0000024453": Founded(
        (SKARB_PANSTWA,), "https://www.gov.pl/web/polishaid/solidarity-fund-pl"
    ),
    # Fundacja Rozwoju Gminy Kleszczów: S.1313, the gmina's by its name.
    "0000114731": Founded((ResearchedOwner("GMINA KLESZCZÓW"),), GUS_S13),
    # Found by the likely-public read of 2026-11-19.
    "0000037031": Founded(  # FUNDACJA ORLEN, first ORLEN - DAR SERCA
        (ORLEN,),
        "https://www.orlen.pl/en/about-the-company/our-support/orlen-group-foundations",
    ),
    # FUNDACJA KRAJOWEJ GRUPY SPOŻYWCZEJ "POMAGANIE KRZEPI": its statute names
    # Krajowa Spółka Cukrowa, now KGS, which appoints both of its boards.
    "0000653638": Founded(
        (ResearchedOwner("KRAJOWA GRUPA SPOŻYWCZA S.A.", "0000084678"),),
        "https://www.pomaganie-krzepi.pl/plik,15447,statut-fundacji-vii-2025-pdf.pdf",
    ),
    "0000956394": Founded(  # FUNDACJA LEGNICKIEJ SPECJALNEJ STREFY EKONOMICZNEJ
        (ResearchedOwner("LEGNICKA SPECJALNA STREFA EKONOMICZNA S.A.", "0000033018"),),
        "https://miedziowefakty.pl/legnicka-specjalna-strefa-ekonomiczna-powolala-swoja-fundacje",
    ),
    # FUNDACJA WSSE "INVEST-PARK", put into liquidation by the zone company's
    # board in 2026.
    "0001013443": Founded(
        (
            ResearchedOwner(
                'WAŁBRZYSKA SPECJALNA STREFA EKONOMICZNA "INVEST-PARK" SP. Z O.O.',
                "0000059084",
            ),
        ),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0001013443?rejestr=S&format=json",
    ),
    # FAPA: set up in 1992 by the Minister of Agriculture for the Treasury.
    "0000033110": Founded(
        (SKARB_PANSTWA,), "https://www.fapa.org.pl/fapa-1992-2017/fapa-1992-2017"
    ),
    "0000182507": Founded(  # SAPERE AUSO, by the voivodeship's sejmik in 2003
        (ResearchedOwner("WOJEWÓDZTWO MAŁOPOLSKIE"),), "https://dzieje.pl/node/83788"
    ),
    "0000139886": Founded(  # CONVENTION BUREAU - WROCŁAW
        (
            ResearchedOwner("GMINA WROCŁAW"),
            ResearchedOwner(
                'WROCŁAWSKIE PRZEDSIĘBIORSTWO "HALA LUDOWA" SP. Z O.O.', "0000051000"
            ),
        ),
        "https://convention.wroclaw.pl/wp-content/uploads/2022/08/Statut-Convention-Bureau-Wroclaw.pdf",
    ),
    "0000253076": Founded(  # FUNDUSZ GRANTOWY DLA PŁOCKA
        (
            ResearchedOwner("GMINA MIASTO PŁOCK"),
            ORLEN,
            ResearchedOwner("BASELL ORLEN POLYOLEFINS SP. Z O.O.", "0000143578"),
        ),
        "https://www.wilcoproject.eu/book/chapters/50-foundation-grant-fund-for-plock/",
    ),
    # ZAKŁAD NARODOWY IM. OSSOLIŃSKICH: a foundation the Act of 5 January 1995
    # set up, under the culture minister's supervision.
    "0000090878": Founded(
        (SKARB_PANSTWA,),
        "https://api.sejm.gov.pl/eli/acts/DU/1995/121/text/U/D19950121Lj.pdf",
    ),
    "0000730670": Founded(  # FUNDACJA INTELIGENTNA MAŁOPOLSKA, at MARR's office
        (
            ResearchedOwner(
                "MAŁOPOLSKA AGENCJA ROZWOJU REGIONALNEGO S.A.", "0000033198"
            ),
        ),
        "https://archiwum.marr.pl/wp-content/uploads/2019/07/serwis-prasowy-MARR-S.A.-01.07.2019.pdf",
    ),
    "0000526089": Founded(  # REVITA, Płock
        (
            ResearchedOwner(
                "AGENCJA REWITALIZACJI STARÓWKI ARS SP. Z O.O.", "0000044769"
            ),
        ),
        "https://nowybip.plock.eu/dokumenty/nowybip/dok/2025/MGT8SnzW/0d8b3a3ef6772d2ef10883694f6f3ff3.pdf",
    ),
    # FUNDACJA ENEA - ENERGIA WSPÓLNOTY: registered at Enea's head office in
    # 2025 as Enea wound the older Fundacja Enea down.
    "0001162550": Founded(
        (ENEA,),
        "https://biznes.interia.pl/polska-agencja-prasowa/news-fundacja-enea-energia-wspolnoty-inspiruje-do-dzialan-na-rzec,nId,22598632",
    ),
    # FUNDACJA UZDROWISKA SZCZAWNO-JEDLINA "STOKROTKA", struck off 2026: under
    # the spa company's name and at its address; the spa is the voivodeship's.
    "0000586292": Founded(
        (ResearchedOwner("UZDROWISKO SZCZAWNO-JEDLINA S.A.", "0000110745"),),
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000586292?rejestr=S&format=json",
    ),
    # FUNDACJA PGE ENERGIA CIEPŁA, first Fundacja Elektrowni Rybnik, struck off
    # 2021: one of PGE's two corporate foundations.
    "0000204954": Founded(
        (ResearchedOwner("PGE ENERGIA CIEPŁA S.A.", "0000013479"),),
        "https://raportzintegrowany2019.gkpge.pl/en/spoleczenstwo/zaangazowanie-spoleczne/",
    ),
    # Set up by public and private founders together: public, since any public
    # founder counts (decision on 2026-11-19). The private ones are not listed.
    "0000051191": Founded(  # PODLASKA FUNDACJA ROZWOJU REGIONALNEGO
        (SKARB_PANSTWA,), "https://pfrr.pl/o-fundacji/"
    ),
    # FUNDACJA ROZWOJU OŚRODKA AKADEMICKIEGO, Rzeszów: the voivode, the city and
    # the region's public universities, besides the diocese and an MP.
    "0000036081": Founded(
        (
            SKARB_PANSTWA,
            ResearchedOwner("GMINA MIASTO RZESZÓW"),
            ResearchedOwner("POLITECHNIKA RZESZOWSKA"),
        ),
        "https://bazhum.muzhp.pl/media/texts/resovia-sacra-studia-teologiczno-filozoficzne-diecezji-rzeszowskiej/2009-tom-16/resovia_sacra_studia_teologiczno_filozoficzne_diecezji_rzeszowskiej-r2009-t16-s287-298.pdf",
    ),
    # FUNDACJA OCHRONY WIELKICH JEZIOR MAZURSKICH: two voivodes and the lakes'
    # towns and gminas, besides seven private persons.
    "0000042009": Founded(
        (
            SKARB_PANSTWA,
            ResearchedOwner("MIASTO GIŻYCKO"),
            ResearchedOwner("MIASTO KĘTRZYN"),
            ResearchedOwner("MIASTO MRĄGOWO"),
            ResearchedOwner("GMINA RUCIANE-NIDA"),
        ),
        "https://jeziora.com.pl/o-nas/",
    ),
    # FUNDACJA PARK ŚLĄSKI, at the park company's address: CRBR (NIP 6272734162)
    # names two members of its founder's board, the company's president and
    # vice-president.
    "0000439455": Founded(
        (ResearchedOwner("PARK ŚLĄSKI IM. GEN. JERZEGO ZIĘTKA S.A.", "0000169777"),),
        "https://crbr.podatki.gov.pl/adcrbr/#/wyszukaj",
    ),
}


@dataclasses.dataclass(frozen=True)
class Members:
    """Who an association's ordinary members are, a public body among them."""

    members: str
    source: str


#: Associations, unions, chambers and employers' organisations with a public
#: body among their ordinary (voting) members - a gmina, powiat or
#: województwo, their unions, a public hospital, a municipal or state company -
#: and so public, as a public founder makes a foundation public. One such
#: member is enough, beside private ones too (decision on 2026-11-29; from
#: 2026-11-19 it took all of them). Supporting members without a vote do not
#: count, nor do public grants. A legal person can only be a supporting member
#: of an ordinary association (art. 10 ust. 3 Prawa o stowarzyszeniach), so a
#: public body votes only where another act lets it: an association of local
#: governments, a tourist organisation, an LGD, an employers' organisation, a
#: chamber. The register never lists members, so each was checked by hand,
#: with the source given beside it. No member is drawn as an owner:
#: `CompaniesKRS.add_public_members` marks the body itself.
PUBLIC_MEMBERS: dict[str, Members] = {
    # Checked on 2026-10-09 among the koryciarze leads.
    "0000214552": Members(  # "POMORSKIE W UNII EUROPEJSKIEJ"
        "Samorząd Województwa Pomorskiego, cities, powiaty and gminas: all 32"
        " ordinary members; 20 supporting members",
        "https://pomorskieregion.eu/en/about-us/",
    ),
    "0000010489": Members(  # "DOLNY ŚLĄSK W UNII EUROPEJSKIEJ"
        "17 local governments of Dolnośląskie",
        "https://umwd.dolnyslask.pl/index.php?id=3338",
    ),
    # STOWARZYSZENIE POLSKICH REGIONÓW KORYTARZA TRANSPORTOWEGO BAŁTYK-ADRIATYK
    "0000421737": Members(
        "the voivodeships along the corridor; supporting members without a vote",
        "https://bac.pl/statut/",
    ),
    # ZWIĄZEK PRACODAWCÓW PODMIOTÓW LECZNICZYCH SAMORZĄDU WOJEWÓDZTWA MAZOWIECKIEGO
    "0000241357": Members(
        "medical entities the Mazowieckie voivodeship owns",
        "https://www.pfsz.org/szpitalne-organizacje-partnerskie/",
    ),
    "0000040079": Members(  # ZWIĄZEK REGIONALNYCH PORTÓW LOTNICZYCH
        "11 regional airport companies, owned by voivodeships, cities and PPL",
        "https://rejestr.io/krs/40079/zwiazek-regionalnych-portow-lotniczych",
    ),
    # FUNDACJA "DOLNOŚLĄSKIE FORUM WODOCIĄGOWE": a foundation with members.
    "0000049893": Members(
        "about 51 municipal water companies of Dolnośląskie and Dresden's",
        "https://www.kierunekwodkan.pl/konferencja,2318,108690.html",
    ),
    # Checked on 2026-11-19 by the likely-public read: every ordinary member
    # a public body, as the statute or the members list says.
    # STOWARZYSZENIE GMIN I POWIATÓW MAŁOPOLSKI
    "0000182275": Members(
        (
            "94 gminas and 7 powiats of historical Małopolska; statute §7: an ordinary "
            "member can only be a gmina, powiat or województwo"
        ),
        "https://sgpm.krakow.pl/",
    ),
    # EUROREGION NYSA
    "0000055755": Members(
        "46 members: 39 gminas, 6 powiats and the Dolnośląskie województwo",
        "https://www.euroregion-nysa.pl/index.php/pl/start-pln/gminy-czlonkowskie",
    ),
    # STOWARZYSZENIE GMIN POLSKICH EUROREGIONU POMERANIA
    "0000005393": Members(
        (
            "92 gminas and powiats of zachodniopomorskie; statute §10.1: an ordinary "
            "member can only be a gmina or powiat of that województwo"
        ),
        "https://pomerania.org.pl/?page_id=460",
    ),
    # STOWARZYSZENIE GMIN UZDROWISKOWYCH RZECZPOSPOLITEJ POLSKIEJ
    "0000136278": Members(
        (
            "47 spa and resort gminas (Krynica-Zdrój, Ciechocinek, Kołobrzeg, Sopot, "
            "Kraków...); statute §4.1: ordinary members are gminas"
        ),
        "http://sgurp.pl/pl/1028/0/czlonkowie.html",
    ),
    # STOWARZYSZENIE GMIN I POWIATÓW "DOLNOŚLĄSKA KRAINA ROWEROWA"
    "0000098618": Members(
        "14 gminas and 2 powiats (milicki, trzebnicki)",
        "http://dolnoslaskakrainarowerowa.pl/o-nas",
    ),
    # STOWARZYSZENIE GMIN POLSKICH EUROREGIONU GLACENSIS
    "0000094436": Members(
        (
            "38: 34 gminas and 4 powiats; statute: 'Członkiem zwyczajnym może być każda"
            " gmina'"
        ),
        "https://euroregion-glacensis.ng.pl/37",
    ),
    # KONWENT WSPÓŁPRACY SAMORZĄDOWEJ POLSKA-UKRAINA
    "0000372491": Members(
        (
            "26 local governments of every level; statute §9-10: ordinary members can "
            "only be Polish local government units"
        ),
        (
            "https://bip.gmina.kolobrzeg.pl/fileadmin/bip_files/ugkolobrzeg/statut_KWSP"
            "U_.pdf"
        ),
    ),
    # STOWARZYSZENIE GMIN POLSKA SIEĆ ENERGIE CITES
    "0000129013": Members(
        (
            "40 cities and gminas (Warszawa, Bydgoszcz, Bielsko-Biała, Konin, Zamość, "
            "Żory...), Metropolia Bydgoszcz and a Lithuanian gmina; statute..."
        ),
        "https://www.pnec.org.pl/pl/stowarzyszenie/czlonkowie-zwyczajni",
    ),
    # STOWARZYSZENIE "METROPOLIA WARSZAWA"
    "0000203026": Members(
        (
            "79: 70 gminas including m.st. Warszawa, and 9 powiats; statute §11.1: "
            "gminas and powiats of the Warsaw capital region"
        ),
        "https://sm.waw.pl/gminy-stowarzyszone/",
    ),
    # ZWIĄZEK GMIN WIEJSKICH RZECZYPOSPOLITEJ POLSKIEJ
    "0000088063": Members(
        (
            "About 650 rural and urban-rural gminas; statute §10.1: any rural or "
            "urban-rural gmina"
        ),
        "https://www.zgwrp.pl/lista-gmin-czlonkowskich/",
    ),
    # STOWARZYSZENIE GMIN POLSKICH EUROREGIONU PRADZIAD
    "0000036957": Members(
        (
            "47: 42 gminas and 5 powiats of Opolskie; statute §11.1: gminas and powiats"
            " of the Opolskie województwo"
        ),
        "https://europradziad.pl/o-euroregionie-pradziad/czlonkowie/gminy-polskie/",
    ),
    # ZWIĄZEK GMIN POMORSKICH
    "0000055250": Members(
        "Gminas only: 89 in September 2019; statute §9: ordinary members are gminas",
        (
            "https://rada.wladyslawowo.pl/pliki/wladyslawowo/zalaczniki/671/zal-nr-1-do"
            "-iv-65-2024.pdf"
        ),
    ),
    # STOWARZYSZENIE GMIN I POWIATÓW WIELKOPOLSKI
    "0000062601": Members(
        (
            "179: 154 gminas and cities including Poznań, and 25 powiats; statute §8: "
            "the association groups gminas and powiats"
        ),
        "https://sgipw.wlkp.pl/cms/8563/czlonkowie",
    ),
    # STOWARZYSZENIE GMIN POLSKICH EUROREGIONU "PRO EUROPA VIADRINA"
    "0000078219": Members(
        "28 gminas and 3 powiats of northern Lubuskie; statute §10: gminas and powiats",
        "https://www.euroregion-viadrina.pl/czlonkowie.html",
    ),
    # ZWIĄZEK GMIN I POWIATÓW SUBREGIONU ZACHODNIEGO WOJEWÓDZTWA ŚLĄSKIEGO Z SIEDZIBĄ W
    # RYBNIKU
    "0000107150": Members(
        (
            "28: 25 gminas and cities and 3 powiats; an ordinary member can only be a "
            "gmina or powiat of the subregion"
        ),
        "https://subregion.pl/stowarzyszenie/czlonkowie/",
    ),
    # FEDERACJA REGIONALNYCH ZWIĄZKÓW GMIN I POWIATÓW RP
    "0000227293": Members(
        (
            "18 regional associations of local governments (SGiPM, Związek Gmin "
            "Pomorskich, SGU RP, PSST, Związek Miast i Gmin Morskich...), together..."
        ),
        "https://lubliniec.starostwo.gov.pl/pobierz/309aea457b8f49864e35df8e5263b28f",
    ),
    # STOWARZYSZENIE GMIN GÓRNICZYCH W POLSCE
    "0000041508": Members(
        (
            "21 gminas listed as members by a KRS-data aggregator (Bestwina, Bieruń, "
            "Czerwionka-Leszczyny, Gierałtowice, Pszów, Radlin, Wałbrzych,..."
        ),
        "https://krs-pobierz.pl/gmin-gorniczych-w-polsce-i0000041508",
    ),
    # STOWARZYSZENIE AGLOMERACJA WROCŁAWSKA
    "0000476062": Members(
        (
            "35 gminas and powiats of the Wrocław agglomeration; statute §8: gminas and"
            " powiats"
        ),
        (
            "https://www.oborniki-slaskie.pl/sites/default/files/projekt_aglomeracja_wr"
            "oclawska.pdf"
        ),
    ),
    # STOWARZYSZENIE "EUROREGION NIEMEN"
    "0000060828": Members(
        "35: the Podlaskie województwo, 6 powiats, 6 cities and 22 gminas",
        "https://niemen.org.pl/czlonkowie/",
    ),
    # KUJAWSKO-POMORSKIE SAMORZĄDOWE STOWARZYSZENIE SALUTARIS
    "0000438932": Members(
        (
            "108 members, local government units paying per-resident fees (gminas, "
            "powiats, the województwo)"
        ),
        (
            "https://bip.kujawsko-pomorskie.pl/download/attachment/83667/informacja-o-d"
            "zialalnosci-kujawsko-pomorskiego-samorzadowego-stowarzyszenia-salutaris.pd"
            "f"
        ),
    ),
    # ZRZESZENIE GMIN WOJEWÓDZTWA LUBUSKIEGO
    "0000003707": Members(
        "all 82 gminas of the Lubuskie voivodeship",
        (
            "https://lubuskie.pl/wiadomosci/25046/dialog-i-zintegrowane-dzialania-to-kl"
            "ucz-do-rozwoju-lubuskiego-.pdf"
        ),
    ),
    # STOWARZYSZENIE POWIATÓW I GMIN DORZECZA BZURY
    "0000130227": Members(
        (
            "powiats and gminas of the Bzura basin; registered statute clause: 'jest "
            "stowarzyszeniem jednostek samorządu terytorialnego związanych z..."
        ),
        "https://rejestr.io/krs/0000130227",
    ),
    # STOWARZYSZENIE JEDNOSTEK SAMORZĄDU TERYTORIALNEGO NA RZECZ BUDOWY DRÓG
    # EKSPRESOWYCH S-8
    "0000314359": Members(
        "gminas and powiats along the S-8 and S-14 routes; no list or count found",
        "https://www.gov.pl/attachment/b25a00be-a04a-4cc1-b6f1-2bf37f9ad849",
    ),
    # METROPOLIA POZNAŃ
    "0000384961": Members(
        "23 local governments: Miasto Poznań, Powiat Poznański and 21 gminas and towns",
        "https://www.metropoliapoznan.pl/o-nas",
    ),
    # STOWARZYSZENIE AGLOMERACJA KONIŃSKA
    "0000929270": Members(
        "16: Miasto Konin, Powiat Koniński and 14 gminas",
        "https://aglomeracjakoninska.org/o-nas/czlonkowie/",
    ),
    # STOWARZYSZENIE GMIN RZECZYPOSPOLITEJ POLSKIEJ REGION KOZŁA
    "0000164296": Members(
        "6 gminas: Babimost, Kargowa, Siedlec, Zbąszyń, Zbąszynek, Trzciel",
        "https://pl.wikipedia.org/wiki/Region_Kozła",
    ),
    # STOWARZYSZENIE SĄDECKI OBSZAR FUNKCJONALNY
    "0000914712": Members(
        "17: Miasto Nowy Sącz and 16 gminas of powiat nowosądecki",
        "https://gminagrybow.pl/edc_media/Manager/Projekt-strategii-zit-sof.pdf",
    ),
    # STOWARZYSZENIE GMIN "MAŁE TRÓJMIASTO KASZUBSKIE"
    "0000051326": Members(
        "3 towns: Wejherowo, Reda, Rumia",
        "https://pl.wikipedia.org/wiki/Małe_Trójmiasto_Kaszubskie",
    ),
    # STOWARZYSZENIE AGLOMERACJA KALISKO-OSTROWSKA
    "0000547613": Members(
        (
            "25 local governments: Kalisz, Ostrów Wielkopolski, 7 urban-rural and 13 "
            "rural gminas, 3 powiats"
        ),
        "https://sako-info.pl/o-nas/czlonkowie/",
    ),
    # WIELKOPOLSKI OŚRODEK KSZTAŁCENIA I STUDIÓW SAMORZĄDOWYCH
    "0000078584": Members(
        (
            "279 local governments: 249 gminas from six voivodeships and 30 "
            "Wielkopolska powiats; statute: ordinary members are local government units"
        ),
        "http://www2.wokiss.pl/o-wokiss/",
    ),
    # STOWARZYSZENIE GMIN I POWIATÓW ZLEWNI RZEKI JEZIORKI
    "0000036195": Members(
        "12: powiats grójecki, piaseczyński, żyrardowski and 9 gminas",
        (
            "https://www.konstancinjeziorna.pl/news/zastepczyni-burmistrza-nowa-prezesk"
            "a-zarzadu-krainy-jeziorki"
        ),
    ),
    # STOWARZYSZENIE ZDROWYCH MIAST POLSKICH
    "0000196073": Members(
        "38 cities and gminas; statute § 6: ordinary members are gminas or powiats",
        "https://www.szmp.pl/staff",
    ),
    # STOWARZYSZENIE GORLICKI OBSZAR FUNKCJONALNY
    "0000930319": Members(
        (
            "3 gminas: Miasto Gorlice, Gmina Gorlice, Gmina Sękowa (its founders, "
            "October 2021)"
        ),
        "https://gof.gorlice.pl/o-nas/",
    ),
    # ZWIĄZEK MIAST I GMIN NADWIŚLAŃSKICH
    "0000062847": Members(
        (
            "cities on the Vistula, 24 in 2013 (named Związek Miast Nadwiślańskich "
            "until its statute was rewritten in 2026)"
        ),
        (
            "https://mst-solec-kujawski.arch.rbip.mojregion.info/wp-content/uploads/sit"
            "es/122/2012/07/statut_ZMN_2012.pdf"
        ),
    ),
    # STOWARZYSZENIE SAMORZĄDÓW POWIATU TOMASZOWSKIEGO
    "0000064144": Members(
        (
            "all local governments of powiat tomaszowski (Lubelskie): the powiat and "
            "its gminas; founders were Powiat Tomaszowski, Miasto Tomaszów..."
        ),
        (
            "https://www.kronikatygodnia.pl/artykul/56593,jubileusz-stowarzyszenia-samo"
            "rzadow-powiatu-tomaszowskiego-wspolnie-dzialaja-od-25-lat"
        ),
    ),
    # STOWARZYSZENIE GMIN ZACHODNIEGO MAZOWSZA MAZOVIA
    "0000211876": Members(
        (
            "7 gminas: Błonie, Brwinów, Leszno, Michałowice, Milanówek, Nadarzyn, "
            "Podkowa Leśna"
        ),
        "https://www.brwinow.pl/aktualnosci/839-20-lecie-stowarzyszenia-mazovia.html",
    ),
    # STOWARZYSZENIE JEDNOSTEK SAMORZĄDU TERYTORIALNEGO NA RZECZ BUDOWY DROGI
    # EKSPRESOWEJ S-12
    "0000266482": Members(
        (
            "17 local governments: powiats sieradzki, piotrkowski, zwoleński, "
            "jarociński; Radom, Pionki; gminas Sulejów, Opatówek, Jaraczewo, Zwoleń,..."
        ),
        (
            "https://wartowiedziec.pl/komunikacja-i-transport/32550-samorzdy-na-rzecz-b"
            "udowy-drogi-ekspersowej-s12"
        ),
    ),
    # MAZOWIECKIE STOWARZYSZENIE GMIN NA RZECZ ROZWOJU SPOŁECZEŃSTWA INFORMACYJNEGO
    "0000306210": Members(
        (
            "Mazowsze gminas; founders (Sochaczew, February 2008) included Błonie, "
            "Ciechanów, Gostynin, Grodzisk Mazowiecki, Kozienice, Legionowo and..."
        ),
        "https://mssi.pl/o-nas/",
    ),
    # STOWARZYSZENIE SAMORZĄDÓW EUROREGION ROZTOCZE
    "0000846540": Members(
        (
            "local governments of Roztocze in Lubelskie and Podkarpackie (Powiat "
            "Tomaszowski sits on its board); no count or full list found"
        ),
        (
            "https://www.zpp.pl/storage/library/2024-08/169f1d8c40f4a97ff6203f3aaef49c7"
            "d.pdf"
        ),
    ),
    # STOWARZYSZENIE OBSZARU PROWADZENIA POLITYKI TERYTORIALNEJ POWIATU INOWROCŁAWSKIEGO
    "0001015510": Members(
        (
            "7: Powiat Inowrocławski (leader) and gminas Kruszwica, Janikowo, Pakość, "
            "Złotniki Kujawskie, Gniewkowo, Dąbrowa Biskupia"
        ),
        (
            "https://cms-v2-files.idcom-jst.pl/sites/12/wiadomosci/120987/files/za._1_s"
            "trategia_terytorialna_oppt_inowrocawia-2025_08_15.pdf"
        ),
    ),
    # POROZUMIENIE GMIN GÓRSKICH RZECZYPOSPOLITEJ POLSKIEJ
    "0001040259": Members(
        (
            "mountain gminas meeting statutory conditions, reported as close to 20, "
            "e.g. Szczyrk, Wisła, Istebna, Świeradów-Zdrój, Duszniki-Zdrój,..."
        ),
        "https://wiadomosci.ox.pl/istebna-tez-za-porozumieniem,85770",
    ),
    # PODKARPACKIE STOWARZYSZENIE SAMORZĄDÓW TERYTORIALNYCH
    "0000008338": Members(
        (
            "147 Podkarpackie local governments: the województwo, 18 powiats, 15 "
            "cities, 28 urban-rural gminas, 85 rural gminas"
        ),
        "https://psst.rzeszow.pl/index.php/czlonkostwo/czlonkowie",
    ),
    # STOWARZYSZENIE GMIN DORZECZA GÓRNEJ ODRY Z SIEDZIBĄ W RACIBORZU
    "0000004694": Members(
        (
            "22 gminas of powiats raciborski, głubczycki, rybnicki and wodzisławski "
            "(Polish side of Euroregion Silesia)"
        ),
        "https://www.euroregion-silesia.pl/index,czlonkowie-strony-polskiej,31.html",
    ),
    # STOWARZYSZENIE GMIN RZECZYPOSPOLITEJ POLSKIEJ EUROREGION BAŁTYK
    "0000042453": Members(
        (
            "43: 42 gminas of Pomorskie and Warmińsko-Mazurskie (incl. Gdańsk, Gdynia, "
            "Elbląg, Olsztyn) and Powiat Bartoszycki"
        ),
        (
            "https://eurobalt.org.pl/stowarzyszenie-gmin-rp-euroregion-baltyk/gminy-czl"
            "onkowskie-stowarzyszenia-gmin-rp-euroregionu-baltyk/"
        ),
    ),
    # STOWARZYSZENIE GMIN, POWIATÓW I WOJEWÓDZTW "DROGA S11"
    "0000271208": Members(
        (
            "55 gminas, powiats and województwa along the planned S11 in "
            "Zachodniopomorskie, Wielkopolskie, Opolskie and Śląskie (59 in 2016)"
        ),
        "https://www.koszalin.pl/pl/printpdf/10774",
    ),
    # STOWARZYSZENIE METROPOLIA KRAKOWSKA
    "0000514292": Members(
        (
            "15 gminas: Kraków and Biskupice, Czernichów, Igołomia-Wawrzeńczyce, "
            "Kocmyrzów-Luborzyca, Liszki, Michałowice, Mogilany, Niepołomice,..."
        ),
        "http://www.metropoliakrakowska.pl/stowarzyszenie/o-nas",
    ),
    # STOWARZYSZENIE SAMORZĄDÓW EUROREGIONU "BUG"
    "0000047411": Members(
        (
            "65 Lubelskie local governments per the site (62 listed): Województwo "
            "Lubelskie, 4 powiats (bialski, łęczyński, parczewski, włodawski),..."
        ),
        "https://euroregionbug.pl/czlonkowie-stowarzyszenia/",
    ),
    # ZWIĄZEK GMIN I POWIATÓW SUBREGIONU CENTRALNEGO WOJEWÓDZTWA ŚLĄSKIEGO
    "0000485018": Members(
        "81 gminas and powiats of Śląskie",
        "https://subregioncentralny.pl/o-nas",
    ),
    # ZWIĄZEK GMIN I POWIATÓW SUBREGIONU PÓŁNOCNEGO WOJEWÓDZTWA ŚLĄSKIEGO
    "0000821458": Members(
        (
            "34: 31 gminas (incl. Częstochowa, Myszków, Kłobuck) and 3 powiats "
            "(częstochowski, kłobucki, myszkowski)"
        ),
        "https://www.subregion-polnocny.pl/stowarzyszenie/czlonkowie/",
    ),
    # ZWIĄZEK MIAST I GMIN MORSKICH
    "0000045355": Members(
        (
            "27 coastal cities and gminas (e.g. Gdańsk, Gdynia, Sopot, Szczecin, "
            "Świnoujście, Kołobrzeg, Elbląg, Hel, Łeba)"
        ),
        "https://zmigm.org.pl/delagaci-2024-2029/",
    ),
    # ZWIĄZEK MIAST POLSKICH
    "0000069153": Members(
        "390 cities",
        "https://pl.wikipedia.org/wiki/Związek_Miast_Polskich",
    ),
    # ZWIĄZEK POWIATÓW POLSKICH
    "0000094303": Members(
        "315 powiats and cities with powiat rights",
        "https://pl.wikipedia.org/wiki/Związek_Powiatów_Polskich",
    ),
    # ZWIĄZEK SAMORZĄDÓW POLSKICH
    "0000689669": Members(
        "gminas, powiats and województwa, over 100 members in 2023",
        "https://api.sejm.gov.pl/sejm/term9/prints/3284/3284.pdf",
    ),
    # ZWIĄZEK WOJEWÓDZTW RZECZYPOSPOLITEJ POLSKIEJ
    "0000117252": Members(
        "all 16 województwa",
        "https://pl.wikipedia.org/wiki/Związek_Województw_Rzeczypospolitej_Polskiej",
    ),
    # ŁÓDZKI OBSZAR METROPOLITALNY
    "0000511578": Members(
        (
            "27: Miasto Łódź, 4 powiats (brzeziński, łódzki wschodni, pabianicki, "
            "zgierski) and 22 gminas, as founding members"
        ),
        "https://www.lom.lodz.pl/wp-content/uploads/Statut_tekst_jedn_29_09_22.pdf",
    ),
    # ŚLĄSKI ZWIĄZEK GMIN I POWIATÓW
    "0000070883": Members(
        "170: 154 gminas and 16 powiats of Śląskie",
        "https://silesia.org.pl/gminy-i-powiaty/",
    ),
    # One public voting member is enough since 2026-11-29: the bodies filed as
    # mixed on 2026-11-19, and four that only all-public membership held back.
    "0000069058": Members(  # ZWIĄZEK PRACODAWCÓW KOLEJOWYCH
        "42 of 43: PKP S.A., PKP PLK and their companies, PKP Intercity, PKP"
        " CARGO, PGE Energetyka Kolejowa, Koleje Mazowieckie, Koleje Śląskie,"
        " POLREGIO, CPK...; TK Telekom (Netia) is the private one",
        "https://zpkpkp.pl/nasi-czlonkowie/",
    ),
    "0000196452": Members(  # ŚLĄSKA ORGANIZACJA TURYSTYCZNA
        "Województwo Śląskie, 6 cities and gminas, 5 associations of gminas,"
        " public museums, universities and culture institutions among its 72"
        " ordinary members, beside travel agencies, hotels and PTTK branches",
        "https://www.silesia-sot.pl/czlonkowie/",
    ),
    "0000377161": Members(  # WARSZAWSKA ORGANIZACJA TURYSTYCZNA
        "Miasto Stołeczne Warszawa, its statutory initiating member, beside"
        " hotels, tour operators and agencies",
        "https://wot.waw.pl/en/miasto-stoleczne-warszawa/",
    ),
    "0000628522": Members(  # ZWIĄZEK SAMORZĄDOWYCH PRZEWOŹNIKÓW KOLEJOWYCH
        "8 of 10: Koleje Mazowieckie, Koleje Śląskie, Koleje Dolnośląskie, Koleje"
        " Wielkopolskie, Koleje Małopolskie, ŁKA, WKD and SKM Warszawa, beside"
        " Arriva RP and SKPL Cargo",
        "https://pl.wikipedia.org/wiki/Zwi%C4%85zek_Samorz%C4%85dowych_Przewo%C5%BAnik%C3%B3w_Kolejowych",
    ),
    # WIELKOPOLSKI ZWIĄZEK ZAKŁADÓW OPIEKI ZDROWOTNEJ - ORGANIZACJA PRACODAWCÓW
    "0000103203": Members(
        "28 of 32: SPZOZ, voivodeship and municipal hospitals, the blood centre"
        " and the ambulance station of Wielkopolskie",
        "https://wzzoz-op.pl/wykaz-czlonkow/",
    ),
    "0000402294": Members(  # POLSKA FEDERACJA SZPITALI
        "public hospitals (SPZOZ, clinical, voivodeship and powiat ones), about"
        " 70-75% of its ordinary members, beside private chains",
        "https://www.pfsz.org/czlonkowie-zwyczajni-pfsz/",
    ),
    "0000610477": Members(  # OGÓLNOPOLSKI ZWIĄZEK PRACODAWCÓW SZPITALI POWIATOWYCH
        "SPZOZ and powiat-owned hospital companies in all 16 regional lists,"
        " beside private operators",
        "https://ozpsp.pl/czlonkowie/dolnoslaskie",
    ),
    # ZWIĄZEK PRACODAWCÓW-MAZOWIECKIE POROZUMIENIE SZPITALI POWIATOWYCH
    "0000254858": Members(
        "powiat-owned hospitals of Mazowieckie",
        "https://ozpsp.pl/czlonkowie/mazowieckie",
    ),
    # ZWIĄZEK PRACODAWCÓW POWIATOWYCH ZAKŁADÓW OPIEKI ZDROWOTNEJ (Końskie)
    "0000178875": Members(
        "powiat health care units of Świętokrzyskie, by its name",
        "https://wartowiedziec.pl/polityka-zdrowotna/18362-sytuacja-szpitali-powiatowych-coraz-trudniejsza",
    ),
    "0000015704": Members(  # POLSKA IZBA PRZEMYSŁU CHEMICZNEGO
        "Grupa Azoty companies, ORLEN subsidiaries, PERN, KGHM and state research"
        " institutes, about a fifth of its members",
        "https://pipc.org.pl/en/members/",
    ),
    "0000143125": Members(  # ZWIĄZEK PRODUCENTÓW CUKRU W POLSCE
        "Krajowa Grupa Spożywcza S.A. (Skarb Państwa), beside Pfeifer & Langen,"
        " Südzucker and Nordzucker",
        "https://cukier.org.pl/pl/zwiazek/czlonkowie",
    ),
    "0000170196": Members(  # IZBA GOSPODARCZA KOMUNIKACJI MIEJSKIEJ
        "municipal transport companies: MPK Kraków, MPK Łódź, MPK Lublin,"
        " Gdańskie Autobusy i Tramwaje, Tramwaje Śląskie...",
        "https://db.igkm.pl",
    ),
    "0000250022": Members(  # STOWARZYSZENIE GMIN DUNAJEC-BIAŁA
        "gminas Ciężkowice, Pleśna, Wojnicz and Zakliczyn, members of this LEADER"
        " local action group beside social and economic partners",
        "http://www.dunajecbiala.pl/",
    ),
    # STOWARZYSZENIE POWIATÓW I GMIN LEŻĄCYCH NA TERENIE ZLEWNI RZEKI DUNAJEC
    "0000025853": Members(
        "powiats and gminas of the Dunajec catchment, by its name; the voivode"
        " supervised it, as for an association of local governments",
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000025853?rejestr=S&format=json",
    ),
    "0000405007": Members(  # STOWARZYSZENIE "AGLOMERACJA ZIELONOGÓRSKA"
        "gminas: its registered aim is the art. 84 u.s.g. formula of an"
        " association of gminas",
        "https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/0000405007?rejestr=S&format=json",
    ),
    # Tourist organisations, read on 2026-11-29: the act on the Polish Tourist
    # Organisation lets local governments be their ordinary members.
    "0000062136": Members(  # DOLNOŚLĄSKA ORGANIZACJA TURYSTYCZNA
        "Województwo Dolnośląskie, Wrocław, Wałbrzych, Jelenia Góra, Powiat"
        " Wrocławski, Powiat Kłodzki and about 60 more gminas and powiats",
        "https://dot.org.pl/jednostki-samorzadu-terytorialnego/",
    ),
    # REGIONALNA ORGANIZACJA TURYSTYCZNA WOJEWÓDZTWA ŚWIĘTOKRZYSKIEGO
    "0000098045": Members(
        "Województwo Świętokrzyskie, Miasto Kielce, powiats and gminas",
        "https://rot.swietokrzyskie.travel/czlonkowie/",
    ),
    "0000139108": Members(  # GDAŃSKA ORGANIZACJA TURYSTYCZNA
        "Gmina Miasta Gdańska, an ordinary member paying 9,220,000 zł for 2026,"
        " and city units such as Muzeum Gdańska and Hevelianum",
        "https://gcb.bifrost.lepsze.it/res/961/73225/Uchwala_nr_3_2026_ws._ustalenia_wysokosci_skladek_czlonkowskich_na_2026_r..docx.pdf",
    ),
    "0000260657": Members(  # MAZOWIECKA REGIONALNA ORGANIZACJA TURYSTYCZNA
        "Województwo Mazowieckie (6 votes at the Walne Zebranie), m.st. Warszawa"
        " (2), gminas and powiats",
        "https://www.mrot.pl/wp-content/uploads/2026/05/Statut-MROT-WZ-23.04.2026.pdf",
    ),
    # LOKALNA ORGANIZACJA TURYSTYCZNA AGLOMERACJA WAŁBRZYSKA
    "0000414634": Members(
        "Gmina Wałbrzych, Powiat Wałbrzyski, Świdnica, Głuszyca, Strzegom,"
        " Świebodzice, Jedlina-Zdrój and other gminas",
        "https://lotaw.pl/informacje/wykaz-czlonkow.html",
    ),
    "0000165252": Members(  # OPOLSKA REGIONALNA ORGANIZACJA TURYSTYCZNA
        "Województwo Opolskie, Opole, Kędzierzyn-Koźle and about 30 gminas",
        "https://orot.pl/335/czlonkowie-orot.html",
    ),
    # DARŁOWSKA LOKALNA ORGANIZACJA TURYSTYCZNA W DORZECZU WIEPRZY I GRABOWEJ
    "0000435408": Members(
        "Powiat Sławieński, Darłowo, Sławno and gminas Darłowo, Sławno,"
        " Malechowo and Postomino; 9 of its 13 board members came from them (2015)",
        "https://wnus.usz.edu.pl/er/file/article/download/1186.pdf",
    ),
    # REGIONALNA ORGANIZACJA TURYSTYCZNA WOJEWÓDZTWA ŁÓDZKIEGO
    "0000115583": Members(
        "Województwo Łódzkie, Tomaszów Mazowiecki, Koluszki, Wieluń and other gminas",
        "https://lodzkie.travel/czlonkowie-rotwl/",
    ),
    "0000177559": Members(  # POMORSKA REGIONALNA ORGANIZACJA TURYSTYCZNA
        "Samorząd Województwa Pomorskiego, Gdańsk, Gdynia, Sopot, Słupsk, three"
        " powiats, Port Lotniczy Gdańsk and Zarząd Morskiego Portu Gdynia",
        "https://prot.gda.pl/o-nas/kim-jestesmy/",
    ),
    # LUBUSKA REGIONALNA ORGANIZACJA TURYSTYCZNA "LOTUR"
    "0000210595": Members(
        "Województwo Lubuskie, which set it up in 2003, Zielona Góra, Nowa Sól,"
        " Żagań, Powiat Krośnieński and about 13 gminas",
        "https://lotur.eu/lista-czlonkow/",
    ),
    # LOKALNA ORGANIZACJA TURYSTYCZNA "LIGA MIEJSC ŚWIATOWEGO DZIEDZICTWA W POLSCE"
    "0000252943": Members(
        "Toruń, Zamość, m.st. Warszawa, Kraków (leaving), Jawor, Świdnica,"
        " Oświęcim, Tarnowskie Góry and other gminas with a UNESCO site",
        "https://worldheritage.pl/czlonkowie/",
    ),
    # LOKALNA ORGANIZACJA TURYSTYCZNA POWIATU KRAKOWSKIEGO "POD KRAKOWEM"
    "0001097654": Members(
        "Powiat Krakowski, which proposed it, and gminas Jerzmanowice-Przeginia,"
        " Krzeszowice, Skała, Słomniki, Zielonki and Iwanowice",
        "https://lotpodkrakowem.pl/",
    ),
    # ZACHODNIOPOMORSKA REGIONALNA ORGANIZACJA TURYSTYCZNA
    "0000010273": Members(
        "Województwo Zachodniopomorskie (4 votes at the Walne Zebranie),"
        " Szczecin, Koszalin, Kołobrzeg, about 20 more gminas and two powiats",
        "https://zrot.pl/lista-czlonkow/",
    ),
    # STOWARZYSZENIE "LOKALNA ORGANIZACJA TURYSTYCZNA GMINY KOŚCIELISKO"
    "0000651172": Members(
        "Gmina Kościelisko, whose council set it up in 2016 and whose secretary"
        " was its president",
        "https://gminakoscielisko.pl/file/get/nowiny/nowiny1.pdf",
    ),
    # Other membership bodies, read on 2026-11-29: associations of local
    # governments, LGDs and LGRs, employers' organisations, sports federations.
    "0000080678": Members(  # STOWARZYSZENIE "REGION BESKIDY"
        "Bielsko-Biała, the Bielski, Żywiecki, Pszczyński, Suski and Oświęcimski"
        " powiats and about 40 gminas; only powiats and gminas are ordinary members",
        "https://www.euroregion-beskidy.pl/czlonkowie-euroregion/",
    ),
    "0000053779": Members(  # KONFEDERACJA LEWIATAN
        "direct members Poczta Polska, ORLEN, PKO Bank Polski, PZU, Polskie Porty"
        " Lotnicze and Totalizator Sportowy, beside private employers",
        "https://lewiatan.org/czlonkowie-lewiatana/",
    ),
    "0000047928": Members(  # PRACODAWCY RZECZYPOSPOLITEJ POLSKIEJ
        "PSE, PGE, ORLEN, PKO Bank Polski, PGZ (its chief sits on the Rada), LOT,"
        " Tauron, Enea, JSW, Metro Warszawskie, MPWiK Warszawa, POLREGIO...",
        "https://pracodawcyrp.pl/o-nas/czlonkowie",
    ),
    "0000064328": Members(  # DOLNOŚLĄSKI ZWIĄZEK PIŁKI NOŻNEJ
        "its member clubs include WKS Śląsk Wrocław S.A. (Wrocław 99.11%) and"
        " KGHM Zagłębie Lubin S.A. (KGHM 100%)",
        "https://dzpn.pl/wp-content/uploads/2026/03/STATUT-Dolnoslaskiego-Zwiazku-Pilki-Noznej.pdf",
    ),
    # STOWARZYSZENIE LOKALNA GRUPA DZIAŁANIA ZIEMIA BIELSKA
    "0000305315": Members(
        "gminas Bestwina, Buczkowice, Czechowice-Dziedzice, Jasienica, Jaworze,"
        " Kozy, Porąbka, Wilamowice and Wilkowice, and Powiat Bielski",
        "https://ziemiabielska.pl/walne-zebranie-czlonkow-23/",
    ),
    "0000234873": Members(  # ZWIĄZEK PRACODAWCÓW MEDIÓW PUBLICZNYCH
        "the public broadcasters, all Treasury companies; Radio Lublin's"
        " liquidator chairs its audit committee",
        "https://radio.lublin.pl/2024/05/miroslaw-kasprzak-przewodniczacym-komisji-rewizyjnej-zwiazku-pracodawcow-mediow-publicznych",
    ),
    # DARŁOWSKA LOKALNA GRUPA RYBACKA W DORZECZU WIEPRZY, GRABOWEJ I UNIEŚCI
    "0000338834": Members(
        "Darłowo (town and gmina), Malechowo, Polanów, Sianów, Sławno (town and"
        " gmina) and Postomino",
        "https://dlgr.pl/page_attach/1748254887.pdf",
    ),
    "0000672364": Members(  # STOWARZYSZENIE BIZNES - NAUKA - SAMORZĄD "PRO SILESIA"
        "Województwo Śląskie, Górnośląsko-Zagłębiowska Metropolia, Katowice,"
        " Gliwice, Bytom and other cities; only local governments vote",
        "https://www.prosilesia.pl/czlonkowie",
    ),
    "0000345828": Members(  # LOKALNA GRUPA RYBACKA BIELSKA KRAINA
        "gminas Jasienica, Bestwina, Wilamowice, Czechowice-Dziedzice and"
        " Jaworze, and Powiat Bielski",
        "https://bielskakraina.pl/czlonkowie-lgr/",
    ),
    # ŚLĄSKI ZWIĄZEK PRACODAWCÓW ZAKŁADÓW OPIEKI ZDROWOTNEJ
    "0000076033": Members(
        "public hospitals, among them Bielsko-Biała's Beskidzkie Centrum"
        " Onkologii, whose head is the union's prezes",
        "https://rejestr.io/krs/0000076033",
    ),
    # POLSKA IZBA GOSPODARCZA SPOŁECZNEGO BUDOWNICTWA MIESZKANIOWEGO
    "0000096465": Members(
        "municipal TBS companies: Bielsko-Bialskie TBS, Elbląskie TBS,"
        " Katowickie TBS, Gdańskie TBS, Bydgoskie TBS, Kieleckie TBS...",
        "https://izbasbm.pl/podmioty",
    ),
    # STOWARZYSZENIE LOKALNA GRUPA DZIAŁANIA "SZLAKIEM GRANITU"
    "0000312557": Members(
        "17 public-sector members of 68 (2023), the gminas of its area",
        "https://lgd-szlakiemgranitu.pl/wp-content/uploads/2026/10/LSR_2023-2027_z-dnia_19.08.2026-do-aneksu-nr-6.pdf",
    ),
    "0000258736": Members(  # LOKALNA GRUPA DZIAŁANIA "PODGRODZIE TORUŃSKIE"
        "19 public-sector members of 163, mostly gminas, Gmina Obrowo among them",
        "https://podgrodzie-torunskie.pl/art/files/2130",
    ),
    # STOWARZYSZENIE ROZWOJU I WSPÓŁPRACY REGIONALNEJ "OLZA"
    "0000298555": Members(
        "Powiat Cieszyński and gminas Cieszyn, Ustroń, Wisła, Skoczów, Istebna"
        " and others; only gminas and powiats are members",
        "https://olza.pl/samorzady-czlonkowskie",
    ),
    "0000631792": Members(  # STOWARZYSZENIE RADOMSKIEGO OBSZARU FUNKCJONALNEGO
        "Gmina Miasta Radom, Powiat Radomski and 12 gminas of the area",
        "http://stowarzyszenierof.pl/czlonkowie.html",
    ),
    "0000059947": Members(  # ŚLĄSKI ZWIĄZEK PIŁKI NOŻNEJ
        "its member clubs include GKS Katowice S.A. (Katowice 89.75%) and Piast"
        " Gliwice S.A. (Gliwice)",
        "https://slzpn.pl/wp-content/plugins/download-attachments/includes/download.php?id=2112",
    ),
    "0000208891": Members(  # FORUM KOLEJOWE RAILWAY BUSINESS FORUM
        "PKP S.A., PKP Intercity, PKP Informatyka, Koleje Mazowieckie, Koleje"
        " Śląskie, Koleje Dolnośląskie, ŁKA, SKM Warszawa, WKD, POLREGIO, WARS",
        "https://rbf.net.pl/czlonkowie",
    ),
    "0000036161": Members(  # ZWIĄZEK PRACODAWCÓW-SZPITALI WARMII I MAZUR
        "public hospitals (SPZOZ) of Warmia and Mazury, whose heads hold its"
        " prezes and vice-prezes",
        "https://rejestr.io/krs/0000036161",
    ),
    # ZRZESZENIE SZPITALI POWIATOWYCH I MIEJSKICH WOJEWÓDZTWA ŁÓDZKIEGO
    "0000291328": Members(
        "powiat and municipal hospitals of Łódzkie, Łódź's Miejskie Centrum"
        " Medyczne among them",
        "https://rejestr.io/krs/0000291328",
    ),
    # STOWARZYSZENIE RZESZOWSKIEGO OBSZARU FUNKCJONALNEGO
    "0000563643": Members(
        "Gmina Miasto Rzeszów and 14 other gminas of the area",
        "https://rof.org.pl/o-stowarzyszeniu-rof/",
    ),
    "0000058900": Members(  # ZWIĄZEK PRACODAWCÓW PRZEMYSŁU HUTNICZEGO
        "Huta Pokój S.A. (Skarb Państwa and Węglokoks), JSW KOKS S.A. and"
        " others, one vote each",
        "https://zpph.pl/04.htm",
    ),
    # STOWARZYSZENIE MIAST CENTRALNEGO OKRĘGU PRZEMYSŁOWEGO, struck off in 2022
    "0000290770": Members(
        "towns of the old COP region, by its registered aim; none named",
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000290770?rejestr=S&format=json",
    ),
    # STOWARZYSZENIE GMIN POWIATÓW I REGIONÓW NADBUŻAŃSKICH
    "0000045038": Members(
        "gminas, powiats and voivodeships, by its registered aim; none named",
        "https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/0000045038?rejestr=S&format=json",
    ),
    # Chambers of commerce, read on 2026-11-29: a chamber's members are
    # businesses, state and municipal companies among them.
    # IZBA GOSPODARCZA ENERGETYKI I OCHRONY ŚRODOWISKA
    "0000091912": Members(
        "Enea S.A., ENEA Wytwarzanie, Energa (Grupa ORLEN), Tauron Polska Energia"
        " S.A., Węglokoks S.A., Polskie Elektrownie Jądrowe sp. z o.o., Orlen Synthos"
        " Green Energy...",
        "https://igeos.pl/czlonkowie/",
    ),
    # IZBA GOSPODARCZA METALI NIEŻELAZNYCH I RECYKLINGU
    "0000061794": Members(
        "KGHM Polska Miedź S.A., KGHM Metraco S.A., AGH (Wydział Metali Nieżelaznych),"
        " Sieć Badawcza Łukasiewicz - Instytut Metali Nieżelaznych...",
        "https://igmnir.pl/czlonkowie/?dzial=czlonkowie",
    ),
    # KRAJOWA IZBA GOSPODARKI MORSKIEJ
    "0000050505": Members(
        "Zarząd Morskiego Portu Gdańsk S.A., Zarząd Morskiego Portu Gdynia S.A.,"
        " Zarząd Morskich Portów Szczecin i Świnoujście S.A., ZMP Kołobrzeg, ZMP"
        " Elbląg...",
        "http://kigm.pl/menu0/czlonkowie",
    ),
    # REGIONALNA IZBA GOSPODARCZA POMORZA
    "0000311830": Members(
        "Międzynarodowe Targi Gdańskie S.A. (Gdańsk city company), Pomorska Specjalna"
        " Strefa Ekonomiczna sp. z o.o. (State Treasury)...",
        "https://rigp.pl/czlonkostwo,3,pl",
    ),
    # IZBA GOSPODARCZA GAZOWNICTWA
    "0000152345": Members(
        "Polska Spółka Gazownictwa sp. z o.o., GAZ-SYSTEM S.A., ORLEN S.A., PGE S.A."
        " Their executives sit on the Zarząd as representatives of members.",
        "https://www.igg.pl/o-nas/wladze/",
    ),
    # IZBA PRZEMYSŁOWO-HANDLOWA W KRAKOWIE
    "0000005540": Members(
        "Bank Gospodarstwa Krajowego, Krakowski Holding Komunalny S.A., MPEC S.A. w"
        " Krakowie, MPK S.A. w Krakowie, Wodociągi Miasta Krakowa S.A., MPO Sp. z"
        " o.o....",
        "https://iph.krakow.pl/firmy-czlonkowskie/firmy-zrzeszone-w-iph.html",
    ),
    # HUTNICZA IZBA PRZEMYSŁOWO-HANDLOWA
    "0000057553": Members(
        "Węglokoks S.A., AGH (Wydział Inżynierii Metali i Informatyki Przemysłowej),"
        " Politechnika Częstochowska, Politechnika Śląska...",
        "https://hiph.org/LISTA_CZLONKOW/spis.php",
    ),
    # KRAJOWA IZBA GOSPODARKI ODPADAMI
    "0000206616": Members(
        "MPO w m.st. Warszawie Sp. z o.o., MPO Kraków, MPGK Rzeszów, Elbląskie PGK,"
        " Legnickie PGK, ZGK Zielona Góra, ProNatura Bydgoszcz...",
        "http://www.kigo.pl/members/",
    ),
    # IZBA PRZEMYSŁOWO-HANDLOWA W TARNOWSKICH GÓRACH
    "0000045615": Members(
        "Górnośląskie Towarzystwo Lotnicze S.A. (operator of Katowice airport, owned"
        " by the voivodeship and cities)...",
        "https://tarnowskiegory.com.pl/czlonkowie-iph/",
    ),
    # POLSKA IZBA EKOLOGII
    "0000067104": Members(
        "KGHM Polska Miedź S.A., Główny Instytut Górnictwa - PIB, AGH, Politechnika"
        " Śląska, Politechnika Warszawska, Politechnika Opolska, PEC Gliwice Sp. z"
        " o.o....",
        "https://www.pie.pl/czlonkostwo/lista-czlonkow/",
    ),
    # ZWIĄZEK BANKÓW POLSKICH
    "0000104695": Members(
        "Bank Gospodarstwa Krajowego, PKO Bank Polski SA, Bank Pekao SA, Bank Ochrony"
        " Środowiska SA, Bank Pocztowy SA, Pekao Bank Hipoteczny SA",
        "https://www.zbp.pl/O-ZBP/Czlonkowie/dane-teleadresowe",
    ),
    # POLSKA IZBA INFORMATYKI I TELEKOMUNIKACJI
    "0000130600": Members(
        "PGE Systemy S.A. (PGE group), Instytut Łączności - PIB, NASK - Państwowy"
        " Instytut Badawczy, Poznańskie Centrum Superkomputerowo-Sieciowe (part of a"
        " PAN institute)",
        "https://piit.org.pl/czlonkowie",
    ),
    # KRAJOWA IZBA GOSPODARCZA "PRZEMYSŁ ROZLEWNICZY"
    "0000038082": Members(
        "Uzdrowisko Krynica-Żegiestów S.A. (maker of Kryniczanka; KRS 0000056964 lists"
        " the State Treasury as sole shareholder holding all shares)...",
        "https://kigpr.pl/czlonkowie/",
    ),
    # REGIONALNA IZBA PRZEMYSŁOWO-HANDLOWA W CZĘSTOCHOWIE
    "0000046024": Members(
        "Uniwersytet Jana Długosza w Częstochowie, Politechnika Częstochowska,"
        " Częstochowskie Przedsiębiorstwo Komunalne Sp. z o.o....",
        "https://www.riph.eu/czlonkowie/",
    ),
    # REGIONALNA IZBA PRZEMYSŁOWO-HANDLOWA W RADOMSKU
    "0000005797": Members(
        "Miejskie Przedsiębiorstwo Komunikacyjne Sp. z o.o. (Radomsko; runs a BIP and"
        " links to Miasto Radomsko), Towarzystwo Budownictwa Społecznego w Radomsku Sp."
        " z o.o....",
        "https://riph.radomsko.pl/",
    ),
    # POLSKA IZBA GOSPODARCZA TRANSPORTU SAMOCHODOWEGO I SPEDYCJI
    "0000140203": Members(
        "PKS w Ostrowcu Świętokrzyskim S.A. KRS 0000050306 lists the State Treasury"
        " under jedynyAkcjonariusz (not holding all shares). Its board mailbox is the"
        " listed contact for ...",
        "https://www.pigtsis.pl/o-izbie/zarzad-pigtsis/",
    ),
    # TURECKA IZBA GOSPODARCZA
    "0000020776": Members(
        "PGKiM Sp. z o.o. w Turku (100% Gmina Miejska Turek). The list also has Powiat"
        " Turecki and the gminas Turek, Władysławów, Tuliszków, Dobra, Brudzew,"
        " Kawęczyn...",
        "https://tig.turek.pl/czlonkowie/",
    ),
    # IZBA GOSPODARCZA HOTELARSTWA POLSKIEGO
    "0000174981": Members(
        "Geovita S.A. (Polski Holding Hotelowy group)...",
        "https://www.ighp.pl/ighp/czlonkowie-rady-ighp",
    ),
    # GÓRNICZA IZBA PRZEMYSŁOWO-HANDLOWA
    "0000095169": Members(
        "Jastrzębska Spółka Węglowa S.A., Polska Grupa Górnicza, Lubelski Węgiel"
        " Bogdanka (Enea group), PGE GiEK (KWB Bełchatów), Tauron's Południowy Koncern"
        " Węglowy...",
        "https://giph.com.pl/czlonkowie-giph/",
    ),
    # KRAJOWA IZBA GOSPODARKI NIERUCHOMOŚCIAMI
    "0000504998": Members(
        "Katowickie TBS, Tyskie TBS, Bielsko-Bialskie TBS, Poznańskie TBS, MZGM TBS"
        " Płock, Zarząd Budynków Miejskich I TBS Gliwice, Zakład Budynków Miejskich"
        " Bytom...",
        "https://kign.pl/czlonkowie/firmy-czlonkowskie/",
    ),
    # KRAJOWA IZBA GOSPODARKI NIERUCHOMOŚCIAMI DELEGATURA W KATOWICACH
    "0000648526": Members(
        "KIGN members in Silesia: Katowickie TBS, Tyskie TBS, MZBM Tychy, MZNK"
        " Jaworzno, ZBM I TBS Gliwice, Zakład Budynków Miejskich Bytom, MPGKiM"
        " Siemianowice...",
        "https://kign.pl/czlonkowie/firmy-czlonkowskie/",
    ),
    # IZBA PRZEMYSŁOWO-HANDLOWA W BIAŁYMSTOKU
    "0000019566": Members(
        "Wodociągi Białostockie Sp. z o.o., Bank Gospodarstwa Krajowego (Region"
        " Podlaski), Agencja Rozwoju Przemysłu S.A., Stadion Miejski Sp. z o.o....",
        "https://iph.bialystok.pl/czlonkowie-izby/",
    ),
    # POLSKA IZBA GOSPODARCZA SPRZEDAWCÓW WĘGLA
    "0000445236": Members(
        "PGE Paliwa Sp. z o.o. (PGE group)",
        "https://pigsw.pl/czlonkowie-izby/",
    ),
    # IZBA PRZEMYSŁOWO-HANDLOWA POŁUDNIOWEJ WIELKOPOLSKI
    "0000213967": Members(
        "WODKAN Przedsiębiorstwo Wodociągów i Kanalizacji S.A. Its shareholders"
        " include Gmina Miasto Ostrów Wielkopolski (25.29%) and Bank Ochrony Środowiska"
        " S.A.",
        "http://iphpw.pl/czlonkowie",
    ),
    # KRAJOWA IZBA KLASTRÓW ENERGII I OZE
    "0000839800": Members(
        "Przedsiębiorstwo Energetyki Cieplnej Sp. z o.o. w Bytomiu (owned by the"
        " gminas Bytom and Radzionków). PEC w Końskich sp. z o.o. is probably municipal"
        " but was not checked.",
        "https://kike.org.pl/czlonkowie/",
    ),
    # POLSKA IZBA KSIĄŻKI
    "0000024011": Members(
        "Państwowy Instytut Wydawniczy (state cultural institution), Wydawnictwa"
        " Uniwersytetu Warszawskiego, Wydawnictwo Uniwersytetu Wrocławskiego,"
        " Wydawnictwo Naukowe UAM...",
        "https://pik.org.pl/lista-czlonkow/",
    ),
    # POLSKA IZBA FIRM SZKOLENIOWYCH
    "0000226497": Members(
        "Agencja Rozwoju Mazowsza S.A. (a company of the Mazowieckie voivodeship;"
        " ownership not checked in KRS)",
        "https://pifs.org.pl/files/OTWARTE/Lista_Czlonkow/Lista_Członkowie_PIFS.pdf",
    ),
    # Associations of local governments, read in the register on 2026-12-23. A
    # voivode supervises each, as the law has it for such an association.
    # INSTYTUT ROZWOJU SAMORZĄDU TERYTORIALNEGO WOJEWÓDZTWA LUBELSKIEGO, until
    # 2019 DOM EUROPY
    "0000046748": Members(
        "Województwo Lubelskie, Powiat Krasnostawski, Gmina Łuków and Gmina Stanin,"
        " its founding committee",
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000046748?rejestr=S&format=json",
    ),
    # STOWARZYSZENIE NA RZECZ BEZPIECZEŃSTWA POWIATU GOLENIOWSKIEGO
    "0000254666": Members(
        "Powiat Goleniowski, Gmina Nowogard, Gmina Osina and Gmina Stepnica, its"
        " founding committee",
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000254666?rejestr=S&format=json",
    ),
    # STOWARZYSZENIE GMIN I POWIATÓW POJEZIERZA DRAWSKIEGO, struck off in 2012
    "0000175510": Members(
        "gminas and powiats, by its registered aim; none named",
        "https://api-krs.ms.gov.pl/api/krs/OdpisPelny/0000175510?rejestr=S&format=json",
    ),
    # STOWARZYSZENIE GMIN REGIONU POŁUDNIOWO-ZACHODNIEGO MAZOWSZA, Ujazd
    "0000180495": Members(
        "gminas, by its name and registered aim; none named",
        "https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/0000180495?rejestr=S&format=json",
    ),
}


@dataclasses.dataclass(frozen=True)
class SeatPay:
    """What a body's statute says about pay for sitting on its organs."""

    paid: bool
    #: The statute's words, in Polish: the site shows them as the reason.
    says: str
    source: str = ""

    @property
    def reason(self) -> str:
        return " ".join(part for part in (self.says, self.source) if part)


#: What the statutes of the `PUBLIC_MEMBERS` bodies say about pay. A seat on
#: such a body is unpaid unless its statute pays it, and any money counts: a
#: salary, a lump sum or per-diems, also where the statute only lets an organ
#: grant them, but not a refund of costs (decision on 2026-11-19). An
#: association pays its board only where the statute says so (art. 10 ust. 1
#: pkt 5a Prawa o stowarzyszeniach), so a statute that says nothing counts as
#: unpaid too. The site shows `says` and `source` as the reason beside the
#: answer, and a person can change both there.
#:
#: A `PUBLIC_MEMBERS` body missing here is one whose statute nobody found, 13
#: looked for on 2026-11-19 and 11 on 2026-12-31, or one of three that pay their
#: board alone (0000015704, 0000139108, 0000377161). Those wait for a decision
#: that also covers the 25 entries below of the same kind, paid until then:
#: `paid` counts the seats on the council too. What was read and tried:
#: ~/.cache/koryta/remaining-tasks-2026-12-30/out/pay-clauses.
#:
#: Read on 2026-11-19, 49 of the 62: no statute text was found for the rest
#: (~/.cache/koryta/likely-public-2026-11-19/statute-pay-2026-11-19.csv); on
#: 2026-11-29, those of the bodies public since then where somebody read one
#: (~/.cache/koryta/public-reanalysis-2026-11-29). A statute changes, so a
#: source older than a year or two is worth reading again before it is quoted.
STATUTE_PAY: dict[str, SeatPay] = {
    # The statute pays: a salary, per-diems or a lump sum, or lets an organ grant them.
    "0000088063": SeatPay(  # ZWIĄZEK GMIN WIEJSKICH RZECZYPOSPOLITEJ POLSKIEJ
        paid=True,
        says=(
            "Statut, § 28 ust. 5: „Członkowie Zarządu pobierają wynagrodzenie z"
            " tytułu pełnionej funkcji”. Zgromadzenie Ogólne ustala też"
            " wynagrodzenie członków Komisji Rewizyjnej (§ 22 ust. 3 lit. g)."
        ),
        source="https://www.zgwrp.pl/wp-content/uploads/2023/01/Statut-ZGWRP-z-dnia-23-maja-2022-r.pdf",
    ),
    "0000055250": SeatPay(  # ZWIĄZEK GMIN POMORSKICH
        paid=True,
        says=(
            "Statut, § 23 pkt 7: Zgromadzenie Ogólne decyduje „o przyznaniu i"
            " wysokości diet i ryczałtu dla Zarządu Związku”."
        ),
        source="https://rada.wladyslawowo.pl/pliki/wladyslawowo/zalaczniki/671/zal-nr-1-do-iv-65-2024.pdf",
    ),
    "0000062601": SeatPay(  # STOWARZYSZENIE GMIN I POWIATÓW WIELKOPOLSKI
        paid=True,
        says=(
            "Statut, § 17 pkt 9: Zjazd ustala „diety dla członków Zarządu i komisji”."
        ),
        source="https://sgipw.wlkp.pl/cms/8562/statut",
    ),
    "0000476062": SeatPay(  # STOWARZYSZENIE AGLOMERACJA WROCŁAWSKA
        paid=True,
        says=(
            "Statut, § 20 ust. 7: „Członkom Zarządu przysługuje wynagrodzenie z"
            " tytułu pełnienia funkcji lub zatrudnienia na podstawie umowy o"
            " pracę lub innego stosunku prawnego, ustalonego uchwałą Zjazdu.”"
        ),
        source="https://udanin.biuletyn.net/fls/bip_pliki/2026_05/BIPF652DAA6B7D955Z/Uchwala.XXV.172.2026.2026-05-26.pdf",
    ),
    "0000060828": SeatPay(  # STOWARZYSZENIE "EUROREGION NIEMEN"
        paid=True,
        says=(
            "Statut, § 19 pkt 6: Konferencja Krajowa ustala „zasady"
            " wynagradzania członków organów Stowarzyszenia”."
        ),
        source="https://niemen.org.pl/wp-content/uploads/2024/09/Tekst-jednolity-Statutu-1.pdf",
    ),
    "0000130227": SeatPay(  # STOWARZYSZENIE POWIATÓW I GMIN DORZECZA BZURY
        paid=True,
        says=(
            "Statut, § 13 pkt 10: Walne Zebranie może przyznać członkom Zarządu"
            " i Komisji Rewizyjnej diety i ustala ich wysokość."
        ),
        source="https://rada.gminakutno.pl/pliki/gminakutno/zalaczniki/186/uchwala-nr-xiii-87-2025-1.pdf",
    ),
    "0000078584": SeatPay(  # WIELKOPOLSKI OŚRODEK KSZTAŁCENIA I STUDIÓW SAMORZĄDOWYCH
        paid=True,
        says=(
            "Statut, § 18 ust. 1a: „Za czynności związane z pełnioną funkcją"
            " członkowie Zarządu Stowarzyszenia mogą otrzymywać wynagrodzenie.”"
        ),
        source="http://www2.wokiss.pl/pliki/Statut_WOKiSS_2022.pdf",
    ),
    "0000062847": SeatPay(  # ZWIĄZEK MIAST I GMIN NADWIŚLAŃSKICH
        paid=True,
        says=(
            "Statut, § 11 ust. 8: „Członkowie Zarządu mogą otrzymywać"
            " wynagrodzenie w związku z pełnioną funkcją w Zarządzie.”"
        ),
        source="https://zmign.org.pl/wp-content/uploads/2026/09/%F0%9F%93%84Statut-ZMiGN_tekstjednolity.pdf",
    ),
    "0000211876": SeatPay(  # STOWARZYSZENIE GMIN ZACHODNIEGO MAZOWSZA MAZOVIA
        paid=True,
        says=(
            "Statut, § 16 pkt 7: Walne Zebranie decyduje „o wysokości"
            " wynagrodzenia Prezesa Zarządu oraz o przyznaniu i wysokości diet"
            " i ryczałtu dla członków Zarządu Stowarzyszenia”."
        ),
        source="https://mazovia-sgzm.pl/wp-content/uploads/2025/03/Statut_Stowarzyszenia_Mazovia_zalacznik_do_uchwaly_5.2024_tekst-jednolity_2024_02_27.pdf",
    ),
    "0000008338": SeatPay(  # PODKARPACKIE STOWARZYSZENIE SAMORZĄDÓW TERYTORIALNYCH
        paid=True,
        says=(
            "Statut, § 21 pkt 9: Ogólne Zgromadzenie ustala „zasady"
            " otrzymywania wynagrodzenia przez członków ZS za czynności"
            " wykonywane w związku z pełnioną funkcją”."
        ),
        source="http://www.psst.rzeszow.pl/index.php/informacje-o-stowarzyszeniu/statut",
    ),
    "0000514292": SeatPay(  # STOWARZYSZENIE METROPOLIA KRAKOWSKA
        paid=True,
        says=(
            "Statut, § 18 ust. 9: „Członkowie Zarządu mogą otrzymywać"
            " wynagrodzenie za czynności wykonywane w związku z pełnioną"
            " funkcją.”"
        ),
        source="http://www.metropoliakrakowska.pl/uploaded_files/1674046483_1674028739statut-stowarzyszenia.pdf",
    ),
    "0000821458": SeatPay(  # ZWIĄZEK GMIN I POWIATÓW SUBREGIONU PÓŁNOCNEGO WOJEWÓDZTWA
        paid=True,
        says=(
            "Statut, § 16 ust. 8: „Członkom Zarządu może przysługiwać"
            " wynagrodzenie za czynności wykonywane w związku z pełnioną"
            " funkcją.”"
        ),
        source="https://www.subregion-polnocny.pl/wp-content/uploads/2023/05/Zal.-1-do-Uchwaly-3.2023_statut-tekst-jednol..pdf",
    ),
    "0000045355": SeatPay(  # ZWIĄZEK MIAST I GMIN MORSKICH
        paid=True,
        says=(
            "Statut, § 12 ust. 4: członkowie Zarządu „pobierają (...) jedynie"
            " diety za udział w posiedzeniach w wysokości ustalonej przez Walne"
            " Zebranie Delegatów”; tak samo Komisja Rewizyjna (§ 13 ust. 7)."
        ),
        source="https://zmigm.org.pl/wp-content/uploads/2025/12/STATUT-Uchwala-58-2066-2025.pdf",
    ),
    "0000069153": SeatPay(  # ZWIĄZEK MIAST POLSKICH
        paid=True,
        says=(
            "Statut, § 28: członkowie Zarządu „pobierają (...) jedynie diety za"
            " udział w posiedzeniach w wysokości ustalonej przez Zgromadzenie"
            " Ogólne”; tak samo Komisja Rewizyjna (§ 38 ust. 5)."
        ),
        source="https://www.miasta.pl/strefa-dla-miast/dokumenty/1539?locale=pl",
    ),
    "0000069058": SeatPay(  # ZWIĄZEK PRACODAWCÓW KOLEJOWYCH
        paid=True,
        says=(
            "Statut, § 16 ust. 10: „Członkowie Rady Głównej otrzymują"
            " wynagrodzenie za pełnienie obowiązków, na zasadach i w wysokości"
            " określonych przez Zgromadzenie Ogólne”; § 23 ust. 2: umowę o pracę"
            " z członkami Zarządu zawiera Przewodniczący Rady Głównej."
        ),
        source="https://zpkpkp.pl/wp-content/uploads/2026/04/Statut-ZPK_zal.-do-Uchwaly-Nr-1-ZO-z-13.10.2017.pdf",
    ),
    "0000196452": SeatPay(  # ŚLĄSKA ORGANIZACJA TURYSTYCZNA
        paid=True,
        says=(
            "Statut, § 23 ust. 5: „Członkowie Zarządu mogą otrzymywać"
            " wynagrodzenie za czynności wykonywane w związku z pełnioną funkcją”."
        ),
        source="https://www.silesia-sot.pl/wp-content/uploads/2023/03/Statut-SOT-2022.pdf",
    ),
    "0000062136": SeatPay(  # DOLNOŚLĄSKA ORGANIZACJA TURYSTYCZNA
        paid=True,
        says=(
            "Statut, § 24 ust. 2: członkowie Zarządu „mogą otrzymywać zwrot"
            " uzasadnionych kosztów lub wynagrodzenie w wysokości nie wyższej niż"
            " przeciętne miesięczne wynagrodzenie w sektorze przedsiębiorstw”;"
            " tak samo Komisja Rewizyjna (§ 29 ust. 5)."
        ),
        source="https://dot.org.pl/wp-content/uploads/2016/11/STATUT-STOWARZYSZENIA-16.10.2013-XXIINWZC.pdf",
    ),
    "0000260657": SeatPay(  # MAZOWIECKA REGIONALNA ORGANIZACJA TURYSTYCZNA
        paid=True,
        says=(
            "Statut, § 14 ust. 4: „Członkowie Zarządu mogą otrzymywać"
            " wynagrodzenie za czynności wykonywane w związku z pełnioną funkcją"
            " lub za prowadzenie spraw MROT”. Komisja Rewizyjna działa społecznie"
            " (§ 25 ust. 4)."
        ),
        source="https://www.mrot.pl/wp-content/uploads/2026/05/Statut-MROT-WZ-23.04.2026.pdf",
    ),
    "0000414634": SeatPay(  # LOKALNA ORGANIZACJA TURYSTYCZNA AGLOMERACJA WAŁBRZYSKA
        paid=True,
        says=(
            "Statut, § 19 ust. 9: członkowie Zarządu „mogą otrzymywać zwrot"
            " uzasadnionych kosztów lub wynagrodzenie w wysokości nie wyższej niż"
            " przeciętne miesięczne wynagrodzenie w sektorze przedsiębiorstw”;"
            " tak samo Komisja Rewizyjna (§ 20 ust. 9)."
        ),
        source="https://lotaw.pl/informacje/statut.html",
    ),
    "0000010273": SeatPay(  # ZACHODNIOPOMORSKA REGIONALNA ORGANIZACJA TURYSTYCZNA
        paid=True,
        says=(
            "Statut, § 26 ust. 1 pkt 12: Walne Zebranie określa „wysokości"
            " wynagrodzenia dla członków władz Organizacji”."
        ),
        source="https://zrot.pl/wp-content/uploads/2023/04/Statut_ZROT_13_06_2011.pdf",
    ),
    "0000047928": SeatPay(  # PRACODAWCY RZECZYPOSPOLITEJ POLSKIEJ
        paid=True,
        says=(
            "Statut, § 20 ust. 1 lit. m: Rada ustala „wysokości wynagrodzenia"
            " członków Zarządu”."
        ),
        source="https://pracodawcyrp.pl/statut/statut-pracodawcy-rp-06-2022.pdf",
    ),
    "0000064328": SeatPay(  # DOLNOŚLĄSKI ZWIĄZEK PIŁKI NOŻNEJ
        paid=True,
        says=(
            "Statut, § 34 ust. 9: członkowie Zarządu „za czynności wykonywane w"
            " związku z pełnioną funkcją mogą otrzymywać wynagrodzenie”."
        ),
        source="https://dzpn.pl/wp-content/uploads/2026/03/STATUT-Dolnoslaskiego-Zwiazku-Pilki-Noznej.pdf",
    ),
    "0000059947": SeatPay(  # ŚLĄSKI ZWIĄZEK PIŁKI NOŻNEJ
        paid=True,
        says=(
            "Statut, § 33 ust. 5-6: Prezes „może otrzymywać wynagrodzenie za"
            " czynności wykonane w związku z pełnioną funkcją”, tak samo"
            " członkowie Zarządu."
        ),
        source="https://slzpn.pl/wp-content/plugins/download-attachments/includes/download.php?id=2112",
    ),
    "0000672364": SeatPay(  # STOWARZYSZENIE BIZNES - NAUKA - SAMORZĄD "PRO SILESIA"
        paid=True,
        says=(
            "Statut, § 16 ust. 9: „Członkowie Zarządu Stowarzyszenia mogą"
            " otrzymywać wynagrodzenie za czynności wykonywane w związku z"
            " pełnioną funkcją”."
        ),
        source="https://www.prosilesia.pl/files/public/DOKUMENTY/STATUT%20Pro%20Silesia%20tekst%20jednolity.pdf",
    ),
    # DARŁOWSKA LOKALNA GRUPA RYBACKA W DORZECZU WIEPRZY, GRABOWEJ I UNIEŚCI
    "0000338834": SeatPay(
        paid=True,
        says=(
            "Statut z 23.04.2025, § 22 ust. 5: „Dopuszcza się możliwość"
            " otrzymywania przez członków Zarządu wynagrodzenia za czynności"
            " wykonywane w związku z pełnioną funkcją.”"
        ),
        source="https://dlgr.pl/page_attach/1748254887.pdf",
    ),
    "0000345828": SeatPay(  # LOKALNA GRUPA RYBACKA BIELSKA KRAINA
        paid=True,
        says=(
            "Statut (tekst jednolity z 07.09.2017), § 19 ust. 8: „Członkowie"
            " Zarządu mogą otrzymywać diety na zasadach i w wysokości określonej"
            " przez Walne Zebranie.”"
        ),
        source="https://bielskakraina.pl/download/statut---tekst-jednolity-07-09-17.pdf",
    ),
    # STOWARZYSZENIE LOKALNA GRUPA DZIAŁANIA "SZLAKIEM GRANITU"
    "0000312557": SeatPay(
        paid=True,
        says=(
            "Statut, § 25 ust. 3: „Członkowie Zarządu mogą otrzymywać"
            " wynagrodzenie za pełnione funkcje.”"
        ),
        source="https://lgd-szlakiemgranitu.pl/wp-content/uploads/2025/09/Statut-stowarzyszenia-lokalna-grupa-dzialania-Szlakiem-Granitu.pdf",
    ),
    "0000258736": SeatPay(  # LOKALNA GRUPA DZIAŁANIA "PODGRODZIE TORUŃSKIE"
        paid=True,
        says=(
            "Statut z 19.02.2026, § 17 ust. 4: „Za czynności wykonywane w związku"
            " z pełnioną funkcją Członkowie Zarządu mogą otrzymywać"
            " wynagrodzenie.”"
        ),
        source="https://podgrodzie-torunskie.pl/art/files/1939",
    ),
    # IZBA GOSPODARCZA METALI NIEŻELAZNYCH I RECYKLINGU
    "0000061794": SeatPay(
        paid=True,
        says=(
            "Statut, § 20 pkt 12: „Podejmowanie decyzji, czy członkom organów Izby"
            " przysługuje wynagrodzenie z tytułu funkcji pełnionej w organach Izby oraz"
            " ustalanie zasad wynagradzania i wysokości wynagrodzenia członków Rady.”;"
            " § 23 pkt 10: „Ustalanie zasad wynagradzania i wysokości wynagrodzenia"
            " członków Zarządu Izby.”"
        ),
        source="https://www.igmnir.pl/images/85f39ff60059dc741048a6c090f80e5d_Statut%20IGMNiR%20-%20tekst%20jednolity%20z%20dn.%2018%2002%202020.pdf",
    ),
    # KRAJOWA IZBA GOSPODARKI MORSKIEJ
    "0000050505": SeatPay(
        paid=True,
        says=(
            "Statut (2013), § 10 pkt 3: organem Izby jest „Sekretarz Generalny”; § 19"
            " ust. 2: „Sekretarz Generalny jest pracownikiem etatowym KIGM i pełni"
            " funkcję zakładu pracy.”; § 17 ust. 1 pkt 8.1 (Rada): „Wybór Sekretarza"
            " Generalnego, zatrudnianie oraz rozwiązywanie umów o prace z Sekretarzem"
            " Generalnym oraz ustalanie zasad jego wynagradzania”. O Radzie i Komisji"
            " Rewizyjnej statut milczy."
        ),
        source="http://www.kigm.pl/images/dokumenty_izby/Statut_KIGM2013.pdf",
    ),
    # REGIONALNA IZBA GOSPODARCZA POMORZA
    "0000311830": SeatPay(
        paid=True,
        says=(
            "Statut (2024, skan), § 17 ust. 5: „Członkowie organów Izby, o których"
            " mowa w § 14 lit. b-d, działają społecznie i z tytułu pełnienia funkcji w"
            " organach Izby nie otrzymują wynagrodzenia, z zastrzeżeniem ust. 6-8.”; §"
            " 17 ust. 6: „Członek Zarządu może otrzymywać wynagrodzenie za pracę lub"
            " usługi świadczone na rzecz Izby w związku z pełnioną funkcją, jeżeli Rada"
            " tak postanowi.”"
        ),
        source="https://rigp.pl/images/Statut%20RIGP%202024.pdf",
    ),
    # HUTNICZA IZBA PRZEMYSŁOWO-HANDLOWA
    "0000057553": SeatPay(
        paid=True,
        says=(
            "Statut, § 23 (kompetencje Walnego Zgromadzenia, 13. pozycja): „ustalanie"
            " zasad wynagradzania członków Rady Izby i Zarządu”"
        ),
        source="https://hiph.org/O_NAS/statut.php",
    ),
    # KRAJOWA IZBA GOSPODARKI ODPADAMI
    "0000206616": SeatPay(
        paid=True,
        says=(
            "Statut (2016), Art. 29 pkt 12 (Walne Zgromadzenie): „Ustalanie zasad i"
            " wysokości wynagrodzenia dla członków Izby pełniących funkcje w organach"
            " Izby”"
        ),
        source="http://kigo.pl/wp-content/uploads/2016/11/STATUT-KIGO.pdf",
    ),
    # POLSKA IZBA EKOLOGII
    "0000067104": SeatPay(
        paid=True,
        says=(
            "Statut, § 18 pkt 2 (Walne): „wybór członków Rady i określenie zasad ich"
            " wynagradzania”; § 24 pkt 12 (Rada): „powoływanie i odwoływanie Zarządu"
            " oraz ustalanie zasad jego wynagradzania”"
        ),
        source="https://www.pie.pl/o-nas/statut/",
    ),
    # ZWIĄZEK BANKÓW POLSKICH
    "0000104695": SeatPay(
        paid=True,
        says=(
            "Statut (t.j. 21.04.2026), Art. 18 ust. 2 pkt 3 (Rada Związku): „ustalanie"
            " wynagrodzenia członków Zarządu”; o wynagrodzeniu Rady statut milczy"
        ),
        source="https://www.zbp.pl/getContentAsset/96a254b2-8b37-4511-bfbc-ca6fd09deafe/1b52933d-ceff-4d97-bee2-094d491a3634/2026-04-21_Statut_t-j.pdf?language=pl",
    ),
    # POLSKA IZBA INFORMATYKI I TELEKOMUNIKACJI
    "0000130600": SeatPay(
        paid=True,
        says=(
            "Statut (26.03.2026), Art. 18 ust. 1 pkt 15 (Rada): „ustalanie zasad"
            " wynagradzania Prezesa i członków Zarządu”; pkt 16: „nawiązywanie i"
            " rozwiązywanie stosunku pracy z Prezesem i Wiceprezesami na podstawie"
            " umowy o pracę, powołania lub na podstawie innej formy wynagradzania, a w"
            " szczególności w oparciu o umowy zlecenia, umowy o dzieło lub"
            " wynagrodzenia za posiedzenia”"
        ),
        source="https://piit.org.pl/wp-content/uploads/2026/04/STATUT_PIIT_26.03.2026.pdf",
    ),
    # KRAJOWA IZBA GOSPODARCZA "PRZEMYSŁ ROZLEWNICZY"
    "0000038082": SeatPay(
        paid=True,
        says=(
            "Statut (t.j. 27.02.2024), § 22 ust. 10: „Członkowie Zarządu pełnią swą"
            " funkcją nieodpłatnie za wyjątkiem Prezesa Zarządu, chyba że Rada"
            " Nadzorcza postanowi inaczej. Wynagrodzenie ustala Rada Nadzorcza.”; § 21"
            " pkt 4: „Ustalanie zasad wynagrodzenia dla członków Rady Nadzorczej”"
        ),
        source="https://kigpr.pl/wp-content/uploads/2024/04/KIGPR_Tekst_jednolity_Statutu_20240227.pdf",
    ),
    # REGIONALNA IZBA PRZEMYSŁOWO-HANDLOWA W RADOMSKU
    "0000005797": SeatPay(
        paid=True,
        says=(
            "Statut (skan), Art. 33: „Członkowie Rady Izby i jej Prezes nie pozostają"
            " z Izbą w stosunku pracy. Postanowienie to nie stoi na przeszkodzie"
            " uchwalania przez Radę Izby stosownych diet dla Prezesa Izby i innych"
            " członków Prezydium Rady.”"
        ),
        source="https://riph.radomsko.pl/wp-content/uploads/2025/08/Statut-RIPH.pdf",
    ),
    # POLSKA IZBA GOSPODARCZA TRANSPORTU SAMOCHODOWEGO I SPEDYCJI
    "0000140203": SeatPay(
        paid=True,
        says=(
            "Statut (2017), § 19 ust. 4: „Rada Nadzorcza ustala wynagrodzenie Prezesa"
            " i Wiceprezesów Zarządu Izby.”"
        ),
        source="http://www.pigtsis.pl/wp-content/uploads/2018/08/Statut_PIGTSiS_po_rejestracji_2017.pdf",
    ),
    # GÓRNICZA IZBA PRZEMYSŁOWO-HANDLOWA
    "0000095169": SeatPay(
        paid=True,
        says=(
            "Statut (t.j. VI.2025), § 19 pkt 9 (Walne): „ustalanie zasad wynagradzania"
            " członków Rady Izby i Komisji Rewizyjnej”; § 22 ust. 3: „Rada Izby"
            " reprezentuje Izbę w umowach z Prezesem Izby.”; § 27 ust. 6: Prezes"
            " reprezentuje Izbę „w umowach o zatrudnianie członków Zarządu”. Nowszy"
            " statut z 09.2026 to skan, nie odczytano."
        ),
        source="https://giph.com.pl/wp-content/uploads/2025/10/Statut-t.j.-VI.2025.pdf",
    ),
    # KRAJOWA IZBA GOSPODARKI NIERUCHOMOŚCIAMI
    "0000504998": SeatPay(
        paid=True,
        says=(
            "Statut (t.j. 2024), § 23 pkt 8 (Walne): „uchwalenie zasad wynagradzania"
            " członków organów Izby”"
        ),
        source="https://kign.pl/wp-content/uploads/2024/04/Statut_KIGN_2024_tekst-jednolity.pdf",
    ),
    # KRAJOWA IZBA GOSPODARKI NIERUCHOMOŚCIAMI DELEGATURA W KATOWICACH
    "0000648526": SeatPay(
        paid=True,
        says=(
            "Tylko przez odesłanie: Statut KIGN, § 34 ust. 2: „Do zwoływania i obrad"
            " Zebrania Delegatury stosuje się odpowiednio § 19 - 23 niniejszego"
            " Statutu.”; § 23 pkt 8: „uchwalenie zasad wynagradzania członków organów"
            " Izby”"
        ),
        source="https://kign.pl/wp-content/uploads/2024/04/Statut_KIGN_2024_tekst-jednolity.pdf",
    ),
    # IZBA PRZEMYSŁOWO-HANDLOWA W BIAŁYMSTOKU
    "0000019566": SeatPay(
        paid=True,
        says=(
            "Statut (skan, po zmianach 27.09.2021), § 23 pkt 13 (Walne Zgromadzenie):"
            " „Ustalanie zasad nagradzania członków Rady.” Rada jest organem kierującym"
            " Izbą (§ 24)."
        ),
        source="https://iph.bialystok.pl/wp-content/uploads/2024/01/STATUT-IPH-po-zmianach_27.09.2021.pdf",
    ),
    # KRAJOWA IZBA KLASTRÓW ENERGII I OZE
    "0000839800": SeatPay(
        paid=True,
        says=(
            "Statut (04.07.2022), § 26 ust. 1: „Wynagrodzenie Prezesa Zarządu Izby"
            " ustala Walne Zgromadzenie.”; ust. 2: „Wynagrodzenie Dyrektora"
            " Zarządzającego oraz pozostałych członków Zarządu Izby ustala Prezes"
            " Zarządu Izby.”"
        ),
        source="https://kike.org.pl/wp-content/uploads/2022/07/KIKE22.07.04-Statut-KIKEiOZE.pdf",
    ),
    # POLSKA IZBA FIRM SZKOLENIOWYCH
    "0000226497": SeatPay(
        paid=True,
        says=(
            "Statut (15.05.2025), Art. 11 ust. 6: „Działalność w organach Izby opiera"
            " się na społecznej pracy ich członków. Wyjątkiem od tej zasady jest"
            " możliwość odpłatnego wykonywania funkcji członka Zarządu na zasadach"
            " określonych w Regulaminie Zarządu.”"
        ),
        source="https://pifs.org.pl/files/OTWARTE/Statut_PIFS_przyjety_15052025.pdf",
    ),
    "0000402294": SeatPay(  # POLSKA FEDERACJA SZPITALI
        paid=True,
        says=(
            "Statut (skan, po zmianach z 10.12.2015), § 20 ust. 4 (Rada Naczelna),"
            " lit. G: „Ustalanie wysokości wynagrodzenia Członków Zarządu PFSz.”;"
            " lit. I: „Ustalanie wynagrodzenia przewodniczącego oraz członków Rady"
            " Naczelnej.”"
        ),
        source="https://www.pfsz.org/wp-content/uploads/2016/07/PFS-Statut1525807_1.pdf",
    ),
    "0000170196": SeatPay(  # IZBA GOSPODARCZA KOMUNIKACJI MIEJSKIEJ
        paid=True,
        says=(
            "Statut (tekst jednolity z 2019, skan), § 9 ust. 7 pkt 9 (Walne"
            " Zgromadzenie): „ustalanie zasad wynagradzania członków Rady"
            " Nadzorczej”; § 10 ust. 8 pkt 8 (Rada): „ustalanie wynagrodzenia dla"
            " Zarządu Izby”"
        ),
        source="https://igkm.pl/wp-content/uploads/2019/11/Statut-tekst-jednolity.pdf",
    ),
    # POLSKA IZBA GOSPODARCZA SPOŁECZNEGO BUDOWNICTWA MIESZKANIOWEGO
    "0000096465": SeatPay(
        paid=True,
        says=(
            "Statut (16.04.2012), § 20 pkt 13 (Walne Zgromadzenie): „ustalanie zasad"
            " nagradzania członków Rady i Komisji Rewizyjnej Izby”; § 22 pkt 3"
            " (Rada): „zatwierdzania zasad ewentualnego wynagradzania członków"
            " Zarządu Izby”. Tekstu po zmianach z 25.03.2026 nie znaleźliśmy."
        ),
        source="https://izbatbs.pl/data/IZBA_1.Statut_PIG_TBS_TJ.pdf",
    ),
    "0000250022": SeatPay(  # STOWARZYSZENIE GMIN DUNAJEC-BIAŁA
        paid=True,
        says=(
            "Statut (20.06.2018), § 13 ust. 15: „Członkowie Zarządu mają możliwość"
            " otrzymywania wynagrodzenia za czynności wykonywane w związku z"
            " pełnioną funkcją.”; § 15 ust. 4 pkt 13 (Walne Zebranie): „Ustalanie"
            " wysokości diety członków Rady Decyzyjnej.” Nowego statutu z 30.10.2025"
            " nie znaleźliśmy."
        ),
        source="https://web.archive.org/web/20250806173106/https://lgd.dunajecbiala.pl/wp-content/uploads/2016/10/Statut-LGD-obowi%C4%85zuj%C4%85cy-od-20.06.2018.pdf",
    ),
    # The statute says the functions are unpaid, or refunds costs only.
    "0000080678": SeatPay(  # STOWARZYSZENIE "REGION BESKIDY"
        paid=False,
        says=(
            "Statut, § 23 ust. 4: „Wszyscy członkowie Zarządu pełnią swe funkcje"
            " społecznie.”"
        ),
        source="https://www.euroregion-beskidy.pl/wp-content/uploads/2023/11/Statut-SRB.pdf",
    ),
    "0000631792": SeatPay(  # STOWARZYSZENIE RADOMSKIEGO OBSZARU FUNKCJONALNEGO
        paid=False,
        says=(
            "Statut, § 13 ust. 2: „Członkowie władz Stowarzyszenia pełnią"
            " funkcje bez wynagrodzenia.”"
        ),
        source="http://stowarzyszenierof.pl/download/najnowszystatutuchwa%C5%82az2026.pdf",
    ),
    # IZBA GOSPODARCZA GAZOWNICTWA
    "0000152345": SeatPay(
        paid=False,
        says=(
            "Statut, § 21 ust. 5: „Pełnienie funkcji w Zarządzie oraz Prezydium"
            " Zarządu ma charakter społeczny.”; § 28 ust. 6: „Pełnienie funkcji w"
            " Komisji Rewizyjnej ma charakter społeczny.”"
        ),
        source="https://www.igg.pl/o-nas/statut/",
    ),
    # IZBA PRZEMYSŁOWO-HANDLOWA W KRAKOWIE
    "0000005540": SeatPay(
        paid=False,
        says=(
            "Statut (tekst jednolity z 24.03.2021) nie przewiduje wynagrodzenia"
            " wybieranych członków organów; płatne jest tylko stanowisko Dyrektora"
            " Izby, który z urzędu zasiada w Prezydium (§ 26 ust. 3, § 33 ust. 2 lit."
            " h)."
        ),
        source="https://iph.krakow.pl/images/do-pobrania/IPH/statut%20IPH%20tekst%20jednolity%2024.03.2021.pdf",
    ),
    # TURECKA IZBA GOSPODARCZA
    "0000020776": SeatPay(
        paid=False,
        says=(
            "Statut (2026), § 3: „Działalność Izby opiera się na społecznej pracy"
            " członków .”; § 9 pkt 5: członkowie zobowiązani są do „udziału w pracach"
            " Izby bez prawa do wynagrodzenia.”"
        ),
        source="https://tig.turek.pl/wp-content/uploads/2026/06/Tekst-jednolity-STATUT.pdf",
    ),
    # IZBA GOSPODARCZA HOTELARSTWA POLSKIEGO
    "0000174981": SeatPay(
        paid=False,
        says=(
            "Statut (tekst jednolity z 07.10.2025), § 16 ust. 2: „Członkowie Rady Izby"
            " i Zarządu Izby oraz Komisji Rewizyjnej nie pobierają wynagrodzenia z"
            " tytułu pełnionej funkcji w Organach Izby”; płatny jest tylko etatowy"
            " Sekretarz Generalny (§ 35 ust. 1)."
        ),
        source="https://u.profitroom.com/2017.ighp.pl/uploads/StatutIGHP-tekstjednolity07.10.2025_1.pdf",
    ),
    # POLSKA IZBA KSIĄŻKI
    "0000024011": SeatPay(
        paid=False,
        says=(
            "Statut (11.12.2024), § 14 ust. 3: „Członkowie wybieralnych organów Izby"
            " wykonują swoje funkcje społecznie. Rada Izby określa zasady oraz formy"
            " zwrotu członkom organów Izby kosztów poniesionych przez nich z tytułu"
            " uczestnictwa w pracach organów Izby.” Płatny jest tylko Dyrektor"
            " generalny kierujący Biurem (§ 28 lit. h: „ustalanie wysokości"
            " wynagrodzenia Dyrektora generalnego”)."
        ),
        source="https://pik.org.pl/wp-content/uploads/2025/01/PIK_Statut_gudzien-2024-12-11.pdf",
    ),
    "0000177559": SeatPay(  # POMORSKA REGIONALNA ORGANIZACJA TURYSTYCZNA
        paid=False,
        says=(
            "Statut, § 18 ust. 3: „Członkowie Zarządu i Komisji Rewizyjnej pełnią"
            " swoje funkcje społecznie bez prawa do wynagrodzenia”; mogą dostać"
            " tylko zwrot kosztów delegacji."
        ),
        source="https://www.prot.gda.pl/wp-content/uploads/2025/10/statut-prot.pdf",
    ),
    "0000421737": SeatPay(  # STOWARZYSZENIE POLSKICH REGIONÓW KORYTARZA TRANSPORTOWEGO
        paid=False,
        says=(
            "Statut, § 30 ust. 2: członkom organów przysługuje tylko zwrot"
            " kosztów udziału w ich pracach."
        ),
        source="https://bac.pl/statut/",
    ),
    "0000055755": SeatPay(  # EUROREGION NYSA
        paid=False,
        says=(
            "Statut, § 23 ust. 4: „Osoby wchodzące w skład organów"
            " Stowarzyszenia pełnią swoje funkcje nieodpłatnie.”"
        ),
        source="https://www.euroregion-nysa.pl/images/BIP/Statut_EUROREGIONU_NYSA.pdf",
    ),
    "0000005393": SeatPay(  # STOWARZYSZENIE GMIN POLSKICH EUROREGIONU POMERANIA
        paid=False,
        says=(
            "Statut, § 20 ust. 8: „Członkowie Zarządu nie otrzymują"
            " wynagrodzenia za czynności wykonywane w związku z pełnioną"
            " funkcją.”"
        ),
        source="https://pomerania.org.pl/wp-content/uploads/2026/01/Statut_SGPEP_2025.pdf",
    ),
    "0000129013": SeatPay(  # STOWARZYSZENIE GMIN POLSKA SIEĆ ENERGIE CITES
        paid=False,
        says=(
            "Statut, § 27 i § 35: członkowie Zarządu i Komisji Rewizyjnej „nie"
            " otrzymują z tytułu pełnienia swych funkcji wynagrodzenia”, tylko"
            " zwrot uzasadnionych kosztów."
        ),
        source="https://www.pnec.org.pl/images/stories/PNEC/dokumenty/STATUT_2019.pdf",
    ),
    "0000078219": SeatPay(  # STOWARZYSZENIE GMIN POLSKICH EUROREGIONU "PRO EUROPA VIADR
        paid=False,
        says=(
            "Statut, § 5 ust. 1: „Działalność Stowarzyszenia opiera się na"
            " pracy społecznej reprezentantów zrzeszonych gmin i powiatów.”"
        ),
        source="http://www.euroregion-viadrina.pl/files/statut_www_14102009-1.pdf",
    ),
    "0000107150": SeatPay(  # ZWIĄZEK GMIN I POWIATÓW SUBREGIONU ZACHODNIEGO WOJEWÓDZTWA
        paid=False,
        says=(
            "Statut, § 18 ust. 5 i § 25 ust. 6: członkom Zarządu i Komisji"
            " Rewizyjnej „nie przysługuje wynagrodzenie za czynności wykonywane"
            " w związku z pełnioną funkcją”."
        ),
        source="https://bip.subregion.pl/wp-content/uploads/sites/3/2026/10/Statut_24.03.2025.pdf",
    ),
    "0000227293": SeatPay(  # FEDERACJA REGIONALNYCH ZWIĄZKÓW GMIN I POWIATÓW RP
        paid=False,
        says=(
            "Statut, § 25: „Członkowie organów i ciał kolegialnych Federacji"
            " pełnią swe funkcje społecznie.”"
        ),
        source="https://federacja.krakow.pl/statut.html",
    ),
    "0000438932": SeatPay(  # KUJAWSKO-POMORSKIE SAMORZĄDOWE STOWARZYSZENIE SALUTARIS
        paid=False,
        says=(
            "Statut, § 14 ust. 1 i § 16 ust. 1: członkowie Zarządu i Komisji"
            " Rewizyjnej „wykonują swoje obowiązki nieodpłatnie”."
        ),
        source="https://gm-zbiczno.arch.rbip.mojregion.info/wp-content/plugins/download-attachments/includes/download.php?id=8857",
    ),
    "0000003707": SeatPay(  # ZRZESZENIE GMIN WOJEWÓDZTWA LUBUSKIEGO
        paid=False,
        says=(
            "Statut, § 3: „Działalność Zrzeszenia opiera się na społecznej"
            " pracy jego członków”."
        ),
        source="https://lubuskiegminy.pl/statut/",
    ),
    "0000384961": SeatPay(  # METROPOLIA POZNAŃ
        paid=False,
        says=(
            "Statut, § 24 pkt 9: Rada Metropolii ustala tylko zasady zwrotu"
            " kosztów podróży członków Zarządu i Komisji Rewizyjnej."
        ),
        source="https://bip-v1-files.idcom-jst.pl/sites/47092/wiadomosci/317625/files/427_2010.pdf",
    ),
    "0000929270": SeatPay(  # STOWARZYSZENIE AGLOMERACJA KONIŃSKA
        paid=False,
        says=(
            "Statut, § 13 ust. 3: „Członkowie władz Stowarzyszenia pełnią swe"
            " funkcję nieodpłatnie.”"
        ),
        source="https://aglomeracjakoninska.org/wp-content/uploads/2022/09/Statut-Stowarzyszenia-Aglomeracja-Koninska.pdf",
    ),
    "0000547613": SeatPay(  # STOWARZYSZENIE AGLOMERACJA KALISKO-OSTROWSKA
        paid=False,
        says=(
            "Statut, § 15 ust. 3: „Członkowie władz Stowarzyszenia pełnią swe"
            " funkcję nieodpłatnie.”"
        ),
        source="https://sako-info.pl/pobierz/2803",
    ),
    "0000196073": SeatPay(  # STOWARZYSZENIE ZDROWYCH MIAST POLSKICH
        paid=False,
        says=(
            "Statut, § 10 ust. 5: „Praca członków Zarządu i Komisji Rewizyjnej"
            " wykonywana jest nieodpłatnie.”"
        ),
        source="https://www.szmp.pl/_files/ugd/f806a0_8b7b3e3d7fc94bdcaaf4eef8cac869f3.pdf",
    ),
    "0000846540": SeatPay(  # STOWARZYSZENIE SAMORZĄDÓW EUROREGION ROZTOCZE
        paid=False,
        says=(
            "Statut, § 26: „Członkowie Komisji Rewizyjnej wykonują swoje"
            " funkcje nieodpłatnie.” O pieniądzach dla Zarządu statut nic nie"
            " mówi."
        ),
        source="https://euroregionroztocze.org.pl/stowarzyszenie-samorza%cc%a8dow-euroregion-roztocze/statut/",
    ),
    "0000004694": SeatPay(  # STOWARZYSZENIE GMIN DORZECZA GÓRNEJ ODRY Z SIEDZIBĄ W RACI
        paid=False,
        says=(
            "Statut, § 9 ust. 3 pkt 4: „Członkowie Komisji Rewizyjnej nie"
            " otrzymują z tytułu pełnienia funkcji wynagrodzenia ani zwrotu"
            " kosztów.” O pieniądzach dla Zarządu statut nic nie mówi."
        ),
        source="https://www.euroregion-silesia.pl/files/strony/dokumenty/01%20-%20Za%C5%82.%201%20-%20STATUT.pdf",
    ),
    "0000042453": SeatPay(  # STOWARZYSZENIE GMIN RZECZYPOSPOLITEJ POLSKIEJ EUROREGION B
        paid=False,
        says=(
            "Statut, § 13 i § 14: członkowie Zarządu i Komisji Rewizyjnej nie"
            " pobierają wynagrodzenia za pełnienie funkcji."
        ),
        source="https://eurobalt.org.pl/stowarzyszenie-gmin-rp-euroregion-baltyk/statut/",
    ),
    "0000047411": SeatPay(  # STOWARZYSZENIE SAMORZĄDÓW EUROREGIONU "BUG"
        paid=False,
        says=(
            "Statut, § 25: „Członkowie Zarządu wykonują czynności w związku z"
            " pełnioną funkcją bez wynagrodzenia.”"
        ),
        source="https://euroregionbug.pl/statut-stowarzyszenia/",
    ),
    "0000094303": SeatPay(  # ZWIĄZEK POWIATÓW POLSKICH
        paid=False,
        says=(
            "Statut, § 12 ust. 2: „Członkowie Zarządu i Komisji Rewizyjnej"
            " pełnią swe funkcje honorowo.”"
        ),
        source="https://www.zpp.pl/storage/files/2019-08//f1279f02a4d049293eb7f9b76465375e3312.pdf",
    ),
    "0000511578": SeatPay(  # ŁÓDZKI OBSZAR METROPOLITALNY
        paid=False,
        says=(
            "Statut, § 23 pkt 9: Rada Stowarzyszenia ustala tylko zasady zwrotu"
            " kosztów podróży członków Zarządu i Komisji Rewizyjnej."
        ),
        source="https://www.lom.lodz.pl/wp-content/uploads/Statut_tekst_jedn_29_09_22.pdf",
    ),
    "0000070883": SeatPay(  # ŚLĄSKI ZWIĄZEK GMIN I POWIATÓW
        paid=False,
        says=(
            "Statut, § 29 ust. 4b: członkowie Komisji Rewizyjnej „nie otrzymują"
            " wynagrodzeń, diet, ani też zwrotu kosztów”. O pieniądzach dla"
            " Zarządu statut nic nie mówi."
        ),
        source="https://silesia.org.pl/wp-content/plugins/download-attachments/includes/download.php?id=16652",
    ),
    # STOWARZYSZENIE RZESZOWSKIEGO OBSZARU FUNKCJONALNEGO
    "0000563643": SeatPay(
        paid=False,
        says=(
            "Statut (20.12.2023, skan), § 15 ust. 2: „Członkowie organów"
            " Stowarzyszenia ROF pełnią swoje funkcje bez wynagrodzenia.”"
        ),
        source="https://rof.org.pl/wp-content/uploads/2024/03/Statut-Stowarzyszenia-ROF-z-dnia-20.12.2023-r..pdf",
    ),
    # DARŁOWSKA LOKALNA ORGANIZACJA TURYSTYCZNA W DORZECZU WIEPRZY I GRABOWEJ
    "0000435408": SeatPay(
        paid=False,
        says=(
            "Statut (04.11.2016), § 19, tylko zwrot kosztów: „Członkowie władz"
            " Organizacji mogą otrzymywać zwroty kosztów poniesionych podczas"
            " załatwiania spraw Organizacji, w tym kosztów podróży i diet.”"
        ),
        source="https://web.archive.org/web/20241214025218/http://darlot.pl/page_attach/1478526228.pdf",
    ),
    # The statute says nothing about money for a function.
    "0000214552": SeatPay(  # "POMORSKIE W UNII EUROPEJSKIEJ"
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://pomorskieregion.eu/wp-content/uploads/2021/06/Statut-Stowarzyszenia-Pomorskie-w-Unii-Europejskiej.pdf",
    ),
    "0000241357": SeatPay(  # ZWIĄZEK PRACODAWCÓW PODMIOTÓW LECZNICZYCH SAMORZĄDU WOJEWÓ
        paid=False,
        says=(
            "Statut, § 3 ust. 4: „Związek opiera swą działalność na pracy"
            " społecznej swoich członków.” O pieniądzach dla Zarządu statut nic"
            " nie mówi."
        ),
        source="http://web.archive.org/web/20260513131410/http://szpitalemazowieckie.pl/statut.php",
    ),
    "0000182275": SeatPay(  # STOWARZYSZENIE GMIN I POWIATÓW MAŁOPOLSKI
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://sgpm.krakow.pl/statut.html",
    ),
    "0000136278": SeatPay(  # STOWARZYSZENIE GMIN UZDROWISKOWYCH RZECZPOSPOLITEJ POLSKIE
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://sgurp.pl/pl/1026/0/statut.html",
    ),
    "0000094436": SeatPay(  # STOWARZYSZENIE GMIN POLSKICH EUROREGIONU GLACENSIS
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://euroregion-glacensis.ng.pl/media/download/2493",
    ),
    "0000372491": SeatPay(  # KONWENT WSPÓŁPRACY SAMORZĄDOWEJ POLSKA-UKRAINA
        paid=False,
        says=(
            "Statut, § 6 ust. 1: „Działalność Konwentu opiera się na społecznej"
            " pracy Członków.” O pieniądzach dla Zarządu statut nic nie mówi."
        ),
        source="http://kwspu.pl/wp-content/uploads/Statut_Konwentu_2023.pdf",
    ),
    "0000203026": SeatPay(  # STOWARZYSZENIE "METROPOLIA WARSZAWA"
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://sm.waw.pl/statut/",
    ),
    "0000036957": SeatPay(  # STOWARZYSZENIE GMIN POLSKICH EUROREGIONU PRADZIAD
        paid=False,
        says=(
            "Statut, § 3: „Stowarzyszenie opiera swoja działalność na"
            " społecznej pracy członków.” O pieniądzach dla Zarządu statut nic"
            " nie mówi."
        ),
        source="https://europradziad.pl/o-euroregionie-pradziad/statuty-i-strategie/statut-stowarzyszenia-gmin-tekst-jednolity/",
    ),
    "0000041508": SeatPay(  # STOWARZYSZENIE GMIN GÓRNICZYCH W POLSCE
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://sggp.org.pl/o-nas/",
    ),
    "0000164296": SeatPay(  # STOWARZYSZENIE GMIN RZECZYPOSPOLITEJ POLSKIEJ REGION KOZŁA
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://regionkozla.pl/wp-content/uploads/2021/02/statut_RG.pdf",
    ),
    "0000306210": SeatPay(  # MAZOWIECKIE STOWARZYSZENIE GMIN NA RZECZ ROZWOJU SPOŁECZEŃ
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="http://mssi.pl/wp-content/uploads/2023/03/STATUT-MSSI.pdf",
    ),
    "0001040259": SeatPay(  # POROZUMIENIE GMIN GÓRSKICH RZECZYPOSPOLITEJ POLSKIEJ
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://ustron.esesja.pl/rejestr_uchwal?q=G%C3%B3rskich",
    ),
    "0000485018": SeatPay(  # ZWIĄZEK GMIN I POWIATÓW SUBREGIONU CENTRALNEGO WOJEWÓDZTWA
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://subregioncentralny.pl/static/upload/store/ZD/TJ_Statutu_Zwiazku_25.06.2024_r._ODCZYT_%281%29.pdf",
    ),
    "0000689669": SeatPay(  # ZWIĄZEK SAMORZĄDÓW POLSKICH
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://siedlce.esesja.pl/posiedzenie/ee59bf85-f872-4/XVI-Sesja-Rady-Miasta-Siedlce.html",
    ),
    "0000117252": SeatPay(  # ZWIĄZEK WOJEWÓDZTW RZECZYPOSPOLITEJ POLSKIEJ
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia, diet ani ryczałtu za funkcje"
            " w organach."
        ),
        source="https://polskieregiony.pl/wp-content/uploads/2024/04/Statut_2020.pdf",
    ),
    # REGIONALNA ORGANIZACJA TURYSTYCZNA WOJEWÓDZTWA ŚWIĘTOKRZYSKIEGO
    "0000098045": SeatPay(
        paid=False,
        says="Statut (tekst jednolity z 12.06.2024), § 13 i § 14: nic o wynagrodzeniu.",
        source="https://rot.swietokrzyskie.travel/download/126/pliki-do-pobrania/29472/statut.pdf",
    ),
    "0000165252": SeatPay(  # OPOLSKA REGIONALNA ORGANIZACJA TURYSTYCZNA
        paid=False,
        says=(
            "Statut, § 3: „OROT opiera swoją działalność na pracy społecznej"
            " członków”; o wynagrodzeniu władz nic nie mówi."
        ),
        source="https://orot.pl/download/attachment/8118/statut-orot.pdf?v=1663595137",
    ),
    # REGIONALNA ORGANIZACJA TURYSTYCZNA WOJEWÓDZTWA ŁÓDZKIEGO
    "0000115583": SeatPay(
        paid=False,
        says="Statut (po zmianach z 23.02.2023), §§ 10-27: nic o wynagrodzeniu.",
        source="https://lodzkie.travel/o-nas/statut/",
    ),
    # LUBUSKA REGIONALNA ORGANIZACJA TURYSTYCZNA "LOTUR"
    "0000210595": SeatPay(
        paid=False,
        says=(
            "Statut z 27.05.2015, §§ 20-31: nic o wynagrodzeniu; dodanego w 2024"
            " r. § 21a nie znaleźliśmy."
        ),
        source="https://lotur.eu/wp-content/uploads/2023/03/1499419172-Statut_LOTUR__z_dnia_27.05.2015.pdf",
    ),
    # LOKALNA ORGANIZACJA TURYSTYCZNA "LIGA MIEJSC ŚWIATOWEGO DZIEDZICTWA W POLSCE"
    "0000252943": SeatPay(
        paid=False,
        says="Statut, §§ 16-20: nic o wynagrodzeniu Zarządu i Komisji Rewizyjnej.",
        source="https://worldheritage.pl/stowarzyszenie/statut/",
    ),
    "0000053779": SeatPay(  # KONFEDERACJA LEWIATAN
        paid=False,
        says=(
            "Statut z 2025 r.: nic o wynagrodzeniu Zarządu, Rady Głównej ani"
            " innych organów."
        ),
        source="https://lewiatan.org/wp-content/uploads/2025/08/STATUT-KONFEDERACJI-LEWIATAN-2025.pdf",
    ),
    # STOWARZYSZENIE LOKALNA GRUPA DZIAŁANIA ZIEMIA BIELSKA
    "0000305315": SeatPay(
        paid=False,
        says=(
            "Statut, § 3 ust. 4: „Działalność Stowarzyszenia opiera się na"
            " społecznej pracy jego członków”; o wynagrodzeniu władz nic nie mówi."
        ),
        source="https://ziemiabielska.pl/download/STATUT20092024.pdf",
    ),
    # STOWARZYSZENIE ROZWOJU I WSPÓŁPRACY REGIONALNEJ "OLZA"
    "0000298555": SeatPay(
        paid=False,
        says="Statut (tekst jednolity z 21.06.2024): nic o wynagrodzeniu ani dietach.",
        source="https://olza.pl/pl/o-nas/statut",
    ),
    "0000208891": SeatPay(  # FORUM KOLEJOWE RAILWAY BUSINESS FORUM
        paid=False,
        says="Statut (z poprawkami do 23.09.2020): nic o wynagrodzeniu Zarządu.",
        source="https://rbf.net.pl/files/dokumenty/Statut-RBF.pdf",
    ),
    "0000058900": SeatPay(  # ZWIĄZEK PRACODAWCÓW PRZEMYSŁU HUTNICZEGO
        paid=False,
        says=(
            "Statut: nic o wynagrodzeniu Zarządu ani Rady Związku; § 31 ust. 2"
            " mówi tylko o pracownikach Biura."
        ),
        source="https://zpph.pl/statut.pdf",
    ),
    "0000234873": SeatPay(  # ZWIĄZEK PRACODAWCÓW MEDIÓW PUBLICZNYCH
        paid=False,
        says=(
            "Statut (tekst jednolity z 17.06.2019): nic o wynagrodzeniu Zarządu ani"
            " Komisji Rewizyjnej; § 21 ust. 3 mówi tylko o Dyrektorze Biura."
        ),
        source="https://web.archive.org/web/20200918140526/https://zpmp.pl/wp-content/uploads/2020/01/Statut-ZPMP-tekst-jednolity.pdf",
    ),
    # WIELKOPOLSKI ZWIĄZEK ZAKŁADÓW OPIEKI ZDROWOTNEJ - ORGANIZACJA PRACODAWCÓW
    "0000103203": SeatPay(
        paid=False,
        says=(
            "Statut (tekst jednolity z 12.05.2021, skan): nic o wynagrodzeniu Zarządu"
            " ani Komisji Rewizyjnej."
        ),
        source="https://wzzoz-op.pl/wp-content/uploads/2024/12/statut.pdf",
    ),
    # OGÓLNOPOLSKI ZWIĄZEK PRACODAWCÓW SZPITALI POWIATOWYCH
    "0000610477": SeatPay(
        paid=False,
        says=(
            "Statut (tekst jednolity z 21.06.2016, skan): nic o wynagrodzeniu Zarządu"
            " ani Rady Związku."
        ),
        source="https://ozpsp.pl/ozpsp2023/files/2024/06/Statut-OZPSP.pdf",
    ),
    "0000143125": SeatPay(  # ZWIĄZEK PRODUCENTÓW CUKRU W POLSCE
        paid=False,
        says=(
            "Statut (08.09.2026): nic o wynagrodzeniu Zarządu ani Komisji Rewizyjnej."
        ),
        source="https://cukier.org.pl/wp-content/uploads/2026/10/statut-zpc.pdf",
    ),
    "0000405007": SeatPay(  # STOWARZYSZENIE "AGLOMERACJA ZIELONOGÓRSKA"
        paid=False,
        says=(
            "Statut (11.06.2012), § 7 ust. 2: Stowarzyszenie opiera się „na"
            " działaniach swoich członków i społecznej pracy ich przedstawicieli”; o"
            " wynagrodzeniu władz nic nie mówi. Zmian z 2015 i 2016 r. nie"
            " znaleźliśmy."
        ),
        source="https://web.archive.org/web/20141130025041/http://aglomeracjazielonogorska.com/wp-content/uploads/2013/03/Statut-AZ.pdf",
    ),
    # IZBA GOSPODARCZA ENERGETYKI I OCHRONY ŚRODOWISKA
    "0000091912": SeatPay(
        paid=False,
        says=(
            "Statut (t.j. 17.06.2021) nie zawiera postanowień o wynagrodzeniu Zarządu"
            " ani Komisji Rewizyjnej; jedynie § 21 pkt 7: „Zatrudnianie i odwoływanie"
            " Dyrektora Generalnego Izby.”"
        ),
        source="https://igeos.pl/wp-content/uploads/2024/06/STATUT_IGEOS_tekst_jednolity_17_06_2021.pdf",
    ),
    # IZBA PRZEMYSŁOWO-HANDLOWA W TARNOWSKICH GÓRACH
    "0000045615": SeatPay(
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia organów; jedynie § 42 ust. 3: „Prezes"
            " Izby pełni funkcje z zakresu prawa pracy w stosunku do Dyrektora Izby i"
            " pracowników Biura Izby.”"
        ),
        source="https://tarnowskiegory.com.pl/o-iph/status/",
    ),
    # REGIONALNA IZBA PRZEMYSŁOWO-HANDLOWA W CZĘSTOCHOWIE
    "0000046024": SeatPay(
        paid=False,
        says=(
            "Statut (16.06.2026) nie przewiduje wynagrodzenia Zarządu ani Komisji"
            " Rewizyjnej; § 39 dotyczy tylko pracowników: „Umowy o pracę z pracownikami"
            " Izby podpisuje Prezes Zarządu lub ustanowiony …”"
        ),
        source="https://www.riph.eu/wp-content/uploads/2026/05/STATUT.pdf",
    ),
    # POLSKA IZBA GOSPODARCZA SPRZEDAWCÓW WĘGLA
    "0000445236": SeatPay(
        paid=False,
        says=(
            "Statut nie przewiduje wynagrodzenia organów; § 30: „Koszty działalności"
            " organów statutowych i Biura Izby ponosi Izba.”; § 26 lit. f: Komisja"
            " Rewizyjna reprezentuje Izbę „w umowach pomiędzy Izbą a członkami Zarządu"
            " Izby”"
        ),
        source="https://pigsw.pl/statut/",
    ),
    # IZBA PRZEMYSŁOWO-HANDLOWA POŁUDNIOWEJ WIELKOPOLSKI
    "0000213967": SeatPay(
        paid=False,
        says=(
            "Statut (2023, skan) nie zawiera postanowień o wynagrodzeniu Prezydium ani"
            " Komisji Rewizyjnej; § 29 ust. 3: „Prezydium na podstawie osobnej uchwały"
            " może powołać Dyrektora/Kierownika Biura Izby.”"
        ),
        source="http://iphpw.pl/images/pliki/STATUT_2023.pdf",
    ),
}

#: The reason a `PUBLIC_MEMBERS` body counts as unpaid while nobody has found
#: its statute.
UNREAD_STATUTE = (
    "Nie znaleźliśmy statutu, więc przyjmujemy, że funkcje są bez wynagrodzenia."
)


def seat_pay(krs: object) -> SeatPay | None:
    """Whether a seat at this body is paid, and why, where the pipelines know.

    What the statute says where somebody read it, unpaid for any other body of
    public members (decision on 2026-11-19), and nothing for the rest: there
    the site keeps its own rule, by the legal form.
    """
    key = str(krs).zfill(10)
    if key in STATUTE_PAY:
        return STATUTE_PAY[key]
    if key in PUBLIC_MEMBERS:
        return SeatPay(paid=False, says=UNREAD_STATUTE)
    return None


#: Closed-end investment funds (FIZ) whose certificates a public company holds,
#: by the fund's REGON. A fund has no KRS number and no entry in REGON's public
#: catalogue, so the companies the register names it as the owner of read as
#: private; `CompaniesKRS.add_owners_by_regon` joins them to the holder instead.
FUND_HOLDERS: dict[str, FundHolder] = {
    # Owner of the MDR and MP housing companies, Projekt Municypalny Zgorzelec 1
    # among them. PFR bought all of its certificates from BGK on 2021-12-09.
    "363692465": FundHolder(
        "FUNDUSZ SEKTORA MIESZKAŃ DLA ROZWOJU FIZAN",
        PFR,
        "https://strefainwestorow.pl/wiadomosci/20211210/pfr-odkupil-certyfikaty-inwestycyjne-od-bgk-w-dwoch-funduszach-rynku",
    ),
    # 49% of Budimex Parking Wrocław. Set up by BGK and PIR, now PFR, for
    # local-government and PPP projects.
    "361977212": FundHolder(
        "PFR FUNDUSZ INWESTYCJI SAMORZĄDOWYCH FIZAN",
        PFR,
        "https://www.bankier.pl/wiadomosc/BGK-i-PIR-utworza-trzy-fundusze-ze-srodkami-na-poziomie-lacznie-6-5-mld-zl-3370813.html",
    ),
    # 90% of PPP Venture. The third of the BGK and PIR funds.
    "361976980": FundHolder(
        "PFR FUNDUSZ INWESTYCYJNY FIZAN",
        PFR,
        "https://www.pfrtfi.pl/en/fundusz/pfr-fundusz-inwestycyjny-fiz",
    ),
}
