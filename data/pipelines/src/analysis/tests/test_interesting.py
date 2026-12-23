"""What `Companies` writes to companies_merged."""

import dataclasses

import pandas as pd
import pytest

from analysis.interesting import Companies
from entities.company import KRS, Owner, Wikipedia, WikiShareholder
from entities.company import Company as KrsCompany
from scrapers.krs.public_bodies import KOWR, KZN
from scrapers.krs.stakes import percent
from scrapers.map.jst import SKARB_PANSTWA, JstIndex, Unit

ENERGA = "0000271591"
ORLEN = "0000028860"
PKM = "0000371625"
COIG = "0000092497"
WASKO = "0000026949"
SA = "SPÓŁKA AKCYJNA"
STATE_ENTERPRISE = "PRZEDSIĘBIORSTWO PAŃSTWOWE"


class _Fake:
    """A dependency of `Companies` that answers with what it was given."""

    def __init__(self, rows=(), frame=None, **attributes):
        self.rows = list(rows)
        self.frame = frame
        self.__dict__.update(attributes)

    def read_or_process_list(self, ctx):
        return self.rows

    def read_or_process(self, ctx):
        return self.frame


def merge(
    *companies, articles=(), jst=None, struck_off=(), hardcoded=()
) -> pd.DataFrame:
    """`Companies.process` over these register entries and Wikipedia articles."""
    pipeline = Companies()
    pipeline.scraped_companies = _Fake(  # type: ignore[assignment]
        companies,
        pd.DataFrame(
            {
                "krs": [c.krs for c in companies],
                "struck_off": [c.krs in struck_off for c in companies],
            }
        ),
    )
    pipeline.hardcoded_companies = _Fake(  # type: ignore[assignment]
        [KRS(krs) for krs in hardcoded]
    )
    pipeline.teryt_pipeline = _Fake(cities_to_teryt={})  # type: ignore[assignment]
    pipeline.jst = _Fake(index=jst)  # type: ignore[assignment]
    pipeline.wiki_companies = lambda ctx: list(articles)  # type: ignore[method-assign]
    return pipeline.process(None)  # type: ignore[arg-type]


def article(title, krs, *shareholders, name=None, categories=()):
    return Wikipedia(
        name=name or title,
        content_score=1,
        krs=krs,
        title=title,
        source=f"https://pl.wikipedia.org/wiki/{title.replace(' ', '_')}",
        shareholders=list(shareholders),
        categories=list(categories),
    )


def row(df: pd.DataFrame, krs: str) -> dict:
    return df[df["krs"] == krs].iloc[0].to_dict()


def owners(company: dict) -> list[tuple]:
    """Whom an output row names an owner, off which source, with what stake."""
    return [
        (owner["krs"] or owner["teryt"], owner["source"], owner["share"])
        for owner in company["parents"]
    ]


def test_the_merge_writes_the_companies_in_the_same_order_every_run():
    """Two runs on the same data write the same file, so a diff shows a change.

    The KRS numbers are gathered in a set, which iterates differently every run.
    """
    df = merge(
        *(KrsCompany(krs=krs) for krs in ["0000300000", "0000100000", "0000200000"])
    )

    assert df["krs"].tolist() == ["0000100000", "0000200000", "0000300000"]


@pytest.mark.parametrize("name", ["ZAKSA", "EKSTRAKLASA", "EUROREGION NYSA"])
def test_the_merge_does_not_cut_sa_off_a_name_that_ends_in_it(name):
    """The suffix list this replaced matched "SA" without a word boundary, so
    the site called the volleyball club ZAKSA "ZAK"."""
    df = merge(KrsCompany(krs="0000195237", name=name))

    assert row(df, "0000195237")["name"] == name


def test_a_name_from_an_article_loses_its_form_too():
    # A company the register gave no name is named by its article, which
    # writes the form the way the register never does.
    df = merge(
        KrsCompany(krs=ENERGA),
        articles=[article("Energa", ENERGA, name="Energa S.A.")],
    )

    assert row(df, ENERGA)["name"] == "Energa"


def test_a_company_takes_the_address_and_categories_of_its_own_article():
    df = merge(
        KrsCompany(krs=ENERGA, name="ENERGA SPÓŁKA AKCYJNA"),
        articles=[
            article(
                "Energa",
                ENERGA,
                name="Energa SA",
                categories=["Przedsiębiorstwa energetyczne w Polsce", "Orlen"],
            )
        ],
    )

    energa = row(df, ENERGA)
    assert energa["wikipedia"] == "https://pl.wikipedia.org/wiki/Energa"
    assert list(energa["wiki_categories"]) == [
        "Przedsiębiorstwa energetyczne w Polsce",
        "Orlen",
    ]


def test_an_article_naming_the_company_otherwise_is_not_its_own():
    """A KRS number in an infobox is not always the company's own article.

    Elektrocieplownia Bialystok's gives the number of Enea Cieplo, which runs
    the plant.
    """
    df = merge(
        KrsCompany(krs="0000121456", name="ENEA CIEPŁO"),
        articles=[article("Elektrociepłownia Białystok", "0000121456")],
    )

    operator = row(df, "0000121456")
    assert operator["wikipedia"] is None
    assert list(operator["wiki_categories"]) == []


def test_of_two_articles_giving_one_number_the_company_s_own_wins():
    """A power station's article gives its operator's KRS number."""
    df = merge(
        KrsCompany(krs="0000032334", name="PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA"),
        articles=[
            article("Elektrownia Bełchatów", "0000032334"),
            article("PGE Górnictwo i Energetyka Konwencjonalna", "0000032334"),
        ],
    )

    assert row(df, "0000032334")["wikipedia"].endswith(
        "PGE_Górnictwo_i_Energetyka_Konwencjonalna"
    )


@pytest.mark.parametrize("reverse", [False, True])
def test_of_two_articles_that_agree_the_one_whose_title_does_wins(reverse):
    """The power station's infobox names its operator, word for word."""
    articles = [
        article(
            "Elektrownia Bełchatów",
            "0000032334",
            name="PGE Górnictwo i Energetyka Konwencjonalna S.A. Oddział Elektrownia"
            " Bełchatów",
        ),
        article("PGE Górnictwo i Energetyka Konwencjonalna", "0000032334"),
    ]
    df = merge(
        KrsCompany(krs="0000032334", name="PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA"),
        articles=articles[::-1] if reverse else articles,
    )

    assert row(df, "0000032334")["wikipedia"].endswith(
        "PGE_Górnictwo_i_Energetyka_Konwencjonalna"
    )


@pytest.mark.parametrize("reverse", [False, True])
def test_a_tie_goes_the_same_way_whatever_order_the_articles_come_in(reverse):
    articles = [
        article("Śląsk Wrocław (piłka nożna kobiet)", "0000070008"),
        article("Śląsk Wrocław (piłka nożna)", "0000070008"),
    ]
    df = merge(
        KrsCompany(krs="0000070008", name='WROCŁAWSKI KLUB SPORTOWY "ŚLĄSK WROCŁAW"'),
        articles=articles[::-1] if reverse else articles,
    )

    assert row(df, "0000070008")["wikipedia"].endswith("Śląsk_Wrocław_(piłka_nożna)")


def test_the_owners_come_from_the_first_of_its_articles_to_list_any():
    """COIG's article lists none; the one under its old name does."""
    df = merge(
        KrsCompany(krs="0000092497", name="COIG"),
        articles=[
            article(
                "Centralny Ośrodek Informatyki Górnictwa",
                "0000092497",
                WikiShareholder("WASKO SA", None, 85.0, krs=WASKO),
                name="COIG S.A.",
            ),
            article("COIG", "0000092497", name="COIG S.A."),
        ],
    )

    coig = row(df, "0000092497")
    assert coig["wikipedia"].endswith("/COIG")
    assert owners(coig) == [(WASKO, "wiki", 85.0)]


def test_a_name_inside_the_longer_one_agrees():
    df = merge(
        KrsCompany(
            krs="0000065348",
            name='PRZEDSIĘBIORSTWO PRZEŁADUNKU PALIW PŁYNNYCH "NAFTOPORT"',
        ),
        articles=[article("Naftoport", "65348")],
    )

    assert row(df, "0000065348")["wikipedia"].endswith("/Naftoport")


def test_the_article_owners_stand_in_only_where_the_register_names_none():
    """The register is current where it speaks; the article may not be.

    An SA's shareholders are in the register only when there is one, so
    Energa's 90.92% PKN Orlen is nowhere but the article.
    """
    listed = article(
        "Energa",
        ENERGA,
        WikiShareholder(
            "PKN ORLEN S.A.", "Polski Koncern Naftowy Orlen", 90.92, krs=ORLEN
        ),
        WikiShareholder("mniejszościowi akcjonariusze", None, 9.08),
    )
    register_owner = Owner(krs="0000059307", teryt=None)

    silent = row(
        merge(KrsCompany(krs=ENERGA, name="ENERGA"), articles=[listed]), ENERGA
    )
    speaking = row(
        merge(
            KrsCompany(krs=ENERGA, name="ENERGA", parents=[register_owner]),
            articles=[listed],
        ),
        ENERGA,
    )

    assert owners(silent) == [(ORLEN, "wiki", 90.92)]
    assert owners(speaking) == [("0000059307", None, None)]


def test_the_article_owners_become_the_register_s_kinds_of_owner():
    """A gmina written out in words is found in the TERYT register by name.

    Pomorska Kolej Metropolitalna lists its owners as "94,17% - Urzad
    Marszalkowski Wojewodztwa Pomorskiego" and "5,83% - Gmina Miasta Gdanska",
    neither of them linked: the office is rewritten to the wojewodztwo it
    serves, and the gmina is resolved like a register entry.
    """
    jst = JstIndex(
        [
            Unit("22", "POMORSKIE", "wojewodztwo", None, "22"),
            Unit("2261011", "Gdańsk", "gmina", "1", "22"),
        ]
    )
    df = merge(
        KrsCompany(krs=PKM, name="POMORSKA KOLEJ METROPOLITALNA", teryt_code="2261"),
        articles=[
            article(
                "Pomorska Kolej Metropolitalna",
                PKM,
                WikiShareholder(
                    "Urząd Marszałkowski Województwa Pomorskiego", share=94.17
                ),
                WikiShareholder("Gmina Miasta Gdańska", share=5.83),
                WikiShareholder("Skarb Państwa", skarb_panstwa=True),
                WikiShareholder("Miasto Gdańsk", "Gdańsk", teryt="2261011"),
            )
        ],
        jst=jst,
    )

    # Gdansk once: the article lists it twice, in words and as a link.
    assert owners(row(df, PKM)) == [
        ("22", "wiki", 94.17),
        ("2261011", "wiki", 5.83),
        (SKARB_PANSTWA, "wiki", None),
    ]


def test_nobody_the_site_has_a_node_for_is_no_owner():
    """People, funds and foreign treasuries stay names.

    `JstIndex` reads any name starting "Skarb Panstwa" as the Treasury, and
    plwiki writes Estonia's as "skarb panstwa Estonii" - which is why the
    Treasury is only ever taken from `ProcessWiki`'s stricter reading.
    """
    jst = JstIndex([Unit("2261011", "Gdańsk", "gmina", "1", "22")])
    df = merge(
        KrsCompany(krs="0000000001", name="EESTI ENERGIA"),
        articles=[
            article(
                "Eesti Energia",
                "0000000001",
                WikiShareholder("skarb państwa Estonii"),
                WikiShareholder(
                    "Zygmunt Modelorz-Żetak", "Zygmunt Modelorz-Żetak", 65.96
                ),
                WikiShareholder("Nationale-Nederlanden OFE", None, 5.4),
            )
        ],
        jst=jst,
    )

    assert list(row(df, "0000000001")["parents"]) == []


def test_a_company_does_not_own_itself():
    df = merge(
        KrsCompany(krs="0000069910", name="EUROPOL GAZ"),
        articles=[
            article(
                "System Gazociągów Tranzytowych „EuRoPol Gaz”",
                "0000069910",
                WikiShareholder("Orlen", "Orlen", 48.0, krs=ORLEN),
                WikiShareholder("EuRoPol Gaz", None, 52.0, krs="0000069910"),
                name="EuRoPol Gaz",
            )
        ],
    )

    assert [p["krs"] for p in row(df, "0000069910")["parents"]] == [ORLEN]


def test_a_company_only_wikipedia_knows_is_not_added():
    """An article lends to a company the register has, and never adds one.

    One known only from an article has no codes and no form, and its payload
    would write an empty category list over whatever the site holds.
    """
    df = merge(
        KrsCompany(krs=ENERGA, name="ENERGA"),
        articles=[article("Energa", ENERGA), article("Orlen", ORLEN)],
    )

    assert df["krs"].tolist() == [ENERGA]


def test_a_public_owner_only_the_article_names_makes_the_company_public():
    """Any stake will do: Szymon's call on 2026-10-07, and the register's rule.

    PKP Cargo's article gives PKP S.A. 33%; that of Katowicki Holding Węglowy,
    struck off since, names the Treasury.
    """
    pkp = KrsCompany(krs="0000019193", name="POLSKIE KOLEJE PAŃSTWOWE", is_public=True)
    df = merge(
        pkp,
        KrsCompany(krs="0000027702", name="PKP CARGO"),
        KrsCompany(krs="0000046994", name="KATOWICKI HOLDING WĘGLOWY"),
        KrsCompany(krs="0000047612", name="ŚLĄSKIE CENTRUM LOGISTYKI"),
        articles=[
            article(
                "PKP Cargo",
                "0000027702",
                WikiShareholder(
                    "PKP S.A.", "Polskie Koleje Państwowe", 33.0, krs="0000019193"
                ),
                WikiShareholder("podmioty prywatne", None, 67.0),
            ),
            article(
                "Katowicki Holding Węglowy",
                "0000046994",
                WikiShareholder("Skarb Państwa", skarb_panstwa=True),
            ),
            article(
                "Śląskie Centrum Logistyki",
                "0000047612",
                WikiShareholder("Miasto Gliwice", "Gliwice", teryt="2466011"),
            ),
        ],
        struck_off=["0000046994"],
    )

    assert row(df, "0000027702")["is_public"]
    assert row(df, "0000046994")["is_public"]
    assert row(df, "0000047612")["is_public"]


def test_the_treasury_an_article_names_is_left_out_where_the_list_has_no_share():
    """COIG's article gives the Treasury 15%, and Prokuratoria's list of the
    spółki the Treasury holds a share in does not name COIG. Novum is COIG's."""
    df = merge(
        KrsCompany(krs=COIG, name="COIG", form=SA),
        KrsCompany(
            krs="0000368094", name="NOVUM", form=SA, parents=[Owner(COIG, None)]
        ),
        articles=[
            article(
                "COIG",
                COIG,
                WikiShareholder("WASKO SA", None, 85.0, krs=WASKO),
                WikiShareholder("Skarb Państwa", None, 15.0, skarb_panstwa=True),
            )
        ],
    )

    assert [p["krs"] for p in row(df, COIG)["parents"]] == [WASKO]
    assert not row(df, COIG)["is_public"]
    assert not row(df, "0000368094")["is_public"]


@pytest.mark.parametrize(
    "krs, name, form, share, struck",
    [
        ("0000489456", "POLSKA GRUPA ZBROJENIOWA", SA, "71.37", False),
        ("0000057506", "KOMPANIA WĘGLOWA", SA, None, True),
        ("0000111050", "POLSKA ŻEGLUGA MORSKA", STATE_ENTERPRISE, None, False),
        # No odpis says what it is.
        ("0000002000", "FIRMA", None, None, False),
    ],
)
def test_the_treasury_an_article_names_stays_where_the_list_has_it_or_cannot_say(
    krs, name, form, share, struck
):
    df = merge(
        KrsCompany(krs=krs, name=name, form=form, treasury_share=share),
        articles=[
            article(name, krs, WikiShareholder("Skarb Państwa", skarb_panstwa=True))
        ],
        struck_off=[krs] if struck else [],
    )

    assert [p["teryt"] for p in row(df, krs)["parents"]] == [SKARB_PANSTWA]
    assert row(df, krs)["is_public"]


def test_the_treasury_an_article_names_stays_on_a_company_the_register_left_out():
    """Radwar is on our own list of companies, with no register entry read."""
    radwar = "0000058864"
    df = merge(
        articles=[
            article(
                "Radwar", radwar, WikiShareholder("Skarb Państwa", skarb_panstwa=True)
            )
        ],
        hardcoded=[radwar],
    )

    assert [p["teryt"] for p in row(df, radwar)["parents"]] == [SKARB_PANSTWA]


def test_an_article_naming_only_private_owners_changes_nothing():
    df = merge(
        KrsCompany(krs="0000002000", name="FIRMA"),
        KrsCompany(krs="0000001000", name="WŁAŚCICIEL"),
        articles=[
            article(
                "Firma",
                "0000002000",
                WikiShareholder("Właściciel", "Właściciel", 100.0, krs="0000001000"),
                WikiShareholder("Zygmunt Modelorz-Żetak", "Zygmunt Modelorz-Żetak"),
            )
        ],
    )

    assert not row(df, "0000002000")["is_public"]


def test_a_company_an_article_makes_public_makes_what_it_owns_public():
    """Down the register's edges as well as the articles'.

    CompaniesKRS walked the register's edges from its own public companies
    only, so Polimex Mostostal's subsidiaries were left private with it.
    """
    polimex = KrsCompany(
        krs="0000022460", name="POLIMEX MOSTOSTAL", children=["0000000003"]
    )
    df = merge(
        KrsCompany(krs="0000012483", name="ENEA", is_public=True),
        polimex,
        # Owned through its own odpis, and through rejestr.io's list above.
        KrsCompany(
            krs="0000000002",
            name="POLIMEX ENERGETYKA",
            parents=[Owner(krs="0000022460", teryt=None)],
        ),
        KrsCompany(krs="0000000003", name="POLIMEX BUDOWNICTWO"),
        articles=[
            article(
                "Polimex Mostostal",
                "0000022460",
                WikiShareholder("ENEA SA", "Enea", krs="0000012483"),
            )
        ],
    )

    assert row(df, "0000022460")["is_public"]
    assert row(df, "0000000002")["is_public"]
    assert row(df, "0000000003")["is_public"]


def test_an_owner_another_article_made_public_counts():
    """Whichever order the two come in."""
    df = merge(
        KrsCompany(krs="0000000010", name="SPÓŁKA CÓRKA"),
        KrsCompany(krs="0000000020", name="SPÓŁKA MATKA"),
        articles=[
            article(
                "Spółka córka",
                "0000000010",
                WikiShareholder("Spółka matka", "Spółka matka", krs="0000000020"),
            ),
            article(
                "Spółka matka",
                "0000000020",
                WikiShareholder("Skarb Państwa", skarb_panstwa=True),
            ),
        ],
    )

    assert row(df, "0000000020")["is_public"]
    assert row(df, "0000000010")["is_public"]


def on_the_list(
    krs: str, share: str, *parents: Owner, body=SKARB_PANSTWA
) -> KrsCompany:
    """A company Prokuratoria's list gives the Treasury `share` in."""
    return KrsCompany(
        krs=krs,
        name="FIRMA",
        is_public=True,
        parents=list(parents),
        treasury_share=share,
        treasury_owners=[Owner(None, body, share=percent(share))],
    )


@pytest.mark.parametrize(
    ("company", "expected"),
    [
        # PKO BP: an S.A. with many shareholders, so the register names none.
        (on_the_list("0000026438", "29.43"), [(SKARB_PANSTWA, None, 29.43)]),
        # Stadnina Koni Janów Podlaski: KOWR holds the Treasury's shares.
        (on_the_list("0000109401", "100", body=KOWR), [(KOWR, None, 100.0)]),
        # Polcargo: the register names the owner over 10% and not the Treasury.
        (
            on_the_list("0000185947", "9.09", Owner("0000001000", None, share=90.91)),
            [("0000001000", None, 90.91), (SKARB_PANSTWA, None, 9.09)],
        ),
        # The register's own figure is the newer one.
        (
            on_the_list("0000000001", "40", Owner(None, SKARB_PANSTWA, share=45.5)),
            [(SKARB_PANSTWA, None, 45.5)],
        ),
        (
            on_the_list("0000000001", "40", Owner(None, SKARB_PANSTWA)),
            [(SKARB_PANSTWA, None, 40.0)],
        ),
        # "SKARB PAŃSTWA, KTÓREGO PRAWA WYKONUJE KRAJOWY ZASÓB NIERUCHOMOŚCI".
        (
            on_the_list("0000000001", "2.85", Owner(None, SKARB_PANSTWA), body=KZN),
            [(SKARB_PANSTWA, None, 2.85)],
        ),
        # A share the list does not give in figures.
        (on_the_list("0000000001", "b.d."), [(SKARB_PANSTWA, None, None)]),
    ],
)
def test_the_treasury_is_an_owner_of_every_company_on_its_list(company, expected):
    assert owners(row(merge(company), company.krs)) == expected


def test_two_holders_on_the_list_are_two_owners():
    """PPZ Trzemeszno: KOWR's row and the Treasury's own."""
    company = on_the_list("0000066285", "1.503", Owner("0000001000", None, share=98.0))
    company.treasury_owners = [
        Owner(None, KOWR, share=0.44),
        Owner(None, SKARB_PANSTWA, share=1.503),
    ]
    named = dataclasses.replace(company, krs="0000000002")
    named.parents = [Owner(None, SKARB_PANSTWA)]

    df = merge(company, named)

    assert owners(row(df, "0000066285")) == [
        ("0000001000", None, 98.0),
        (KOWR, None, 0.44),
        (SKARB_PANSTWA, None, 1.503),
    ]
    assert owners(row(df, "0000000002")) == [
        (SKARB_PANSTWA, None, 1.503),
        (KOWR, None, 0.44),
    ]


def test_a_struck_off_company_that_names_an_owner_keeps_to_it():
    """The first PGG was five companies', and its NIP is now the Treasury's."""
    first, second = "0000544386", "0000709363"
    enterprise = "0000028800"
    df = merge(
        on_the_list(first, "100", Owner("0000001000", None)),
        on_the_list(second, "100"),
        on_the_list(enterprise, "100"),
        struck_off={first, enterprise},
    )

    assert owners(row(df, first)) == [("0000001000", None, None)]
    assert owners(row(df, second)) == [(SKARB_PANSTWA, None, 100.0)]
    assert owners(row(df, enterprise)) == [(SKARB_PANSTWA, None, 100.0)]


def test_the_list_s_figure_replaces_an_article_s():
    df = merge(
        on_the_list("0000000001", "60"),
        articles=[
            article(
                "Firma",
                "0000000001",
                WikiShareholder("Skarb Państwa", None, 51.0, skarb_panstwa=True),
            )
        ],
    )

    assert owners(row(df, "0000000001")) == [(SKARB_PANSTWA, "wiki", 60.0)]


def test_two_companies_owning_each_other_do_not_hide_the_treasury():
    """GLS TRAVEL and C.M.F.: each is the other's only owner in the register."""
    gls, cmf = "0000229253", "0000096277"
    df = merge(
        on_the_list(gls, "15.6", Owner(cmf, None)),
        KrsCompany(krs=cmf, name="C.M.F.", is_public=True, parents=[Owner(gls, None)]),
    )

    assert owners(row(df, gls)) == [
        (cmf, None, None),
        (SKARB_PANSTWA, None, 15.6),
    ]


def test_a_company_the_list_does_not_name_gets_no_owner_from_it():
    df = merge(KrsCompany(krs="0000000001", name="FIRMA", is_public=True))

    assert owners(row(df, "0000000001")) == []


def test_a_former_owner_goes_through_only_where_the_company_stays_private():
    """An article can name a public owner the register does not."""
    orlen = KrsCompany(krs=ORLEN, name="ORLEN", is_public=True)
    left = [Owner(None, SKARB_PANSTWA, until="2012-01-09")]
    sold, bought_back = (
        KrsCompany(krs=krs, name=name, former_parents=list(left))
        for krs, name in ((ENERGA, "SPRZEDANA"), (PKM, "ODKUPIONA"))
    )
    df = merge(
        orlen,
        sold,
        bought_back,
        articles=[
            article("Odkupiona", PKM, WikiShareholder("Orlen", "Orlen", krs=ORLEN))
        ],
    )

    [former] = row(df, ENERGA)["former_parents"]
    assert (former["teryt"], former["until"]) == (SKARB_PANSTWA, "2012-01-09")
    assert not row(df, ENERGA)["is_public"]
    assert row(df, PKM)["is_public"]
    assert list(row(df, PKM)["former_parents"]) == []
