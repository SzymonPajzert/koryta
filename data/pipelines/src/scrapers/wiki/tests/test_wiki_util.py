import pytest

from scrapers.wiki.util import lead_birth_date, parse_date


class TestParseDate:
    # --- Happy Paths: Standard Date Formats ---

    @pytest.mark.parametrize(
        "input_str, expected",
        [
            ("2022-05-20", "2022-05-20"),  # ISO Format
            ("1999-12-31", "1999-12-31"),  # ISO Format end of year
            ("2023", "2023-00-00"),  # Year only
            ("1945", "1945-00-00"),  # Year only
        ],
    )
    def test_iso_and_year_only(self, input_str, expected):
        assert parse_date(input_str) == expected

    @pytest.mark.parametrize(
        "input_str, expected",
        [
            ("12 stycznia 2020", "2020-01-12"),  # Full date (Genitive)
            ("1 maja 1918", "1918-05-01"),  # Single digit day
            ("29 lutego 2024", "2024-02-29"),  # Leap year date
            ("31 grudnia 1999", "1999-12-31"),  # End of year
        ],
    )
    def test_polish_full_date(self, input_str, expected):
        assert parse_date(input_str) == expected

    @pytest.mark.parametrize(
        "input_str, expected",
        [
            ("styczeń 2020", "2020-01-00"),  # Month + Year (Nominative)
            ("maj 1945", "1945-05-00"),  # Short month name
            ("listopad 2011", "2011-11-00"),  # Long month name
        ],
    )
    def test_polish_month_year(self, input_str, expected):
        assert parse_date(input_str) == expected

    # --- Cleanup Logic: Wiki Syntax Removal ---

    @pytest.mark.parametrize(
        "input_str, expected",
        [
            ("[[2020]]", "2020-00-00"),  # Wiki links
            ("[[12 stycznia]] [[2020]]", "2020-01-12"),  # Split links
            ("{{data|2022-01-01}}", "2022-01-01"),  # Template syntax
            ("2020 r.", "2020-00-00"),  # "rok" abbreviation
            ("15 lipca 1410<ref>some_source</ref>", "1410-07-15"),  # References
            ("[[1990]] r.", "1990-00-00"),  # Mixed links and suffix
        ],
    )
    def test_cleanup_mechanisms(self, input_str, expected):
        assert parse_date(input_str) == expected

    # --- Ignored Patterns: Should Return None ---

    @pytest.mark.parametrize(
        "input_str",
        [
            "ok. 1920",  # "ok." (circa)
            "100 n.e",  # "n.e" (AD)
            "przed 1900",  # "przed" (before)
            "1990/1991",  # "/" (ranges)
            "1990 lub 1991",  # "lub" (or)
            "między 1990 a 1995",  # "między" (between)
            "(1920)",  # Parentheses
            "ochrz. 1920",  # Baptism abbreviation
            "",  # Empty string
        ],
    )
    def test_ignored_patterns(self, input_str):
        assert parse_date(input_str) is None

    @pytest.mark.parametrize(
        "input_str",
        [
            "[[456]]",  # Sewer z Antiochii
            "584",  # Amand z Maastricht
            "17931784",  # Jan Glücksberg's "[[1793]]<br />1784" after strip_code
        ],
    )
    def test_a_year_is_four_digits(self, input_str):
        assert parse_date(input_str) is None

    # --- Edge Cases and Error Handling ---

    def test_invalid_month_name_raises_keyerror_handled(self):
        # Logic: Returns None if month not found in dict (KeyError)
        assert parse_date("12 UnknownMonth 2020") is None
        assert parse_date("UnknownMonth 2020") is None


class TestLeadBirthDate:
    @pytest.mark.parametrize(
        "wikitext, expected",
        [
            # As a biography with no infobox opens, references and all.
            (
                "'''Jan Andrzej Przykładowy''' (ur. [[28 marca]] [[1956]] w "
                '[[Warszawa|Warszawie]]<ref name="IPN">{{Cytuj stronę|url=x}}'
                "</ref>) – [[polska|polski]] [[politologia|politolog]].",
                "1956-03-28",
            ),
            ("'''Jan Przykładowy''' (ur. 1945) – profesor.", "1945-00-00"),
            ("'''Jan Przykładowy''' (ur. w 1950 w Krakowie) – rolnik.", "1950-00-00"),
            (
                "'''Kate Moss''', właśc. Katherine Ann Moss (ur. 16 stycznia 1974)",
                "1974-01-16",
            ),
            (
                "'''Jan Przykładowy''' (właśc. Jan Wzorowy, ur. 5 lutego 1973)",
                "1973-02-05",
            ),
            ("'''Jan Przykładowy''' (ur. 28&nbsp;marca 1956)", "1956-03-28"),
            (
                "'''Jan Przykładowy''' {{lang|en|{{small|John}}}} (ur. 12 maja 1960)",
                "1960-05-12",
            ),
        ],
    )
    def test_the_leads_birth_date(self, wikitext, expected):
        assert lead_birth_date(wikitext) == expected

    @pytest.mark.parametrize(
        "wikitext",
        [
            "'''Jan Przykładowy''' (ur. ok. 1950) – rolnik.",
            "'''Jan Przykładowy''' (ur. 1 stycznia 1958 lub 1959) – rolnik.",
            "'''Jan Przykładowy''' (ur. 1958/1959) – rolnik.",
            # A birth after the lead is somebody else's: a son's.
            "'''Jan Przykładowy''' – rolnik.\n== Życiorys ==\nMa syna (ur. 1980).",
            "'''Jan Przykładowy''' – rolnik.",
        ],
    )
    def test_no_date_where_the_lead_gives_none_for_sure(self, wikitext):
        assert lead_birth_date(wikitext) is None
