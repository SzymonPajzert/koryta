"""What part of a company each of its owners holds.

A stake is per cent (`Owner.share`), and None where nobody states it or the
figures do not hold together: the site then names the owner like any other,
while an owner of 10% or less it lists under „Udział” (decision on
2026-12-23). So a stake read a thousand times too small does harm, and one
left out does not.
"""

import math
import re
import typing

from scrapers.map.jst import normalise

#: The least one share of a spółka z o.o. may be worth, in PLN (KSH art. 154).
LEAST_SHARE_VALUE = 50

#: The stake up to which an owner is listed under „Udział” and not
#: „Właściciele”, in per cent. Mirrors `SMALL_STAKE` in
#: `frontend/shared/ownership.ts`.
UDZIAL_LIMIT = 10

#: Grosze after a dot, as the thousands are.
_DOTTED_GROSZE = re.compile(r"(\.\d{3})\.(\d\d)$")


def amount(text: str | None) -> float | None:
    """A register amount in PLN: "23.247.602,00", "25673465,00" or
    "19.343.000.00"."""
    if not text:
        return None
    digits = _DOTTED_GROSZE.sub(r"\1,\2", text.replace(" ", ""))
    digits = digits.replace(".", "").replace(",", ".")
    try:
        return float(digits)
    except ValueError:
        return None


#: The value an owner's shares are worth, as the register words it:
#: "23.086 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 23.247.602,00 ZŁ." The total comes after
#: "ŁĄCZNEJ", and the noun after that varies: of 5,215 owners in odpisy read
#: 2026-09-28, 345 wrote "O ŁĄCZNEJ WYSOKOŚCI" and a few "ŁĄCZNA WYSOKOŚĆ",
#: "NA ŁĄCZNĄ KWOTĘ" or "W ŁĄCZNEJ KWOCIE". A bare "WARTOŚCI" can be the value
#: of one share, so it is read only when no total is given.
_TOTAL_VALUE = re.compile(
    r"LACZN\w*\s*(?:WARTOSC|WYSOKOSC|KWOT|KWOC)\w*\s*(?:NOMINALN\w*\s*)?"
    r"(\d[\d .]*(?:,\d+)?)"
)
_ANY_VALUE = re.compile(r"WARTOSCI\s*(?:NOMINALNEJ\s*)?(\d[\d .]*(?:,\d+)?)")
#: How many shares an owner has, which the same line opens with.
_SHARES_HELD = re.compile(r"\s*(\d[\d .]*)")


def _value(shares: str | None) -> float | None:
    """What an owner's shares are worth together, in PLN."""
    text = normalise(shares or "")
    match = _TOTAL_VALUE.search(text) or _ANY_VALUE.search(text)
    return amount(match.group(1).strip()) if match else None


def owner_share(owner: dict, capital: float | None) -> float | None:
    """The fraction of the company one owner holds, where the register says.

    Pomorski Fundusz Pożyczkowy: 23,247,602 of 25,673,465 PLN, 0.906. A
    minority is worth knowing before a company is called public - Gdańskie
    Przedsiębiorstwo Energetyki Cieplnej is 0.171 Gmina Miasto Gdańsk and
    0.829 Stadtwerke Leipzig.
    """
    if owner.get("whole"):
        return 1.0
    value = _value(owner.get("shares"))
    if value is None or not capital:
        return None
    share = value / capital
    return round(share, 4) if 0 < share <= 1.0001 else None


def rounded(share: float) -> float:
    """A stake to six significant digits, and to the ten decimals a frame keeps
    on disk: one read back another way would be news to the site every night."""
    return round(float(f"{share:.6g}"), 10)


def percent(stated: object) -> float | None:
    """A stake somebody printed in per cent: "9.09", "99,85%", 1.48e-05.

    None for anything else - ">90%", "200 shares", a frame's NaN.
    """
    if isinstance(stated, str):
        text = stated.strip().removesuffix("%").strip().replace(",", ".")
    elif isinstance(stated, (int, float)) and not isinstance(stated, bool):
        text = str(float(stated))
    else:
        return None
    try:
        share = float(text)
    except ValueError:
        return None
    if math.isnan(share) or not 0 < share <= 100:
        return None
    return rounded(share)


def _whole(row: dict) -> bool:
    return bool(row.get("czyPosiadaCaloscUdzialow") or row.get("czyPosiadaCaloscAkcji"))


def register_stakes(
    rows: typing.Sequence[dict], capital: float | None
) -> list[float | None]:
    """The stake of each owner dział 1 lists, in per cent, in the order listed.

    The register's word for the whole is taken for a lone owner only: beside
    another it is a slip (Jelcz: Huta Stalowa Wola's 71.5% and PGZ's 28.5%).

    A total is free text, and now and then a thousandth of the stake: BIS-SUKCES
    holds 95.6% of PHW in Puławy as "20707 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI
    10 353,500 ZŁ". So it is read only where it makes one share worth
    `LEAST_SHARE_VALUE`. A capital can be off the same way, and then every
    owner is a small one - Geotermia Uniejów's is entered as 11,519,000,000 PLN
    - so a stake of 10% or less is read only where the listed ones come to
    about the whole.
    """
    if len(rows) == 1 and _whole(rows[0]):
        return [100.0]
    stakes: list[float | None] = []
    for row in rows:
        shares = row.get("posiadaneUdzialy") or ""
        held = _SHARES_HELD.match(shares)
        count = amount(held.group(1).strip()) if held else None
        value = _value(shares)
        if not count or value is None or not capital or value > capital * 1.0001:
            stakes.append(None)
        elif value / count < LEAST_SHARE_VALUE - 0.01:
            stakes.append(None)
        else:
            stakes.append(min(rounded(100 * value / capital), 100.0))
    listed = sum(stake or 0 for stake in stakes)
    if not 90 <= listed <= 100.5:
        stakes = [stake if stake and stake > UDZIAL_LIMIT else None for stake in stakes]
    return stakes
