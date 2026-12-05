"""`parliament_pages`: drafts for the sitting MPs and senators with no page."""

from scripts import parliament_pages as script

#: A senators' list as senat.gov.pl lays it out: a photo link and a name link
#: per senator, and „mandat wygasł” after the name of one who left.
SENATE_LIST = """
<div><a href="/sklad/senatorowie/senator,901,11,jan-testowy.html"><img src="x.jpg"></a>
<a href="/sklad/senatorowie/senator,901,11,jan-testowy.html">Jan Testowy</a></div>
<div><a href="/sklad/senatorowie/senator,902,11,anna-probna.html"><img src="y.jpg"></a>
<a href="/sklad/senatorowie/senator,902,11,anna-probna.html">Anna Próbna</a>
<span>mandat wygasł</span> <span>17.11.2024 r.</span></div>
<div><a href="/sklad/senatorowie/senator,903,11,ewa-zmyslona.html">Ewa Zmyślona</a>
<a href="/sklad/senatorowie/senator,903,11,ewa-zmyslona.html"><img src="z.jpg">
</a></div>
<div><a href="/sklad/senatorowie/senator,904,11,piotr-dawny.html">Piotr Dawny</a>
<span>zmarł</span> <span>24.08.2026 r.</span></div>
"""

PROFILE = """
<h1>Ewa Zmyślona</h1>
<div>Okręg wyborczy nr 41</div><div>Komitet Wyborczy Prawo i Sprawiedliwość</div>
<div>Kadencje: XI</div>
<p>Senator XI kadencji.</p><p>Urodziła się 3 marca 1971 r. w Łodzi.</p>
"""


def member(**fields) -> script.Member:
    base = {
        "chamber": "Sejm",
        "roster_id": "7",
        "first": "Jan",
        "last": "Testowy",
        "birth_date": "1970-05-01",
        "profile": "https://example.org/7",
        "voivodeship": "14",
    }
    return script.Member(**{**base, **fields})


def test_polish_date_reads_the_genitive_month():
    assert script.polish_date("Urodził się 8 grudnia 1979 r. w Rawie") == "1979-12-08"
    assert script.polish_date("3 marca 1971") == "1971-03-03"
    assert script.polish_date("w roku 1979") is None


def test_senate_roster_keeps_the_sitting_and_skips_the_photo_links():
    roster = script.senate_roster(SENATE_LIST)
    assert [(sid, name) for sid, name, _ in roster] == [
        ("901", "Jan Testowy"),
        ("903", "Ewa Zmyślona"),
    ]


def test_senator_profile():
    assert script.senator_profile(PROFILE) == {
        "birth_date": "1971-03-03",
        "full_name": None,
        "district": "41",
        "committee": "Komitet Wyborczy Prawo i Sprawiedliwość",
    }


def test_senator_profile_with_the_name_before_the_birth():
    profile = script.senator_profile(
        "<p>Senator XI kadencji.</p><p>Jan Adam Testowy urodził się 28 marca "
        "1972 r. w Warszawie.</p>"
    )
    assert (profile["full_name"], profile["birth_date"]) == (
        "Jan Adam Testowy",
        "1972-03-28",
    )


def test_match_pkw_tries_the_parts_of_a_double_surname():
    pkw = {
        ("Sejm", "jan", "nowy"): [
            {"middle_name": "Piotr", "teryt_candidacy": "14", "party": "A"},
            {"middle_name": "Adam", "teryt_candidacy": "14", "party": "B"},
        ]
    }
    m = member(last="Testowy-Nowy", second="Adam")
    assert script.match_pkw(m, pkw)["party"] == "B"


def fake_api(
    links: list[str],
    items: dict[str, str],
    dates: dict[str, str],
    found: list[str] | None = None,
):
    """`get` answering the calls `match_wikipedia` makes; `found` is what a
    search finds."""

    def get(url: str, params: dict) -> dict:
        if params.get("prop") == "links":
            return {"query": {"pages": [{"links": [{"title": t} for t in links]}]}}
        if params.get("list") == "search":
            return {"query": {"search": [{"title": t} for t in found or []]}}
        if params.get("prop") == "pageprops":
            titles = params["titles"].split("|")
            pages = [
                {"title": t, "pageprops": {"wikibase_item": items[t]}}
                for t in titles
                if t in items
            ]
            return {"query": {"pages": pages}}
        entities = {
            q: {
                "claims": {
                    "P569": [
                        {
                            "mainsnak": {
                                "datavalue": {
                                    "value": {
                                        "time": f"+{dates[q]}T00:00:00Z",
                                        "precision": 11,
                                    }
                                }
                            }
                        }
                    ]
                }
            }
            for q in params["ids"].split("|")
            if q in dates
        }
        return {"entities": entities}

    return get


def test_wikipedia_by_the_birth_date():
    m = member()
    get = fake_api(
        ["Jan Testowy (polityk)", "Jan Testowy (aktor)"],
        {"Jan Testowy (polityk)": "Q1", "Jan Testowy (aktor)": "Q2"},
        {"Q1": "1970-05-01", "Q2": "1980-01-01"},
    )
    script.match_wikipedia([m], get)
    assert m.wikipedia == "https://pl.wikipedia.org/wiki/Jan_Testowy_(polityk)"
    assert m.notes == []


def test_wikipedia_by_the_chamber_list_when_wikidata_has_a_typo():
    m = member()
    get = fake_api(["Jan Testowy"], {"Jan Testowy": "Q1"}, {"Q1": "1970-01-05"})
    script.match_wikipedia([m], get)
    assert m.wikipedia == "https://pl.wikipedia.org/wiki/Jan_Testowy"
    assert m.birth_date == "1970-05-01"
    assert m.notes == ["Wikidata: ur. 1970-01-05"]


def test_no_wikipedia_when_the_list_links_two_namesakes_of_other_dates():
    m = member()
    get = fake_api(
        ["Jan Testowy (poseł)", "Jan Testowy (senator)"],
        {"Jan Testowy (poseł)": "Q1", "Jan Testowy (senator)": "Q2"},
        {"Q1": "1960-01-01", "Q2": "1961-01-01"},
    )
    script.match_wikipedia([m], get)
    assert m.wikipedia is None


def test_sejm_members_are_the_active_ones():
    members = script.sejm_members(
        [
            {
                "id": 7,
                "firstName": "Jan",
                "secondName": "Maria",
                "lastName": "Testowy",
                "birthDate": "1970-05-01",
                "active": True,
                "districtNum": 19,
                "districtName": "Warszawa",
                "voivodeship": "mazowieckie",
                "club": "KO",
            },
            {
                "id": 8,
                "firstName": "Adam",
                "lastName": "Odszedł",
                "birthDate": "1960-01-01",
                "active": False,
            },
        ]
    )
    assert [m.name for m in members] == ["Jan Maria Testowy"]
    assert members[0].voivodeship == "14"
    assert members[0].profile.endswith("id=007&type=A")


def test_name_key_skips_middle_names_and_disambiguators():
    assert script.name_key("Jan Maria Testowy") == ("jan", "testowy")
    assert script.name_key("Jan Testowy (polityk)") == ("jan", "testowy")
    assert script.name_key("Łukasz Żółć-Nowy") == ("lukasz", "zolc-nowy")


def test_match_pkw_narrows_by_voivodeship_and_prefers_the_win():
    pkw = {
        ("Sejm", "jan", "testowy"): [
            {"teryt_candidacy": "02", "candidacy_success": "TRUE"},
            {"teryt_candidacy": "14", "candidacy_success": "FALSE", "party": "A"},
            {"teryt_candidacy": "14", "candidacy_success": "TRUE", "party": "B"},
        ]
    }
    assert script.match_pkw(member(), pkw)["party"] == "B"
    assert script.match_pkw(member(first="Ewa"), pkw) is None


def test_parties_prefer_the_declared_membership():
    row = {
        "party": "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ",
        "party_member": "członek partii politycznej: Polskie Stronnictwo Ludowe",
    }
    assert script.page_parties(row, None) == ["PSL"]


def test_a_joint_list_gives_no_party_to_a_non_member():
    joint = (
        "KOALICYJNY KOMITET WYBORCZY TRZECIA DROGA POLSKA 2050 SZYMONA HOŁOWNI"
        " - POLSKIE STRONNICTWO LUDOWE"
    )
    assert (
        script.page_parties(
            {"party": joint, "party_member": "nie należy do partii politycznej"}, None
        )
        == []
    )
    assert script.page_parties(
        {"party": "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ"}, None
    ) == ["PiS"]


def test_classify_finds_the_page_by_name_and_birth_date():
    people = {
        ("jan", "testowy"): [
            {
                "id": "a",
                "birthDate": "1970-05-01",
                "wikipedia": None,
                "published": True,
            },
            {
                "id": "b",
                "birthDate": "1950-01-01",
                "wikipedia": None,
                "published": False,
            },
        ]
    }
    m = member()
    script.classify(m, people)
    assert (m.status, [p["id"] for p in m.pages]) == ("ma stronę", ["a"])


def test_classify_holds_a_name_with_an_undated_page():
    m = member()
    script.classify(
        m,
        {
            ("jan", "testowy"): [
                {"id": "c", "birthDate": None, "wikipedia": None, "published": False}
            ]
        },
    )
    assert m.status.startswith("do sprawdzenia")


def test_classify_sends_a_namesake_born_another_day():
    m = member()
    script.classify(
        m,
        {
            ("jan", "testowy"): [
                {
                    "id": "b",
                    "birthDate": "1950-01-01",
                    "wikipedia": None,
                    "published": False,
                }
            ]
        },
    )
    assert m.status == "nowa strona"


def test_payload_is_a_draft_with_the_2023_run():
    m = member(
        district="19",
        district_name="Warszawa",
        wikipedia="https://pl.wikipedia.org/wiki/Jan_Testowy",
    )
    m.pkw = {
        "party": "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ",
        "party_member": "członek partii politycznej: Prawo i Sprawiedliwość",
        "candidacy_success": "TRUE",
        "teryt_candidacy": "14",
    }
    out = script.payload(m)
    assert "autoapprove" not in out
    assert out["name"] == "Jan Testowy"
    assert out["parties"] == ["PiS"]
    assert out["content"] == "Mandat poselski X kadencji z okręgu nr 19 (Warszawa)."
    assert out["companies"] == []
    assert out["elections"] == [
        {
            "election_type": "Sejm",
            "election_year": "2023",
            "teryt": "14",
            "committee": "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ",
            "party": "PiS",
            "party_from_committee": True,
            "party_member": "członek partii politycznej: Prawo i Sprawiedliwość",
            "member_parties": ["PiS"],
            "elected": True,
        }
    ]


def test_a_replacement_mp_carries_the_run_without_elected():
    m = member()
    m.pkw = {
        "party": "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ",
        "candidacy_success": "FALSE",
        "teryt_candidacy": "14",
    }
    assert "elected" not in script.payload(m)["elections"][0]


def test_wikipedia_by_a_search_for_the_name_and_office_in_the_same_year():
    m = member(chamber="Senat")
    get = fake_api(
        [],
        {"Jan Testowy (ur. 1970)": "Q1", "Jan Testowy (aktor)": "Q2"},
        {"Q1": "1970-05-03", "Q2": "1981-01-01"},
        found=["Jan Testowy (ur. 1970)", "Jan Testowy (aktor)", "Inny Człowiek"],
    )
    script.match_wikipedia([m], get)
    assert m.wikipedia == "https://pl.wikipedia.org/wiki/Jan_Testowy_(ur._1970)"
    assert m.notes == ["Wikidata: ur. 1970-05-03"]
