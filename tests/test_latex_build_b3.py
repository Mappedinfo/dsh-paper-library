"""Batch 3 LaTeX build flags, bounded log excerpt and clean-build safety (no TeX compiler)."""
from types import SimpleNamespace

import pymupdf as fitz
import pytest

from dsh_paper_library import latex as latex_module
from dsh_paper_library.core import Library


def _write_pdf(path):
    with fitz.open() as doc:
        doc.new_page(width=300, height=400)
        doc.save(str(path))


@pytest.fixture
def project_env(tmp_path, monkeypatch):
    library_root = tmp_path / "library"
    project_dir = tmp_path / "manuscript"
    (project_dir / "sub").mkdir(parents=True)
    (project_dir / "main.tex").write_text("\\documentclass{article}\n\\begin{document}\nhi\n\\end{document}\n", encoding="utf-8")
    (project_dir / "sub" / "part.tex").write_text("part\n", encoding="utf-8")
    (project_dir / "refs.bib").write_text("@book{a,title={A}}\n", encoding="utf-8")
    (project_dir / "main.aux").write_text("stale aux", encoding="utf-8")
    (project_dir / "sub" / "part.toc").write_text("stale toc", encoding="utf-8")
    (project_dir / "main.bbl").write_text("stale bbl", encoding="utf-8")

    monkeypatch.setattr(latex_module, "_latexmk", lambda: "/fake/latexmk")
    monkeypatch.setattr(latex_module, "_compile_env", lambda library=None: {})

    captured = {"commands": [], "outputs": []}
    state = {"stdout": "main.tex:42: Undefined control sequence.\n! Package fontspec Error:\n(fontspec) The font \"FandolSong-Regular.otf\" cannot be found.\nl.100 \\setCJKmainfont\n", "returncode": 1, "touch_pdf": False}
    captured["state"] = state

    def fake_run(command, **kwargs):
        captured["commands"].append(list(command))
        captured["outputs"].append(kwargs.get("cwd"))
        if state["touch_pdf"]:
            _write_pdf(project_dir / "main.pdf")
        return SimpleNamespace(stdout=state["stdout"].encode("utf-8"), returncode=state["returncode"])

    monkeypatch.setattr(latex_module.subprocess, "run", fake_run)

    library = Library(library_root)
    created = latex_module.create(library, root=str(project_dir))
    row = created["project"]
    return library, row, project_dir, captured


def test_build_command_defaults_continue_despite_errors_and_keep_synctex():
    command = latex_module._build_command("/usr/bin/latexmk", "xelatex", "main.tex")
    assert command[0] == "/usr/bin/latexmk"
    assert "-f" in command
    assert "-halt-on-error" not in command
    for flag in ("-g", "-xelatex", "-interaction=nonstopmode", "-file-line-error", "-synctex=1"):
        assert flag in command
    assert command[-1] == "main.tex"


def test_build_command_stop_on_first_error_and_draft_and_local_web():
    command = latex_module._build_command("/usr/bin/latexmk", "lualatex", "./main.tex", {
        "stop_on_first_error": True, "draft_mode": True, "local_web": True,
    })
    assert "-halt-on-error" in command and "-f" not in command
    assert "-draft" in command
    assert "-norc" in command and "-no-shell-escape" in command
    assert command[-1] == "./main.tex"


def test_build_command_rejects_non_bool_and_unknown_engine():
    with pytest.raises(ValueError, match="stop_on_first_error"):
        latex_module._build_command("/x", "xelatex", "main.tex", {"stop_on_first_error": "yes"})
    with pytest.raises(ValueError, match="draft_mode"):
        latex_module._build_command("/x", "xelatex", "main.tex", {"draft_mode": 1})
    with pytest.raises(ValueError, match="引擎必须是"):
        latex_module._build_command("/x", "tectonic", "main.tex")


def test_compile_project_rejects_non_bool_flags(project_env):
    library, row, _, captured = project_env
    for kwargs in ({"stop_on_first_error": "true"}, {"clean_build": 1}, {"draft_mode": None}):
        with pytest.raises(ValueError, match="必须是布尔值"):
            latex_module.compile_project(library, id=row["id"], **kwargs)
    assert captured["commands"] == []


def test_actions_table_and_dispatch_forward_new_flags(project_env):
    library, row, _, captured = project_env
    _, keys = latex_module.ACTIONS["latex_compile"]
    for name in ("stop_on_first_error", "clean_build", "draft_mode"):
        assert name in keys
    result = latex_module.dispatch(library, {
        "action": "latex_compile", "id": row["id"], "engine": "pdflatex",
        "stop_on_first_error": True, "clean_build": True, "draft_mode": True,
    })
    assert result["stop_on_first_error"] is True and result["draft_mode"] is True and result["clean_build"] is True
    assert captured["commands"][0][-1] == "main.tex"
    assert "-halt-on-error" in captured["commands"][0] and "-draft" in captured["commands"][0]


def test_clean_build_removes_only_aux_and_keeps_sources_and_pdfs(project_env):
    library, row, project_dir, captured = project_env
    (project_dir / "keep.pdf").write_bytes(b"%PDF-synthetic")
    captured["state"]["touch_pdf"] = False
    result = latex_module.compile_project(library, id=row["id"], clean_build=True)
    assert not (project_dir / "main.aux").exists()
    assert not (project_dir / "sub" / "part.toc").exists()
    assert not (project_dir / "main.bbl").exists()
    assert (project_dir / "main.tex").is_file()
    assert (project_dir / "sub" / "part.tex").is_file()
    assert (project_dir / "refs.bib").is_file()
    assert (project_dir / "keep.pdf").is_file()
    assert result["cleaned_count"] >= 3
    assert captured["outputs"][0] == str(project_dir)

    (project_dir / "sub" / "part.aux").write_text("again", encoding="utf-8")
    latex_module.compile_project(library, id=row["id"], clean_build=False)
    assert (project_dir / "sub" / "part.aux").exists()


def test_compile_result_has_pdf_updated_and_bounded_log_excerpt(project_env):
    library, row, project_dir, captured = project_env
    early = 'c:/tex/ctex-fontset-fandol.def:100: Package fontspec Error: FandolSong cannot be found\n'
    filler = "x" * 360_000
    late = "\n! ==> Fatal error occurred, no output PDF file produced!\n"
    captured["state"]["stdout"] = early + filler + late
    captured["state"]["returncode"] = 12
    result = latex_module.compile_project(library, id=row["id"])
    assert result["pdf_updated"] is False and result["ok"] is False
    assert result["log_truncated"] is True
    assert result["log_characters"] == len(early + filler + late)
    assert len(result["log_excerpt"]) <= latex_module.LOG_EXCERPT_LIMIT
    assert result["log_excerpt"].startswith("c:/tex/ctex-fontset-fandol.def:100: Package fontspec Error:")
    assert result["log_excerpt"].endswith(late)
    assert "[log middle truncated]" in result["log_excerpt"]
    assert result["pdf_built_at"] is None
    assert (project_dir / "main.tex").read_text(encoding="utf-8").startswith("\\documentclass")

    _write_pdf(project_dir / "main.pdf")
    before = (project_dir / "main.pdf").stat().st_mtime_ns
    captured["state"]["stdout"] = "short log without errors"
    captured["state"]["returncode"] = 1
    captured["state"]["touch_pdf"] = True
    result2 = latex_module.compile_project(library, id=row["id"])
    assert result2["pdf_updated"] is True and result2["ok"] is False
    assert isinstance(result2["pdf_built_at"], str) and result2["pdf_built_at"]
    assert result2["log_truncated"] is False and result2["log_excerpt"] == "short log without errors"
    assert (project_dir / "main.pdf").stat().st_mtime_ns >= before
