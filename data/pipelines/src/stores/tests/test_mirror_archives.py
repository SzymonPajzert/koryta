"""The compressed mirror's local copies: a download or an extraction cut short
must not pass for a finished one.

The cache takes any file at an archive's name for the archive. A download the
full disk cut off on the nightly VM left an empty one there, and every later
read of rejestr.io failed on it with `ReadError('empty file')` until it was
deleted by hand.
"""

import io
import tarfile
from pathlib import Path

import pytest

from stores import download

HOST = "rejestr.io"
OLDER = "hostname=rejestr.io/from=2026-12-05/date=2026-12-10.tar.gz"
NEWER = "hostname=rejestr.io/from=2026-12-10/date=2026-12-14.tar.gz"


def archive(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tf:
        for name, body in files.items():
            info = tarfile.TarInfo(f"{HOST}/{name}")
            info.size = len(body)
            tf.addfile(info, io.BytesIO(body))
    return buf.getvalue()


ARCHIVES = {
    OLDER: archive({"api/v2/org/1/date=2026-12-10": b"one"}),
    NEWER: archive(
        {
            "api/v2/org/2/date=2026-12-14": b"two",
            "api/v2/org/3/date=2026-12-14": b"three",
        }
    ),
}


class FakeBlob:
    def __init__(self, bucket: "FakeBucket", name: str):
        self.bucket = bucket
        self.name = name
        self.size = len(bucket.objects[name])

    def download_to_filename(self, filename: str) -> None:
        # As google-cloud-storage does: the file is opened first, and removed
        # again only on a corrupt or missing object.
        data = self.bucket.objects[self.name]
        with open(filename, "wb") as out:
            if self.name in self.bucket.full_disk:
                out.write(data[: len(data) // 2])
                raise OSError(28, "No space left on device")
            out.write(data)
        self.bucket.downloads.append(self.name)


class FakeBucket:
    def __init__(self, objects: dict[str, bytes]):
        self.objects = objects
        self.full_disk: set[str] = set()
        self.downloads: list[str] = []

    def list_blobs(self, prefix: str):
        return [FakeBlob(self, n) for n in self.objects if n.startswith(prefix)]

    def blob(self, name: str) -> FakeBlob:
        return FakeBlob(self, name)


@pytest.fixture
def bucket(tmp_path, monkeypatch) -> FakeBucket:
    fake = FakeBucket(dict(ARCHIVES))

    class FakeClient:
        def bucket(self, name: str) -> FakeBucket:
            assert name == "koryta-pl-compressed"
            return fake

    monkeypatch.setattr(download, "base_dir", tmp_path)
    monkeypatch.setattr(download.gcs_lib, "Client", FakeClient)
    return fake


def cached(blob_name: str) -> Path:
    return download.base_dir / blob_name.replace("/", ".")


def objects() -> dict[str, bytes]:
    return dict(download.CompressedMirror().iter_objects(HOST))


EVERYTHING = {
    "hostname=rejestr.io/api/v2/org/1/date=2026-12-10": b"one",
    "hostname=rejestr.io/api/v2/org/2/date=2026-12-14": b"two",
    "hostname=rejestr.io/api/v2/org/3/date=2026-12-14": b"three",
}


def test_an_empty_copy_left_by_a_full_disk_is_downloaded_again(bucket):
    cached(NEWER).write_bytes(b"")

    assert objects() == EVERYTHING
    assert sorted(bucket.downloads) == [OLDER, NEWER]


def test_a_copy_of_the_listed_size_is_not_downloaded_again(bucket):
    for name, data in ARCHIVES.items():
        cached(name).write_bytes(data)

    assert objects() == EVERYTHING
    assert bucket.downloads == []


def test_a_download_cut_short_leaves_nothing_at_the_archive_s_name(bucket):
    bucket.full_disk.add(NEWER)

    with pytest.raises(OSError):
        objects()
    assert not cached(NEWER).exists()
    assert list(download.base_dir.glob("*.part")) == []

    bucket.full_disk.clear()
    assert objects() == EVERYTHING


def test_an_extraction_cut_short_is_done_again(bucket, monkeypatch):
    del bucket.objects[OLDER]
    write_bytes = Path.write_bytes
    writes = []

    def full_after_one(self, data):
        writes.append(self)
        if len(writes) > 1:
            raise OSError(28, "No space left on device")
        return write_bytes(self, data)

    monkeypatch.setattr(Path, "write_bytes", full_after_one)
    with pytest.raises(OSError):
        download.CompressedMirror().ensure_extracted(HOST)
    extract_dir = download.CompressedMirror()._extract_dir(HOST)
    assert not extract_dir.exists()
    assert not extract_dir.with_name(f"{HOST}.part").exists()

    monkeypatch.setattr(Path, "write_bytes", write_bytes)
    assert download.CompressedMirror().ensure_extracted(HOST) == extract_dir
    assert sorted(p.name for p in extract_dir.iterdir()) == [
        "api.v2.org.2.date=2026-12-14",
        "api.v2.org.3.date=2026-12-14",
    ]
