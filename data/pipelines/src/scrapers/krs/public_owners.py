"""Which companies in the register ledger the public owns, and through whom.

`KRSRegisterEntries` holds what the register says about who owns each company;
this decides which of those owners are the public. Seven kinds of answer, most
direct first, and a company carries the first one that fits:

- **founding organ** - `organPodmiotZalozycielskiMinisterNadzorujacy`, which is
  how an SPZOZ, a state enterprise or an institute names the body it belongs
  to. The same signal `company_from_api_krs` reads.
- **Skarb Państwa**, however the register spells the minister acting for it.
- **a gmina, a powiat or a województwo** - `JstIndex.resolve`, the resolver
  `CompaniesKRS` uses, so a name it can place here it places there too.
- **a public body outside KRS** - a union of gminas, the metropolis, a state
  agency, fund or forest, or a state research institute. They own companies
  under their own names and have no KRS number for the parent test below to
  follow, so they are named, in `public_bodies`, the list `CompaniesKRS` reads
  too.
- **any other owner outside KRS that REGON files as public** - the register
  gives such an owner's REGON in place of a KRS number, and the public-entity
  catalogue has the ownership code for it
  (`scrapers.krs.data.public_owner_regons`):
  a public university, owner of its spin-offs, a water association, a gmina
  whose name the register misspells. Where the register gives no REGON either,
  the owner's whole name, if the catalogue files an entity of that name as
  public (`public_owner_names`).
- **Prokuratoria's list of the Treasury's stakes**, by the company's own NIP,
  for a company whose register names no owner the rules above place: an S.A.
  with several shareholders lists none, a spółka z o.o. none under 10%, so the
  stakes ARP took for debts in LED Lease or TXM read as nobody's. The list
  `CompaniesKRS` marks companies public by (`treasury_stakes`).
- **a company already known to be public**, by its KRS number: anything
  `CompaniesKRS` marks public, and anything this finds, followed to a fixed
  point, so a subsidiary of a subsidiary of a gmina's holding company arrives
  with the rest. An owner the register writes without its KRS number is that
  company if its REGON is one company's, in the ledger or the crawl
  (`krs_by_regon`).

Two things it cannot see, and says so rather than guessing. An S.A. with several
shareholders names none of them in the register, so a województwo's minority
in one is invisible here; REGON's ownership code (`REGON_PUBLIC_OWNERSHIP`)
covers some of those, and Prokuratoria's list the Treasury's. And a public
owner under 10% of a spółka z o.o. is not listed at all.
"""

import itertools
import math
import typing
from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd

from scrapers.krs.columns import is_public, padded_krs
from scrapers.krs.data import (
    CompaniesHardcoded,
    nip_digits,
    public_name_key,
    read_treasury_list,
    regon_stem,
    treasury_stakes,
)
from scrapers.krs.list import CompaniesKRS, krs_by_regon
from scrapers.krs.public_bodies import public_body
from scrapers.krs.register import (
    STATUS_OK,
    STATUS_STRUCK_OFF,
    KRSRegisterEntries,
)
from scrapers.krs.stakes import owner_share
from scrapers.map.jst import SKARB_PANSTWA, JstIndex
from scrapers.map.teryt import Jst
from scrapers.stores import Context, Pipeline

REASON_FOUNDING_ORGAN = "founding_organ"
REASON_SKARB_PANSTWA = "skarb_panstwa"
REASON_JST = "jst"
REASON_PUBLIC_BODY = "public_body"
REASON_PUBLIC_REGON = "public_regon"
REASON_PUBLIC_NAME = "public_name"
REASON_TREASURY_LIST = "treasury_list"
REASON_PUBLIC_PARENT = "public_parent"


@dataclass
class PublicOwnership:
    """One company the register says the public owns, and the owner that says so."""

    krs: str
    name: str | None
    form: str | None
    wojewodztwo: str | None
    powiat: str | None
    gmina: str | None
    reason: str
    #: The owner's name as the register writes it, or "" for a founding organ.
    owner: str
    #: What the owner resolved to: a TERYT code, `SKARB_PANSTWA`, `AMBIGUOUS`,
    #: or the parent's KRS number for `REASON_PUBLIC_PARENT`.
    owner_id: str | None
    #: The fraction of the company that owner holds, where the register says:
    #: 1.0 for a sole owner, None for a founding organ or a figure it gives no
    #: capital to divide by. A minority stake still counts as public here, as
    #: it does in `CompaniesKRS` - this is what tells the two apart.
    share: float | None


def treasury_share(stake: str | None) -> float | None:
    """The fraction Prokuratoria's list gives, which it prints in percent."""
    try:
        share = float(str(stake).replace(",", ".")) / 100
    except ValueError:
        return None
    return None if math.isnan(share) else share


def direct_public_owner(
    entry: dict,
    jst: JstIndex | None,
    public_regons: typing.Collection[str] = frozenset(),
    public_names: typing.Collection[str] = frozenset(),
    treasury: typing.Mapping[str, str] | None = None,
) -> tuple[str, str, str | None, float | None] | None:
    """`(reason, owner, owner_id, share)` if an owner is plainly the public.

    Plainly meaning without knowing anything about other companies - the parent
    test needs the whole public set and is `classify` below. `treasury` is
    Prokuratoria's list, NIP to the share it prints (`treasury_stakes`).
    """
    if entry.get("founding_organ"):
        return REASON_FOUNDING_ORGAN, "", None, None
    seat = jst.wojewodztwo_code(entry.get("wojewodztwo")) if jst else None
    for owner in entry.get("owners") or []:
        name = owner.get("name") or ""
        if not name:
            continue
        share = owner_share(owner, entry.get("capital"))
        resolved = jst.resolve(name, seat) if jst else None
        if resolved == SKARB_PANSTWA:
            return REASON_SKARB_PANSTWA, name, SKARB_PANSTWA, share
        if resolved:
            return REASON_JST, name, resolved, share
        if not owner.get("krs") and public_body(name):
            return REASON_PUBLIC_BODY, name, None, share
        if not owner.get("krs") and regon_stem(owner.get("regon")) in public_regons:
            return REASON_PUBLIC_REGON, name, None, share
        if (
            not owner.get("krs")
            and not owner.get("regon")
            and public_name_key(name) in public_names
        ):
            return REASON_PUBLIC_NAME, name, None, share
    stake = (treasury or {}).get(nip_digits(entry.get("nip")) or "")
    if stake is not None:
        return (
            REASON_TREASURY_LIST,
            "SKARB PAŃSTWA",
            SKARB_PANSTWA,
            treasury_share(stake),
        )
    return None


def classify(
    entries: typing.Iterable[dict],
    jst: JstIndex | None,
    known_public: set[str],
    public_regons: typing.Collection[str] = frozenset(),
    crawl: typing.Iterable[tuple[str | None, str]] = (),
    struck_off: typing.Collection[str] = frozenset(),
    public_names: typing.Collection[str] = frozenset(),
    treasury: typing.Mapping[str, str] | None = None,
) -> list[PublicOwnership]:
    """Every entry the public owns, directly or through a public parent.

    `known_public` is the KRS numbers already known to be public from outside
    the ledger - `CompaniesKRS`'s own verdicts. The parent test runs to a fixed
    point over those and whatever this finds, because the ledger holds chains
    the crawl does not: a gmina's holding company and the subsidiaries it owns
    are all in the register, and possibly none in the crawl.

    An owner the register names by REGON alone is placed by `krs_by_regon`,
    over the ledger's entries and the crawl's `(regon, krs)` together, so a
    REGON either holds twice is the holder not struck off: `struck_off` from
    the crawl, and the ledger's own struck-off entries.

    `public_names` and `treasury` go to `direct_public_owner` as they are.
    """
    entries = list(entries)
    rows = [e for e in entries if e.get("status") == STATUS_OK]
    gone = set(struck_off) | {
        e["krs"] for e in entries if e.get("status") == STATUS_STRUCK_OFF
    }
    by_regon = krs_by_regon(
        itertools.chain(((e.get("regon"), e["krs"]) for e in rows), crawl), gone
    )
    found: dict[str, PublicOwnership] = {}

    def record(entry, reason, owner, owner_id, share):
        found[entry["krs"]] = PublicOwnership(
            krs=entry["krs"],
            name=entry.get("name"),
            form=entry.get("form"),
            wojewodztwo=entry.get("wojewodztwo"),
            powiat=entry.get("powiat"),
            gmina=entry.get("gmina"),
            reason=reason,
            owner=owner,
            owner_id=owner_id,
            share=share,
        )

    for entry in rows:
        direct = direct_public_owner(entry, jst, public_regons, public_names, treasury)
        if direct is not None:
            record(entry, *direct)

    public = set(known_public) | set(found)
    changed = True
    while changed:
        changed = False
        for entry in rows:
            if entry["krs"] in found:
                continue
            for owner in entry.get("owners") or []:
                parent = owner.get("krs") or by_regon.get(
                    regon_stem(owner.get("regon")) or ""
                )
                if parent == entry["krs"]:
                    continue
                if parent and str(parent).zfill(10) in public:
                    parent = str(parent).zfill(10)
                    record(
                        entry,
                        REASON_PUBLIC_PARENT,
                        owner.get("name") or "",
                        parent,
                        owner_share(owner, entry.get("capital")),
                    )
                    public.add(entry["krs"])
                    changed = True
                    break
    return sorted(found.values(), key=lambda row: row.krs)


def struck_off_krss(companies: pd.DataFrame) -> set[str]:
    """The KRS numbers `CompaniesKRS` says the register has struck off."""
    if "struck_off" not in companies.columns:
        return set()
    struck = companies["struck_off"].fillna(False).astype(bool)
    return set(padded_krs(companies.loc[struck, "krs"]))


def ledger_records(ledger: pd.DataFrame) -> list[dict]:
    """The ledger as `classify` reads it: one dict per entry, KRS padded.

    Read back from jsonl, a value the register left out is NaN rather than
    None, and NaN is truthy - so a seat that is not there reached `JstIndex`
    as if it were a name, and the run stopped on it. A foreign company's
    branch has no seat; 25 of the 20,162 entries read on 2026-09-28 were one.
    """
    ledger = ledger.copy()
    ledger["krs"] = padded_krs(ledger["krs"])
    return ledger.replace({np.nan: None}).to_dict("records")


class CompaniesPublicByRegister(Pipeline[PublicOwnership]):
    """The register ledger's publicly owned companies. See the module doc."""

    filename = "companies_public_by_register"
    dtype = {"krs": str, "owner_id": str}

    ledger: KRSRegisterEntries
    companies: CompaniesKRS
    hardcoded: CompaniesHardcoded
    jst: Jst

    @property
    def output_class(self):
        return PublicOwnership

    def process(self, ctx: Context) -> pd.DataFrame:
        ledger = self.ledger.read_or_process(ctx)
        columns = list(PublicOwnership.__dataclass_fields__)
        if ledger is None or ledger.empty:
            return pd.DataFrame(columns=columns)
        self.jst.read_or_process(ctx)
        index = getattr(self.jst, "index", None)

        companies = self.companies.read_or_process(ctx)
        known_public = set(
            padded_krs(companies.loc[is_public(companies["is_public"]), "krs"])
        )

        self.hardcoded.process(ctx)
        found = classify(
            ledger_records(ledger),
            index,
            known_public,
            self.hardcoded.public_owner_regons,
            zip(companies["regon"], padded_krs(companies["krs"])),
            struck_off_krss(companies),
            self.hardcoded.public_owner_names,
            treasury_stakes(read_treasury_list(ctx)),
        )
        df = pd.DataFrame([asdict(row) for row in found], columns=columns)
        print(
            f"Publicly owned by the register: {len(df)} of {len(ledger)} entries; "
            f"{df['reason'].value_counts().to_dict() if len(df) else {}}"
        )
        return df
