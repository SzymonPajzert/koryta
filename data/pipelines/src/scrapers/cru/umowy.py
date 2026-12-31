"""CruUmowy -- the contracts, as one JSONL line each.

A fold of what `jobs.rejestr_umow` logged (`scrapers.cru.register`). A contract
is in the register if a listing names it. The newest answer about it counts: its
details, or no record at all once the register says it holds no such contract.
One not answered about yet has what the listing said of it.

`IncrementalJsonlPipeline` rather than `Pipeline`, because the base class
writes its output by handing `process()`'s DataFrame to pandas -- which would
mean holding two million contracts, with their parties, in memory at once. The
incremental base streams records through the dumper into a `.tmp` and renames
it into place at the end instead.
"""

import pandas as pd

from entities.cru import CruUmowa
from scrapers.article.pipelines.incremental import IncrementalJsonlPipeline
from scrapers.cru.records import build_stub, build_umowa
from scrapers.cru.register import STATUS_FAILED, details, listings, read_listing
from scrapers.stores import Context


class CruUmowy(IncrementalJsonlPipeline[CruUmowa]):
    """One record per CRU contract, with its parties nested."""

    filename = "cru_umowy"

    # ~2 kB a contract, so some 5 GB. Stays local, same as the article
    # pipelines: the log it is folded from is already in the shared cache.
    backup_to_shared_cache = False

    interrupt_exceptions = (InterruptedError,)

    # Identifiers with significant leading zeros. Without this, reading the
    # output back turns REGON "000524832" into the integer 524832.
    dtype = {
        "id_umowy": str,
        "zrodlo": str,
        "numer_umowy": str,
        "okres": str,
        "zamawiajacy_nazwa": str,
        "zamawiajacy_nip": str,
        "zamawiajacy_regon": str,
        "zamawiajacy_regon9": str,
        "data_zawarcia_umowy": str,
        "data_zakonczenia_umowy": str,
        "data_publikacji": str,
        "data_modyfikacji": str,
        "zaimportowano": str,
    }

    @property
    def output_class(self):
        return CruUmowa

    def process(self, ctx: Context) -> pd.DataFrame:
        self.prepare_temp_output()
        # The newest day first: what it says of a contract is what stands.
        by_day = sorted(listings(ctx).items(), key=lambda x: x[0][1], reverse=True)
        held = [ref for _, ref in by_day]
        # Listed and not written yet. Two million ids are all that is held at once.
        left = {row["idUmowy"] for ref in held for row in read_listing(ctx, ref).rows}
        full = gone = stubs = 0

        # Newest first: the first answer met about a contract is the one to keep.
        for read in details(ctx):
            if read.status == STATUS_FAILED or read.id_umowy not in left:
                continue
            left.remove(read.id_umowy)
            if read.body is None:
                gone += 1
                continue
            ctx.io.output_entity(build_umowa(read.body, read.read_at))
            full += 1

        for ref in held:
            listing = read_listing(ctx, ref)
            for row in listing.rows:
                if row["idUmowy"] in left:
                    left.remove(row["idUmowy"])
                    ctx.io.output_entity(build_stub(row, listing.listed_at))
                    stubs += 1

        # A cache hit prints nothing at all, so an explicit count is the only
        # way to tell "wrote the file" from "decided not to".
        print(
            f"CruUmowy: wrote {full} contracts, and {stubs} only listed so far; "
            f"{gone} are no longer in the register"
        )

        # The real output went through the dumper into the .tmp file, which
        # the base class renames into place. Returning rows here would make
        # pandas write the whole thing a second time.
        return pd.DataFrame()
