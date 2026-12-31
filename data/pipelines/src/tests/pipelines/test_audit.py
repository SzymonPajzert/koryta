"""The ``audit`` collection actually records what administrators decided.

Approving a revision and publishing a page are the two decisions that settle
what the public sees, and until `server/utils/audit.ts` they left no usable
record: approval was written onto the revision as ``review_user``, which holds
only the latest verdict, and publication was written nowhere at all. Both now
file an entry here.

A log nobody checks rots in a particular way - it keeps being written while
quietly ceasing to mean anything, because nothing reads it back. These tests
read it back against the data it claims to describe: an entry that names a
document which does not exist, or a revision belonging to somebody else, is a
log that has come loose from what happened.

The collection did not exist before this shipped, and `read_collection` returns
an empty list for a collection the export has no directory for. So this file
passes vacuously against any export without it - which is deliberate, and is
why `test_audit_log_is_written_once_pages_are_being_published` states the
condition under which emptiness is itself the failure.

And every export so far has been without it. The scheduled export names the
collections it takes, and `audit` was not among them until 2026-10, so that
test failed every night accusing `recordAudit` of a write nobody had checked:
the log was there, the export was not looking. It now skips while the export
lacks the collection, and has teeth from the first export that has it.

Reading the export needs credentials and a download, so the whole file is
marked ``e2e`` and deselected by default. Run it with::

    .venv/bin/pytest -m e2e src/tests/pipelines/test_audit.py
"""

import datetime

import pytest

from scrapers.koryta.snapshot import reference_id

#: Reads the production export rather than a fixture, which is what `e2e`
#: marks: a test that needs state this repository does not carry.
pytestmark = pytest.mark.e2e

# From `shared/audit.ts`. Kept as a literal rather than parsed out of the
# TypeScript so that adding an action there has to be a deliberate change here
# too - a new kind of admin decision is exactly the thing worth noticing.
# `delete`, `merge` and `split` joined it there without joining this list, and
# would have read as malformed entries the first night the log was exported.
# `restore` joined both at once, before the first run of
# scripts/migrate/restore-removed-edges.ts files one.
AUDIT_ACTIONS = {
    "approve",
    "reject",
    "publish",
    "unpublish",
    "delete",
    "merge",
    "split",
    "restore",
}

#: The actions that always name a revision: the two that settle one, a
#: removal, which `/api/edges/delete` files as a revision of its own, and a
#: restore, which takes the removal back with one.
REVISION_ACTIONS = {"approve", "reject", "delete", "restore"}

#: The actions that name one only sometimes. A publication changes who may see
#: a page rather than what it says, and `/api/nodes/publish` files it bare -
#: but one filed in the same step as an approval ("zatwierdź i opublikuj", a
#: relation published from the queue) names the revision it went out with.
#: `merge` and `split` name none: they move relations, not revisions.
SOMETIMES_REVISION_ACTIONS = {"publish", "unpublish"}

AUDIT_COLLECTIONS = {"nodes", "edges"}


@pytest.fixture(scope="session")
def audit(snapshot):
    return snapshot.collection("audit")


def sample(items, limit=5):
    """The first few offenders, for a message that fits on a screen."""
    listed = list(items)[:limit]
    return ", ".join(str(item) for item in listed)


def test_every_entry_names_a_known_action(audit):
    """An entry whose action nobody recognises cannot be read back.

    The statistics page counts every document in this collection as one admin
    decision, so a malformed entry is not skipped - it is silently counted as
    something that happened.
    """
    unknown = [
        (entry["id"], entry.get("action"))
        for entry in audit
        if entry.get("action") not in AUDIT_ACTIONS
    ]

    assert not unknown, (
        f"{len(unknown)}/{len(audit)} audit entries carry an action outside "
        f"{sorted(AUDIT_ACTIONS)}, as (id, action): {sample(unknown)}"
    )


def test_every_entry_names_who_decided_and_when(audit):
    """The two fields the log exists for, plus the one the timeline reads.

    ``at`` is an ISO 8601 string rather than a Timestamp because the activity
    scan is a range query on it (`collectAdminDecisions`). Firestore compares
    strings lexicographically, so a differently-shaped timestamp does not raise
    - it sorts somewhere arbitrary and drops out of the window, and the decision
    it recorded stops appearing on the statistics page.
    """
    malformed = []
    for entry in audit:
        user = entry.get("user")
        at = entry.get("at")
        if not isinstance(user, str) or not user:
            malformed.append((entry["id"], "user", user))
            continue
        if not isinstance(at, str):
            malformed.append((entry["id"], "at", at))
            continue
        try:
            datetime.datetime.fromisoformat(at.replace("Z", "+00:00"))
        except ValueError:
            malformed.append((entry["id"], "at", at))

    assert not malformed, (
        f"{len(malformed)}/{len(audit)} audit entries cannot say who decided "
        f"or when, as (id, field, value): {sample(malformed)}"
    )


def test_only_revision_decisions_name_a_revision(audit):
    """`revision_id` is present for the actions that settle one, and only there.

    Both directions matter. An approval with no revision does not say what was
    approved; a merge carrying one implies a revision explains where the
    relations went, which none does. A publication is the one action that may
    go either way - see `SOMETIMES_REVISION_ACTIONS`.
    """
    wrong = [
        (entry["id"], entry.get("action"), entry.get("revision_id"))
        for entry in audit
        if entry.get("action") not in SOMETIMES_REVISION_ACTIONS
        and (entry.get("revision_id") is not None)
        != (entry.get("action") in REVISION_ACTIONS)
    ]

    assert not wrong, (
        f"{len(wrong)}/{len(audit)} audit entries disagree with their action "
        f"about naming a revision, as (id, action, revision_id): {sample(wrong)}"
    )


def test_every_entry_points_at_a_document_that_exists(audit, snapshot):
    """The target has to be real, in the collection the entry names.

    ``node_id`` on a revision holds the target's id whether the target is a node
    or an edge, which is why the entry carries the collection separately. If it
    named the wrong one, the log would describe decisions about documents that
    do not exist.
    """
    known = {
        name: {document["id"] for document in snapshot.collection(name)}
        for name in AUDIT_COLLECTIONS
    }

    dangling = []
    for entry in audit:
        collection = entry.get("collection")
        if collection not in AUDIT_COLLECTIONS:
            dangling.append((entry["id"], collection, entry.get("target_id")))
            continue
        target = reference_id(entry.get("target_id"))
        if target not in known[collection]:
            dangling.append((entry["id"], collection, target))

    assert not dangling, (
        f"{len(dangling)}/{len(audit)} audit entries point at a document that "
        f"is not in the collection they name, as (id, collection, target_id): "
        f"{sample(dangling)}"
    )


def test_every_settled_revision_belongs_to_the_document_it_settled(audit, snapshot):
    """An entry that names a revision must name one *of the target it claims*.

    This is what tells a log that records real decisions from one that records
    plausible-looking noise: the two ids in an entry have to agree with each
    other and with the revision itself. They are written from one place
    (`recordAudit`, in the same batch as the change), so disagreement means the
    write path has come apart.
    """
    revisions = {
        document["id"]: document for document in snapshot.collection("revisions")
    }

    mismatched = []
    for entry in audit:
        if entry.get("revision_id") is None:
            continue
        revision_id = reference_id(entry.get("revision_id"))
        revision = revisions.get(revision_id)
        if revision is None:
            mismatched.append((entry["id"], revision_id, "no such revision"))
            continue
        target = reference_id(entry.get("target_id"))
        belongs_to = reference_id(revision.get("node_id") or revision.get("nodeId"))
        if belongs_to != target:
            mismatched.append((entry["id"], revision_id, f"belongs to {belongs_to}"))

    assert not mismatched, (
        f"{len(mismatched)}/{len(audit)} revision decisions name a revision "
        f"that is not the target's, as (id, revision_id, problem): "
        f"{sample(mismatched)}"
    )


def moment(value) -> datetime.datetime | None:
    """A stored timestamp as a naive UTC datetime, whichever way it was stored.

    Revisions carry Firestore timestamps and the log carries ISO strings
    (`test_every_entry_names_who_decided_and_when`), and the two are compared.
    """
    if isinstance(value, datetime.datetime):
        if value.tzinfo is not None:
            value = value.astimezone(datetime.UTC).replace(tzinfo=None)
        return value
    if isinstance(value, str) and value:
        return moment(datetime.datetime.fromisoformat(value.replace("Z", "+00:00")))
    return None


def test_a_person_settling_a_waiting_revision_leaves_an_audit_entry(
    audit, snapshot, within_budget
):
    """Every approval or rejection a person makes of a waiting revision is logged.

    The other tests here check that what the log holds is coherent, and the
    last one that it is not empty; none of them notices a decision that left
    no entry. `/api/revisions/approve` and the reject endpoint file one in the
    same batch as `review_user`, so a revision a person settled with no
    approve or reject entry naming it means a path has stopped writing it.

    Only decisions on a revision that was already waiting are asked about,
    which is a review time more than 2 s after it was filed. A revision
    approved as it is written (a person's own edit, a migration's write) is
    stamped in the same request and is not a decision the log records. Nor
    are the night's: the ingest approves what it writes and publishing a batch
    approves without an entry (`publishEdgeInBatch(audit=false)`), all under a
    `pipeline` reviewer, and a `migration:` reviewer is a script. A decision
    from before the log began cannot be in it.
    """
    # None on the 2026-10-25T03:00:33.098Z export, nor on the 10-24 one: every
    # such decision since the log began on 2026-08-03 has its entry. That is
    # 4,843 approvals and 5 rejections on the 10-25 export, against 19,940
    # approved as they were written and 10,731 settled by a robot.
    KNOWN_UNLOGGED = 0

    if not audit:
        pytest.skip("the export holds no audit log to look decisions up in")

    began = min(moment(entry.get("at")) or datetime.datetime.max for entry in audit)
    logged = {
        (
            reference_id(entry.get("target_id")),
            reference_id(entry.get("revision_id")),
            entry.get("action"),
        )
        for entry in audit
        if entry.get("revision_id")
    }

    unlogged = []
    for revision in snapshot.collection("revisions"):
        action = {"approved": "approve", "rejected": "reject"}.get(
            revision.get("status") or ""
        )
        reviewed = moment(revision.get("review_time"))
        filed = moment(revision.get("update_time"))
        if action is None or reviewed is None or filed is None or reviewed < began:
            continue
        reviewer = str(revision.get("review_user") or "")
        if reviewer.startswith("migration:") or "pipeline" in reviewer:
            continue
        if (reviewed - filed).total_seconds() <= 2:
            continue
        target = reference_id(revision.get("node_id"))
        if (target, revision["id"], action) not in logged:
            unlogged.append((revision["id"], target, action, reviewer, reviewed))

    assert within_budget(len(unlogged), KNOWN_UNLOGGED), (
        f"{len(unlogged)} revisions a person approved or rejected after they had "
        f"been waiting have no audit entry for it, up from the {KNOWN_UNLOGGED} "
        f"known, as (revision, target, action, reviewer, review_time): "
        f"{sample(unlogged)}"
    )


def test_what_somebody_took_down_is_not_up_again(audit, snapshot, within_budget):
    """Nothing is public whose last word in the log is ``unpublish``.

    People are taken down at their own request among others, and every way to
    put a page or a relation up again leaves an entry. One that is up without
    it was put back by a write of what it said before it was taken down.
    """
    # None of the 281 on the 2026-12-31T01:00:33.918Z export.
    KNOWN_UP_AGAIN = 0

    last: dict[tuple[str, str], tuple[datetime.datetime, str]] = {}
    for entry in audit:
        at = moment(entry.get("at"))
        if entry.get("action") not in {"publish", "unpublish"} or at is None:
            continue
        target = (entry["collection"], reference_id(entry.get("target_id")))
        if target not in last or at > last[target][0]:
            last[target] = (at, entry["action"])

    up_again = [
        (name, document["id"], last[name, document["id"]][0])
        for name in sorted(AUDIT_COLLECTIONS)
        for document in snapshot.collection(name)
        if document.get("published") is True
        and document.get("deleted") is not True
        and last.get((name, document["id"]), (None, ""))[1] == "unpublish"
    ]

    assert within_budget(len(up_again), KNOWN_UP_AGAIN), (
        f"{len(up_again)} pages and relations are public although the last "
        f"entry on them takes them down, up from the {KNOWN_UP_AGAIN} known, "
        f"as (collection, id, taken down at): {sample(up_again)}"
    )


def test_audit_log_is_written_once_pages_are_being_published(audit, snapshot):
    """Somebody publishing a page has to leave an entry behind.

    The other tests here check that what *is* written is coherent; they all pass
    on an empty collection, which is the honest answer before the feature ships
    but would also be the answer if the write path quietly stopped working.

    A publication that predates the log leaves no trace, and neither does the
    `migratePublished` backfill, which writes `published` on every document at
    once and is not an admin decision. So the condition cannot be "some node is
    published". It is: once a *revision has been reviewed through the site* -
    which is the same deploy that introduced the log - the log is not empty.
    `review_user` is written by `applyRevision` and by the reject endpoint,
    both of which file an entry in the same batch.
    """
    if not snapshot.exports("audit"):
        pytest.skip(
            "the export did not take the audit collection - it is not in "
            "scheduledFirestoreExport's collectionIds yet - so its being empty "
            "says nothing about recordAudit"
        )

    reviewed = [
        document["id"]
        for document in snapshot.collection("revisions")
        if document.get("review_user")
    ]
    if not reviewed:
        pytest.skip("no revision has been reviewed through the site yet")

    assert audit, (
        f"{len(reviewed)} revisions carry a review_user, so admins have been "
        f"settling them through the site, but the audit collection is empty - "
        f"the write in recordAudit is not reaching Firestore."
    )
