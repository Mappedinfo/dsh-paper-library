# Back up, restore, and migrate a library

> Use a whole-library backup when moving to another machine or path, or when restoring a lost/replaced library snapshot. Citation exports (BibLaTeX, CSL JSON, knowledge JSON, RKOS) are not whole-library backups.

## What copying only `pdfs/` misses

- `pdfs/` keeps managed PDFs, standard PDF annotations, and any embedded `paper-library.csl.json` single-paper metadata.
- `catalog.sqlite3` holds papers, datasets, reading projects, tags/favorites, knowledge records, analysis records and other catalog data. It is lost if only `pdfs/` is copied.
- `<library>/.paper-library/` holds immutable reference snapshots (`snapshots/`) and request bindings (`requests/`).
- `$DSH_HOME/paper-library/<library hash>/state/` holds Paper Library state such as reading positions, drafts, reference selections, language records, vocabulary and checkpoints.

Importing a PDF with embedded metadata reports that single-paper metadata can move with the PDF, but projects, knowledge, analysis and reading state require a whole-library backup.

## Backup

Stop DSH and analysis, import-queue and background work first. SQLite uses its online backup API for a consistent standalone snapshot; other files are copied sequentially.

```sh
paper-library backup --output /path/to/new-backup \
  [--library /path/to/library] [--state-home /path/to/DSH-home]
```

`--output` must be a new directory. The command writes to a temporary sibling and renames it into place on success. Omit `--library` to use the configured default; pass `--state-home` when DSH uses a custom home. From a source checkout, run `node src/cli.mjs backup ...`.

The backup contains `manifest.json`, `library/catalog.sqlite3` (a consistent snapshot, without `-wal`/`-shm`), `library/pdfs/…`, `library/.paper-library/…` and `state/<key>.json`. The manifest records the format and plugin versions, source paths/identities, counts, warnings and a SHA-256 and size for every file. Lock files, temporary files, SQLite WAL/shm files and symlinks are skipped; skipped symlinks are reported as warnings. External synced corpora are not copied and must be rescanned after restore.

## Restore

**Stop DSH and background jobs before restoring.** The target library path and its Paper Library state directory must be absent or empty; restore never overwrites existing data.

```sh
paper-library restore --backup /path/to/backup \
  --to /path/to/new-library [--state-home /path/to/DSH-home]
```

Restore first verifies the manifest, every file size/checksum, and that the backup has no unknown files or links. It then copies the library and state and automatically rebinds plugin-owned path-dependent identities:

- state envelope `library` and every record `revision`, including snapshot IDs referenced inside state values;
- reference snapshot `libraryHash`, content-hash IDs and filenames;
- request identity keys, filenames and `snapshotId`.

The original library and its old state are left untouched. Point the DSH/plugin library configuration at `--to` and restart. The JSON result reports restored counts and old/new identities.

## Boundaries

- **Native DSH conversations are not included.** Paper conversations and model choices remain in DSH's native session storage. Papers' native session IDs are derived from the canonical library path and paper ID, so a different restored path produces new session IDs; old session files remain.
- **DSH settings and external source directories are not included.** External corpora are symlinked and skipped; reconfigure and rescan them after restore.
- This is an offline migration tool, not a live hot backup. Do not manually rename only the state directory, change only the state `library` field without recalculating revisions, or copy snapshot files without updating `libraryHash`, IDs and request keys.

After restoring, confirm the paper/PDF count, open a paper with annotations and reading state, open a paper that used reference snapshots, and rescan any external source.
