import argparse
import dataclasses
from collections import Counter
from functools import cached_property

import numpy as np
import pandas as pd

from analysis.interesting import Companies
from analysis.payloads.site import SiteSnapshot
from entities.company import Owner, display_name, on_the_treasury_list
from entities.company_bodies import supervisory_body
from entities.company_categories import categories_for
from scrapers.koryta.download import KorytaCompanies
from scrapers.krs.list import CompaniesKRS
from scrapers.krs.odpis_history import KrsOdpisEntries
from scrapers.krs.public_bodies import KOWR, KZN
from scrapers.krs.researched_owners import seat_pay
from scrapers.krs.stakes import percent
from scrapers.map.jst import SKARB_PANSTWA
from scrapers.stores import Context, Pipeline


def add_register_fields(payload: dict, form: str | None, organ) -> None:
    """The two register fields the site holds for display and nothing else.

    `legal_form` is `formaPrawna` verbatim; `supervisory_organ` is what
    `dzial2.organNadzoru` names, normalised by `scrapers.krs.organs`. Neither
    decides anything - `supervisory_body`, set beside them, is what the site
    excludes an unpaid seat by. Kept apart deliberately: the organ is finer, and
    can name a komisja rewizyjna, but it is absent for 719 of the 1,192 SPZOZ in
    the crawl, so it can say a board is unpaid and never that one is paid.

    Omitted rather than sent empty when KRS did not say. The ingest writes a
    revision wholesale, so a key present and empty clears whatever the node
    already holds, and for a company no odpis was ever read for that would be
    a guess dressed as an answer. `supervisory_body` is the exception and
    sends "" on purpose: it is derived, so it always has an answer.
    """
    if form:
        payload["legal_form"] = form
    if isinstance(organ, str) and organ.strip():
        payload["supervisory_organ"] = organ.strip()


def read_an_odpis(row: dict) -> bool:
    """Whether the register's current extract of the company was read.

    `CompaniesKRS` records an `api-krs` source for a company only when the
    newest answer api-krs gave was an odpis. A company struck off answers 204
    and one in neither register 404, both stored as "Not Found", and one never
    asked has nothing stored at all - and in each case nothing was read that
    could say who owns it.
    """
    sources = row.get("sources")
    if not isinstance(sources, (list, np.ndarray)):
        return False
    return any(
        isinstance(source, dict) and source.get("source") == "api-krs"
        for source in sources
    )


def add_is_public(payload: dict, row: dict) -> None:
    """Whether the public sector owns the company, where anything says so.

    `true` is always sent: it comes from an owner the register names, from
    REGON's ownership code, from a hardcoded list or from a public parent, and
    any of those is evidence. `false` is sent only over an odpis that was read
    and named no public owner. Without one it is a default rather than an
    answer, and sending it flipped MAZOWIECKI REGIONALNY FUNDUSZ POŻYCZKOWY
    (0000224180), public on the site since August, to private once api-krs
    began answering 204 for it: the ingest writes `is_public` over anything
    not marked `isPublicSource: "manual"`. Left out, the stored flag stands.
    """
    is_public = row.get("is_public")
    if isinstance(is_public, (bool, np.bool_)) and is_public:
        payload["is_public"] = True
    elif read_an_odpis(row):
        payload["is_public"] = False


def add_seat_pay(payload: dict, krs: object) -> None:
    """Whether a seat at the company is paid, and why, as the ingest takes it.

    "paid" or "unpaid" with the reason where the pipelines know
    (`researched_owners.seat_pay`), and "" where they do not, which withdraws
    an answer they gave before: the uploader drops a None. The ingest never
    writes over an answer a person gave on the site.
    """
    pay = seat_pay(krs)
    if pay is None:
        payload["paid_seats"] = ""
        payload["paid_seats_reason"] = ""
    else:
        payload["paid_seats"] = "paid" if pay.paid else "unpaid"
        payload["paid_seats_reason"] = pay.reason


#: The bodies that own companies outside KRS and TERYT, under the names
#: `Owner.teryt` holds. The ingest knows each one's page (`OWNER_BODIES` in
#: company.post.ts).
OWNER_BODIES = (SKARB_PANSTWA, KOWR, KZN)


def owner_rows(entries: object) -> list[dict]:
    """The owners an output lists that name anybody, each as a dict."""
    if hasattr(entries, "tolist"):  # a numpy array, off a frame
        entries = entries.tolist()
    if not isinstance(entries, list):
        return []
    rows = [dataclasses.asdict(e) if isinstance(e, Owner) else e for e in entries]
    return [r for r in rows if isinstance(r, dict) and (r.get("krs") or r.get("teryt"))]


def owner_key(entry: dict) -> str:
    """What a payload names an owner by: its KRS number, its TERYT code, or its
    name among `OWNER_BODIES`."""
    if entry.get("krs"):
        return str(entry["krs"]).zfill(10)
    return str(entry["teryt"])


def split_owners(entries: object) -> tuple[list[str], list[str], bool]:
    """Owners as the ingest takes them: KRS numbers, TERYT codes, the Treasury.

    A company by its KRS number, a gmina, powiat or województwo by the TERYT
    code its name resolved to, and the Treasury, which rides in on `teryt` as
    `SKARB_PANSTWA` but is no territory, as a flag the ingest resolves to the
    site's own „Skarb Państwa” node. Read off an output, so the list may come
    back as an array and its entries as dicts.

    Here rather than in `entities.company`, beside `Owner`: it needs the
    `SKARB_PANSTWA` sentinel from `scrapers.map.jst`, and the layers contract in
    pyproject.toml keeps `entities` from importing `scrapers`. `uploader`, which
    sits outside the contract, imports it from here.
    """
    krss: list[str] = []
    teryts: list[str] = []
    skarb_panstwa = False
    for entry in owner_rows(entries):
        key = owner_key(entry)
        if entry.get("krs"):
            krss.append(key)
        elif key == SKARB_PANSTWA:
            skarb_panstwa = True
        elif key not in OWNER_BODIES:
            teryts.append(key)
    return krss, teryts, skarb_panstwa


def add_owners(payload: dict, parents: object, former_parents: object) -> None:
    """Who owns the company, with what stake, and which public owner it had
    before it was sold.

    The stakes go beside the owners, by the same names, and only the stated
    ones: an owner without one the site lists as it did before it knew any. The
    former owners go apart from the owners, so that a site which does not know
    the field yet draws none of them as an owner.
    """
    payload["owners"], payload["owner_teryts"], payload["owner_skarb_panstwa"] = (
        split_owners(parents)
    )
    rows = owner_rows(parents)
    bodies = [owner_key(row) for row in rows if owner_key(row) in (KOWR, KZN)]
    if bodies:
        payload["owner_bodies"] = bodies
    shares: dict[str, float] = {}
    for row in rows:
        share = percent(row.get("share"))
        if share is not None:
            shares.setdefault(owner_key(row), share)
    if shares:
        payload["owner_shares"] = shares
    former = []
    for row in owner_rows(former_parents):
        key = owner_key(row)
        kind = "krs" if row.get("krs") else "body" if key in OWNER_BODIES else "teryt"
        if row.get("until"):
            former.append({kind: key, "until": row["until"]})
    if former:
        payload["former_owners"] = former


def wiki_categories(row: dict) -> list[str]:
    """The categories of the company's Wikipedia article, as `Companies` read
    them - see `entities.company_categories.categories_for` for what of them
    is used."""
    categories = row.get("wiki_categories")
    return list(categories) if isinstance(categories, (list, np.ndarray)) else []


def add_wikipedia(payload: dict, article) -> None:
    """The company's own Wikipedia article, as `Companies` matched it.

    Omitted rather than sent empty, on the terms `legal_form` is: a company
    with no article this run may carry one a reader linked by hand, and the
    ingest writes a revision wholesale.
    """
    if isinstance(article, str) and article.strip():
        payload["wikipedia"] = article.strip()


def row_krs(row: dict) -> str | None:
    """The row's KRS number with its leading zeros, or None when it has none."""
    krs = row.get("krs")
    if krs is None or (isinstance(krs, float) and np.isnan(krs)):
        return None
    return str(krs).zfill(10)


def live_krss(krs_companies: pd.DataFrame) -> set[str]:
    """The KRS numbers `CompaniesKRS` holds and does not call struck off.

    An output with no `struck_off` column cannot tell, and gets an error rather
    than a page for every struck-off company in it. One built without the odpis
    seats has rejestr.io's word alone, and misses a company struck off since -
    see `struck_off_by_odpis`."""
    if "struck_off" not in krs_companies.columns:
        raise ValueError(
            "company_krs has no struck_off column, so nothing says which "
            "companies the register has struck off: rebuild CompaniesKRS"
        )
    return {
        str(krs).zfill(10)
        for krs, struck in zip(krs_companies["krs"], krs_companies["struck_off"])
        if isinstance(krs, str) and isinstance(struck, (bool, np.bool_)) and not struck
    }


#: The entry that takes a company out of the KRS. "WYKREŚLENIE Z REJESTRU ..."
#: only moves it from one of its registers to the other.
STRUCK_OFF_THE_KRS = "WYKREŚLENIE Z KRAJOWEGO REJESTRU SĄDOWEGO"


def struck_off_by_odpis(entries: pd.DataFrame) -> set[str]:
    """The KRS numbers whose newest entry in `KrsOdpisEntries` strikes the
    company off."""
    newest = entries.sort_values("entry_date", kind="stable").groupby("krs").tail(1)
    struck = newest["description"].str.startswith(STRUCK_OFF_THE_KRS, na=False)
    return set(newest.loc[struck, "krs"])


def owners_first(payloads: list[dict]) -> list[dict]:
    """The payloads with each company before the ones it owns or founded.

    The ingest draws an owner's edge only from a page that exists and skips the
    rest (`drawOwners` in company.post.ts), so a company created before its
    owner would not show it. Otherwise in the order given; an ownership cycle
    goes as it came."""
    krss = {payload["krs"] for payload in payloads}
    placed: set[str] = set()
    ordered: list[dict] = []
    pending = list(payloads)
    while pending:
        ready = [
            payload
            for payload in pending
            if all(
                owner in placed or owner not in krss or owner == payload["krs"]
                for owner in [*payload["owners"], *payload["founders"]]
            )
        ] or pending
        ordered += ready
        placed |= {payload["krs"] for payload in ready}
        pending = [payload for payload in pending if payload["krs"] not in placed]
    return ordered


def company_payload(row: dict, krs: str) -> dict:
    """The ingest payload for one `Companies` row, under `krs`."""
    name = row.get("name")
    # Before the town goes after it: the status is read off its end.
    register_name = name if isinstance(name, str) else None
    if not isinstance(name, str) or not name:
        name = krs
    else:
        city = row.get("city")
        name = display_name(name, city if isinstance(city, str) else None, krs)

    activity = row.get("activity")
    if not isinstance(activity, (list, np.ndarray)):
        activity = []

    form = row.get("form")
    form = form if isinstance(form, str) and form.strip() else None

    # Who owns it, split the way the ingest takes them: a company owner
    # by KRS, a gmina/powiat/wojewodztwo by the TERYT code its register
    # name resolved to. This pipeline used to emit neither, so no
    # ownership edge was ever written for a company already on the site
    # - which is why 3,927 of 4,024 of them had exactly one `owns` edge
    # and it was the seat.
    # The Treasury rides in on `teryt` because it has no KRS, but it is
    # not a territory and the ingest must not look it up as one - see
    # `company_from_api_krs`. Split out into a flag the ingest resolves
    # to the site's own "Skarb Panstwa" node.
    owners: dict = {}
    add_owners(owners, row.get("parents"), row.get("former_parents"))
    founders, founder_teryts, founder_skarb_panstwa = split_owners(
        row.get("founded_by")
    )

    payload = {
        "krs": krs,
        "name": name,
        "activity": list(activity),
        "categories": categories_for(
            krs,
            list(activity),
            form,
            wiki_categories(row),
            treasury=on_the_treasury_list(row.get("treasury_share")),
            name=register_name,
        ),
        "supervisory_body": supervisory_body(form, row.get("supervisory_organ")),
        **owners,
        # Who set it up, where a public body did, split the same way.
        # The ingest draws these as ownership edges marked `founder`,
        # which the site lists under „Właściciele” as the founder.
        "founders": founders,
        "founder_teryts": founder_teryts,
        "founder_skarb_panstwa": founder_skarb_panstwa,
    }
    add_is_public(payload, row)
    add_seat_pay(payload, krs)
    add_register_fields(payload, form, row.get("supervisory_organ"))
    add_wikipedia(payload, row.get("wikipedia"))

    teryt_code = row.get("teryt_code")
    if isinstance(teryt_code, str) and teryt_code.strip():
        payload["teryt_code"] = teryt_code.strip()
    return payload


class CompaniesPayloads(Pipeline):
    """Emits ingest payloads for companies already submitted to koryta.pl.

    Joins the enriched `Companies` data (PKD `activity`, the `is_public`
    spółka-publiczna flag, the register's `form`, and the `supervisory_organ`
    it names) with the set of companies already on the site
    (`KorytaCompanies`), so a migration re-submits only companies that already
    exist.

    The payloads carry `categories`, worked out here by
    `entities.company_categories`. The site used to derive them itself from the
    `activity` codes in the payload, which put the whole mapping - two vintages
    of PKD, and an override list for the companies neither vintage places
    correctly - behind a frontend constant that nothing could test against the
    register. A category a person has edited on the site is not overwritten:
    the ingest endpoint skips any node carrying `categoriesSource: "manual"`.

    They also carry `supervisory_body`, from `entities.company_bodies`: the
    243 SPZOZ hospitals are supervised by a rada spoleczna rather than a rada
    nadzorcza, and a seat on one is unpaid, so the site has to be able to tell
    those seats apart from the board seats it counts as employment.

    Beside it, and not to be confused with it, go `legal_form` - the register's
    `formaPrawna` verbatim - and `supervisory_organ`, the organ `dzial2` itself
    names, normalised by `scrapers.krs.organs`. Those two are what
    /eksploruj/szpitale reports a hospital's board by, and they are reporting
    only: `supervisory_organ` is "brak" for 719 of the 1,192 SPZOZ in the
    crawl, because a rada spoleczna is created by statute and often never
    filed, so it can say a board is unpaid but never that one is paid. The
    rule stays with `supervisory_body`, which reads the form and turns to the
    organ only for a body struck off, whose form is gone.

    What one body's own statute says about pay goes as `paid_seats`, with the
    reason beside it (`add_seat_pay`): a seat on an association of public
    bodies is unpaid unless its statute pays it (decision on 2026-11-19). The
    site counts no post there, and a person can change the answer on the page.

    The payloads carry `teryt_code`, which the uploader maps to the `teryt`
    field the ingest endpoint links a company to its region with. They also
    carry `owners` and `owner_teryts`, so the ownership the register records is
    finally drawn: 964 shareholder entries name a company by KRS and 1,675 name
    a gmina, powiat, wojewodztwo or the Skarb Panstwa. Location edges used to
    be left out too, because the endpoint allocated a random id per edge and
    re-running duplicated them; it now derives the id from the link itself and
    skips edges that already exist, so this is safe to re-run.

    Beside the owners go `owner_shares`, the stake each holds where somebody
    states it, and `former_owners`, the public owners a company had before it was
    sold, each with the day it left (`add_owners`).

    Where `Companies` matched the company's own Polish Wikipedia article, the
    payload carries its address as `wikipedia`, which the site links from the
    company's page the way it links a person's. The article stands in for the
    register in two places as well, both only where the register is silent:
    its infobox's owners become `owners`, `owner_teryts` and
    `owner_skarb_panstwa` for a spolka akcyjna the register lists no
    shareholder of, and its categories place a company no PKD code does - see
    `wiki_owners` in `analysis.interesting` and `categories_for`.

    With `--public-without-page` it emits the companies the site does not have
    instead: every public one with no page, so that an upload makes each a page
    (`company.post.ts` creates one for a KRS number it does not know). Without
    it a public company gets a page only when the people import uploads
    somebody who works there. Only the companies the register has not struck
    off; an SPZOZ is one of them (decision on 2026-12-23) - see `without_page`.
    """

    volatile = True
    filename = None

    companies: Companies

    @cached_property
    def args(self):
        parser = argparse.ArgumentParser()
        parser.add_argument(
            "--koryta-date",
            help="Date (YYYY-MM-DD) of the koryta.pl export listing already "
            "submitted companies, and holding what they say for "
            "--only-changed. Defaults to the latest available export.",
            default=None,
        )
        parser.add_argument(
            "--only-changed",
            help="Emit only the companies whose payload would write something "
            "koryta.pl does not already hold. Every company here is one the "
            "site already has, so on a quiet day that is most of them.",
            default=False,
            required=False,
            action=argparse.BooleanOptionalAction,
        )
        parser.add_argument(
            "--public-without-page",
            help="Emit the public companies koryta.pl has no page for, in "
            "place of the ones it has, so that an upload creates their pages: "
            "those the register has not struck off, owners first.",
            default=False,
            required=False,
            action=argparse.BooleanOptionalAction,
        )
        return parser.parse_known_args()[0]

    def only_changed(self, ctx: Context, payloads: list[dict]) -> list[dict]:
        """The payloads that would write something, and a note of what.

        Every company here is one the site already holds, and most runs learn
        nothing about most of them: the register has not moved and the
        categories are worked out from codes that have not moved either. The
        ingest declines to write those - see `revisionChangesNothing` in
        `frontend/server/utils/revisions.ts` - but declining still costs a
        request and a lookup each, and the uploader sleeps 0.3s between them.

        Deciding it here rather than in the uploader is what makes the saving
        real: a payload dropped here is never sent. `SiteSnapshot` replays the
        ingest's own rules against the nightly export, and errs towards keeping
        a payload wherever the two could disagree - the server-side guard is
        what makes that cheap, because a payload sent needlessly now costs a
        request and no write.
        """
        snapshot = SiteSnapshot.read(ctx, self.args.koryta_date)

        changed = []
        reasons: Counter[str] = Counter()
        for payload in payloads:
            payload_reasons = snapshot.company_changes(payload)
            if not payload_reasons:
                continue
            changed.append(payload)
            reasons.update(payload_reasons)

        print(
            f"{len(changed)} of {len(payloads)} payloads differ from "
            f"koryta.pl; dropping {len(payloads) - len(changed)} that would "
            f"write nothing. What the rest would write:"
        )
        for reason, count in reasons.most_common():
            print(f"  {count:6d}  {reason}")
        return changed

    def process(self, ctx: Context):
        payloads = self.build(ctx)
        if self.args.only_changed:
            payloads = self.only_changed(ctx, payloads)

        # Counted and printed because the failure mode here is silence: when
        # `Companies` dropped `parents`, every payload came out with two empty
        # lists and the run reported nothing wrong. A zero on either of these is
        # worth noticing - the register names a company owner for 837 of the
        # companies on the site and a JST owner for 1,354. Counted over what is
        # left after `--only-changed`, so the line describes what is emitted.
        with_teryt = sum(1 for p in payloads if p.get("teryt_code"))
        with_owners = sum(1 for p in payloads if p["owners"])
        with_jst = sum(1 for p in payloads if p["owner_teryts"])
        with_skarb = sum(1 for p in payloads if p["owner_skarb_panstwa"])
        with_shares = sum(1 for p in payloads if p.get("owner_shares"))
        with_former = sum(1 for p in payloads if p.get("former_owners"))
        with_wikipedia = sum(1 for p in payloads if p.get("wikipedia"))
        with_founder = sum(
            1
            for p in payloads
            if p["founders"] or p["founder_teryts"] or p["founder_skarb_panstwa"]
        )
        print(
            f"Emitting {len(payloads)} company payloads "
            f"({with_teryt} with a TERYT code, {with_owners} with a company "
            f"owner, {with_jst} with a JST owner, {with_skarb} owned by the "
            f"Treasury, {with_shares} with an owner's stake, {with_former} "
            f"sold by a public owner, {with_founder} with a public founder, "
            f"{with_wikipedia} with a Wikipedia article)"
        )
        if not payloads:
            return pd.DataFrame(
                columns=[
                    "krs",
                    "name",
                    "activity",
                    "categories",
                    "supervisory_body",
                    "paid_seats",
                    "paid_seats_reason",
                    "is_public",
                    "owners",
                    "owner_teryts",
                    "owner_skarb_panstwa",
                    "owner_bodies",
                    "owner_shares",
                    "former_owners",
                    "founders",
                    "founder_teryts",
                    "founder_skarb_panstwa",
                    "teryt_code",
                    "legal_form",
                    "supervisory_organ",
                    "wikipedia",
                ]
            )
        return pd.DataFrame.from_records(payloads)

    def build(self, ctx: Context) -> list[dict]:
        """A payload for every company the site has a page for, whatever it
        would change: `process` before `--only-changed`. The night's company
        import (`jobs.company_import`) calls it too, and judges what each
        payload would write itself.

        With `--public-without-page`, one for each company `without_page`
        picks instead, owners first."""
        # TODO this should be a field and dependency
        submitted_df = KorytaCompanies(self.args.koryta_date).read_or_process(ctx)
        submitted_krs = {
            str(krs).zfill(10) for krs in submitted_df["krs"].dropna().tolist()
        }
        print(f"{len(submitted_krs)} companies already submitted to koryta.pl")

        rows = self.companies.read_or_process(ctx).to_dict(orient="records")
        if self.args.public_without_page:
            new = self.without_page(ctx, rows, submitted_df)
            return owners_first([company_payload(row, krs) for krs, row in new])

        payloads = []
        for row in rows:
            krs = row_krs(row)
            if krs is not None and krs in submitted_krs:
                payloads.append(company_payload(row, krs))
        return payloads

    def without_page(
        self, ctx: Context, rows: list[dict], submitted: pd.DataFrame
    ) -> list[tuple[str, dict]]:
        """The public companies of `rows` koryta.pl has no page for, with their
        KRS numbers, leaving out those struck off by `CompaniesKRS` or by
        their odpis, those `CompaniesKRS` does not hold, and any with no name to
        give the page.

        A page counts under its KRS number trimmed: a few hold theirs with a
        leading space, which the ingest's exact lookup misses, so a payload for
        one would make a second page."""
        on_site = {
            str(krs).strip().zfill(10) for krs in submitted["krs"].dropna().tolist()
        }
        live = live_krss(CompaniesKRS().read_or_process(ctx))
        live -= struck_off_by_odpis(KrsOdpisEntries().read_or_process(ctx))

        new: list[tuple[str, dict]] = []
        left_out: Counter[str] = Counter()
        for row in rows:
            krs = row_krs(row)
            is_public = row.get("is_public")
            if krs is None or krs in on_site:
                continue
            if not (isinstance(is_public, (bool, np.bool_)) and is_public):
                continue
            name = row.get("name")
            if krs not in live:
                left_out["struck off or not in company_krs"] += 1
            elif not isinstance(name, str) or not name.strip():
                left_out["with no name"] += 1
            else:
                new.append((krs, row))
        print(
            f"{len(new) + left_out.total()} public companies have no page on "
            f"koryta.pl; emitting {len(new)}, leaving out "
            + (", ".join(f"{n} {why}" for why, n in left_out.most_common()) or "none")
        )
        return new
