"""Portable LaTeX copies: Windows-safe names, exact references and bounded copying."""
import json
import os
from pathlib import Path

import pytest

from dsh_paper_library import latex_portability
from dsh_paper_library.core import dispatch


def request(library_root, action, **kwargs):
    return dispatch({"library": str(library_root / "library"), "action": action, **kwargs})


def entry(kind, path, size=1):
    return {"kind": kind, "path": path, "size": size if kind == "file" else 0}


def test_windows_name_mapping_is_explicit_collision_safe_and_keeps_reserved_names_out():
    entries = [
        entry("directory", "figures?"),
        entry("file", "figures?/Forecasting?.pdf", 100),
        entry("file", "CON.txt"),
        entry("file", "COM1"),
        entry("file", "Report."),
        entry("file", "figure?.png"),
        entry("file", "figure？.png"),
        entry("directory", "Case"),
        entry("file", "Case/item.txt"),
        entry("directory", "case"),
        entry("file", "case/other.txt"),
    ]
    mapping = latex_portability._build_mapping(entries, target_root=r"D:\papers\project")
    assert mapping["directories"]["figures?"] == "figures？"
    assert mapping["files"]["figures?/Forecasting?.pdf"] == "figures？/Forecasting？.pdf"
    assert mapping["files"]["CON.txt"] == "_CON.txt"
    assert mapping["files"]["COM1"] == "_COM1"
    assert mapping["files"]["Report."] == "Report．"
    assert mapping["files"]["figure?.png"] != mapping["files"]["figure？.png"]
    assert "~" in mapping["files"]["figure？.png"]
    assert mapping["directories"]["case"] != mapping["directories"]["Case"]
    assert mapping["files"]["case/other.txt"].startswith(mapping["directories"]["case"] + "/")
    targets = [*mapping["files"].values(), *(value for key, value in mapping["directories"].items() if key)]
    assert len({value.casefold() for value in targets}) == len(targets)
    reasons = {(item["path"], reason) for item in mapping["issues"] for reason in item["reasons"]}
    assert ("CON.txt", "reserved-name") in reasons
    assert ("figures?/Forecasting?.pdf", "invalid-character") in reasons
    assert ("figures?/Forecasting?.pdf", "parent-renamed") in reasons
    assert ("figure？.png", "name-collision") in reasons


def test_windows_path_and_component_limits_are_reported():
    long_root = "D:\\" + ("r" * 180)
    mapping = latex_portability._build_mapping([
        entry("directory", "deep"),
        entry("file", "deep/" + ("x" * 80) + ".txt"),
    ], target_root=long_root)
    assert any("path-too-long" in item["reasons"] for item in mapping["issues"])
    mapping = latex_portability._build_mapping([entry("file", ("x" * 256) + ".txt")], target_root=r"D:\papers")
    assert any("component-too-long" in item["reasons"] for item in mapping["issues"])


def test_reference_rewriting_changes_only_exact_paths_and_preserves_ordinary_question_marks():
    files = {
        "figures?/Forecasting?.pdf": "figures？/Forecasting？.pdf",
        "refs/old?.bib": "refs/old？.bib",
    }
    directories = {"": "", "figures?": "figures？"}
    pattern, tokens, ambiguous = latex_portability._reference_rewriter(files, directories)
    assert ambiguous == []
    source = "\n".join([
        r"\includegraphics{figures?/Forecasting?.pdf}",
        '"pdf":"figures?/Forecasting?.pdf"',
        r'"escaped":"figures?\\Forecasting?.pdf"',
        "csv,figures?/Forecasting?.pdf,forecast",
        r"\graphicspath{{figures?/}}",
        "Download Forecasting?.pdf here.",
        r"See refs/old?.bib for details.",
        "Does it rain? Keep this title?",
    ])
    rewritten, count, problem = latex_portability._rewrite_text(source.encode("utf-8"), pattern, tokens)
    assert problem is None and count == 7
    text = rewritten.decode("utf-8")
    assert text.count("Forecasting？.pdf") == 5
    assert text.count("figures？/") == 4
    assert r'"escaped":"figures？\\Forecasting？.pdf"' in text
    assert r"\graphicspath{{figures？/}}" in text
    assert "Download Forecasting？.pdf here." in text
    assert "refs/old？.bib" in text
    assert "Does it rain? Keep this title?" in text
    assert "figures?" not in text and "Forecasting?" not in text and "old?.bib" not in text


def test_ambiguous_bare_basenames_are_not_rewritten_but_full_paths_still_are():
    files = {"a/x?.pdf": "a/x？.pdf", "b/x?.pdf": "b/x？~12345678.pdf"}
    pattern, tokens, ambiguous = latex_portability._reference_rewriter(files, {"": ""})
    assert ambiguous == ["x?.pdf"]
    assert "x?.pdf" not in tokens and "a/x?.pdf" in tokens and "b/x?.pdf" in tokens
    source = "a/x?.pdf b/x?.pdf x?.pdf"
    rewritten, count, problem = latex_portability._rewrite_text(source.encode(), pattern, tokens)
    assert problem is None and count == 2
    assert rewritten.decode() == "a/x？.pdf b/x？~12345678.pdf x?.pdf"


def test_portability_check_and_copy_keep_a_normal_project_and_return_a_mapping(tmp_path):
    folder = tmp_path / "source"
    (folder / "figures").mkdir(parents=True)
    (folder / "main.tex").write_text("\\documentclass{article}\n\\begin{document}\nFigure.\\end{document}\n", encoding="utf-8")
    (folder / "refs.bib").write_text("@article{a, title={A}}\n", encoding="utf-8")
    (folder / "figures" / "plot.bin").write_bytes(b"\x00\x01synthetic\xff")
    project = request(tmp_path, "latex_project_create", root=str(folder))["project"]
    target = tmp_path / "portable"
    checked = request(tmp_path, "latex_portability", id=project["id"], target_root=str(target))
    assert checked["files"] == 3 and checked["renamed"] == [] and checked["issues"] == []
    assert checked["references"] == {"files": 0, "replacements": 0, "details": []}
    assert checked["skipped"] == [] and checked["path_length_checked"] is True
    copied = request(tmp_path, "latex_portable_copy", id=project["id"], target_root=str(target))
    assert copied["root"] == str(target) and copied["registered"] is False
    assert copied["renamed"] == [] and copied["files"] == 3
    assert (target / "main.tex").read_bytes() == (folder / "main.tex").read_bytes()
    assert (target / "figures" / "plot.bin").read_bytes() == (folder / "figures" / "plot.bin").read_bytes()
    assert request(tmp_path, "latex_project_list")["total"] == 1
    nonempty = tmp_path / "nonempty"
    nonempty.mkdir()
    (nonempty / "keep.txt").write_text("keep", encoding="utf-8")
    with pytest.raises(ValueError, match="非空"):
        request(tmp_path, "latex_portable_copy", id=project["id"], target_root=str(nonempty))
    assert (nonempty / "keep.txt").read_text(encoding="utf-8") == "keep"
    with pytest.raises(ValueError, match="不能与源目录"):
        request(tmp_path, "latex_portable_copy", id=project["id"], target_root=str(folder / "copy"))
    assert (folder / "main.tex").is_file() and not (folder / "copy").exists()


@pytest.mark.skipif(os.name == "nt", reason="Windows cannot host the POSIX-only question-mark filenames")
def test_portable_copy_sanitizes_real_posix_names_and_rewrites_project_text(tmp_path):
    folder = tmp_path / "source"
    (folder / "figures?").mkdir(parents=True)
    (folder / "figures?" / "Forecasting?.pdf").write_bytes(b"%PDF-synthetic portable file")
    (folder / "main.tex").write_text(
        "\\documentclass{article}\n\\begin{document}\nTitle question? stays.\n"
        "\\includegraphics{figures?/Forecasting?.pdf}\n\\end{document}\n", encoding="utf-8")
    (folder / "refs.bib").write_text("@misc{a, file={figures?/Forecasting?.pdf}}\n", encoding="utf-8")
    (folder / "evidence.json").write_text(json.dumps({"pdf": "figures?/Forecasting?.pdf", "question": "Why?"}) + "\n", encoding="utf-8")
    (folder / "revision-snapshot.json").write_text(json.dumps({"source": "Forecasting?.pdf"}) + "\n", encoding="utf-8")
    project = request(tmp_path, "latex_project_create", root=str(folder))["project"]
    target = tmp_path / "portable"
    checked = request(tmp_path, "latex_portability", id=project["id"], target_root=str(target))
    assert checked["renamed"]
    assert checked["references"]["files"] >= 4 and checked["references"]["replacements"] >= 4
    copied = request(tmp_path, "latex_portable_copy", id=project["id"], target_root=str(target))
    assert copied["root"] == str(target)
    assert (target / "figures？" / "Forecasting？.pdf").read_bytes() == (folder / "figures?" / "Forecasting?.pdf").read_bytes()
    assert "figures？/Forecasting？.pdf" in (target / "main.tex").read_text(encoding="utf-8")
    assert "Title question? stays." in (target / "main.tex").read_text(encoding="utf-8")
    assert "figures？/Forecasting？.pdf" in (target / "refs.bib").read_text(encoding="utf-8")
    evidence = json.loads((target / "evidence.json").read_text(encoding="utf-8"))
    assert evidence == {"pdf": "figures？/Forecasting？.pdf", "question": "Why?"}
    snapshot = json.loads((target / "revision-snapshot.json").read_text(encoding="utf-8"))
    assert snapshot == {"source": "Forecasting？.pdf"}
    assert "figures?/Forecasting?.pdf" in (folder / "main.tex").read_text(encoding="utf-8")
    assert not (folder / "figures？").exists()
