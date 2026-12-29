Research complete. No files were modified. Paths below are relative to `E:\dev` unless absolute or an external GitHub URL.

# Grounding Report: Native DSH UI Patterns vs. Paper Library

## 0. Executive summary — what DSH itself does and where Paper Library diverges

DSH's own philosophy is consistent across official packages and mature plugins:

1. **One right-sidebar docking surface, native React tab bodies, minimal host chrome.** `sidebarRight` has **no panel-level header row**; a 38px dockkit tab strip carries chips + add/split/fullscreen/collapse, and each tab body owns its own single 38px in-body header rule aligned with the conversation header's bottom seam. Paper Library currently registers **6 tab types (5 guide capsules + 1 paper resource type)** and renders an `<iframe src="/api/paper-library/...">` inside every body, so the host strip sits on top of a full second web app with its own navigation, scrollbars, and chrome (`github/mappedinfo/dsh-paper-library/src/client/index.mjs:80-160`, `:282-336`).
2. **Native React slot components can still wrap an iframe for the document canvas only.** Official `BrowserBody` uses native React toolbars/buttons/address input and only mounts the browser viewport inside the content box (`deepseek-harness/packages/client/ui-sidebar-browser/src/client/view/BrowserBody.tsx:55-140`). Paper Library's opposite split — iframe owns the whole body — is why it needs custom bridges for theme, settings, model, navigation, chat, and `return-to-dsh` (`src/client/index.mjs:100-136`).
3. **The mature literature plugins on DSH (`Vncntvx/dsh-zotero`, `peijiping/dsh-plugin-zotero`) use native React right-sidebar tabs and `dsh-resource://` item addresses**, and hand off to DSH's composer via standard props (`inputActions`) or `SessionInput`, not a second chat panel inside an iframe.
4. **There is a user-rebindable hotkey registry (`ctx.shortcuts`), but no built-in command-palette service.** `Mod+/` opens a **keyboard-shortcut reference dialog** (`ui-shortcuts`), not a runnable command palette. Native "command palette" behavior for Paper Library is best achieved with `ctx.commandUi.register` (`popupSelect` searchable picker or `action`) plus `ctx.shortcuts.register` global hotkeys.
5. **`ctx.inputTriggers` supports only `'/'` and `'@'` as trigger characters.** A literal `@论文` trigger char is impossible; an `@` source with Chinese label/group or query prefix (like Zotero's `@paper:...`) or a `/` `commandUi` source with ASCII token + Chinese `label` is the native way. Literal `commandUi` names are expected to be ASCII (`/^[a-z][a-z0-9_-]*$/` for host commands).
6. **Paper Library's custom `paper-chat.js` duplicates DSH's native conversation UI.** DSH's own `ui-sidechat` and `ui-subagent` embed the real conversation in a right-sidebar tab via `conversation.content` (`variant: 'embedded'`) + `SessionProvider`, and push text back to the main composer with `inputActions.insertQuote` / `uiWorkspace.openSession`. Paper Library's reader chat (`web/index.html:206-217`) re-implements messages, model label, textarea, send, and draft insertion in DOM code.

---

## 1. Right-sidebar surfaces, anatomy, layout & native tab examples

### 1.1 Host-owned chrome (do not redraw or duplicate this inside tabs)

Sources: `deepseek-harness/packages/client/ui-sidebar-right/README.md` (especially lines 36–63, 85–142), `src/client/shell/SidebarRight.tsx:263-370`.

- **No panel header row.** The tab strip is the whole top edge of the panel (`README.md:52`).
- **Strip geometry and order:** one **38px outer row** (28px content band + 10px top space, `dockkit/src/client/components/dockkit.module.css:233-258`; outer height confirmed by `TextPreview.module.css:73` + `FilesBody.module.css:145-157` comments putting combined header rule at 76px). Left-to-right:
  1. Tab capsules with close buttons (chips shrink/scroll with 24px edge fade, never controls).
  2. `+` add control (only when pane has no guide tab; opens `guide` in that pane).
  3. Split control (host allows **at most 2 horizontal panes**, ratios clamped to 20%–80%; disabled with a focusable reason tooltip when blocked by width/budget).
  4. In the top-right pane: fullscreen/push switch + collapse icon button (`SidebarRight.tsx:263-295`).
- **Presentations:** `push` (default; takes a track and conversation makes room), `fullscreen` (covers viewport; same content tree so switching never remounts tabs), floating windows (drag tab outside or `ctx.sidebarRight.float`), automatic fullscreen below **768px** viewport (`ui-sidebar-right/README.md:38-50`, `SidebarRight.tsx:48-50`).
- **Surface background:** panel uses the conversation's ground color and content font sizes — *"a column of the page, not a card over it"* (`README.md:61`). `.tabBody` is a flex column with `height:100%; overflow:hidden` and **zero padding** (`SidebarRight.module.css:217-224`). Your tab body must fill the pane and own its own inset; the iframe currently sets `minHeight: 480px` (`src/client/index.mjs:158`), which can overflow narrow/short floating panes inside an `overflow:hidden` host body.
- **Persistence:** layout, tab identities, selection, split ratios, float rects, and presentation persist per Session in `localStorage` under `dsh.sidebar-right.v1.<sessionId>` (`README.md:78`). **`params` are NOT persisted in layout state.** On reload or Session switch, `tab.navigation.params` is `undefined`; content must be recoverable from `tab.contentId` / `tab.navigation.address` (or your own keyed storage). This is explicitly called out by both official `ui-schedule` (`README.md` details: "Sidebar layout records omit opener parameters") and `peijiping/dsh-plugin-zotero` (`index.ts` title-seat comment). Paper Library's `paperTabId` is encoded in the address (`src/client/paper-tabs.mjs:1-14`), which is good, but its guide/page tabs pass `{ paper }` in `params` (`src/client/index.mjs:455-461`), which vanishes on reload.
- **Background Sessions & retention:** `keepMounted: true` keeps bodies mounted across tab/Session switches (`SidebarRight.tsx:179-181`, `ui-sidebar-right/README.md:125`). Paper Library sets `keepMounted: true` on 5 of its 6 types (all except LaTeX, `src/client/index.mjs:314-320`), so switching among 5 heavyweight full-app iframes keeps multiple live apps + postMessage bridges alive per Session. `openMode: 'background-lazy' | 'background-eager'` and `tab.visible` / `tab.signal` are the native lifetime tools (`README.md:101,123-125`).

### 1.2 In-body tab anatomy conventions (native React examples)

Every built-in tab type is a **native React component registered in `sidebar.right.pane.tab`**, never an iframe for the page chrome:

| Tab type | Registration & body pattern | Header / chrome anatomy | Loading / empty / error pattern |
|---|---|---|---|
| **Files page** (`ui-sidebar-files`) | `sidebarRightTabs.register` (`kind:'files'`, `guide` card with `commandId` and artwork, `id` on entry) + keyed `sidebar.right.pane.tab` (`src/client/definition.tsx:21-36`) | One 38px `height` header: `PathLabel` (subdued dirs, trailing fade) + 28px icon `tool` buttons (reload, search toggle) + session-scoped `sidebar.right.tab.files.actions` slot; collapsible 42px search bar below header (`FilesBody.tsx:78-135`, `FilesBody.module.css:148-158`). `bindCommands({ refresh })` wires host refresh shortcut (`FilesBody.tsx:55-58`). | No-workspace single muted status line (`FilesBody.tsx:74-78`); search keeps old results drawn while `busy` and offers Retry on error (`ui-sidebar-files/README.md` Search section). |
| **Document preview** (`ui-sidebar-documentpreview`) | `kind:'text'`, `patterns:['dsh-resource://file/**']`, `priority:'fallback'` so specific extensions override it | `PreviewFrame`: 38px header `height` (`box-sizing:border-box`, `padding:0 6px 0 16px`, `0.5px solid var(--dsw-alias-border-l3)` bottom rule) with `PathLabel` + renderer dropdown (only if >1 renderer) + wrap toggle + `sidebar.right.tab.document.actions` handoff slot + navigator toggle (`PreviewFrame.tsx:55-71`, `TextPreview.module.css:67-76`). PDF zoom is a **floating control that hides on rest**, appearing in bottom 72px hover band or focus/menu/gesture (`README.md` "How it reads"). | Centered **28px `StateDot`** with localized status text ("Rendering document...") for initial load/conversion; full failure state with file icon + explanation + **Retry**; page-level warnings inline; PDF pages use skeleton placeholders and lazy `client.pdf.js` chunk loading (`README.md` "How it reads"). |
| **Browser** (`ui-sidebar-browser`) | `multiple: true` so each browser tab is an independent instance (`definition.tsx:17-32`); `SidebarRightTabParamsMap` typing (`index.ts` type merge) | Native `<form className={toolbar}>`: back/forward/reload icon buttons + URL address `<input>` + open-external + sandbox toggle + warning banner below (`BrowserBody.tsx:95-138`). Only the page viewport is mounted/embedded below. | Restore card with title, URL, and primary `Button size="sm"`; inline `role="status"` / `role="alert"` error bars; loading placeholder inside content (`BrowserBody.tsx:121-140`). |
| **Terminal** (`ui-sidebar-terminal`) | `multiple: true`, close handler via `ctx.sidebarRight.registerCloseHandler`, live title via `sidebar.right.pane.tab.title`, lazy `client.terminal.js` chunk (`ui-sidebar-terminal/README.md` "Use this package" & internals) | No redundant body header: shell picker is a guide card split button with Menu beside title; exited/lost terminal offers inline recovery card. | Disconnected preserves screen + Reconnect; exited shell stays visible with exit code + **New terminal** (replaces in place via `replaceTab`). |
| **Side conversation / Subagent chat** (`client-ui-sidechat`, `ui-subagent`) | Resource provider (`ctx.resources.register`) + `sidebarRightTabs` with `patterns:['dsh-resource://...']` + `registerCloseHandler` + live title | Renders **native `conversation.content` Factory** in `{ variant: 'embedded', phase: 'active', hero: false }` with `SessionProvider` (`client-ui-sidechat/src/client/views.tsx:101-104`, `ui-subagent/src/client/sidebar-chat/index.tsx:261-280`) — real DSH composer, model picker, tool cards, approvals. | Embedded loading/unavailable message in place; auto-archive unused drafts via close handler. |
| **Timeline** (enabled in your profile) | Official `dsh-timeline` bundle in `.dsh-home/profiles/web/package.json:18`; native `sidebarRightTabs.register` at `deepseek-harness/packages/experimental/timeline/src/client/index.ts:167` | Native React timeline tab body. | Native store/hook states. |

**Key implication for Paper Library:**
- Paper reader + side panes belong in `sidebar.right.pane.tab` (and your `dsh-resource://paper-library/paper/<id>` resource address scheme in `src/client/paper-tabs.mjs` is already the right DSH idiom — mature Zotero plugins do the exact same thing).
- Inside a native tab body, follow the **38px strip + 38px body header = 76px seam alignment** convention (`FilesBody.module.css:145-157`, `TextPreview.module.css:67-76`).
- PDF preview does not need to live only inside your full-app iframe: you can either render PDF.js directly in a native React body (as `Vncntvx/dsh-zotero` does with lazy `mountPdf` chunk loading, below) or contribute a native renderer via `ctx.documentPreviews.register` (declared by `ui-sidebar-documentpreview`, `README.md` line ~35) or add Paper Library actions to every native file preview via `sidebar.right.tab.document.actions` and `sidebar.right.tab.document.unpreviewable` slots (`ui-sidebar-documentpreview/README.md` "What it registers"; `Vncntvx` registers both at `src/client/index.ts:1428-1455`).

### 1.3 Tab registry and `ctx.sidebarRight` exact public surface

From `deepseek-harness/packages/client/ui-sidebar-right/src/client/contract/slots.ts` and `service.ts` (line numbers verified):

**Tab definition** (`ctx.sidebarRightTabs.register({...})`, returns disposer — wrap in `ctx.effect`):
- `id` (implementation identity, also the `key` for `sidebar.right.pane.tab` and `sidebar.right.pane.tab.title`), `kind` (page kind or resource kind), `patterns` (globs on `dsh-resource://` URIs; if pattern has no `:`, matches URI path tail like `*.md`), `canOpen(address)`, `priority: 'extension' | 'builtin' | 'fallback'` (default `'extension'`; extension beats builtin beats fallback, then longer pattern wins), `multiple: true` (independent instances; Paper Library uses this on Slides), `keepMounted: true`, `title(address)`.
- `guide?: SidebarRightGuideEntry[]` (`tab-registry.ts:42-62`):
  - **`id: string` is a required stable entry identity** (`tab-registry.ts:45-46`). **Paper Library omits `id` on all 5 guide entries** (`src/client/index.mjs:288,312,319,328,336`). Because each is on a separate single-entry registration, the per-type duplicate check (`tab-registry.ts:236`) happens not to throw and `GuideBody` keys by `[providerId, entry.id]` (`GuideBody.tsx:139`), but pin/card identities are derived as `` `${kind}:${id}` `` (`guide-pins.ts:16`) and typing/reload contracts expect `id`. Add an explicit `id` to each.
  - `commandId` links the guide card to a `ctx.shortcuts` command so the card displays its **effective unboxed shortcut on the right** (`tab-registry.ts:43-44`; `ui-sidebar-right/README.md:57,134`). Paper Library currently registers **zero shortcuts**, so its guide cards have no shortcut affordances.

**Extension seats beyond body & title** (`contract/slots.ts:25-90`):
- `sidebar.right.pane.tab.title` (keyed by definition `id`): live title; remember fallback title by address because `params` are not persisted (`README.md:169`).
- `sidebar.right.tab.menu.item` (list, session scope): appends items to a tab chip's context menu after the kit's items. Owner props `{ tab, dismiss }`; **action handlers MUST call `dismiss()`** (`slots.ts:208-219`). Tab context menu also includes kit layout/close actions and supports middle-click close (`README.md:74,149`). Great place for "Open in new pane", "Open in main window", "Pin / Reload", "Close paper" per paper tab instead of custom in-page menus.
- `sidebar.right.tab.guide.entry` (keyed by definition `id`): custom guide card renderer (e.g. split button with shell/model menu, like Terminal's guide card).
- `sidebar.right.tab.guide.actions` (list, root scope): rows in the guide's **More tools** overflow menu; unpin/pin support for cards (`README.md:136`). Note: unpinned guide cards hide only from the guide, not from the tab type.

**Controller methods on `ctx.sidebarRight`** (`service.ts:159-333` for interfaces, `:453-1025` implementation):
- `openTab(kind, { params, paneId, preferNewPane, replaceTab, revealIfOpened, openMode, })` — `preferNewPane` splits only if pane is docked, non-background, budget (<2 panes) and width allow, otherwise falls back to target pane (`service.ts:630-640`).
- `openResource(address, { kind?, params?, destination?: 'sidebar' | 'float', ...placement })` — requires `dsh-resource://` address; throws if unclaimed (`service.ts:573-585`). `destination` overrides all placement fields, never replaces/closes another tab, and moves an existing copy between sidebar and float preserving body state (`README.md:114`).
- `openContent(kind, content, { key?, destination? })` — **transient typed content** delivered as `navigation.params`; stays mounted across Session switches, closes on reload; reusing `key` updates/moves the same tab (`service.ts:266-268`, `README.md:99`). Ideal for "reference snapshot preview" or a temporary paper summary float instead of building a custom modal/dock inspector.
- `close(tabId)`, `hide(tabId)` (closes float or collapses docked column — used by Paper Library's return-to-DSH bridge), `active()`, `isExpanded()`, `toggleExpanded()`, `isFullscreen()`, `enterFullscreen()`, `exitFullscreen()` (use `enterFullscreen()` for a focused reading/writing mode instead of an iframe's own fullscreen button), `focus(tabId, { reveal })`, `split(paneId?)`, `float(tabId, rect?)`, `dock(paneId)`.
- Non-`ISidebarRight` conveniences on the concrete controller exist (`openTabIn(sessionId, kind, opts)`, `closeIn`, `commandTarget(el)`, `openTabFromTarget(kind, target)` — used by official browser/file shortcuts), but `openTabIn`/`commandTarget` are typed on the concrete class (`service.ts:498,807,825`); `commandTarget` accepts an iframe element and resolves its pane (`service.ts:795-800`).
- Throws `'sidebarRight: no session surface is mounted'` when called with no Session on screen (`service.ts:1015-1024`). Right-sidebar surfaces **cannot open on the hero/new-session screen before a Session exists** (`README.md:165`). For session-less entry points (hero screen or left rail), use a global `main` panel.

### 1.4 When to use a global `main` panel + left rail entry vs. right-sidebar tabs

Official frame slots (`deepseek-harness/packages/client/ui-layout/src/client/index.ts:72,104`; service `service.ts:23-31`):
- `main` (keyed, root scope): central full-page panel, selected with **`ctx.layout.selectPanel(panelId)`**; `selectPanel(null)` returns main column to Conversation (`service.ts:24-31`). Does **not** change selected Session, and replacing main means conversation is temporarily hidden (`ui-plugin-dock` explicitly cites this tradeoff, see §4).
- `sidebar.panellist` (list, root scope) in `ui-sidebar` (`contract/slots.ts:53`): adds a navigation row + icon in the left sidebar; same `id` must match the `main` slot key (`ui-sidebar/README.md:42`). Rows are 32px high expanded (36px controls on collapsed rail), support `sidebar.panellist.trailing` non-interactive count badges, and `sidebar.panellist.actions` provides a **More** overflow menu with pin/unpin (`ui-sidebar/README.md:44-46`).
- Concrete reference: `ui-plugin-manager` registers both (`src/client/index.ts:184` for `main` key, `:240-246` for `sidebar.panellist`).

**Recommendation for Paper Library's 6 surfaces:**
- **Keep in right sidebar (side-by-side with chat):** Library browser/index, individual paper reader (resource kind), and optionally Whiteboard. Consolidate multiple reader tabs via `dsh-resource://paper-library/paper/<id>` with `title(address)` resolved from a title cache rather than generic `'文献库'` (`src/client/index.mjs:294` currently gives every individual paper tab the exact same static title `'文献库'` until bridge updates it — a tab strip with 3 papers open shows identical labels at open/restore time). Use `params: { paperId, page, annotationId }` for transient jumps and `openResource(address, { replaceTab })` for preview-style drill-down like Files does.
- **Reduce guide clutter:** 5 Paper Library guide capsules out of ~7–8 total entries push every entry's `description` out of the guide (`README.md:142` — descriptions drop when >4 entries!). Either keep 1–2 guide entries (`文献库`, `画板`) and put LaTeX/Slides/Dictionary inside library navigation or a custom guide card split menu, or move Slides/LaTeX full-authoring workbenches to a `main` panel + `sidebar.panellist` row (with a "Beside chat" action calling `ctx.sidebarRight.openTab('paper-library-slides', { preferNewPane: true })` when desired).
- **Use native guide `replaceTab` pattern:** from guide card, call `tab.actions.openTab(kind, { replaceTab: true })` then `tab.actions.close()` (as official guide does, `README.md:134,142`).

---

## 2. Native primitives, styling tokens, and externalizing them from Paper Library

### 2.1 Shared module availability & build change

DSH's shell seeds `react`, `react/jsx-runtime`, `react-dom`, `@deepseek-ai/dsh-client-ui-primitives`, `ui-dockkit`, `ui-slots`, etc. as `PLATFORM_MODULES` (`deepseek-harness/packages/client/web/src/platform.ts:13-26`). The module loader resolves `<pkg>/client` specifiers to the bare module-table id (`packages/client/modules/src/client/system.ts:236-247`, `resolveModuleId`).

Paper Library's esbuild script already bundles with `format:'cjs'`, wraps in `window.__ModuleLoader__.load`, and sets `external: ['react']` (`github/mappedinfo/dsh-paper-library/scripts/build.mjs:9-20`).

- To use native atoms, add `'@deepseek-ai/dsh-client-ui-primitives/client'` (and `@deepseek-ai/dsh-client-ui-primitives` for safety) to esbuild `external` in `scripts/build.mjs`. `require('@deepseek-ai/dsh-client-ui-primitives/client')` resolves to the shell's shared primitive instance with no bundled React or duplicate component code.
- Use CSS Modules or plain CSS using `--dsw-*` semantic tokens (Paper Library's standalone `web/style.css` stays for the iframe/standalone site, but any React slot components rendered into DSH chrome should use `ui-primitives` + semantic tokens directly).

### 2.2 Exported `ui-primitives/client` components (verified export lines in `src/client/index.ts`)

Exported from `@deepseek-ai/dsh-client-ui-primitives/client` (`index.ts` lines in parentheses):
- `Button` (`:20`): variants `'primary' | 'ghost' | 'outline' | 'toolbar'`, `size: 'md' | 'sm'` (`Button.tsx:9,12-13`). **H28/R8 for `sm`, H36/R12 for `md`** (`docs/ui-radius.md:34`). Paper Library's dock inspector buttons currently use custom inline `boxShadow`/border/R7 style objects (`src/client/index.mjs:15-20, 190-218`) — replace with `<Button size="sm" variant="outline">`.
- `Input` (`:38`): single-line input with optional leading `icon?: ReactNode` — pass `<IconSearchOutlineRegular size={14}/>` for native search fields (`Input.tsx:1-24`). **Caution:** `SearchField` exists in source (`SearchField.tsx:12`) but is **NOT exported** from `ui-primitives/client/index.ts` — do not import it.
- `SegmentedControl` (`:35`, `SegmentedControl.tsx:70`) and `SegmentedTabs` (`:27`, `SegmentedTabs.tsx:52`) — native switcher for compact tab-internal views (e.g. Library views / reader panels) with shared focus ring and radius (`R12` outer / `R8` segments for SegmentedControl; `R16`/`R12` for SegmentedTabs, `docs/ui-radius.md:70`).
- `Menu`, `MenuItemButton` (`:41`), `MenuSurface` (`:42`), `MenuGroup`, `observeStickyMenuGroups` (`:44`) — all dropdown/context/selection menus must use `Menu` or wrap custom content in `MenuSurface` (enforced by ui-theme menu spec, `docs/web-styling.md:27`). Menus use `--dsw-menu-surface-fill` + backdrop blur, outer R16 / item R12 (or R12/R8 compact), hairline border suppressed in favor of elevation shadow.
- `Tooltip` (`:78`): supports `shortcutKeys` (`ui-shortcuts` / `ui-primitives` README) — show effective shortcut from `ctx.shortcuts.catalog` and `aria-keyshortcuts` exactly like `FilesBody.tsx:90-104`.
- `Modal` (`:55`, `Modal.tsx:50-70`): props `{ open, onClose, title, closeLabel, description, children, footer, headless?, tone?, shortcutModal?, backdropBlur? }`. Built-in `useModalLayer` handles top-layer Escape, Tab focus trap, and restores previous focus on close (`ui-primitives/README.md` Use this package). Pass `shortcutModal` so `data-shortcut-modal` is set (`Modal.tsx:65`) for the shortcut service. `closeTopModal(document)`, `isBehindModal`, `modalSelector` also exported (`index.ts:54`).
- `Toast` (`:81`, `Toast.tsx:46-54`): props `{ text, icon?, tone?: 'success', anchor?, holdMs?, actions?: [{ label, prefix?, onClick }], onDone }`. Render into `shell.overlay` (see §5.2).
- `RiskConfirmation` (`:56`) for destructive confirmations, `FailureNotice` / `useRetryNotice` (`:19`) for inline recoverable errors, `StateDot` (`:8`) for loading states (28px centered loader per documentpreview convention).
- `PathLabel` (`:31`) for paper file paths / LaTeX project paths with trailing fade; `Tag`/`Pill`, `Switch`, `Checkbox`, `FileTypeIcon`, `ReferenceIcon`, `ShortcutKeys`.
- `MarkdownText` (`:133`, `markdown/MarkdownText.tsx:184`) and `DetailDocument` (`:131`) — reuse DSH's safe Markdown+TeX rendering instead of shipping/maintaining a separate markdown look inside `paper-chat.js`.
- `SettingsForm`, `SettingsFormModel`, `SettingsValueField`, `SettingsSecretField` (`:91-95`) plus `ctx.configForms` for native schema-driven settings (see §5.3).

### 2.3 Styling rules and tokens to respect (`docs/web-styling.md`, `docs/ui-radius.md`)

- **Colors:** `--dsw-alias-*` semantic tokens only (e.g. `--dsw-alias-bg-base`, `--dsw-alias-label-primary`, `--dsw-alias-label-secondary`, `--dsw-alias-border-l1/l3`, `--dsw-specific-tip`, `--dsw-alias-link`). No hex/`white`/`black`/static palette literals in feature stylesheets (`web-styling.md:20-21`). Pair font sizes with line heights (`--dsh-content-font-size-secondary, 13px` in sidebar pages).
- **Elevation & borders:** elevated surfaces (menus, popovers, modals, floating panels) use `border: 0` + `box-shadow: var(--dsw-elevation-panel)` (or `prominent`/`soft`), never a neutral border plus an elevation shadow (`web-styling.md:26`). Neutral separators/cards use **0.5px** hairline borders (`--dsw-alias-border-l3` etc., `web-styling.md:30`). Modal masks have **no blur** (`--dsw-mask-blur: none`, `web-styling.md:28`).
- **Radii** (`docs/ui-radius.md:25-34`):
  - H20–28 compact controls → `R8` (`--dsw-radius-sm`)
  - H32–40 standard controls/inputs/selects → `R12` (`--dsw-radius-md`)
  - Multiline groups → `R16` (`--dsw-radius-lg`)
  - Independent cards (guide cards, settings cards) → `R20` (`--dsw-radius-xl`)
  - Dialogs / enclosing panels → `R28` (`--dsw-radius-panel`) — reserve R28 for enclosing surfaces, not inner cards.
- **Superellipse / `corner-shape`:** global stylesheet applies `corner-shape: var(--dsw-corner-shape)` (`superellipse(1.5)`) universally (`ui-theme/src/styles/corner-shape.css:16-24`), but `corner-shape` is **not inherited**. For `border-radius: 50%` or `999px` pills, explicitly pair **`corner-shape: round`** (`ui-radius.md:54`).
- **Focus ring:** global `:focus-visible` uses `--dsw-focus-ring-color` and `--dsw-focus-ring-width` (`ui-theme/src/styles/focus.css:10-13`); suppress ring on pointer focus only via `[data-dsh-pointer-focus]` pattern / `focusWithoutRing`, keep keyboard ring. Modals and keyboard shortcut layers intentionally omit container outlines while keeping field focus rings (`ui-shortcuts/README.md`).
- **Hover & touch:** wrap `:hover` rules in `@media (hover: hover)`; use `(pointer: coarse)` for touch sizing and a **16px font floor on coarse-pointer text inputs** (`ui-primitives/README.md`, `web-styling.md:36-48`).
- **Scrollbars:** host applies a **5px** custom `::-webkit-scrollbar` skin with `--dsh-scrollbar-thumb` (`--dsw-alias-scrollbar-bg-l1`), `--dsh-scrollbar-width: 5px`, and `scrollbar-width: thin` on non-WebKit (`ui-theme/src/styles/scrollbar.css:32-90`). **These rules do not cross into Paper Library's iframe document.** Inside `web/style.css`, scroll containers only set `scrollbar-width: thin` (lines 338, 475, 1784, 2123) and get default WebKit scrollbars. Moving chrome to native React slot components (or mirroring those scrollbar vars/5px rules inside the iframe) removes a visible visual mismatch.

### 2.4 React discipline in DSH slots

Official slots expect function components with props from the five framework shares (`PropsRuntime`, `PropsRenderSlots`, `PropsRenderFactories`, `PropsStore`, inject face) and standard hooks (`uiSession.provide`, `ui-slots` rules in `packages/client/AGENTS.md:10-16`). In particular, **`ctx.uiSession.provide` publishes `inputActions`, `useInput`, and `useConversation` as Session standard props for every Session-scoped slot — including `sidebar.right.pane.tab`** (`packages/client/ui-conversation/src/client/apply.ts:307-321`, `contract/slots.ts:458-464`). Paper Library's bodies can read `inputActions` and `useInput` directly from props instead of threading `ctx` down (`LibraryPane` currently receives raw `ctx` via `paneProps`, `src/client/index.mjs:337-343`).

---

## 3. Command palette, hotkeys, slash commands & input triggers

### 3.1 Is there a command palette or hotkey registry?

- **Command palette service: NO.** Searching `packages` for `commandPalette`, `CommandPalette`, `quickOpen`, `QuickOpen` and `palette` (in command contexts) finds no command palette service or built-in palette. `Mod+/` opens **General Settings' "Keyboard shortcuts" reference dialog** — searchable list of commands and bindings, read-only until you click to rebind, **not executable commands** (`deepseek-harness/packages/client/ui-shortcuts/README.md:12-24`).
- **Hotkey registry service: YES — `ctx.shortcuts`** from `@deepseek-ai/dsh-client-shortcuts` (`packages/client/shortcuts/README.md`; interface in `src/client/types.ts:20-32, 83-142`).

Exact interface (`src/client/types.ts`):
```ts
export type ShortcutRegion = 'page' | 'editable' | 'terminal'
export interface ShortcutContext {
  readonly source?: 'keyboard' | 'menu' | 'iframe' | 'webview'
  readonly region: ShortcutRegion
  readonly modal: string | null
  readonly target: Element | null
}
export type ShortcutResolution =
  | { status: 'handled'; run(): void }
  | { status: 'blocked'; reason: string }
  | { status: 'pass' }
export interface ShortcutCommand {
  readonly id: ShortcutCommandId
  readonly label: () => string
  readonly aliases: readonly string[]
  readonly defaults: Readonly<Partial<Record<ShortcutProfile, ShortcutBinding>>>
  readonly regions: readonly ShortcutRegion[]
  readonly modals: readonly string[]
  resolve(context: ShortcutContext): ShortcutResolution
}
// ctx.shortcuts:
register(command: ShortcutCommand): () => void
catalog: ObservableSnapshot<readonly ShortcutCatalogEntry[]> // { id, label, keys, aria, modified, conflicts, issue, ... }
```

How to register (real native example `packages/experimental/client-ui-sidechat/src/client/mount.ts:85-113`):
- Profiles: `'desktop:macos' | 'desktop:windows' | 'desktop:linux' | 'web:macos' | 'web:windows' | 'web:linux'`; binding `{ code: 'KeyL', modifiers: ['primary', 'shift'] }` (`code` is physical key code, `'primary'` expands to Meta on macOS / Ctrl elsewhere).
- **Web default restrictions** (`shortcuts/README.md` Known Limitations): defaults *without* Alt generally must use `Mod+Alt` on Web (exceptions like `Mod+Slash`, `Mod+Comma` etc. are constrained per platform; Linux Web allows only a tiny fixed set such as `Mod+Slash`, `Mod+Shift+Comma`, `Mod+Shift+Period`). E.g. `'web:macos'`/`'web:windows'` `{ code:'KeyL', modifiers:['primary','alt'] }`, or omit a Web default and still show "No shortcut" while user can bind in Settings → Edit shortcuts.
- Wrap in `ctx.effect(() => ctx.shortcuts.register({...}), 'paper-library: shortcut')`. Duplicate ids or overlapping default combinations throw. Disposal removes the command from catalog and settings dialog; user overrides persist for reinstall.
- `resolve(ctx)` is synchronous: capture target synchronously (`ctx.sidebarRight.commandTarget(element)` resolves a pane even from an embedded iframe), return `{ status: 'handled', run: () => ... }` or `{ status: 'blocked', reason: t('noPaper') }` or `{ status: 'pass' }`. Put `commandId` into `guide` entries and `contextMenus` action items (`ui-context-menu/README.md` — context menu actions display live key hints from `commandId`), and into `Tooltip` via `ctx.shortcuts.catalog`.
- For fixed non-editable sequences (like Esc-Esc stop), there is `registerFixed` + `observeFixedInput`, rarely needed for Paper Library.
- Commands appear in General Settings' shortcut reference (`ui-shortcuts`) automatically — this is DSH's native discoverability surface instead of a command palette.

### 3.2 Slash commands via `ctx.commandUi` (native `/papers` + searchable popup)

`ctx.commandUi` is provided by `ui-commands` (mounted in standard Web bundles; `packages/client/commands/README.md`, `packages/client/commands/src/client/index.ts:30-58`). Types in `packages/client/commands/src/types.ts:56-110`:

```ts
ctx.commandUi.register({
  name: 'papers',                 // ASCII: host COMMAND_NAME = /^[a-z][a-z0-9_-]*$/u
                                  // (packages/interaction/commands/src/index.ts:32,180-181)
  label: () => t('command.papers'),        // e.g. '文献检索' — Chinese query matches this label!
  description: () => t('command.papersDesc'),
  icon: LibraryGlyph,
  available: (session) => true,           // per-session capability filter
  ui: { kind: 'popupSelect',              // OR { kind: 'action', run(session) { ... } }
    searchLabels: () => ({ placeholder: '搜索文献标题、作者或 DOI…', empty: '文献库为空', noResults: '没有匹配的文献' }),
    options: async (session, signal) => [ /* SelectOption: { id, label, detail, badge?, group?, active? } */ ],
    onSelect: async (option, session) => { /* open paper reader tab / insert reference */ },
  },
})
```
- **Chinese `/文献` question:** host `COMMAND_NAME` is ASCII-only (`packages/interaction/commands/src/index.ts:32`), and client `commandUi` contributions merge with host catalog (`ui-commands/src/client/service.ts:157-177`). Use an ASCII `name` (`'papers'`, `'wenxian'`) and Chinese `label`. The `/` menu fuzzy-matches **both `name` and `label`** via `TextSearchIndex` (`ui-commands/src/client/service.ts:177` and `AGENTS.md` Search rule), so typing `/文献` in the composer menu **finds `/papers` by its Chinese label**. Also note both `label` and Chinese aliases work in built-in first-party commands.
- `popupSelect` gives you **DSH's native searchable picker overlay inside the composer** (focuses search on desktop, ↑/↓, Enter/Tab accept, Esc/Shift+Tab return to composer, sticky groups via `group: { name, label }`, `detail` subtitle match, optional `confirmation: { title, description, acknowledgeLabel, cancelLabel, confirmLabel }` risk gate per option — `commands/src/types.ts:11-66`, `ui-commands/README.md` "Kinds and decorations").
- Picks do not submit a message; `action` consumes the trigger token and runs a client callback without sending, even with attachments (`types.ts:74-81`). If you return an `insert` or want to insert text into the draft instead, handle that in `onSelect` via `inputActions` / `ctx.conversation.input`.

### 3.3 `inputTriggers` exact API and reference lifecycle

`ctx.inputTriggers.registerSource(source)` (`packages/client/input-trigger/README.md`, types in `src/types.ts`):
- `trigger: '/' | '@'` (`types.ts:143` — **only these two characters exist**). Therefore **`@论文` as a distinct trigger prefix is not supported**; `@` is the trigger char, and everything after `@` before the caret is `req.query`.
- `name: string` — group label, **unique per trigger char**, duplicate throws; `order` (lower sorts higher); `showGroupTitle` (Paper Library's annotation source sets `false`).
- `candidates(session, req): Promise<readonly InputTriggerCandidate[]>` — `req` has `{ query, position: 'leading'|'inline', drilled, quoted?, signal: AbortSignal, refreshAfter?(delayMs) }`. Use `signal` to cancel stale fetches and `request.refreshAfter(ms)` for polling (`README.md` Use this package).
- Candidate shape (`types.ts:158-182`): `{ name, label?, description?, icon?: 'file'|'folder'|'session' | ComponentType<IconProps>, hint?, section?, value?, drill?: true }`. `value` is stable opaque pick payload; stable `value` keeps highlight and scroll across refreshes. `drill: true` enables Tab / trailing chevron to call `onPick` with `action: 'drill'` without closing the menu (directory-style navigation, e.g. Collections → Papers!). `header?(session, req)` returns breadcrumb crumbs `InputTriggerCrumb[]` for drill stacks; crumb picks return to `onPick` with `action:'drill'`.
- `onPick(pick)` returns `PickOutcome` (`types.ts` ~78-88):
  - `{ insert: ReferenceInsert }` where `ReferenceInsert = { source, ref, label, appearance?: 'session'|'file'|'folder'|'browser-tab', clipboardText }` (`types.ts:21-28`) — inserts an atomic inline reference chip.
  - `{ claim: CommandClaim }`, `{ text, continue? }`, `'handled'`, or `undefined`.
- Optional hooks:
  - `matchSpace` / `matchEnter` — Space/Enter adjudication so typed `/token` is never silently sent as a plain prompt (`ui-input-trigger/README.md`).
  - `codec?: ReferenceCodec` — **required** for sources producing `insert`: `{ clipboardText(ref), serialize(ref, signal): Promise<string> }`. `serialize` produces the model-facing text at submit time; failure blocks sending rather than silently downgrading.
  - `openReference?(session, { ref, appearance }) => boolean` — **called when user clicks a chip in the draft to preview it without editing/submitting** (`types.ts` bottom of `InputTriggerSource`; `ui-input-trigger/README.md`). Returns `true` once handled (may kick off async load). Paper Library already implements this (`src/client/annotation-references.mjs:97-101`) by opening its custom dock inspector.
  - `lexicon` + `subscribeLexicon` + `warm` — plain-text token decoration in draft and scope prewarm.
  - `matchClaim` — restore command chip on persisted draft.

**How to do `@论文` / library-wide `@` search natively (proven by Zotero plugins):**
1. Keep an `@` source (`name: 'paper-library:papers'` or Chinese group label `'论文'`, `showGroupTitle: true`) and query-match `req.query` against **library search API** (title/authors/DOI), optionally accepting a prefix like `paper:关键词` exactly as `Vncntvx/dsh-zotero` does (`paper-reference.tsx:90-119` uses `/^paper(?::(.*))?$/iu.exec(query)`, `limit: 12`, returns `{ name: 'paper:'+key, label: item.title, description: creatorSummary, value: ref }`).
2. Return `{ insert: { source, ref, label, clipboardText } }` from `onPick` and provide `codec.serialize` to turn the reference into a citation/evidence excerpt for the model.
3. **Register chip icon and sent-message pill renderers** — Paper Library currently skips these:
   - `conversation.input.reference.icon` (keyed by **source name**, `ui-conversation/src/client/contract/slots.ts:354`) so chips show a book/paper icon instead of generic glyph (`Vncntvx` `paper-reference.tsx:190-199`).
   - `uiConversation.userText.register(rule)` + `conversation.user.text.node` (keyed slot) to render sent `<paper-ref>` or citation tokens as clickable pills that reopen the paper at page/annotation (`Vncntvx` `paper-reference.tsx:39-53, 60-75, 174-188`; `peijiping` `src/client/index.ts:307-326`).
4. Improve Paper Library's existing annotation source: today its `candidates` only filter `recent` (last ~N in-memory annotations from current browser session, `.slice(0, 5)`) and hides its group title (`src/client/annotation-references.mjs:86-91`). After reload `recent` is empty, so `@` annotation search finds nothing. Back it with a host library/annotation search endpoint and keep `openReference` → native preview.

---

## 4. Modals, toasts, context menus, settings surfaces, and navigation/composer handoff

### 4.1 Modal / confirm / toast / notice services — what exists and what doesn't

- **No global `ctx.modal` or `ctx.toast` Cordis service.** Across all `extends Service` classes in `packages/client`, there is no modal/toast service (services are `slots`, `locale`, `sessions`, `conversation`, `uiConversation`, `uiWorkspace`, `uiSession`, `commandUi`, `shortcuts`, `contextMenus`, `resources`, `configForms`, `settingsNavigation`, `documentPreviews`, `fileUpload`, `modelDirectories`, etc.).
- **Dialogs / confirms:** render `<Modal>` from `ui-primitives` in local state (inside a slot body, or in a `shell.overlay` entry for app-level modals that must survive sidebar collapse/tab switches — this is exactly what `ui-sidechat` and `Vncntvx` do: `sidechat/mount.ts:66-80` registers `shell.overlay` with `id: 'sidechat.notice'` and injects dialog state). Use `RiskConfirmation` or `Modal` with Cancel focused first for destructive actions (`ui-schedule/README.md` delete confirmation convention). `Modal` uses `useModalLayer` for Escape/Tab/focus restore; when shortcuts are involved, `Modal`'s `shortcutModal` prop marks `data-shortcut-modal`, and shortcut service modal layers block background commands on Web/Linux (`shortcuts/README.md`).
- **App-wide toast options:**
  1. **`ctx.contextMenus.notify(text, success, action?)`** — built-in shared toast channel on `ui-context-menu` with optional action `{ label, run, failureLabel }` (clicking dismisses toast then runs action; rejection reports `failureLabel`) (`deepseek-harness/packages/client/ui-context-menu/README.md` "Use this package"). Lightest way to show a global toast with an action from non-React code, including iframe message handlers. (Note: contextMenus also uses it for failed action feedback, and `notify` is public on the service.)
  2. **`shell.overlay` + `<Toast>` primitive** — `shell.overlay` is a root-scoped list slot, click-through layer above all columns designed for toast stacks (`ui-layout/src/client/index.ts:104`). Official pattern: store state + `Toast` with `key={toast.seq}` and `onDone` (`ui-schedule/src/client/DeleteToast.tsx:92-116`, `ui-shortcuts/src/client/Reference.tsx:85-91,228-229`). `<Toast>` supports action buttons (`Toast.tsx:46-54`).
- **Composer-routed notice (already used by Paper Library):** `ctx.conversation.input.for(binding.ctx).notify('info' | 'error', text)` (`ui-conversation/src/client/contract/input.ts:138`). Renders a transient notice on that specific session's composer; safe across Session switches. Paper Library uses this for reference errors (`src/client/index.mjs:256-264`).

### 4.2 Context menus (`ctx.contextMenus`)

From `packages/client/ui-context-menu/README.md`:
- `ctx.effect(() => ctx.contextMenus.register({ id, target, order, resolve }))` — contribute items to file/directory/tab/selection menus, or declare a custom target via `ContextMenuTargetMap` merging. `resolve` receives captured `{ kind, value }` + cancellation signal; can return submenu/disabled/icon/commandId items.
- For an ellipsis "..." button inside any native React body: `const { getTriggerProps } = useContextMenu()` (injected via root standard props), or `renderFactorySlot('contextMenu.button', { target, label, size: 'sm' })` — the shared 28px toolbar ellipsis button with tooltip and popup management (`README.md` "Use this package"). Avoid hand-rolled overflow dropdowns.

### 4.3 Settings surfaces (`settings.section`, plugin page config, configForms)

Paper Library already registers `settings.section` (`src/client/settings.mjs:469-477`, `order: 35`) and opens it from the iframe via `ctx.get('settingsNavigation').open({ section: 'paper-library' })` (`src/client/open-settings.mjs`). That matches DSH's public `settingsNavigation` provider (`ui-settings-general/src/client/index.ts:293-295`).

Improvements:
- Add **`settings.section.icon`** (list slot, root scope, `id` must equal section id; default fallback is a generic gear) — declared in `ui-settings/src/client/contract/slots.ts:83`; `peijiping` registers both section + icon together (`src/client/index.ts:421-450`).
- Add **`plugins.bundle.config`** (keyed slot in Plugin Manager, `kind: 'keyed'` declared in `ui-plugin-manager/src/client/index.ts:202`; `key` = package/bundle name) and/or **`plugins.row.config`** so users configuring the plugin from **Plugins → Paper Library → Settings** see the same settings component — standard practice in `dsh-cost-meter` (its `docs/settings-pages.md` explicitly documents sharing one settings component between `settings.section` and `plugins.bundle.config`), `Vncntvx/dsh-zotero` (`index.ts:510-545`), and `dsh-ai4scholar` (`index.ts:158-165`).
- For native Host config namespaces served over RPC, use `ctx.configForms.get(ROW_ID)` + `ctx.configForms.whileServed([ROW_ID], ...)` (`peijiping` `index.ts:417-449`) and `SettingsForm` / `SettingsValueField` from `ui-primitives` instead of custom inline-styled form rows.

### 4.4 Session navigation and composer handoff vs. internal `paper-chat.js`

**Native navigation and input APIs:**
- **`ctx.uiWorkspace`** (`packages/client/ui-workspace/src/client/navigation.ts`):
  - `openSession(target: SessionTarget): void` — select Session and show its Conversation as one UI navigation action (`:47`).
  - `startSession(workspaceId?, { prompt?, whenDraftExists?: 'replace'|'append'|'keep', clearPreviousDraft?, agentPreset? })` — opens (or reuses) a blank conversation and initializes its draft with a prompt without sending (`:98`, `DraftInitializationOptions` in `ui-conversation/src/client/contract/input.ts:172-183`). Official `ui-schedule` uses this exact call for "Create in a session" with `{ prompt, whenDraftExists: 'append' }` (`ui-schedule/src/client/index.ts:198`).
- **`ctx.layout.selectPanel(null)`** — if you opened a global `main` panel and now want the user to look at the conversation, switch main back to Conversation (`ui-layout/src/client/service.ts:31`). (`ui-sidechat` also switches main area back to parent before inserting quote.)
- **Composer draft verbs:**
  - `SessionInput` via `ctx.conversation.input.for(binding.ctx)` (`contract/input.ts:94-138`): `setDraft(text)`, **`addReferences(refs: ReferenceInsert[]): boolean`** (`:112`) and `canInsertReferences()` (`:121`), `insertQuote(text, summary?)`, `insertText`, `addAttachments`, `focus()`, `notify()`, `submit()`, `state` snapshot store, plus `requestDraftInitialization(binding, { prompt, whenDraftExists })` (`:160`).
  - `inputActions` standard prop in any Session slot (`InputActions`, `contract/input.ts:186-214`): `insertQuote`, `captureInsertion()`, `insertText(text, span)` (CAS-guarded so async results don't clobber newer edits), `setDraft`, `submit`, attachment verbs. Note `addReferences` is on `SessionInput`, not on `InputActions` — in a slot component use `inputActions.insertText` or resolve `SessionInput` via `ctx.conversation.input` for chip insertion.
  - Scoped input bail events `'slash/input-insert-reference'` and `'slash/input-insert-text'` (`input-trigger/src/types.ts` Events block) are also public for inserting chips at a span (`peijiping` uses `actx.bail(actx, 'slash/input-insert-reference', { reference, span })` at `src/client/reference.ts:495`).

**Assessment of Paper Library's current bridge and internal chat:**

Current bridge (`src/client/conversation-context.mjs`):
- Already calls `workspace.openSession(sessionId)` (`:343`), retains Session via `ctx.sessions.using` (`:364`), then waits `requestAnimationFrame` to call **`ctx.sidebarRight.openTab('paper-library')`** (`:325`) and appends draft via manual `end` offset math + two sequential `bail` calls (`appendConversationDraft`, `:216-251`).
- **Three concrete UX/code issues here:**
  1. `openTab('paper-library')` switches the right sidebar to the **generic library home tab**, pulling the user away from the paper reader tab they were just reading (or opening library home on top of it). If the intent is "show conversation in main and keep paper visible beside it," use `ctx.sidebarRight.openResource(paperTabAddress(paperId), { ... })` or reveal the *existing* paper reader tab (`revealIfOpened: true`), or do not touch the sidebar if the reader is already visible (`ctx.sidebarRight.openTabs` / `active()` can check).
  2. The `requestAnimationFrame` + `NAVIGATION_TIMEOUT` retry dance (`:336-345`) is brittle; `SessionInput.requestDraftInitialization` or `ctx.conversation.input.for(binding.ctx)` + `input.state.getSnapshot()` are designed to run on retained bindings without waiting for React mount (`contract/input.ts` doc on `requestDraftInitialization`: "An initialization request never waits for a React mount or a remote catalog").
  3. `appendConversationDraft` rejects any `state.phase !== 'plain'` (`:226`), which also rejects `'claimed'` (normal command-chip draft state — valid phases are `'plain' | 'adjudicating' | 'claimed' | 'submitting' | 'sending'`, `contract/input.ts:241`), and its manual two-step text-then-reference CAS can partially apply on race. `addReferences` / `requestDraftInitialization` handle this internally with `canInsertReferences()`.

**`paper-chat.js` (internal paper chat) vs. native DSH conversation:**
- Current internal panel (`web/index.html:206-217`, `web/paper-chat.js`) renders its own transcript (`#paper-chat-messages`), model/status line, 4-row `<textarea>`, preset question buttons, annotation context chips, "放入主输入框" and "主对话 ↗" buttons, plus "实时伴学" (auto-reply on annotation save, `paper-chat.js:483`).
- **What native DSH plugins do instead — two proven patterns:**
  1. **Hand off to the main composer (simplest, zero duplicated chat chrome):** For "discuss paper / ask about selection / ask about annotations," call `uiWorkspace.openSession(paperSessionId)` (or `startSession` with a paper-context prompt) and insert the question + frozen annotation/board reference chips into the native composer via `insertQuote` / `addReferences` / `setDraft`, leaving sending to DSH. This preserves DSH's model selector, reasoning effort, tool calls, MCP, file edits, approval prompts, todo/plan cards, citations, and cost meter (`dsh-cost-meter` tracks main session usage natively!). Note `Vncntvx/dsh-zotero` and `peijiping/dsh-plugin-zotero` do **not** ship a custom chat message loop — they focus on library/reader panes and push citations/quotes into DSH's composer (`peijiping` passes `inputActions` into `ZoteroPane`, `index.ts:325-336`).
  2. **Embed the native DSH conversation inside a right-sidebar tab (when side-by-side chat is essential):** Follow `ui-subagent` (`packages/client/ui-subagent/src/client/sidebar-chat/index.tsx:261-280`) or `ui-sidechat` (`packages/experimental/client-ui-sidechat/src/client/views.tsx:101-104`): render `SessionProvider` bound to the paper Session reference around `renderFactorySlot('conversation.content', { variant: 'embedded', phase: 'active', hero: false, onWorkspaceSelected: ... })`. You get the real DSH transcript and composer in a right tab without a Session header or view switch. Retain the child Session for the tab lifetime via a `ctx.resources.register` provider (`ui-sidechat` `resource.ts` pattern) and add `ctx.sidebarRight.registerCloseHandler` to release/archive unused sessions.
- **When custom `paper-chat.js` still earns its keep:** Only its paper-specific extras are unique — preset research prompts, paper-annotation context selection, and the **"实时伴学" (auto-reply to new annotation)** toggle. Even those can be reduced to a compact native toolbar above an embedded `conversation.content` or a few header/context actions that prefill prompts, rather than maintaining 501 lines of custom chat DOM + styles + sync logic alongside native DSH chat.

---

## 5. Other locally installed plugins

Runtime profile `.dsh-home/profiles/web/package.json`:
- Paper Library is `link:E:/dev/github/mappedinfo/dsh-paper-library`; third-party npm plugin `dsh-cost-meter@^1.9.131` is installed (`node_modules/dsh-cost-meter`).
- Also enabled official plugin bundles in that profile: `@deepseek-ai/dsh-experimental-voice-input-bundle`, `plugin-market-bundle`, `auto-review`, `dsh-client-ui-connectors`, `inspector-profile`, `dsh-timeline` (native right-sidebar tab, §1.2), `experimental-terminal-bundle` (native right-sidebar terminal, §1.2), `badge-skill-bundle`, `session-auto-resume`, `experimental-session-titles-bundle`. These are all built-in package plugins using native slots.
- `.dsh-home/cache` holds only attachment image cache and session-search SQLite — no extra cached plugin store bundles there.

### `dsh-cost-meter` UI design (`E:/dev/.dsh-home/profiles/web/node_modules/dsh-cost-meter`)
Verified by scanning all 24 shipped `lib/client*.js` bundles and reading `package.json` + `docs/settings-pages.md` + `docs/architecture.md`:
- **Zero iframes, React components throughout UI bundles.** No `iframe` creation or shadow DOM anywhere in client bundles.
- **Tiny 1.6 KB loader entry + lazy page chunks:** `lib/client.js` is only 1,660 bytes — it bootstraps after initial Session binding and dynamically loads `client.ui.js` (~255 KB) and on-demand feature chunks (`client.statistics.js`, `client.pricing.js`, `client.plan-accounts.js`, `client.codex.js`, `client.notices.js`, etc.) as needed (`docs/architecture.md` "文件结构" & "数据流": browser code is split into modules and build script enforces host bundle size limits). Compare Paper Library's monolithic esbuild client bundle (`scripts/build.mjs`) — splitting settings/inspector chunks keeps initial DSH load light.
- **Minimal chrome, additive seats only** (slot names found in `lib/client.ui.js` and `client.statistics.js`):
  - `sidebar.footer.action` — left sidebar bottom cost bar/chip (its primary at-a-glance UI).
  - `conversation.session.header.actions` — small icon button in conversation header.
  - `conversation.composer.dock` and `conversation.input.dock` — compact chips/dock cards above/below composer.
  - `settings.section` + `settings.general.item` — settings page entry.
  - `plugins.bundle.config` — registers config into Plugins page for package `'dsh-cost-meter'` with fallback to `settings.section` when older host lacks the slot (`docs/settings-pages.md`).
  - `shell.overlay` — statistics/modal surfaces rendered as overlays when requested rather than permanent layout tracks (`client.statistics.js`).
- Lesson for Paper Library: put a tiny status chip or reference chip in `sidebar.footer.action` / `conversation.composer.dock` only if always-visible, lazy-load heavy views, and reuse one settings component across `settings.section` and `plugins.bundle.config`.

---

## 6. Community DSH plugins verified via GitHub/npm (UI & interaction patterns)

All repos below were verified directly via GitHub API/raw source and npm registry metadata. Sorted roughly by relevance to Paper Library.

| Plugin (repo / npm) | Verified UI architecture & surfaces | Iframe? | Lesson for Paper Library |
|---|---|---|---|
| **`Vncntvx/dsh-zotero`** ([repo](https://github.com/Vncntvx/dsh-zotero), npm `dsh-zotero`, ~111★) | Deeply native **React slot composition**. Library page tab (`LIBRARY_TAB_KIND`) + resource item/library tabs (`sidebar.rightTabs` patterns + `canOpen`, `src/client/index.ts:1109-1146`), plus **native React PDF reader** lazy-loading PDF.js `mountPdf` and `ReaderTab` chunks on demand (`src/client/reader/register.ts:461-482, 525-550`), not a whole-app iframe. Uses `tab.actions.openResource` with `replaceTab` (`ReaderTab.tsx:171`), `sidebar.right.tab.menu.item` (`index.ts:1291`), `conversation.input.left` library launcher button (`:1400`), `sidebar.right.tab.document.actions` & `.unpreviewable` (`:1431`), `conversation.session.panel.section` for Literature Trail (`:822`), `conversation.view` Sources tab (`:880`), `conversation.chat.text-interaction` for selected-text actions (`:781`), `contextMenus.register` + `contextMenu.icon`, `plugins.bundle.config`/`plugins.row.config`/`plugins.detail.section` settings. `@paper:` `@`-trigger paper search + `codec` + `openReference` + history pill + chip icon (`paper-reference.tsx:90-200`). | Only PDF rendering inside native tab | Strongest blueprint for Paper Library: native React library/reader shell, lazy-loaded PDF canvas, resource-address tabs with real titles, reference chips that open previews on click, and composer-native handoff. |
| **`peijiping/dsh-plugin-zotero`** ([repo](https://github.com/peijiping/dsh-plugin-zotero), npm `dsh-plugin-zotero`, ~39★) | Pure React `ZoteroPane` in `sidebar.right.pane.tab` with `keepMounted:true` (`src/client/index.ts:168-182`), per-item resource tabs `dsh-resource://zotero-item/**` (`:187-195`) opened via `sidebarRight.openResource` with `params` for evidence location (`:202-217`). Uses **`inputActions` standard prop** for composer insertion (`:325-336`), programmatic chip insertion via scoped `'slash/input-insert-reference'` bail (`src/client/reference.ts:495`), and an **`@` `inputTriggers` source with empty `candidates`** (`reference.ts:218-223`) solely to own `codec.serialize` for chip expansion. Renders sent-message citation pills via `uiConversation.userText` + `conversation.user.text.node` (`index.ts:307-326`). Settings via `configForms.get` + `whileServed` + `settings.section` + `settings.section.icon` (`:417-450`). | No | Shows how to insert citation chips from library rows without touching DOM textareas, and persist titles independent of `params`. Its `reference.ts` codec-only pattern is neat, but for Paper Library a searchable `@` candidate list is better UX than insertion-only buttons. |
| **`literaf/dsh-ai4scholar`** ([repo](https://github.com/literaf/dsh-ai4scholar), npm `dsh-ai4scholar`, ~56★) | Three-tier surface strategy: (1) **38 headless academic/Zotero tools** + custom command result cards via `conversation.chat.commandview` (`src/client/index.ts:198-202`); (2) **global `main` workbench panel + `sidebar.panellist` left-nav row** (`src/client/Workbench.tsx:1369-1376`, `order: 65`); (3) **right-sidebar Zotero tab** (`sidebarRightTabs` + `sidebar.right.pane.tab` with `keepMounted`, `Workbench.tsx:1384-1405`) + `conversation.session.header.actions` launcher button (`:1416`) + settings in `plugins.bundle.config`, `plugins.row.config`, `settings.section` (`index.ts:158-166`). Composer handoff helper `src/client/assistant-handoff.ts:19-47` explicitly avoids duplicating host model calls/history/receipts/cancellation: it checks `input.state.getSnapshot().phase`, uses `input.requestDraftInitialization` with `whenDraftExists:'append'`, focuses input via microtask, and falls back to clipboard if composer unavailable. | No | Exemplary multi-surface split and `promptConversation` handoff pattern (handles busy phases and never clobbers existing draft — better than Paper Library's span-offset splice). |
| **`STARDUSTLC666/dsh-cite`** ([repo](https://github.com/STARDUSTLC666/dsh-cite), npm `dsh-cite`) | Academic citation workbench with interactive **literature gravity star map** (drag/zoom graph + Zettelkasten index cards). Registers a **global `main` workbench page** (`key: 'dsh-cite.workbench'`) + **left sidebar nav icon** (`sidebar.panellist`, `order: 64`) via its shared UI kit helper ([lib/client.js:133-137](https://github.com/STARDUSTLC666/dsh-cite/blob/master/lib/client.js#L133-L137), [templates/client.js:762](https://github.com/STARDUSTLC666/dsh-cite/blob/master/templates/client.js#L762)) plus `settings.section` and `settings.section.icon` ([templates/client.js:775-778](https://github.com/STARDUSTLC666/dsh-cite/blob/master/templates/client.js#L775-L778)). Respects `--dsh-frame-leading-clearance` for narrow layouts. Also uses `plugins.detail.section` for update footers. | No | Full-screen canvas/graph visualizations (like Paper Library's knowledge graph / field radar) fit a `main` workbench panel with left nav row better than a narrow right tab. |
| **`Bit0620/dsh-reading-inbox`** ([repo](https://github.com/Bit0620/dsh-reading-inbox), npm `dsh-reading-inbox`) | Minimal 59-line client (`src/client.js`): registers **one `sidebar.panellist` row + one `main` keyed panel rendering a single `<iframe>`** ([src/client.js:35-47](https://github.com/Bit0620/dsh-reading-inbox/blob/main/src/client.js#L35-L47)) pointing at its local web app. | Yes — whole app in `main` iframe | Shows how to do an iframe plugin cleanly **if** staying an iframe: mount once in a full-page `main` panel (where a standalone app layout belongs) rather than duplicating tab headers/chrome inside 6 narrow right tabs. No custom inner chat or tab strip needed. |
| **`Sun-0306/dsh-plugin-dock`** ([repo](https://github.com/Sun-0306/dsh-plugin-dock)) | One right-sidebar tab type `dsh-plugin-dock` hosting plugin pages beside the conversation, plus `sidebar.panellist` + `main` hub. Its hub explicitly **switches main back to Conversation and opens the right dock** (`client.js:7-17`, `layout.selectPanel` conversation key). | Mix | Directly articulates the DSH UX rule: tool pages should open **beside** the conversation, not replace the main column and lose chat context. Supports Paper Library keeping reader + workbench in right tabs (or returning to conversation when opening tools). |
| **`0xsline/dsh-spotlight`** ([repo](https://github.com/0xsline/dsh-spotlight)) | Community command palette (`Ctrl/Cmd+K`). Implemented with **vanilla DOM `createElement` + injected `<style>` appended to `document.body`** ([src/spotlight/mount.ts:102,149](https://github.com/0xsline/dsh-spotlight/blob/main/src/spotlight/mount.ts#L102)), own `localStorage` shortcut recorder and **capture-phase `window.addEventListener('keydown', ..., true)`** (`mount.ts:274,280`), and a `/spotlight` `commandUi` action to open it ([src/client/index.ts:33-36](https://github.com/0xsline/dsh-spotlight/blob/main/src/client/index.ts#L33-L36)). | No | If Paper Library ever builds a quick-switcher, prefer `ctx.shortcuts` + `Modal` (or `commandUi` `popupSelect`) over raw body DOM + custom keydown capture, which bypasses DSH's conflict detection and modal gating. |
| **`lispking/dsh-devpanel`** ([repo](https://github.com/lispking/dsh-devpanel)) | Right-sidebar tab type (`sidebarRightTabs.register` + `sidebar.right.pane.tab`, [src/client/index.ts:124-135](https://github.com/lispking/dsh-devpanel/blob/main/src/client/index.ts#L124-L135)) + buttons in **`conversation.session.header.utilities`** that open or toggle the right sidebar (`:105-114`) + terminate dialog docked in `conversation.composer.dock` (header comment line 7). Declares `ui-primitives` in `dsh.client.inject`. | No | Shows how to add a small native entry point in the conversation header to open Paper Library's right tab, removing the need for a left-rail/main-page switch. |
| **`wqty123/dsh-browser`** (npm `dsh-builtin-browser`, [repo](https://github.com/wqty123/dsh-browser), ~232★) | Fork/replacement of official browser tab: `sidebarRightTabs` with `SidebarRightTabParamsMap` typed navigation params (`src/client/index.ts:57,80`), `BrowserTitle` custom chip title, native `BrowserBody` with `ui-primitives` toolbar icons/Buttons. Registers **`ctx.shortcuts` open command** using `ctx.sidebarRight.commandTarget(element)` and `ctx.sidebarRight.openTabFromTarget('browser', target)` (`:183-200`), guards against duplicate registration when official browser is enabled (`:97`). Includes a **selection → floating bar → composer reference capsule** module (`src/client/reference/`). Uses iframe on Web, Electron native view on Desktop (`:21-24`). | Page viewport only | Ideal reference for Paper Library's reader tab toolbar, typed params, pane-aware shortcut commands, and paper-text selection → floating quote/reference bar into DSH composer. |
| **`drscrewdriver/dsh-paste-dock`** ([repo](https://github.com/drscrewdriver/dsh-paste-dock)) | Large paste → saved `.txt` file + reference chip. Cards above composer are registered in **`conversation.input.dock`** ([src/client/dock.ts:359](https://github.com/drscrewdriver/dsh-paste-dock/blob/main/src/client/dock.ts#L359)) and are a **pure projection of the reference occurrences currently in the draft** (`dock.ts:177-200`); removing the chip removes the card. Uses `input.notify('error', ...)` when draft changed (`dock.ts:88`) and integrates optional `betterSidebar` via `ctx.inject` (`index.ts:51`). | No | Direct critique of Paper Library's `AnnotationReferenceInspector` (`src/client/index.mjs:177-230`), which maintains separate `preview` state and stays open until manually closed with "收起" or local "查看引用" buttons. Deriving dock cards from `input.occurrences` (chips actually in draft) eliminates stale cards and duplicate "preview" buttons. |
| **`omdsh-dev/dsh-genui`** ([repo](https://github.com/omdsh-dev/dsh-genui), ~1.2k★) & **`lhuans/dsh-genui`** | Generative UI rendered **inline in assistant replies** (fences / assistant node renderers): charts, forms, plots, quizzes, mermaid, 3D, with user actions sent back to the model (`GenuiBlock.tsx`, `lhuans` `src/client/GenuiAssistantNodeView.tsx`). Uses `ui-primitives` and chat/markdown slots. | No | Rich visual output produced by the model belongs in chat node/fence renderers (`conversation.chat.*` / `uiConversation.events`), not right-sidebar tabs or floating iframes. |
| **`Fei2411/deep-view`** (npm `deep-view`, [repo](https://github.com/Fei2411/deep-view)) | Declarative JSON `show_view` tool; client registers **`uiConversation.events.register(viewsDefinition)` + `conversation.chat.turnTail`** (`src/client/index.js:89-95`) and a custom reply node renderer (`:7-9`), reusing `ui-primitives` `MarkdownText` (`:4`). Interactive form answers flow back to conversation. | No | Pattern for Paper Library's literature tables, comparison matrices, and citation cards: render structured tool results natively as chat turn-tail cards with "Open paper in sidebar" buttons calling `ctx.sidebarRight.openResource(...)`. |
| **`omdsh-dev/DSH-better-sidebar`** ([repo](https://github.com/omdsh-dev/DSH-better-sidebar), ~5.6k★) | Replaces/extends right sidebar as a customizable workbench with Git review, diff panes, file viewers (`src/client/builtins/viewers.tsx`), and exposes a `betterSidebar` client service consumed by other plugins (`dsh-paste-dock` calls `ctx.inject(['betterSidebar'], ...)`). Supports third-party custom tabs/viewers. | Uses iframe for specific viewers | Worth knowing as an ecosystem alternative sidebar host, but official `sidebarRightTabs` + `sidebar.right.pane.tab` is the stable first-party API (and `ui-sidebar-right` is already what Paper Library targets). |
| **`1m01m0/dsh-chat-skin`** ([repo](https://github.com/1m01m0/dsh-chat-skin), ~5★) | Pure browser theme/skin plugin: `inject: ['slots','locale',...]`, `ctx.slots.register` + native settings card (`settings.section` / config slots), zero model surface, zero iframes. | No | Example of clean minimal browser-only `dsh.client` packaging and native settings-card-only configuration. |

Also of note from npm/GitHub search: there are multiple Zotero plugins — `Vncntvx/dsh-zotero` (richest native UI), `peijiping/dsh-plugin-zotero` (native React pane + `@` chips), and `kuangdang123/dsh-zotero` (bundle manifest has **no `dsh.client` browser half** — pure agent-tool/library backend, `package.json` verified via GitHub API). This confirms a well-established DSH split: **headless tools for the model + native React panes/cards/chips for humans**, without rebuilding a full web app inside an iframe.

---

## 7. Concrete, prioritized UI & interaction recommendations for Paper Library

Grounded in the evidence above, in rough order of impact/effort:

1. **Decouple tab chrome from the iframe and reduce tab-type proliferation.**
   - Give each `guide` entry a stable `id` and link `commandId` once shortcuts exist (`src/client/index.mjs:288,312,319,328,336` currently omit `id`).
   - Fix paper tab titles: register `title(address)` to look up paper title from address id (`src/client/paper-tabs.mjs` already encodes id) so tabs don't all read `'文献库'`, and pass paper identity in the address rather than only `params` (which aren't persisted on reload).
   - Consider consolidating `language` (词典/百科) and `latex`/`slides` entry points: either 1–2 guide cards + in-library navigation, or `main` + `sidebar.panellist` for full-page workbenches with "Open beside chat" calling `openTab(..., { preferNewPane: true })`. Remove `minHeight: '480px'` on tab iframes (`src/client/index.mjs:158`) so floating/split panes don't clip.
   - Add `sidebar.right.tab.menu.item` contributions for per-tab actions (Reload reader, Open fullscreen via `sidebarRight.enterFullscreen()`, Float/Open beside) that call `dismiss()`.

2. **Use `ui-primitives` in all DSH slot surfaces (dock cards, titles, reference inspectors, settings, context buttons).**
   - Externalize `@deepseek-ai/dsh-client-ui-primitives/client` in `scripts/build.mjs` (loader strips `/client` to baseline module id).
   - Replace inline-styled `<button>`s and R7 custom cards in `AnnotationReferenceInspector`/`BoardReferenceInspector` (`src/client/index.mjs:190-238`) with `Button size="sm"`, `Tag`, `SegmentedTabs`/`Input` where applicable, and native `<Toast>` in `shell.overlay` (or `ctx.contextMenus.notify(text, success, action)`) for feedback.
   - **Derive dock cards from `input.occurrences` (draft chips)** like `dsh-paste-dock`, instead of persistent independent `preview` panels. Keep the snapshot preview inside a collapsible card or open it on chip click (`openReference` already exists) or in a floating sidebar tab via `sidebarRight.openContent(..., { key, destination: 'float' })`.
   - Add `conversation.input.reference.icon` for annotation/board/paper sources and `settings.section.icon` for your settings page.

3. **Upgrade `@` and `/` discovery to full-library native search.**
   - Back `@` sources with real Host search over papers, annotations, and boards (not just in-memory `recent.slice(0,5)`). Use `section` groupings (papers vs annotations vs boards) and `icon` components on candidates.
   - Register `ctx.commandUi.register` for `/papers` (`name: 'papers'`, `label: () => '文献检索'` so typing `/文献` finds it via label match) with **`kind: 'popupSelect'`** for a native searchable paper picker inside the composer; `onSelect` can open the reader tab (`sidebarRight.openResource(paperTabAddress(id))`) or insert a paper reference chip (`addReferences` / `SessionInput`). Optionally `kind: 'action'` for `/paper-open` toggling the library tab.

4. **Register global hotkeys with `ctx.shortcuts` instead of custom key handlers.**
   - Examples: toggle Paper Library sidebar tab, focus/open paper search, open current paper reader, insert selection as quote. Define platform defaults (respect Web `Mod+Alt` rules), `regions: ['page', 'editable', 'terminal']` where safe (be careful with `editable` if bare keys; modifiers fine), `modals: []`, and `resolve` using `ctx.sidebarRight.commandTarget(element)` → `{ status:'handled', run }` or `{ status:'blocked', reason }`. Show bindings in `Tooltip` (`shortcutKeys`) and guide cards (`commandId`). Do not build a `window.keydown` palette like `dsh-spotlight` unless necessary.

5. **Simplify paper chat to native composer handoff or embedded `conversation.content`.**
   - For most reader actions ("引用提问", "批注追问", "解释选段"), use `uiWorkspace.openSession(sessionId)` + `input.requestDraftInitialization` / `SessionInput.addReferences` / `inputActions.insertQuote` (adopt `dsh-ai4scholar`'s `promptConversation` pattern with phase guard + fallback) and keep the paper reader tab revealed via `openResource` rather than `openTab('paper-library')`.
   - If side-by-side conversation is important, prototype rendering native DSH chat via `SessionProvider` + `renderFactorySlot('conversation.content', { variant: 'embedded', phase: 'active', hero: false, ... })` in a right tab (like `ui-sidechat`/`ui-subagent`) and retain only paper-specific context chips/preset prompts above it. Retire duplicate message/textarea/model-status DOM in `paper-chat.js` over time.
   - Keep context menus native via `ctx.contextMenus` (e.g. "Send citation to chat", "Open in Paper Library" on workspace PDF files — `dsh-zotero` already demonstrates file context menu contributions).

6. **Align inner iframe styling with host tokens where iframe remains (PDF/board canvas).**
   - Even if the PDF canvas/board stays an iframe (reasonable — PDF.js annotation layer and canvas ink tools are complex), move its **top navigation/header bar, search bar, and settings/dialogs** out to native React slot chrome or match the 38px header + 0.5px hairline + `--dsw-*` tokens + 5px scrollbar skin (`scrollbar.css` vars/`::-webkit-scrollbar` rules) so it reads as part of DSH rather than a nested website. Use the host's `ctx.theme.getTheme()` / `theme/change` (Paper Library already bridges theme in `bindThemeContext`) and keep titlebar/seam alignment consistent.