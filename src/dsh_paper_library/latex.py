"""LaTeX projects: one folder holding sources and the PDF they compile to.

A project is a real folder the reader already works in: the `.tex` sources, the
bibliography and the matching PDF live side by side, and this module treats that
folder as the unit of work. The catalog records the folder and main file; when
explicitly requested, successful manual builds also create immutable versions in
the library. The manuscript folder and its original sources are never deleted.

Boundaries that keep it predictable:

- Every path is resolved inside the project root, symlinks included, so a request
  cannot read or write outside the folder it names.
- Writes are atomic, bounded, and revision-checked against the digest the reader
  saw; every accepted write keeps a bounded text history for diffing and review.
- Compiling runs the user's own `latexmk` in the folder with a hard timeout and a
  separated `PATH`, and reports the log tail instead of pretending a failed build
  succeeded. Auxiliary files are only removed by an explicit `clean`.
"""

from __future__ import annotations

import difflib
from functools import lru_cache
import gzip
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

MAX_PROJECTS = 200
MAX_TITLE = 200
MAX_FILE_BYTES = 1024 * 1024
MAX_WRITE_BYTES = 2 * 1024 * 1024
MAX_TREE_FILES = 2000
MAX_TREE_DEPTH = 8
MAX_DIFF_CHARACTERS = 200_000
HISTORY_LIMIT = 40
HISTORY_BYTES = 512 * 1024
COMPILE_TIMEOUT = 120
COMPILE_MAX_TIMEOUT = 600
LOG_TAIL_CHARACTERS = 32_000
LOG_EXCERPT_LIMIT = 300_000
LOG_EXCERPT_HEAD = 150_000
LOG_EXCERPT_TAIL = 140_000
LOG_EXCERPT_MARKER = "\n... [log middle truncated] ...\n"
TEXT_SUFFIXES = {".tex", ".bib", ".cls", ".sty", ".bst", ".cfg", ".def", ".tikz", ".txt", ".md"}
ASSET_SUFFIXES = {".pdf", ".png", ".jpg", ".jpeg", ".svg", ".eps", ".bmp", ".gif", ".webp", ".csv", ".drawio", ".xlsx", ".ipynb"}
AUX_SUFFIXES = {".aux", ".log", ".out", ".toc", ".lof", ".lot", ".fls", ".fdb_latexmk", ".synctex.gz", ".bbl", ".blg", ".nav", ".snm", ".vrb", ".run.xml", ".bcf", ".idx", ".ilg", ".ind", ".xdv"}
SKIP_DIRECTORIES = {".git", ".svn", ".hg", "node_modules", "__pycache__", ".venv", "site-packages", ".Trash", ".DS_Store", ".latex-history", ".latex-build", ".ipynb_checkpoints"}
ENGINES = ("xelatex", "pdflatex", "lualatex")
TEXBIN = "/Library/TeX/texbin"
IDENTIFIER = re.compile(r"^lt-[0-9a-f]{12}$")

STARTER = r"""\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage{ctex}
\usepackage{booktabs}
\usepackage{hyperref}

\title{未命名}
\author{}
\date{\today}

\begin{document}
\maketitle

\section{引言}

\end{document}
"""


class LatexConflict(ValueError):
    """The file changed since the reader's revision; reload before writing."""

    code = "STATE_CONFLICT"
    status = 409

    def __init__(self, current):
        super().__init__("STATE_CONFLICT: LaTeX 文件已被改动；请重新读取后再保存")
        self.current = current


def now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _text(value, name, maximum, required=False):
    if value is None:
        if required:
            raise ValueError(f"{name}不能为空")
        return None
    if not isinstance(value, str):
        raise ValueError(f"{name}必须是文本")
    cleaned = value.strip()
    if required and not cleaned:
        raise ValueError(f"{name}不能为空")
    if len(cleaned) > maximum:
        raise ValueError(f"{name}超过 {maximum} 个字符")
    return cleaned


def _identifier(value, name="项目标识"):
    if not isinstance(value, str) or not IDENTIFIER.fullmatch(value):
        raise ValueError(f"{name}无效")
    return value


def _digest(body: str) -> str:
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def _resolve_root(value) -> Path:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("项目目录不能为空")
    path = Path(value).expanduser()
    if not path.is_absolute():
        raise ValueError("项目目录必须是绝对路径")
    path = Path(os.path.realpath(path))
    if not path.is_dir():
        raise ValueError("项目目录不存在或不是文件夹")
    return path


def _guard_root(library, root: Path) -> Path:
    protected = [library.root / name for name in ("pdfs", "backups", "external", "exports", "latex-review", "latex-versions")]
    if root == library.root or any(root == item or root.is_relative_to(item) for item in protected):
        raise ValueError("项目目录不能是文献库的受管目录；请选择你自己的 LaTeX 文件夹")
    return root


def _inside(root: Path, value, name="文件路径", required=True) -> tuple[Path, str]:
    """Resolve one project-relative path, refusing anything that leaves the folder."""
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise ValueError(f"{name}不能为空")
        return None, None
    if not isinstance(value, str):
        raise ValueError(f"{name}必须是文本")
    cleaned = value.strip().replace("\\", "/")
    if len(cleaned) > 500 or "\x00" in cleaned:
        raise ValueError(f"{name}无效")
    candidate = Path(cleaned)
    if candidate.is_absolute():
        raise ValueError(f"{name}必须是项目内的相对路径")
    absolute = Path(os.path.realpath(root / candidate))
    if not absolute.is_relative_to(root):
        raise ValueError(f"{name}超出项目目录")
    relative = absolute.relative_to(root).as_posix()
    if relative in ("", ".") or relative.startswith("../"):
        raise ValueError(f"{name}无效")
    return absolute, relative


def _main_inside(root: Path, value) -> tuple[Path, str]:
    """Accept an absolute main-file selection only when it resolves inside root."""
    if isinstance(value, str) and Path(value.strip()).expanduser().is_absolute():
        value = os.path.relpath(Path(value.strip()).expanduser(), root)
    return _inside(root, value, "主文件")


def _project(library, project_id, include_archived=False):
    project_id = _identifier(project_id)
    row = library.db.execute(
        "SELECT latex_projects.*, latex_archive.archived_at FROM latex_projects"
        " LEFT JOIN latex_archive ON latex_archive.project_id=latex_projects.id WHERE latex_projects.id=?",
        (project_id,),
    ).fetchone()
    if not row:
        raise ValueError("LaTeX 项目不存在")
    if row["archived_at"] and not include_archived:
        raise ValueError("LaTeX 项目已归档；恢复后才能修改或编译")
    return row


def _row(row, library=None):
    value = {
        "id": row["id"],
        "root": row["root"],
        "title": row["title"],
        "main_path": row["main_path"],
        "pdf_path": row["pdf_path"],
        "created": row["created"],
        "modified": row["modified"],
        "binding_generation": row["binding_generation"],
        "archived": bool(row["archived_at"]) if "archived_at" in row.keys() else False,
        "archived_at": row["archived_at"] if "archived_at" in row.keys() else None,
    }
    value["exists"] = os.path.isdir(row["root"])
    value["main_present"] = bool(row["main_path"]) and os.path.isfile(os.path.join(row["root"], row["main_path"]))
    value["pdf_present"] = bool(row["pdf_path"]) and os.path.isfile(os.path.join(row["root"], row["pdf_path"]))
    if library is not None:
        link = library.db.execute("SELECT reading_project_id FROM latex_project_reading WHERE project_id=?", (row["id"],)).fetchone()
        value["reading_project_id"] = link[0] if link else None
    return value


def _ordered(rows):
    return sorted(rows, key=lambda row: (row["title"].casefold(), row["id"]))


def _detect_main(root: Path) -> str | None:
    """Prefer a classic `main.tex`, then any file declaring a document class."""
    candidates = []
    for directory, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = sorted(name for name in dirnames if name not in SKIP_DIRECTORIES and not name.startswith("."))
        for name in sorted(filenames):
            if name.lower().endswith(".tex"):
                full = Path(directory) / name
                try:
                    relative = full.relative_to(root).as_posix()
                    depth = relative.count("/")
                except ValueError:
                    continue
                if depth > MAX_TREE_DEPTH:
                    continue
                candidates.append(relative)
        if len(candidates) > 400:
            break
    if not candidates:
        return None
    for relative in candidates:
        if Path(relative).name.lower() == "main.tex":
            return relative
    for relative in candidates:
        try:
            body = (root / relative).read_text(encoding="utf-8", errors="replace")[:20000]
        except OSError:
            continue
        if "\\documentclass" in body:
            return relative
    return candidates[0]


def _matching_pdf(root: Path, main_path: str) -> str | None:
    if not main_path:
        return None
    candidate = Path(main_path).with_suffix(".pdf")
    if candidate.is_absolute() or ".." in candidate.parts:
        return None
    if (root / candidate).is_file():
        return candidate.as_posix()
    return None


def create(library, root=None, title=None, main_path=None, create_missing=False):
    path = _guard_root(library, _resolve_root(root))
    existing = library.db.execute("SELECT id FROM latex_projects WHERE root=?", (str(path),)).fetchone()
    if existing:
        raise ValueError("这个文件夹已经是 LaTeX 项目")
    live = library.db.execute("SELECT count(*) FROM latex_projects WHERE id NOT IN (SELECT project_id FROM latex_archive)").fetchone()[0]
    if live >= MAX_PROJECTS:
        raise ValueError(f"LaTeX 项目最多 {MAX_PROJECTS} 个")
    main = None
    if main_path is not None:
        absolute, main = _main_inside(path, main_path)
        if absolute.suffix.lower() != ".tex":
            raise ValueError("主文件必须是 .tex")
        if not absolute.is_file():
            raise ValueError("主文件不存在")
    else:
        main = _detect_main(path)
    if main is None:
        if not create_missing:
            raise ValueError("这个文件夹里没有 .tex 文件；可以新建一个主文件或选择其他文件夹")
        target = path / "main.tex"
        if target.exists():
            raise ValueError("main.tex 已存在但不是可用的主文件")
        _atomic_write(target, STARTER)
        main = "main.tex"
    project_id = "lt-" + uuid.uuid4().hex[:12]
    stamp = now()
    clean_title = _text(title, "项目标题", MAX_TITLE) or path.name
    pdf = _matching_pdf(path, main)
    library.db.execute(
        "INSERT INTO latex_projects(id,root,title,main_path,pdf_path,created,modified) VALUES(?,?,?,?,?,?,?)",
        (project_id, str(path), clean_title, main, pdf, stamp, stamp),
    )
    library.db.commit()
    return {"project": _row(_project(library, project_id))}


def listing(library, query=None, include_archived=False, limit=50, offset=0):
    if not isinstance(include_archived, bool):
        raise ValueError("include_archived 必须是布尔值")
    limit = max(1, min(int(limit if limit is not None else 50), 200))
    offset = max(0, min(int(offset if offset is not None else 0), 100000))
    like = None
    if query is not None:
        cleaned = _text(query, "检索词", 200) or ""
        like = f"%{cleaned.casefold()}%" if cleaned else None
    live = "" if include_archived else " WHERE latex_archive.project_id IS NULL"
    match = "" if not like else (" AND " if live else " WHERE ") + "(lower(latex_projects.title) LIKE ? OR lower(latex_projects.root) LIKE ? OR lower(coalesce(latex_projects.main_path,'')) LIKE ?)"
    arguments = () if not like else (like, like, like)
    base = "SELECT latex_projects.*, latex_archive.archived_at FROM latex_projects LEFT JOIN latex_archive ON latex_archive.project_id=latex_projects.id"
    total = library.db.execute(f"SELECT count(*) FROM ({base}{live}{match})", arguments).fetchone()[0]
    rows = library.db.execute(f"{base}{live}{match} ORDER BY latex_projects.title,latex_projects.id LIMIT ? OFFSET ?", (*arguments, limit, offset)).fetchall()
    items = [_row(row, library) for row in rows]
    return {"projects": items, "total": total, "limit": limit, "offset": offset, "truncated": offset + len(items) < total}


def get(library, id=None, include_archived=False):
    row = _project(library, id, include_archived)
    value = _row(row, library)
    if value["exists"]:
        value["files"] = len(tree(library, id, include_archived=True)["files"])
    return {"project": value}


def update(library, id=None, title=None, main_path=None, root=None, include_archived=False, migrate=False):
    row = _project(library, id, include_archived)
    if not isinstance(migrate, bool):
        raise ValueError("migrate 必须是布尔值")
    if migrate and root is None:
        raise ValueError("migrate 只能在更改项目根目录时使用")
    changes, values = [], []
    new_root = _guard_root(library, _resolve_root(root)) if root is not None else Path(row["root"])
    root_changed = str(new_root) != row["root"]
    if migrate and not root_changed:
        raise ValueError("migrate 只能在更改项目根目录时使用")
    if root_changed:
        if main_path is None:
            raise ValueError("修改项目目录时请指定新的主文件")
        existing = library.db.execute("SELECT id FROM latex_projects WHERE root=? AND id<>?", (str(new_root), row["id"])).fetchone()
        if existing:
            raise ValueError("这个文件夹已经是 LaTeX 项目")
    if title is not None:
        changes.append("title=?")
        values.append(_text(title, "项目标题", MAX_TITLE, required=True))
    if main_path is not None:
        absolute, relative = _main_inside(new_root, main_path)
        if absolute.suffix.lower() != ".tex" or not absolute.is_file():
            raise ValueError("主文件必须存在且是 .tex")
        changes.append("main_path=?")
        values.append(relative)
    if root_changed:
        old_main, _ = _inside(Path(row["root"]), row["main_path"], "主文件")
        same_main = old_main == absolute
        if migrate and not same_main and row["main_path"] != relative:
            raise ValueError("迁移到新根目录时需保持主文件的相对路径；只有同一主文件换到其上级目录时才可自动重映射")
        from .latex_location import relocate
        relocate(library, row, new_root, relative, same_main, migrate=migrate)
        changes.append("root=?")
        values.append(str(new_root))
    if root_changed or (main_path is not None and relative != row["main_path"]):
        changes.append("binding_generation=binding_generation+1")
    if main_path is not None:
        # Entry and PDF must switch atomically: an interrupted update must not
        # leave a prior entry's PDF bound to the newly selected manuscript.
        changes.append("pdf_path=?")
        values.append(_matching_pdf(new_root, relative))
    if not changes:
        raise ValueError("没有需要修改的字段")
    changes.append("modified=?")
    values.append(now())
    values.append(row["id"])
    library.db.execute(f"UPDATE latex_projects SET {', '.join(changes)} WHERE id=?", values)
    library.db.commit()
    return {"project": _row(_project(library, row["id"], include_archived))}


def archive(library, id=None):
    row = _project(library, id)
    library.db.execute("INSERT INTO latex_archive(project_id,archived_at) VALUES(?,?) ON CONFLICT(project_id) DO NOTHING", (row["id"], now()))
    library.db.commit()
    return {"project": _row(_project(library, row["id"], include_archived=True)), "folder_kept": row["root"]}


def restore(library, id=None):
    project_id = _identifier(id)
    cursor = library.db.execute("DELETE FROM latex_archive WHERE project_id=?", (project_id,))
    library.db.commit()
    row = _project(library, project_id, include_archived=True)
    return {"project": _row(row), "restored": bool(cursor.rowcount)}


def tree(library, id=None, include_archived=False):
    row = _project(library, id, include_archived)
    root = Path(row["root"])
    files, truncated = [], False
    if root.is_dir():
        for directory, dirnames, filenames in os.walk(root, followlinks=False):
            dirnames[:] = sorted(name for name in dirnames if name not in SKIP_DIRECTORIES and not name.startswith("."))
            if len(Path(directory).relative_to(root).parts) >= MAX_TREE_DEPTH:
                if dirnames:
                    truncated = True
                dirnames[:] = []
            for name in sorted(filenames):
                full = Path(directory) / name
                if full.is_symlink():
                    continue
                suffix = full.suffix.lower()
                kind = "text" if suffix in TEXT_SUFFIXES else "asset" if suffix in ASSET_SUFFIXES else "other"
                if kind == "other" and suffix in AUX_SUFFIXES:
                    kind = "build"
                elif kind == "other" and (name.startswith(".") or "media" not in full.relative_to(root).parts[:-1]):
                    continue
                try:
                    relative = full.relative_to(root).as_posix()
                    stat = full.stat()
                except (OSError, ValueError):
                    continue
                if relative.count("/") > MAX_TREE_DEPTH:
                    continue
                files.append({
                    "path": relative,
                    "kind": kind,
                    "bytes": stat.st_size,
                    "modified": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat().replace("+00:00", "Z"),
                    "main": relative == row["main_path"],
                    "pdf": relative == row["pdf_path"],
                })
                if len(files) >= MAX_TREE_FILES:
                    truncated = True
                    break
            if len(files) >= MAX_TREE_FILES:
                break
    files.sort(key=lambda item: (item["kind"] != "text", item["path"]))
    return {"id": row["id"], "root": row["root"], "main_path": row["main_path"], "pdf_path": row["pdf_path"], "files": files, "truncated": truncated, "limits": {"files": MAX_TREE_FILES, "depth": MAX_TREE_DEPTH}}


def outline(library, id=None, include_archived=False):
    from .latex_outline import outline as build_outline
    row = _project(library, id, include_archived)
    snapshot = tree(library, id, include_archived)
    return {"id": row["id"], **build_outline(Path(row["root"]), row["main_path"], snapshot["files"]), "tree_truncated": snapshot["truncated"]}


def media_preview(library, id=None, path=None, page=1, scale=1, include_archived=False):
    from .latex_media import preview
    return preview(library, _project(library, id, include_archived), path, page, scale)


def read(library, id=None, path=None, include_archived=False, expected_root=None, expected_binding_generation=None):
    row = _project(library, id, include_archived)
    from .latex_project_guard import check_binding
    check_binding(row, expected_root, expected_binding_generation)
    root = Path(row["root"])
    relative = path if path is not None else row["main_path"]
    absolute, relative = _inside(root, relative, "文件路径")
    if absolute.suffix.lower() not in TEXT_SUFFIXES:
        raise ValueError("只支持读取文本源文件")
    if not absolute.is_file():
        raise ValueError("文件不存在")
    size = absolute.stat().st_size
    if size > MAX_FILE_BYTES:
        raise ValueError(f"文件超过 {MAX_FILE_BYTES // 1024} KiB；请在本地编辑器中打开")
    body = absolute.read_text(encoding="utf-8", errors="replace")
    revision = _digest(body)
    latest = library.db.execute(
        "SELECT id,created,origin,sha256 FROM latex_revisions WHERE project_id=? AND path=? ORDER BY created DESC,id DESC LIMIT 1",
        (row["id"], relative),
    ).fetchone()
    return {
        "id": row["id"], "path": relative, "content": body, "revision": revision, "bytes": size,
        "lines": body.count("\n") + 1, "main": relative == row["main_path"],
        "stored_revision": latest["sha256"] if latest else None,
        "stored_at": latest["created"] if latest else None,
        "modified": datetime.fromtimestamp(absolute.stat().st_mtime, timezone.utc).isoformat().replace("+00:00", "Z"),
    }


def lint(library, id=None, mode="editing", main_path=None, paths=None, include_archived=False):
    """Read-only placeholder check; saving and compiling never depend on it."""
    from .latex_lint import lint_project

    row = _project(library, id, include_archived)
    return {"id": row["id"], **lint_project(Path(row["root"]), row["main_path"] if main_path is None else main_path, mode, paths)}


def _atomic_write(destination: Path, body: str, *, newline=None):
    descriptor, temporary = tempfile.mkstemp(prefix=".latex-write-", suffix=".tmp", dir=destination.parent)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8", newline=newline) as handle:
            handle.write(body)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(temporary, (destination.stat().st_mode & 0o777) if destination.exists() else 0o644)
        os.replace(temporary, destination)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)



def write(library, id=None, path=None, content=None, expected_revision=None, origin="reader", include_archived=False, *, preserve_newlines=False):
    row = _project(library, id, include_archived)
    root = Path(row["root"])
    absolute, relative = _inside(root, path, "文件路径")
    if absolute.suffix.lower() not in TEXT_SUFFIXES:
        raise ValueError("只支持写入文本源文件")
    if not isinstance(content, str):
        raise ValueError("文件内容必须是文本")
    if len(content.encode("utf-8")) > MAX_WRITE_BYTES:
        raise ValueError(f"文件内容超过 {MAX_WRITE_BYTES // 1024} KiB")
    if absolute.exists():
        if not absolute.is_file():
            raise ValueError("目标不是普通文件")
        with absolute.open(encoding="utf-8", errors="replace", newline="" if preserve_newlines else None) as handle:
            current_body = handle.read()
        current = _digest(current_body)
        if expected_revision is not None and expected_revision != current:
            raise LatexConflict({"path": relative, "revision": current, "content": current_body if len(current_body) <= MAX_FILE_BYTES else None})
        if current_body == content:
            return {"id": row["id"], "path": relative, "revision": current, "changed": False, "bytes": len(content.encode("utf-8"))}
        previous = current_body
    else:
        if expected_revision not in (None, ""):
            raise LatexConflict({"path": relative, "revision": None, "content": None})
        previous = None
    if previous is not None:
        _remember(library, row["id"], relative, previous, "before-write")
    _atomic_write(absolute, content, newline="" if preserve_newlines else None)
    revision = _digest(content)
    _remember(library, row["id"], relative, content, origin)
    library.db.execute("UPDATE latex_projects SET modified=? WHERE id=?", (now(), row["id"]))
    library.db.commit()
    return {"id": row["id"], "path": relative, "revision": revision, "changed": True, "bytes": len(content.encode("utf-8")), "previous_revision": _digest(previous) if previous is not None else None}


def _remember(library, project_id: str, path: str, body: str, origin: str):
    if len(body.encode("utf-8")) > HISTORY_BYTES:
        return None
    revision_id = "lr-" + uuid.uuid4().hex[:12]
    library.db.execute(
        "INSERT INTO latex_revisions(id,project_id,path,sha256,body,origin,created) VALUES(?,?,?,?,?,?,?)",
        (revision_id, project_id, path, _digest(body), body, str(origin)[:40], now()),
    )
    stale = library.db.execute(
        "SELECT id FROM latex_revisions WHERE project_id=? AND path=? ORDER BY created DESC,id DESC LIMIT -1 OFFSET ?",
        (project_id, path, HISTORY_LIMIT),
    ).fetchall()
    if stale:
        library.db.executemany("DELETE FROM latex_revisions WHERE id=?", [(item["id"],) for item in stale])
    return revision_id


def history(library, id=None, path=None, limit=20, include_archived=False):
    row = _project(library, id, include_archived)
    _, relative = _inside(Path(row["root"]), path if path is not None else row["main_path"], "文件路径")
    limit = max(1, min(int(limit if limit is not None else 20), HISTORY_LIMIT))
    rows = library.db.execute(
        "SELECT id,sha256,length(body) AS bytes,origin,created FROM latex_revisions WHERE project_id=? AND path=? ORDER BY created DESC,id DESC LIMIT ?",
        (row["id"], relative, limit),
    ).fetchall()
    current = None
    absolute, _ = _inside(Path(row["root"]), relative, "文件路径")
    if absolute.is_file():
        current = _digest(absolute.read_text(encoding="utf-8", errors="replace"))
    return {"id": row["id"], "path": relative, "current_revision": current, "revisions": [{"id": item["id"], "sha256": item["sha256"], "bytes": item["bytes"], "origin": item["origin"], "created": item["created"]} for item in rows]}


def _content_of(library, project_row, relative, reference):
    """Body for a revision id, `current`, or `previous` (the last stored revision)."""
    root = Path(project_row["root"])
    absolute, relative = _inside(root, relative, "文件路径")
    if reference in (None, "current"):
        if not absolute.is_file():
            raise ValueError("文件不存在")
        return absolute.read_text(encoding="utf-8", errors="replace")
    if reference == "previous":
        rows = library.db.execute("SELECT body,sha256 FROM latex_revisions WHERE project_id=? AND path=? ORDER BY created DESC,id DESC LIMIT ?", (project_row["id"], relative, HISTORY_LIMIT)).fetchall()
        if not rows:
            raise ValueError("还没有历史版本可以比较")
        current = None
        if absolute.is_file():
            current = _digest(absolute.read_text(encoding="utf-8", errors="replace"))
        for item in rows:
            if item["sha256"] != current:
                return item["body"]
        return rows[0]["body"]
    if isinstance(reference, str) and re.fullmatch(r"lr-[0-9a-f]{12}", reference):
        row = library.db.execute("SELECT body FROM latex_revisions WHERE id=? AND project_id=? AND path=?", (reference, project_row["id"], relative)).fetchone()
        if not row:
            raise ValueError("历史版本不存在")
        return row["body"]
    raise ValueError("版本引用必须是 current、previous 或历史版本 id")


def _unified(before: str, after: str, label_before: str, label_after: str, path: str):
    diff = list(difflib.unified_diff(before.splitlines(), after.splitlines(), fromfile=f"{label_before}/{path}", tofile=f"{label_after}/{path}", lineterm="", n=3))
    text = "\n".join(diff)
    truncated = len(text) > MAX_DIFF_CHARACTERS
    return {"diff": text[:MAX_DIFF_CHARACTERS], "truncated": truncated, "added": sum(1 for line in diff if line.startswith("+") and not line.startswith("+++")), "removed": sum(1 for line in diff if line.startswith("-") and not line.startswith("---")), "changed": bool(diff)}


def diff(library, id=None, path=None, from_revision="previous", to_revision="current", include_archived=False):
    row = _project(library, id, include_archived)
    _, relative = _inside(Path(row["root"]), path if path is not None else row["main_path"], "文件路径")
    before = _content_of(library, row, relative, from_revision)
    after = _content_of(library, row, relative, to_revision)
    result = _unified(before, after, str(from_revision), str(to_revision), relative)
    return {"id": row["id"], "path": relative, "from": str(from_revision), "to": str(to_revision), **result}


def compare(library, a=None, b=None, path=None, include_archived=False):
    left = _project(library, a, include_archived)
    right = _project(library, b, include_archived)
    if left["id"] == right["id"]:
        raise ValueError("请选择两个不同的项目进行比较")
    relative_left = relative_right = path
    if path is None:
        relative_left, relative_right = left["main_path"], right["main_path"]
        if not relative_left or not relative_right:
            raise ValueError("两个项目都需要主文件，或显式给出要比较的文件")
    before = _content_of(library, left, relative_left, "current")
    after = _content_of(library, right, relative_right or relative_left, "current")
    label = relative_left if relative_left == relative_right else f"{left['title']}:{relative_left}"
    result = _unified(before, after, f"{left['title']}", f"{right['title']}", label or "main.tex")
    return {
        "from": {"id": left["id"], "title": left["title"], "root": left["root"], "path": relative_left},
        "to": {"id": right["id"], "title": right["title"], "root": right["root"], "path": relative_right},
        **result,
    }


def _latexmk() -> str:
    found = shutil.which("latexmk")
    if found:
        return found
    candidate = Path(TEXBIN) / "latexmk"
    if candidate.is_file():
        return str(candidate)
    raise ValueError("找不到 latexmk；请安装 TeX Live / MacTeX 后再编译")


def _synctex() -> str:
    found = shutil.which("synctex")
    if found:
        return found
    candidate = Path(TEXBIN) / "synctex"
    if candidate.is_file():
        return str(candidate)
    raise ValueError("找不到 synctex；它随 TeX Live / MacTeX 一起安装，用于 PDF 与源码互跳")


@lru_cache(maxsize=1)
def _default_opentype_fonts() -> str:
    exe = Path(_latexmk()).parent / ("kpsewhich.exe" if os.name == "nt" else "kpsewhich")
    if not exe.is_file():
        return ""
    try:
        completed = subprocess.run(
            [str(exe), "--var-value=OPENTYPEFONTS"],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            timeout=10, check=False,
        )
        return completed.stdout.decode("utf-8", "replace").strip() if completed.returncode == 0 else ""
    except (OSError, subprocess.TimeoutExpired):
        return ""


def _extra_font_dir(library=None):
    if library is not None and getattr(library, "root", None) is not None:
        return Path(library.root) / "fonts"
    home = os.environ.get("DSH_HOME", "").strip()
    return (Path(home) / "paper-library" / "fonts") if home else None


def _can_write_dir(path) -> bool:
    try:
        directory = Path(path)
        directory.mkdir(parents=True, exist_ok=True)
        probe = directory / f".write-probe-{os.getpid()}"
        with open(probe, "wb"):
            pass
        probe.unlink()
        return True
    except OSError:
        return False


def _compile_env(library=None) -> dict:
    env = dict(os.environ)
    path = env.get("PATH", "")
    if Path(TEXBIN).is_dir() and TEXBIN not in path.split(os.pathsep):
        env["PATH"] = os.pathsep.join([TEXBIN, path]) if path else TEXBIN
    # Keep the build non-interactive and reproducible for a hung or missing input.
    lib_root = getattr(library, "root", None) if library is not None else None
    env.setdefault("TEXMFVAR", str(Path.home() / ".texlive" / "texmf-var"))
    if not _can_write_dir(env["TEXMFVAR"]) and lib_root is not None:
        env["TEXMFVAR"] = str(Path(lib_root) / ".paper-library" / "texmf-var")
        _can_write_dir(env["TEXMFVAR"])
    current_temp = env.get("TEMP") or env.get("TMP") or tempfile.gettempdir()
    if lib_root is not None and not _can_write_dir(current_temp):
        fallback_temp = str(Path(lib_root) / ".paper-library" / "tmp")
        if _can_write_dir(fallback_temp):
            env["TEMP"] = fallback_temp
            env["TMP"] = fallback_temp
            env["TMPDIR"] = fallback_temp
    font_dir = _extra_font_dir(library)
    if font_dir is not None and font_dir.is_dir():
        # OPENTYPEFONTS replaces the whole kpathsea list when set, so keep the
        # distribution default list and prepend recursive user font directories.
        # Never clobber defaults with only the user directory when lookup fails.
        default_fonts = env.get("OPENTYPEFONTS") or _default_opentype_fonts()
        if default_fonts:
            env["OPENTYPEFONTS"] = os.pathsep.join([str(font_dir) + "//", default_fonts])
    return env


def _artifact_stamp(path):
    try:
        info = path.stat()
    except OSError:
        return None
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def _require_bool(value, name):
    if not isinstance(value, bool):
        raise ValueError(f"{name} 必须是布尔值")
    return value


def _build_command(latexmk_bin, engine, target, options=None):
    """Assemble the latexmk command line; `-f` keeps Overleaf's continue-on-error default."""
    options = options or {}
    stop_on_first_error = _require_bool(options.get("stop_on_first_error", False), "stop_on_first_error")
    draft_mode = _require_bool(options.get("draft_mode", False), "draft_mode")
    local_web = _require_bool(options.get("local_web", False), "local_web")
    if engine not in ENGINES:
        raise ValueError(f"引擎必须是 {', '.join(ENGINES)} 之一")
    command = [str(latexmk_bin)]
    if local_web:
        command.extend(["-norc", "-no-shell-escape"])
    command.append("-g")
    if draft_mode:
        command.append("-draft")
    command.append(f"-{engine}")
    command.extend(["-interaction=nonstopmode", "-file-line-error", "-synctex=1"])
    command.append("-halt-on-error" if stop_on_first_error else "-f")
    command.append(target)
    return command


def _log_excerpt(output: str, limit: int = LOG_EXCERPT_LIMIT) -> str:
    """Bounded head + tail so early font/package errors survive alongside the fatal summary."""
    if len(output) <= limit:
        return output
    head = min(LOG_EXCERPT_HEAD, limit // 2)
    tail = min(LOG_EXCERPT_TAIL, max(0, limit - head - len(LOG_EXCERPT_MARKER)))
    return output[:head] + LOG_EXCERPT_MARKER + (output[-tail:] if tail else "")


def _remove_aux_files(root: Path):
    removed, kept = [], []
    for directory, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = [name for name in dirnames if name not in SKIP_DIRECTORIES]
        for name in filenames:
            full = Path(directory) / name
            suffix = ".synctex.gz" if full.name.lower().endswith(".synctex.gz") else full.suffix.lower()
            if suffix in AUX_SUFFIXES and not full.is_symlink():
                removed.append(full.relative_to(root).as_posix())
                full.unlink()
            elif suffix in {".pdf", ".tex", ".bib"}:
                kept.append(full.relative_to(root).as_posix())
    return removed, kept


def compile_project(library, id=None, engine="xelatex", timeout_seconds=None, include_archived=False, save_version=False, local_web=False,
                    stop_on_first_error=False, clean_build=False, draft_mode=False):
    row = _project(library, id, include_archived)
    if not isinstance(save_version, bool):
        raise ValueError("save_version 必须是布尔值")
    _require_bool(stop_on_first_error, "stop_on_first_error")
    _require_bool(clean_build, "clean_build")
    _require_bool(draft_mode, "draft_mode")
    if engine not in ENGINES:
        raise ValueError(f"引擎必须是 {', '.join(ENGINES)} 之一")
    root = Path(row["root"])
    main = row["main_path"]
    absolute, main = _inside(root, main, "主文件")
    if not absolute.is_file():
        raise ValueError("主文件不存在；请先设置主文件")
    timeout = COMPILE_TIMEOUT if timeout_seconds is None else int(timeout_seconds)
    if not 5 <= timeout <= COMPILE_MAX_TIMEOUT:
        raise ValueError(f"超时必须在 5–{COMPILE_MAX_TIMEOUT} 秒之间")
    # A verified PDF/SyncTeX pair must come from this invocation, even when an
    # external editor replaced an output which latexmk's cache considers fresh.
    target = f"./{absolute.name}" if local_web else absolute.name
    command = _build_command(_latexmk(), engine, target, {
        "stop_on_first_error": stop_on_first_error, "draft_mode": draft_mode, "local_web": bool(local_web),
    })
    cleaned_count = 0
    if clean_build:
        cleaned_count = len(_remove_aux_files(root)[0])
    env = _compile_env(library)
    if local_web:
        # 浏览器只编译用户选定的本机稿件。跳过 latexmk 配置脚本，关闭引擎 shell escape。
        env["MIKTEX_MPM_AUTOINSTALL"] = "f"
    from .latex_review import source_snapshot, record_build
    version_sources, version_failure = None, None
    if save_version:
        from .latex_versions import capture_sources
        try:
            version_sources = capture_sources(library, row)
        except (OSError, ValueError) as error:
            version_failure = str(error)
    try:
        before = source_snapshot(library, row)
    except (OSError, ValueError):
        before = {}
    candidate = absolute.with_suffix(".pdf")
    sidecar = _synctex_sidecar(candidate)
    previous_pdf = _artifact_stamp(candidate)
    previous_sidecar = _artifact_stamp(sidecar)
    started = datetime.now(timezone.utc)
    try:
        completed = subprocess.run(
            command, cwd=str(absolute.parent), env=env, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout, check=False,
        )
        output = completed.stdout.decode("utf-8", "replace")
        exit_code = completed.returncode
        timed_out = False
    except subprocess.TimeoutExpired as expired:
        output = (expired.stdout or b"").decode("utf-8", "replace")
        exit_code = None
        timed_out = True
    duration_ms = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
    pdf_relative = None
    pages = None
    warnings = []
    pdf_updated = candidate.is_file() and _artifact_stamp(candidate) != previous_pdf
    if pdf_updated:
        pdf_relative = candidate.relative_to(root).as_posix()
        try:
            with library._open_pdf(candidate) as document:
                pages = document.page_count
        except Exception as error:  # A broken output is reported, not hidden.
            warnings.append(f"生成的 PDF 无法读取：{error}")
    elif candidate.is_file():
        pdf_relative = candidate.relative_to(root).as_posix()
        warnings.append("本次编译没有更新主文件旁的 PDF，工作台仍显示上一份预览；请检查 latexmk 的输出目录。")
    elif exit_code == 0:
        warnings.append("本次编译没有在主文件旁生成 PDF；请检查 latexmk 的输出目录。")
    if exit_code not in (0, None) and not warnings:
        warnings.append(f"latexmk 退出码 {exit_code}")
    if timed_out:
        warnings.append(f"latexmk 超过 {timeout} 秒未结束，已停止")
    errors = _parse_errors(output)
    if exit_code not in (0, None) and any("fontspec" in item.lower() or "cannot be found" in item.lower() for item in errors):
        font_dir = _extra_font_dir(library)
        hint = "检测到 fontspec 字体缺失。Fandol 字体已被 TeX Live 移除：新稿件可改用系统字体集（Windows 为 fontset=windows），或"
        hint += f"将 Fandol 的 .otf 字体文件放入本地字体目录 {font_dir} 后重新编译（插件会自动加入字体搜索路径）。" if font_dir else "将 .otf 字体文件放入资料库 fonts 目录后重新编译。"
        warnings.append(hint)
    if pdf_relative and row["pdf_path"] != pdf_relative:
        library.db.execute("UPDATE latex_projects SET pdf_path=?,modified=? WHERE id=?", (pdf_relative, now(), row["id"]))
        library.db.commit()
    elif pdf_relative:
        library.db.execute("UPDATE latex_projects SET modified=? WHERE id=?", (now(), row["id"]))
        library.db.commit()
    if exit_code == 0 and not timed_out and pdf_updated and pages is not None:
        if not sidecar.is_file() or _artifact_stamp(sidecar) == previous_sidecar:
            warnings.append("本次编译没有更新对应的 SyncTeX 数据，当前 PDF 暂不能精确定位")
        else:
            try:
                record_build(library, _project(library, row["id"]), before)
            except (OSError, ValueError) as error:
                warnings.append(f"编译已完成，自审映射未核验：{error}")
    pdf_built_at = None
    if candidate.is_file():
        try:
            pdf_built_at = datetime.fromtimestamp(candidate.stat().st_mtime, timezone.utc).isoformat()
        except OSError:
            pdf_built_at = None
    result = {
        "id": row["id"],
        "engine": engine,
        "command": " ".join(command),
        "exit_code": exit_code,
        "ok": exit_code == 0 and not timed_out and pdf_updated and pages is not None,
        "timed_out": timed_out,
        "duration_ms": duration_ms,
        "pdf_path": pdf_relative,
        "pages": pages,
        "pdf_updated": bool(pdf_updated),
        "pdf_built_at": pdf_built_at,
        "errors": errors[:40],
        "warnings": warnings,
        "log_tail": output[-LOG_TAIL_CHARACTERS:],
        "log_excerpt": _log_excerpt(output),
        "log_truncated": len(output) > LOG_EXCERPT_LIMIT,
        "log_characters": len(output),
        "clean_build": clean_build,
        "cleaned_count": cleaned_count,
        "stop_on_first_error": stop_on_first_error,
        "draft_mode": draft_mode,
        "limits": {"timeout_seconds": timeout, "log_tail_characters": LOG_TAIL_CHARACTERS, "log_excerpt_characters": LOG_EXCERPT_LIMIT},
    }
    if save_version:
        result["version"] = None
        if result["ok"] and not version_failure:
            from .latex_versions import create as save_build_version
            try:
                result["version"] = save_build_version(library, row, engine, version_sources)
            except Exception as error:
                version_failure = str(error) or type(error).__name__
        if result["ok"] and version_failure:
            result["version_error"] = f"编译成功，但版本未保存：{version_failure}"
    return result


def _parse_errors(output: str):
    """`-file-line-error` lines are the actionable failures; include wrapped reason text."""
    lines = output.splitlines()
    found = []
    for index, line in enumerate(lines):
        if re.match(r"^.+:\d+:\s", line) or line.startswith("! "):
            cleaned = line.strip()
            if cleaned.endswith(":"):
                parts = []
                for follow in lines[index + 1:index + 6]:
                    text = follow.strip()
                    if not text:
                        continue
                    if re.match(r"^.+:\d+:\s", follow) or text.startswith("! ") or re.match(r"^l\.\d+", text):
                        break
                    parts.append(text)
                    if len(parts) >= 2:
                        break
                if parts:
                    cleaned = cleaned + " " + " ".join(parts)
            if cleaned and cleaned not in found:
                found.append(cleaned[:400])
        if len(found) >= 40:
            break
    return found


def _project_pdf(library, row) -> Path:
    root = Path(row["root"])
    if not row["pdf_path"]:
        raise ValueError("这个项目还没有 PDF；请先编译")
    absolute, _ = _inside(root, row["pdf_path"], "PDF 路径")
    if not absolute.is_file():
        raise ValueError("记录的 PDF 不存在；请重新编译")
    return absolute


def pdf_pages(library, id=None, include_archived=False):
    row = _project(library, id, include_archived)
    path = _project_pdf(library, row)
    pages = []
    with library._open_pdf(path) as document:
        for page in document:
            width, height = page.rect.width, page.rect.height
            if not all(math.isfinite(value) and value > 0 for value in (width, height)):
                raise ValueError(f"PDF 第 {page.number + 1} 页尺寸无效")
            pages.append({"page": page.number + 1, "width": width, "height": height, "rotation": page.rotation})
        count = document.page_count
    stat = path.stat()
    from .latex_review import build_status
    return {"id": row["id"], "path": row["pdf_path"], "version": f"{stat.st_mtime_ns}:{stat.st_size}", "build": build_status(library, row, path), "page_count": count, "pages": pages, "coordinate_system": "displayed-pdf-points", "rotation_applied": True, "truncated": False, "limits": {"pages": 2000}}


def _pdf_page_entry(library, document, page, scale):
    from .latex_media import render
    from itertools import islice
    current = document[page - 1]
    words = [[*list(library._rect(word[:4], current)), *word[4:]] for word in current.get_text("words")[:20000]]
    annotations = []
    for annotation in islice(current.annots() or [], 300):
        value = library._annotation(current, annotation)
        annotations.append({key: value[key] for key in ("id", "type", "rects", "color")})
    return {"page": page, **render(document, page, scale), "words": words, "annotations": annotations}


def pdf_page(library, id=None, page=1, scale=1.25, include_archived=False):
    from .latex_review import preview_path
    row = _project(library, id, include_archived)
    path = _project_pdf(library, row)
    with library._open_pdf(preview_path(library, row, path)) as document:
        if isinstance(page, bool) or not isinstance(page, int) or not 1 <= page <= document.page_count:
            raise ValueError("页码超出范围")
        return {"id": row["id"], "path": row["pdf_path"], **_pdf_page_entry(library, document, page, scale)}


PDF_PAGE_BATCH_LIMIT = 4
PDF_PAGE_BATCH_MAX_PNG_BYTES = 12 * 1024 * 1024


def pdf_page_batch(library, id=None, pages=None, scale=1.25, include_archived=False):
    """Render 1–4 pages in one worker/PDF session, bounded by cumulative PNG bytes.

    Per-page failures are isolated into `{page, error}` entries so one oversized page
    never drops valid neighbors. `next_pages` carries any budget-deferred remainder.
    """
    from .latex_review import preview_path
    row = _project(library, id, include_archived)
    path = _project_pdf(library, row)
    if pages is None or not isinstance(pages, list) or not 1 <= len(pages) <= PDF_PAGE_BATCH_LIMIT:
        raise ValueError("批量预览页数必须在 1–4 页之间")
    if any(isinstance(p, bool) or not isinstance(p, int) for p in pages) or len(set(pages)) != len(pages):
        raise ValueError("批量预览页码必须是互不重复的整数")
    with library._open_pdf(preview_path(library, row, path)) as document:
        count = document.page_count
        if any(p < 1 or p > count for p in pages):
            raise ValueError("页码超出范围")
        items, next_pages, png_bytes = [], [], 0
        for index, number in enumerate(pages):
            if items and png_bytes >= PDF_PAGE_BATCH_MAX_PNG_BYTES:
                next_pages = pages[index:]
                break
            try:
                entry = _pdf_page_entry(library, document, number, scale)
                approx_bytes = len(entry["image"]) * 3 // 4
                if items and png_bytes + approx_bytes > PDF_PAGE_BATCH_MAX_PNG_BYTES:
                    next_pages = pages[index:]
                    break
                items.append(entry)
                png_bytes += approx_bytes
            except ValueError as exc:
                items.append({"page": number, "error": str(exc)[:400]})
        return {"id": row["id"], "path": row["pdf_path"], "scale": scale, "page_count": count,
                "items": items, "next_pages": next_pages}


def _synctex_sidecar(pdf: Path) -> Path:
    return pdf.with_name(f"{pdf.stem}.synctex.gz")


def _synctex_input_name(pdf: Path, source: Path) -> str:
    """Use the recorded spelling: SyncTeX may not normalize `..` in input names."""
    with gzip.open(_synctex_sidecar(pdf), "rb") as stream:
        data = stream.read(8 * 1024 * 1024 + 1)
    if len(data) > 8 * 1024 * 1024:
        raise ValueError("SyncTeX 记录超过 8 MiB，无法核验映射")
    for line in data.decode("utf-8", "replace").splitlines():
        if not line.startswith("Input:"):
            continue
        parts = line.split(":", 2)
        if len(parts) < 3:
            continue
        name = parts[2]
        recorded = Path(name)
        recorded = recorded if recorded.is_absolute() else pdf.parent / recorded
        if Path(os.path.realpath(recorded)) == source:
            return name
    return os.path.relpath(source, pdf.parent)


def _synctex_pairs(output: str) -> dict:
    """The CLI prints `Key:value` lines between its result markers; unknown keys pass through."""
    pairs = {}
    inside = False
    for line in output.splitlines():
        stripped = line.strip()
        if stripped == "SyncTeX result begin":
            inside = True
            continue
        if stripped == "SyncTeX result end":
            break
        if inside and ":" in line:
            key, _, value = line.partition(":")
            pairs.setdefault(key.strip(), value.strip())
    return pairs


def _finite_point(value, name: str) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{name}必须是数字") from None
    if not math.isfinite(number):
        raise ValueError(f"{name}必须是有限数字")
    return number


def _synctex_ready(library, id, include_archived):
    row = _project(library, id, include_archived)
    root = Path(row["root"])
    pdf = _project_pdf(library, row)
    if not _synctex_sidecar(pdf).is_file():
        raise ValueError("这个 PDF 没有 SyncTeX 数据；请重新编译（编译始终带 -synctex=1）")
    from .latex_review import build_status
    state = build_status(library, row, pdf)
    if not state["verified"]:
        raise ValueError(state["reason"])
    return row, root, pdf, state["source_revisions"]


def _synctex_run(arguments, cwd: Path) -> dict:
    try:
        completed = subprocess.run(
            [_synctex(), *arguments],
            cwd=str(cwd), env=_compile_env(), stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=15, check=False,
        )
    except subprocess.TimeoutExpired:
        raise ValueError("synctex 超过 15 秒未结束，已停止") from None
    output = completed.stdout.decode("utf-8", "replace")
    return _synctex_pairs(output)


def synctex_edit(library, id=None, page=None, x=None, y=None, pdf_version=None, include_archived=False):
    """Inverse search: one point on a PDF page back to its source file and line.

    Coordinates are displayed PDF points with the origin at the top-left corner of
    the page, exactly what pdf_pages reports and what the preview bitmap shows.
    Rotated pages are refused because SyncTeX counts in the unrotated frame.
    """
    row, root, pdf, sources = _synctex_ready(library, id, include_archived)
    from .latex_review import file_digest
    if pdf_version is not None and pdf_version != file_digest(pdf):
        raise ValueError("PDF 版本已变化；请重新载入预览")
    with library._open_pdf(pdf) as document:
        current = library._page(document, page)
        if current.rotation:
            raise ValueError("这一页带旋转，SyncTeX 坐标对不上，暂不支持跳转")
        width, height = current.rect.width, current.rect.height
    x = _finite_point(x, "x 坐标")
    y = _finite_point(y, "y 坐标")
    if not (0 <= x <= width) or not (0 <= y <= height):
        raise ValueError("坐标超出这一页")
    pairs = _synctex_run(["edit", "-o", f"{int(page)}:{x:.3f}:{y:.3f}:{pdf.name}"], pdf.parent)
    source_text = pairs.get("Input")
    if not source_text:
        raise ValueError("这一点没有对应的源码位置（可能落在空白、图片或系统样式上）")
    source = Path(source_text)
    if not source.is_absolute():
        source = pdf.parent / source
    source = Path(os.path.realpath(source))
    if not source.is_relative_to(root):
        raise ValueError("这一点对应项目目录之外的文件，SyncTeX 只跳转到当前项目内的源码")
    relative = source.relative_to(root).as_posix()
    if relative not in sources:
        raise ValueError("目标源码未在这次编译中核验，可能是在编译期间生成或改写的文件")
    try:
        line = int(pairs.get("Line", "0"))
    except ValueError:
        line = 0
    if line < 1:
        raise ValueError("这一点没有对应的源码行号")
    column = None
    try:
        number = int(pairs.get("Column", "-1"))
        if number >= 0:
            column = number
    except ValueError:
        pass
    # The editor hashes decoded text, whereas the build manifest hashes bytes.
    # Derive the editor revision only from bytes that match the verified build.
    source, _ = _inside(root, relative, "源文件路径")
    if not source.is_file():
        raise ValueError("目标源码无法读取，请检查文件后重新编译")
    with source.open("rb") as stream:
        data = stream.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES or hashlib.sha256(data).hexdigest() != sources[relative]:
        raise ValueError("目标源码已变化，请重新编译后再跳转")
    body = data.decode("utf-8", errors="replace").replace("\r\n", "\n").replace("\r", "\n")
    return {
        "id": row["id"], "page": int(page),
        "path": relative,
        "line": line, "column": column,
        "source_revision": _digest(body),
    }


def synctex_view(library, id=None, path=None, line=None, column=None, include_archived=False):
    """Forward search: one source line to its page and rectangle on the PDF.

    The returned box (h, v, W, H) and point (x, y) use the same displayed PDF
    points as synctex_edit; rotation is reported so a caller can refuse to map
    coordinates on a rotated page.
    """
    row, root, pdf, sources = _synctex_ready(library, id, include_archived)
    absolute, relative = _inside(root, path, "源文件路径")
    if not absolute.is_file():
        raise ValueError("源文件不存在")
    if relative not in sources:
        raise ValueError("目标源码未在这次编译中核验，可能是在编译期间生成或改写的文件")
    try:
        line = int(line)
    except (TypeError, ValueError):
        raise ValueError("行号必须是正整数") from None
    if not 1 <= line <= 1_000_000:
        raise ValueError("行号必须是正整数")
    try:
        column = int(column) if column is not None else 0
    except (TypeError, ValueError):
        raise ValueError("列号必须是非负整数") from None
    if not 0 <= column <= 10_000:
        raise ValueError("列号必须是非负整数")
    input_name = _synctex_input_name(pdf, absolute)
    pairs = _synctex_run(["view", "-i", f"{line}:{column}:{input_name}", "-o", pdf.name], pdf.parent)
    if not pairs.get("Page"):
        raise ValueError("这一行在 PDF 里没有对应位置（它可能不产生排版内容，或 PDF 早于这次修改）")
    try:
        page_number = int(pairs["Page"])
    except ValueError:
        raise ValueError("synctex 返回了无法解析的页码") from None
    box = {}
    for key in ("x", "y", "h", "v", "W", "H"):
        try:
            box[key] = float(pairs[key]) if pairs.get(key) not in (None, "") else None
        except ValueError:
            box[key] = None
    with library._open_pdf(pdf) as document:
        current = library._page(document, page_number)
        rotation = current.rotation
    return {
        "id": row["id"], "path": relative, "line": line, "column": column,
        "page": page_number, "rotation": rotation,
        "x": box["x"], "y": box["y"],
        "h": box["h"], "v": box["v"], "W": box["W"], "H": box["H"],
    }


def review_list(library, **args):
    from .latex_review import listing
    return listing(library, **args)


def review_put(library, **args):
    from .latex_review import put
    return put(library, **args)


def review_export(library, **args):
    from .latex_review import export
    return export(library, **args)


def review_delete(library, **args):
    from .latex_review import delete
    return delete(library, **args)


def clean(library, id=None, include_archived=False):
    """Remove only well-known build side files; sources, PDFs and bibliography stay."""
    row = _project(library, id, include_archived)
    root = Path(row["root"])
    removed, kept = _remove_aux_files(root)
    library.db.execute("UPDATE latex_projects SET modified=? WHERE id=?", (now(), row["id"]))
    library.db.commit()
    return {"id": row["id"], "removed": sorted(removed)[:500], "removed_count": len(removed), "kept": sorted(kept)[:200], "limits": {"listed": 500}}


from . import latex_versions, latex_assets, latex_retrieval, latex_pdf_search, latex_git, latex_citation, latex_review, latex_portability
from .latex_formulas import latex_formula_check

ACTIONS = {
    "latex_citation_search": (latex_citation.search, ("query",)),
    "latex_citation_sources": (latex_citation.sources, ("id",)),
    "latex_citation_append": (latex_citation.append, ("id", "path", "version", "entry", "citekey")),
    "latex_git_status": (latex_git.status, ("id",)),
    "latex_git_commit": (latex_git.commit, ("id", "paths", "message", "expected_version")),
    "latex_git_push": (latex_git.push, ("id", "expected_version")),
    "latex_project_create": (create, ("root", "title", "main_path", "create_missing")),
    "latex_project_list": (listing, ("query", "include_archived", "limit", "offset")),
    "latex_project_get": (get, ("id", "include_archived")),
    "latex_project_update": (update, ("id", "title", "main_path", "root", "include_archived", "migrate")),
    "latex_portability": (latex_portability.check, ("id", "target_root")),
    "latex_portable_copy": (latex_portability.portable_copy, ("id", "target_root")),
    "latex_project_archive": (archive, ("id",)),
    "latex_project_restore": (restore, ("id",)),
    "latex_project_link_reading": (latex_versions.link, ("id", "reading_project_id")),
    "latex_version_list": (latex_versions.listing, ("id", "reading_project_id", "limit", "offset")),
    "latex_version_get": (latex_versions.get, ("version_id", "review_pdf_version")),
    "latex_version_pdf_pages": (latex_versions.pdf_pages, ("version_id", "review_pdf_version")),
    "latex_version_pdf_page": (latex_versions.pdf_page, ("version_id", "review_pdf_version", "page", "scale")),
    "latex_version_read": (latex_versions.source, ("version_id", "path")),
    "latex_version_review": (latex_versions.review, ("version_id",)),
    "latex_version_review_export": (latex_versions.review_export, ("version_id",)),
    "latex_tree": (tree, ("id", "include_archived")),
    "latex_asset_import": (latex_assets.import_image, ("id", "name", "data_base64")),
    "latex_table_import": (latex_assets.import_table, ("data_base64", "sheet")),
    "latex_formula_check": (latex_formula_check, ("id",)),
    "latex_outline": (outline, ("id", "include_archived")),
    "latex_media_preview": (media_preview, ("id", "path", "page", "scale", "include_archived")),
    "latex_review_list": (review_list, ("id",)),
    "latex_review_question_context": (latex_review.question_context, ("id", "note_id", "version")),
    "latex_review_put": (review_put, ("id", "note_id", "anchor", "comment", "status", "expected_version", "type", "request_id")),
    "latex_review_export": (review_export, ("id", "format")),
    "latex_review_delete": (review_delete, ("id", "note_id", "expected_version")),
    "latex_read": (read, ("id", "path", "include_archived", "expected_root", "expected_binding_generation")),
    "latex_retrieval_list": (latex_retrieval.listing, ("id", "path", "offset", "limit", "expected_root", "expected_binding_generation")),
    "latex_search": (latex_retrieval.search, ("id", "query", "path", "glob", "case_sensitive", "limit", "expected_root", "expected_binding_generation")),
    "latex_source_search": (latex_retrieval.source_search, ("id", "query", "expected_root", "expected_binding_generation", "paths")),
    "latex_retrieval_read": (latex_retrieval.read, ("id", "path", "start_line", "lines", "expected_root", "expected_binding_generation")),
    "latex_pdf_text": (latex_retrieval.pdf_text, ("id", "path", "page", "pages", "expected_root", "expected_binding_generation")),
    "latex_lint": (lint, ("id", "mode", "main_path", "paths", "include_archived")),
    "latex_write": (write, ("id", "path", "content", "expected_revision", "origin", "include_archived")),
    "latex_compile": (compile_project, ("id", "engine", "timeout_seconds", "include_archived", "save_version", "local_web", "stop_on_first_error", "clean_build", "draft_mode")),
    "latex_pdf_pages": (pdf_pages, ("id", "include_archived")),
    "latex_pdf_page": (pdf_page, ("id", "page", "scale", "include_archived")),
    "latex_pdf_page_batch": (pdf_page_batch, ("id", "pages", "scale", "include_archived")),
    "latex_pdf_search": (latex_pdf_search.search, ("id", "query", "start_page", "expected_version", "version_id", "review_pdf_version")),
    "latex_history": (history, ("id", "path", "limit", "include_archived")),
    "latex_diff": (diff, ("id", "path", "from_revision", "to_revision", "include_archived")),
    "latex_compare": (compare, ("a", "b", "path", "include_archived")),
    "latex_synctex_edit": (synctex_edit, ("id", "page", "x", "y", "pdf_version", "include_archived")),
    "latex_synctex_view": (synctex_view, ("id", "path", "line", "column", "include_archived")),
    "latex_clean": (clean, ("id", "include_archived")),
}


def dispatch(library, request):
    action = request.get("action")
    handler = ACTIONS.get(action)
    if handler is None:
        raise ValueError("Unknown LaTeX action")
    function, keys = handler
    args = {key: request[key] for key in keys if key in request}
    if "id" not in args:
        return function(library, **args)
    # Rebinding is serialized with short writes and rejected while a build is
    # active; reading and saving stay available during long TeX builds.
    from .latex_project_guard import check_binding, project_lock
    project_id = _identifier(args["id"])
    def verify():
        row = _project(library, project_id, include_archived=True)
        guarded = {"latex_write", "latex_compile", "latex_project_update", "latex_project_archive", "latex_project_restore", "latex_project_link_reading",
                   "latex_git_commit", "latex_git_push", "latex_asset_import", "latex_review_put", "latex_review_delete", "latex_review_export", "latex_clean"}
        if action in guarded and row["binding_generation"] and "expected_binding_generation" not in request:
            raise ValueError("项目绑定已变化；请重新打开项目后再操作。未保存的内容仍在当前编辑器中。")
        if "expected_binding_generation" in request and (isinstance(request["expected_binding_generation"], bool) or not isinstance(request["expected_binding_generation"], int)):
            raise ValueError("项目绑定已变化；请重新打开项目。未保存的内容仍在当前编辑器中。")
        check_binding(row, request.get("expected_root"), request.get("expected_binding_generation"))
    if action in {"latex_git_commit", "latex_git_push"}:
        with project_lock(library, project_id, git=True, wait=0):
            verify()
            return function(library, **args)
    if action == "latex_compile":
        with project_lock(library, project_id, compiling=True):
            verify()
            return function(library, **args)
    if action == "latex_project_update":
        with (project_lock(library, project_id), project_lock(library, project_id, compiling=True, wait=0),
              project_lock(library, project_id, git=True, wait=0)):
            verify()
            return function(library, **args)
    if action == "latex_citation_append":
        with project_lock(library, project_id), project_lock(library, project_id, compiling=True, wait=0):
            verify()
            return function(library, **args)
    with project_lock(library, project_id):
        verify()
        return function(library, **args)
