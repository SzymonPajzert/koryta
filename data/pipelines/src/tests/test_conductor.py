import pandas as pd

from conductor import setup_context


def test_a_field_few_rows_have_keeps_its_type():
    """`mandate_end` is on three candidacies in a thousand. Among the 1,000 rows
    DuckDB would look at by itself there can be none, and the read then stops at
    the first row that has it."""
    runs = [[{"year": "2024", "mandate_end": None}] for _ in range(20_000)]
    runs[7] = [{"year": "2024", "mandate_end": "2024-05-31"}]
    people = pd.DataFrame({"runs": runs})  # noqa: F841 - read by the query

    ctx, _ = setup_context()
    ends = ctx.con.sql(
        "SELECT run.mandate_end FROM (SELECT unnest(runs) AS run FROM people) "
        "WHERE run.mandate_end IS NOT NULL"
    ).fetchall()

    assert ends == [("2024-05-31",)]
