from dataclasses import dataclass

#: Sent as the reason of a seat KBW lists as given up with neither a day nor a
#: reason: all that tells the site it was not held to the end of its term.
#: Mirrored as `UNKNOWN_END_REASON` in `frontend/shared/electionDays.ts`.
UNKNOWN_END_REASON = "nieznany"


@dataclass
class MandateChange:
    """One candidacy whose seat changed hands during the term, by KBW's
    „zmiany w składach” (`scrapers.kbw`).

    The candidacy is PeoplePKW's row, by the columns that make it one; `role`
    says which side of the change it stood on: "ended" for a seat won at the
    election and given up before the term ended, "took_over" for a candidacy
    that lost and whose candidate later took a seat over from the list."""

    pkw_name: str
    election_year: int
    teryt_candidacy: str
    office: str
    party: str | None
    role: str
    #: The day it happened, as `day_kind` says it was learnt; None where no
    #: source dates it.
    day: str | None
    day_kind: str | None
    #: Why the mandate ended, worded as the site words it; for "ended" only.
    reason: str | None
    #: The decisions and pages that say it.
    sources: list[str]
