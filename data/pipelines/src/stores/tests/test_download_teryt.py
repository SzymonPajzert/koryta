"""GUS's file of territorial codes: asked for with a limit on the wait."""

import pytest
import requests

from stores import download


def test_a_silent_gus_fails_the_download_and_leaves_no_file(tmp_path, monkeypatch):
    def silent(url, **kwargs):
        assert kwargs["timeout"] > 0
        raise requests.Timeout("no answer")

    monkeypatch.setattr(download.requests, "post", silent)
    target = tmp_path / "teryt_codes.zip"

    with pytest.raises(requests.Timeout):
        download.download_teryt(target)

    assert not target.exists()
