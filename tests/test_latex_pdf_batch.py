"""Batch LaTeX preview raster rendering in one worker pass (synthetic PDFs only)."""
import hashlib

import pymupdf as fitz
import pytest

from dsh_paper_library.core import Library
from dsh_paper_library.worker import dispatch_request
from dsh_paper_library import latex as latex_module


@pytest.fixture
def project_env(tmp_path):
    folder = tmp_path / "manuscript"
    folder.mkdir()
    (folder / "main.tex").write_text("\\documentclass{article}\\begin{document}hi\\end{document}\n", encoding="utf-8")
    pdf_path = folder / "main.pdf"
    with fitz.open() as doc:
        for i in range(8):
            page = doc.new_page(width=595, height=842)
            page.insert_text((40, 60), f"Synthetic LaTeX batch page {i + 1}")
        doc.save(str(pdf_path))
    library = Library(tmp_path / "library")
    created = latex_module.create(library, root=str(folder), title="batch-test", main_path="main.tex")
    project = created["project"] if isinstance(created, dict) and "project" in created else created
    yield library, project, pdf_path
    library.close()


def call(env, **values):
    library, project, _ = env
    return dispatch_request({"library": str(library.root), "action": "latex_pdf_page_batch", "id": project["id"], **values})


def test_pdf_page_batch_matches_single_page_output_and_keeps_source_pdf_untouched(project_env):
    _, _, pdf_path = project_env
    before_hash = hashlib.sha256(pdf_path.read_bytes()).hexdigest()
    single = dispatch_request({"library": str(project_env[0].root), "action": "latex_pdf_page", "id": project_env[1]["id"], "page": 2, "scale": 1.25})
    batch = call(project_env, pages=[1, 2, 3], scale=1.25)
    assert batch["items"] and len(batch["items"]) == 3
    assert [item["page"] for item in batch["items"]] == [1, 2, 3]
    assert batch["next_pages"] == []
    second = batch["items"][1]
    assert second["image"] == single["image"], "batch page raster identical to single-page render"
    assert second["words"] == single["words"]
    assert hashlib.sha256(pdf_path.read_bytes()).hexdigest() == before_hash, "batch rendering never modifies PDF"


def test_pdf_page_batch_validates_page_budget_and_count(project_env):
    for bad_pages in ([], [1, 2, 3, 4, 5], [1, 1], [True], [0], [9], [1.5], "1,2"):
        with pytest.raises(ValueError):
            call(project_env, pages=bad_pages, scale=1.25)
