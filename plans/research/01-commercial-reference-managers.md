# Product UI & Interaction Benchmark Report for Paper Library v0.7.1

## Scope and measurement note

Sources below prioritize official manuals, official help centers, official release notes, project READMEs/wikis, and vendor-authored papers. Later releases are included where they describe current patterns, but **Zotero 7 behavior is separated from later Zotero changes**: multiple main windows and multiple independent library tabs were added in Zotero 11, not Zotero 7 ([Zotero 11 for Developers](https://www.zotero.org/support/dev/zotero_11_for_developers), [Zotero 7 for Developers](https://www.zotero.org/support/dev/zotero_7_for_developers)).

Pane widths in these products are generally draggable and version-dependent. Below, **region topology and placement are exact documented structure**; percentages marked with `~` are practical planning bands for a ~1440 px desktop window inferred from documented layouts/screenshots, not fixed vendor pixel specifications.

---

## 1. Cross-benchmark conclusions for Paper Library

1. **One canonical paper object, multiple non-destructive memberships.** Zotero collections and ReadCube Lists behave like playlists, not filesystem moves: an item can appear in several collections without duplication, and deleting a collection does not delete the paper ([Zotero Collections & Tags](https://www.zotero.org/support/collections_and_tags), [ReadCube Organizing](https://about.readcube.com/help-center/how-to-organize-articles-in-readcube-a-step-by-step-guide/)). Paperpile similarly combines hierarchical folders with orthogonal color labels and Starred ([Paperpile Organize](https://paperpile.com/h/organize-library/)). For Paper Library, keep one paper identity shared by folders/collections, tags, matrices/datasets, boards, radar nodes, and LaTeX citations.

2. **Three distinct tiers of progressive disclosure work better than feature tabs.**
   - *Selection micro-surface*: Zotero’s selection color popup, SciSpace’s Explain/Summarize/Related/Highlight bar, Paperpile’s row `A` abstract/`I` details/`Y` files inline expansions ([Zotero PDF Reader](https://www.zotero.org/support/pdf_reader), [AAAI SciSpace Copilot](https://ojs.aaai.org/index.php/AAAI/article/view/30578/32740), [Paperpile List View](https://paperpile.com/h/view-navigate-library/)).
   - *Persistent inspector*: Zotero 7’s collapsible vertical sections plus icon side-navigation rail, Mendeley’s Info panel, ReadCube’s Details/Edit/Notes/Highlights side panel ([Zotero 7 blog](https://www.zotero.org/blog/zotero-7/), [Mendeley Library Guide](https://www.mendeley.com/guides/mendeley-reference-manager/01-your-mendeley-library), [ReadCube Search Highlights](https://about.readcube.com/help-center/see-why-your-search-results-matched-library-search-result-highlighting/)).
   - *On-demand parallel panel*: Paperpile’s filter and online-search panels can be “popped out” beside the reference list; ReadCube’s 2026 Research Assistant opens as a resizable, minimizable floating panel or expands to full screen, while artifacts open in a resizable side panel ([Paperpile UI](https://paperpile.com/h/user-interface-explained/), [Paperpile Search Online](https://paperpile.com/h/search-online/), [ReadCube Release Notes](https://about.readcube.com/release-notes/)).

3. **Reading metadata and editing metadata should share an inspector, not force a mode switch.** Zotero 7 keeps a customizable title/citation header visible even when Info is collapsed, and automatically switches to Stacked layout when horizontal space narrows ([Zotero 7 blog](https://www.zotero.org/blog/zotero-7/), [7.0 changelog](https://www.zotero.org/support/7.0_changelog)). EndNote separates read-only Summary + formatted Preview from explicit Edit and PDF tabs, and lets users pop a reference out into a larger window with Edit & PDF side by side ([EndNote Reference Panel](https://docs.endnote.com/docs/endnote/2025/v1/macos/en/content/03editref/the_reference_panel.htm)). Paperpile offers an explicit Save/Cancel edit dialog, but reduces friction with Save & Next/Back, optional-field pinning, live citation preview, and a right-side PDF preview from which selected text can be assigned to a field ([Paperpile Edit Metadata](https://paperpile.com/h/edit-metadata/)).

4. **Unlocked versus locked annotation tools must be visually unmistakable.** Zotero defaults to *unlocked* mode: nothing active in toolbar, selecting text produces a color popup. *Locked* mode keeps a highlight/underline tool active so every selection immediately annotates ([Zotero PDF Reader](https://www.zotero.org/support/pdf_reader)). Paperpile also separates markup mode (`0` toggles it off/on) from pointer selection and shows a contextual formatting bar on an existing annotation ([Paperpile Annotations](https://paperpile.com/h/add-notes-annotate-pdfs/)). PDF Expert explicitly tells readers to leave Annotate/Edit tabs inactive for pure reading ([PDF Expert Reading Mode](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/reading-mode)).

5. **AI works best as a three-level continuum, not a modal or a disconnected tab.**
   - Selection action → immediate local result (SciSpace Explain/Snip Explain; Translate for Zotero popup; Awesome GPT selected-text actions).
   - Docked side panel or bottom dock → continuous Q&A with source scope and history (ReadCube PDF AI, PDF Expert Web Copilot, Awesome GPT PDF sidebar).
   - Resizable/full-workspace artifact surface → tables, matrices, charts, slides, or saved reports (ReadCube artifact cards opening a resizable side panel; SciSpace literature matrix) ([SciSpace Chat PDF](https://scispace.com/chat-pdf), [Translate for Zotero](https://github.com/windingwind/zotero-pdf-translate), [Awesome GPT docs](https://plugins.muisedestiny.xyz/docs/gpt), [ReadCube Release Notes](https://about.readcube.com/release-notes/)).

6. **Prompt chips should edit the composer, not fire blindly.** ReadCube’s Research Assistant example prompt chips load text into the input for editing before sending; its summary modes offer Brief / Standard / Deep Dive and let users rerun an existing summary at another depth without starting a new thread ([ReadCube release notes page 4](https://about.readcube.com/release-notes/page/4/)).

7. **Background work belongs in a collapsible, resumable bottom task surface.** Paperpile shows long-running imports/syncs in a bottom progress window that can be minimized while tasks continue ([Paperpile UI](https://paperpile.com/h/user-interface-explained/)). ReadCube added collapsible progress cards with Resume after a stopped run, clear Stopped versus Done visuals, and persistent Run states ([ReadCube Release Notes](https://about.readcube.com/release-notes/)). Mendeley uses a bottom Action Panel only when checkboxes select items ([Mendeley Searching & Organizing](https://www.mendeley.com/guides/mendeley-reference-manager/03-searching-and-organizing-references)).

8. **Automation should be event-driven and reversible, with context-menu opt-in.** Actions & Tags maps events (`createItem`, `openFile`, `closeTab`, `createAnnotation`, etc.) to tag operations or scripts, and only shows actions in right-click menus when a Menu Label is configured ([Actions & Tags](https://github.com/windingwind/zotero-actions-tags)). Attanger pairs automatic rename/move rules with native templates, live path previews, conservative collision handling, opt-in shortcuts, and Undo Move ([Attanger](https://github.com/MuiseDestiny/zotero-attanger)). MarginNote similarly automates excerpt → mind-map placement → review deck with per-tool overrides ([MarginNote Excerpt Automation](https://manual.marginnote.com.cn/mn4/en/excerpt-tools-their-automation/)).

9. **Cross-pane linking needs a user-facing direction switch.** MarginNote’s linked document/mind-map view has four modes: document → map, map → document, two-way, or off ([MarginNote Linked View](https://manual.marginnote.com.cn/mn4/en/mind-map-document-linked-view/)). This directly prevents citation graphs, boards, or AI evidence lists from hijacking reading position.

10. **State-reset bugs reveal high-value interaction invariants.** Official release notes document these concrete failures worth preventing by design:
    - Zotero 7.0.9 stopped forcing a switch to Annotations when clicking a PDF highlight while the sidebar was on Outline; it also added Outline search ([7.0 changelog](https://www.zotero.org/support/7.0_changelog)).
    - ReadCube fixed Annotations filter text persisting across different articles and selection being lost on refresh ([ReadCube release notes page 4](https://about.readcube.com/release-notes/page/4/)).
    - Mendeley fixed the right-hand panel opening automatically on sync and checkboxes becoming unchecked when opening the panel ([Mendeley 2.130.2 notes](https://www.mendeley.com/release-notes-reference-manager/v2.130.2)).

---

## 2. Summary comparison table

| Tool | Navigation / library view | Reader toolbar / layout | Annotation sidebar | AI placement | Metadata editing | Shortcuts & command palette | Progressive disclosure / modals |
|---|---|---|---|---|---|---|---|
| **Zotero 7** | 3 panes: left libraries/collections + bottom tag selector; center sortable tree/table + search; right collapsible-section item pane with icon side nav. One main library tab in v7 plus PDF/note tabs; optional separate windows. | Two toolbars: tab strip + reader bar. Left Outline/Thumbnails/Annotations sidebar; PDF center; optional right Notes/item context pane. Unlocked selection popup vs locked tool. | Left sidebar Annotations with color/tag/text filtering; drag to Notes pane or separate note window; right-click Add to Note. | Native v7 core: none. Plugins dock in item pane/reader sidebar or floating popups/windows. | Inline right-pane fields, custom header (Title / T+C+Y / Citation) stays visible; nonmodal Duplicate merge field picker in right pane. | Rich official shortcuts, partial preference remapping, `Ctrl/Cmd+;` open-tabs menu, collection search; no global command palette. Better Notes adds `/` palette in editor. | High: hover reference/figure popups, collapsible sections, attachment preview, context menus; Advanced Search and Create Bibliography still use dialogs/windows. |
| **Zotero plugins (Style / BN / AT+Attanger / Translate+GPT)** | Style: extra heatmap/tags/rating columns, View Groups, nested tags, kanban/gallery. BN: note tabs with outline/editor/context. | Translate: selection popup + item-pane section + optional annotation comment. GPT: PDF sidebar, note sidebar, floating or standalone panels. | BN context pane has tags, related, relation graph, inbound/outbound links; note backlinks from annotations via tags/templates. | GPT docks in PDF/note sidebars, selection popup, floating window; 5 surfaces including library AskPDF. | Attanger live filename preview, safe rename/move/match/undo; Style column header settings. | AT shortcut recorder + context-menu label opt-in; BN `/` or `Ctrl/Cmd+/`; Translate `Ctrl+T` (context overloaded). | View Groups manage column overload, though long-press/right-click View Group actions are low-discoverability. Translation buttons hide contextually (e.g. Add to Note only with active editor). |
| **ReadCube Papers** | Left navigation libraries/lists/nested Smart Lists/tags; center enhanced list with hover rating/color cells, unread bold; right side detail panel with tabs. Lists are playlist-like. | ePDF top-left menu (Thumbnails, Figures, Supplements, Citations, Notes, Bibliography, Recommend, Export); top-middle cursor/zoom/view tools; top-right Find/AI/Import/Download. | Notes section in left document menu; library right panel has Notes and contextual Highlights tab; annotation filter resets per article. | PDF AI Assistant from toolbar; Chat with Papers up to 20 PDFs; Research Assistant sparkle toolbar → resizable/minimizable floating panel or full screen; artifacts open in resizable side panel. | Right side panel Details/Edit/Notes tabs; AI can update star/rating/color/custom fields with a changes side panel. | Limited documented shortcuts (`Ctrl/Cmd+F`, `A`, tab switching/closing), several nonstandard mappings; no general command palette. Inline query syntax assistant now reduces need for Advanced Search modal. | Strong hover cells, active-search-only Highlights tab, example prompt chips that load editable text, collapsible/resumable progress cards, Recently Deleted and Undo. |
| **Paperpile** | Web-first: fixed top bulk toolbar; collapsible/resizable left folder/label sidebar; center reference rows with inline Abstract/Files/Notes panels; filter/search panels can pop out right. | PDF opens in a separate browser tab. Top toolbar; left toggleable nav sidebar (search, annotations, outline, thumbnails); PDF center; bottom-right page indicator. | Left sidebar shows all annotation types with search; right comments panel intentionally shows only sticky-note threads. | No native in-app AI chat: toolbar Ask AI sends PDFs + prompt library to ChatGPT/Claude/Gemini/Copilot/NotebookLM in a new tab; extension adds Paperpile button inside those AI apps. | Explicit modal-style Edit dialog with Save / Save & Next / Back, optional-field pinning, live clickable citation preview, right PDF proofing preview with “Set as…”. | Excellent `?` searchable shortcut overlay; single-key library actions (`/`, `@`, `J/K`, `A`, `I`, `Y`, `E`, `L`, `F`, `S`, `V`); PDF shortcuts scoped separately. No command palette. | Best-in-class inline row expansion, pop-out filter/search panels, bottom minimizable progress window, “already saved” check buttons on online results. Metadata edit itself is a modal dialog. |
| **Mendeley RM** | 3 panes: left All References/Smart Collections/Custom Collections/Groups; center library table with checkboxes, star, unread green dot; right Info panel. Collections are label-like. | Reader opens in a Reading tab (desktop). Top bar has select, highlight, sticky note, color, fit, zoom, search, Info, Notebook, Library. Right Info toggled. | Click highlight → modify/remove/Add to Notebook menu; sticky-note icons reveal popover; Info → Annotations tab lists sticky notes. Notebook spans PDFs with backlinks. | No native AI chat surface documented in the reviewed core RM reading guide; right side reserved for Info/Annotations and cross-document Notebook. | Inline Info panel metadata/tags edit, autosync. Explicit contextual bottom Action Panel for checked items. | Small documented set: desktop tab nav/close, `Ctrl/Cmd+F/G/Shift+G`, `F2` rename. No command palette. | Selection/checked state reveals bottom Action Panel; sticky-note content behind click; Smart Collections handle recents/favorites automatically. |
| **SciSpace Copilot** | Web research workspace: Literature Review, Chat with PDF, Extract Data, Library, Agent; folders/Zotero import; saved searches and notebooks. Not a classic 3-pane bibliographic manager. | Split reader: PDF page canvas with text selection and area-snip tool; adjacent Copilot Q&A/explanation sidebar. Citation links navigate to exact paper passages. | Color highlights + accompanying notes; AI answers can be saved as Notes; section-wise summary and passage citations. | Selection toolbar Explain text / Summarize / Related papers / Highlight; formula/table snip Explain; right Copilot chat with follow-ups; matrix extraction as separate workspace. | Minimal native reference-manager metadata editing compared with Zotero; Zotero integration and BibTeX/RIS/etc. export offload canonical library management. | No prominent official command palette or global shortcut system documented on reviewed pages; browser-standard tab behavior. | High contextual disclosure on selection; Deep Review asks clarifying questions before expanding search; matrix columns added on demand (up to 50 documented in Extract Data). Native flashcard decks were not verified in reviewed official docs. |
| **Scholarcy** | My Libraries → Library → Folder hierarchy; library top search, sort dropdown, folder actions; card/table columns customizable via Columns button. | Structured Summary Flashcard page rather than PDF-first chrome: Snapshot, Key findings, Structured summary, Key concepts, Research comparison, Figures, Tables, References. Extension opens summary in browser side panel. | Highlight text or click top-right arrow to open sidebar for notes/annotations; flashcard top note icon opens note editor; notes searchable. | Summarization engine is the core UI; Enhance changes summary depth (single sentence to researcher overview); Spotlight/Important Points jump to salient sections. | Click title for inline edit and click-away save; metadata pencil icon opens explicit Save form; Organise dialog moves selected cards between folders. | No prominent global command palette/shortcut map in reviewed guides; Select checkboxes + Organise provide non-drag bulk control. | Sections omitted when unavailable (e.g., no figures, no related-work comparison); Expand buttons for comparison/figures; structured fixed card anatomy reduces layout variance. |
| **MarginNote 4** | Bookshelf/study sets vs standalone document excerpts; study set unites documents, mind maps, card box and review decks. Document-first excerpts also work without mind map. | Classic mode has full tab/tool/settings chrome; Immersive mode hides system bar, top nav, first tab bar, doc toolbar/settings and scrollbar, replacing with compact top + context-specific bottom bars (Reading / Editing / Recall). | Card Box collects excerpts not placed on a mind map; card editor, outline filter, color/tag filters; review view inside same study set with filters and full-screen option. | AI OCR, AI-generated mind map/table of contents, AI translation and agent features integrated into excerpt/research flows; Research Browser side-by-side. | Document bibliographic metadata secondary; card title/body/tags editing primary, with Text-to-Title automation and inline note links. | Touch-first; Mac shortcuts include `Cmd+N` new linked window, `Space+drag` pan, `Cmd+scroll` zoom, `Shift+E` eraser, arrow/indent keys; custom plugin shortcut expansion. | Linkage switch has 4 modes (off/one-way/two-way); document left/right/bottom or single-view toggles; review stays inside study set without separate mode loss. |
| **LiquidText** | Project-oriented document manager rather than reference table; each project has a document pane containing multiple source files plus multiple infinite workspaces. | Two-pane spatial reader: document left, parallel workspace right, narrow preview/thumbnail strip; workspaces pan/zoom. Ink links and bidirectional arrow links connect excerpts to source. | Comments and excerpts live as freeform/grouped objects on workspace; source highlights and excerpt cards link both ways. | No native LLM chat panel in the reviewed official feature set; intelligence is spatial grouping, pinch-context search/highlighting and link maps. | Minimal bibliographic metadata workflow; focus is source-linked knowledge objects and export of notes/excerpts. | Gesture-first/touch heritage; formal shortcut palette not central in reviewed official docs. Mouse/keyboard users need explicit equivalents for gestures. | Radical nonmodal direct manipulation: pull excerpts out, drag to group with fluid boundaries, pinch-collapse text into proportional bars, transient dog-ears, fisheye lenses. |
| **PDF Expert** | Mac file manager with Home/Tools/Recents/Favorites and categorized Tools tab; document tab strip. Split View vertical/horizontal via tab context menu, tab divider, view settings or dragging a tab. | Top view/settings + task ribbon; left Bookmarks/Outlines/Annotations pane on Mac; center page; right properties sidebar when Annotate/Edit active. Reading state turns task tabs off. Full screen removes tabs/bars. | Mac: left summary pane sorted by page with color filter and text search. iPad: Annotations tab on right. Web: Annotation Summary panel on right. Color/search scope differs by platform. | Mac: AI button beside Actions opens PDF Copilot menu/panel; Web: PDF Copilot is right-hand side panel. Translation on Web runs inside Copilot after selecting text → Ask AI. | PDF metadata/title handling secondary; PDF editing and form tools appear in task tabs; translation can open as new PDF without overwriting source. | Mac shortcuts customizable via OS App Shortcuts by menu title; `Cmd+Z`/`Shift+Cmd+Z` undo/redo only while file remains open; `?` not a general palette. No built-in command palette documented. | Task-tab activation reveals tool options; contextual selected-annotation toolbar; Main Points can be highlighted only on user command; full-screen floating toolbar draggable to corners. |
| **EndNote 21 (brief)** | Classic 3 panes: left groups/search/tags/sync/retraction folders; center sortable reference list; right Reference Panel with Summary, Edit, PDF tabs. | PDF tab inside Reference Panel or open reference in new window; newer PDF window includes Research Assistant controls. Layout options place panel right or bottom. | PDF panel toolbar supports annotations; separate PDF Viewer window mirrors some commands. | Research Assistant entry in modern PDF Viewer toolbar; not the center of the classic 3-pane model. | Summary (read-only summary + formatted Preview subpanel) separated from Edit tab with explicit Save in new window. | `Ctrl+N` new ref, `Ctrl+E` edit panel, `Alt+Tab` between library windows, `Tab`/`Shift+Tab` fields; configurable CWYW shortcuts. No modern command palette. | Preview subpanel resizable/collapsible; panel can pop out; Google Docs CWYW opens in left sidebar; Retraction Watch surfaces status in library and warns while citing. |
| **Citavi (brief)** | Three workspaces switched persistently: Reference Editor (`Ctrl+1`), Knowledge Organizer (`Ctrl+2`), Task Planner (`Ctrl+3`). Reference Editor has left/middle/right panes toggled independently. | Integrated PDF preview in right/preview pane or full screen (`F11`); multiple input forms can remain open simultaneously; Table View switch `Ctrl+Alt+T`. | Text/image quotations, summaries, direct/indirect quotes and comments link from PDF selections to knowledge categories; categories/keywords columns toggleable. | AI search suggestions, AI key findings stored under Content → Evaluation, and selected-text AI summaries saved as knowledge items. | Tabbed Reference Editor forms with customizable Overview tab (choose fields and textarea sizes via checkboxes/sliders); controlled term lists with autosuggest. | Very dense, fully keyboard-driven: `Alt+1/2/3` panes, `Alt+4/5` keywords/categories, `F9` field editor, `Alt+Up/Down` prev/next ref, PDF one-key extract actions (`Y`, `Q`, `A`, `D`, `F`, etc.), `F7` LaTeX Assistant, auto-BibTeX export `Alt+F7`. | Progressive disclosure via pane toggles, More fields, Customize Overview, Quick Help; knowledge outputs go directly into structured fields/categories instead of floating chat. |

---

## 3. Detailed benchmarks

## 3.1 Zotero 7 core and its UI/AI plugin ecosystem

### A. Zotero 7 library shell

**Exact regions and hierarchy**

- **Top tab strip and toolbar layer**: In Zotero 7, the main window has its Library tab plus open PDF/EPUB/snapshot and note tabs. The official Zotero 11 developer note confirms that **multiple main windows and multiple library tabs per window were introduced in Zotero 11** ([Zotero 11 for Developers](https://www.zotero.org/support/dev/zotero_11_for_developers)). Zotero 7 instead offers Collection Search to jump to a collection by keyboard and an **Open Tabs menu** showing all tabs with search, switching, closing and reordering ([Zotero 7 blog](https://www.zotero.org/blog/zotero-7/)). A preference allows opening files in windows instead of tabs ([7.0 changelog](https://www.zotero.org/support/7.0_changelog)).
- **Left pane (~18–22% typical width, resizable)**: libraries, group libraries and hierarchical collections; special views include Unfiled Items, Duplicate Items and Trash (Unfiled/Show toggles via library context menu). At the bottom sits the **Tag Selector**, toggled with `Ctrl/Cmd+Shift+T`, with tag search/filter box, color-tag area, multicolor options menu, and automatic-tag visibility controls ([Collections & Tags](https://www.zotero.org/support/collections_and_tags), [Shortcuts](https://www.zotero.org/support/kb/keyboard_shortcuts)).
- **Center items pane (~50–56%)**: toolbar actions above and search box at top-right of the center pane; virtual tree/table of parent items with expandable child attachments/notes. Columns sort and reorder; column picker is available from View → Columns and right-clicking column headers ([Searching](https://www.zotero.org/support/searching), [6.0 changelog](https://www.zotero.org/support/6.0_changelog)). Colored tags render as small squares or emoji next to titles ([Collections & Tags](https://www.zotero.org/support/collections_and_tags)).
- **Right item pane (~24–28%)**: Zotero 7 replaced horizontal Info/Tags/Notes tabs with **collapsible vertical sections plus an icon side navigation bar** that jumps to a section. Top-left of the right column is the context-sensitive **Locate** straight-arrow menu (View PDF/File, View Online, Show File, Library Lookup, CrossRef Lookup). The customizable header can display Title, Title/Creator/Year, or a formatted Bibliography Entry, and remains visible even when Info is collapsed ([Zotero 7 blog](https://www.zotero.org/blog/zotero-7/), [Locate menu](https://www.zotero.org/support/locate), [Zotero 7 developer notes](https://www.zotero.org/support/dev/zotero_7_for_developers)).
- **Bottom**: left pane bottom is occupied by Tag Selector filtering; the thin app status area handles sync/activity feedback rather than primary navigation. Long-running transfers use progress surfaces.
- **Density and narrow behavior**: Comfortable is the default visual density and Compact is available for denser tables ([Zotero 7 blog](https://www.zotero.org/blog/zotero-7/)). Version 7.0.7 automatically switches in and out of **Stacked layout** on horizontal resize; 7.0.8 fixed Stacked item-pane width jumping between items ([7.0 changelog](https://www.zotero.org/support/7.0_changelog)).

**Interaction logic**

- **Primary vs secondary actions**: Single-click selects and populates inspector; double-click or `Enter` opens the primary attachment/reader view; New Item, Add Attachment, Add Item by Identifier, New Note and Import are toolbar/menu actions with shortcuts (`Ctrl/Cmd+Shift+N/O/I` etc.) ([Quick Start](https://www.zotero.org/support/quick_start_guide), [Shortcuts](https://www.zotero.org/support/kb/keyboard_shortcuts)). Context menus hold richer file, merge, parent-change and export operations. In 7.0.8 Zotero added explicit **Move To / Copy To** context-menu equivalents to collection drag-and-drop and **Change Parent Item…** for attachment dragging, addressing modifier-drag discoverability ([7.0 changelog](https://www.zotero.org/support/7.0_changelog)).
- **Drag-and-drop semantics**: Dragging items to a collection adds membership without removing the original collection; holding `Shift` (Windows/Linux) or `Cmd` (Mac) moves between collections. Dragging items onto a tag adds the tag; `Shift`/`Cmd` + drag removes the tag. Collections can be dragged into other collections or library roots ([Collections & Tags](https://www.zotero.org/support/collections_and_tags)).
- **Search**: Quick Search has three scopes—Title/Year/Creator, All Fields & Tags (including notes and annotation text after 7.0.9), and Everything (including PDF full text). Typing `"` at the beginning defers search-as-you-type until Enter, a practical performance valve for large libraries. Advanced Search is a separate multi-condition window with Match All/Any, parent/child options, `%` wildcard, column picker and Save Search; complex Boolean logic composes nested Saved Searches ([Searching](https://www.zotero.org/support/searching)).
- **Metadata hygiene without extra windows**: Duplicate Items co-selects likely matches; the right pane provides a master-item selector and per-field alternative buttons, then a **Merge N Items** button. Merging preserves collections/tags and word-processor citations ([Duplicate Detection](https://www.zotero.org/support/duplicate_detection)). Trash restores deleted collections and saved searches too ([Zotero 7 blog](https://www.zotero.org/blog/zotero-7/)).
- **Relationships**: Related items are symmetric but not transitive and scoped to the same library; adding uses a multi-select popup and clicking a related row jumps to it ([Related Items](https://www.zotero.org/support/related)). The **Libraries & Collections** section in the item pane gives a persistent alternative to holding `Ctrl`/`Option` to highlight memberships ([Zotero 7 blog](https://www.zotero.org/blog/zotero-7/), [7.0 changelog](https://www.zotero.org/support/7.0_changelog)).
- **Quick Copy & citing**: Drag items into any text field to paste formatted bibliography; hold Shift at drag start to paste in-text citations. `Ctrl/Cmd+Shift+C` copies bibliography and `Ctrl/Cmd+Shift+A` copies citation; Quick Copy can also output BibTeX/RIS. Right-click → Create Bibliography offers RTF, HTML, Clipboard or Print ([Creating Bibliographies](https://www.zotero.org/support/creating_bibliographies)). The word-processor citation dialog pre-suggests selected and currently open reader items ([Zotero 7 blog](https://www.zotero.org/blog/zotero-7/)).

### B. Zotero 7 PDF reader, annotations and notes

**Layout and proportions**

- PDFs open in reader tabs in the main window, and can also open in separate windows; the changelog notes an explicit preference and full functionality in both panes when splitting reader view ([Zotero 7 blog](https://www.zotero.org/blog/zotero-7/), [7.0 changelog](https://www.zotero.org/support/7.0_changelog), [Zotero 6 blog](https://www.zotero.org/blog/zotero-6/)).
- **Left reader sidebar** (~18–22% when open, collapsible): Outline/Document Outline (with Search Outline in 7.0.9 and current-section highlighting in 7.0.11), Thumbnails (page rotate/delete and context operations), and Annotations. Clicking a PDF annotation does **not** switch away from the user’s current Outline/Thumbnails tab after the 7.0.9 change ([7.0 changelog](https://www.zotero.org/support/7.0_changelog), [PDF reader](https://www.zotero.org/support/pdf_reader)).
- **Center PDF page canvas** (~58–80% depending on sidebars, fit-width controls): supports split view, dark content mode, zoom, pan, internal link navigation back/forward.
- **Right context pane** (~22–28% when open, often closed for page space): Notes pane and item metadata/attachments sections; official docs call the Notes opener the top-right **Notes** button. Notes can be edited inline or in a separate window ([PDF reader](https://www.zotero.org/support/pdf_reader), [Quick Start](https://www.zotero.org/support/quick_start_guide)).
- **Top reader toolbar**: annotation tool cluster (highlight, underline, note, text, area/image, ink, eraser, pointer/hand, color picker), page/zoom/display controls, Find, Notes toggle and View menu. Plugin hooks exist for `renderToolbar` and `renderTextSelectionPopup` ([Zotero 7 developer notes](https://www.zotero.org/support/dev/zotero_7_for_developers)).

**Interaction model highlights**

- **Unlocked vs locked annotation**: With no tool active, selecting text opens a compact color-choice popup; clicking a color creates highlight or underline. Clicking a toolbar tool locks it on so subsequent selections annotate immediately. Version 7.0.10 added settings preventing note, text and image tools from auto-turning-off after use (`reader.autoDisableTool.*`), showing that single-shot vs continuous tools need explicit state control ([PDF reader](https://www.zotero.org/support/pdf_reader), [7.0 changelog](https://www.zotero.org/support/7.0_changelog)).
- **Keyboard model**: `Alt+1…7` toggles highlight, underline, note, text, area, ink, eraser; `S` pointer, `H` hand, `Alt+8` cycles color, `1–8` chooses color while a tool is active. `Ctrl+Alt+1…5` creates an annotation directly from selected text. Arrow keys move selected annotations; `Alt+Shift+Arrow` resizes highlights; `Del` deletes; `Esc` deselects/closes popup. `Alt+Left/Right` or `Cmd+Left/Right` navigates link history; `Ctrl+Alt+G` focuses page number ([Shortcuts](https://www.zotero.org/support/kb/keyboard_shortcuts)).
- **Avoiding context loss**: Hovering an in-PDF citation or internal link opens a reference/figure preview popup ([Zotero 7 blog](https://www.zotero.org/blog/zotero-7/)). Annotations placed in notes include page links and citations; clicking a cited quote offers **Show on Page** and citation click offers **Show Item** ([PDF reader](https://www.zotero.org/support/pdf_reader)).
- **Nonmodal capture**: Users drag individual annotations from the PDF or left Annotations sidebar into an open note, into a note in another window, or right-click Add to Note. Plain selected text can also be dragged straight into a note without creating an intermediate annotation ([PDF reader](https://www.zotero.org/support/pdf_reader)).
- **Command palette status**: Zotero 7 has no documented general command palette. It compensates with Collection Search, `Ctrl/Cmd+;` Open Tabs menu, keyboard-accessible side navigation (7.0.10), editable shortcuts for some commands, and context menus. Advanced Search remains a separate window rather than an inline query builder ([Shortcuts](https://www.zotero.org/support/kb/keyboard_shortcuts), [Searching](https://www.zotero.org/support/searching), [7.0 changelog](https://www.zotero.org/support/7.0_changelog)).

**What Paper Library should borrow from Zotero 7 core**

- Use Zotero’s **collapsible vertical inspector + icon side-nav** for rich right-pane content, with a persistent title/citation header and per-context section state. In Paper Library’s ~640 px pane, the icon rail should be a compact section jumper rather than a reason to mount another permanent sidebar.
- Adopt **View → Columns / right-click header presets** and compact default density for 559–2000 PDFs, while offering one-click density toggle.
- Copy **Move To / Copy To / Change Parent** menu equivalents and explicit drop-tooltips; never make modifier-key dragging the only way to understand collection semantics.
- Use **Duplicate merge master + per-field choice inside the inspector**, plus Zotero’s collection/tag-preserving merge model.
- Implement **read-only inline search filters** for simple search and an **inline nonmodal query builder popover/drawer** for Advanced Search, with Saved Searches/Smart Collections appearing in left navigation. Paperpile and ReadCube show better nonmodal alternatives to Zotero’s separate Advanced Search window.
- Preserve reader sidebar context: clicking an annotation or graph node should highlight/flash its entry and offer a jump, without unexpectedly switching Outline to Annotations or resetting filters.

---

### C. Ethereal Style (`MuiseDestiny/zotero-style`)

Sources: [GitHub repository](https://github.com/MuiseDestiny/zotero-style), [legacy detailed README with column definitions](https://raw.githubusercontent.com/MuiseDestiny/zotero-style/master/README.md), [current official Style manual](https://plugins.muisedestiny.xyz/docs/style).

**What it changes and where controls live**

- **Column layer in Zotero’s center list**:
  - **Title progress background**: reading-time distribution across PDF pages visualized as background intensity behind the title (darker = longer page reading time).
  - **Progress / annotation density column**: represents annotation word count per page.
  - **Read/unread**: unread items bold, read items normal; can also be set from item pane.
  - **Tags vs `#Tags`**: colored native tag indicators separated into a Tags column; `#Tags` renders selected tag text directly, with configurable prefixes (`#`, `/`, regex) and field/capture extraction.
  - **Publication tags**: renders venue rank/quartile metrics from configurable datasets with `Fields` selection and `Map` string/regex replacement (e.g. converting long classification labels to compact chips).
  - **Rating**: selection/hover converts rating into clickable star points for fast assignment.
  - Detailed column configuration happens by right-clicking that column’s header → column settings ([current Style manual](https://plugins.muisedestiny.xyz/docs/style)).
- **View Groups** save and recall sets of visible/configured columns because screen width is finite. The documented interaction uses left-click to switch, long-press to update data, right-click to delete, and an Add View button to save ([Style README](https://raw.githubusercontent.com/MuiseDestiny/zotero-style/master/README.md)). This solves width overload, but long-press-to-update is a poor desktop convention.
- **Nested tags and quick filter**: hierarchical tag paths such as `#Method/Longitudinal` can be browsed in a nested-tag view and switched with the normal tag selector; clicking an item-type icon quick-filters to that item type until clicked again or the user switches to an empty category ([Style README](https://raw.githubusercontent.com/MuiseDestiny/zotero-style/master/README.md)).
- **Current manual scope** also lists galleries/kanban views, vertical tab management, citation-count columns, an exploration panel, attachment preview/comparison, page-margin annotations, note/annotation galleries, literature matrix, vocabulary/context review, and annotation-to-note backlinks; AI functions delegate to Zotero GPT or Translate for Zotero ([current Style manual](https://plugins.muisedestiny.xyz/docs/style)).
- **Relationship graph**: nodes can be clicked to locate the Zotero item, and `Ctrl+click` in the item list locates the node on the graph—bidirectional focus rather than a dead-end visualization ([Style README](https://raw.githubusercontent.com/MuiseDestiny/zotero-style/master/README.md)).

**Pain points and lessons**

- **Solves**: library scanability (unread, progress, tags, venue tier without metadata drilling), finite column width via named View Groups, and graph↔list round-trip navigation.
- **Costs**: too many information-dense columns compete with titles; heatmap title backgrounds and multiple badge chips can reduce text legibility; enabling a feature in Settings, displaying the column via View → Columns, and configuring it by right-clicking the column header are three separate steps ([current Style manual](https://plugins.muisedestiny.xyz/docs/style)). Long-press and hidden right-click targets are hard to discover.

**Borrow for Paper Library**

- Offer **named column/layout presets** directly from a single column-manager popover (enable, show, format, order in one place) with defaults tuned to wide vs narrow panes:
  - *Triage*: unread dot, compact Title with thin 2 px reading-progress underline, Year, venue/rank chip, PDF/annotation counts.
  - *Deep read*: annotation count, vocabulary count, last opened, notes status.
  - *Evidence*: matrix completion %, verification status, cited-by, related count.
- Put reading progress as a subtle bottom hairline or progress pill rather than darkening title backgrounds by default; provide accessibility-safe text labels for color-coded ranks.
- Make graph/radar selection two-way with a **Linkage** control, and keep table/list fallback one click away for keyboard users.

---

### D. Better Notes (`windingwind/zotero-better-notes`)

Sources: [README](https://github.com/windingwind/zotero-better-notes), [Note Template wiki](https://github.com/windingwind/zotero-better-notes/wiki/4.2-Note-Template-Note-Template.en), [Bi-directional Link wiki](https://github.com/windingwind/zotero-better-notes/wiki/4.1-Double-stranded-Notes-Bi-directional-Link.en), [legacy Workspace wiki](https://github.com/windingwind/zotero-better-notes/wiki/3-Workspace-Workspace.en).

**Current layout evolution**

- Older BN versions used a separate Workspace tab/window with three fixed columns: **Outline | Main note | Preview note** ([legacy Workspace wiki](https://github.com/windingwind/zotero-better-notes/wiki/3-Workspace-Workspace.en)). The current README explicitly states that the separate “workspace” concept was retired in favor of **unlimited note tabs and note windows**: double-click/`Enter` opens a note tab, and `Shift` opens a new window ([README](https://raw.githubusercontent.com/windingwind/zotero-better-notes/master/README.md)).
- Current note tab layout from left to right: **Outline | Note editor | Context pane** where Context includes tags, related items, relation graph, and inbound/outbound links. The same note editor can also appear inline in Zotero’s library item pane or in the PDF reader’s right-side context pane ([README](https://raw.githubusercontent.com/windingwind/zotero-better-notes/master/README.md)).

**Interaction model**

- **Magic Key command palette**: typing `/` in the editor or pressing `Ctrl/Cmd+/` opens a filterable command menu navigated by arrows and Enter ([README](https://raw.githubusercontent.com/windingwind/zotero-better-notes/master/README.md)).
- **Nonmodal note preview**: hovering with `Ctrl/Cmd` (or clicking depending on link action settings) previews a linked note without leaving the current note; Markdown pastes convert directly into rich text ([README](https://raw.githubusercontent.com/windingwind/zotero-better-notes/master/README.md)).
- **Note links and backlinks**: links use `zotero://note/` URIs that can work across libraries and outside Zotero. The link toolbar button inserts a forward link at cursor and automatically adds a reverse backlink in the target note; `Shift` changes insertion position in a heading selector ([Bi-directional Link wiki](https://github.com/windingwind/zotero-better-notes/wiki/4.1-Double-stranded-Notes-Bi-directional-Link.en)).
- **Annotation-to-note automation by tag**: a note or annotation containing `#SectionName` can be automatically linked or inserted into the matching section of a designated main note; `##` targets cursor/end of main note ([Bi-directional Link wiki](https://github.com/windingwind/zotero-better-notes/wiki/4.1-Double-stranded-Notes-Bi-directional-Link.en)).
- **Templates**: three user-facing scopes—Text (fixed outlines/snippets), Note (operate on selected notes), Item (operate on selected paper items)—plus system templates such as `QuickInsert`, `QuickBackLink`, `QuickImport`, and `QuickNoteV2`. Templates support JavaScript/Zotero APIs and community patterns including filtering annotations by highlight color or label ([Note Template wiki](https://github.com/windingwind/zotero-better-notes/wiki/4.2-Note-Template-Note-Template.en)).

**Borrow for Paper Library**

- Keep notes as **first-class openable object tabs** in Paper Library’s tab bar, with an additional lightweight inline editor inside the reader dock. Do not force one single workspace or modal note dialog.
- Combine BN’s three columns adaptively:
  - Full width: Outline 20% | Editor fluid | Context (Backlinks / Related / Graph) 22%.
  - ~640 px reader dock: Editor with collapsible Outline dropdown and a `Links` tab showing inbound/outbound/backlink counts.
- Use `/` inside note/AI editors for **insert commands** (annotation block, table, citation, template, equation, slide block, board link), and global `Ctrl/Cmd+K` outside editors for app commands—matching user mental models.
- Build safe, declarative note templates (`Paper reading note`, `Method extraction`, `Dataset benchmark note`) before considering JS extensibility. Offer a checkbox “auto-file highlights tagged `#Method` into this section” only as an explicit template rule.

---

### E. Zotero Attanger and Actions & Tags

**Zotero Attanger — attachment hygiene without constant dialogs** ([Attanger README](https://github.com/MuiseDestiny/zotero-attanger))

- **Workflow and layout**: commands live in a right-click **Attanger** submenu on items and collections, with shortcuts configurable in a dedicated settings pane. The submenu adapts labels to the selected Work Mode:
  - Stored-only mode shows Rename Attachment and hides Move/Sync.
  - External Links mode shows Rename and Move (or Copy if “keep original” is on).
  - Storage + External Copy shows Rename and Sync External Copy.
  - An Undo Move/Copied-state entry stays visible for reversal ([Attanger README](https://github.com/MuiseDestiny/zotero-attanger)).
- **Progressive disclosure in settings**: settings sections are collapsible with a short summary in each header; only **Work Mode** opens initially. Searching settings temporarily expands matching sections. Live sample filename/path previews update as template rules change, and path validation explains exact problems (not writable, inside Zotero storage, etc.) ([Attanger README](https://github.com/MuiseDestiny/zotero-attanger)).
- **Context-sensitive availability**: Attach New File applies to exactly one selected regular item; attaching/moving auto-processing skips non-applicable file types via exception rules. Default shortcuts `Ctrl+I` (Attach New File) and `Ctrl+M` (Match Attachment) are enabled, while rename/move shortcuts ship disabled so users opt in ([Attanger README](https://github.com/MuiseDestiny/zotero-attanger)).
- **Batch safety**: Match Attachment scores candidates and skips low-confidence or ambiguous PDFs while leaving source downloads untouched; duplicate checks use content hashes/metadata rather than filename alone. Files are processed through a single queue, moves never overwrite existing names, and file/annotation metadata transfer is transactional ([Attanger README](https://github.com/MuiseDestiny/zotero-attanger)).

**Actions & Tags (`windingwind/zotero-actions-tags`) — workflow recipes** ([Actions & Tags README](https://github.com/windingwind/zotero-actions-tags))

- **Model**: `Event → Operation → Data`, with optional Shortcut and Menu Label. Events include create/open/close item, create/append/change-color annotation, create/append note, startup/window lifecycle. Operations include add/remove/toggle tag, other action, or custom script ([README](https://github.com/windingwind/zotero-actions-tags)).
- **Menu surfacing**: a non-empty Menu Label adds the action to Item, Collection, Tools, Reader, or Annotation context menus (sorted alphabetically by label); leaving Menu Label empty hides it from menus while keeping shortcut/event execution ([README](https://github.com/windingwind/zotero-actions-tags)).
- **Signature pattern**: the built-in `unread` example tags new items `/unread` and removes the tag when the item tab closes, teaching users what declarative lifecycle automation can do ([README](https://github.com/windingwind/zotero-actions-tags)).
- **Limitations to improve on**: arrow-key shortcuts conflict with page navigation and propagation; the README recommends printable combinations where possible. Multi-selection passes both batch and per-item script invocations, and arbitrary custom JS can cause data loss ([README](https://github.com/windingwind/zotero-actions-tags)).

**Borrow for Paper Library**

- Build a **Workflows & Rules** settings page with declarative triggers (`Item imported`, `PDF attached`, `PDF opened/closed`, `Annotation created`, `Tag added`) and narrow scope conditions (`in collection`, `has tag`, `missing metadata`). Ship 3–5 safe presets: unread lifecycle, auto-rename PDF from metadata on attach, auto-add new PDFs in a collection to a matrix, and suggest note template on annotation.
- Give each rule three explicit toggles: **Enabled**, **Run automatically on event**, **Show in context menu / Command Palette**, plus an optional recorded shortcut and a “Show last 50 runs + Undo” log.
- Use Attanger’s live sample preview, “Test on 5 selected items” dry run, summary-header collapsible settings, and auto-expand-on-settings-search. Default to never deleting downloads or overwriting existing files.

---

### F. PDF Translate / Translate for Zotero, Awesome GPT and LLM placement

**Translate for Zotero** ([README](https://github.com/windingwind/zotero-pdf-translate))

- **Three display surfaces**: translation appears in the **reader selection popup** and in an **item-pane section**; standalone comparison window is also available and can stay always-on-top ([README](https://github.com/windingwind/zotero-pdf-translate)).
- **Translation into annotations and notes**: highlights can receive translation in their annotation comment (`Automatically Translate Annotation` is **off** by default). Users can edit/retranslate in the item pane and click **Update Annotation**. **Add Translation to Note** is hidden when no note editor is active, preventing dead buttons ([README](https://github.com/windingwind/zotero-pdf-translate)).
- **Concat mode and word tools**: hold `Ctrl`/`Cmd` or check Concat Mode in the item pane to accumulate non-contiguous selections before translating. Single-word selections switch to a dictionary service with optional pronunciation buttons. Sentence-by-sentence translation is reachable through `Shift+P` → Translate Sentences ([README](https://github.com/windingwind/zotero-pdf-translate)).
- **Resizable two-pane text**: raw and translated regions have a draggable horizontal separator with double-click reset; auto-translate-on-selection defaults on but can be turned off so a manual Translate button appears ([README](https://github.com/windingwind/zotero-pdf-translate)).
- **Shortcut collision lesson**: `Ctrl+T` translates selected PDF text in reader and toggles title translation in collection view, but in web/DSH environments `Ctrl+T` is a browser-level New Tab chord. Paper Library should use `T` (non-input focus) or `Alt+T` and expose rebinding.

**Awesome GPT (`MuiseDestiny/zotero-gpt`) and LLM sidebars** ([README](https://github.com/MuiseDestiny/zotero-gpt), [official usage docs](https://plugins.muisedestiny.xyz/docs/gpt))

- The current docs list **five AI panel forms**: floating window, **PDF sidebar**, **note sidebar**, PDF reader floating window, and standalone window (marked in development at fetch time). AI features include document overview/bird’s-eye, AI outline, AI annotations and note filling ([Awesome GPT docs](https://plugins.muisedestiny.xyz/docs/gpt)).
- AskPDF scope follows context: a selected group of PDFs in library, or the currently open PDF automatically in reader. Selecting a paragraph or annotation exposes quick translate/explain/summarize actions; cross-page text selection is supported with `Alt` on Windows and `Option` on Mac; custom prompts can be added to the selection action list ([Awesome GPT docs](https://plugins.muisedestiny.xyz/docs/gpt)).
- Current LLM plugins generally converge on **right reader sidebar for persistent conversation + selection popup for one-shot transforms + floating panel/window for cross-paper work**. Another example, PapersGPT 5.x, explicitly docks single-PDF chat in Zotero’s right sidebar while supporting selected multi-PDF or collection chat ([PapersGPT repository](https://github.com/papersgpt/papersgpt-for-zotero)).

**Borrow for Paper Library**

- Pair a **fast selection capsule** (Highlight colors, Translate, Explain, Define/Add word, Save excerpt, Ask AI) with a **pinned dock tab** so an ephemeral answer does not disappear on next selection. Users can “Pin result” to keep previous translation/explanation cards stacked above new ones.
- Separate **AI Translate** (stateless quick result, manual save) from **Vocabulary** (saved term + context sentence + pronunciation + source PDF anchor + review deck status). Default annotation-comment translation to off.
- Use a narrow, overflow-aware action set: show Explain / Translate / Note immediately; put Summarize, Related, Save to Matrix, Add to Board in a compact `More` or horizontal scroll strip inside a ≤420 px popover.

---

## 3.2 ReadCube Papers (ReadCube)

Sources include current ReadCube release notes through late 2026; official help pages still mix ReadCube, ReadCube Papers and classic Papers wording, noted where relevant.

### Layout and regions

- **Library view**:
  - **Top**: global navigation bar and library/search bar; search filters sit near top-right of search/library views ([AI Filtering in Search](https://about.readcube.com/help-center/ai-filtering-in-search/)).
  - **Left navigation rail** (~16–20% when open): personal/shared libraries, nested Lists, Smart Lists, Tags and system views (Flagged, Recently Deleted and others). Lists are created via the gear next to My Papers; Lists can nest and behave like playlists, while Smart Lists update dynamically by saved criteria ([Organizing Articles](https://about.readcube.com/help-center/how-to-organize-articles-in-readcube-a-step-by-step-guide/), [Smart Lists](https://about.readcube.com/help-center/introduction-to-smart-lists/), [Tagging](https://support.papersapp.com/support/solutions/articles/30000024694-how-do-i-tag-references-)). Later releases also added Starred views for libraries/lists/searches and Recently Deleted below Flagged ([Release notes](https://about.readcube.com/release-notes/)).
  - **Center enhanced library list** (~52–60% without side panel, ~38–48% with right panel): column headings can be right-clicked to toggle columns and dragged to reorder. Unread items appear bold. Flag column supports flag toggling; Color Label and Rating columns reveal interactive controls **on hover** ([Customizing Library View](https://about.readcube.com/help-center/readcube-library-view-organizing-and-customizing-your-library/)).
  - **Right side panel** (~24–30%): opens when a reference is selected. Documented tabs/areas include Details, Edit, Notes, Files, and Highlights; Highlights appears specifically when a search is active and collects matches from title, authors, abstract, journal, notes, annotations and PDF full text ([Search Result Highlighting](https://about.readcube.com/help-center/see-why-your-search-results-matched-library-search-result-highlighting/), [Supplementary Files](https://about.readcube.com/help-center/how-to-view-supplementary-files-in-reference-entries/)). Custom-field overflow is readable on hover, and disabled export buttons stay disabled until item loading completes ([Release notes](https://about.readcube.com/release-notes/)).
  - **Bottom**: contextual bulk action footer appears for selection, with actions such as Add to List, Move/Copy items, export PDF with/without annotations; Move/Copy distinction has been clarified between moving lists and moving items ([release notes page 4](https://about.readcube.com/release-notes/page/4/), [release notes](https://about.readcube.com/release-notes/)).

### Reader and reference side panels

- Official Enhanced PDF Reader documentation (for web and desktop reader) defines three top toolbar zones ([ePDF Reader](https://about.readcube.com/help-center/readcube-enhanced-pdf-reader-epdf/)):
  - **Top-left document menu** (opened via down-arrow far left): Thumbnails, Figures, Supplements, Citations metrics, Notes, Bibliography (references in the paper), Recommend, Export (.bib/.ris). Reference list entries can offer Get PDF/View PDF and Add to Library directly ([Reference List in Web Reader](https://support.papersapp.com/support/solutions/articles/30000024701-where-can-i-view-an-article-s-full-reference-list-in-papers-web-reader-)).
  - **Top-middle layout/cursor bar**: cursor mode (standard, hand for moving annotations, capture snapshot to clipboard, marquee zoom), prev/next page, zoom, fit width, single/double/continuous scroll, rotate.
  - **Top-right**: Find, AI Assistant, Import to Library / In Library status, Download with or without annotations/notes, Print, and an ellipsis menu for dark mode/support.
- **Annotation model**: clicking Annotate on upper left activates a mode-specific tool strip. Alternatively, select text and right-click to choose highlight, underline, strikethrough or note. Trash/delete for selected annotations appears in the top-left reader controls while annotation mode is active; all annotations are listed under the left document menu’s Notes section ([Annotation Options](https://about.readcube.com/help-center/annotation-options-in-the-readcube-pdf-reader/)).
- **Reader proportion**: with document menu and AI side panel closed, page canvas occupies ~85–95% width; with left navigation panel open (~18–22%) and right AI/notes pane open (~25–30%), page canvas is ~48–57%.

### AI placement and workflow

- **Single-PDF AI**: the official Chat with PDF page shows AI Assistant opened from a toolbar AI button (one help article says upper-left menu, while the newer ePDF overview places AI Assistant top-right—evidence of UI generation drift worth avoiding). Chat with PDF focuses answers on the current paper and points back to supporting paragraphs ([Chat with PDF](https://about.readcube.com/help-center/readcube-ai-chat-with-pdf/), [ePDF Reader](https://about.readcube.com/help-center/readcube-enhanced-pdf-reader-epdf/)).
- **Summary depth**: current web release notes provide Brief, Standard, and Deep Dive summary modes on the Summarize button, with rerun in another depth ([release notes page 4](https://about.readcube.com/release-notes/page/4/)).
- **Multi-paper and library AI**: Chat with Papers supports a single PDF or a library/list up to 20 PDFs, with references and supporting excerpts ([Release notes](https://about.readcube.com/release-notes/)). AI Filter lets users describe criteria in natural language and adjust the number of results to analyze; items can show a short explanation for why they passed instead of the abstract, with full reasoning in the side panel ([AI Filter](https://about.readcube.com/help-center/ai-filtering-in-search/), [Release notes](https://about.readcube.com/release-notes/)).
- **Research Assistant current placement (2026)**:
  - Opened from a sparkle icon in the toolbar into a **resizable, minimizable floating panel** inside library views, expandable to full-screen Research Assistant, sharing conversation history ([Release notes](https://about.readcube.com/release-notes/)).
  - Supports `@`-mentioning libraries, lists and Smart Lists with disambiguation; saved chats can be renamed and searched from its sidebar ([Release notes](https://about.readcube.com/release-notes/)).
  - New-conversation suggestions appear as chips; clicking a prompt loads it into the input for editing ([release notes page 4](https://about.readcube.com/release-notes/page/4/)).
  - Rich outputs (charts, tables, widgets) appear as compact cards in chat; clicking a card opens a **resizable right side panel** so wide artifacts stay readable without leaving chat. Updates create versions of the same widget ([Release notes](https://about.readcube.com/release-notes/)).
  - Library metadata updates by AI are surfaced in a **changes side panel** ([Release notes](https://about.readcube.com/release-notes/)).

### Desktop vs web, tabs, shortcuts and modals

- Desktop now supports offline reading and editing (metadata/annotations/tags/lists/deletes/imports queued and synced in order on reconnect), offline badges per item, bulk pre-downloading per collection up to storage limits, a banner with pending-sync count, and greyed-out or explicitly labeled online-only features ([Release notes](https://about.readcube.com/release-notes/)).
- Desktop quick-start docs mention built-in Google Scholar/PubMed search and Google Scholar/PubMed PDF import; web/desktop library sync across devices and browser extension 1-click import are shared entry points ([Quick Start](https://about.readcube.com/help-center/quick-start-guide/)).
- ReadCube supports multiple open tabs in its web/desktop applications. Its official shortcut list documents `Cmd/Ctrl+F` for search bar and `Cmd/Ctrl+A` select all, but lists `Cmd+Tab` for next tab, `Cmd+Shift+T` for close tab, and `Cmd+Shift+W` for close all ([ReadCube Shortcuts](https://about.readcube.com/help-center/shortcuts-presently-supported/)). Those collide with OS/app-switcher conventions and common reopen-tab shortcuts; do not copy them.
- No general command palette is documented. However, the 2026 inline Query Assistant adds parameter typeahead (`author:`, `year:`), operator suggestions and live syntax errors directly in search bars, retiring a legacy query-parser modal ([release notes page 4](https://about.readcube.com/release-notes/page/4/)).

**Borrow for Paper Library**

- Use **active-search-dependent inspector tabs** (e.g. `Matches` tab only visible when a search/filter is active) to explain why 559–2000 PDF results matched—showing annotation and full-text snippets without opening PDFs.
- Adopt **hover-revealed rating/color affordances with keyboard/menu equivalents**, unread bolding, and explicit PDF/annotation count columns.
- Use ReadCube’s **prompt chips → editable composer text**, **Brief/Standard/Deep Dive rerun**, **artifact card → resizable side panel**, and **AI filter with per-paper rationale** directly in Paper Library’s AI and library views.
- Make Paper Library AI scopes explicit via chips (`Current PDF`, `Selected annotations`, `@Collection`, `@Matrix`) and enforce visible count limits before running. Link every AI answer citation to an exact PDF page/rectangle and offer **Open in split** alongside chat.

---

## 3.3 Paperpile

Primary sources: [Web UI Explained](https://paperpile.com/h/user-interface-explained/), [Library List](https://paperpile.com/h/view-navigate-library/), [Keyboard Shortcuts](https://paperpile.com/h/keyboard-shortcuts/), [Edit Metadata](https://paperpile.com/h/edit-metadata/), [Annotations](https://paperpile.com/h/add-notes-annotate-pdfs/), [PDF Navigation](https://paperpile.com/h/view-navigate-pdfs/), [Search Online](https://paperpile.com/h/search-online/), [Advanced Search](https://paperpile.com/h/advanced-search-options/), [Ask AI](https://paperpile.com/h/ask-ai/).

### Exact layout and proportions

- **Top toolbar (fixed, ~44 px)**: Select toggle, Folder, Label, Trash, Edit, Cite, Share, Ask AI, and More (Update metadata automatically, Find/download PDFs automatically, Export, Bulk download files, Make copies). Toolbar buttons are fixed-position rather than customizable ([Web UI](https://paperpile.com/h/user-interface-explained/)).
- **Left sidebar** (~16–20% default, drag-resizable and fully closable): My Library / All, Starred, hierarchical Folders, Labels with counts (counts can be hidden in Appearance settings), Shared libraries, Trash, Duplicates entry via filters. Sections collapse individually; `Alt/Option+Click` on a library triangle expands/collapses all subfolders. Profile avatar and `?` help button sit at bottom-left ([Web UI](https://paperpile.com/h/user-interface-explained/), [Organize](https://paperpile.com/h/organize-library/)).
- **Center reference list** (~78–84% when left sidebar open and no right panel): header shows active folder/label/filter tokens with individual `×` clear buttons, reference count and selected count. Each row is a compact multi-line record: checkbox and six-dot drag handle at left, title (click opens abstract), authors/year/type, star, right-aligned clickable label chips, folder links, links (Website, PubMed, Cited by), and PDF button. A three-dot button next to type opens full reference details; row right-click opens the same menu ([List View](https://paperpile.com/h/view-navigate-library/)).
- **Inline expansion below a row**: Abstract (`A`), Files (`Y`) and Notes panels expand **in place beneath that reference** without changing selection or opening dialogs. Hovering a reference also shows a left blue highlight bar and contextual keyboard availability ([List View](https://paperpile.com/h/view-navigate-library/), [Keyboard Shortcuts](https://paperpile.com/h/keyboard-shortcuts/), [Select References snippet](https://help.paperpile.com/h/select-references/)).
- **Filter menu and right pop-outs**: Filter opens from the reference list header with criteria such as Has PDF, Has notes, In a folder, reference type, Duplicates and Incomplete. It can **Pop out into a separate panel to the right of the reference list**. Online Search can likewise be popped out next to the reference list so users search external sources and their own library simultaneously ([Web UI](https://paperpile.com/h/user-interface-explained/), [Search Online](https://paperpile.com/h/search-online/)).
- **Bottom**: a collapsible Progress Window appears for background tasks and can be minimized while running; copy confirmations appear as bottom toasts with a **View** action to open the citation preview dialog ([Web UI](https://paperpile.com/h/user-interface-explained/), [Copy Bibliography](https://paperpile.com/h/copy-bibliography/)). Full web-app dark mode was still listed as not yet available in the 2026 UI page, though PDF viewer has Dark and Night themes ([Web UI](https://paperpile.com/h/user-interface-explained/), [PDF Navigation](https://paperpile.com/h/view-navigate-pdfs/)).

### Google Scholar / online search and import workflow

- Two complementary routes:
  1. **In-browser database capture**: Chrome extension injects Paperpile save buttons into Google Scholar, PubMed, arXiv and publisher pages, and adds Save to Paperpile in the browser toolbar popup where folders, labels and notes can be set during save. One-click import can be enabled in extension settings ([Guide](https://paperpile.com/h/guide-paperpile-web-app/), [Paperpile buttons](https://paperpile.com/h/save-with-paperpile-buttons/)).
  2. **Inside web app**: `+` or Add → Search online opens a search panel accepting title, authors, URL, ISBN, DOI, PMID, PMCID, arXiv ID or PII. Results reuse library-like rows; `A` expands abstract, `I` details, hover shows Website/PubMed links. Clicking `+` adds the item; if already in the library, a **checkmark button replaces `+` and jumps to the existing item**. `Esc` clears results ([Search Online](https://paperpile.com/h/search-online/)).
- Library search and online search are explicitly separated in a dropdown on the search box. Advanced search uses `title:`, `author:`, `year:`, `abstract:`, `pdf:`, exact quotes, and negative search, with toggles to include abstracts, notes/annotations, or PDF full text; clicking a full-text snippet opens the PDF on the matching page with the term highlighted ([Advanced Search](https://paperpile.com/h/advanced-search-options/)).

### Metadata, citation preview and library hygiene

- **Metadata edit dialog**: this is an intentional modal-style form with Save/Cancel rather than inline autosave. Strengths:
  - Default fields for the reference type always appear; empty optional fields stay hidden until **Add field** and can be **pinned** so they appear even when empty across items.
  - **Save and Next / Save and Back** navigate the current list without leaving the form.
  - Bottom **citation preview updates live**; clicking any part of the formatted citation jumps directly to its source field. Citation style can be changed via Change below the preview, with >8,000 CSL styles supported ([Edit Metadata](https://paperpile.com/h/edit-metadata/), [Set Citation Style](https://paperpile.com/h/set-citation-style/)).
  - **PDF preview** opens a right-side panel inside the edit view: focus a field, select text in the PDF, click **Set as…** to populate that field. Auto update is available from the top of the dialog ([Edit Metadata](https://paperpile.com/h/edit-metadata/)).
- **Citation copy and Google Docs**: `Cmd/Ctrl+C` copies formatted citation and shows a bottom confirmation toast; clicking View opens a preview dialog where citation style can be switched before pasting. `Cmd/Ctrl+B` copies BibTeX, `Cmd/Ctrl+K` citation key, and `Ctrl+Alt+K` (Win) / `Shift+Cmd+K` (Mac) copies LaTeX citation ([Keyboard Shortcuts](https://paperpile.com/h/keyboard-shortcuts/), [Copy Bibliography](https://paperpile.com/h/copy-bibliography/)). In Google Docs, citation search and insertion live in a document sidebar, with citation-style selection and preview in the Paperpile style window ([Google Docs guide](https://paperpile.com/h/guide-google-docs/), [Switch styles](https://paperpile.com/h/switch-citation-styles/)).
- **Folders vs labels**: folders support hierarchy and sharing; labels act as cross-cutting color-coded tags. Multi-select labels with `Cmd/Ctrl` or `Shift`, combine folder and label filters, and use Toolbar Folder/Label menus for bulk changes ([Organize](https://paperpile.com/h/organize-library/), [Web UI](https://paperpile.com/h/user-interface-explained/)).
- **Duplicate hygiene**: extension flags already-saved papers while browsing; upload imports enable **Skip duplicates** by default; matching uses DOI, arXiv ID, ISBN, PMID, PMC ID, patent number, or exact metadata. Duplicates view groups candidates with **Merge selected**, **Merge all**, and **Not a duplicate** to dismiss false positives. Merge consolidates metadata, attachments, folders and labels, moves originals to Trash ([Duplicates](https://paperpile.com/h/duplicates-explained/)). Trash retains items until explicitly emptied, and shortcuts exist for bulk metadata update (`U`) and PDF lookup (`D`) ([Organize](https://paperpile.com/h/organize-library/)).

### PDF reader, annotation sidebars and shortcuts

- PDFs open in a separate browser tab. **Top** toolbar has sidebar toggle, tool controls, page/zoom overflow and gear menu; top-right Library button returns to Paperpile, and bottom-right page indicator opens Go to Page. Gear menu contains zoom fit/page-width, rotate, Light/Dark/Night themes, Download with annotations, Show in Paperpile and default-viewer options ([PDF Navigation](https://paperpile.com/h/view-navigate-pdfs/)).
- **Left sidebar** (toggle `Cmd/Ctrl+Shift+B`) switches among Search (results with context and prev/next arrows), **Annotations** (all highlight, underline, strikeout, shape, text-box and sticky-note annotations with search at top; pencil icon), Outline, and Thumbnails. Clicking an annotation jumps to its location ([Annotations](https://paperpile.com/h/add-notes-annotate-pdfs/), [PDF Navigation](https://paperpile.com/h/view-navigate-pdfs/)).
- **Right comments panel** (toggle `Cmd/Ctrl+Shift+M`) intentionally displays **only sticky-note annotations and nested replies**, excluding highlights/markup so threaded discussions are uncluttered ([Annotations](https://paperpile.com/h/add-notes-annotate-pdfs/)).
- **Annotation tools**: toolbar tool activation or one-letter keys (`H` highlight, `U` underline, `T` strikethrough, `M` sticky note, `R/O/A/P` shapes, `0` toggles markup mode). Selecting an existing annotation reveals a floating markup toolbar to change type, color, add comment or delete. Number keys `1…` recolor selected annotations ([Annotations](https://paperpile.com/h/add-notes-annotate-pdfs/)).
- **Keyboard and command discovery**: `?` opens a **searchable** shortcut reference, accessible in both library and PDF contexts with different bindings. Library shortcuts include `/` search, `@` Quick Lookup (authors, journals, folders, labels), `J/K` or arrows navigation, `X` select row, `A/I/Y` inline panels, `E` edit, `U` update metadata, `D` find PDF, `L` labels, `F` folders, `S` star, `V`/Enter view PDF, `W` open web link, `Cmd/Ctrl+\` toggle left sidebar. Shortcuts are fixed (not customizable). There is no command palette ([Keyboard Shortcuts](https://paperpile.com/h/keyboard-shortcuts/)).

### AI model

Paperpile deliberately does **not** host its own full chat reader. Toolbar **Ask AI** sends selected PDFs plus a chosen research prompt—or a blank chat—to ChatGPT, Claude, Copilot, Gemini or NotebookLM in a new browser tab. Its extension also inserts a Paperpile button inside those AI apps so users can search their Paperpile library and attach PDFs mid-thread. The prompt library is organized into Summarization, Comparison, Data Extraction, Critique, Language and novelty categories (including Three-pass summary, Meta-analysis table, Figure summaries, Journal club presentation in Markdown slide headings, Define key terms, Translate pages), and encourages responses to link back to source PDFs ([Ask AI](https://paperpile.com/h/ask-ai/)).

**Borrow for Paper Library**

- Paperpile is the strongest model for a **clean 640 px library list**:
  - Inline `A` abstract / `Y` files / notes expansion in the list for fast triage without leaving keyboard flow.
  - Explicit filter chips at top with one-click `×` removal and `Esc` to return to All.
  - A Filter panel that can pop out alongside the list at wide widths and become a nonmodal drawer at 640 px.
- Copy the **Already saved → checkmark jump** state in online/radar search results and `Skip duplicates` default on import, plus **Not a duplicate** dismissal.
- Bring Paperpile’s **PDF text → Set as field** proofing and **live clickable citation preview** into Paper Library’s metadata inspector or edit drawer; add explicit Save & Next for users reviewing batches.
- Use Paperpile’s prompt library taxonomy as Paper Library’s AI recipe catalog, but execute natively inside DSH rather than exporting PDFs to external tabs. Its journal-club Markdown prompt maps naturally to Paper Library Slides; figure/table prompts map to Datasets and Matrices.

---

## 3.4 Mendeley Reference Manager

Primary sources: official guide [01 Your Library](https://www.mendeley.com/guides/mendeley-reference-manager/01-your-mendeley-library), [03 Searching and Organizing](https://www.mendeley.com/guides/mendeley-reference-manager/03-searching-and-organizing-references), [04 Reading and Annotating](https://www.mendeley.com/guides/mendeley-reference-manager/04-reading-and-annotating-documents), [06 Citations](https://www.mendeley.com/guides/mendeley-reference-manager/06-generating-citations-and-bibliographies), [Shortcuts](https://service.elsevier.com/app/answers/detail/a_id/29481/supporthub/mendeley/p/16075/), [Notebook FAQ](https://service.elsevier.com/app/answers/detail/a_id/28681/supporthub/mendeley/~/what-is-notebook%3F/), [2.138 release notes](https://www.mendeley.com/release-notes-reference-manager/v2.138.0), [2.99 release notes](https://www.mendeley.com/release-notes-reference-manager/v2.99.0), [Berkeley PDF guide](https://guides.lib.berkeley.edu/mendeley/PDFs).

### Layout and proportions

- **Global top bar**: Library and Notebook destinations, search field, Sync status and Profile menu ([01 Your Library](https://www.mendeley.com/guides/mendeley-reference-manager/01-your-mendeley-library)).
- **Left navigation pane** (~17–22%): All References, automatic Smart Collections (Recently Added, Recently Read, Favorites, My Publications, Trash), Custom Collections and Private Groups, plus New Collection action ([03 Searching](https://www.mendeley.com/guides/mendeley-reference-manager/03-searching-and-organizing-references), [01 Your Library](https://www.mendeley.com/guides/mendeley-reference-manager/01-your-mendeley-library)).
- **Center library table** (~48–58% depending on inspector): sortable columns, checkboxes, star favorite icon, green unread dot, file-type/PDF icons; context-specific search searches within the selected collection unless All References is chosen ([03 Searching](https://www.mendeley.com/guides/mendeley-reference-manager/03-searching-and-organizing-references), [CSU guide](https://researchguides.csuohio.edu/c.php?g=644157&p=4512803)).
- **Right Info panel** (~24–30%): opens/updates when selecting a reference to display and edit metadata and tags; can be closed or opened with Info button ([01 Your Library](https://www.mendeley.com/guides/mendeley-reference-manager/01-your-mendeley-library), [04 Reading](https://www.mendeley.com/guides/mendeley-reference-manager/04-reading-and-annotating-documents)).
- **Bottom contextual Action Panel**: appears only when reference checkboxes are selected. Provides Add to (collections/groups), Mark as (Favorites), and Delete. Bulk actions do not compete for toolbar space until selection exists ([03 Searching](https://www.mendeley.com/guides/mendeley-reference-manager/03-searching-and-organizing-references)).
- **PDF reader**: opens as a Reading tab (desktop supports closing reading tabs and navigating open tabs with keyboard) and reserves Library return on toolbar. Top toolbar clusters: Text select, Highlight, Sticky Note, Color selection, Fit width/height, Zoom, PDF search (upper right per library guides), Info toggle and Notebook access above PDF. Clicking Info opens the right panel, whose **Annotations** tab (next to Info per university guides) lists sticky notes and General Notes ([04 Reading](https://www.mendeley.com/guides/mendeley-reference-manager/04-reading-and-annotating-documents), [Berkeley PDF guide](https://guides.lib.berkeley.edu/mendeley/PDFs), [Webster guide](https://library.webster.edu/c.php?g=598111&p=4140727)).

### Interaction model

- **Collections and drag/drop**: custom collections act like labels—adding a reference to a collection does not remove it from All References, and deleting a collection leaves references intact. Drop items onto a left collection to add membership; drag into Favorites Smart Collection is also supported ([03 Searching](https://www.mendeley.com/guides/mendeley-reference-manager/03-searching-and-organizing-references), [2.99 notes](https://www.mendeley.com/release-notes-reference-manager/v2.99.0)). `F2` renames a collection and `Ctrl/Cmd+Shift+N` creates a subcollection on desktop ([Shortcuts](https://service.elsevier.com/app/answers/detail/a_id/29481/supporthub/mendeley/p/16075/)).
- **Search**: supports `title:`, `author:`, `year:`, `abstract:`, `pdf:`, `tag:`, `citation-key:`, exact `"…"` phrases and `!` exclusion, plus toggles for Abstract and PDF Text. The separate Advanced Search UI is documented as unavailable on Mendeley Reference Manager Web ([03 Searching](https://www.mendeley.com/guides/mendeley-reference-manager/03-searching-and-organizing-references)). Platform capability differences are not always visually self-explanatory—worth avoiding in Paper Library.
- **Annotation popovers and toolbar state**:
  - Select text then click highlight icon to create highlight; newer versions add underline annotations ([Highlight FAQ](https://service.elsevier.com/app/answers/detail/a_id/28827/supporthub/mendeley/p/16088/), [2.138 notes](https://www.mendeley.com/release-notes-reference-manager/v2.138.0)).
  - Clicking an existing highlight opens a small contextual menu to modify/remove highlight or **Add to Notebook**. Clicking a sticky-note icon reveals its text in a popover ([04 Reading](https://www.mendeley.com/guides/mendeley-reference-manager/04-reading-and-annotating-documents)).
  - Version 2.138 added options to right-click and highlight menus including Copy, a reader Back button after following links, and fixed `Ctrl/Cmd+C` on highlight selections ([2.138 notes](https://www.zotero.org/support/7.0_changelog) — see correct Mendeley URL: [2.138 release notes](https://www.mendeley.com/release-notes-reference-manager/v2.138.0)).
- **Notebook as cross-document synthesis**: Notebook pages live independent of one reference, collect highlights from multiple PDFs and keep links back to the source PDFs (official FAQ: notes from multiple PDFs in one place with links back to source) ([Notebook FAQ](https://service.elsevier.com/app/answers/detail/a_id/28681/supporthub/mendeley/~/what-is-notebook%3F/), [04 Reading](https://www.mendeley.com/guides/mendeley-reference-manager/04-reading-and-annotating-documents)).
- **Metadata vs reading**: editing metadata happens directly in Info fields and syncs automatically; reading never forces an edit/save modal. Keep selection and checked state stable when toggling panels—Mendeley’s own release notes record bugs where opening the right panel unchecked selected references or auto-opened on sync ([2.130.2 notes](https://www.mendeley.com/release-notes-reference-manager/v2.130.2)).
- **Shortcuts and command palette**: documented desktop shortcuts cover `Ctrl/Cmd+W` close reading tab, `Ctrl+Tab` / `Ctrl+Shift+Tab` next/previous tab, `Ctrl/Cmd+1…8` and `Ctrl/Cmd+9` jump tabs, plus `Ctrl/Cmd+F`, `G`, `Shift+G` find in PDF and `F2` rename. There is no documented command palette ([Shortcuts](https://service.elsevier.com/app/answers/detail/a_id/29481/supporthub/mendeley/p/16075/)).
- **Citation insertion**: Mendeley Cite runs as a Word task-pane sidebar for search/insert citations, citation settings and bibliography insertion/update ([06 Citations](https://www.mendeley.com/guides/mendeley-reference-manager/06-generating-citations-and-bibliographies), [Arizona guide](https://libguides.library.arizona.edu/citationmanagement/organize)). Inside RM, context menus include Copy as LaTeX citation and BibTeX export support ([2.99 notes](https://www.mendeley.com/release-notes-reference-manager/v2.99.0)).

**Borrow for Paper Library**

- Use Mendeley’s **bottom contextual bulk Action Panel only when items are explicitly checked**, separate from the single-selection inspector. This prevents persistent toolbar crowding in 640 px.
- Borrow the **cross-document Notebook with linked highlights** for Paper Library notes and board excerpts, and display compact source-jump chips on every highlight card.
- Borrow click-on-highlight contextual popover (change color/type, comment, add to Note/Notebook, copy with citation, translate, delete), and explicit back button after citation jumps.
- Avoid Mendeley’s sparse discoverability for shortcuts and non-obvious hover-only controls: add a Paper Library command palette and surface single-key hints in tooltips/context menu labels.

---

## 3.5 SciSpace Copilot and Scholarcy

### A. SciSpace (formerly Typeset.io) Copilot + PDF reader + Literature Review

Primary sources: vendor-authored [AAAI-24 SciSpace Copilot paper](https://ojs.aaai.org/index.php/AAAI/article/view/30578/32740), official [Chat with PDF](https://scispace.com/chat-pdf), [Extract Data](https://scispace.com/extract-data), [Literature Review app shell](https://scispace.com/literature-review), [official Academy literature-review walkthrough](https://learn.scispace.com/use-cases/literature-review), and [help article](https://scispace.com/help/en/articles/10660587-how-to-conduct-a-literature-review-using-scispace). Where app pages are JS-heavy, structure below combines official pages with the vendor paper and cited university guide ([UBC SciSpace guide](https://wiki.ubc.ca/SciSpace)).

**Exact regions and hierarchy**

SciSpace has two primary layouts rather than one bibliographic 3-pane shell:

1. **PDF / Chat with PDF layout**:
   - Top page app bar: SciSpace navigation/product switcher and document context.
   - Main split region: **PDF viewer on the left/center (~60–68% width)** and **Copilot AI sidebar on the right (~32–40% width)**. The PDF viewer contains text selection, highlights/notes and an **area-snip tool** for equations, formulas and tables.
   - Selection micro-toolbar appears immediately adjacent to selected text: **Explain text, Summarize, Related papers, Highlight** ([AAAI paper](https://ojs.aaai.org/index.php/AAAI/article/view/30578/32740)).
   - Right Copilot sidebar contains conversation/questions, citation-linked answers, follow-up input and saved Q&A context; section-wise summaries and notes are core features ([Chat with PDF](https://scispace.com/chat-pdf), [AAAI paper](https://ojs.aaai.org/index.php/AAAI/article/view/30578/32740)).
2. **Literature Review / Extract Data matrix layout**:
   - Top query area: research question input and review mode selection (Academy documents **Standard, High Quality, Deep Review**); saved-search/My Searches access is present in the app shell ([Literature Review](https://scispace.com/literature-review), [Academy walkthrough](https://learn.scispace.com/use-cases/literature-review)).
   - Results body: wide **evidence matrix table** with paper rows, summary/insight columns and user-added custom columns; controls to filter results, add columns, chat with papers and export ([Academy walkthrough](https://learn.scispace.com/use-cases/literature-review)).
   - Extract Data product page documents applying up to **50 parameters/columns** to compare papers, section-wise summaries, citation-backed answers and export in RIS, CSV, BIB, Excel or XML ([Extract Data](https://scispace.com/extract-data)). Agent comparison workflows can add Findings and Limitations columns automatically ([Academy walkthrough](https://learn.scispace.com/use-cases/literature-review)).

**Interaction logic**

- **Highlight / select → Explain**: text selection offers Explain text and Summarize for passages; the snip tool lets users drag a rectangle around math formulas, equations, tables and figures to ask for explanations of non-text blocks. Related papers searches SciSpace’s corpus from the selected text ([AAAI paper](https://ojs.aaai.org/index.php/AAAI/article/view/30578/32740)).
- **Grounded Q&A and provenance**: answers cite specific sections/passages of the PDF, include navigable source links back to the location, support follow-ups and allow saving answers as Notes ([AAAI paper](https://ojs.aaai.org/index.php/AAAI/article/view/30578/32740)). Official Academy guide confirms formula/table explanations, passage-linked answers, saving insights to a notebook and matrix chat/export ([Academy walkthrough](https://learn.scispace.com/use-cases/literature-review)).
- **Deep Review progressive questioning**: before broad search, Deep Review asks clarifying questions, expands the query and chases citations; saved searches and insights can be stored for later reuse ([Academy walkthrough](https://learn.scispace.com/use-cases/literature-review), [UBC guide](https://wiki.ubc.ca/SciSpace)).
- **Matrix progressive disclosure**: initial table presents summary columns; users add custom variables for their review question and click into papers from matrix rows/cells. The result is side-by-side comparison without repeatedly opening PDFs, while citation-backed sections allow checking original passages ([Extract Data](https://scispace.com/extract-data), [Academy walkthrough](https://learn.scispace.com/use-cases/literature-review)).
- **Flashcards and Q&A prompt status**: SciSpace’s reviewed official pages consistently document notes, section-wise summaries, saved answers/insights and Chat with PDF Q&A, **not a native Scholarcy-style flashcard-deck surface**. SciSpace Chat PDF also emphasizes text-selection summarization and adjustable length/tone/format in its feature comparison table ([Chat with PDF](https://scispace.com/chat-pdf)). Do not model Paper Library flashcards on an assumed SciSpace deck; look to Scholarcy for structured summary cards and MarginNote for spaced-repetition front/back cards.
- **Tabs, modals and shortcuts**: browser web workspace with product-level routes and saved searches; clarifying questions and export actions are lightweight workflow steps rather than one long configuration form. Reviewed official pages do not document a global command palette or rich desktop shortcut map. Metadata editing is relatively thin compared with Zotero/Paperpile; folders, library organization and Zotero imports position SciSpace as a reading/extraction layer around an external reference library ([Extract Data](https://scispace.com/extract-data)).

**Borrow for Paper Library**

- **Area-snip Explain** is a must for STEM papers: Paper Library selection tools should include both text selection and rectangle/figure/formula capture that send a cropped image + surrounding caption context to AI Explain, while storing an image excerpt annotation on the page.
- Reuse **selection micro-actions → right/bottom AI dock → citation jump** and persist useful AI answers as structured note cards or matrix cell values, never only transient chat bubbles.
- For Paper Library’s evidence matrix:
  - Provide preset column packs (General insights, ML method/dataset/metrics, Clinical PICO, Critique/Limitations) plus custom natural-language columns.
  - Run a new custom column on a 3-paper sample first, then “Extract all remaining” with progress and cost indicator.
  - Freeze paper title column, support column visibility presets, and open a **cell evidence popover** showing value, verbatim quote, page/figure link, confidence and verification checkbox without navigating away.

---

### B. Scholarcy summary cards / flashcards side panel

Primary sources: [Scholarcy homepage](https://www.scholarcy.com/), [Supercharge your reading guide](https://help.scholarcy.com/guide/supercharge-your-reading), [Organise and customise](https://help.scholarcy.com/guide/organise-and-customise), [Assimilate and analyse](https://help.scholarcy.com/guide/assimilate-and-analyse), [Easy import](https://help.scholarcy.com/guide/import), [Export](https://help.scholarcy.com/guide/export).

**Terminology distinction**: Scholarcy’s “Summary Flashcards” are structured, bite-sized summary cards (Snapshot, Key findings, Structured summary, etc.), not primarily front/back spaced-repetition prompts like MarginNote review cards.

**Layout and hierarchy**

- **Library navigation**:
  - Top bar: global search across flashcard titles/headings, authors, dates, concepts and user notes, with section filters; library-level search and folder controls.
  - Hierarchy: **My Libraries** (topic libraries) → **Library** (expandable folders section, Create folder, RSS feed icon per folder) → **Folders/Flashcards**. Cards can be sorted by title, author, date added, publication date or citation count, ascending/descending; a **Columns** button customizes which metadata appears in folder views ([Organise and customise](https://help.scholarcy.com/guide/organise-and-customise), [Easy import](https://help.scholarcy.com/guide/import)).
- **Flashcard page**:
  - Central structured summary card organized in consistent vertical sections: **Snapshot, Key findings, Structured summary, Key concepts**, plus **Results, Study subjects and analysis, Research comparison, Tables, Figures, References** where available ([Assimilate and analyse](https://help.scholarcy.com/guide/assimilate-and-analyse)).
  - Top-left Important Points control offers quick views of salient points; top actions include Enhance, Notes, Organise and export controls ([Assimilate and analyse](https://help.scholarcy.com/guide/assimilate-and-analyse), [Organise and customise](https://help.scholarcy.com/guide/organise-and-customise)).
  - **Annotation sidebar** opens when highlighting text or clicking the arrow icon at top-right of the flashcard (official guide search snippet explicitly confirms the top-right arrow/sidebar behavior). Highlighted content can be saved to flashcard notes and exported with the card ([Supercharge your reading](https://help.scholarcy.com/guide/supercharge-your-reading), [Organise and customise](https://help.scholarcy.com/guide/organise-and-customise)).
- **Browser extension side panel**: on an article page, opening the Scholarcy extension generates and displays the Summary Flashcard in the browser extension side panel, with a Save to library action after generation and per-site Import to Scholarcy buttons ([Easy import](https://help.scholarcy.com/guide/import), [Scholarcy homepage](https://www.scholarcy.com/)). This narrow side-panel form (~360–480 px typical browser panel) makes Scholarcy directly comparable to a Paper Library pane embedded beside an AI chat.

**Interaction model**

- **Enhance depth on demand**: homepage and guide describe Enhance as adjusting summary depth, from a single-sentence summary up to a researcher-level overview ([Scholarcy homepage](https://www.scholarcy.com/), [Assimilate and analyse](https://help.scholarcy.com/guide/assimilate-and-analyse)).
- **Progressive disclosure via fixed card anatomy and omission**: collapsed/expandable sections such as Research comparison and Figures can be expanded on demand, and sections are **not shown at all when data could not be extracted** (e.g. no figures, no identified related work) ([Assimilate and analyse](https://help.scholarcy.com/guide/assimilate-and-analyse)).
- **Inline metadata editing vs explicit modal-like edit**: card title clicks open a text editor and save on blur/click-away; metadata edit pencil opens inputs with an explicit Save button. Folder names similarly rename inline via pencil + Enter/click-away ([Organise and customise](https://help.scholarcy.com/guide/organise-and-customise)).
- **Explicit non-drag bulk organization**: Select cards → Organise → choose destination folder → Move. This complements or substitutes for dragging cards between folders. Note creation stays on the card via a note icon → New Note without losing reading position ([Organise and customise](https://help.scholarcy.com/guide/organise-and-customise)).
- **External linkage**: reference Scite.ai badges show supporting/mentioning/disputing counts in a tooltip; extracted tables can download to Excel and figures click to expand ([Assimilate and analyse](https://help.scholarcy.com/guide/assimilate-and-analyse)).
- **Shortcuts and tabs**: official guides rely on visible controls, search, checkboxes and dropdowns rather than a documented global shortcut map or command palette; the browser extension side panel is itself the multi-task surface alongside the article tab.

**Borrow for Paper Library**

- Offer a **Summary Card reading mode** alongside raw PDF reader: a fast, consistent card for triaging 2000 PDFs (Snapshot, Method & data, Key findings, Limitations, Key concepts, Important figures, Key citations).
- Add **Spotlight / Important Points** toggle that filters a long summary card to key findings/contributions and highlights their source anchors in the PDF.
- Hide irrelevant summary sections by default when extraction found nothing, rather than showing repeated “No data available” blocks—while keeping them addable via a Sections menu.
- Use explicit `Select → Organise/Move/Add to Board/Extract` as a reliable alternative to dragging compact cards.
- Keep **structured AI summary cards** and **vocabulary flashcard decks** under distinct labels so “Flashcards” never conflates two learning objects.

---

## 3.6 MarginNote 4, LiquidText and PDF Expert

### A. MarginNote 4

Primary sources: [MN4 manual home](https://manual.marginnote.com.cn/mn4/en/), [Immersive Mode](https://manual.marginnote.com.cn/mn4/en/immersive-mode/), [Mind Map and Document Linked View](https://manual.marginnote.com.cn/mn4/en/mind-map-document-linked-view/), [Excerpt Tools and Automation](https://manual.marginnote.com.cn/mn4/en/excerpt-tools-their-automation/), [Review View](https://manual.marginnote.com.cn/mn4/en/review-view/), [Flashcard context review](https://manual.marginnote.com.cn/mn4/en/flashcard-review-tracing-source-context/), [Multi-window linking](https://manual.marginnote.com.cn/mn4/en/multi-window-linking-opening-multiple-mn4-2/).

**Exact regions and modes**

- **Hierarchy**: Bookshelf → Study Sets / Documents. Standalone document excerpts work without binding to a mind map, while mind maps live inside Study Sets. Study Sets unify source documents, excerpt cards, mind maps, Card Box (unplaced cards) and Review decks ([MN4 home](https://manual.marginnote.com.cn/mn4/en/), [Creating Study Set](https://manual.marginnote.com.cn/mn4/en/creating-study-set-start-theme-based/), [Excerpt Automation](https://manual.marginnote.com.cn/mn4/en/excerpt-tools-their-automation/)).
- **Classic split layout**:
  - Top: first tab bar, study-set top controls (Document, Mind Map, Search, linkage, layout, fullscreen/immersive, Review), and document navigation/settings bar.
  - Body: **Mind map on one side and document on the other**—document defaults to the right, and layout settings can place document left, right or bottom. Divider drag adjusts ratio continuously; clicking Document or Mind Map toggles single-view mode, hiding the other pane and giving the remaining one 100% ([Linked View](https://manual.marginnote.com.cn/mn4/en/mind-map-document-linked-view/)).
  - Bottom/context bars: excerpt, handwriting, lasso, eraser, hand and undo/redo controls in editing contexts; Reading toolbar has theme, title links and block selection ([Immersive Mode](https://manual.marginnote.com.cn/mn4/en/immersive-mode/)).
- **Immersive Mode**: explicitly hides system status bar, top navigation bar, first tab bar, document toolbar + settings area, and document scrollbar. It replaces them with a minimal top bar (Bookshelf, Exit Immersive, Document switcher, Mind Map switcher, Search) and a **bottom toolbar whose content depends on mode**: Reading (theme/title links/block selection), Writing & Editing (excerpt, ink/lasso/eraser, hand, undo/redo) or Recall (apply mind-map hierarchy) ([Immersive Mode](https://manual.marginnote.com.cn/mn4/en/immersive-mode/)).

**Interaction model**

- **Excerpt tools and automation**:
  - Four excerpt types, customizable colors, fill vs outline-only styles (outline avoids obscuring original highlight markup), AI/OCR text conversion, tags, and named tools (e.g. Formula, Easy Problems, New Words).
  - **Text to Title** turns excerpted text into card titles while leaving body empty—explicitly documented as creating a clickable “new-word dictionary” via title links. This is an unusually direct fit for Paper Library’s vocabulary feature ([Excerpt Automation](https://manual.marginnote.com.cn/mn4/en/excerpt-tools-their-automation/)).
  - **Continuous Excerpt** collects multiple selections into a single card until Done or double-tap blank area, avoiding manual merging later.
  - Global automation settings choose insertion grouping by Table of Contents, by Document, or Last Position; optional auto-add to review deck. Unplaced cards go to **Card Box**, where they remain searchable rather than cluttering the map ([Excerpt Automation](https://manual.marginnote.com.cn/mn4/en/excerpt-tools-their-automation/)).
- **Selection popup and custom pinned actions**: the Hand tool has a customizable selection pop-up menu offering excerpt, translate, extend note and custom shortcut buttons, so users do not repeatedly switch top toolbars ([MN4 home](https://manual.marginnote.com.cn/mn4/en/)).
- **Linkage control**: four explicit modes—Document → Mind map, Mind map → Document, Two-way, Off—govern whether tapping on one side locates content on the other ([Linked View](https://manual.marginnote.com.cn/mn4/en/mind-map-document-linked-view/)). In multi-window linking (`Cmd+N` new Mac window), Auto-locate current card in other windows syncs separate screens ([Multi-window linking](https://manual.marginnote.com.cn/mn4/en/multi-window-linking-opening-multiple-mn4-2/)).
- **Card drag and review**: mind-map cards can be dragged to reorder/reorganize, moved or merged; outline levels have keyboard shortcuts. Flashcards can be created from selected mind-map cards or document excerpts, with separate front/back Review Card editing ([Outline Editing snippet](https://manual.marginnote.com.cn/mn4/en/outline-editing-indentation/), [Flashcard front/back](https://manual.marginnote.com.cn/mn4/en/making-flashcards-setting-front-back-flashcard/)).
- **Review without leaving study context**: Review View opens from top-right Review in normal mode or `… → Review` in fullscreen. It supports deck switching, sort (date added, due, document position, text, random), filters (due, rating, favorites, tags, document, color), single-line compact display, multi-select, full-screen review and Anki export. Tracing source context shows card, mind map and original document together during review ([Review View](https://manual.marginnote.com.cn/mn4/en/review-view/), [Tracing context](https://manual.marginnote.com.cn/mn4/en/flashcard-review-tracing-source-context/), [FSRS review](https://manual.marginnote.com.cn/mn4/en/flashcard-review-scientific-review-fsrs-anti/)).
- **Shortcuts**: desktop/touch hybrid—`Cmd+scroll` zooms map/document, `Shift+scroll` scrolls horizontally, `Space+left-drag` pans mind map, `Cmd+N` new Mac window, `Shift+E` eraser; touch gestures and customizable tool buttons carry most annotation work ([Linked View](https://manual.marginnote.com.cn/mn4/en/mind-map-document-linked-view/), [Multi-window linking](https://manual.marginnote.com.cn/mn4/en/multi-window-linking-opening-multiple-mn4-2/)). No single global command palette is documented.

**Borrow for Paper Library**

- Add a **Reading / Annotating / Study-Review mode switch that changes the bottom dock contents**, inspired by Immersive mode’s contextual bottom toolbar, while never hiding the active tool indicator.
- Separate **Annotation Inbox / Card Box** from Board placement: excerpts captured during reading enter a searchable Inbox by default, and users deliberately place or auto-group selected cards onto a board by Paper, TOC section or Tag. This prevents whiteboards from becoming unmanageable clutter.
- Implement **Text-to-Title** as “Convert selected vocabulary term to card title; keep sentence context on back,” plus FSRS-style review context that shows the source PDF snippet beside each flashcard.

---

### B. LiquidText

Primary sources: official [Features](https://www.liquidtext.net/features), [LiquidText — A Deeper Dive](https://www.liquidtext.net/liquidtextadeeperdive), [Videos/encyclopedia](https://www.liquidtext.net/videos), and founder Craig Tashman’s CHI paper [LiquidText: A Flexible, Multitouch Environment to Support Active Reading](https://andymatuschak.org/tat/refs/Tashman2011-LiquidText.pdf). Gesture specifics below are explicitly from the CHI design paper; the current feature pages confirm the continuing document-pane/workspace model.

**Layout and proportions**

- **Document manager → Project workspace**: a project combines source documents (PDF, Word, PowerPoint, web pages) and workspaces. Current official copy states every project has **a document pane** (which can contain multiple relevant documents) and **multiple infinite workspaces** for notes, excerpts, images and connections ([Deeper Dive](https://www.liquidtext.net/liquidtextadeeperdive)).
- **Two-pane active reading layout**:
  - CHI Figure 2 labels exact regions: **A button bar, B preview pane (scaled mini-overview strip), C main document (left), D workspace (right), E color palette, F dog-ear region** ([CHI paper](https://andymatuschak.org/tat/refs/Tashman2011-LiquidText.pdf)).
  - Typical split on landscape tablet/desktop: preview strip ~5–8%, main document ~40–45%, workspace ~48–55%; modern desktop layouts allow resizing/balancing around the parallel pair. Multiple workspaces exist per project and can be switched rather than squeezing all thinking into one sidebar.

**Interaction model**

- **Pull excerpts, not copy-paste**: select text, anchor the document with one finger and drag selection into workspace until it detaches as an excerpt. Original text remains highlighted/tinted in the source, and **bidirectional arrow buttons** on excerpt and source jump the other pane to the linked context without overlaying a modal viewer ([CHI paper](https://andymatuschak.org/tat/refs/Tashman2011-LiquidText.pdf)).
- **Nonmodal selection research result**: formative testing found users disliked a modal “hold soft-button while selecting” interaction and found a freehand nonmodal pinch-selection gesture unreliable; the team converged on a recognizable **tap-and-drag** selection gesture ([CHI paper](https://andymatuschak.org/tat/refs/Tashman2011-LiquidText.pdf)). Lesson: gestures must be few, consistent and forgiving, not a large hidden gesture vocabulary.
- **Group tradeoff**: instead of rigid aligned containers or purely freeform objects with no boundary, LiquidText uses fluid-boundary groups—drag objects together to merge a border, pull apart to stretch/snap apart ([CHI paper](https://andymatuschak.org/tat/refs/Tashman2011-LiquidText.pdf)).
- **Ink links and comments**: users draw visible ink lines between passages, excerpts and notes to create visual hyperlinks; comments can refer to multiple non-contiguous areas and can be found from document to workspace and back ([Features](https://www.liquidtext.net/features), [Deeper Dive](https://www.liquidtext.net/liquidtextadeeperdive)).
- **Spatial navigation instead of extra windows**:
  - **Pinch/collapse**: vertical pinch collapses unneeded lines into horizontal bars whose thickness indicates hidden amount, keeping visible passages in original linear order and bringing distant sections together without losing orientation ([CHI paper](https://andymatuschak.org/tat/refs/Tashman2011-LiquidText.pdf)).
  - **Variable-context search/highlights**: pinch search or highlights to expand surrounding context; dog-ear region captures transient position bookmarks while touching an orb; workspace supports pan, zoom and movable fisheye magnification lenses ([CHI paper](https://andymatuschak.org/tat/refs/Tashman2011-LiquidText.pdf), [Deeper Dive](https://www.liquidtext.net/liquidtextadeeperdive)).
- **Shortcuts and modals**: interaction is gesture/direct-manipulation first, not menu- or command-palette-first. It avoids modal note windows by placing notes on the infinite workspace and replacing overlays with in-place expansion or one-click source scrolling. Bibliographic metadata editing is minimal.

**Borrow for Paper Library**

- For **Whiteboard / Canvas**, implement:
  - Named infinite boards per project or topic, with quick board switcher and thumbnail/overview minimap (preview pane equivalent).
  - Explicit desktop-friendly **“Pull to board”** handle on PDF selection and an `Add excerpt to board` command, so mouse text-selection never fights canvas drag gestures.
  - Bidirectional source arrows on every excerpt card (`Locate on page` → scroll PDF and flash highlight; `Locate card on board` → pan/zoom canvas to card).
  - **Collapse context** on board cards or PDF reference cards: show excerpt summary by default and expand ±1 paragraph context on click, preserving order and visual connector lines.
  - Multi-document drop onto a board: excerpts from several PDFs carry their paper badge/citation so cross-paper synthesis is visible at a glance.

---

### C. PDF Expert

Primary sources: [Reading Mode](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/reading-mode), [View Two PDFs Side by Side](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/view-two-pdfs-side-by-side-on-ipad), [View/Search Annotations](https://support.readdle.com/pdfexpert/en_US/annotate-pdfs/view-and-export-annotation-summary), [Full Screen Mode on Mac](https://support.readdle.com/pdfexpert/en_US/tips-and-tricks/full-screen-mode-on-mac), [Tools Tab](https://support.readdle.com/pdfexpert/en_US/tips-and-tricks/getting-started-with-tools-tab-on-mac), [Keyboard Shortcuts](https://support.readdle.com/pdfexpert/en_US/tips-and-tricks/keyboard-shortcuts), [PDF Copilot](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/ai-chat-with-pdf), [Translation Tool](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/translation-tool).

**Layout and proportions**

- **Mac file and task shell**:
  - Top file/navigation strip: Home, Tools, Recents, Favorites and open document tabs. Tools tab is organized into visible categories: Organize, Optimize, Protect, Review, Create, Convert ([Tools Tab](https://support.readdle.com/pdfexpert/en_US/tips-and-tricks/getting-started-with-tools-tab-on-mac)).
  - **Left sidebar pane** (toggle top-left, ~20–24% width when open): combined Bookmarks, Outlines and Annotations summary tabs. On Mac, annotations are sorted by page with color filter and text search above the list ([Annotations Summary](https://support.readdle.com/pdfexpert/en_US/annotate-pdfs/view-and-export-annotation-summary)).
  - **Center PDF canvas** (~72–80% with left pane, ~50% per document in vertical Split View): supports single/two-page layout, continuous scrolling (arrow keys step page-by-page when continuous scroll is disabled), Day/Sepia/Night themes and Split View.
  - **Right properties sidebar** (~22–28% when Annotate/Edit active): color, font and tool property controls appear once an annotation or edit tool is selected ([Annotate overview](https://support.readdle.com/pdfexpert/en_US/annotate-pdfs), [Draw on PDF](https://support.readdle.com/pdfexpert/en_US/annotate-pdfs/draw-on-a-pdf-file)). On iPad, the Annotations tab is placed on the **right**, unlike Mac’s left summary list—platform conventions differ ([Annotations Summary](https://support.readdle.com/pdfexpert/en_US/annotate-pdfs/view-and-export-annotation-summary)).

**Interaction model**

- **Reading vs editing mode separation**: pure reading means Annotate or Edit top tabs are not active; selecting a task tab activates its tools and corresponding right property sidebar ([Reading Mode](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/reading-mode)). Favorites lets users create custom sets of frequently used tools and properties ([Tips & Tricks](https://support.readdle.com/pdfexpert/en_US/tips-and-tricks)).
- **Best-in-class Split View mechanics**: users can enter Split View (Horizontal or Vertical) by:
  - Right-clicking a tab → Split View
  - View menu or top toolbar view settings
  - Clicking the area between two open tabs
  - Dragging one tab over another
  Users can Swap Sides, and crucially **right-click an internal link/reference inside a PDF → Open Link in the Right Split Pane** to view cited pages or figures beside the reading location without losing position ([Split View](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/view-two-pdfs-side-by-side-on-ipad)).
- **Full-screen focus**: macOS system full screen removes document tabs and toolbars; users can drag the Annotate/Edit toolbar to the left or right screen corner to keep tools reachable ([Full Screen Mode](https://support.readdle.com/pdfexpert/en_US/tips-and-tricks/full-screen-mode-on-mac)).
- **PDF Copilot AI placement and actions**:
  - On Mac, AI button next to Actions menu offers Ask anything, Summarize, List Main Points, Annotation Summary, and Generate quiz. Web places PDF Copilot in the **right-hand side panel** starting with a document overview ([PDF Copilot](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/ai-chat-with-pdf)).
  - **List Main Points → verifiable highlight workflow**: after generating main thesis statements, user chooses Highlight Main Points or Underline Main Points; blue page badges next to each generated point jump to or highlight the supporting page text ([PDF Copilot](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/ai-chat-with-pdf)).
  - **Generate quiz** produces about 10 four-option questions with Check-answer-immediately or check-all-at-end flow ([PDF Copilot](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/ai-chat-with-pdf)). This is the clearest documented commercial benchmark for quiz generation here (compared with unverified native SciSpace flashcards).
  - Chat overflow menu handles Copy Full Chat, Share and Clear Chat; Web also offers Regenerate and Deep Thinking mode ([PDF Copilot](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/ai-chat-with-pdf)).
- **Translation**: Mac/iOS Translation Tool translates document text via Apple Translation into a translation interface with Copy Translation, Open as new PDF (non-destructive), and Share. On Web, translation is part of PDF Copilot: select text → right-click Ask AI → Translate to, and output opens in the right Copilot panel ([Translation Tool](https://support.readdle.com/pdfexpert/en_US/reading-pdfs/translation-tool)).
- **Undo and shortcuts**: Mac shortcut customization is delegated to macOS System Settings → Keyboard → App Shortcuts by exact menu title. Annotation undo/redo (`Cmd+Z` / `Shift+Cmd+Z`) works only while the file remains open and cannot undo after closing ([Keyboard Shortcuts](https://support.readdle.com/pdfexpert/en_US/tips-and-tricks/keyboard-shortcuts), [Annotations Summary](https://support.readdle.com/pdfexpert/en_US/annotate-pdfs/view-and-export-annotation-summary)). No built-in global command palette is documented.

**Borrow for Paper Library**

- Implement **Open citation / reference in right split pane** and **Open PDF B beside PDF A in split** from context menu, tab drag and citation click modifier. This is directly relevant to citation graphs and AI answer verification.
- Borrow PDF Copilot’s **List Main Points with clickable blue page badges → optional apply Highlight/Underline**. Generated AI summaries stay suggestions until the user explicitly commits them as permanent PDF annotations—an excellent safety model.
- Use non-destructive **Open translation as new document/view** for full-page translations so readers can compare or annotate translated pages without losing original text positions; use right-docked Copilot/Translate tab for selected-span translation.
- Give Paper Library a real persistent undo stack across tab switches (improving on PDF Expert’s close-loses-undo limit).

---

## 3.7 EndNote 21 and Citavi — key conventions (brief)

### EndNote 21

Sources: [UCL EndNote 21 navigation](https://library-guides.ucl.ac.uk/endnote-21/navigating-endnote-desktop), [EndNote Reference Panel manual](https://docs.endnote.com/docs/endnote/2025/v1/macos/en/content/03editref/the_reference_panel.htm), [Editing Keyboard Commands](https://docs.endnote.com/docs/endnote/2025/v1/windows/en/content/appendices/editing_key_commands.htm), [EndNote 21 review](https://pmc.ncbi.nlm.nih.gov/articles/PMC10621723/), [Community layout feedback](https://community.endnote.com/t/endnote-21-reference-panel-wont-adjust-bring-back-change-layout/712967).

- **Layout**: left groups/online search/tags/sync/Retraction Watch folders; center sortable reference list with toolbar icons above; right Reference Panel tabs **Summary | Edit | PDF**. Summary itself splits into Summary metadata subpanel above and read-only formatted **Preview** subpanel below, separated by a draggable divider and collapsible with a chevron; Preview toolbar has an Output Styles dropdown ([UCL](https://library-guides.ucl.ac.uk/endnote-21/navigating-endnote-desktop), [Reference Panel](https://docs.endnote.com/docs/endnote/2025/v1/macos/en/content/03editref/the_reference_panel.htm)). Users have historically pushed back strongly when Reference Panel layout controls changed, so preserve predictable pane placement and explicit layout toggles ([community thread](https://community.endnote.com/t/endnote-21-reference-panel-wont-adjust-bring-back-change-layout/712967)).
- **Progressive disclosure and windows**: Reference Panel can be closed, moved to bottom or opened as a separate reference window; Edit and PDF tabs also offer Edit & PDF side-by-side in the new window ([Reference Panel](https://docs.endnote.com/docs/endnote/2025/v1/macos/en/content/03editref/the_reference_panel.htm)).
- **Conventions**:
  - Read-only Preview vs Edit separation prevents accidental changes; Preview fields explicitly are not editable.
  - Color Tags created via Manage Tags also populate left sidebar Tags filters; one review criticized color-only tags for color-accessibility weakness—pair color with text labels ([PMC review](https://pmc.ncbi.nlm.nih.gov/articles/PMC10621723/)).
  - Retraction Watch automatically adds Retractions folder and warns when citing a retracted work ([PMC review](https://pmc.ncbi.nlm.nih.gov/articles/PMC10621723/)). Paper Library can adapt this to retraction/correction alerts in field radar and pre-export checks.
  - CWYW in Word ribbon and Google Docs sidebar follows the writing surface ([Reference Panel](https://docs.endnote.com/docs/endnote/2025/v1/macos/en/content/03editref/the_reference_panel.htm), [PMC review](https://pmc.ncbi.nlm.nih.gov/articles/PMC10621723/)).
- **Shortcuts**: `Ctrl+N` new ref, `Ctrl+E` go to Edit panel, `Alt+Tab` switch active library windows, `Ctrl+W` close, `Tab`/`Shift+Tab` move fields, `Ctrl+1` open term list for author/journal/keyword fields ([Editing Keyboard Commands](https://docs.endnote.com/docs/endnote/2025/v1/windows/en/content/appendices/editing_key_commands.htm)). No global command palette.

### Citavi

Sources: [Citavi 7 Feature Overview](https://www1.citavi.com/sub/manual7/en/feature_overview.html), [Keyboard Shortcuts](https://www1.citavi.com/sub/manual7/en/keyboard_shortcuts.html), [Customize Overview](https://www1.citavi.com/sub/manual7/en/customizeoverviewform.html), [Adding Thoughts](https://www1.citavi.com/sub/manual7/en/adding_thoughts.html).

- **Three persistent workspaces**: Reference Editor (`Ctrl+1`), Knowledge Organizer (`Ctrl+2`), Task Planner (`Ctrl+3`). Reference Editor and Knowledge Organizer support independent left/middle/right pane toggles (`Alt+1/2/3`) and category/keyword column switches (`Alt+4/5`), plus Table View (`Ctrl+Alt+T`). Multiple input forms can stay open at once ([Feature Overview](https://www1.citavi.com/sub/manual7/en/feature_overview.html), [Shortcuts](https://www1.citavi.com/sub/manual7/en/keyboard_shortcuts.html)).
- **Metadata editing**: Overview tab is customizable—checkboxes select fields, sliders size larger text boxes; Reference tab’s More fields reveals additional fields on demand ([Customize Overview](https://www1.citavi.com/sub/manual7/en/customizeoverviewform.html)).
- **PDF → structured knowledge convention**: PDF preview shortcuts map selection to distinct knowledge types—highlight, image quote, direct/indirect quotation, summary, commentary, abstract, keywords or task—stored in hierarchical categories and reusable in the LaTeX Assistant (`F7`) and automatic BibTeX export (`Alt+F7`). AI key findings go under Content → Evaluation and AI summaries become knowledge items ([Feature Overview](https://www1.citavi.com/sub/manual7/en/feature_overview.html), [Shortcuts](https://www1.citavi.com/sub/manual7/en/keyboard_shortcuts.html)).
- **Borrow for Paper Library**: when an AI or reader extracts text, ask “Save as what?” via one compact type chooser—*Quote, Finding, Method, Dataset, Limitation, Vocabulary, Citation note*—and store it in the right typed container (Matrix cell, Note, Vocab deck, Dataset field) with a citation anchor, rather than dropping undifferentiated text into one chat log.

---

## 4. Concrete architecture proposal for Paper Library v0.7.1 (without losing features)

### 4.1 Container-aware shell for ~640 px DSH pane, split panes and full width

Use CSS container queries measured on the Paper Library root, not viewport width, because Paper Library can sit in a ~640 px DSH right sidebar while the outer window is 1920 px wide.

| Container width | Shell mode | Library layout | Reader layout | Auxiliary AI / matrix / board behavior |
|---|---|---|---|---|
| **< 560 px** (very narrow DSH/split) | Compact single-surface | Full-width virtual list; filters in temporary nonmodal left/top sheet; item detail swaps full pane with back link `← Results` and remembers list scroll | PDF full width; auxiliary tools in collapsible bottom dock | Chat/Translate in bottom dock or full-pane swap; Matrix switches to Paper-card key/value mode |
| **560–759 px (typical ~640 px)** | Narrow adaptive shell | Default: **Stacked split** (list top ~42–46%, inspector bottom ~54–58%) with a 1-click “Swap list/detail” toggle; full-list option available | PDF full width; compact 2-row toolbar; **collapsible bottom context dock** (~34–38% height default, drag up to 60% or collapse to 36 px strip) | AI, Translate, Annotations, Notes share the single bottom context dock so PDF stays visible above; Graph/Canvas/Radar have compact mode + Expand full-width button |
| **760–1099 px** (medium / split workbench) | Two-pane shell | Left list 38–42% + right inspector/reader 58–62%; collection tree is overlay drawer (240–260 px) | PDF 62–68% + right contextual dock 32–38%, or reader + bottom dock depending on height | Matrix shows frozen title + 3–4 active columns; side sheets pop out nonmodally where room permits |
| **≥ 1100 px** (full Paper Library workspace) | Full three-pane workbench | Left nav 220–250px + center virtual table fluid + right inspector 330–380px with 28px section side-nav | Left Outline/Annotations 240–260px + PDF fluid + right Notes/AI/Translate inspector 340–380px; both docks independently collapsible | Matrix full table; Board/Radar/Citation graph with right inspector; LaTeX/Slides use full editor layouts |

**Why bottom context dock at 640 px**: placing a 340 px inspector beside a 640 px reader would leave only 300 px for an academic page. Zotero’s Stacked mode proves reflow rather than permanent squeezing works in narrow widths ([7.0 changelog](https://www.zotero.org/support/7.0_changelog)), and Paperpile’s bottom panels and Translate’s resizable raw/result regions support bottom-dock interactions ([Paperpile Annotations](https://paperpile.com/h/add-notes-annotate-pdfs/), [Translate README](https://github.com/windingwind/zotero-pdf-translate)). Keep the bottom dock optional and collapsible so full-screen PDF is always one click away.

### 4.2 Preserve all features through task-based navigation, not 10 tiny icons

Avoid ten equal top-level icons. Organize the existing capabilities into **four workbench destinations plus object tabs**:

1. **Library** — collections/folders, tags, smart filters, virtual PDF table, metadata/duplicate hygiene, online/radar discovery entry, Matrix/Datasets view switch.
2. **Read** — PDF reader tabs, PDF annotations, notes, selection translation/dictionary, Vocabulary review deck, single-paper AI and Summary Card mode.
3. **Synthesize** — Whiteboard/Canvas, Citation graph, Field radar, Literature Matrix and structured Datasets (linked by shared paper scopes and selected nodes).
4. **Write** — LaTeX workbench, citation/bibliography tools, Slides composer/presenter, export integrations.

**Navigation chrome**

- Top row (~38 px): current workspace switcher button with icon + full label (`Library ▾`) that opens a searchable menu of all workbenches and utilities, followed by **open object tabs** (Papers, Notes, Boards, Matrices, LaTeX docs, Slide decks) with overflow chevron. This gives the feature completeness of a menu bar with the low chrome of a tab bar.
- Persistent actions on the right: Library/Search (`/`), Command Palette (`Ctrl/Cmd+K`), Expand to full-width / Restore split icon, Settings. Every existing feature is reachable in at most two clicks and through `Ctrl/Cmd+K`, even when its dedicated toolbar button is tucked into an overflow menu at 640 px.
- Library object tabs stay separate from workspace modes: switching from a PDF reader tab back to Library preserves scroll position, column preset, selection and search query (an explicit Paper Library invariant).

### 4.3 Library table, filters, tags and smart lists

**Left navigation (wide) or filter drawer (narrow)**

- Sections: Libraries / Projects (collections, groups, nested folders with playlist tooltip), Smart Views (Unread, Reading in progress, Recently added, Annotated, Has vocabulary, Missing PDF, Incomplete metadata, Duplicates, Retraction/correction alerts, Trash), and collapsible Tag Selector at bottom with search, color tags and tag counts toggle (Paperpile’s hide-counts option).
- Show user-toggleable counts next to folders; hide counts on demand for calm visual density ([Paperpile UI](https://paperpile.com/h/user-interface-explained/)).
- Filter state bar above list uses removable tokens (`Folder: Attention ×` `Tag: transformer ×` `Has PDF ×`) plus active operator summary (`Match ALL tags` dropdown switching to `Match ANY tag`). Zotero’s tag selector uses AND intersection; making the operator visible eliminates ambiguity ([Zotero Search](https://www.zotero.org/support/searching), [Paperpile UI](https://paperpile.com/h/user-interface-explained/)).

**Columns and presets**

- Virtualized rows support 2000+ PDFs smoothly; Compact density default for large libraries, Comfortable toggle available.
- Column presets accessible from both header context menu and Command Palette:
  - Triage, Reading progress, Annotations & vocabulary, Evidence extraction, Citation & venue metrics, Custom.
- Column Manager popover lets users check visibility, drag order, pin left column and edit display format in one surface (improving on Style’s 3-step flow).
- Inline row expansion like Paperpile: `A` toggles abstract with 3-line clamp, `Y` toggles files/supplements/datasets with preview and open actions, `N` toggles latest notes count/preview. Hover/focus reveals only 2–3 compact icons (Open PDF, Star/Read status, More); all functions also appear on keyboard focus and context menu.

**Drag-and-drop contract**

- Default drag to folder/collection = **add membership** (toast: “Added to X · Undo”).
- Drag to tag = **add tag**; modifier-drop (`Alt` or `Shift`) shows a floating badge *“Move from current folder”* or *“Remove tag”* before drop.
- Always provide identical right-click and keyboard palette commands: **Add to…**, **Move from current folder to…**, **Copy to…**, **Remove tag…** (borrowing Zotero 7.0.8 Move To/Copy To and Attanger explicitness).
- Drag files from OS directly onto a folder or an existing paper row; dropping onto a paper shows clear attachment vs metadata-match choice and never silently overwrites PDFs.

### 4.4 Reader toolbar and annotation interaction state machine

**Compact two-row toolbar at ≤760 px**

- Row 1: `☰` reader drawer | Back to library breadcrumb | truncated title / page `4 / 18` input | Find icon | Fit-width/Zoom | Split reader | Expand/fullscreen.
- Row 2: Pointer (`Alt+1`), Highlight (`Alt+2`), Underline (`Alt+3`), Note (`Alt+4`), Area/Snip (`Alt+5`), Ink (`Alt+6`), active Color chip with lock icon, Undo, Translate, Ask AI, and `⋯` (dark/sepia theme, rotate, export with/without annotations, shortcuts).
- In full width, Row 1 and Row 2 merge into one clean 44 px toolbar with labels on wide buttons and icons with shortcut tooltips on secondary controls.

**Explicit tool states**

1. **Read / Pointer**: nothing highlighted as active tool; selecting text shows compact floating action bar below selection:
   - `[Yellow] [Green] [Blue] | Underline | Comment | Translate | Explain | Vocab | ⋯`
2. **Locked annotate**: clicking Highlight locks highlight on; top bar shows a high-contrast pill `Highlight locked · Yellow (Esc to unlock)`. Selection immediately highlights; color chip click or `1–6` changes color; clicking Highlight button or `Esc` returns to pointer.
3. **AI / Explain lens** (optional secondary tool): text selection or area-snip does **not** create a permanent highlight; it attaches the selection snippet/crop to the AI/Translate dock with a clear source chip `[p. 4 · region]`. This prevents exploratory AI questions from polluting the user’s annotation layer.

**Left reader drawer and right context dock**

- Reader drawer tabs: **Outline** (search box, auto-highlight current section, badge count of annotations per section optional), **Thumbnails**, **Annotations**. Annotations list supports text search, color/tag/author/type filters, group by Page or Color, compact cards, multi-select, and `Add to Note / Add to Board / Copy with citation`.
- **Invariant rules**:
  - Clicking a highlight in PDF while drawer is on Outline flashes a small “1 nearby highlight” indicator or highlights margin marker without switching the drawer tab.
  - Per-document annotation search/filter is remembered per paper and cleared by default on opening another paper (with an optional “Keep filter” pin), reflecting ReadCube’s cross-article filter bug fix ([release notes page 4](https://about.readcube.com/release-notes/page/4/)).
- Right context dock (full width) or bottom context dock (640 px) tabs:
  - `Notes` (active note editor + Note picker + new from annotations)
  - `AI` (paper-scoped Q&A and prompt chips)
  - `Translate` (pinned current raw/result + history + vocab save)
  - `Item` (compact metadata/citation/collections in reader so metadata cleanup never requires leaving PDF)

**Selection popover and citation hover**

- Popover auto-flips above/below selection, never covers the highlighted text, max width ~440 px, supports keyboard arrows and number keys, and closes on `Esc` with focus returned to PDF.
- Hovering a bibliography citation, figure or table reference inside PDF opens a 360–420 px nonmodal preview card showing formatted citation / figure thumbnail + caption, with buttons **View in split**, **Open PDF/figure**, **Save to Note** (Zotero reference/figure hover + PDF Expert right-split open combined).

### 4.5 Metadata editing vs reading and library hygiene

- **Persistent inspector header**: customizable display (Title / Title+Authors+Year / Formatted Citation preview) with instant Cite / Copy BibTeX / Open PDF buttons. Header stays visible even when Info fields section is collapsed.
- **Inline field edit with autosave and undo**: clicking a value turns it into an input/textarea; subtle save indicator (`Saved` / `Saving…` / `Offline—queued`); `Tab` moves fields, `Enter` commits single-line field, `Shift+Enter` inserts newline in Abstract/Extra, creator rows support add/remove/reorder and keyboard insertion (Zotero’s `Shift+Enter` add creator convention).
- **Optional fields**: show common fields + populated optional fields; empty optional fields hidden behind `+ Add field` menu and pinnable by field type (Paperpile model). Custom fields for datasets/benchmark metadata get hover full-value tooltip ([ReadCube release notes](https://about.readcube.com/release-notes/)).
- **Batch metadata edit**: selecting multiple items with checkboxes opens a nonmodal batch section in the inspector/bottom action panel listing only shared editable fields; preview count (`Will update Year on 34 of 120 selected items`) before Apply; batch result offers Undo.
- **Wide proofing mode**: metadata edit can expand a side-by-side PDF first-page preview; selecting text on PDF offers `Set as Title / Author / Year / Venue / DOI` (Paperpile’s right preview Set as workflow). At 640 px, show a collapsible top PDF snippet viewport above the form instead of shrinking both to 300 px.
- **Duplicate review in inspector**: left master selector, per-field radio choice, union preview for collections/tags, `Merge` and `Not a duplicate`. Library hygiene views for Missing PDF, Unfiled, Incomplete metadata and Duplicates support saved smart filters.

### 4.6 AI paper chat placement inside a DSH chat harness

Paper Library sits beside the DSH conversation, so its local AI should **deepen paper-level grounding without competing with the main agent conversation**:

- **Selection capsule AI** → instant explanation, translation, table/method summary in the AI or Translate dock.
- **Paper-scoped AI dock tab** → multi-turn thread for one PDF, selected excerpts or multiple pinned PDFs, with a persistent thread switcher.
- **Bridge to main DSH chat**: button `Continue in DSH chat` / `Send context to main chat` packages structured context chips (paper IDs, BibTeX keys, excerpt quotes, page anchors, board node IDs) into the main conversation rather than pasting walls of raw text. Conversely, clicking an AI citation in the main DSH conversation can open Paper Library directly to that page/highlight.

**Composer UX**

- Top of AI dock shows explicit **Scope chips** (borrowing ReadCube library mentions and Awesome GPT context behavior):
  - `[Current PDF ▾]` (switch to Selected annotations / Current page / Pinned 3 PDFs / Collection: 24 papers)
  - Selected text chip appears as removable token when user selected text via AI lens; cross-page selection can be added as multiple ordered tokens (safer than a hidden `Ctrl`-drag modifier, while still offering optional modifier concat).
- Starter prompt chips grouped in a compact category dropdown (`Summarize`, `Methods`, `Figures/Tables`, `Critique`, `Compare`, `Write/Slides`): clicking a chip **loads editable text into the composer** (ReadCube pattern).
- Include Paperpile’s strong prompt recipes mapped to native Paper Library outputs ([Ask AI](https://paperpile.com/h/ask-ai/)):
  - *Structured / Three-pass summary* → Note card or AI response
  - *Meta-analysis / comparison table* → Evidence Matrix columns
  - *Figure summaries / Extract tables* → Datasets with figure/table links
  - *Journal club presentation* → Slides outline draft
  - *Define key terms / Translate* → Vocabulary candidates or Translate tab
  - *Mock peer review / Critical questions* → Critique note template
- **Summary granularity**: segmented control `Brief | Standard | Deep Dive` and `Enhance` detail slider for Summary Cards (ReadCube + Scholarcy), rerunning without destroying prior version.
- **Evidence in every answer**: citation chips formatted `Author · p.4` or `Fig. 2`; hover opens passage preview, click scrolls PDF and outlines source box, `Shift+Click` opens in right split. Each AI response has `Save as Note` and `Add to Matrix` actions.
- **Artifacts**: generated tables, charts, extracted datasets and slide outlines render as compact cards in chat; opening one displays it in a nonmodal side panel or full workspace view with version dropdown (ReadCube artifact pattern). Keep chat scroll position stable when an artifact opens.
- **Long AI runs**: appear as cards in the bottom task dock with live progress, Cancel and Pause/Resume state; completed items stay reviewable after tab switches.

### 4.7 Vocabulary and translation workflow

Combine Translate for Zotero, MarginNote Text-to-Title and Scholarcy’s structured card strengths:

- **Translate dock tab**:
  - Header controls: source → target language, engine/provider selector, `Auto on select` toggle (default on for quick use or user setting), Concat mode toggle, Swap raw/result button.
  - Raw / Result panes with draggable separator and double-click reset; history list below with each item showing first line, paper/page source chip and Star/Save to Vocab button.
- **Single-word dictionary capsule**: phonetic transcription, audio play button, concise POS-sense definitions first, full translation below, and a prominent **Save word** button. Save creates a Vocab Card containing term/lemma, context sentence (sentence auto-extracted from PDF span), pronunciation, source paper + page anchor, personal note and topic tags.
- **Vocabulary review mode** (inside Library → Smart Views or Read workbench):
  - Card front = term + context cloze toggle; back = definition + full sentence + paper citation; buttons `Show in PDF` and `Edit card`.
  - Supports SRS-style review queue or simple filter decks by Tag/Source/Date, with one-click Anki/CSV export if desired.
  - Never auto-pollute PDF annotation comments with translations unless user explicitly enables “Append translation to highlight comment”; when enabled, retranslation shows diff and requires Update Annotation (Translate plugin’s explicit update model).

### 4.8 Evidence Matrix, Datasets, Canvas, Radar/Citation Graph, LaTeX and Slides

**Evidence Matrix and Datasets**

- Give Library view a top segmented switch `List | Matrix / Datasets` (visible as icon+label or inside view switcher at narrow width) rather than a separate competing app icon.
- Separate two meanings cleanly:
  - **Paper-linked datasets/files** (benchmark files, supplementary CSV/ZIP/code links): live in the Files section and carry a Dataset/Supplement badge on library rows (ReadCube Supplements and Paperpile Files panel patterns).
  - **Extracted datasets (matrices)**: structured tables created by users from papers, with editable schema, saved views, filters and export.
- **Matrix UX**:
  - Frozen Paper column; default visible column preset 4–6 columns, column manager for all columns (up to dozens supported).
  - Cell click opens a **nonmodal cell popover**: editable value, verbatim evidence quote, page/figure chip that highlights source on hover/click, AI-generated badge, verification state `Unverified → Checked` and Edit history. Users never have to leave the matrix to verify a claim.
  - Add column flow: natural-language question → choose type (text, enum, boolean, number, list of citations) → preview on 3 papers → Run for selected/all filtered papers with progress card.
  - Export CSV, XLSX, JSON, BibTeX/RIS metadata bundle.
  - At ≤760 px, Matrix renders **transposed paper cards** showing only active field chips/tabs, with `Open table full width` button for heavy horizontal comparison.

**Whiteboard / Canvas**

- Multiple named boards per project, plus an **Annotation Inbox** for excerpts not yet placed.
- Card types: Paper card (title/authors/abstract badge), Excerpt card (quote + page anchor), Figure/Table image card, Note card, Dataset table snippet, Group container.
- Add excerpt to board via drag handle on PDF selection popup, context menu, or keyboard command—avoid gesture conflicts with text selection.
- Bidirectional arrows between card and PDF location (LiquidText), optional auto-layout by TOC, Paper, Tag or Date (MarginNote), and freeform manual position mode.
- Selection on board → `Ask AI about these cards` (attaches selected node/excerpt IDs to AI scope chip) or `Send to Slides` or `Create Note from board`.

**Field Radar and Citation Graph**

- Share the same library scope bar and filter chips (`Current collection`, year range, venue/tag filters), and the same selected-paper set as Library and Matrix.
- Graph modes: citation network (cites / cited by / co-citation), semantic relatedness, co-authorship. Radar views: topic emergence over time, venue/topic quadrant, method-dataset trend.
- Start with bounded node budgets for 2000-PDF libraries (top N by relevance/citations plus 1-hop expansion on node click) and always offer `Graph | Table` toggle.
- Node single-click selects paper and updates right inspector without moving camera or scrolling PDF automatically; double-click opens PDF; hover reveals edge explanation (“cites”, “shared dataset”, “semantic similarity 0.84”). **Linkage selector** (`Off`, `Graph → Reader`, `Reader → Graph`, `Two-way`) prevents position hijacking (MarginNote model).
- Clicking a radar segment/time bucket opens a filtered paper list beside or below the visualization for drill-down, using the same selection state.

**LaTeX workbench**

- Open `.tex` documents as first-class tabs; full width shows file/outline strip (16%), editor (44%) and compiled PDF preview (40%), with Paper Library citation drawer toggleable on the right.
- Citation insertion:
  - Drag a paper onto editor → inserts configured command (`\cite{key}` default, also `\citep`, `\citet`, `\citeauthor`, plain BibTeX).
  - Context menu → Copy LaTeX citation, Copy BibTeX, Copy citation key (Paperpile shortcuts available in palette/context menu with browser-safe defaults).
  - Hover over a `\cite{key}` in editor → nonmodal preview card with title, abstract snippet, PDF availability and Open PDF button.
- Project-level `.bib` export/sync per selected collection or cited papers (Paperpile BibTeX export and Citavi automatic BibTeX export conventions). Clicking a compiled-PDF citation or reference jumps to library item or cited source.
- At 640 px, show citation palette, outline and compile-error list with inline jump actions, plus `Open LaTeX workbench full width` for comfortable editing.

**Slides**

- Create slide decks from selected papers, a Note, a Matrix comparison or a Board branch; built-in templates include *Journal Club* (motivated directly by Paperpile’s journal-club prompt recipe).
- Full-width layout: slide thumbnail/outline rail 18% | slide canvas 57% | speaker notes + slide citations panel 25%. Every bullet can retain a source citation chip linked to a PDF page.
- At 640 px, show vertical slide card list with inline title/bullet editing and a compact slide preview strip; layout-heavy canvas editing opens in full-width workspace or split pane. Present mode uses PDF Expert-style chromeless full screen.

### 4.9 Shortcuts and command palette specification

Design principles: scope-aware (library vs reader vs text input), browser-reservation-safe (avoid `Ctrl/Cmd+T`, `Ctrl/Cmd+N`, `Ctrl/Cmd+W` when they would close the whole DSH/browser view unless focus is explicitly on a closable internal tab and the harness permits intercepting it), printable keys over arrow-key interception where possible (Actions & Tags warning), and remappable with conflict warnings.

| Scope | Recommended defaults | Action |
|---|---|---|
| Global inside Paper Library | `Ctrl/Cmd+K` | Fuzzy command palette: commands, papers, collections, open tabs, matrices, boards; `>` filters commands, `@` scopes AI context |
| Global | `?` (outside text inputs) | Searchable shortcut overlay grouped by current context (Paperpile model) |
| Library | `/` and `Ctrl/Cmd+F` | Focus library search; `Esc` clears search or active selection |
| Library | `@` | Quick Lookup across collections, tags, authors, venues (Paperpile model) |
| Library | `J`/`K` or `↓`/`↑`, `Shift` range, `X` | Move highlight, range-select, toggle checkbox for bulk Action Bar |
| Library | `A`, `Y`, `I` | Expand/collapse abstract, files/datasets, full details panel |
| Library | `E`, `U`, `L`, `F`, `S` | Edit metadata inline/focus field, auto-update metadata, labels/tags, add-to-folder menu, star |
| Library | `V` or `Enter` | Open selected PDF in reader tab; `Shift+Enter` open in split or new window where supported |
| Tags | `1–6` (outside text inputs) | Toggle numbered colored workflow tags, with toast + Undo |
| Reader | `Esc` | First: close selection popup/deselect annotation; next: exit locked annotation tool to Pointer; next: close transient drawer |
| Reader | `Alt+1…6` | Pointer, Highlight, Underline, Note, Area/Snip, Ink (avoids conflicting single letters) |
| Reader | `1–8` (when color tool/annotation active) | Choose annotation color (Zotero exact contextual overload) |
| Reader | `H` / `U` / `C` | With text selected: Highlight / Underline / Comment (documented in tooltips) |
| Reader | `T` or `Alt+T` | Translate current selection into Translate dock; `Shift+T` toggle Pin result |
| Reader | `E` or `Alt+E` | Explain selected text / snipped formula in AI dock without creating highlight |
| Reader | `Ctrl+Alt+G`, `Alt+Left/Right` | Focus page-number box; PDF navigation Back / Forward after links |
| Tabs | `Ctrl/Cmd+Tab` / `Ctrl/Cmd+Shift+Tab` | Next / previous open Paper Library object tab (scoped to pane focus) |
| Tabs | `Ctrl/Cmd+Shift+O` | Open searchable tab switcher (reliable alternative to layout-dependent `Ctrl+;`) |
| Notes / AI editor | `/` or `Ctrl/Cmd+/` | Insert template, cited annotation, matrix reference, LaTeX block, slide block (Better Notes convention) |
| Any context | `Ctrl/Cmd+Shift+C` | Copy formatted citation; `Ctrl/Cmd+Alt+C` copy BibTeX; context menu also exposes plain BibTeX, citekey, DOI |

Palette details:
- Transient anchored overlay centered over the Paper Library pane, maximum height 60% of pane, arrow-key navigable, **closes on Esc and restores prior focus**; does not obscure PDF context with a full-screen dark scrim.
- Captures target object IDs at invocation (`items[]`, `paperId`, `selectionAnchor`) so if the user switches tabs while an async command starts, the action applies to the originally chosen papers (engineering lesson from Zotero’s multi-view callback warnings in [Zotero 11 developer notes](https://www.zotero.org/support/dev/zotero_11_for_developers)).
- Shows disabled commands greyed out with the exact reason (`Requires a selected PDF`, `Offline mode`, `Needs edit permission`), matching ReadCube’s permission-disabled tooltips ([ReadCube release notes](https://about.readcube.com/release-notes/)).
- Destructive bulk commands display affected item count in their row and require a confirmation step or offer immediate Undo toast.

### 4.10 When to use popovers, drawers, side tabs or modals

| Surface | Use for | Avoid for |
|---|---|---|
| **Selection micro-popover** (~380–440 px) | Colors, underline, comment, translate, explain, vocab save, reference/figure preview | Long chat threads, full metadata forms, settings pages |
| **Inline row / card expansion** | Abstract, files/datasets, notes preview, cell evidence quote | Multi-step complex forms |
| **Collapsible inspector sections + side-nav** | Metadata, Tags, Notes summary, Related, Collections, Attachments, Custom fields | Mutually exclusive chat threads |
| **Right dock tabs** (full width) / **Bottom dock tabs** (640 px) | Notes, AI chat, Translate history, Annotations filter, Context links | Blocking library interaction |
| **Nonmodal side sheet / pop-out drawer** | Filter builder, online search/radar results, citation style chooser, Workflow rule editor | Requiring user to dismiss before seeing paper |
| **Full-width workspace tab** | Matrix heavy editing, Board/Canvas, Citation graph/Radar, LaTeX IDE, Slides editor | Quick one-off actions on a selected PDF |
| **True confirmation modal** (rare) | Irreversible permanent delete from trash, destructive multi-file overwrite (avoid via non-overwrite policy), credential/security consent | Reading notes, editing normal metadata, AI chat, tag assignment, merging routine duplicates (do in inspector) |

Additional state-preservation rules:
- Remember sidebar widths, open sections, active inspector tab and column presets **per container tier and per workspace**, not via one global pref that makes narrow mode open wide-mode panes.
- Do not auto-open metadata panels on background sync or AI completion.
- Do not clear checkboxes when toggling the inspector or filters; show `12 selected` in the bottom bulk bar even if a selected item is temporarily filtered out, with a “Select only visible” clarification before batch operations.
- Offer persistent Undo across Paper Library tab switches for annotations, tag changes, metadata batches, card moves and file renames.

---

## 5. Feature-by-feature preservation map and rollout priority

Every existing Paper Library capability remains reachable; nothing is removed to achieve the cleaner shell.

| Existing capability | Primary home | ~640 px entry & layout | Wide / split enhancement | Benchmark basis |
|---|---|---|---|---|
| PDF library (559–2000 PDFs), collections, tags, search | Library workbench | Full list + removable filter tokens; Stacked list/detail inspector; left filter drawer | 3-pane table + bottom-left tag selector + icon-nav inspector | Zotero 7 Stacked/sections, Paperpile inline rows/quick lookup |
| PDF annotations | Reader object tabs | PDF full width + bottom Annotations/Notes dock; left nonmodal reader drawer | Left Annotations sidebar + right Notes/Item dock; locked vs unlocked tools | Zotero 7 PDF reader, Paperpile left-all/right-comments split |
| AI paper chat | Reader `AI` dock tab + global scope chat action | Contextual bottom dock or full-pane chat tab with scope chips and source cards | Resizable right AI side panel; artifact side view; continue in main DSH chat | ReadCube floating→full AI + artifact side panel, SciSpace grounded citations, Awesome GPT sidebars |
| Vocabulary & translation | Selection popover + `Translate` dock + Vocabulary review | Compact selection actions; bottom Translate raw/result; Vocab deck card view | Pinned Translate tab with history, concat selections, full review deck | Translate for Zotero concat/dictionary/no-default-comment-save, MarginNote Text-to-Title, LiquidText context links |
| Literature matrix / extraction | Library `Matrix` view + Synthesize workbench | Transposed paper cards with active field tabs; cell evidence popover | Frozen-column evidence table, schema presets, AI column preview, CSV/XLSX/JSON export | SciSpace Extract Data/Academy, Scholarcy customizable sections/columns |
| Datasets | Files section on paper + `Datasets` structured tables | Files bottom/inline panel + Dataset badges; card view for tables | Linked benchmark/supplement files + provenance-rich extracted datasets | ReadCube Supplements, Paperpile Files, Citavi structured knowledge outputs |
| Whiteboard / canvas | Synthesize → Boards (object tabs) | Compact board navigator + focused card view + `Locate on PDF`; Expand button | Infinite canvas beside PDF or full width, Inbox capture, auto-group by paper/TOC/tag | LiquidText parallel workspace & bidirectional links, MarginNote Card Box & grouping |
| Citation graph & field radar | Synthesize → Graph / Radar | Ego-network compact mode + `Graph | List` toggle + scope chips | Full analytical canvas with brushing into library list, 1-hop expansion, linkage direction control | Ethereal Style graph↔item focus, MarginNote 4-mode linkage, ReadCube filters |
| LaTeX workbench | Write → LaTeX object tabs | Citation picker, outline, diagnostics + Expand full width | Editor + PDF preview + Paper Library citation drawer; drag/drop `\cite{}`; project `.bib` sync | Paperpile BibTeX/LaTeX copy shortcuts, Citavi LaTeX Assistant & auto BibTeX export |
| Slides | Write → Slides object tabs | Slide card outline + compact preview + inline bullet edit | Outline rail + canvas + notes/citations rail; Board/Matrix→Slides recipes; full-screen present | Paperpile journal-club Markdown prompt recipe, PDF Expert full-screen chrome hiding |
| Metadata, citations & library hygiene | Library inspector + smart hygiene filters | Stacked inspector or swap-detail edit, live citation header, batch bottom bar | Inline autosave, PDF proofing preview, master/field duplicate merge, dry-run filename/attachment rules | Zotero duplicate merge & Quick Copy, Paperpile PDF Set-as and duplicate checks, Attanger safe previews/Undo |
| Automation workflows | Settings → Workflows + per-context menu opt-in | Simple rule cards with preset toggles and run log | Event-condition-action builder, dry run on 5 items, shortcut recorder, Undo batch | Actions & Tags event model, Attanger mode-aware commands & summary settings |

### Rollout sequence (high impact first)

1. **P0 — Shell, state integrity and navigation (no feature removed)**:
   - Container-query breakpoints, narrow Stacked/swap layout and reader bottom context dock.
   - Four task workbenches + open object tabs + searchable overflow switcher so all 9+ feature areas remain discoverable.
   - `Ctrl/Cmd+K` command palette capturing target IDs, context-scoped shortcut map and searchable `?` overlay.
   - Explicit Read / Locked-annotate / AI-lens state; Move To / Copy To menu equivalents and stable checkbox selection.
   - Collapsible bottom background-task dock and Undo toast/history.
2. **P0 — Reader and metadata core UX**:
   - Left reader drawer (Outline search, Thumbnails, filtered Annotations) with non-switching behavior on highlight click.
   - Hover reference/figure preview and Open link in right split; context-menu citation/DOI/LaTeX/BibTeX quick copy.
   - Persistent header + inline autosave metadata fields, optional-field pinning and inline citation preview; nonmodal Duplicate master/field merge and Not-a-duplicate dismissal.
3. **P1 — AI, translation and vocabulary cohesion**:
   - Scope chips, editable prompt-chip recipes, Brief/Standard/Deep Dive, citation chips with page-rectangle verification, artifact cards opening side panels, `Continue in DSH chat` bridge.
   - AI Main Points with optional user-committed Highlight/Underline (PDF Expert pattern).
   - Selection Translate capsule + pinned Translate tab (concat, separator reset, cross-page multi-span chips), dictionary audio and Vocab card deck with source context.
4. **P1 — Cross-feature knowledge surfaces**:
   - Evidence Matrix with provenance/verification cell popovers, sample-first AI column runs and narrow transposed card mode; clear separation of file Datasets vs extracted tables.
   - Canvas excerpt Inbox, bidirectional PDF links, auto-grouping; Graph/Radar linkage switch and shared paper scope; board/notes/matrix → Slides and LaTeX citation flows.
5. **P2 — Declarative automation and personalization**:
   - Safe event-driven Workflow recipes with context-menu opt-in, shortcut conflict detection, live filename/path previews, dry-run on small sample and Undo run log.
   - Named view/column presets, compact/comfortable density, custom field type presets and per-tier panel-state memory.