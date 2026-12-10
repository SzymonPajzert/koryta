from collections.abc import Iterator

import pytest

from stores.storage import Client


@pytest.fixture(scope="package", autouse=True)
def no_shared_cache_uploads() -> Iterator[None]:
    """Keeps what a test here rebuilds out of the shared cache, where other
    machines would restore it. Restoring from the cache still works.

    Package scope: module fixtures rebuild too, and a session's patch would
    reach the tests outside this directory. It comes after session fixtures,
    so those must not run a pipeline.
    """

    def refuse(client: Client, filename: str, source: object) -> None:
        print(f"Not uploaded from a test: {filename}")

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(Client, "upload_backup", refuse)
        patch.setattr(Client, "upload_backup_from_path", refuse)
        yield


def pytest_runtest_setup(item):
    skip_funcs = [
        mark.args[0] for mark in item.iter_markers(name="parametrize_skip_if")
    ]
    if any(f(**item.callspec.params) for f in skip_funcs):
        pytest.skip()
