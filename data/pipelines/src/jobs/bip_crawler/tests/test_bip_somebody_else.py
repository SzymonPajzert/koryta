"""A file goes to the person its label, its own name or its heading names, and
to nobody else. The shapes are of pages the crawl read in autumn 2026, the
people made up."""

from __future__ import annotations

import pytest

from jobs.bip_crawler.people import first_names_of
from scrapers.bip.people import Seeker, candidates, person_named, stem
from scrapers.common.links import LinkContext
from scrapers.stores import PersonRow

#: First names as `PeopleSearch.first_names` holds them: every candidacy's.
NAMES = frozenset(
    stem(n, min_a=4)
    for n in """Adam Agnieszka Andrzej Anna Beata Dariusz Ewa Jan Jerzy Joanna
    Kamila Krzysztof Magdalena Marcin Marek Maria Michał Monika Paweł Piotr
    Sylwester Tomasz Wioletta Wojciech Zofia""".split()
)
PAGE = "https://bip.x.pl/oswiadczenia-majatkowe-2025"
TITLE = "Oświadczenia majątkowe"


def credited(
    name: str,
    anchor: str = "Pobierz",
    path: str = "/api/files/1",
    *,
    row: str = "",
    heading: str = "",
    title: str = TITLE,
    middle: str = "",
) -> str:
    """Whose the link is: "theirs", by surname alone "surname", somebody
    else's "", nobody's in particular "anybody"."""
    first, last = name.split(" ", 1)
    link = LinkContext(f"https://bip.x.pl{path}", anchor, row, heading)
    seeker = Seeker.of("s", first, last, middle)
    found = candidates(PAGE, title, [link], [seeker], first_names=NAMES)
    if not found:
        return ""
    (c,) = found
    return "anybody" if not c.key else "theirs" if c.first_name else "surname"


def test_a_label_naming_somebody_in_full_outweighs_the_address():
    # The file of a "Paweł Kowalicki" called ...pawelkowalik.pdf went to a Kowalik.
    path = "/files/file_add/download/1239_2020pawelkowalik.pdf"
    assert credited("Adam Kowalik", "Paweł Kowalicki", path) == ""
    assert credited("Paweł Kowalicki", "Paweł Kowalicki", path) == "theirs"
    # The same address alone names a Paweł, no Adam.
    assert credited("Adam Kowalik", "Pobierz", path) == "anybody"
    assert credited("Paweł Kowalik", "Pobierz", path) == "theirs"


def test_a_first_name_outweighs_an_initial():
    for label, heading in (("Michał Lisek", ""), ("za 2024", "Radny Michał Lisek")):
        for path in ("/files/m.-lisek.pdf", "/upload/plik,2025,lisek_m.pdf"):
            assert credited("Marcin Lisek", label, path, heading=heading) == ""
            assert credited("Michał Lisek", label, path, heading=heading) != ""
    # With nothing else to go by the initial is theirs.
    assert credited("Marcin Lisek", "za 2024", "/files/m.-lisek.pdf") == "surname"


@pytest.mark.parametrize(
    "file",
    [
        "0nowak_ewa.pdf",  # a digit before a name the folder holds already
        "NowakEwa_2025.pdf",
        "EwaNowak.pdf",
        "nowak-ewa-roczne-2025.pdf",
        "19_05_2025_oswiadczenie_majatkowe_2024_-_ewa_nowak.pdf",
    ],
)
def test_a_files_own_name_is_read_as_a_name(file: str):
    path = f"/upload/pliki/{file}"
    assert credited("Ewa Nowak", path=path) == "theirs"
    # Not another Nowak's, nor a file that names nobody, for anybody to look in,
    assert credited("Jan Nowak", path=path) == ""
    assert credited("Jan Krupa", path=path) == ""
    # whoever the row or the page's title names besides.
    made_by = "Oświadczenie za 2024 r. Informację wytworzył: Jan Krupa"
    assert credited("Jan Krupa", path=path, row=made_by) == ""
    assert credited("Jan Krupa", path=path, title="Jan Krupa - oświadczenia") == ""


def test_a_short_surname_is_found_in_words_run_together():
    assert credited("Ewa Lis", "LisEwa_2025.pdf (1,35 MB)") == "theirs"
    assert credited("Ewa Lis", path="/f/LisE_2025.pdf") == "surname"
    assert credited("Ewa Lis", path="/f/LisA_2025.pdf") == ""


def test_letters_run_into_a_surname_make_another_of_it():
    assert credited("Adam Olszyk", path="/f/Beata_Karolszyk.pdf") == ""
    assert credited("Adam Olszyk", path="/f/karolszyk.pdf") == "anybody"
    for file in ("aolszyk", "omadamolszyk", "zakonczenieolszyk", "ahOlszyk", "olszyka"):
        assert credited("Adam Olszyk", path=f"/f/{file}.pdf") != "anybody", file
    assert credited("Maria Olszyk", path="/f/mariajolantaolszyk.pdf") == "theirs"


def test_a_file_misspelt_or_without_polish_letters_is_still_its_rows():
    row = "16. Jan Grębacz"
    for file in ("Grbacz_Jan1.pdf", "Jan_Gre_bacz.pdf"):
        assert credited("Jan Grębacz", path=f"/f/{file}", row=row) == "theirs"
    row = "Ewa Łukasik"
    assert credited("Ewa Łukasik", path="/f/Ewa_ukasik.pdf", row=row) == "theirs"
    # Encoded twice, a letter is two codes and the name in pieces.
    path = "/resource/1/Gr%25C4%2599bacz+Jan.pdf"
    assert credited("Jan Grębacz", path=path) == "theirs"
    assert credited("Adam Grębacz", path=path) == ""


def test_the_row_or_title_gives_the_first_name_a_run_together_label_lacks():
    row = "rok 2025 - Nowak Jan"
    assert credited("Jan Nowak", "NowakJ - 2025.pdf", row=row) == "theirs"
    title = "Nowak Jan - oświadczenia"
    assert credited("Jan Nowak", "nowak17.pdf", title=title) == "theirs"


def test_an_initial_run_into_the_year_is_an_initial():
    assert credited("Ewa Lis", path="/f/LisA2025.pdf") == ""
    assert credited("Jan Nowak", path="/f/NowakK2025.pdf") == ""
    assert credited("Krzysztof Nowak", path="/f/NowakK2025.pdf") == "surname"
    # The year's "r." is no Rafał beside a surname that is a word of the label.
    label = "Oświadczenie majątkowe złożone w 2024 r., koniec kadencji"
    assert credited("Rafał Koniec", label) == "anybody"


def test_another_second_name_in_full_is_another_person():
    for label, path in (
        ("Oświadczenie majątkowe Nowak Jan Adam za 2025 rok", "/api/files/1"),
        ("za 2025", "/f/Jan_Adam_Nowak_koniec_kadencji.pdf"),
    ):
        assert credited("Jan Nowak", label, path, middle="Piotr") == "", label
        assert credited("Jan Nowak", label, path, middle="Adam") == "theirs", label
        assert credited("Jan Nowak", label, path) == "theirs", label  # not known


def test_a_first_name_of_the_other_sex_is_another_person():
    for file in ("nowak_stanislawa_anna.pdf", "nowak_stanislawa.pdf"):
        assert credited("Stanisław Nowak", path=f"/f/{file}") == "", file
        assert credited("Stanisława Nowak", path=f"/f/{file}") == "theirs", file
    assert credited("Stanisława Nowak", "Stanisław Nowak - radny") == ""
    # A man's declined, the surname left as it is.
    for label in ("Oświadczenie radnego Romana Nowak", "ośw. r. Romana Nowak 2022"):
        assert credited("Roman Nowak", label) == "theirs", label


def test_an_initial_before_two_surnames_run_together():
    path = "/f/anowakolszycka.pdf"
    assert credited("Anna Nowak-Olszycka", path=path) == "surname"
    assert credited("Ewa Nowak-Olszycka", path=path) == "anybody"


def test_a_double_surname_is_of_the_person_named_with_it():
    for label in (
        "Ewa Olszycka - Nowak - BIP.pdf (430 KB)",
        "NOWAK-OLSZYCKA EWA - DYREKTOR WYDZIAŁU EDUKACJI (PDF)",
        "E. Olszycka-Nowak.PDF",
        "EwaOlszyckaNowak-osw.maj.2025 (PDF, 2.57 MB)",
    ):
        assert credited("Piotr Nowak", label) == "", label
        assert credited("Ewa Nowak", label) != "", label
    # A woman of two surnames is found in any order, under one of them too.
    both = "Anna Olszycka-Nowak"
    for label in ("Olszycka Anna", both, "nowak_olszycka_anna.pdf"):
        assert credited(both, label) == "theirs", label
    for label in ("A. Nowak-Olszycka", "Olszycka - Nowak"):
        assert credited(both, label) == "surname", label
    assert credited(both, path="/f/nowak_anna.pdf", row=both) == "theirs"
    assert credited("Anna Nowak", "Olszycka-Nowak.pdf") == "surname"
    # On her own page a slip in one of them leaves the other to know her by.
    title = f"{both} - oświadczenia"
    assert credited(both, "A. Nowak-Olszyka.pdf", title=title) == "theirs"
    assert credited(both, "A. Kowalska.pdf", title=title) == ""


def test_a_surname_that_is_a_first_name():
    for label, path in (
        ("Marek Nowak - Dyrektor CSiR", "/api/files/1"),
        ("Pobierz", "/documents/1/nowak_marek_coroczne_2025.pdf/310ff2cb?t=1"),
        ("za 2019", "/f/nowak_marek.pdf"),
    ):
        assert credited("Anna Marek", label, path) == "", label
    assert credited("Anna Marek", "2019", "/f/1.pdf", row="Marek Nowak 2019") == ""
    for label in ("Marek Anna", "Anna Marek - radna", "marek_anna_coroczne_2025.pdf"):
        assert credited("Anna Marek", label) == "theirs", label
    for label in ("marek_coroczne_2025.pdf", "Radna Marek"):
        assert credited("Anna Marek", label) == "surname", label


def test_an_initial_without_a_dot_or_after_a_number():
    for label in ("M Nowak.pdf", "8 M. Nowak ośw.pdf", "Nowak M odwołanie.pdf"):
        assert credited("Jan Nowak", label) == "", label
        assert credited("Maria Nowak", label) == "surname", label
    # No initials: a term, a word of a label in capitals, the year's "r.".
    for label in (
        "Nowak V kadencja",
        "OŚWIADCZENIE NOWAK W ZWIĄZKU Z ROZPOCZĘCIEM KADENCJI",
        "za 2023 r. Nowak",
    ):
        assert credited("Jan Nowak", label) == "surname", label


def test_the_second_of_two_initials_tells_two_people_of_one_name():
    file = "/dokumenty/T.W.Nowak_25.pdf"
    assert credited("Tomasz Nowak", path=file, middle="Wojciech") == "surname"
    assert credited("Tomasz Nowak", path=file, middle="Dariusz") == ""
    assert credited("Tomasz Nowak", path=file) == "surname"  # not known: may be


def test_a_month_in_a_date_is_nobodys_surname():
    label = "oświadczenie przewodniczącego rady - kwiecień 2024 r..pdf"
    assert credited("Adam Kwiecień", label) == "anybody"
    assert credited("Adam Kwiecień", "Adam Kwiecień 2024.pdf") == "theirs"
    assert credited("Adam Kwiecień", path="/upload/pliki/4kwiecien.pdf") == "surname"
    mandate = "Oświadczenie złożone w związku z objęciem w dniu 7 maja 2024 r. mandatu"
    path = "/f/Jan_Nowak_objecie_w_dniu_7_maja_2024.pdf"
    assert credited("Jan Maj", "treść", path, row=mandate) == ""
    assert credited("Jan Maj", "J. Maj") == "surname"


def test_a_first_name_declined():
    for name, declined in (("Jerzy", "Jerzego"), ("Marek", "Marka")):
        label = f"Oświadczenie majątkowe za 2024 r. radnego {declined} Nowaka"
        assert credited(f"{name} Nowak", label) == "theirs", declined
        assert credited("Jan Nowak", label) == "", declined


def test_the_first_names_a_walk_knows():
    nowak = PersonRow("n", "u1", 0, 2024, "Jan", "Nowak", {"middle_name": "Roch"})
    known = first_names_of([nowak])
    for name in ("Jan", "Roch", "Jędrzej"):  # the list's, and an office's clerk's
        assert person_named(f"{name} Kowalski", known), name
    assert not person_named("Dyrektor Kowalski", known)


def test_a_father_and_son_each_get_their_own():
    father, son = Seeker.of("f", "Jan", "Nowak"), Seeker.of("s", "Piotr", "Nowak")

    def whose(anchor: str, path: str) -> list[str]:
        link = LinkContext(f"https://bip.x.pl{path}", anchor)
        found = candidates(PAGE, TITLE, [link], [father, son], first_names=NAMES)
        return [c.key for c in found]

    assert whose("Nowak Jan", "/f/1.pdf") == ["f"]
    assert whose("za 2024", "/f/nowak_piotr.pdf") == ["s"]
    assert whose("J. Nowak", "/f/2.pdf") == ["f"]
    # The surname alone says neither: the name read on the page does, later.
    assert whose("za 2024", "/f/nowak.pdf") == ["f", "s"]


def test_a_person_in_full():
    for text in (
        "Ewa Lis",
        "NOWAK Jan",
        "radnego Sylwestra Nowaka",
        "Marka Nowaka",
        "Kwiecień Jan",
        "nowak_jan_2024.pdf",
    ):
        assert person_named(text, NAMES), text
    for text in (
        "Szkoła Podstawowa im. Jana Pawła II",
        "ul. Jana Nowaka 5",
        "zs_im_jana_nowaka.pdf",
        "Oświadczenie majątkowe za 7 maja 2024",
        "Radna Anna",
        "jan_coroczne_2025.pdf",
    ):
        assert not person_named(text, NAMES), text


def test_statements_that_are_no_asset_declaration_are_nobodys():
    title = "Jan Nowak - oświadczenia"
    for label, path in (
        ("Oświadczenie o umowach cywilnoprawnych", "/f/1.pdf"),
        ("umowy cywilno-prawne Jan Nowak", "/f/2.pdf"),
        ("Polityce prywatności", "/files/14_politykaprywatnosci.pdf"),
        ("", "/files/14_politykaprywatnosci.pdf"),
        ("Oświadczenie o stanie kontroli zarządczej za rok 2025", "/f/3.pdf"),
        ("Generuj PDF z tej strony", "/radni/77067,Nowak-Jan.pdf"),
        ("Odpowiedź na interpelację - radny Jan Nowak.pdf", "/f/4.pdf"),
    ):
        assert credited("Jan Nowak", label, path, title=title) == "", label
        assert credited("Ewa Lis", label, path) == "", label


def test_a_word_file_that_names_nobody_is_a_blank_form():
    for label, path in (
        ("oświadczenie majątkowe.doc", "/plik.php?id=422987&wer=1"),
        ("Oświadczenie majątkowe radnego (DOCX | 22,07KB)", "/download/attachment/9"),
        ("Oświadczenie majątkowe", "/files/oswiadczenie_radny.odt"),
    ):
        assert credited("Jan Nowak", label, path) == "", label
    # One that names its filer is theirs; a PDF made of one, or that a scanner
    # named, may be anybody's.
    assert credited("Jan Nowak", "oświadczenie Jan Nowak 2020.doc") == "theirs"
    assert credited("Jan Nowak", "Oświadczenie majątkowe.docx.pdf") == "anybody"
    assert credited("Jan Nowak", path="/pliki/1Wojt-DOC010124-0402.pdf") == "anybody"
    assert credited("Jan Nowak", path="/pobierz.php?doc=12") == "anybody"
