"""Which register entries `CompaniesPublicByRegister` calls publicly owned."""

import io

import pandas as pd

from scrapers.krs.data import public_name_key
from scrapers.krs.public_owners import (
    REASON_FOUNDING_ORGAN,
    REASON_JST,
    REASON_PUBLIC_BODY,
    REASON_PUBLIC_NAME,
    REASON_PUBLIC_PARENT,
    REASON_PUBLIC_REGON,
    REASON_SKARB_PANSTWA,
    REASON_TREASURY_LIST,
    classify,
    direct_public_owner,
    ledger_records,
    public_body,
)
from scrapers.krs.register import STATUS_OK, STATUS_STRUCK_OFF
from scrapers.map.jst import SKARB_PANSTWA, JstIndex


def pomorskie() -> JstIndex:
    rows = [
        ("22", None, None, None, "POMORSKIE"),
        ("22", "61", None, None, "Gdańsk"),
        ("22", "61", "01", "1", "Gdańsk"),
    ]
    return JstIndex.from_terc(
        pd.DataFrame(rows, columns=["WOJ", "POW", "GMI", "RODZ", "NAZWA"])
    )


def entry(krs: str, *owners: dict, status=STATUS_OK, **fields) -> dict:
    return {
        "krs": krs,
        "status": status,
        "name": f"SPÓŁKA {krs}",
        "wojewodztwo": "POMORSKIE",
        "owners": list(owners),
        "founding_organ": False,
        **fields,
    }


def owner(
    name: str, krs: str | None = None, shares: str | None = None, regon=None
) -> dict:
    return {"name": name, "krs": krs, "regon": regon, "shares": shares, "whole": False}


def test_a_voivodeship_owns_pomorski_fundusz_pozyczkowy():
    found = direct_public_owner(
        entry(
            "0000225512",
            owner(
                "WOJEWÓDZTWO POMORSKIE",
                shares="23.086 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 23.247.602,00 ZŁ.",
            ),
            capital=25673465.0,
        ),
        pomorskie(),
    )

    assert found == (REASON_JST, "WOJEWÓDZTWO POMORSKIE", "22", 0.9055)


def test_a_city_owns_its_company():
    found = direct_public_owner(
        entry("0000000001", owner("GMINA MIASTA GDAŃSKA")), pomorskie()
    )

    assert found is not None
    assert found[:3] == (REASON_JST, "GMINA MIASTA GDAŃSKA", "2261011")


def test_the_treasury_however_it_is_represented():
    found = direct_public_owner(
        entry(
            "0000000001",
            owner("SKARB PAŃSTWA REPREZENTOWANY PRZEZ MINISTRA AKTYWÓW PAŃSTWOWYCH"),
        ),
        pomorskie(),
    )

    assert found is not None
    assert found[0] == REASON_SKARB_PANSTWA
    assert found[2] == SKARB_PANSTWA


def test_a_state_agency_without_a_krs_number():
    # The one public owner among the 137 unplaceable names in the sample.
    found = direct_public_owner(
        entry("0000000001", owner("KRAJOWY OŚRODEK WSPARCIA ROLNICTWA")), pomorskie()
    )

    assert found is not None
    assert found[0] == REASON_PUBLIC_BODY


def test_the_state_housing_land_bank_is_public():
    # The only owner the register names for SIM "KZN-Zachodni" (0000920074).
    found = direct_public_owner(
        entry(
            "0000920074",
            owner("KRAJOWY ZASÓB NIERUCHOMOŚCI Z SIEDZIBĄ W WARSZAWIE"),
        ),
        pomorskie(),
    )

    assert found is not None
    assert found[0] == REASON_PUBLIC_BODY


def test_the_state_funds_outside_krs_are_public():
    # As the odpisy pełne of ENERGOMONTAŻ-PÓŁNOC GDYNIA (0000017026) and DRUGI
    # BANK BFG (0000825574) name their last owners.
    assert public_body("MARS FUNDUSZ INWESTYCYJNY ZAMKNIĘTY")
    assert public_body("BANKOWY FUNDUSZ GWARANCYJNY")
    # A closed-end fund is not public for being one.
    assert not public_body("SILESIA HOUSE FUNDUSZ INWESTYCYJNY ZAMKNIĘTY")


def test_kghms_seventh_fund_is_public_through_kghm():
    # STAROPOLANKA (0000579249)'s last owner, as its odpis pełny names it.
    assert public_body("KGHM VII FUNDUSZ INWESTYCYJNY ZAMKNIĘTY AKTYWÓW NIEPUBLICZNYCH")
    assert public_body(
        "KGHM VII FUNDUSZ INWESTYCYJNY ZAMKNIĘTY AKTYWÓW NIEPUBLICZNYCH "
        "Z SIEDZIBĄ WE WROCŁAWIU"
    )


def test_the_two_state_institutes_szymon_named_are_public():
    # The last owners of BIOTON (0000121065) and SPACECASE (0000519583) in
    # their odpisy pełne, and CBK as other sources abbreviate it.
    assert public_body("INSTYTUT BIOTECHNOLOGII I ANTYBIOTYKÓW")
    assert public_body("CENTRUM BADAŃ KOSMICZNYCH POLSKIEJ AKADEMII NAUK")
    assert public_body("CENTRUM BADAŃ KOSMICZNYCH PAN")


def test_a_state_enterprise_the_odpis_gives_no_number_of_is_public():
    # CENTRUM PALI (0000025178)'s owner until 2006, as its odpis pełny names it.
    assert public_body("KUTNOWSKIE PRZEDSIĘBIORSTWO BUDOWLANE")


def test_a_state_research_institute_or_an_academy_institute_by_its_designation():
    assert public_body(
        "NARODOWY INSTYTUT ONKOLOGII IM. MARII SKŁODOWSKIEJ-CURIE - "
        "PAŃSTWOWY INSTYTUT BADAWCZY"
    )
    assert public_body('"INSTYTUT ZOOTECHNIKI - PAŃSTWOWY INSTYTUT BADAWCZY"')
    # INOBIOTEK (0000678713)'s sole owner in the 2026-09-28 register sweep,
    # whose KRS number is 0000000000: the academy's institutes are not in KRS.
    found = direct_public_owner(
        entry(
            "0000678713",
            owner(
                "INLIFE INSTYTUT ROZRODU ZWIERZĄT I BADAŃ ŻYWNOŚCI "
                "POLSKIEJ AKADEMII NAUK"
            ),
        ),
        pomorskie(),
    )
    assert found is not None
    assert found[0] == REASON_PUBLIC_BODY


def test_an_institute_is_not_a_state_one_by_its_first_word():
    # Both owners in the odpisy pełne on file.
    assert not public_body("INSTYTUT TURYSTYKI SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ")
    assert not public_body("EMC INSTYTUT MEDYCZNY SPÓŁKA AKCYJNA")


def test_an_agency_is_not_a_state_agency_by_its_first_word():
    assert not public_body('AGENCJA REKLAMOWA "GRAFITI" SPÓŁKA Z O.O.')
    assert not public_body("DOLCE VITA FUNDACJA RODZINNA")
    assert public_body('"GÓRNOŚLĄSKO - ZAGŁĘBIOWSKA METROPOLIA"')


#: The REGON of Politechnika Łódzka, a state legal person (112).
POLITECHNIKA_LODZKA = "000001583"


def test_an_owner_regon_calls_public_without_a_krs_number():
    # TULVENTURE, the university's spin-off. Neither a government nor a body
    # `public_bodies` names, so before its REGON nothing here saw it.
    university = owner("POLITECHNIKA ŁÓDZKA", regon="00000158300000")
    spin_off = entry("0000333386", university)

    assert direct_public_owner(spin_off, pomorskie()) is None
    assert direct_public_owner(
        spin_off, pomorskie(), frozenset({POLITECHNIKA_LODZKA})
    ) == (REASON_PUBLIC_REGON, "POLITECHNIKA ŁÓDZKA", None, None)


def test_an_owner_with_a_krs_number_is_left_to_the_parent_test():
    with_krs = owner("POLITECHNIKA ŁÓDZKA", krs="0000000001", regon="00000158300000")

    assert (
        direct_public_owner(
            entry("0000333386", with_krs), pomorskie(), frozenset({POLITECHNIKA_LODZKA})
        )
        is None
    )


UM_POZNAN = "UNIWERSYTET MEDYCZNY IM. KAROLA MARCINKOWSKIEGO W POZNANIU"


def test_an_owner_with_no_regon_is_read_by_its_whole_catalogue_name():
    # Uniwersyteckie Centrum Transferu Technologii Medycznych (0000369095): the
    # register names the university and gives neither a KRS number nor a REGON.
    names = frozenset({public_name_key(UM_POZNAN)})
    spin_off = entry("0000369095", owner(UM_POZNAN))

    assert direct_public_owner(spin_off, pomorskie()) is None
    assert direct_public_owner(spin_off, pomorskie(), frozenset(), names) == (
        REASON_PUBLIC_NAME,
        UM_POZNAN,
        None,
        None,
    )


def test_a_name_is_not_read_where_the_register_gives_a_regon():
    names = frozenset({public_name_key(UM_POZNAN)})
    with_regon = entry("0000369095", owner(UM_POZNAN, regon="12345678900000"))

    assert direct_public_owner(with_regon, pomorskie(), frozenset(), names) is None


#: Prokuratoria's list as `treasury_stakes` reads it: NIP to percent.
TREASURY = {"5272661780": "1.25", "7010379476": "100"}


def test_a_company_on_the_treasury_list_is_public_when_the_register_is_silent():
    # LED Lease S.A. (0000427979): an S.A. with several shareholders, so the
    # register names none, while Prokuratoria lists ARP's stake in it.
    led_lease = entry("0000427979", nip="5272661780")

    assert direct_public_owner(led_lease, pomorskie()) is None
    assert direct_public_owner(led_lease, pomorskie(), treasury=TREASURY) == (
        REASON_TREASURY_LIST,
        "SKARB PAŃSTWA",
        SKARB_PANSTWA,
        0.0125,
    )


def test_an_owner_the_register_names_outranks_the_treasury_list():
    city = entry("0000000002", owner("GMINA MIASTA GDAŃSKA"), nip="5272661780")

    found = direct_public_owner(city, pomorskie(), treasury=TREASURY)

    assert found is not None
    assert found[0] == REASON_JST


def test_classify_passes_the_names_and_the_treasury_list_on():
    found = classify(
        [
            entry("0000369095", owner(UM_POZNAN)),
            # VITRA TRADE: the register gives KOWR the company's own KRS number
            entry(
                "0000465110",
                owner("KRAJOWY OŚRODEK WSPARCIA ROLNICTWA", krs="0000465110"),
                nip="7010379476",
            ),
        ],
        pomorskie(),
        set(),
        public_names=frozenset({public_name_key(UM_POZNAN)}),
        treasury=TREASURY,
    )

    assert [(row.krs, row.reason) for row in found] == [
        ("0000369095", REASON_PUBLIC_NAME),
        ("0000465110", REASON_TREASURY_LIST),
    ]


def test_classify_reads_owners_by_their_regon_and_follows_them_down():
    university = owner("POLITECHNIKA ŁÓDZKA", regon="00000158300000")
    found = classify(
        [
            entry("0000333386", university),
            entry("0000000777", owner("TULVENTURE", krs="0000333386")),
        ],
        pomorskie(),
        known_public=set(),
        public_regons=frozenset({POLITECHNIKA_LODZKA}),
    )

    assert [(row.krs, row.reason) for row in found] == [
        ("0000000777", REASON_PUBLIC_PARENT),
        ("0000333386", REASON_PUBLIC_REGON),
    ]


def test_an_owner_written_without_its_krs_number_is_found_by_its_regon():
    # ZEM ŁABĘDY names Huta Łabędy by REGON only; the ledger has Huta Łabędy
    # under its KRS number, public.
    huta = owner("HUTA ŁABĘDY SPÓŁKA AKCYJNA", regon="27371618400000")
    found = classify(
        [
            entry("0000076693", regon="273716184"),
            entry("0000079400", huta),
        ],
        pomorskie(),
        known_public={"0000076693"},
    )

    assert [(row.krs, row.reason, row.owner_id) for row in found] == [
        ("0000079400", REASON_PUBLIC_PARENT, "0000076693"),
    ]


def test_an_owner_regon_can_come_from_the_crawl_as_well():
    huta = owner("HUTA ŁABĘDY SPÓŁKA AKCYJNA", regon="27371618400000")
    found = classify(
        [entry("0000079400", huta)],
        pomorskie(),
        known_public={"0000076693"},
        crawl=[("273716184", "0000076693")],
    )

    assert [row.krs for row in found] == ["0000079400"]


def test_a_regon_the_ledger_and_the_crawl_both_hold_is_the_live_holder():
    # The crawl holds the struck-off predecessor, the ledger its successor
    huta = owner("HUTA ŁABĘDY SPÓŁKA AKCYJNA", regon="27371618400000")
    found = classify(
        [entry("0000076693", regon="273716184"), entry("0000079400", huta)],
        pomorskie(),
        known_public={"0000076693", "0000000098"},
        crawl=[("273716184", "0000000098")],
        struck_off={"0000000098"},
    )

    assert [(row.krs, row.owner_id) for row in found] == [("0000079400", "0000076693")]


def test_a_regon_two_live_holders_share_names_no_parent():
    huta = owner("HUTA ŁABĘDY SPÓŁKA AKCYJNA", regon="27371618400000")
    found = classify(
        [entry("0000076693", regon="273716184"), entry("0000079400", huta)],
        pomorskie(),
        known_public={"0000076693", "0000000098"},
        crawl=[("273716184", "0000000098")],
    )

    assert found == []


def test_a_founding_organ_is_public():
    found = direct_public_owner(entry("0000043516", founding_organ=True), pomorskie())

    assert found is not None
    assert found[0] == REASON_FOUNDING_ORGAN


def test_people_and_private_companies_are_not():
    assert (
        direct_public_owner(
            entry("0000000001", owner("ALBA POLSKA SP. Z O.O.", krs="0000192143")),
            pomorskie(),
        )
        is None
    )


def test_a_parent_the_crawl_knows_is_public_passes_it_down():
    found = classify(
        [entry("0000076705", owner("PKP S.A.", krs="0000019193"))],
        pomorskie(),
        known_public={"0000019193"},
    )

    assert [(row.krs, row.reason, row.owner_id) for row in found] == [
        ("0000076705", REASON_PUBLIC_PARENT, "0000019193")
    ]


def test_a_chain_only_the_register_holds_is_followed_to_the_end():
    """A gmina's holding, its subsidiary, and that one's subsidiary.

    None of the three is in the crawl, so nothing outside the ledger can say
    the last two are public - only the chain can, and only if it is followed
    past the first link.
    """
    found = classify(
        [
            entry("0000000003", owner("SPÓŁKA 2", krs="0000000002")),
            entry("0000000002", owner("SPÓŁKA 1", krs="0000000001")),
            entry("0000000001", owner("GMINA MIASTA GDAŃSKA")),
        ],
        pomorskie(),
        known_public=set(),
    )

    assert {row.krs: row.reason for row in found} == {
        "0000000001": REASON_JST,
        "0000000002": REASON_PUBLIC_PARENT,
        "0000000003": REASON_PUBLIC_PARENT,
    }


def test_an_entry_struck_off_is_left_out():
    found = classify(
        [entry("0000225512", owner("WOJEWÓDZTWO POMORSKIE"), status=STATUS_STRUCK_OFF)],
        pomorskie(),
        known_public=set(),
    )

    assert found == []


def test_a_ledger_read_back_from_jsonl_is_classified():
    """What the pipeline reads is a jsonl round trip, where a missing seat is NaN.

    FH ORTHO's Polish branch (KRS 0000016486) has no seat at all, and
    `CompaniesPublicByRegister` stopped on it the first time it read a real
    ledger.
    """
    written = pd.DataFrame(
        [
            entry(
                "0000225512",
                owner(
                    "WOJEWÓDZTWO POMORSKIE",
                    shares="23.086 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 23.247.602,00 ZŁ.",
                ),
                capital=25673465.0,
            ),
            entry("0000016486", name=None, wojewodztwo=None, capital=None),
        ]
    )
    buffer = io.StringIO()
    written.to_json(buffer, orient="records", lines=True)
    buffer.seek(0)
    read_back = pd.read_json(buffer, lines=True, dtype={"krs": str})

    found = classify(ledger_records(read_back), pomorskie(), known_public=set())

    assert [(row.krs, row.reason, row.share) for row in found] == [
        ("0000225512", REASON_JST, 0.9055)
    ]
