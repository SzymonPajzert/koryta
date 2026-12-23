import pytest

from util.polish import (
    PkwFormat,
    adds_middle_names,
    format_person_name,
    learns_name,
    names_agree,
    parse_name,
    spaced_surname,
)


def all_configurations(first_name, middle_name, last_name):
    yield (
        f"{first_name} {middle_name} {last_name}",
        PkwFormat.First_Last,
        (first_name, middle_name, last_name),
    )
    yield (
        f"{first_name} {last_name}",
        PkwFormat.First_Last,
        (first_name, "", last_name),
    )
    yield (
        f"{first_name} {middle_name} {last_name.upper()}",
        PkwFormat.First_LAST,
        (first_name, middle_name, last_name),
    )
    yield (
        f"{first_name} {last_name.upper()}",
        PkwFormat.First_LAST,
        (first_name, "", last_name),
    )
    yield (
        f"{last_name.upper()} {first_name} {middle_name}",
        PkwFormat.LAST_First,
        (first_name, middle_name, last_name),
    )
    yield (
        f"{last_name.upper()} {first_name}",
        PkwFormat.LAST_First,
        (first_name, "", last_name),
    )


@pytest.mark.parametrize(
    "pkw_name, format, expected",
    [
        *all_configurations("Jan", "Adam", "Nowak"),
        *all_configurations("Anna", "Maria", "Kowalska-Nowak"),
        *all_configurations("Paweł", "Piotr", "Kleszcz"),
        *all_configurations("Agnieszka", "Anna", "Gęślą-Żółć"),
        ("VON DER LEYEN Ursula", PkwFormat.LAST_First, ("Ursula", "", "VON DER LEYEN")),
    ],
)
def test_parse_name(pkw_name, format, expected):
    expected_first, expected_middle, expected_last = expected
    first_name, middle_name, last_name = parse_name(pkw_name, format)
    assert first_name.lower() == expected_first.lower()
    assert middle_name.lower() == expected_middle.lower()
    assert last_name.lower() == expected_last.lower()


@pytest.mark.parametrize(
    "raw, expected",
    [
        # A shouted name, which is the whole point: this is how the five worst
        # koryta.pl pages are named today.
        ("MAŁGORZATA MAKIETUK", "Małgorzata Makietuk"),
        ("ŁUKASZ ŚCIĘGNICKI", "Łukasz Ścięgnicki"),
        # PKW shouts the surname and leaves the rest alone; so does this.
        ("KOWALSKA-NOWAK Anna", "Kowalska-Nowak Anna"),
        ("Dawid MAKIETOCKI", "Dawid Makietocki"),
        ("KAROLINA GŁÓWKARSKA-SZABLOŃCZYK", "Karolina Główkarska-Szablończyk"),
        ("MAŁGORZATA WZORCEWICZ O'NIBYLLY", "Małgorzata Wzorcewicz O'Nibylly"),
        # Already in case, and so left alone - this renames nobody whose name
        # the register spelled properly.
        ("Andrzej Grzyb", "Andrzej Grzyb"),
        ("Anna Maria Kowalska-Nowak", "Anna Maria Kowalska-Nowak"),
        ("Jan A. Kowalski", "Jan A. Kowalski"),
        # Putting a shouted name back in case, a particle belongs to the surname
        # and stays lowercase; leading it, there is nothing for it to hang off.
        ("PIOTR VAN DER NIBYLOK", "Piotr van der Nibylok"),
        ("VAN DER NIBYLOK PIOTR", "Van der Nibylok Piotr"),
        ("Piotr van der Nibylok", "Piotr van der Nibylok"),
        ("Jan Kowalski vel Szablon", "Jan Kowalski vel Szablon"),
        # A particle word that is somebody's actual surname keeps the capital
        # its writer gave it.
        ("Jolanta Den", "Jolanta Den"),
        ("Maria Du Modell", "Maria Du Modell"),
        # Not shouting, so not this function's business, however it reads: a
        # name typed flat, one whose elided article was left lowercase, and the
        # whitespace a scraper left behind all come back untouched.
        ("jerzy wzornik-testak", "jerzy wzornik-testak"),
        ("Kajetan Ludwik D'atraly", "Kajetan Ludwik D'atraly"),
        ("  Anna   Nowak\t", "  Anna   Nowak\t"),
        # Case somebody chose is information, and `str.title()` would lose it.
        ("Ronald McDonald", "Ronald McDonald"),
        ("", ""),
    ],
)
def test_format_person_name(raw, expected):
    assert format_person_name(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "MAŁGORZATA MAKIETUK",
        "Dawid MAKIETOCKI",
        "PIOTR VAN DER NIBYLOK",
        "jerzy wzornik-testak",
        "Piotr van der Nibylok",
        "Jolanta Den",
        "Ronald McDonald",
        "Bartosz Kopania (Pablo Morales)",
        "Maciej Atrapiś `",
    ],
)
def test_format_person_name_is_idempotent(raw):
    """Formatting a formatted name changes nothing.

    The invariant the pipeline and the export tests state is
    `format_person_name(name) == name`, which only says something about a name
    the pipeline wrote if a second pass is a no-op.
    """
    once = format_person_name(raw)
    assert format_person_name(once) == once


@pytest.mark.parametrize(
    ("full", "short", "expected"),
    [
        # The register's two spellings of one entry, the reason this exists.
        ("Antoni Ignacy Atrapoń", "Antoni Atrapoń", True),
        ("Jan Maria Józef Kowalski", "Jan Kowalski", True),
        ("Jan Maria Józef Kowalski", "Jan Maria Kowalski", True),
        # The words between the first name and the surname are not checked for
        # being given names: a double surname written with a space is a fuller
        # spelling of the same woman as well.
        ("Anna Nowak Kowalska", "Anna Kowalska", True),
        ("Piotr Jan van der Nibylok", "Piotr van der Nibylok", True),
        # Anything that changes a word is another spelling, not more of this one.
        ("Anna Maria Nowak", "Anna Kowalska", False),
        ("Łukasz Jan Nowak", "Lukasz Nowak", False),
        ("Kamil Sebastian Barczyk", "KAMIL BARCZYK", False),
        ("Jan Kowalski Nowak", "Jan Kowalski", False),
        # A slip of the register's, not a middle name.
        ("Mirosław Próbniak Próbniak", "Mirosław Próbniak", False),
        ("Jan Jan Kowalski", "Jan Kowalski", False),
        # Nothing added, or nothing to add to.
        ("Jan Kowalski", "Jan Kowalski", False),
        ("Jan Kowalski", "Jan Maria Kowalski", False),
        ("Jan Maria Kowalski", "Kowalski", False),
        ("Jan Maria Kowalski", "", False),
    ],
)
def test_adds_middle_names(full, short, expected):
    assert adds_middle_names(full, short) is expected


# The same table as `namesAgree` in frontend/tests/shared/names.test.ts: the
# ingest matches by that rule, and `SiteSnapshot` predicts it by this one.
@pytest.mark.parametrize(
    ("one", "other", "expected"),
    [
        ("Łukasz Żelewski", "Lukasz Zelewski", True),
        ("Łukasz Jan Żelewski", "Lukasz Zelewski", True),
        ("Lukasz Zelewski", "ŁUKASZ JAN ŻELEWSKI", True),
        ("Anna Kowalska-Nowak", "Anna Kowalska Nowak", True),
        ("Anna Nowak Kowalska", "Anna Kowalska", True),
        ("Jan Adam Nowak", "Jan Piotr Nowak", False),
        ("Anna Nowak", "Anna Kowalska", False),
        ("Jan Kowalski", "Jan Kowalski Nowak", False),
        ("Jan Kowalski", "", False),
    ],
)
def test_names_agree(one, other, expected):
    assert names_agree(one, other) is expected
    assert names_agree(other, one) is expected


# The same table as `spacedSurname` in frontend/tests/shared/names.test.ts: the
# ingest finds a page by that rule, and `SiteSnapshot` predicts it by this one.
@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("Anna Nowak-Rudnik", "Anna Nowak Rudnik"),
        ("Anna Maria Nowak-Rudnik", "Anna Maria Nowak Rudnik"),
        ("Jan Nowak-Kowalski-Rudnik", "Jan Nowak Kowalski Rudnik"),
        # Only the surname, and only a hyphen between two parts of it.
        ("Jan-Paweł Nowak", "Jan-Paweł Nowak"),
        ("Nowak-Rudnik", "Nowak-Rudnik"),
        ("Anna Nowak-", "Anna Nowak-"),
        ("Anna Nowak--Rudnik", "Anna Nowak--Rudnik"),
        # Anything else exactly as it was, spacing included.
        ("Anna Nowak Rudnik", "Anna Nowak Rudnik"),
        ("Anna  Nowak", "Anna  Nowak"),
        ("", ""),
    ],
)
def test_spaced_surname(name, expected):
    assert spaced_surname(name) == expected


# The same table as `learnsName` in frontend/tests/shared/names.test.ts: the
# ingest renames a page by that rule, and `--only-changed` predicts it by this.
@pytest.mark.parametrize(
    ("name", "stored", "expected"),
    [
        # A middle name, as before.
        ("Antoni Ignacy Atrapoń", "Antoni Atrapoń", True),
        # The hyphen the register cannot write, the reason this exists.
        ("Anna Nowak-Rudnik", "Anna Nowak Rudnik", True),
        ("Władysław Kosiniak-Kamysz", "Władysław Kosiniak Kamysz", True),
        ("Jan Nowak-Kowalski-Rudnik", "Jan Nowak Kowalski Rudnik", True),
        # Both at once: the page would otherwise stop learning the middle name.
        ("Anna Maria Nowak-Rudnik", "Anna Nowak Rudnik", True),
        # A word written in before the surname is taken as before ("Anna Nowak
        # Kowalska" over "Anna Kowalska"), so with the hyphen too.
        ("Anna Nowak-Kowalska", "Anna Kowalska", True),
        ("Anna Maria Nowak-Rudnik", "Anna Nowak-Rudnik", True),
        # A hyphen the page has is never spaced again.
        ("Anna Nowak Rudnik", "Anna Nowak-Rudnik", False),
        # Nor is a hyphen cover for another word, another case or another
        # first name.
        ("Anna Nowak-Rudnicka", "Anna Nowak Rudnik", False),
        ("Anna NOWAK-Rudnik", "Anna Nowak Rudnik", False),
        ("Anna Nowak-Rudnik", "Anna Nowak Rudnik Kowalska", False),
        ("Anna Rudnik-Nowak", "Anna Nowak Rudnik", False),
        ("Nowak-Rudnik", "Nowak Rudnik", False),
        ("Anna-Maria Nowak", "Anna Maria Nowak", False),
        # A title in one case learns the case of its words, and the rest at
        # the same time.
        ("Anna Nowak", "ANNA NOWAK", True),
        ("Anna Nowak-Rudnik", "anna nowak-rudnik", True),
        ("Anna Maria Nowak", "ANNA NOWAK", True),
        ("Anna Nowak-Rudnik", "ANNA NOWAK RUDNIK", True),
        # Not another word, nor a title with a case of its own, nor a name in
        # one case itself.
        ("Anna Nowakowska", "ANNA NOWAK", False),
        ("Anna Nowak", "ANNA MARIA NOWAK", False),
        ("Anna Nowak", "Anna NOWAK", False),
        ("ANNA NOWAK", "anna nowak", False),
        ("ANNA NOWAK", "ANNA NOWAK", False),
        # Nothing to learn.
        ("Anna Nowak-Rudnik", "Anna Nowak-Rudnik", False),
        ("Anna Nowak Rudnik", "Anna Nowak Rudnik", False),
        ("Anna Nowak-Rudnik", "", False),
    ],
)
def test_learns_name(name, stored, expected):
    assert learns_name(name, stored) is expected
