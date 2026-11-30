"""The white box detector on small drawn strips of a date's line: a label 40 px
high, its field's dots up to the "w" at x=800 and on after it."""

from __future__ import annotations

import numpy as np

from jobs.bip_declarations.cutter import Band, _whited_out

H = 40
LABEL = (0.0, 30.0, 100.0, 70.0)  # its foot at 70, the dots' row at 62


def strip(dots_from: int = 110, drop: float = 0.0) -> np.ndarray:
    """Paper with the dotted line from `dots_from` to the "w" and after it,
    `drop` px lower at the "w" than at the label (a skewed scan)."""
    grey = np.full((140, 1000), 248, dtype=np.uint8)
    for x in range(110, 960, 12):
        if dots_from <= x < 795 or x >= 830:
            y = int(62 + drop * min(x, 800) / 800)
            grey[y - 2 : y + 2, x : x + 4] = 20
    grey[45:70, 805:825] = 20  # the "w"
    return grey


def band(right_by: str = "w box") -> Band:
    return Band((0, 10, 850, 90), LABEL, 800.0, f"label; {right_by}", H, None, None, [])


def test_dots_all_the_way_are_an_empty_field():
    assert not _whited_out(strip(), band())


def test_dots_stopping_far_short_of_the_label_are_a_white_box():
    assert _whited_out(strip(dots_from=500), band())


def test_a_short_gap_is_no_box():
    assert not _whited_out(strip(dots_from=250), band())


def test_writing_on_the_line_where_the_dots_are_missing_is_no_box():
    grey = strip(dots_from=500)
    for x in range(140, 480, 16):  # digits standing on the line, merged with it
        grey[34:64, x : x + 10] = 20
    assert not _whited_out(grey, band())


def test_a_skewed_line_is_followed():
    assert not _whited_out(strip(drop=24), band())
    assert _whited_out(strip(dots_from=500, drop=24), band())


def test_without_the_w_or_the_dots_nothing_is_said():
    assert not _whited_out(strip(dots_from=500), band("half the page"))
    assert not _whited_out(np.full((140, 1000), 248, dtype=np.uint8), band())


def test_digits_floating_over_a_gap_are_a_written_field():
    # Olsztyn county's "10.04.75": written above the line, hiding its dots.
    grey = strip(dots_from=420)
    for x in range(140, 400, 16):
        grey[28:54, x : x + 10] = 20
    assert not _whited_out(grey, band())
    assert _whited_out(strip(dots_from=420), band())


def test_a_long_gap_is_a_box_whatever_is_printed_above_it():
    # Lidzbark's box: the caption and the name line's strokes over it.
    grey = strip(dots_from=500)
    grey[20:40, 140:480] = 20
    assert _whited_out(grey, band())
