"""Bounded batch thumbnail rendering for sidebar previews (synthetic PDFs only)."""
import base64
import hashlib

import pymupdf as fitz
import pytest

from dsh_paper_library.core import Library
from dsh_paper_library.worker import dispatch_request


@pytest.fixture
def fixture(tmp_path):
    source = tmp_path / "thumb-source.pdf"
    with fitz.open() as doc:
        for index in range(30):
            page = doc.new_page(width=595, height=842)
            page.insert_text((40, 60), f"Synthetic thumbnail page {index + 1}")
            page.draw_circle(fitz.Point(300, 400), 80 + (index % 5), color=(0.1, 0.3, 0.6))
        doc.save(source)
    library = Library(tmp_path / "library")
    paper = library.create({"title": "Synthetic thumbnail paper"})
    paper = library.attach(paper["id"], str(source))
    yield library, paper, source
    library.close()


def call(fixture, **values):
    library, paper, _ = fixture
    return dispatch_request({"library": str(library.root), "id": paper["id"], "action": "paper_thumbnails", **values})


def test_batch_thumbnails_render_pages_in_one_read_only_pass(fixture):
    _, _, source = fixture
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    result = call(fixture, start_page=4, limit=24, max_edge=256)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    assert before == after, "rendering thumbnails must never modify the managed PDF"
    assert result["page_count"] == 30
    assert result["count"] == 24 and len(result["items"]) == 24
    assert [item["page"] for item in result["items"]] == list(range(4, 28))
    assert result["annotations_included"] is False and result["max_edge"] == 256
    assert result["next_page"] == 28
    for item in result["items"]:
        raw = base64.b64decode(item["image"])
        assert raw.startswith(b"\x89PNG\r\n\x1a\n") and len(raw) <= 512 * 1024
        assert max(item["width"], item["height"]) <= 256

    tail = call(fixture, start_page=29, limit=24, max_edge=200)
    assert tail["count"] == 2 and [i["page"] for i in tail["items"]] == [29, 30]
    assert tail["next_page"] is None


def test_batch_thumbnails_enforce_budget_bounds(fixture):
    for values in (
        {"limit": 0}, {"limit": 25}, {"limit": True}, {"limit": 12.5},
        {"start_page": 0}, {"start_page": 31},
        {"max_edge": 64}, {"max_edge": 513},
    ):
        with pytest.raises(ValueError, match="PAPER_RETRIEVAL_INVALID"):
            call(fixture, **values)
