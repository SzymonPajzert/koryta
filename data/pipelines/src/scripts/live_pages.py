"""Load the live pages of a Firestore export into this machine's emulator.

    .venv/bin/python -m scripts.live_pages \\
        ~/.cache/koryta/firestore-export/date=<newest>

`npm run preview:prod-data` in frontend/ runs it. With the whole export, which
`npm run dev:prod-data` imports, a person's page can take over a minute: the
emulator has no indexes, so every lookup reads all the relations, and most of
them join drafts.

Left out: drafts and what hangs on them, votes, extractions, the audit log,
and what readers reported or answered. The verdicts given on /qa are loaded, so
that its list opens on what is new on a branch.
"""

import argparse
import datetime
import itertools
import os
from collections.abc import Collection
from concurrent.futures import ProcessPoolExecutor
from functools import cache, partial
from pathlib import Path

from google.cloud import firestore
from leveldb_export import parse_leveldb_documents  # type: ignore

from analysis.payloads.site import is_live

#: No project of this name exists, so a mistake here cannot reach the site's.
PROJECT = "demo-koryta-pl"
DATABASE = "koryta-pl"
EMULATOR = "127.0.0.1:8080"

#: What is loaded beside `nodes`, which come first: the rest hangs on them.
COLLECTIONS = (
    "edges",
    "revisions",
    "notes",
    "comments",
    "stats",
    "declarationPublications",
    "declarationCandidacies",
    "declarationLinks",
    "declarationExtracts",
    "qaChecks",
)

WORKERS = 8


def is_kept(collection: str, doc: dict, live: Collection[str]) -> bool:
    """Whether a document is loaded, `live` being the ids of the loaded pages."""
    match collection:
        case "nodes":
            return is_live(doc)
        case "edges":
            ends = (doc.get("source"), doc.get("target"))
            return not doc.get("deleted") and all(end in live for end in ends)
        case "revisions":
            return doc.get("node_id") in live
        case "notes":
            return doc.get("nodeId") in live
        case "stats":
            # Up to 900 KB each, and only the server on Cloud Run reads them.
            return doc.get("type") != "storedAggregate"
    return True


@cache
def database() -> firestore.Client:
    """This process's connection to the emulator."""
    os.environ["FIRESTORE_EMULATOR_HOST"] = EMULATOR
    return firestore.Client(project=PROJECT, database=DATABASE)


def as_written(value):
    """An exported value in the types the Firestore client writes."""
    if isinstance(value, dict):
        return {key: as_written(item) for key, item in value.items()}
    if isinstance(value, list):
        return [as_written(item) for item in value]
    if isinstance(value, datetime.datetime):
        return value.replace(tzinfo=datetime.UTC)
    # A reference to another document is exported as a datastore key.
    if hasattr(value, "id_or_name"):
        return database().document(value.kind(), value.id_or_name())
    return value


def load(shard: Path, live: Collection[str] = ()) -> list[str]:
    """Write a shard's documents that are kept, and return their ids."""
    db = database()
    collection = shard.parent.name.removeprefix("kind_")
    ids = []
    for docs in itertools.batched(parse_leveldb_documents(str(shard)), 100):
        batch = db.batch()
        for doc in docs:
            doc_id = doc.pop("_key")["name"]
            if is_kept(collection, doc, live):
                batch.set(db.document(collection, doc_id), as_written(doc))
                ids.append(doc_id)
        batch.commit()
    return ids


def main() -> None:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument("export", type=Path, help="holds all_namespaces/")
    export = parser.parse_args().export

    def shards(collection: str) -> list[Path]:
        return sorted(export.glob(f"all_namespaces/kind_{collection}/output-*"))

    with ProcessPoolExecutor(WORKERS) as pool:

        def load_all(collection: str, live: Collection[str] = ()) -> list[str]:
            # `live` is sent along with every chunk, hence not one shard each.
            loaded = pool.map(
                partial(load, live=live), shards(collection), chunksize=16
            )
            ids = list(itertools.chain.from_iterable(loaded))
            print(f"{collection}: {len(ids)}", flush=True)
            return ids

        live = frozenset(load_all("nodes"))
        if not live:
            raise SystemExit(f"no live page in {export}")
        for collection in COLLECTIONS:
            load_all(collection, live)


if __name__ == "__main__":
    main()
