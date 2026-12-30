"""That an odpis is filed before anybody parses it, and under the name it is read by."""

import pytest

from jobs.krs_odpis import search, store
from scrapers.krs import odpis_files


class Served:
    """The service as a table: (krs, register) -> what it answers."""

    def __init__(self, answers):
        self.answers = answers
        self.asked = []
        self.timeouts = []

    def __call__(self, krs, register="P", full=True, session=None, timeout=60.0):
        self.asked.append((krs, register))
        self.timeouts.append(timeout)
        answer = self.answers.get((krs, register))
        if isinstance(answer, Exception):
            raise answer
        return answer


@pytest.fixture
def served(monkeypatch):
    def install(answers):
        fake = Served(answers)
        monkeypatch.setattr(search, "fetch_odpis_pdf", fake)
        return fake

    return install


def test_the_first_register_with_a_document_is_filed_and_returned(served):
    fake = served({("0000000029", "S"): b"%PDF-1"})
    put = []
    got = store.fetch_and_store(
        "0000000029",
        ("P", "S"),
        lambda name, data: put.append((name, data)),
        "2026-10-02",
    )
    assert got == ("S", b"%PDF-1")
    assert fake.asked == [("0000000029", "P"), ("0000000029", "S")]
    assert put == [(odpis_files.blob_name("0000000029", "S", "2026-10-02"), b"%PDF-1")]


REGISTERED = "REJESTRACJA W KRAJOWYM REJESTRZE SĄDOWYM"
LEFT_BUSINESS = "WYKREŚLENIE Z REJESTRU PRZEDSIĘBIORCÓW"
IN_AGAIN = "REJESTRACJA W REJESTRZE PRZEDSIĘBIORCÓW"


def odpis(*descriptions: str) -> bytes:
    """An odpis whose list of entries is these, as text standing in for the PDF."""
    entries = [
        f"Nr wpisu\n{n}\nData dokonania wpisu\n0{n}.02.2003\nOpis\n{what}\n"
        for n, what in enumerate(descriptions, 1)
    ]
    return ("Stan na dzień 30.12.2026\n" + "".join(entries) + "Dział 1\n").encode()


@pytest.fixture
def text_documents(monkeypatch):
    monkeypatch.setattr(store.odpis_pdf, "extract_head_text", bytes.decode)


def filed(krs="0000000029", registers=("P", "S")):
    """What one ask files: (register, content) by the blob's name, and what it
    returned."""
    put = {}
    got = store.fetch_and_store(krs, registers, put.__setitem__, "2026-12-30")
    names = {odpis_files.blob_name(krs, r, "2026-12-30"): r for r in ("P", "S")}
    return {names[name]: content for name, content in put.items()}, got


def test_a_body_that_left_the_entrepreneurs_is_read_off_the_other_register(
    served, text_documents
):
    entries = (REGISTERED, LEFT_BUSINESS, "ZMIANA DANYCH W REJESTRZE")
    p, s = odpis(*entries), odpis(*entries) + b"the seats since"
    fake = served({("0000000029", "P"): p, ("0000000029", "S"): s})

    assert filed() == ({"S": s}, ("S", s))
    assert [register for _, register in fake.asked] == ["P", "S"]
    # The register of associations lists the same strike-off and carries on.
    assert filed(registers=("S", "P")) == ({"S": s}, ("S", s))


def test_a_body_entered_again_or_off_the_krs_is_read_off_the_first(
    served, text_documents
):
    for entries in (
        (REGISTERED, LEFT_BUSINESS, IN_AGAIN),
        (REGISTERED, "WYKREŚLENIE Z KRAJOWEGO REJESTRU SĄDOWEGO"),
        (REGISTERED, LEFT_BUSINESS, "WYKREŚLENIE Z KRAJOWEGO REJESTRU SĄDOWEGO"),
    ):
        p = odpis(*entries)
        fake = served({("0000000029", "P"): p, ("0000000029", "S"): b"%PDF-1"})
        assert filed() == ({"P": p}, ("P", p))
        assert [register for _, register in fake.asked] == ["P"]


def test_what_stops_at_the_strike_off_is_filed_where_the_other_has_nothing(
    served, text_documents
):
    p = odpis(REGISTERED, LEFT_BUSINESS)
    served({("0000000029", "P"): p})
    assert filed() == ({"P": p}, ("P", p))


def test_a_timeout_in_the_other_register_files_nothing(served, text_documents):
    # Filed, the odpis that stops there would pass for the newest one, and
    # nothing would ask for the other until the entry changes again.
    timeout = search.OdpisUnavailable("HTTP 504", status=504)
    p = odpis(REGISTERED, LEFT_BUSINESS)
    served({("0000000029", "P"): p, ("0000000029", "S"): timeout})
    put = []
    with pytest.raises(search.OdpisUnavailable):
        store.fetch_and_store(
            "0000000029", ("P", "S"), lambda name, data: put.append(name), "2026-12-30"
        )
    assert put == []


def test_a_document_that_does_not_read_is_filed_as_it_came(served):
    served({("0000000029", "P"): b"%PDF-1 cut short", ("0000000029", "S"): b"%PDF-1"})
    assert filed() == ({"P": b"%PDF-1 cut short"}, ("P", b"%PDF-1 cut short"))


def test_a_hinted_register_is_the_only_one_asked(served):
    fake = served({("0000000029", "S"): b"%PDF-1"})
    store.fetch_and_store("0000000029", ("S",), lambda name, data: None, "2026-10-02")
    assert fake.asked == [("0000000029", "S")]


def test_not_in_either_register_files_nothing(served):
    served({})
    put = []
    assert (
        store.fetch_and_store(
            "0000000029", ("P", "S"), lambda n, d: put.append(n), "2026-10-02"
        )
        is None
    )
    assert put == []


def test_a_gateway_timeout_is_not_an_answer(served):
    served({("0000000029", "P"): search.OdpisUnavailable("HTTP 504", status=504)})
    with pytest.raises(search.OdpisUnavailable) as raised:
        store.fetch_and_store("0000000029", ("P", "S"), lambda n, d: None, "2026-10-02")
    assert raised.value.status == 504


def test_a_write_that_did_not_land_is_not_swallowed(served):
    served({("0000000029", "P"): b"%PDF-1"})

    def refused(name, data):
        raise RuntimeError("403 Forbidden")

    with pytest.raises(RuntimeError):
        store.fetch_and_store("0000000029", ("P",), refused, "2026-10-02")


def test_a_document_is_given_less_time_than_the_gateway_gives_it(served):
    """Every 504 of 2026-10-02 came after 30.1 s; no document served took 2."""
    fake = served({("0000000029", "S"): b"%PDF-1"})

    store.fetch_and_store("0000000029", ("P", "S"), lambda n, d: None, "2026-10-02")

    assert fake.timeouts == [search.CRAWL_TIMEOUT] * 2
    assert search.CRAWL_TIMEOUT < 30
