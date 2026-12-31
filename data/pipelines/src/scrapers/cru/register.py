"""What the contracts register answered, as `jobs.rejestr_umow` logged it.

Since 2026-07-01 public bodies publish their contracts in the Centralny Rejestr
Umów (CRU, https://rejestrumow.gov.pl). Its API lists the contracts of a day and
gives each one's details by id. The job asks; what came back is kept here, in
the shared cache, as parts that are written once and never rewritten:

- `LISTINGS`: the contracts the register named for one day, a part per day and
  kind, written only when it is whole: `<kind>/day=<day>/<run>.jsonl.gz`;
- `DETAILS`: its answer about each contract, one `DetailRead` a line:
  `date=<Warsaw date>/<run>-<seq>.jsonl.gz`.

Both hold the register's own JSON, so a field it adds or renames is a change to
the fold, not two million requests. `CruUmowy` is that fold.

A party to a contract can be a private person, so the log holds their names. It
stays in the private bucket.
"""

import gzip
import json
import math
import re
import typing
from collections.abc import Iterator, Mapping
from dataclasses import asdict, dataclass, field
from datetime import date

from scrapers.stores import CloudStorage, Context
from scrapers.stores.file import DownloadableFile

#: The two days the register lists contracts by: the one a contract was
#: published on, and the one its last change was. A contract that never changed
#: is only in the first; one changed again moves to the later day.
PUBLISHED = "published"
CHANGED = "changed"
KINDS = (PUBLISHED, CHANGED)

#: The register's first day.
FIRST_DAY = date(2026, 7, 1)

STATUS_OK = "ok"
#: The register holds no contract under this id: withdrawn since it was listed.
STATUS_NOT_FOUND = "not_found"
#: No answer. Asked again by the next run.
STATUS_FAILED = "failed"

_BUCKET = "koryta-pl-sharedcache"
LISTINGS = CloudStorage(
    prefix="jobs/rejestr_umow/listings/", bucket=_BUCKET, binary=True
)
DETAILS = CloudStorage(prefix="jobs/rejestr_umow/details/", bucket=_BUCKET, binary=True)

_LISTING_PART = re.compile(r"/listings/(\w+)/day=(\d{4}-\d{2}-\d{2})/[^/]+$")


@dataclass
class DetailRead:
    """One contract's details asked for once."""

    id_umowy: str
    #: ISO, Warsaw time.
    read_at: str
    status: str
    error: str | None = None
    run: str | None = None
    #: The register's answer as it came, for `STATUS_OK` only. The last field,
    #: so that `read_known` can read a line up to it.
    body: dict | None = None

    def to_line(self) -> str:
        return json.dumps(asdict(self))

    @staticmethod
    def from_line(line: str) -> "DetailRead":
        return DetailRead(**json.loads(line))


@dataclass
class Listing:
    """Every contract the register named for one day."""

    kind: str
    day: str
    listed_at: str
    run: str
    #: As the register sent them: the id, the buyer, the dates, the value, the
    #: subject and the status, but none of the other parties.
    rows: list[dict]

    @property
    def part_name(self) -> str:
        return f"{LISTINGS.prefix}{self.kind}/day={self.day}/{self.run}.jsonl.gz"

    def to_bytes(self) -> bytes:
        head = {k: v for k, v in vars(self).items() if k != "rows"}
        lines = "".join(json.dumps(line) + "\n" for line in (head, *self.rows))
        # mtime=0: the same listing is the same bytes, as `create_object` needs
        # to tell a write it repeats from a name used twice.
        return gzip.compress(lines.encode(), mtime=0)

    @staticmethod
    def from_bytes(data: bytes) -> "Listing":
        head, *rows = map(json.loads, _lines(data))
        return Listing(**head, rows=rows)


def _lines(data: bytes) -> list[str]:
    return gzip.decompress(data).decode().splitlines()


def _parts(ctx: Context, log: CloudStorage) -> list[DownloadableFile]:
    """A log's parts, oldest first: their names begin with the day, then the
    run, whose id is a time, then the number within it."""
    refs = typing.cast(typing.Iterable[DownloadableFile], ctx.io.list_files(log))
    return sorted(refs, key=lambda ref: ref.url)


def details(ctx: Context) -> Iterator[DetailRead]:
    """Every answer about a contract, the newest first."""
    for ref in reversed(_parts(ctx, DETAILS)):
        for line in reversed(_lines(ctx.io.read_data(ref).read_bytes())):
            yield DetailRead.from_line(line)


@dataclass
class Known:
    """What the log says of each contract it was asked about."""

    #: The day of the newest answer, "not found" included.
    answered: dict[str, str] = field(default_factory=dict)
    #: Asked about since, and no answer came: the longest ago first.
    failed: dict[str, None] = field(default_factory=dict)

    def note(self, id_umowy: str, status: str, day: str) -> None:
        self.failed.pop(id_umowy, None)
        if status == STATUS_FAILED:
            self.failed[id_umowy] = None
        else:
            self.answered[id_umowy] = day


def read_known(ctx: Context) -> Known:
    known = Known()
    days: dict[str, str] = {}
    for ref in _parts(ctx, DETAILS):
        for line in _lines(ctx.io.read_data(ref).read_bytes()):
            # The answer is most of the line, and only its day matters here.
            head = json.loads(line.partition(', "body": ')[0] + "}")
            day = head["read_at"][:10]
            known.note(head["id_umowy"], head["status"], days.setdefault(day, day))
    return known


def listings(ctx: Context) -> dict[tuple[str, str], DownloadableFile]:
    """The part holding each listing, by kind and day; the newest if several."""
    held = {}
    for ref in _parts(ctx, LISTINGS):
        if match := _LISTING_PART.search(ref.url):
            held[match[1], match[2]] = ref
    return held


def read_listing(ctx: Context, ref: DownloadableFile) -> Listing:
    return Listing.from_bytes(ctx.io.read_data(ref).read_bytes())


def owed(listing: Listing, answered: Mapping[str, str]) -> dict[str, float]:
    """The contracts of a listing that have to be asked about, with their worth.

    The ones never answered, or answered before the day of the listing. The
    register gives the day of a change and not the hour, so of those changed
    that day also the ones answered on it: the answer may be the older.

    One whose value is withheld may be worth anything, and counts as infinity.
    """
    waiting = {}
    for row in listing.rows:
        day = answered.get(row["idUmowy"], "")
        if day < listing.day or (day == listing.day and listing.kind == CHANGED):
            worth = row.get("wartoscPrzedmiotuUmowy")
            waiting[row["idUmowy"]] = math.inf if worth is None else worth
    return waiting
