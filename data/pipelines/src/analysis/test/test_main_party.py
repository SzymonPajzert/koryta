"""Which of a person's parties the site counts them under."""

from analysis.payloads.person import main_party
from entities.composite import Election
from scrapers.pkw.elections import OTHER_PARTY

PIS = "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ"
PSL = "KOMITET WYBORCZY POLSKIE STRONNICTWO LUDOWE"
KO = "KOALICYJNY KOMITET WYBORCZY KOALICJA OBYWATELSKA"
SLD = "KOMITET WYBORCZY SOJUSZ LEWICY DEMOKRATYCZNEJ"
NOWA_LEWICA = "KOMITET WYBORCZY NOWA LEWICA"
TRZECIA_DROGA = "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI"
KWW = "KOMITET WYBORCZY WYBORCÓW WSPÓLNY KALISZ"


def run(year: str, committee: str | None = None, teryt: str = "3206", **fields):
    return Election(
        election_type="Samorząd",
        committee=committee,
        election_year=year,
        teryt=teryt,
        **fields,
    )


def test_one_named_party_needs_no_answer_from_here():
    """The site reads it off the list (`mainPartyOf`)."""
    assert main_party([run("2024", PIS)], ["PiS"]) is None
    assert main_party([run("2024", PIS)], ["PiS", OTHER_PARTY]) is None
    assert main_party([run("2024", KWW)], [OTHER_PARTY]) is None
    assert main_party([], []) is None


def test_sld_and_nowa_lewica_are_one_party():
    assert (
        main_party([run("2019", SLD), run("2023", NOWA_LEWICA)], ["Nowa Lewica", "SLD"])
        is None
    )


def test_the_newest_list_decides():
    assert (
        main_party([run("2014", PIS), run("2018", PIS), run("2024", KO)], ["PO", "PiS"])
        == "PO"
    )


def test_a_declared_membership_comes_before_the_list():
    """A Nowa Lewica member on a KO list of 2024 is the member."""
    elections = [
        run("2024", KO, member_parties=["Nowa Lewica"]),
        run("2018", SLD),
    ]
    assert main_party(elections, ["Nowa Lewica", "PO", "SLD"]) == "Nowa Lewica"


def test_a_voters_committee_says_nothing_and_an_older_run_decides():
    elections = [run("2024", KWW), run("2018", PSL), run("2010", PIS)]
    assert main_party(elections, ["PSL", "PiS", OTHER_PARTY]) == "PSL"


def test_a_joint_list_narrows_the_choice_to_its_parties():
    """Józef Pilch: Trzecia Droga in 2024 after PiS lists. PiS is not one of
    the joint list's parties, so it cannot decide between them."""
    elections = [run("2024", TRZECIA_DROGA), run("2014", PIS), run("2007", PIS)]
    assert main_party(elections, ["PSL", "PiS", "Polska 2050"]) is None


def test_an_older_run_decides_between_a_joint_lists_parties():
    elections = [run("2024", TRZECIA_DROGA), run("2018", PSL), run("2010", PIS)]
    assert main_party(elections, ["PSL", "PiS", "Polska 2050"]) == "PSL"


def test_a_declaration_on_a_joint_list_decides():
    elections = [run("2023", TRZECIA_DROGA, member_parties=["Polska 2050"])]
    assert main_party(elections, ["PSL", "Polska 2050"]) == "Polska 2050"


def test_a_joint_list_alone_is_left_to_a_person():
    assert main_party([run("2024", TRZECIA_DROGA)], ["PSL", "Polska 2050"]) is None


def test_two_lists_in_one_year_are_left_to_a_person():
    elections = [run("2024", PIS, teryt="32"), run("2024", KO, teryt="3206")]
    assert main_party(elections, ["PO", "PiS"]) is None


def test_a_backing_decides_where_no_list_or_membership_does():
    elections = [
        run("2024", KWW, backing_parties=["PiS"]),
        run("2024", TRZECIA_DROGA, teryt="32"),
    ]
    assert main_party(elections, ["PSL", "PiS", "Polska 2050"]) is None
    assert main_party([run("2024", KWW, backing_parties=["PO"])], ["PO", "PiS"]) == "PO"


def test_a_run_in_two_places_at_once_says_nothing():
    """One of the two is a namesake's, and nothing says which."""
    elections = [
        run("2024", KO, teryt="1208"),
        run("2024", KWW, teryt="3206"),
        run("2018", PIS, teryt="3206"),
    ]
    assert main_party(elections, ["PO", "PiS"]) == "PiS"
