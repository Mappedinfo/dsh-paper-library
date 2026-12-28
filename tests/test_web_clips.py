"""Chrome webpage clips: bounded local files, metadata fallback and catalog linking."""
import json

import pytest

from dsh_paper_library import library_knowledge, web_clips
from dsh_paper_library.core import Library


def html_page(title="Synthetic clipped page"):
    return f"""<!doctype html><html lang="en"><head>
      <title>{title}</title>
      <meta name="citation_title" content="{title}">
      <meta name="citation_author" content="Ada Reader">
      <meta name="citation_author" content="Lin Writer">
      <meta name="citation_doi" content="10.1234/synthetic.clip">
      <meta name="citation_publication_date" content="2026-03-04">
      <meta property="og:site_name" content="Synthetic Journal">
      <link rel="canonical" href="https://journal.example/articles/42">
    </head><body><article><h1>{title}</h1>
      <p>The synthetic method compares twelve trips.</p>
      <script>window.evil = true</script>
    </article></body></html>"""


def clip_payload(**overrides):
    payload = {
        "url": "https://journal.example/articles/42?utm_source=clip",
        "canonical_url": "https://journal.example/articles/42",
        "title": "",
        "authors": [],
        "excerpt": "A synthetic abstract for local clipping.",
        "language": "en",
        "mode": "page",
        "text": "The synthetic method compares twelve trips.",
        "markdown": "# Synthetic clipped page\n\nThe synthetic method compares twelve trips.",
        "selection": "The synthetic method compares twelve trips.",
        "blocks": [{"type": "heading", "level": 1, "text": "Synthetic clipped page"}, {"type": "paragraph", "text": "The synthetic method compares twelve trips."}],
        "html": html_page(),
    }
    payload.update(overrides)
    return {"clip": payload}


def test_import_clip_parses_metadata_persists_files_and_registers_knowledge(tmp_path):
    library = Library(tmp_path / "library")
    try:
        result = web_clips.import_clip(library, clip_payload())
        item = result["item"]
        assert result["imported"] == 1
        assert item["title"] == "Synthetic clipped page"
        assert item["DOI"] == "10.1234/synthetic.clip"
        assert item["author"] == [{"literal": "Ada Reader"}, {"literal": "Lin Writer"}]
        assert item["issued"] == {"date-parts": [[2026, 3, 4]]}
        assert item["container-title"] == "Synthetic Journal"
        assert item["type"] == "article"
        assert len(item["web_clips"]) == 1
        clip = item["web_clips"][0]
        assert clip["text_characters"] > 0
        assert clip["files"]["clip"].endswith("clip.json")
        assert (library.root / clip["files"]["clip"]).is_file()
        assert (library.root / clip["files"]["markdown"]).is_file()
        assert (library.root / clip["files"]["html"]).is_file()
        stored = json.loads((library.root / clip["files"]["clip"]).read_text(encoding="utf-8"))
        assert stored["schema"] == web_clips.SCHEMA
        assert stored["content_hash"] == clip["content_hash"]
        assert "window.evil" not in (library.root / clip["files"]["html"]).read_text(encoding="utf-8")
        source = library_knowledge.get(library, "sources", result["source_id"])
        assert source["entity"] == {"kind": "paper", "id": item["id"]}
        assert source["kind"] == "source-note"
        assert source["text"].startswith("The synthetic method")
        assert web_clips.get_clip(library, {"clip_id": result["clip_id"]})["title"] == item["title"]
    finally:
        library.close()


def test_headless_html_only_clip_derives_markdown_and_records_its_source(tmp_path):
    library = Library(tmp_path / "library")
    try:
        html = "<html><body><nav>Navigation</nav><article><h1>Headline</h1><p>Body text.</p></article></body></html>"
        result = web_clips.import_clip(library, {
            "url": "https://news.example/story", "html": html, "mode": "page",
            "metadata": {"type": "webpage", "title": "Headline"},
            "source": {"kind": "headless"},
        })
        item = result["item"]
        assert item["type"] == "webpage"
        assert item["pdf"] is False
        stored = web_clips.get_clip(library, {"clip_id": result["clip_id"]})
        assert stored["source"] == {"kind": "headless"}
        assert stored["markdown"].startswith("# Headline\n\nBody text.")
        assert "Navigation" not in stored["markdown"]
        assert stored["text"] == stored["markdown"]
    finally:
        library.close()


def test_clipping_same_page_again_appends_without_overwriting_catalog_edits(tmp_path):
    library = Library(tmp_path / "library")
    try:
        first = web_clips.import_clip(library, clip_payload())
        item_id = first["item"]["id"]
        library.update(item_id, {"title": "User edited title"})
        second = web_clips.import_clip(library, clip_payload(url="https://journal.example/articles/42#later", text="A later synthetic paragraph."))
        assert second["duplicate"] is True
        assert second["item"]["id"] == item_id
        assert second["item"]["title"] == "User edited title"
        assert len(second["item"]["web_clips"]) == 2
        assert second["item"]["web_clips"][0]["id"] != second["item"]["web_clips"][1]["id"]
        listing = library.list()
        assert listing["total"] == 1
        assert web_clips.get_clip(library, {"clip_id": second["clip_id"]})["text"] == "A later synthetic paragraph."
    finally:
        library.close()


def test_selection_mode_requires_text_and_invalid_inputs_fail_closed(tmp_path):
    library = Library(tmp_path / "library")
    try:
        with pytest.raises(ValueError, match="HTTP"):
            web_clips.import_clip(library, clip_payload(url="file:///private/local.html"))
        with pytest.raises(ValueError, match="selected text"):
            web_clips.import_clip(library, clip_payload(mode="selection", selection=""))
        with pytest.raises(ValueError, match="size limit"):
            web_clips.import_clip(library, clip_payload(html="x" * (web_clips.MAX_HTML_BYTES + 1)))
        with pytest.raises(ValueError, match="identifier"):
            web_clips.get_clip(library, {"clip_id": "../outside"})
    finally:
        library.close()


def test_arxiv_identity_merges_a_clip_with_a_versioned_import(tmp_path):
    library = Library(tmp_path / "library")
    try:
        first = web_clips.import_clip(library, clip_payload(
            url="https://arxiv.org/abs/1601.06733",
            canonical_url="https://arxiv.org/abs/1601.06733",
            title="Synthetic arXiv clip",
            metadata={"type": "article", "title": "Synthetic arXiv clip", "archive": "arXiv", "archive_location": "1601.06733"},
        ))
        item = first["item"]
        assert item["archive"] == "arXiv"
        assert item["archive_location"] == "1601.06733"
        merged = library.import_items(items=[{
            "id": "arxiv:1601.06733v7", "type": "article", "title": "Synthetic arXiv clip",
            "archive": "arXiv", "archive_location": "1601.06733v7",
        }])
        assert merged["duplicates"] == 1
        assert merged["imported"] == 0
        assert merged["items"][0]["id"] == item["id"]
        different = library.import_items(items=[{
            "id": "arxiv:1706.03762v7", "type": "article", "title": "Another synthetic arXiv work",
            "archive": "arXiv", "archive_location": "1706.03762v7",
        }])
        assert different["imported"] == 1
        assert library.list()["total"] == 2
    finally:
        library.close()
