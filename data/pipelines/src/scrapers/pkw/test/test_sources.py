from scrapers.pkw.headers import CSV_HEADERS
from scrapers.pkw.process import process_csv
from scrapers.pkw.sources import ZipExtractor, sources


def test_no_file_is_read_twice():
    # The 1998 small-gmina workbooks were once registered sixteen times over
    # one inner file, which read dolnośląskie sixteen times and nothing else.
    def read(source):
        extractor = source.extractor
        if isinstance(extractor, ZipExtractor):
            return (source.source.filename, extractor.inner_filename, extractor.index)
        return (source.source.filename, None, None)

    reads = [read(s) for s in sources]
    # A run-off is read along with its first round, and no more than once.
    reads += [read(s.runoff) for s in sources if s.runoff is not None]

    assert len(reads) == len(set(reads))


def test_a_2024_row_keeps_the_committee_s_abbreviation():
    """The site tells one stored candidacy from another by its committee
    (`EDGE_SEMANTICS` in frontend/server/utils/edges.ts), and the 2024 runs are
    stored with PKW's „Skrót nazwy komitetu”. With the full name every one of
    them would be another candidacy, stored a second time: changing this takes
    a migration of the stored runs first."""
    (councils,) = [s for s in sources if "rady_gmin_do_20k" in s.source.filename]
    rows = [
        [
            "Rada",
            "Nr okręgu",
            "Numer na karcie do głosowania",
            "Nazwisko i imiona",
            "Nazwa komitetu",
            "Skrót nazwy komitetu",
            "Wiek",
            "Poparcie",
            "Czy uzyskał mandat",
            "TERYT Gminy",
        ],
        [
            "Rada Gminy Bolesławiec",
            "1",
            "1",
            "TESTOWY Jan Adam",
            "KOMITET WYBORCZY WYBORCÓW NASZA GMINA",
            "KWW NASZA GMINA",
            "51",
            "",
            "Nie",
            "020102",
        ],
    ]
    # A local list's district is looked up nowhere, so no TERYT is needed.
    headers = {k: v.set_teryt(None) if v else None for k, v in CSV_HEADERS.items()}

    (person,) = process_csv(rows, councils, headers)

    assert person.party == "KWW NASZA GMINA"
