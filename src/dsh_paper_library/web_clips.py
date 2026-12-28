"""Local web clippings from the Chrome extension.

Clipped pages are user data. Full readable content, Markdown and an optional
cleaned HTML snapshot live beside the catalog under ``clips/``. The catalog
keeps only bounded summaries and relative paths; content is never executed.
"""
from __future__ import annotations

from datetime import date, datetime, timezone
from html.parser import HTMLParser
import hashlib
import json
import os
from pathlib import Path
import re
import uuid
from urllib.parse import urlsplit

from . import library_knowledge
from .portable_io import fsync_directory

SCHEMA = "paper-library.web-clip.v1"
MAX_URL = 4000
MAX_TITLE = 500
MAX_EXCERPT = 20000
MAX_TEXT_BYTES = 2 * 1024 * 1024
MAX_MARKDOWN_BYTES = 4 * 1024 * 1024
MAX_HTML_BYTES = 4 * 1024 * 1024
MAX_SELECTION_BYTES = 500 * 1024
MAX_BLOCKS = 20000
MAX_BLOCKS_BYTES = 4 * 1024 * 1024
MAX_CLIP_BYTES = 12 * 1024 * 1024
MAX_SOURCE_CHARACTERS = 24000
CLIP_ID = re.compile(r"^wc-[a-f0-9]{24}$")
DOI = re.compile(r"^10\.\d{4,9}/\S+$", re.I)
ARTICLE_TYPES = {
    "article", "scholarlyarticle", "newsarticle", "blogposting", "report",
    "techarticle", "medicalscholarlyarticle", "socialmediaposting", "liveblogposting",
}
META_KEYS = {
    "type", "title", "author", "editor", "translator", "issued", "publication_dates",
    "DOI", "URL", "abstract", "container-title", "collection-title", "publisher",
    "publisher-place", "volume", "issue", "page", "ISBN", "ISSN", "language", "edition",
    "number", "event-title", "event-place", "archive", "archive_location", "genre",
    "note", "keywords", "tags", "status", "section", "source", "title-short", "medium",
    "dimensions", "version", "references", "review_status", "venue", "venue_id", "source_id",
    "submitted_at",
}


def stamp():
    return datetime.now(timezone.utc).isoformat()


def canonical_json(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def digest(value):
    return hashlib.sha256(canonical_json(value).encode("utf-8")).hexdigest()


def _text(value, label, *, max_chars=None, max_bytes=None, required=False):
    if not isinstance(value, str):
        raise ValueError(f"{label} must be text")
    if "\x00" in value:
        raise ValueError(f"{label} contains a NUL character")
    if max_chars is not None and len(value) > max_chars:
        raise ValueError(f"{label} exceeds {max_chars} characters")
    if max_bytes is not None and len(value.encode("utf-8")) > max_bytes:
        raise ValueError(f"{label} exceeds {max_bytes} bytes")
    value = value.strip()
    if required and not value:
        raise ValueError(f"{label} must not be empty")
    return value


def _content(value, label, maximum):
    if value in (None, ""):
        return ""
    if not isinstance(value, str):
        raise ValueError(f"{label} must be text")
    if "\x00" in value:
        raise ValueError(f"{label} contains a NUL character")
    if len(value.encode("utf-8")) > maximum:
        raise ValueError(f"{label} exceeds its size limit")
    return value


def _http_url(value, label="URL", required=False):
    if value in (None, ""):
        if required:
            raise ValueError(f"{label} is required")
        return ""
    value = _text(value, label, max_chars=MAX_URL, required=required)
    parsed = urlsplit(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.username or parsed.password:
        raise ValueError(f"{label} must be an HTTP(S) URL without credentials")
    return value


def _url_key(value):
    parsed = urlsplit(value)
    path = parsed.path.rstrip("/") or "/"
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}{path}" + (f"?{parsed.query}" if parsed.query else "")


def _date_string(value):
    if not isinstance(value, str):
        return ""
    match = re.match(r"^\s*(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?", value)
    if not match:
        return ""
    parts = [int(part) for part in match.groups() if part is not None]
    try:
        date(*(parts + [1] * (3 - len(parts))))
    except ValueError:
        return ""
    return "-".join(str(part) if index == 0 else f"{part:02d}" for index, part in enumerate(parts))


def _iso_date(value):
    value = _date_string(value)
    if not value:
        return ""
    parts = [int(part) for part in value.split("-")]
    return {"date-parts": [parts]}


def _clean_doi(value):
    if not isinstance(value, str):
        return ""
    value = re.sub(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", value.strip(), flags=re.I)
    return value.lower() if DOI.match(value) else ""


def _normalize_authors(value):
    if value in (None, "", []):
        return []
    if isinstance(value, str):
        value = [value]
    if not isinstance(value, list) or len(value) > 100:
        raise ValueError("authors must be an array of at most 100 people")
    authors, seen = [], set()
    for person in value:
        if isinstance(person, str):
            clean = {"literal": _text(person, "author", max_chars=500)}
        elif isinstance(person, dict):
            clean = {}
            for field in ("literal", "given", "family"):
                if person.get(field) not in (None, ""):
                    clean[field] = _text(person[field], f"author.{field}", max_chars=500)
        else:
            raise ValueError("Each author must be text or an object")
        if not clean:
            continue
        key = canonical_json(clean).lower()
        if key in seen:
            continue
        seen.add(key)
        authors.append(clean)
    return authors


def _normalize_blocks(value):
    if value in (None, []):
        return []
    if not isinstance(value, list) or len(value) > MAX_BLOCKS:
        raise ValueError(f"blocks must be an array of at most {MAX_BLOCKS} entries")
    blocks = []
    for item in value:
        if not isinstance(item, dict):
            raise ValueError("Each block must be an object")
        kind = _text(item.get("type", ""), "block.type", max_chars=40, required=True)
        text = _content(item.get("text", ""), "block.text", MAX_TEXT_BYTES)
        if not text.strip():
            continue
        block = {"type": kind, "text": text}
        level = item.get("level")
        if isinstance(level, int) and 1 <= level <= 6 and not isinstance(level, bool):
            block["level"] = level
        if isinstance(item.get("ordered"), bool):
            block["ordered"] = item["ordered"]
        blocks.append(block)
        if len(canonical_json(blocks).encode("utf-8")) > MAX_BLOCKS_BYTES:
            raise ValueError("blocks exceed their size limit")
    return blocks


def _sanitize_html(value):
    if not value:
        return ""
    if len(value.encode("utf-8")) > MAX_HTML_BYTES:
        raise ValueError("html snapshot exceeds its size limit")
    cleaned = re.sub(
        r"(?is)<(script|style|iframe|object|embed|noscript|template|form|button|input|select|textarea|link|meta)\b[^>]*>.*?</\1\s*>",
        "", value,
    )
    cleaned = re.sub(r"(?is)<(script|iframe|object|embed|noscript|template|link|meta)\b[^>]*\/?>", "", cleaned)
    cleaned = re.sub(r"(?is)\son[a-z]+\s*=\s*(?:\"[^\"]*\"|'[^']*'|[^\s>]+)", "", cleaned)
    cleaned = re.sub(r"(?is)(href|src|xlink:href)\s*=\s*([\"'])\s*(?:javascript|vbscript|data:text/html):[^\"']*\2", r'\1="#"', cleaned)
    return cleaned


class _MarkdownExtractor(HTMLParser):
    """Small bounded HTML-to-Markdown projection for headless web captures."""

    SKIP = {"script", "style", "noscript", "template", "svg", "head", "nav", "footer", "aside", "form", "button", "select", "textarea", "iframe", "object", "embed"}
    HEADING = {"h1": 1, "h2": 2, "h3": 3, "h4": 4, "h5": 5, "h6": 6}
    BLOCKS = {"p", "div", "section", "article", "main", "li", "blockquote", "tr", "td", "th", "dt", "dd", "figcaption"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.skip = 0
        self.pre = 0
        self.links = []

    def _break(self, count=2):
        while self.parts and self.parts[-1].endswith(" "):
            self.parts[-1] = self.parts[-1].rstrip(" ")
        tail = "".join(self.parts[-2:]) if self.parts else ""
        existing = len(tail) - len(tail.rstrip("\n"))
        if existing < count:
            self.parts.append("\n" * (count - existing))

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in self.SKIP:
            self.skip += 1
            return
        if self.skip:
            return
        values = {key.lower(): (value or "") for key, value in attrs}
        if tag in self.HEADING:
            self._break(2)
            self.parts.append("#" * self.HEADING[tag] + " ")
        elif tag == "p":
            self._break(2)
        elif tag == "li":
            self._break(1)
            self.parts.append("- ")
        elif tag == "blockquote":
            self._break(2)
            self.parts.append("> ")
        elif tag == "pre":
            self._break(2)
            self.parts.append("```\n")
            self.pre += 1
        elif tag == "br":
            self.parts.append("\n")
        elif tag == "a":
            href = values.get("href", "").strip()
            self.links.append(href if href and len(href) <= 2000 and not re.match(r"(?i)\s*(?:javascript|vbscript|data:text/html):", href) else "")
            self.parts.append("[")
        elif tag == "img":
            alt = re.sub(r"\s+", " ", values.get("alt", "")).strip()
            if alt:
                self.parts.append(f"![{alt}]")

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in self.SKIP:
            if self.skip:
                self.skip -= 1
            return
        if self.skip:
            return
        if tag in self.HEADING or tag == "p" or tag == "blockquote":
            self._break(2)
        elif tag in self.BLOCKS:
            self._break(1)
        elif tag == "pre":
            self.pre = max(0, self.pre - 1)
            self.parts.append("\n```\n")
            self._break(2)
        elif tag == "a":
            href = self.links.pop() if self.links else ""
            self.parts.append(f"]({href})" if href else "]")

    def handle_data(self, data):
        if self.skip:
            return
        if self.pre:
            self.parts.append(data)
            return
        text = re.sub(r"\s+", " ", data)
        if text.strip() or (text and self.parts and not self.parts[-1].endswith(("\n", " "))):
            self.parts.append(text)


def _html_markdown(html):
    """Extract a bounded Markdown-like body; raw HTML remains the full snapshot."""
    if not html or not html.strip():
        return ""
    candidates = []
    for tag in ("article", "main"):
        candidates.extend((len(match.group(1)), match.group(1)) for match in re.finditer(fr"(?is)<{tag}\b[^>]*>([\s\S]*?)</{tag}\s*>", html))
    if candidates:
        body = max(candidates, key=lambda value: value[0])[1]
    else:
        match = re.search(r"(?is)<body\b[^>]*>([\s\S]*?)</body\s*>", html)
        body = match.group(1) if match else html
    parser = _MarkdownExtractor()
    try:
        parser.feed(body)
        parser.close()
    except Exception:
        pass
    text = "".join(parser.parts)
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _first(meta, key):
    values = meta.get(key.lower(), [])
    return values[0].strip() if values and isinstance(values[0], str) else ""


class _MetadataParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta = {}
        self.title = ""
        self.canonical = ""
        self.jsonld = []
        self._in_title = False
        self._in_jsonld = False
        self._buffer = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        values = {key.lower(): (value or "") for key, value in attrs}
        if tag == "meta":
            key = (values.get("name") or values.get("property") or "").strip().lower()
            content = values.get("content", "")
            if key and content:
                self.meta.setdefault(key, []).append(content[:20000])
        elif tag == "link" and "canonical" in values.get("rel", "").lower().split():
            self.canonical = self.canonical or values.get("href", "")
        elif tag == "title":
            self._in_title = True
            self._buffer = []
        elif tag == "script" and "ld+json" in values.get("type", "").lower():
            self._in_jsonld = True
            self._buffer = []

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag.lower() in {"title", "script"}:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag == "title" and self._in_title:
            self.title = "".join(self._buffer).strip()
            self._in_title = False
            self._buffer = []
        elif tag == "script" and self._in_jsonld:
            raw = "".join(self._buffer).strip()
            if raw and len(raw) <= 512 * 1024 and len(self.jsonld) < 64:
                self.jsonld.append(raw)
            self._in_jsonld = False
            self._buffer = []

    def handle_data(self, data):
        if self._in_title or self._in_jsonld:
            self._buffer.append(data)


def _walk_json(value):
    if isinstance(value, dict):
        yield value
        for nested in value.values():
            yield from _walk_json(nested)
    elif isinstance(value, list):
        for nested in value:
            yield from _walk_json(nested)


def _json_types(node):
    types = node.get("@type") if isinstance(node, dict) else None
    return {str(value).lower() for value in (types if isinstance(types, list) else [types]) if value}


def _json_authors(value):
    values = value if isinstance(value, list) else [value]
    authors = []
    for author in values:
        if isinstance(author, str):
            authors.append({"literal": author.strip()})
        elif isinstance(author, dict):
            person = {}
            if author.get("name") and not author.get("givenName") and not author.get("familyName"):
                person["literal"] = str(author["name"]).strip()
            else:
                for field, key in (("given", "givenName"), ("family", "familyName")):
                    if author.get(key):
                        person[field] = str(author[key]).strip()
                if author.get("name") and not person:
                    person["literal"] = str(author["name"]).strip()
            if person:
                authors.append(person)
    return _normalize_authors(authors)


def _jsonld_metadata(blocks, url):
    nodes = []
    for raw in blocks:
        try:
            nodes.extend(_walk_json(json.loads(raw)))
        except Exception:
            continue
    articles = [node for node in nodes if _json_types(node) & ARTICLE_TYPES]
    pages = [node for node in nodes if _json_types(node) & {"webpage", "website", "creativework"}]
    node = articles[0] if articles else (pages[0] if pages else None)
    if node is None:
        return {}
    meta = {}
    title = node.get("headline") or node.get("name")
    if isinstance(title, str) and title.strip():
        meta["title"] = title.strip()
    authors = _json_authors(node.get("author"))
    if authors:
        meta["authors"] = authors
    for source, target in (("datePublished", "published"), ("dateModified", "modified")):
        if node.get(source):
            value = _date_string(str(node[source]))
            if value:
                meta[target] = value
    description = node.get("description") or node.get("abstract")
    if isinstance(description, str) and description.strip():
        meta["excerpt"] = description.strip()
    language = node.get("inLanguage")
    if isinstance(language, str) and language.strip():
        meta["language"] = language.strip()
    publisher = node.get("publisher")
    if isinstance(publisher, dict) and isinstance(publisher.get("name"), str):
        meta["publisher"] = publisher["name"].strip()
    periodical = node.get("isPartOf")
    if isinstance(periodical, dict) and isinstance(periodical.get("name"), str):
        meta["container_title"] = periodical["name"].strip()
    identifier = node.get("identifier")
    values = identifier if isinstance(identifier, list) else [identifier]
    for value in values:
        candidate = value.get("value") if isinstance(value, dict) else value
        doi = _clean_doi(str(candidate or ""))
        if doi:
            meta["doi"] = doi
            break
    for key in ("url", "mainEntityOfPage"):
        value = node.get(key)
        if isinstance(value, dict):
            value = value.get("@id") or value.get("url")
        if isinstance(value, str):
            try:
                meta["url"] = _http_url(value, "canonical URL")
            except ValueError:
                pass
    return meta


def parse_html_metadata(html, url):
    """Conservative metadata fallback for a clip whose sender omitted fields."""
    parser = _MetadataParser()
    try:
        parser.feed(html)
        parser.close()
    except Exception:
        pass
    meta = parser.meta
    result = {}
    title = _first(meta, "citation_title") or _first(meta, "dc.title") or _first(meta, "og:title") or _first(meta, "twitter:title") or parser.title
    if title:
        result["title"] = title
    authors = [{"literal": value.strip()} for value in meta.get("citation_author", []) if value.strip()]
    if not authors:
        authors = [{"literal": value.strip()} for value in meta.get("author", meta.get("dc.creator", [])) if value.strip()]
    if authors:
        result["authors"] = _normalize_authors(authors)
    doi = _first(meta, "citation_doi") or _first(meta, "dc.identifier") or _first(meta, "prism.doi")
    if _clean_doi(doi):
        result["doi"] = _clean_doi(doi)
    published = _first(meta, "citation_publication_date") or _first(meta, "citation_date") or _first(meta, "article:published_time") or _first(meta, "dc.date")
    modified = _first(meta, "article:modified_time") or _first(meta, "og:updated_time")
    if _date_string(published):
        result["published"] = _date_string(published)
    if _date_string(modified):
        result["modified"] = _date_string(modified)
    excerpt = _first(meta, "citation_abstract") or _first(meta, "og:description") or _first(meta, "description") or _first(meta, "twitter:description")
    if excerpt:
        result["excerpt"] = excerpt
    site_name = _first(meta, "og:site_name") or _first(meta, "application-name")
    if site_name:
        result["site_name"] = site_name
    container = _first(meta, "citation_journal_title") or _first(meta, "citation_conference_title")
    if container:
        result["container_title"] = container
        result["type"] = "paper-conference" if _first(meta, "citation_conference_title") else "article-journal"
    elif _first(meta, "citation_title"):
        result["type"] = "article"
    language = _first(meta, "citation_language") or _first(meta, "og:locale")
    if language:
        result["language"] = language
    canonical = parser.canonical or _first(meta, "og:url")
    if canonical:
        try:
            result["url"] = _http_url(canonical, "canonical URL")
        except ValueError:
            pass
    json_meta = _jsonld_metadata(parser.jsonld, url)
    for key, value in json_meta.items():
        result.setdefault(key, value)
    return result


def _normalize_metadata(raw, clip, html_meta):
    provided = raw.get("metadata") if isinstance(raw.get("metadata"), dict) else {}
    meta = {key: provided[key] for key in META_KEYS if provided.get(key) not in (None, "", [], {})}
    for key, limit in (("type", 80), ("genre", 200), ("review_status", 40), ("venue", 350), ("venue_id", 500), ("source_id", 500)):
        if raw.get(key) not in (None, "") and not meta.get(key):
            meta[key] = _text(raw[key], key, max_chars=limit)
    title = _text(raw.get("title") or clip.get("title") or html_meta.get("title") or provided.get("title") or "Untitled", "title", max_chars=MAX_TITLE)
    meta["title"] = title
    url = clip["canonical_url"]
    meta["URL"] = url
    meta["web_clip_url_key"] = _url_key(url)

    authors = (
        _normalize_authors(raw.get("authors"))
        or _normalize_authors(provided.get("author"))
        or _normalize_authors(html_meta.get("authors"))
    )
    if authors:
        meta["author"] = authors

    doi = _clean_doi(raw.get("doi")) or _clean_doi(provided.get("DOI")) or _clean_doi(html_meta.get("doi"))
    if doi:
        meta["DOI"] = doi

    published = _date_string(raw.get("published")) or _date_string(html_meta.get("published")) or ""
    if published:
        meta["issued"] = _iso_date(published)
        dates = dict(meta.get("publication_dates") or {}) if isinstance(meta.get("publication_dates"), dict) else {}
        dates.setdefault("published", published)
        meta["publication_dates"] = dates

    excerpt = raw.get("excerpt") or html_meta.get("excerpt") or ""
    if isinstance(excerpt, str) and excerpt.strip():
        excerpt = _text(excerpt, "excerpt", max_chars=MAX_EXCERPT)
        if not meta.get("abstract"):
            meta["abstract"] = excerpt

    language = raw.get("language") or html_meta.get("language") or ""
    if isinstance(language, str) and language.strip():
        meta.setdefault("language", language.strip()[:80])
    site_name = raw.get("site_name") or html_meta.get("site_name") or html_meta.get("publisher") or ""
    if isinstance(site_name, str) and site_name.strip():
        site_name = site_name.strip()[:500]
        meta.setdefault("container-title", site_name)
        meta.setdefault("publisher", site_name)
    container = html_meta.get("container_title")
    if isinstance(container, str) and container.strip():
        meta.setdefault("container-title", container.strip()[:500])
    if not meta.get("type"):
        meta["type"] = html_meta.get("type") or "webpage"
    return meta


def _clip_root(library, create=False):
    root = library.root / "clips"
    if root.is_symlink():
        raise ValueError("Web clip storage cannot be a symbolic link")
    if create:
        root.mkdir(mode=0o700, exist_ok=True)
        if root.is_symlink() or not root.is_dir():
            raise ValueError("Web clip storage is unavailable")
    return root


def _write_private(path, text):
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex[:8]}.tmp")
    try:
        with open(temporary, "x", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(temporary, 0o600)
        os.replace(temporary, path)
        fsync_directory(path.parent)
    finally:
        if temporary.exists():
            temporary.unlink()


def _existing_by_url(library, url, canonical_url):
    key, canonical_key = _url_key(url), _url_key(canonical_url)
    keys = {key, canonical_key}
    rows = library.db.execute(
        """SELECT p.id, p.metadata FROM papers p LEFT JOIN paper_archive a ON a.paper_id=p.id
           WHERE a.paper_id IS NULL AND (
             json_extract(p.metadata,'$.web_clip_url_key') IN (?,?) OR
             json_extract(p.metadata,'$.URL') IN (?,?) OR
             json_extract(p.metadata,'$.canonical_url') IN (?,?)
           ) ORDER BY p.modified DESC""",
        (key, canonical_key, url, canonical_url, url, canonical_url),
    ).fetchall()
    if not rows:
        rows = library.db.execute(
            """SELECT p.id, p.metadata FROM papers p LEFT JOIN paper_archive a ON a.paper_id=p.id
               WHERE a.paper_id IS NULL ORDER BY p.modified DESC LIMIT 2000"""
        ).fetchall()
    for row in rows:
        try:
            metadata = json.loads(row["metadata"])
        except Exception:
            continue
        candidates = {metadata.get("URL"), metadata.get("canonical_url")}
        if any(isinstance(value, str) and value and _url_key(value) in keys for value in candidates):
            return row["id"]
    return None


def _missing_fields(item, metadata):
    return {
        key: value for key, value in metadata.items()
        if key not in {"web_clips", "web_clip"} and (key not in item or item[key] in (None, "", [], {}))
    }


def import_clip(library, request):
    raw = request.get("clip") if isinstance(request.get("clip"), dict) else request
    if not isinstance(raw, dict):
        raise ValueError("clip must be an object")
    if len(canonical_json(raw).encode("utf-8")) > MAX_CLIP_BYTES:
        raise ValueError("web clip exceeds its size limit")
    url = _http_url(raw.get("url"), "url", required=True)
    canonical_url = _http_url(raw.get("canonical_url"), "canonical_url")
    raw_html = raw.get("html") if isinstance(raw.get("html"), str) else ""
    html_meta = parse_html_metadata(raw_html, url) if raw_html else {}
    html = _sanitize_html(raw_html)
    canonical_url = canonical_url or _http_url(html_meta.get("url"), "canonical_url") or url
    mode = raw.get("mode") if raw.get("mode") in {"page", "selection"} else "page"
    title = _text(raw.get("title") or html_meta.get("title") or "Untitled", "title", max_chars=MAX_TITLE)
    selection = _content(raw.get("selection"), "selection", MAX_SELECTION_BYTES)
    text = _content(raw.get("text"), "text", MAX_TEXT_BYTES)
    markdown = _content(raw.get("markdown"), "markdown", MAX_MARKDOWN_BYTES)
    if mode == "selection":
        if not selection:
            raise ValueError("Selection clip requires selected text")
        text = selection
        markdown = selection
    if mode != "selection" and not (text.strip() or markdown.strip()) and html:
        derived = _html_markdown(html)
        if derived:
            markdown = _content(derived, "markdown", MAX_MARKDOWN_BYTES)
    if not (text.strip() or markdown.strip() or selection.strip()):
        raise ValueError("Web clip requires text, markdown or selection")
    if not text.strip():
        text = markdown
    if not markdown.strip():
        markdown = text
    blocks = _normalize_blocks(raw.get("blocks"))
    metadata = _normalize_metadata(raw, {"title": title, "url": url, "canonical_url": canonical_url}, html_meta)
    captured_at = raw.get("captured_at")
    if not isinstance(captured_at, str) or not re.match(r"^\d{4}-\d{2}-\d{2}T", captured_at):
        captured_at = stamp()
    published = _date_string(raw.get("published")) or _date_string(html_meta.get("published")) or ""
    modified = _date_string(raw.get("modified")) or _date_string(html_meta.get("modified")) or ""
    excerpt = _text(raw.get("excerpt") or html_meta.get("excerpt") or "", "excerpt", max_chars=MAX_EXCERPT)
    language = _text(raw.get("language") or html_meta.get("language") or "", "language", max_chars=80)
    site_name = _text(raw.get("site_name") or html_meta.get("site_name") or html_meta.get("publisher") or "", "site_name", max_chars=500)
    authors = _normalize_authors(raw.get("authors")) or _normalize_authors(html_meta.get("authors"))
    content_hash = digest({
        "url": url, "canonical_url": canonical_url, "title": title, "text": text,
        "markdown": markdown, "selection": selection, "metadata": metadata, "blocks": blocks,
    })

    root = _clip_root(library, create=True)
    while True:
        clip_id = "wc-" + uuid.uuid4().hex[:24]
        directory = root / clip_id
        try:
            directory.mkdir(mode=0o700)
            break
        except FileExistsError:
            continue
    files = {"clip": f"clips/{clip_id}/clip.json", "markdown": f"clips/{clip_id}/content.md"}
    source_value = raw.get("source")
    source_kind = source_value.get("kind") if isinstance(source_value, dict) and isinstance(source_value.get("kind"), str) else "chrome-extension"
    if source_kind not in {"chrome-extension", "headless", "cli", "agent"}:
        source_kind = "chrome-extension"
    clip_record = {
        "schema": SCHEMA, "id": clip_id, "url": url, "canonical_url": canonical_url,
        "title": title, "authors": authors, "published": published, "modified": modified,
        "site_name": site_name, "excerpt": excerpt, "language": language, "mode": mode,
        "text": text, "markdown": markdown, "selection": selection, "blocks": blocks,
        "metadata": metadata, "captured_at": captured_at, "content_hash": content_hash,
        "source": {"kind": source_kind},
        "files": {"markdown": "content.md", **({"html": "snapshot.html"} if html else {})},
    }
    _write_private(directory / "content.md", markdown)
    if html:
        files["html"] = f"clips/{clip_id}/snapshot.html"
        _write_private(directory / "snapshot.html", html)
    _write_private(directory / "clip.json", json.dumps(clip_record, ensure_ascii=False, indent=2, allow_nan=False) + "\n")
    summary = {
        "id": clip_id, "url": url, "canonical_url": canonical_url, "title": title,
        "site_name": site_name, "excerpt": excerpt[:1000], "clipped_at": captured_at,
        "mode": mode, "text_characters": len(text), "markdown_bytes": len(markdown.encode("utf-8")),
        "content_hash": content_hash, "files": files,
    }

    existing_id = _existing_by_url(library, url, canonical_url)
    if existing_id:
        item = library.get(existing_id)
        clips = item.get("web_clips") if isinstance(item.get("web_clips"), list) else []
        patch = _missing_fields(item, metadata)
        patch["web_clips"] = [*clips, summary]
        item = library.update(existing_id, patch)
        result = {"imported": 0, "duplicates": 1}
    else:
        result = library.import_items(items=[metadata])
        item = result["items"][0]
        clips = item.get("web_clips") if isinstance(item.get("web_clips"), list) else []
        patch = {"web_clips": [*clips, summary]}
        item = library.update(item["id"], patch)

    warnings = []
    source = None
    try:
        library_knowledge.setup(library)
        source_text = (text or markdown or selection).strip()[:MAX_SOURCE_CHARACTERS]
        source = library_knowledge.source_put(library, {
            "entity": {"kind": "paper", "id": item["id"]},
            "kind": "source-note", "text": source_text,
            "url": canonical_url or url, "title": title[:500],
        })
    except Exception as error:
        warnings.append(f"网页内容已保存，但未登记为知识来源：{error}")
    return {
        "item": item, "clip": summary, "clip_id": clip_id,
        "source": source, "source_id": source["id"] if source else None,
        "imported": result.get("imported", 0), "duplicate": bool(result.get("duplicates", 0)),
        "warnings": warnings,
    }


def get_clip(library, request):
    clip_id = request.get("clip_id") or request.get("id")
    if not isinstance(clip_id, str) or not CLIP_ID.match(clip_id):
        raise ValueError("Invalid web clip identifier")
    root = _clip_root(library)
    directory = root / clip_id
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError("Web clip not found")
    path = directory / "clip.json"
    if path.is_symlink() or not path.is_file():
        raise ValueError("Web clip not found")
    if path.stat().st_size > MAX_CLIP_BYTES:
        raise ValueError("Web clip exceeds its size limit")
    return json.loads(path.read_text(encoding="utf-8"))
