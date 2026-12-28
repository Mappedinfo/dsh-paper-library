"""Windows-safe LaTeX project copies without changing manuscript content.

The source project is never modified. A portable copy rewrites only exact
filename/path references to renamed files and directories in bounded UTF-8
text files; ordinary punctuation in titles and prose is left untouched.
"""
from __future__ import annotations

import hashlib
import os
import re
import shutil
import stat as stat_module
import tempfile
from pathlib import Path, PurePosixPath

MANIFEST_SCHEMA = "paper-library-latex-portable.v1"
WINDOWS_RESERVED = {
    "CON", "PRN", "AUX", "NUL", "CLOCK$",
    *(f"COM{index}" for index in range(1, 10)),
    *(f"LPT{index}" for index in range(1, 10)),
}
CHAR_REPLACEMENTS = {
    "<": "＜", ">": "＞", ":": "：", '"': "＂", "/": "／",
    "\\": "＼", "|": "｜", "?": "？", "*": "＊",
}
REWRITE_SUFFIXES = {
    ".tex", ".bib", ".cls", ".sty", ".bst", ".cfg", ".def", ".tikz", ".txt", ".md",
    ".json", ".jsonl", ".csv", ".tsv", ".yaml", ".yml", ".xml", ".html", ".htm", ".svg",
    ".py", ".r", ".js", ".ts", ".mjs", ".sh", ".toml", ".ini", ".log",
}
REWRITE_NAMES = {".latexmkrc", "latexmkrc"}
SKIP_FILES = {".DS_Store", "Thumbs.db", "desktop.ini"}
MAX_FILES = 20000
MAX_DIRECTORIES = 20000
MAX_DEPTH = 32
MAX_BYTES = 16 * 1024 ** 3
MAX_REWRITE_BYTES = 64 * 1024 ** 2
MAX_WINDOWS_PATH = 259
MAX_COMPONENT_UNITS = 255
_BOUNDARY = r"A-Za-z0-9_.\-/\\"


def _is_link(path):
    is_junction = getattr(os.path, "isjunction", None)
    return path.is_symlink() or bool(is_junction and is_junction(path))


def _collect(root):
    """Walk a project without following links and with fixed resource bounds."""
    from .latex import SKIP_DIRECTORIES
    if not root.is_dir():
        raise ValueError("LaTeX 项目目录不存在")
    entries, skipped = [], []
    file_count = directory_count = 0
    total = 0
    for directory, dirnames, filenames in os.walk(root, topdown=True, followlinks=False):
        current = Path(directory)
        rel_dir = "" if current == root else current.relative_to(root).as_posix()
        kept = []
        for name in sorted(dirnames):
            if name in SKIP_DIRECTORIES:
                continue
            full = current / name
            relative = f"{rel_dir}/{name}" if rel_dir else name
            if _is_link(full):
                skipped.append({"path": relative, "kind": "directory", "reason": "symlink-or-junction"})
                continue
            try:
                info = full.lstat()
            except OSError as error:
                skipped.append({"path": relative, "kind": "directory", "reason": error.strerror or str(error)})
                continue
            if not stat_module.S_ISDIR(info.st_mode):
                skipped.append({"path": relative, "kind": "directory", "reason": "not-a-directory"})
                continue
            if len(PurePosixPath(relative).parts) > MAX_DEPTH:
                raise ValueError(f"可移植复制超过路径深度上限 {MAX_DEPTH}：{relative}")
            directory_count += 1
            if directory_count > MAX_DIRECTORIES:
                raise ValueError(f"可移植复制超过目录数量上限 {MAX_DIRECTORIES}")
            entries.append({"kind": "directory", "path": relative, "size": 0})
            kept.append(name)
        dirnames[:] = kept
        for name in sorted(filenames):
            if name in SKIP_FILES:
                continue
            full = current / name
            relative = f"{rel_dir}/{name}" if rel_dir else name
            if _is_link(full):
                skipped.append({"path": relative, "kind": "file", "reason": "symlink-or-junction"})
                continue
            try:
                info = full.lstat()
            except OSError as error:
                skipped.append({"path": relative, "kind": "file", "reason": error.strerror or str(error)})
                continue
            if not stat_module.S_ISREG(info.st_mode):
                skipped.append({"path": relative, "kind": "file", "reason": "not-a-regular-file"})
                continue
            if len(PurePosixPath(relative).parts) > MAX_DEPTH:
                raise ValueError(f"可移植复制超过路径深度上限 {MAX_DEPTH}：{relative}")
            file_count += 1
            if file_count > MAX_FILES:
                raise ValueError(f"可移植复制超过文件数量上限 {MAX_FILES}")
            total += info.st_size
            if total > MAX_BYTES:
                raise ValueError(f"可移植复制超过总字节上限 {MAX_BYTES}")
            entries.append({"kind": "file", "path": relative, "size": info.st_size})
    entries.sort(key=lambda item: (item["path"].count("/"), item["path"]))
    return {"entries": entries, "skipped": skipped, "bytes": total, "files": file_count, "directories": directory_count}


def _utf16_units(value):
    return len(value.encode("utf-16-le")) // 2


def _windows_path_length(root, relative):
    prefix = str(root).replace("/", "\\").rstrip("\\")
    joined = prefix + "\\" + relative.replace("/", "\\") if prefix else relative.replace("/", "\\")
    return _utf16_units(joined)


def _sanitize_component(name):
    reasons = set()
    output = []
    for character in name:
        if ord(character) < 32:
            output.append("_")
            reasons.add("control-character")
        elif character in CHAR_REPLACEMENTS:
            output.append(CHAR_REPLACEMENTS[character])
            reasons.add("invalid-character")
        else:
            output.append(character)
    value = "".join(output)
    trailing = re.search(r"[ .]+$", value)
    if trailing:
        value = value[:trailing.start()] + "".join("＿" if character == " " else "．" for character in trailing.group())
        reasons.add("trailing-character")
    if not value:
        value = "_"
        reasons.add("empty-component")
    if value.split(".", 1)[0].rstrip(" ").upper() in WINDOWS_RESERVED:
        value = "_" + value
        reasons.add("reserved-name")
    return value, reasons


def _collision_suffix(name, kind, digest, length):
    suffix = "~" + digest[:length]
    if kind == "file":
        index = name.rfind(".")
        if 0 < index < len(name) - 1:
            return name[:index] + suffix + name[index:]
    return name + suffix


def _build_mapping(entries, target_root=None):
    """Normalize names deterministically and resolve Windows case-insensitive collisions."""
    files = {}
    directories = {"": ""}
    used = {}
    issues, renamed = [], []
    for entry in sorted(entries, key=lambda item: (item["path"].count("/"), item["path"].casefold(), item["path"])):
        old = entry["path"]
        kind = entry["kind"]
        parent = old.rsplit("/", 1)[0] if "/" in old else ""
        parent_new = directories[parent]
        parent_changed = parent_new != parent
        name = old.rsplit("/", 1)[-1]
        candidate, reasons = _sanitize_component(name)
        siblings = used.setdefault(parent_new.casefold(), set())
        if candidate.casefold() in siblings:
            reasons.add("name-collision")
            digest = hashlib.sha256(old.encode("utf-8")).hexdigest()
            for length in (8, 12, 16, 24, 32, 64):
                proposed = _collision_suffix(candidate, kind, digest, length)
                if proposed.casefold() not in siblings:
                    candidate = proposed
                    break
            else:
                raise ValueError(f"无法为同名路径生成唯一可移植名称：{old}")
        siblings.add(candidate.casefold())
        new = candidate if not parent_new else f"{parent_new}/{candidate}"
        if kind == "directory":
            directories[old] = new
        else:
            files[old] = new
        if parent_changed:
            reasons.add("parent-renamed")
        if _utf16_units(candidate) > MAX_COMPONENT_UNITS:
            reasons.add("component-too-long")
        if target_root is not None and _windows_path_length(target_root, new) > MAX_WINDOWS_PATH:
            reasons.add("path-too-long")
        if new != old:
            renamed.append({"kind": kind, "from": old, "to": new, "reasons": sorted(reasons)})
        if reasons:
            issues.append({"kind": kind, "path": old, "target_path": new, "reasons": sorted(reasons)})
    return {
        "files": files, "directories": directories,
        "renamed": sorted(renamed, key=lambda item: (item["from"].casefold(), item["from"])),
        "issues": sorted(issues, key=lambda item: (item["path"].casefold(), item["path"])),
    }


def _text_file(relative):
    name = relative.rsplit("/", 1)[-1]
    return Path(name).suffix.lower() in REWRITE_SUFFIXES or name in REWRITE_NAMES


def _reference_rewriter(files, directories):
    """Build exact filename/path replacements, never a global punctuation replacement."""
    tokens, conflicts, ambiguous = {}, set(), set()

    def add(token, replacement):
        if not token or token == replacement or token in conflicts:
            return
        if token in tokens and tokens[token] != replacement:
            conflicts.add(token)
            tokens.pop(token, None)
            return
        tokens[token] = replacement

    def add_path(old, new):
        add(old, new)
        add("./" + old, "./" + new)
        old_back, new_back = old.replace("/", "\\"), new.replace("/", "\\")
        add(old_back, new_back)
        add(".\\" + old_back, ".\\" + new_back)
        old_json, new_json = old.replace("/", "\\\\"), new.replace("/", "\\\\")
        add(old_json, new_json)

    for old, new in sorted(files.items()):
        if old != new:
            add_path(old, new)
    for old, new in sorted(directories.items()):
        if not old or old == new:
            continue
        add_path(old, new)
        for separator in ("/", "\\", "\\\\"):
            add(old + separator, new + separator)

    def add_basenames(pairs, directory=False):
        targets = {}
        for old, new in pairs:
            old_name, new_name = old.rsplit("/", 1)[-1], new.rsplit("/", 1)[-1]
            if old_name != new_name:
                targets.setdefault(old_name, set()).add(new_name)
        for old_name, values in sorted(targets.items()):
            if len(values) != 1:
                ambiguous.add(old_name)
                continue
            new_name = next(iter(values))
            if directory:
                for separator in ("/", "\\", "\\\\"):
                    add(old_name + separator, new_name + separator)
            else:
                add(old_name, new_name)

    add_basenames([(old, new) for old, new in files.items() if old != new])
    add_basenames([(old, new) for old, new in directories.items() if old and old != new], directory=True)
    tokens = {token: replacement for token, replacement in tokens.items() if token not in conflicts}
    pattern = None
    if tokens:
        alternatives = "|".join(re.escape(token) for token in sorted(tokens, key=lambda item: (-len(item), item)))
        pattern = re.compile(rf"(?<![{_BOUNDARY}])(?:{alternatives})(?![{_BOUNDARY}])")
    return pattern, tokens, sorted(ambiguous)


def _rewrite_text(data, pattern, tokens):
    if pattern is None:
        return data, 0, None
    if len(data) > MAX_REWRITE_BYTES:
        return data, 0, "text-too-large"
    if b"\x00" in data:
        return data, 0, None
    prefix = b"\xef\xbb\xbf" if data.startswith(b"\xef\xbb\xbf") else b""
    try:
        text = data[len(prefix):].decode("utf-8")
    except UnicodeDecodeError:
        return data, 0, "not-utf8"
    count = 0

    def replace(match):
        nonlocal count
        count += 1
        return tokens[match.group(0)]

    rewritten = pattern.sub(replace, text)
    if not count:
        return data, 0, None
    return prefix + rewritten.encode("utf-8"), count, None


def _reference_report(root, entries, files, pattern, tokens):
    total, details, warnings = 0, [], []
    if pattern is None:
        return {"files": 0, "replacements": 0, "details": []}, warnings
    for entry in entries:
        if entry["kind"] != "file" or not _text_file(entry["path"]):
            continue
        if entry["size"] > MAX_REWRITE_BYTES:
            if pattern is not None:
                warnings.append(f"{entry['path']}: 文本超过引用改写的 64 MiB 上限，按字节复制")
            continue
        try:
            data = (root / entry["path"]).read_bytes()
        except OSError as error:
            warnings.append(f"{entry['path']}: 无法读取文本引用：{error.strerror or error}")
            continue
        _, count, problem = _rewrite_text(data, pattern, tokens)
        if problem == "not-utf8" and pattern is not None:
            warnings.append(f"{entry['path']}: 不是 UTF-8 文本，按字节复制")
        if count:
            total += count
            details.append({"source_path": entry["path"], "target_path": files.get(entry["path"], entry["path"]), "replacements": count})
    return {"files": len(details), "replacements": total, "details": details}, warnings


def _target_path(value, required=True):
    if value is None or value == "":
        if required:
            raise ValueError("可移植复制需要绝对目标目录")
        return None
    if not isinstance(value, str) or not value.strip() or len(value) > 2000 or "\x00" in value:
        raise ValueError("目标目录无效")
    path = Path(value).expanduser()
    if not path.is_absolute():
        raise ValueError("目标目录必须是绝对路径")
    return Path(os.path.realpath(path))


def _analyze(library, id, target_root=None):
    from .latex import _guard_root, _project, _resolve_root
    row = _project(library, id)
    root = _resolve_root(row["root"])
    target = _target_path(target_root, required=False) if target_root else None
    if target is not None:
        _guard_root(library, target)
    collected = _collect(root)
    mapping = _build_mapping(collected["entries"], target)
    pattern, tokens, ambiguous = _reference_rewriter(mapping["files"], mapping["directories"])
    references, warnings = _reference_report(root, collected["entries"], mapping["files"], pattern, tokens)
    if ambiguous:
        warnings.append("多个同名文件/目录映射不同，未自动改写裸名称：" + "、".join(ambiguous))
    if target is None:
        warnings.append("未提供 target_root，未核对目标绝对路径长度")
    too_long = [issue for issue in mapping["issues"] if {"component-too-long", "path-too-long"} & set(issue["reasons"])]
    return {
        "root": root, "target": target, "row": row, "collected": collected, "mapping": mapping,
        "pattern": pattern, "tokens": tokens, "references": references, "warnings": warnings, "too_long": too_long,
    }


def check(library, id=None, target_root=None):
    analyzed = _analyze(library, id, target_root)
    collected, mapping = analyzed["collected"], analyzed["mapping"]
    return {
        "id": analyzed["row"]["id"], "root": str(analyzed["root"]),
        "target_root": str(analyzed["target"]) if analyzed["target"] else None,
        "target_platform": "windows", "path_length_checked": analyzed["target"] is not None,
        "files": collected["files"], "directories": collected["directories"], "bytes": collected["bytes"],
        "renamed": mapping["renamed"], "issues": mapping["issues"], "too_long": analyzed["too_long"],
        "references": analyzed["references"], "skipped": collected["skipped"],
        "warnings": analyzed["warnings"], "manifest_schema": MANIFEST_SCHEMA,
        "limits": {"files": MAX_FILES, "directories": MAX_DIRECTORIES, "depth": MAX_DEPTH, "bytes": MAX_BYTES,
                   "text_rewrite_bytes": MAX_REWRITE_BYTES, "windows_path": MAX_WINDOWS_PATH, "component_utf16": MAX_COMPONENT_UNITS},
    }


def portable_copy(library, id=None, target_root=None):
    target = _target_path(target_root)
    analyzed = _analyze(library, id, str(target))
    root, row = analyzed["root"], analyzed["row"]
    if target == root or target.is_relative_to(root) or root.is_relative_to(target):
        raise ValueError("可移植复制目标不能是源目录，也不能与源目录互相包含")
    if analyzed["too_long"]:
        examples = "；".join(issue["path"] for issue in analyzed["too_long"][:5])
        raise ValueError(f"目标路径仍超过 Windows 可移植长度限制；请缩短目标根目录或源文件名：{examples}")
    if target.exists():
        if target.is_symlink() or not target.is_dir() or any(target.iterdir()):
            raise ValueError("可移植复制目标已存在且非空；请选择新的空目录")
    target.parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=".latex-portable-", dir=target.parent))
    mapping, collected = analyzed["mapping"], analyzed["collected"]
    try:
        for old, new in sorted(mapping["directories"].items(), key=lambda item: (item[1].count("/"), item[1])):
            if old:
                (stage / new).mkdir(parents=True, exist_ok=True)
        references, warnings = [], []
        for entry in collected["entries"]:
            if entry["kind"] != "file":
                continue
            old, new = entry["path"], mapping["files"][entry["path"]]
            source, destination = root / old, stage / new
            destination.parent.mkdir(parents=True, exist_ok=True)
            before = source.stat()
            if analyzed["pattern"] is not None and _text_file(old) and entry["size"] <= MAX_REWRITE_BYTES:
                data, count, problem = _rewrite_text(source.read_bytes(), analyzed["pattern"], analyzed["tokens"])
                if count:
                    destination.write_bytes(data)
                    try:
                        shutil.copystat(source, destination)
                    except OSError:
                        pass
                    references.append({"source_path": old, "target_path": new, "replacements": count})
                else:
                    shutil.copy2(source, destination)
                if problem == "not-utf8" and analyzed["pattern"] is not None:
                    warnings.append(f"{old}: 不是 UTF-8 文本，按字节复制")
            else:
                if _text_file(old) and entry["size"] > MAX_REWRITE_BYTES and analyzed["pattern"] is not None:
                    warnings.append(f"{old}: 文本超过引用改写的 64 MiB 上限，按字节复制")
                shutil.copy2(source, destination)
            after = source.stat()
            if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                raise ValueError(f"源文件在复制期间发生变化，未完成可移植复制：{old}")
        if target.exists():
            target.rmdir()
        os.replace(stage, target)
        if os.name != "nt":
            try:
                os.chmod(target, root.stat().st_mode & 0o777)
            except OSError:
                pass
    except Exception:
        if stage.is_dir() and not stage.is_symlink():
            shutil.rmtree(stage)
        raise
    references = {"files": len(references), "replacements": sum(item["replacements"] for item in references), "details": references}
    return {
        "source_project_id": row["id"], "root": str(target), "target_platform": "windows",
        "files": collected["files"], "directories": collected["directories"], "bytes": collected["bytes"],
        "renamed": mapping["renamed"], "issues": mapping["issues"], "references": references,
        "skipped": collected["skipped"], "warnings": [*analyzed["warnings"], *warnings],
        "manifest_schema": MANIFEST_SCHEMA, "registered": False,
    }
