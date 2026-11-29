from scrapers.kbw.tables import table_rows

# Warsaw's layout, three of its rows: a council over two rows, a seat filled
# from the list, a seat left to a by-election.
WARSAW = """<h1>Zmiany w składach - kadencja 2024 - 2029</h1>
<table><tbody>
<tr><td></td><td colspan="6">Wygaśnięcie</td><td colspan="2">Obsadzenie</td></tr>
<tr><td>Nazwa organu</td><td>Sygnatura / data</td><td>Przyczyna</td><td>Nr okr.</td>
<td>Nr listy</td><td>Nazwa komitetu wyborczego</td>
<td>Nazwisko i imiona radnego / wójta</td>
<td>Sygnatura (wybory) / data</td><td>Nazwisko i imiona radnego / wójta</td></tr>
<tr><td rowspan="2">Sejmik Województwa Mazowieckiego</td><td>2900/2024 2024-06-26</td>
<td>wybór na posła na Sejm</td><td>2</td><td>1</td><td>KW Prawo i Sprawiedliwość</td>
<td>KRAKOWIAK Jarosław Karol</td><td>2926/2024 2024-07-08</td><td>JAWOREK Michał</td>
</tr>
<tr><td>19/2026 2026-03-04</td><td>pisemne zrzeczenie się</td><td>5</td><td>3</td>
<td>KKW Trzecia Droga</td><td>SZRON Piotr</td><td>24/2026 2026-03-23</td>
<td>BRZOZOWIAK Leszek Janusz</td></tr>
<tr><td>Rada Gminy Celestynów</td><td>1601/2025 2025-12-09</td>
<td>pisemne zrzeczenie się mandatu</td><td>12</td><td>19</td>
<td>KWW Nasz Celestynów</td>
<td>ŻUBROWSKI Robert Grzegorz</td><td>uzupełniające 2026-03-15</td>
<td>LAWENDOWSKI Łukasz</td></tr>
</tbody></table>"""

# Jelenia Góra's: column groups for the leaving and the arriving councillor,
# a row naming the powiat the rows under it are in.
JELENIA_GORA = """<table>
<tr><td>Lp.</td><td>Nazwa rady</td><td>Nr okręgu wyb.</td>
<td colspan="4">Radny ustępujący</td>
<td colspan="2">Radny wstępujący</td></tr>
<tr><td>Lp.</td><td>Nazwa rady</td><td>Nr okręgu wyb.</td><td>Imię i nazwisko</td>
<td>Skrót nazwy komitetu wyborczego</td><td>nr/data postanowienia (link)</td>
<td>Przyczyna wygaśnięcia mandatu</td><td>Imię i nazwisko</td>
<td>nr/data postanowienia (link)</td></tr>
<tr><td colspan="9">Powiat bolesławiecki</td></tr>
<tr><td>1</td><td>Rada Miasta Bolesławiec</td><td>2</td><td>Piotr ZAGON</td>
<td>KWW PIOTRA ZAGONA</td><td>Nr 355/2024 KWII 18.04.2024r.</td>
<td>w związku z wyborem na Prezydenta Miasta Bolesławiec</td><td>Joanna SROCZYŃSKA</td>
<td>Nr 402/2024 KWII 30.04.2024r.</td></tr>
</table>"""


def test_warsaw_rows():
    rows = table_rows(WARSAW, "Zmiany w składach - kadencja 2024 - 2029")
    assert [(r.ended_name, r.took_over_name) for r in rows] == [
        ("KRAKOWIAK Jarosław Karol", "JAWOREK Michał"),
        ("SZRON Piotr", "BRZOZOWIAK Leszek Janusz"),
        ("ŻUBROWSKI Robert Grzegorz", "LAWENDOWSKI Łukasz"),
    ]
    first, second, third = rows
    # The council spans two rows, and every row has it.
    assert "Sejmik Województwa Mazowieckiego" in second.council
    assert first.ended_when == "2900/2024 2024-06-26"
    assert first.took_over_when == "2926/2024 2024-07-08"
    assert first.reason == "wybór na posła na Sejm"
    assert first.district == "2"
    # „Sygnatura (wybory) / data” heads both kinds; the cell says which.
    assert not first.by_election
    assert third.by_election


def test_column_groups_and_group_rows():
    (row,) = table_rows(JELENIA_GORA)
    assert row.ended_name == "Piotr ZAGON"
    assert row.took_over_name == "Joanna SROCZYŃSKA"
    assert row.ended_when == "Nr 355/2024 KWII 18.04.2024r."
    assert row.took_over_when == "Nr 402/2024 KWII 30.04.2024r."
    assert row.council == "Powiat bolesławiecki Rada Miasta Bolesławiec"
    assert row.reason.startswith("w związku z wyborem")
