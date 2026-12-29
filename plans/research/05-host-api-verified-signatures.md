# DSH 宿主接口源码实读核实报告（实施签名以此为准）

> 直接从本地 `E:/dev/deepseek-harness` 源码逐行读取核实，纠正早期调研中凭二手转述推断的参数名与形态。实施 `src/client` 宿主接入时必须遵循本文件。

以下全部以本地 `E:\dev\deepseek-harness`（下称 **DSH**，路径写成其相对路径）源码为准；Paper Library 路径写绝对路径。所有行号均来自本次实读源码。

先纠正几个和提问中假设不同的关键事实（后文逐项展开）：

- `shortcuts` descriptor 的 `label` 是 `() => string` 函数，不是字符串；`modifiers` 允许 `'primary'`；`defaults` 无跨平台回退。
- `commandUi.register` 的 descriptor **没有** `aliases`、`hint`、`when`、`availability`，有的是 `available(session): boolean`（必填）和 `icon`。`action.run(session)` 的 `session` 是 `{ sessionId }`（`ClientSessionContext`），不是 binding。
- `inputTriggers` 注册方法叫 `registerSource(src)`；候选标识字段叫 **`name`**（没有 `id`）；`drill` 是 `boolean`；没有 `badge`；`onPick(pick)` 是**单参数同步**函数；`refreshAfter` 挂在 `candidates` 第二参数 `req` 上，是**函数** `req.refreshAfter?.(ms)`，不是字段值；没有 `resolve`/`expand` 钩子。
- `SessionInput`（`conversation.input.for(...)` 的返回值）上**没有** `requestDraftInitialization`（它在 `ctx.conversation.input` 上、收 `(binding, options)`、同步返回字符串联合类型），类型上也**没有** `insertText`；`occurrences`/`phase` 在 `input.state` 快照里。
- 右键菜单没有 `when`/`onSelect`/`region`/`surface` 字段，也没有内置 `'message'` target kind；`notify` 的 `action` 必须带 `failureLabel` 且返回 `void`。`useContextMenu` 是 **slot props 注入的函数**，不是从某个包 import 的 hook；`contextMenu.button` 是 **factory slot**，通过 `renderFactorySlot` 调。
- Paper Library esbuild 目前 `external` 只有 `['react']`；`react`、`react/jsx-runtime` 和 `@deepseek-ai/dsh-client-ui-primitives/client` 都可以 external（后者会被 loader 归一化到裸包名）。

---

## 1. `ctx.shortcuts`（`packages/client/shortcuts`）

### 1.1 Descriptor 与 `ShortcutBinding` 逐字定义

`packages/client/shortcuts/src/client/types.ts:6-32`：

```ts
export type ShortcutRegion = 'page' | 'editable' | 'terminal'
export interface ShortcutContext {
  readonly source?: 'keyboard' | 'menu' | 'iframe' | 'webview'
  readonly region: ShortcutRegion
  readonly modal: string | null
  /** Original input element, or null when no document target is available. */
  readonly target: Element | null
}
export type ShortcutResolution = { status: 'handled'; run(): void }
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
```

`packages/client/shortcuts/src/binding.ts:7-19`：

```ts
export type ShortcutPlatform = 'macos' | 'windows' | 'linux'
export type ShortcutRuntime = 'desktop' | 'web'
export type ShortcutProfile = `${ShortcutRuntime}:${ShortcutPlatform}`
export type ShortcutModifier = 'primary' | 'control' | 'alt' | 'shift' | 'meta'
export interface ShortcutBinding {
  readonly code: string
  readonly secondCode?: string
  readonly modifiers: readonly ShortcutModifier[]
}
```

要点：

- **`defaults` key 恰好 6 个**：`'desktop:macos' | 'desktop:windows' | 'desktop:linux' | 'web:macos' | 'web:windows' | 'web:linux'`。查找就是字面 `defaults[`${runtime}:${platform}`]`，**省略即该平台解绑，不回退到别的 key**（`configuration.ts:122-125`）。
- **`modifiers`** 合法值 `'primary' | 'control' | 'alt' | 'shift' | 'meta'`；`primary` 在 macOS 展开为 `meta`，其余为 `control`（`binding.ts:49-52`）。是修饰键数组，不是字符串。重复修饰键会被 Set 去重。
- **`code`** 用物理键 `KeyboardEvent.code` 写法：正则 `/^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-9]|2[0-4]))$/` 或 `Slash, Comma, Period, Backslash, Backquote, Minus, Equal, BracketLeft, BracketRight, Semicolon, Quote, Enter, Escape, Space, Tab, Backspace, Delete, ArrowUp, ArrowDown, ArrowLeft, ArrowRight`（`binding.ts:27-32, 41-48`）。`secondCode` 可选，表示同时按住的第二个物理键；两个 code 不能相同；**Web 下 `secondCode` 一律不允许**（`binding.ts:97`）。
- **Web 默认可绑组合受限**（`binding.ts:96-112`）：Windows/macOS Web 允许 `primary+Comma`、`primary+Backslash`、`control+Backquote`、`primary+alt/shift` 两修饰组合、任意 ≥3 修饰键；其他（含 Linux Web 通用情况）只放行 `'primary'`+`'Slash'`、`'primary'+'shift'+'Comma'`、`'primary'+'shift'+'Period'`。不合法会在注册时同步抛错。
- **`id` 建议用带 `.` 的小驼峰**（如 `'paperLibrary.focusSearch'`）：虽然 `ShortcutRegistry.register` 本身只查重，但持久化覆盖文档解析要求 `commandPattern = /^[a-z][a-zA-Z0-9-]*(?:\.[a-zA-Z][a-zA-Z0-9-]*)+$/`（`configuration.ts:33, 75`），不带点的 id 会导致后续存盘文档被判 `invalid`。
- **注册时抛错条件**（`client/registry.ts:84-110`）：与已有普通或 fixed 命令 `id` 重复；code 不支持；Web 组合不被允许；绑定到系统保留快捷键；与已注册命令默认绑定重叠。注册会校验**所有**平台的所有已声明 default（不只当前平台），所以每个 profile 的默认组合都要各自合法。

### 1.2 `resolve` 上下文与执行时机

- `ShortcutContext` **只有** `source?`、`region`、`modal`、`target` 四个字段：
  - **没有** `activeElement` / `isComposing`。看焦点元素用 `context.target`（DOM 适配器取 `event.composedPath()` 中第一个 `Element`，取不到用 `document.activeElement`，见 `client/dom.ts:68-69`）。
  - `region` 由 DOM 自动算出：`.xterm` 内为 `'terminal'`，`input, textarea, select, [contenteditable="true"], [contenteditable=""]` 内为 `'editable'`，其余为 `'page'`（`dom.ts:70-71`）。
  - `modal` 取最顶层 `[role="dialog"][aria-modal="true"]` 或菜单弹层的 `dataset.shortcutModal ?? 'other'`（`dom.ts:74-76`；选择器见 `ui-primitives/src/client/useModalLayer.ts:11`）。仓库内已有 modal id：`'settings'`、`'platform'`、`'shortcut-edit'`，以及 Sidebar 抽屉的 `'sidebar'`；`Modal` 组件有 `shortcutModal` prop。无弹层时为 `null`。
  - `source`：DOM 键盘派发时**不设置（为 `undefined`）**；原生菜单调 `invoke()` 时设为 `'menu'`（`registry.ts:143`）。
- **IME 组合输入在调用 `resolve` 之前已被拦截**：`gesture.defaultPrevented || gesture.composing` 直接返回 `pass`（`registry.ts:155`；`dom.ts:77-85, 92` 已把 composition/Dead key/AltGraph 算入 `composing`）。
- **调用与 `this` / 错误 / 返回值行为**（`registry.ts:154-178`）：
  - `const resolution = command.resolve(context)` 同步调用；`this` 运行时指向 `command` descriptor 对象，但接口未声明 `this` 类型，**建议写箭头函数、用闭包捕获变量，不依赖 `this`**。
  - `status: 'pass'`：直接返回，**不** `preventDefault()`，也不执行任何东西。
  - `status: 'blocked'`：先调 `consume()`（即 `event.preventDefault()`）再返回 `blocked`，不执行动作；`reason` 字符串仅作为 dispatch 返回信息，不自动弹 toast。注意 `conflict` / `modal` 拦截在 `resolve` 之前就先 `consume()` 并返回 `blocked`（`registry.ts:165-172`）。
  - `status: 'handled'`：先 `consume()`，然后 `if (!gesture.repeat) resolution.run()`（`registry.ts:175-177`）。**按住连发的 repeat keydown 不会调用 `run`**，但仍返回 handled 并消费事件。
  - `run()` 由 `resolution.run()` 形式调用（`this` 为 resolution 对象），返回值被忽略、Promise 不被 await（类型为 `run(): void`）。
  - `dispatch` 对 `resolve()` / `run()` **没有 try/catch**（`dom.ts` 的 keydown listener 也没有），抛错会变成未捕获异常。业务异步错误请自己在 `run` 内 `.catch()` 并用 `notify` 或 `input.notify` 呈现。
  - `regions` 与 `modals` 限制在 Desktop Windows/macOS 下被绕过（`priority` 分支，`registry.ts:161-162, 169`）；Web/Linux 严格按 `command.regions.includes(context.region)` 和 `modals.includes(context.modal)` 拦截。
  - `invoke(id, context)`（原生菜单路径，`registry.ts:140-145`）：只检查 `modal`（非空时必须包含在 `command.modals` 中），不检查 `regions`、不看 `repeat`，且忽略 `blocked.reason`。

### 1.3 返回 disposer 与 `ctx.effect`

`Shortcuts.register(command): () => void`（`client/types.ts:141`）。`ShortcutRegistry.register` 返回幂等闭包：仅当 map 中当前值仍是该 `command` 时删除并 `refreshLabels()`（`client/registry.ts:105-109`）；`ShortcutsService.register` 包一层并同步持久化 definitions（`client/index.ts:88-92`）。注册接口本身**不会**自动挂到插件卸载生命周期，所以用 `ctx.effect` 包住：

```js
// Paper Library src/client/*.mjs（ESM）
export function apply(ctx) {
  ctx.effect(() => ctx.shortcuts.register({
    id: 'paperLibrary.openLibrary',
    label: () => 'Open Paper Library',
    aliases: ['paper library', 'literature'],
    defaults: {
      'desktop:macos': { code: 'KeyL', modifiers: ['primary', 'shift'] },
      'desktop:windows': { code: 'KeyL', modifiers: ['primary', 'shift'] },
      'desktop:linux': { code: 'KeyL', modifiers: ['primary', 'shift'] },
      'web:macos': { code: 'KeyL', modifiers: ['meta', 'shift'] },
      'web:windows': { code: 'Control', modifiers: [] }, // 故意示意不要照抄：见下
    },
    regions: ['page', 'editable'],
    modals: [],
    resolve: ({ target, region, modal }) => {
      if (region === 'editable' && target?.closest('[contenteditable="true"]')) {
        return { status: 'blocked', reason: 'editor-owned' }
      }
      return {
        status: 'handled',
        run: () => { ctx.sidebarRight.openTab('paper-library') }, // 返回 Promise 也没关系，返回值被忽略
      }
    },
  }), 'paper-library: open shortcut')
}
```

> 上面 `'web:windows'` 那行别照抄（Windows Web 单 `Control` 非法）。Web 上稳妥的自定义组合示例：`{ code: 'Comma', modifiers: ['primary', 'shift'] }` 或 `{ code: 'KeyL', modifiers: ['primary', 'shift', 'alt'] }`（3 修饰键在 Win/mac Web 放行）。只给需要的 profile 写 default 即可（参考官方 `ui-workspace/src/client/shortcuts.ts:75-81` 和 `client-ui-sidechat/src/client/mount.ts:88-108`）。也可以返回合并多个 disposer 的 effect：
>
> ```js
> ctx.effect(() => {
>   const off1 = ctx.shortcuts.register(cmd1)
>   const off2 = ctx.shortcuts.register(cmd2)
>   return () => { off1(); off2() }
> }, 'paper-library: shortcuts')
> ```
>
> `ctx.effect` 签名见 `vendor/cordis/src/fiber.ts:117-123, 479-482`：`effect(execute: () => SyncEffect, label?: string): Disposable<Promise<void>>`，`execute` 返回单个 disposer、disposer 数组/generator、或 `Promise<disposer>`。插件 fiber 卸载时自动逆序执行；手动调返回的 `dispose()` 返回 Promise，可 `void dispose()`。官方同类写法见 `packages/experimental/client-ui-sidechat/src/client/mount.ts:89-108`。

---

## 2. `ctx.commandUi.register`（`packages/client/commands`）

实现由 `ui-commands` 的 `CommandUiRuntime` 提供（`packages/client/ui-commands/src/client/service.ts:45`），接口定义在 `packages/client/commands/src/client/index.ts:30-86` 与 `packages/client/commands/src/types.ts`。

### 2.1 Descriptor 完整字段

`packages/client/commands/src/types.ts:91-104`（逐字）：

```ts
export interface CommandContribution {
  readonly name: string
  readonly label?(): string
  readonly description?(): string
  readonly icon?: ComponentType<IconProps>
  available(session: ClientSessionContext): boolean
  readonly ui: CommandUiSpec
}
```

- **`aliases` 不存在、`hint` 不存在、`when`/`availability` 不存在**。条件可见性只有必填的 `available(session)`，每轮候选生成都会调用（`ui-commands/src/client/service.ts:164-165`）。
- `name` **不带前导斜杠**，与宿主命令目录合并：候选生成时若撞上同名宿主命令会**抛错**（`ui-commands/src/client/service.ts:166-168`），不会覆盖宿主命令。
- `label` / `description` 是返回字符串的函数，每轮候选现读（`service.ts:171-172`）。
- 另有 `ctx.commandUi.decorate(decoration: CommandDecoration)`（`commands/src/client/index.ts:55`；字段 `{ name, available(session), ui }`，`types.ts:115-122`），用于替换**已存在宿主命令**的裸调用行为；不生成新菜单行。
- 生命周期：`CommandUi.install` 内部已经 `this.ctx.effect(...)` 绑定调用方 fiber（`commands/src/client/index.ts:63-70`），返回同步 disposer `() => void`（内部 `void dispose()`）。重复注册同 `name` 抛错。可直接 `ctx.effect(() => ctx.commandUi.register({...}), 'label')` 或 `const dispose = ctx.commandUi.register(...)`。

### 2.2 `popupSelect` 的 `options` 与 `onSelect`

`packages/client/commands/src/types.ts:6-65`（逐字）：

```ts
export interface SelectConfirmation {
  readonly title: string
  readonly description: string
  readonly acknowledgeLabel: string
  readonly cancelLabel: string
  readonly confirmLabel: string
}
export interface SelectOptionGroup {
  readonly name: string
  readonly label: string
}
export interface SelectOption {
  readonly id: string
  readonly label: string
  readonly badge?: string
  readonly detail?: string
  readonly group?: SelectOptionGroup
  readonly active?: boolean
  readonly confirmation?: SelectConfirmation
}
export interface PopupSearchLabels {
  readonly placeholder: string
  readonly empty: string
  readonly noResults: string
}
export interface PopupSelectSpec {
  readonly kind: 'popupSelect'
  searchLabels?(): PopupSearchLabels
  options(session: ClientSessionContext, signal: AbortSignal): Promise<readonly SelectOption[]>
  onSelect(option: SelectOption, session: ClientSessionContext): void | Promise<void>
}
```

- 选项字段就是 `id, label, badge?, detail?, group?, active?, confirmation?`；**没有 `icon`、`keywords`、`hint`**。`badge` 是 label 旁的上标短标记；`group` 是 `{ name, label }` 对象（同名 group 共用一个吸顶标题）；`active: true` 决定打开时默认高亮哪一行（不是纯展示标记，`types.ts:30-36` 注释明确警告）；`confirmation` 提供时会先弹共享风险确认卡，用户勾选确认后才调 `onSelect`。
- **过滤是本地过滤**：`options(session, signal)` 每次打开只拉取一次（`ui-commands/src/client/popup.ts:161-174`），搜索框只跑 `filterOptions`（`popup.ts:93-96`）：对 `label` 做 fuzzy 匹配、对 `detail` 做 substring 匹配（`TextSearchIndex`）。想在搜索时请求后端就做不到——除非不走 `popupSelect` 而自建 trigger source。
- **`onSelect` 精确签名**：`(option: SelectOption, session: ClientSessionContext) => void | Promise<void>`。第一个参数就是 option（即你返回的那项，含你附加的自定义字段——运行时原对象传入，`popup.ts:237-243, 277`），第二个参数是打开弹窗时捕获的 `ClientSessionContext`。`session` 结构见下：`{ sessionId }`（`input-trigger/src/types.ts:138-140`）。
- **如何关闭弹窗**（`popup.ts:272-303`）：
  - 正常路径：选中项 → 若有 `confirmation` 先确认 → 置 `submitting: true` → `await onSelect(option, context)`。
  - **`onSelect` 成功 resolve**：控制器自动执行 `consume(segment)`（消费草稿里的触发 token，带 draftRev CAS 守卫）、置 `state` 为 `CLOSED` 关闭弹窗、`focusComposer()` 还回焦点。**你不需要手动关弹窗。**
  - **`onSelect` 抛错或 reject**：捕获后弹窗**保持打开**，保留搜索词和高亮，在弹窗里显示错误文本并恢复可重试状态（`popup.ts:278-282`）。
  - 若你想在 `onSelect` 内部**提前关闭或让弹窗保持打开**，注意：提前关可调用 `ctx.commandUi.dismiss(name)`（抽象接口 `CommandUi.dismiss(name: string): void`，`commands/src/client/index.ts:77`；实现遍历该命令所有打开的 popup 并 `popup.dismiss({ focusComposer: true })`，`ui-commands/src/client/service.ts:102-109`），或 `ctx.commandUi.popupFor(actx).dismiss(...)`。但注意 `settle` 在 `onSelect` 返回后若 `this.binding !== binding` 会直接 return（不消费 token），主动 `dismiss` 后也不会再走自动 token 消费。普通场景直接正常 `return` 让壳子关即可。

### 2.3 `{ kind: 'action', run }` 参数与异步支持

`packages/client/commands/src/types.ts:72-79`：

```ts
export interface ActionSpec {
  readonly kind: 'action'
  run(session: ClientSessionContext): void
}
```

- `run` 参数是 `ClientSessionContext`（`{ readonly sessionId: SessionId }`，`input-trigger/src/types.ts:138-140`），**不是 `SessionBinding`，也不是 Cordis `ctx`**。调用现场在 `ui-commands/src/client/service.ts:295-298`：先 `consumeVia` 消费触发 token，再 `ui.run(session)`。调用前不会自动切到该会话的主视图。
- **异步支持**：类型签名是 `void`，调用处**不 `await`、不 catch**（`ui.run(session)` 返回值被丢弃）。所以写 `async run(session)` 编译类型不兼容（在 TS 里 Promise<void> 赋给 void 回调虽常被 TS 放宽，但运行时的 rejection 是 unhandled rejection）。正确做法是在同步 `run` 内 `void (async () => { ... })().catch(err => ...)` 自行处理错误。
- 裸回车执行条件（`service.ts:252-257`）：`name` 完全匹配、参数为空（`bare`）、`available(session)` 为真；`popupSelect` 在草稿有附件时拒绝裸回车（抛错保留草稿），`action` 允许带附件触发（但不消费附件）。

可直接照抄示例（Paper Library `.mjs`）：

```js
ctx.effect(() => ctx.commandUi.register({
  name: 'papers',                       // /papers
  label: () => 'Search papers',
  description: () => 'Pick a paper from the library',
  // icon: SomeIconComponent,           // ComponentType<IconProps>，可来自 external 的 ui-primitives 或自有组件
  available: () => true,
  ui: {
    kind: 'popupSelect',
    searchLabels: () => ({ placeholder: 'Search papers…', empty: 'No papers', noResults: 'No match' }),
    options: async (session, signal) => {
      const items = await fetchPapers(session.sessionId, signal) // 自定义业务函数
      return items.map(p => ({
        id: String(p.id),
        label: p.title,
        detail: p.year ? String(p.year) : undefined,
        badge: p.unread ? 'new' : undefined,
        active: p.id === lastPickedId,
      }))
    },
    onSelect: async (option, session) => {
      // 成功 resolve 后宿主自动消费 /papers token、关闭弹窗并恢复输入框焦点
      await openPaperInSidebar(ctx, session.sessionId, option.id)
    },
  },
}), 'paper-library: /papers command')

ctx.effect(() => ctx.commandUi.register({
  name: 'paper-library',
  label: () => 'Paper Library',
  available: () => true,
  ui: {
    kind: 'action',
    run: (session) => {
      void ctx.sidebarRight.openResource(paperAddress(session.sessionId), { kind: paperTabKind })
    },
  },
}), 'paper-library: /paper-library command')
```

（注：`popupSelect` 打开条件还要求 `scopeFor(session.sessionId)` 存在，即目标会话已 retained，见 `service.ts:300-302, 411-413`。）

---

## 3. `ctx.inputTriggers` 与 `@` / `/` 触发器

### 3.1 注册方法与服务接口

实际方法名是 **`ctx.inputTriggers.registerSource(src)`**（不是 `.register`）。

- `packages/client/input-trigger/src/client/contract.ts:12-25`（逐字）：
  ```ts
  export interface InputTriggerServiceContract {
    registerSource(src: InputTriggerSource): () => void
    sessionOf(actx: ClientContext): InputTriggerController
  }
  ```
- 实现 `packages/client/input-trigger/src/client/service.ts:55-77`：
  - `(src.trigger, src.name)` 组合必须唯一，重复同步抛 `slash source "..." is already registered`。
  - 返回 `() => void` 注销闭包（幂等：再次调用时 `indexOf(src) < 0` 直接 return）；调用方负责 `ctx.effect(() => inputTriggers.registerSource(source), '...')`。注销会即时通知所有 live session 控制器移除菜单分组。
  - 官方注册范例：`packages/client/ui-reference/src/client/index.ts:198-199`、`packages/client/ui-skill/src/client/index.ts:231-237`。

**`name`（source 名）格式约束与实际作用**：

- 类型就是 `string`，代码里**没有正则格式校验**，只要求与同一 `trigger` 下已有 `name` 不同。
- 它同时是**菜单分组 key、`headers` map 的 key、候选分组的 key，以及引用路由 key**：`ReferenceInsert.source` 写入 chip 后，编辑器 chip 用它作为 slot entryKey（`ReferenceChip.tsx:42` 的 `entryKey: source`），点击预览和提交序列化也按 `name` 找 source。注意序列化查找是 `this.deps.roster.all().find(s => s.name === source)`（`input-trigger/src/client/controller.ts:321-322`）——**只按 `name` 找、不区分 `/` 还是 `@`**。因此建议 `name` 在全局（跨 `/` 和 `@`）也唯一，并且 `insert.source` 严格等于 `src.name`。
- 菜单分组标题默认用 `t(source.name)` 在 `'slash.menu'` 字典里查，查不到原样显示 `source.name` 字符串；`showGroupTitle: false` 可隐藏（`ui-input-trigger/src/client/MenuView.tsx:132-137`）。若任一候选带 `section`，分组标题也会省略（同上）。

### 3.2 `InputTriggerSource`、候选与 `refreshAfter` 精确类型

`packages/client/input-trigger/src/types.ts`（行号在括号内，字段逐字）：

```ts
// :138-140
export interface ClientSessionContext {
  readonly sessionId: SessionId
}
// :143-155
export type TriggerChar = '/' | '@'
export type TriggerPosition = 'leading' | 'inline'
export type PickVia = 'menu' | 'space' | 'enter'
export type PickAction = 'pick' | 'drill'
export type InputTriggerCandidateIcon = 'file' | 'folder' | 'session'

// :158-182
export interface InputTriggerCandidate {
  readonly name: string
  readonly label?: string
  readonly description?: string
  readonly icon?: InputTriggerCandidateIcon | ComponentType<IconProps>
  readonly hint?: string
  readonly section?: string
  readonly value?: string
  readonly drill?: boolean
}
```

候选字段核对结论：

- 标识字段是 **`name`（必填 string）**，**没有 `id`**。`name` 是 pick payload、精确匹配键和第一搜索键（`types.ts:159-160`）。
- 有 `label?`、`description?`、`hint?`、`section?`、`value?`（**`value` 类型是 `string`，不是任意对象**，不透明业务数据请编码成字符串）、`icon?`（**只能是 `'file' | 'folder' | 'session'` 字符串或 `ComponentType<IconProps>` 组件**，不能传 React element）。
- **`drill?: boolean` 就是布尔值**（不是字符串/对象）。有 `drill: true` 的行会多给一个 drill 动作（Tab 或行尾 chevron），触发 `action: 'drill'` 的 `onPick`（`types.ts:176-181`）。
- **没有 `badge` 字段**（`badge` 是 `commandUi` `SelectOption` 的字段，别混淆）。
- 菜单不自己做模糊过滤排序后你就一定传过滤结果——候选原样进组；输入触发器本身不会替你按 `query` 过滤自定义 source 的返回项（`ui-commands` 和 `ui-reference` 都在 `candidates` 内自行过滤）。

`CandidateRequest` 与 `refreshAfter`（`types.ts:222-234`）：

```ts
export interface CandidateRequest {
  readonly query: string
  readonly quoted?: boolean
  readonly position: TriggerPosition
  readonly drilled: boolean
  readonly signal: AbortSignal
  readonly refreshAfter?: (delayMs: number) => void
}
```

- **`refreshAfter` 挂在 `CandidateRequest`（即 `candidates` 第二参数 `req`）上，且是一个函数 `(delayMs: number) => void`**。不是 descriptor 字段、不是候选字段、也不是返回对象字段。
- 调用方式：在 `candidates` 内、本次返回前调用 `req.refreshAfter?.(2000)`。控制器在本次 `candidates` resolve 后记录 `delay`，仅当菜单还开着且该 source 分组仍存在时，定时 `delay` ms 后重新调用 `source.candidates`（`input-trigger/src/client/controller.ts:522-546`）。
- `query` 改变、菜单关闭、候选清空导致菜单关闭、source 注销都会 abort `req.signal` 并取消定时器（README `input-trigger/README.md:30`、`controller.ts:536-545`）。

`InputTriggerSource` 完整签名（`types.ts:272-354`）：

```ts
export interface InputTriggerSource {
  readonly trigger: TriggerChar
  readonly name: string
  readonly order?: number
  readonly showGroupTitle?: boolean
  candidates(session: ClientSessionContext, req: CandidateRequest): Promise<readonly InputTriggerCandidate[]>
  header?(session: ClientSessionContext, req: HeaderRequest): readonly InputTriggerCrumb[] | undefined
  onPick(pick: InputTriggerPick): PickOutcome
  matchSpace?(session: ClientSessionContext, token: string): PickOutcome
  matchEnter?(session: ClientSessionContext, line: string, signal: AbortSignal, envelope: SubmitEnvelope): Promise<PickOutcome>
  matchClaim?(session: ClientSessionContext, token: string, signal: AbortSignal): Promise<CommandClaim | undefined>
  warm?(session: ClientSessionContext): void
  lexicon?(session: ClientSessionContext): readonly string[] | undefined
  subscribeLexicon?(session: ClientSessionContext, listener: () => void): () => void
  openReference?(session: ClientSessionContext, reference: Pick<ReferenceInsert, 'ref' | 'appearance'>): boolean
  readonly codec?: ReferenceCodec
}
```

- **`candidates` 参数列表是 `(session, req)`，不是 `(query, ctx, signal)`**；返回必须是 **Promise**（`async` 函数）。抛错会被控制器 catch：`console.error` 并触发 `source-failed` 分组失败状态，不会炸掉整个菜单（`controller.ts:530-535`）。
- `session` 参数只有 `{ sessionId }`。**拿不到 Cordis `ctx` 或可变 Session**（文件头注释 `types.ts:4-6` 明确说明），要访问服务/RPC 就在 `apply(ctx)` 闭包里捕获插件自己的根 `ctx`。
- `order` 默认 0，数字越小越靠前（`service.ts:103`）。`order` 只管组间顺序；`lexicon`/`matchSpace`/`matchEnter` 的轮询按注册顺序。

### 3.3 `onPick`、`insert` 与 `drill` 面包屑

`InputTriggerPick` 与 `PickOutcome`（`types.ts:20-27, 70-75, 237-245`）：

```ts
export interface ReferenceInsert {
  readonly source: string
  readonly ref: string
  readonly label: string
  readonly appearance?: 'session' | 'file' | 'folder' | 'browser-tab'
  readonly clipboardText: string
}
export type PickOutcome =
  | { readonly claim: CommandClaim }
  | { readonly insert: ReferenceInsert }
  | { readonly text: string; readonly continue?: boolean }
  | 'handled'
  | undefined
export interface InputTriggerPick {
  readonly candidate: InputTriggerCandidate
  readonly session: ClientSessionContext
  readonly position: TriggerPosition
  readonly via: PickVia
  readonly action: PickAction
  readonly span: TokenSpan
}
```

- **`onPick` 只有一个参数 `pick` 对象**（解构 `{ candidate, session, action, span, via, position }`）。`session` 还是 `{ sessionId }`。
- **`onPick` 必须同步返回 `PickOutcome`**（类型没有 `Promise`，控制器 `controller.ts:574` 直接同步取值后立即 `this.execute(outcome, span)`）。要异步取数就先 `void fetch...` 并返回 `'handled'` 或 `undefined`，或者事先 warm 好数据同步查缓存。
- `insert` 的字段名是 `{ source, ref, label, appearance?, clipboardText }`（`ReferenceInsert`），`appearance` 只能是 `'session' | 'file' | 'folder' | 'browser-tab'`（省略时 chip 显示 `@` 记号）。
- 返回 `'handled'`：你自己处理了一切，控制器不插入文本也不改草稿（菜单仍会关闭）；返回 `undefined`：本次未应用。
- `onPick` 的 menu 路径 `via` 固定是 `'menu'`（`controller.ts:578`）；`matchSpace`/`matchEnter` 由管线传入各自的 `via` 语义（走 adjudication 流程）。

`drill` 与面包屑 `header` 配置位置：

- **`header` 挂在 source descriptor 上**（`InputTriggerSource.header`），不是候选字段，也不是 `slot`：

  ```ts
  // types.ts:188-210
  export interface InputTriggerCrumb {
    readonly label: string
    readonly value: string
    readonly current?: boolean
  }
  export interface HeaderRequest {
    readonly query: string
    readonly quoted?: boolean
    readonly drilled: boolean
  }
  ```

- `header(session, req)` **同步**返回 crumbs 数组（或 `undefined` 表示本请求无 header），每次命中菜单都重算（`controller.ts:595-610`；抛错只打 `console.error` 并忽略该 header）。空数组等同不显示。
- 点击 crumb 或候选的 drill chevron/Tab 都走 `onPick`，且 `action: 'drill'`：点 crumb 时管线把 crumb 的 `value` 当作候选 `value` 传回（`types.ts:281-287` 注释）。此时菜单先关闭再由 `drilled = true` 状态配合 `insert-text` 重开（`controller.ts:586-591`）。
- 标准目录下钻写法（参照官方 `ui-reference/src/client/index.ts:149-158`）：

  ```js
  header(_session, req) {
    if (!state.stack.length) return undefined
    return [
      { label: 'Library', value: '' },
      ...state.stack.map((seg, i) => ({ label: seg.label, value: seg.path, ...(i === state.stack.length - 1 ? { current: true } : {}) })),
    ]
  },
  onPick({ candidate, action }) {
    if (candidate.drill && action === 'drill' || candidate.isDir && action === 'drill') {
      // 返回 { text, continue: true } 把 @token 替换为新的下钻文本并继续补全
      return { text: `@${candidate.path}/`, continue: true }
    }
    if (action === 'drill') {
      // crumb 回跳：根据 candidate.value（即 crumb.value）恢复 query
      state.stack = restoreStack(candidate.value)
      return { text: `@${nextQueryFromCrumb(candidate.value)}`, continue: true }
    }
    return { insert: { source: 'my-source', ref: candidate.value, label: candidate.label ?? candidate.name, clipboardText: candidate.value } }
  }
  ```
  （官方 `crumbsFor` / `parseCandidate` 具体实现可参考 `packages/client/ui-reference/src/client/index.ts:146-186`。）

### 3.4 `codec.serialize`、`openReference` 与“resolve/expand”钩子

- **`codec` 签名**（`types.ts:254-259`）：

  ```ts
  export interface ReferenceCodec {
    clipboardText(ref: string): string
    serialize(ref: string, signal: AbortSignal): Promise<string>
  }
  ```

  - 注意 `serialize` 的两个参数是 **`(ref: string, signal: AbortSignal)`**（不是 `(ref, session)`）。
  - **必要性**：只要 source 会产生 `{ insert: ... }` 结果（即产出 reference chip），就**必须提供 `codec`**。提交消息时，管线对每个 chip occurrence 调 `inputTriggers.serializeReference(source, ref, signal)`（`ui-conversation/src/client/input/facade.ts:821-823`、`prompt.ts:73-76`），内部查 `owner.codec.serialize(ref, signal)`；若 `owner.codec` 为 undefined 直接 `Promise.reject(new Error('slash: no serializer for reference source ...'))`，**阻止发送，绝不降级为 clipboardText**（`input-trigger/src/client/controller.ts:312-326`）。`serialize` 失败或 reject 同样阻止当次提交（`types.ts:248-253` 注释）。
  - 若 `serialize` 返回的字符串应与模型看到的材料一致（例如 Paper Library 把 `ref` 返回为 token 原文，Host 端再解析），就直接 `return ref` 或 `Promise.resolve(text)`。
  - `codec.clipboardText(ref)` 在接口里必填；不过源码里编辑器原生复制和草稿持久化读的是插入时缓存进 Lexical 节点的 `insert.clipboardText`（`ui-conversation/src/client/input/editor/chip-node.tsx:95, 109, 146-148`），运行时几乎没人调 `codec.clipboardText`（仓库内只有测试断言调用）。两者仍应保持一致实现。
- **`resolve`/`expand` 钩子不存在**：`InputTriggerSource` 里没有叫 `resolve` 或 `expand` 的方法。对应的实际能力是：
  - 点击已插入草稿的 chip 预览： **`openReference(session, { ref, appearance }): boolean`**（`types.ts:345-351`）。同步返回 `boolean` 表示是否接管该次点击；可以先返回 `true` 再在内部异步加载并打开侧边栏（官方 `ui-reference/src/client/index.ts:187-192` 和 Paper Library 自己的 `src/client/annotation-references.mjs:97-101` 都是这个模式）。
  - 空格/回车对普通文本 token 的裁决：`matchSpace`（同步）、`matchEnter`（异步）、`matchClaim`（恢复草稿 chip 时）。
  - 纯文本引用装饰词表（让手打的 `@foo` 也渲染成引用样式）：`lexicon(session)` + `subscribeLexicon(session, listener)`（`types.ts:328-344`；纯同步无副作用读取，`undefined` 表示数据未就绪）。

### 3.5 `conversation.input.reference.icon` slot

声明：`packages/client/ui-conversation/src/client/contract/slots.ts:348-359`（`kind: 'keyed'`, `scope: 'session'`, `inline: true`, `owner: ConversationInputReferenceIconOwnerProps`）。

- **descriptor**（`slots.ts:814-816` 的 keyed `KindOptions` + `BaseOptions` `870-893`）：
  - `name: 'conversation.input.reference.icon'`（必填）
  - `key: '<source 名>'`（必填，**等于 `ReferenceInsert.source` / source descriptor 的 `name`**）
  - `priority?: number`（默认 `0`；同一 `key` 下 priority 数字最小者渲染，相同 priority 重复注册会抛错，`ui-slots/src/client/index.ts:1277-1291`）
  - 可选 `locale`、`inject`、`store`、`children`。
  - 由于父 slot 由 InputBar 声明，推荐用 `ctx.slots.inject('conversation.input.reference.icon', () => ctx.slots.register({...}, Component))`：`slots.inject` 会等声明存在后再注册、声明重挂载时自动重挂，且自身已绑定调用方 `ctx.effect`（`ui-renderer/src/client/registry.ts:222-283`）。官方范例：`ui-reference` 等用 `ctx.slots.inject(...)` 模式。
- **props**（`ConversationInputReferenceIconOwnerProps`，`slots.ts:719-726` + session 标准 props）：

  ```ts
  export interface ConversationInputReferenceIconOwnerProps {
    readonly reference: string
    readonly size: number
    readonly className: string | undefined
  }
  ```

  注意：`reference` 字段名不是 `ref`，值就是 chip 的 `ref`（`ReferenceChip.tsx:41-42` 传的是 `{ reference, size: 14, className: css.icon }`）。除此之外还有 `sessionId` 等 session 标准 props（见第 5 节）。**props 里没有 `label` 或 `source`**（source 已经在 descriptor `key` 里）。
- **返回值**：组件类型是 `SlotComponent<P> = (props: P) => ReturnType<FunctionComponent>`（`ui-slots/src/client/index.ts:442`），即 React 函数组件，**返回 React element / ReactNode**（Paper Library 无 JSX 的 `.mjs` 里用 `createElement(...)` 即可）。
- 宿主渲染逻辑（`ui-conversation/src/client/input/editor/ReferenceChip.tsx:36-43`）：chip 的 `invalid` 为 true 时跳过该 slot 直接用 fallback；否则用 `entryKey: source` 匹配你的 `key`。因此图标只管装饰 SVG/glyph，chip 的 label 和边框由宿主渲染。

示例：

```js
import { createElement } from 'react'
import { IconQueueOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client' // 若 external

ctx.slots.inject('conversation.input.reference.icon', () => ctx.slots.register({
  name: 'conversation.input.reference.icon',
  key: 'paper-library-annotations', // 必须等于 insert.source
}, ({ reference, size, className }) => {
  // 可自行解析 reference 决定 glyph，也可直接返回图标元素
  return createElement(IconQueueOutlineRegular, { size, className })
}))
```

---

## 4. 历史消息里的引用可点 pill

### 4.1 精确 slot 名与两层机制

名称核对：

- **slot（渲染器注册位置）**：`conversation.user.text.node`（keyed，`key` 等于 rule 的 `id`）。
- **`ctx.uiConversation.userText` 不是 slot**，是 `UiConversation` 服务上的 `UserTextRegistry` 实例（`ui-conversation/src/client/conversation/assembly.ts:319, 334`），用来注册**纯文本解析规则 `UserTextRule`**。
- 父工厂是 `conversation.user.text`（`slots.registerFactory`，`ui-conversation/src/client/apply.ts:156-177`），聊天用户气泡在 `ui-chat/src/client/chat/UserContent.tsx:48` 调用 `renderFactorySlot('conversation.user.text', { text, facts, interactive, ellipsis })` 渲染。

整体数据流（`ui-conversation/src/client/user-text/UserText.tsx:23-45`）：

1. 用户消息原文 `text` + `facts` 交给 evaluator，按注册的所有 rule 顺序匹配出互不重叠的 `{ id, start, end, data }` 节点数组（`UserTextDocumentInput` 还有 `id: 'text'` 的普通文本节点）。rule 抛错则整条回退为纯文本并 `console.error`（`UserText.tsx:11-13, 27-33`）。
2. 每个业务节点用 `renderSlot('conversation.user.text.node', { node, raw, interactive }, { entryKey: node.id, fallback })` 渲染（`UserText.tsx:35-43`）。`raw` 是 `text.slice(node.start, node.end)`。未注册的 `id` 会回退显示原始 `raw` 字符串，不会丢文本。

### 4.2 类型与 props

`packages/client/ui-conversation/src/client/contract/user-text.ts:14-54`：

```ts
export interface UserTextDocumentInput {
  readonly text: string
  readonly facts: Readonly<Partial<UserTextFacts>>
}
export type UserTextNode<K extends UserTextId = UserTextId> = {
  [Id in K]: {
    readonly id: Id
    readonly start: number
    readonly end: number
    readonly data: JsonPayload<UserTextDataMap[Id]>
  }
}[K]
export interface UserTextTransformContext {
  read<K extends keyof UserTextFacts>(key: K): UserTextFacts[K] | undefined
}
export interface UserTextRule<out Id extends string = string> {
  readonly id: Id
  readonly order: number
  match(this: void, text: string, from: number, context: UserTextTransformContext): (UserTextNode & { readonly id: Id }) | UserTextNode<'text'> | undefined
}
```

约束：

- `rule.id` 非空、不能是保留字 `'text'`、不能与已注册 rule 重名；`order` 必须是有限数（数字小的先匹配，相同则按 `id` 字典序），否则抛错（`conversation/user-text-registry.ts:16-25`）。
- **`match(text, from, context)` 必须同步、纯函数**，从 `from`（含）开始找**最近的一个**匹配节点并返回 `{ id: rule.id, start, end, data }`，`end - start > 0` 且不重叠；找不到返回 `undefined`（之后文档层会从下一位置继续推进查询）。`start`/`end` 是原字符串 UTF-16 坐标。`this` 为 `void`（接口显式标注 `this: void`），不要依赖 `this`。
- **`data` 只能是 JSON 可序列化数据**（`JsonPayload` 类型把函数排除掉了，`user-text.ts:7-11`）：**不能放回调函数、DOM、ctx 或服务实例**。点击行为通过 `slot descriptor 的 inject` 闭包或组件内闭包提供。
- `context.read('...')` 只在 `match` 同步执行期间有效，过后再调会抛错（`user-text.ts:29-36`）；不 `read` 任何 fact 也可以——**像 Paper Library 这种 token 自带全部信息的 `[[paper-library-ref:v1:...]]`，直接在 `text` 里正则匹配即可，不需要 `UserTextFacts`**。
- 注册生命周期：`ctx.uiConversation.userText.register(rule)` 内部走 `ConversationDefinitionRegistry.registerDefinition`，自动包在调用方 `ctx.effect` 中（`conversation/definition-registry.ts:10-15, 49-60`），返回幂等 disposer；再用 `ctx.slots.inject('conversation.user.text.node', ...)` 注册组件并 `ctx.effect` 包裹（双保险且清晰）。

**组件 props**（`UserTextNodeProps<Id>`，`contract/slots.ts:184-192` + `PropsRuntime` `ui-slots/src/client/index.ts:255-262`）：

- owner 部分：`node`（即上面那个 `{ id, start, end, data }` 对象，你的业务数据在 **`node.data`** 里）、`raw`（原始子串）、`interactive`（boolean；预览/只读场景为 false）。
- session 标准部分：`sessionId` 等（`conversation.user.text.node` 是 `scope: 'session'`，props 里也有 `sessionId`）。
- `key` 匹配的 entry：只有你注册的 `key === rule.id` 的组件会被 `entryKey: node.id` 选中（`UserText.tsx:39-40`）。

**点击回调与现成 pill 组件**：用 ui-primitives 导出的 `ReferenceChip`（注意它和 `ui-conversation` 内部那个同名组件不是一个东西）：

`packages/client/ui-primitives/src/client/user-text.tsx:24-34`（逐字）：

```ts
export interface ReferenceChipProps {
  readonly appearance: ReferenceIconKind | 'skill' | 'command'
  readonly renderIcon?: (props: { size: number; className: string | undefined }) => ReactNode
  readonly contextMenuProps?: Pick<HTMLAttributes<HTMLElement>, 'onContextMenu' | 'onKeyDown' | 'tabIndex'>
  readonly label: string
  readonly title: string
  readonly onActivate?: () => void
}
```

`appearance` 基础值 `'session' | 'file' | 'folder' | 'browser-tab'`（`ReferenceIcon.tsx:9`）加 `'skill' | 'command'`。传了 `onActivate` 渲染成 `<button>`（自带防双击文本选择和防拖选文本误触判断，`user-text.tsx:65-68`），不传就是 `<span>`。自定义 `renderIcon` 可以画任意 React 图标（用于非默认 domain glyph）。

**宿主/官方实际注册例子**：

- `packages/client/ui-plugin-manager/src/client/plugin-reference.ts:15-30, 139-143`：`declare module ... interface UserTextDataMap { plugin: {...} }` + `pluginReferenceRule`（`id: 'plugin', order: 20, match(text, from)`）+ `userText.register` + `slots.inject('conversation.user.text.node', ... key: 'plugin', priority: 100)`；组件 `PluginReference.tsx:13-24` 读 `{ node, raw }`。
- `packages/client/ui-skill/src/client/user-text-rules.ts:17-36`（用 `context.read('skillNames')` 的完整范例）与 `SkillReference.tsx:21-28`：
  ```tsx
  export function SkillReference({ node, raw, interactive, openSkill }: SkillReferenceProps) {
    return <ReferenceChip appearance="skill" label={`/${node.data.name}`} title={raw}
      {...(interactive ? { onActivate: () => { openSkill(node.data.name) } } : {})} />
  }
  ```
  它的 `openSkill` 来自 `ui-skill/src/client/index.ts:210-220` 的 slot `inject: (sessionId) => ({ openSkill: (name) => ... source.openReference({ sessionId }, { ref: `/${name}` }) })`——**这是“props 注入点击回调”的官方标准做法**。
- `packages/session/message-quotes/src/client/index.ts:35, 56-58` + `quote-rule.ts` + `QuotedUserText.tsx:10-12`。

Paper Library 可直接照抄的完整模式（在 `src/client/*.mjs` 里用 `createElement`）：

```js
import { createElement } from 'react'
import { ReferenceChip } from '@deepseek-ai/dsh-client-ui-primitives/client' // 见第 8 节 external

const TOKEN_RE = /\[\[paper-library-ref:v1:([A-Za-z0-9_-]{1,160}):([a-f0-9]{64})\]\]/g

export function installPaperUserText(ctx) {
  // rule id / 字符串字面量在运行时不需要 TS declaration merging，直接写字符串即可
  const rule = {
    id: 'paper-library-ref',
    order: 20,
    match(text, from) {
      TOKEN_RE.lastIndex = from
      const m = TOKEN_RE.exec(text)
      if (!m) return undefined
      return {
        id: 'paper-library-ref',
        start: m.index,
        end: m.index + m[0].length,
        data: { token: m[0], paperId: m[1], snapshotId: m[2] }, // 纯 JSON
      }
    },
  }
  ctx.effect(() => ctx.uiConversation.userText.register(rule), 'paper-library: user text rule')
  ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({
    name: 'conversation.user.text.node',
    key: 'paper-library-ref',
    priority: 100,
    inject: (sessionId) => ({
      openPaperRef: (paperId, snapshotId) => {
        // 在这里做预览：例如调你已有的 openPaper / annotationReferences.preview(sessionId, token)
      },
    }),
  }, ({ node, raw, interactive, openPaperRef }) => createElement(ReferenceChip, {
    appearance: 'file',          // 或 renderIcon 自定义图标
    label: node.data.paperId,    // 显示标签（也可只存 label 到 data）
    title: raw,
    ...(interactive ? { onActivate: () => openPaperRef(node.data.paperId, node.data.snapshotId) } : {}),
  })))
}
```

注意：如果 `text` 里同时存在相邻的 `[文本][token]`，你的 rule 每次只返回**最近的一个** token 节点即可，剩余普通文本由文档层自动补成 `text` 节点。

---

## 5. 会话输入交接 `SessionInput` 与 `uiWorkspace` / `inputActions`

### 5.1 `ctx.uiWorkspace`

接口在 `packages/client/ui-workspace/src/client/navigation.ts`（实现 `UiWorkspaceService` 在同文件，通过 `super(ctx, 'uiWorkspace')` 于 `navigation.ts:215` 提供）。

- `openSession(target: SessionTarget): void`（`navigation.ts:47`；`SessionTarget = SessionId | SubagentAddress`，`api/session-controller/src/client/contract/sessions.ts:21`）。实现 `navigation.ts:352-354`：同步 `replaceMain(target, ..., 'reveal')`，retain 会话、切换主区域选择并 `layout.selectPanel(null)`。返回 **`void`，不是 Promise**。
- `startSession(workspaceId?: WorkspaceId, options?: StartSessionOptions): void`（`navigation.ts:98`）。`StartSessionOptions`（`navigation.ts:36-39`）：
  ```ts
  export interface StartSessionOptions extends DraftInitializationOptions {
    readonly agentPreset?: string
  }
  ```
  实现 `navigation.ts:416-447`：**同步返回 `void`**（内部异步 `openWorkspace` 的 Promise 被捕获，失败只 `console.warn` 并弹 workspace 通知）；选空白的可复用 blank Session，在导航 commit 前对 retained binding 调 `requestDraftInitialization`。没有可用 workspace 时若传了初始 prompt 会通知创建失败并 return（`431-435`）。
- `uiWorkspace` 还有 `openWorkspace(workspaceId, beforeOpen?, options?): Promise<void>`（`navigation.ts:58-62`）——这个才是返回 `Promise<void>` 的。Paper Library 若在侧栏里打开会话后想关右侧栏全屏，要自己调 `ctx.sidebarRight.exitFullscreen()`（官方 sidechat 就是这么做的：`client-ui-sidechat/src/client/control.ts:167-183`）。

### 5.2 `ctx.conversation.input.for(binding.ctx)` 的精确返回面

`SessionInput` 接口在 `packages/client/ui-conversation/src/client/contract/input.ts:86-147`（逐字合并 `InputTarget`）：

```ts
export interface InputTarget {
  beginCommand(claim: CommandClaim, span: TokenSpan): boolean
  insertReference(ref: ReferenceInsert, span: TokenSpan): boolean
}
export interface SessionInput extends InputTarget {
  insertQuote(text: string, summary?: QuoteSummary): boolean
  setDraft(text: string): void
  addAttachments(ids: readonly DraftAttachmentId[]): boolean
  addReferences(references: readonly ReferenceInsert[]): boolean
  canInsertReferences(): boolean
  removeAttachment(id: DraftAttachmentId): boolean
  pruneAttachments(ids: readonly DraftAttachmentId[]): void
  submit(mode?: InputSubmitMode, source?: 'click' | 'enter'): void
  notify(level: 'info' | 'error', text: string): void
  focus(): void
  readonly state: SnapshotStore<InputState>
}
```

逐项核实你的提问：

- **`requestDraftInitialization`**：**不在 `SessionInput` 上**，在 `SessionInputResolver`（即 `ctx.conversation.input`）上（`contract/input.ts:150-178`）：

  ```ts
  export interface SessionInputResolver {
    for(actx: Context): SessionInput
    requestDraftInitialization(binding: SessionBinding, options: DraftInitializationOptions): DraftInitializationResult
  }
  export interface DraftInitializationOptions {
    readonly prompt?: string
    readonly clearPreviousDraft?: boolean
    readonly whenDraftExists?: 'replace' | 'append' | 'keep'
  }
  export type DraftInitializationResult = 'applied' | 'preserved' | 'blocked'
  ```

  - 参数是 `(binding: SessionBinding, options)` —— **第一个参数是 binding 对象（含 `.ctx` 的那个），不是 sessionId**。
  - **同步返回字符串 `'applied' | 'preserved' | 'blocked'`，不是 Promise**（`input/hub.ts:127-132`；注释 `contract/input.ts:177`：“An initialization request never waits for a React mount or a remote catalog”）。
  - `whenDraftExists` 合法值 `'replace' | 'append' | 'keep'`；缺省 = `'keep'`，但若 `clearPreviousDraft: true` 且未传 `whenDraftExists` 则当 `'replace'`（`input/facade.ts:348-362`）。`'append'` 在已有文本后另起段落追加 prompt，附件始终保留。返回 `'blocked'` 的条件：shell 已 dispose 或处于提交锁定 phase（`facade.ts:365-367`）；binding 不是当前 retained generation 时抛错（`hub.ts:128-130`）。
  - 若目标 Session 可能还没 retained，官方做法是先用 `ctx.sessions.retain(sessionId, { source: '...', facets: { conversation: true } })` 持有，拿 `reference.binding` 调完后 `reference.release()`（官方范例：`client-ui-sidechat/src/client/control.ts:445-446` 配合 finally release；`ui-user-questions/src/client/index.ts:447` 用 `binding.ctx.get('conversation')?.input.requestDraftInitialization(binding, { prompt: text, whenDraftExists: 'append' })`）。
- **`addReferences(refs)`**：元素类型 **`readonly ReferenceInsert[]`**（从 `./draft-editor.ts` 重导出，而 `draft-editor.ts:8` 的 `ReferenceInsert` 就是 `input-trigger/src/types.ts` 里 inputTriggers `onPick` 的 `{ insert: ... }` 内层类型）——**是的，和 `inputTriggers` 返回的 `insert` 字段对象完全同构**：`{ source, ref, label, appearance?, clipboardText }`。返回 `boolean`。
  - `canInsertReferences(): boolean` 同步检查：未 dispose、`phase` 不在 `adjudicating/submitting/sending`、session 未 removed 且若是 subagent 必须 `mode === 'continuable'`、没有 composer block（`facade.ts:411-413` 加 `369-375`；其中“while a composer block is set”在 `sessionAcceptsInsertion` 内判断）。`addReferences` 内部会再自查一遍（`facade.ts:405-408`）。
- **`insertQuote(text: string, summary?: QuoteSummary): boolean`**：`QuoteSummary` 在 `ui-primitives/src/client/QuotePreview.tsx:28-37`：
  ```ts
  export interface QuoteSummary {
    readonly label: string
    readonly title: string
    readonly detail?: string | undefined
    readonly body: string
  }
  ```
  只有 `phase === 'plain'`、非空文本且 `sessionAcceptsInsertion()` 为真才接受（`facade.ts:279-280`）。
- **`setDraft(text: string): void`**：公开接口参数类型是 `string`（`contract/input.ts:104`）。实现类 `SessionInputShell.setDraft(text: DraftInput)` 虽接受 `DraftSnapshot`，但通过 `conversation.input.for()` 拿到的静态类型只有 `string` 契约。
- **`insertText` 的精确位置（重要）**：公开 `SessionInput` 接口里**没有** `insertText`！它存在于两处：
  1. **`InputActions.insertText(text: string, span: TokenSpan): boolean`**（见下，slot props 的 `inputActions` 上有）——要求先 `inputActions.captureInsertion()` 拿当前 `TokenSpan`，CAS `span.draftRev === 当前 rev` 不符就返回 `false`（`facade.ts:174-181`）。注意它是**在当前选区插入**纯文本，不是整段替换草稿。
  2. 具体类 `SessionInputShell.insertText(text, span, keepCompleting = false)` 和 scoped bail 事件 `'slash/input-insert-text'`（payload `{ text, span, continue? }`，`input/hub.ts:205-206`），属于管线内部通道；业务代码请用 `inputActions.insertText` 或 `setDraft` / `insertQuote` / `addReferences`。
- **`occurrences`、`phase` 在哪订阅**：它们都在 `InputState` 里，而 `SessionInput` 只有 `readonly state: SnapshotStore<InputState>`（**`input.occurrences`、`input.phase` 这样的直接属性在 `SessionInput` 上不存在**）。`InputState` 字段（`contract/input.ts:228-248`）：
  ```ts
  readonly draft: string            // clipboardText 投影（chip 展开成 clipboardText）
  readonly attachmentIds: readonly DraftAttachmentId[]
  readonly draftRev: number
  readonly phase: 'plain' | 'adjudicating' | 'claimed' | 'submitting' | 'sending'
  readonly claim?: { readonly name: string; readonly token: string; readonly hint?: string; readonly attachments?: boolean }
  readonly occurrences: readonly Occurrence[]
  readonly queue: InboxState['next-turn']
  ```
  非 React 订阅：`const off = input.state.subscribe(listener)`，读取 `input.state.getSnapshot().occurrences`。React 组件里直接用标准 hook prop `useInput`（见下）。`Occurrence` 字段（`contract/draft-editor.ts:118-137`）：`occurrenceId: number, source: string, ref: string, offset: number, length: number, label: string, appearance?, clipboardText: string, invalid?: boolean`。

`for(actx)` 入参约束（`input/hub.ts:117-125`）：`actx` 必须是某个 **retained Session 的会话作用域 ctx**（例如 `binding.ctx` 或 `ctx.sessions.scope(sessionId)`）。传插件根 `ctx` 会同步抛 `'conversation.input.for requires a retained Session scope'`。`SessionBinding` 结构（`api/session-controller/src/client/sessions/service.ts:107-114`）：`{ sessionId, session: SessionFace, eventSource, ctx }`。

### 5.3 Slot props 里到底有什么（`inputActions` / `useInput` / 真实 props 名）

`packages/client/ui-conversation/src/client/apply.ts:307-323` 注册了会话标准套件：

```ts
ctx.uiSession.provide({
  hooks: ['conversation', 'input'],
  props: ['inputActions'],
  resolve: (binding) => {
    ...
    return { hooks: { conversation: conversation.snapshot, input: shell.state }, props: { inputActions: shell.actions } }
  },
})
```

所以**所有 `scope: 'session'` 的 slot 组件 props 自动包含**（`contract/slots.ts:456-463` 合并 `SessionStandardProps`）：

- `sessionId: SessionId`
- `useSession(selector)`（Session 快照选择 hook，`ui-session/src/client/index.ts:148-157`）
- `useProjection`、`useAccess`（同 `ui-session` 那 4 个字段）
- `useConversation(selector)`
- **`useInput(selector)`**：订阅当前会话 `InputState` 的 selector hook，直接 `useInput(s => s.occurrences)`、`useInput(s => s.phase)`、`useInput(s => s.draft)`。
- **`inputActions: InputActions`**：`SessionMaybeStandardProps`（如 `scope: 'session-maybe'` 的 slot）则是 `inputActions: InputActions | undefined` 和返回可能 undefined 的 `useInput`（`slots.ts:465-472`）。

`InputActions` 逐字成员（`contract/input.ts:186-215`）：

```ts
export interface InputActions {
  insertQuote(text: string, summary?: QuoteSummary): boolean
  captureInsertion(): TokenSpan
  insertText(text: string, span: TokenSpan): boolean
  setDraft(text: string): void
  persistDraft(): void
  addAttachments(ids: readonly DraftAttachmentId[]): boolean
  removeAttachment(id: DraftAttachmentId): void
  pruneAttachments(ids: readonly DraftAttachmentId[]): void
  submit(): void
}
```

注意区分：

- props 里的 **`input` 不是 `SessionInput` 实例**——标准 props 里根本没有名为 `input` 或 `binding` 的字段。
- `InputZone`（`{ readonly session: SessionSnapshot; readonly input: InputState }`，`contract/slots.ts:510-513`）里的 `input` 也是 **`InputState` 数据快照**，并且只是 `conversation.input.dock` 这个特定 slot 的 owner prop（`slots.ts:342`），不是通用标准 props。

**要在 slot 组件里拿到真正的 `SessionInput` 实例**，在注册时通过 `inject` 注入闭包即可（`inject` 对 session slot 的入参是 `(sessionId)`，`ui-slots/src/client/index.ts:658-661`）：

```js
// apply(ctx) 内
ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
  name: 'conversation.input.dock',
  id: 'paper-library-insert',
  order: 10,
  inject: (sessionId) => ({
    sessionInput: () => {
      const binding = ctx.sessions.binding(sessionId)
      return binding ? ctx.conversation.input.for(binding.ctx) : undefined
    },
  }),
}, PaperLibraryDockComponent))
```

`PaperLibraryDockComponent` 收到的 props 为 `{ session, input: InputState, sessionInput, sessionId, useInput, inputActions, ... }`（`input` 来自 owner `InputZone`，是 `InputState`；读 occurrences 用 `input.occurrences` 或 `useInput(s => s.occurrences)` 均可）。

**官方 `ui-sidechat` / `ui-subagent` 的实际做法**：

- `client-ui-sidechat` 在 slot 组件里**不直接拿 binding prop**，而是解构标准 props 的 `sessionId` / `useSessions` 加上自己 `inject` 的回调：
  - `client-ui-sidechat/src/client/views.tsx:115-116`：
    ```ts
    export function SidechatInsertAction({ sessionId, useSessions, insertIntoMain, t }: ...) {
    ```
    点击时调 `insertIntoMain(sideSessionId, text)`（这是 descriptor `inject` 返回的业务函数，`mount.ts:146-148`）。
  - 回调实现里再取 binding 与 `SessionInput`（`client-ui-sidechat/src/client/control.ts:168-177`）：
    ```ts
    flushSync(() => { this.ctx.uiWorkspace.openSession(parentId) }) // 若主区未打开
    const binding = this.ctx.sessions.binding(parentId)
    const input = this.ctx.conversation.input.for(binding.ctx)
    if (!input.insertQuote(trimmed)) { ... }
    ```
- `ui-subagent`（`packages/client/ui-subagent/src/client/sidebar-chat/index.tsx:240-253`）：
  `ConversationSlotPanel({ sessionId, useSession, useConversation, useSessions, renderFactorySlot, openWorkspace }: ...)`——`openWorkspace` 来自 descriptor 的 `children: { 'sidebar.chat.conversation': { kind: 'single', scope: 'session', inject: chatInjected } }`（`303-309`），其余 `sessionId, useSession, useConversation` 全是标准 props；binding 由外层 `SessionProvider` 提供（`263-272`），组件内不需要 `binding` prop。

可直接照抄的交接片段（非 React 位置 / 命令回调里）：

```js
// 已打开（或先 openSession）会话后插入引用 chip
ctx.uiWorkspace.openSession(sessionId)
const binding = ctx.sessions.binding(sessionId)
if (binding) {
  const input = ctx.conversation.input.for(binding.ctx)
  if (input.canInsertReferences()) {
    input.addReferences([{
      source: ANNOTATION_SOURCE,
      ref: token,
      label: 'Paper p.12 note',
      clipboardText: token,
    }])
    input.focus()
  }
}

// 初始化新/已有草稿（同步返回 'applied' | 'preserved' | 'blocked'）
const status = ctx.conversation.input.requestDraftInitialization(binding, {
  prompt: '请帮我阅读这篇论文的批注',
  whenDraftExists: 'keep', // 'replace' | 'append' | 'keep'
})
```

---

## 6. `ctx.contextMenus`（右键菜单与 notify）

接口定义：`packages/client/ui-context-menu/src/client/types.ts`（Cordis `Context.contextMenus` 声明在 `client/index.ts:27-29`）。

### 6.1 `register` 与菜单项字段

`ContextMenus.register` 签名（`types.ts:138`）：

```ts
register<K extends keyof ContextMenuTargetMap>(contribution: MenuContribution<K>): () => void
```

`MenuContribution`、`MenuAction`、`MenuActionView` 逐字定义（`types.ts:72-110`）：

```ts
export interface MenuActionView {
  readonly id: string
  readonly label: string
  readonly commandId?: ShortcutCommandId
  readonly disabled?: boolean
  readonly icon?: ContextMenuIcon
  readonly danger?: boolean
  readonly separatorBefore?: boolean
  readonly afterContent?: boolean
  readonly children?: readonly MenuActionView[]
}
export interface MenuAction extends Omit<MenuActionView, 'children'> {
  readonly children?: readonly MenuAction[]
  readonly failureLabel?: string
  readonly run?: () => void | Promise<void>
}
export interface MenuContribution<K extends keyof ContextMenuTargetMap> {
  readonly id: string
  readonly target: K
  readonly order: number
  observe?(target: ContextMenuTargetMap[K]): readonly ObservableSnapshot<unknown>[]
  resolve(target: ContextMenuTargetMap[K], signal: AbortSignal): readonly MenuAction[] | Promise<readonly MenuAction[]>
}
```

对照你的问题逐项：

- 菜单项有 `id`、`label`（**字符串，不是函数**）、`commandId`（可选，`ShortcutCommandId` 类型；**只用于显示快捷键角标，选中时仍然执行本项的 `run`**，`types.ts:75` 注释）。图标 `icon` 是 `{ key: string, src?: string }`，`key` 对应 `contextMenu.icon` keyed slot（例如官方注册 `name: 'contextMenu.icon', key: 'reference.addToChat'` 配一个图标组件，见 `ui-reference/src/client/context-menu.ts:16-18`）。
- **没有 `when` 和 `onSelect`**：要隐藏就 `resolve` 返回 `[]`（或在数组里不返回该项）；要禁用就 `disabled: true`；执行回调叫 **`run?: () => void | Promise<void>`**，**`run` 不接收参数**（被点的 target 在 `resolve(target, signal)` 闭包里捕获，见 `registry.ts:165-168`）。
- **作用域不是 `region` / `surface` 字段**，而是由 **`target`（target family 名称）** 指定；菜单项只有 `disabled`、`children`（子菜单）等字段。判断更细的条件放在 `resolve` 里根据 `target`（如 `target.sessionId`）自行判断。
- `MenuContribution` 必填字段是 `id, target, order`（`order` 是**必填 number**，不提供默认值——不过漏写在 JS 运行时只是 `undefined` 参与排序变 NaN，务必写数字）。同一 `target` 下 `contribution.id` 重复会抛错（`registry.ts:44-48`）。返回幂等 disposer（`registry.ts:55-60`）；官方惯例是 `ctx.effect(() => ctx.contextMenus.register({...}), 'label')`。
- `resolve` 可以同步返回数组或返回 `Promise<数组>`；`observe?(target)` 返回的 `ObservableSnapshot` 变化时会重新调 `resolve`（`registry.ts:139-152`）。菜单关闭、插件卸载或新一轮 prepare 会 abort `resolve` 的第二参数 `signal`；每次打开有一个解析预算（Host config `resolutionTimeoutMs`，默认 1000ms，`client/index.ts:49, 83`），超时或失败的 provider 会被省略并弹失败提示（`registry.ts:128-137`）。
- 选中执行行为（`registry.ts:161-168`）：**先 `dispose()` 关闭本次菜单 occurrence**，再 `Promise.resolve(run?.()).catch(() => failed(action.failureLabel))`。`run` reject 或同步抛错时弹持久失败 toast，文案取 `action.failureLabel`（所以业务 `run` 建议写 `failureLabel` 或自己 catch）。`disabled` 或有 `children` 的行不会执行 `run`。

**内置 target families（`ContextMenuTargetMap`）**：

`ui-context-menu/src/client/types.ts:29-43` 默认定义：

```ts
session:     { sessionId, displayTitle }
file:        { sessionId, path, hostId?, line?, paneId? }
directory:   { sessionId, path, hostId? }
url:         { sessionId, url }
image:       { sessionId?, url, name?, mediaType?, path?, hostId? }
tab:         { sessionId, paneId, tab }   // tab: TabRecord, paneId: PaneId
```

其他包通过 declaration merging 扩展的（源码里已有的）：
- `'workspace'`：`{ workspaceId, path, displayTitle }`（`ui-workspace/src/client/contract/slots.ts:30-33`）
- `'sessionHeader'`：`{ sessionId }`（`ui-conversation/src/client/contract/slots.ts:28-32`）
- `'sidechat'`（`client-ui-sidechat/src/client/section.tsx:21-24`）

**没有内置 `'message'` 或 `'reference'` target kind**。聊天里的 Markdown 文件/链接/图片右键用的是 `'file'` / `'url'` / `'image'`（`ui-chat/src/client/chat/ChatView.tsx:76-87`）。

如果你想给自定义对象（例如论文引用 pill、白板节点）挂右键菜单，两种方式：

1. **扩展自定义 target family**（纯 JS 插件不需要 TS module augmentation，运行时直接传对象即可；TS 类型合并只是为了静态类型）：
   - 触发侧：slot 组件里 `getTriggerProps({ kind: 'paperRef', value: { sessionId, paperId, ... } })`，或非 React/Canvas 处直接 `ctx.contextMenus.open({ kind: 'paperRef', value: {...} }, { x: event.clientX, y: event.clientY })`。
   - 菜单侧：`ctx.contextMenus.register({ id: 'paper-lib.menu', target: 'paperRef', order: 100, resolve: (value, signal) => [{ id: 'open', label: '...', run: () => {...} }] })`。
2. **自定义 React 菜单行 slot**：`'contextMenu.content'`（`kind: 'keyed', scope: 'root'`，`key` 是 target family kind，owner props `{ target, dismiss }`，`ui-context-menu/src/client/index.ts:43`）。宿主的 `sidebar.right.tab.menu.item` 就是通过它挂进去的（见第 7 节）。

官方注册例子可直接对照：`packages/client/ui-reference/src/client/context-menu.ts:15-49`（含 `observe: () => [ctx.locale]`、`disabled`、`failureLabel`、`run` 里调 `input.addReferences`）和 `client-ui-sidechat/src/client/mount.ts:232-251`。

### 6.2 `contextMenus.notify` 精确签名

`types.ts:161-165`（逐字）：

```ts
notify(text: string, success?: boolean, action?: {
  readonly label: string
  readonly run: () => void | Promise<void>
  readonly failureLabel: string
}): void
```

- `success` **可选，默认 `false`**（实现 `client/index.ts:70`：`const notify: ContextMenus['notify'] = (text, success = false, action) => ...`）。别传字符串 tone。
- `action` 字段名确实是 `{ label, run, failureLabel }` —— 比提问猜的 `{ label, run }` **多了一个必填 `failureLabel`**（TS 类型里是 required）。`run` 返回 `void | Promise<void>`，点击时先关掉 toast 再执行 `action.run()`；若抛错或 reject，自动用 `failureLabel` 再弹一个错误 notify（`client/index.ts:73-81`）。
- **返回 `void`，没有 disposer**；内部用自增 `id` 替换当前 notice（`instance.actions.notify(...)`），再次调用会替换前一条；已关闭或被替换的 toast 点击时不会再执行 action（`index.ts:75-76`）。官方测试用法：`packages/client/ui-context-menu/tests/plugin.client.spec.ts:64`：
  `ctx.contextMenus.notify('Saved', true, { label: 'Show in folder', run: reveal, failureLabel: 'Reveal failed' })`。

### 6.3 `useContextMenu()` 与 `contextMenu.button` 的真实来源和用法

- **`useContextMenu` 不是 npm 包导出的 React hook**，而是由 `ui-context-menu` 插件通过 `ctx.slots.provideRoot({ props: { useContextMenu: () => bindings } })` 注入到**每一个 slot 作用域的全局标准 props**（`GlobalStandardProps.useContextMenu: UseContextMenu`，`client/index.ts:30-34, 151`）。`ui-primitives` 不导出它（grep 已确认）。
  - 类型 `UseContextMenu = () => ContextMenuBindings`（`types.ts:26`），`ContextMenuBindings.getTriggerProps(target, handlers?, opener?)`（`types.ts:20-22`）：
    - `target` 是 `{ kind, value }` 或返回它的 `() => ContextMenuTarget` 函数，传 `undefined` 保留原生右键菜单。
    - `handlers` 可选 `{ onContextMenu?, onKeyDown?, tabIndex? }`：已有 handler 先跑，`event.preventDefault()` 可取消菜单接管（`client/trigger.ts:19-37`）。
    - 它是普通函数，可以在循环里调；内部不创建 React Context（`README.md:30`）。
    - 在 Paper Library 的 React 组件里写：`function MyRow({ useContextMenu, ... }) { const { getTriggerProps } = useContextMenu(); return createElement('div', getTriggerProps(target, { onContextMenu: ... }), ...) }`。对 Canvas / 特殊编辑器可直接调 `ctx.contextMenus.open(target, { x, y })`。
    - **注意 iframe 边界**：Paper Library 的阅读器在 iframe 里的话，iframe 内的 `contextmenu` DOM 事件不会冒泡到父文档的元素 handler 上，需要在 iframe 内转发消息到父页面再调 `ctx.contextMenus.open`，或者把触发元素放在父文档 React 树里。

- **`contextMenu.button` 是 slot factory，不是 import 的 React 组件**：
  - 声明在 `SlotFactoryMap`（`client/index.ts:35-38`）：`{ scope: 'root'; props: ContextMenuButtonProps; inject: ContextMenuButtonInjected }`；通过 `ctx.slots.registerFactory` 注册（`client/index.ts:139-149`）。`ContextMenuButton` 组件本身没有在 `client/index.ts` 被 `export`。
  - `ContextMenuButtonProps`（`types.ts:50-62`）：`{ target: ContextMenuTarget, label: string, size?: 'sm' | 'row', opener?: string }`。
  - 在 slot 组件里用标准 `renderFactorySlot` 调用（官方 `ui-workspace/src/client/rows/Rows.tsx:238-243`）：

    ```js
    renderFactorySlot('contextMenu.button', {
      target: { kind: 'file', value: { sessionId, path: '/abs/a.pdf' } },
      label: '文件菜单',
      size: 'row',
      opener: menuOpener, // 可选，与 getTriggerProps 第 3 参数一致可共享开关状态
    })
    ```
  - 只有当 `target.kind` 在 `ctx.contextMenus.registeredKinds` 里时按钮才渲染（否则返回 `null`，`client/Button.tsx:35-36`）。

---

## 7. `sidebarRight` 其他 API

### 7.1 服务名与 `enterFullscreen()`

- 在客户端插件 `ctx` 上的服务名就是 **`ctx.sidebarRight`**（`packages/client/ui-sidebar-right/src/client/index.ts:91` 接口声明 `sidebarRight: SidebarRightController`，`index.ts:188` 通过 `ctx.reflect.provide('sidebarRight', controller)` 提供）。包名是 `@deepseek-ai/dsh-client-ui-sidebar-right`（Paper Library `package.json` 的 `dsh.client.inject` 已包含它，代码里也已直接用 `ctx.sidebarRight`，如 `src/client/index.mjs:344`）。
- 它不是所有 slot 的自动标准 prop；在 slot 组件里用要么 `apply` 闭包捕获 `ctx.sidebarRight`，要么像 Paper Library 现在这样在自己的 `inject` 里传 `sidebarRight: ctx.sidebarRight`。
- **`enterFullscreen(): void` 确实存在**，直接挂在 `ctx.sidebarRight` 上（`ui-sidebar-right/src/client/service.ts:304` 声明，`:768-771` 实现）：
  ```ts
  enterFullscreen(): void {
    const { sessionId, actions } = this.require()
    actions.setFullscreen(sessionId, true, this.host.autoFullscreen())
  }
  ```
  - 作用于**当前屏幕上的会话**（`this.mounted.getSnapshot()`，不是任意指定 sessionId）。
  - **若无挂载的会话 surface（未选会话、全局面板占据主区等），会同步抛错**：`'sidebarRight: no session surface is mounted'`（`service.ts:1015-1023`；测试 `tests/service.client.spec.ts:132` 专门断言了这一点）。稳妥调用前先判 `ctx.sidebarRight.mounted.getSnapshot() !== undefined`。
  - 折叠状态会先展开；窄视口 `autoFullscreen` 下只展开、不写死 manual fullscreen mode（测试 `tests/focus.client.spec.ts:266-270`）。
  - 相关方法：`isFullscreen(): boolean`（`service.ts:302, 761-765`）、`exitFullscreen(): void`（`service.ts:306, 774-777`）、`toggleExpanded(): void`。官方 sidechat 的退出全屏写法见 `client-ui-sidechat/src/client/control.ts:181-183`。

### 7.2 `openTab` 与 `openResource` 的 options 完整字段

接口声明 `service.ts:259, 275`，实现 `service.ts:453-474`，options 类型 `service.ts:159-216`。

**`openTab<K extends string>(kind: K, options?: SidebarRightOpenTabOptions<K>): void`**

`SidebarRightOpenTabOptions<K>`（`service.ts:213-216`）继承 `SidebarRightPlacement`（`service.ts:160-182`）：

```ts
export interface SidebarRightPlacement {
  readonly paneId?: PaneId
  readonly preferNewPane?: boolean
  readonly replaceTab?: TabId       // 注意：根 service 的 openTab 这里是 TabId 字符串，不是 boolean！
  readonly revealIfOpened?: boolean
  readonly openMode?: TabOpenMode   // 'foreground' | 'background-lazy' | 'background-eager'
}
export interface SidebarRightOpenTabOptions<K extends string = string> extends SidebarRightPlacement {
  readonly params?: SidebarRightTabParamsFor<K>
}
```

- **`openTab` 的 options 里没有 `id`，也没有 `key`**！
  - 你想要“用 key 复用临时内容实例”的 API 是旁边的 **`openContent(kind, content, options?: SidebarRightOpenContentOptions)`**：`SidebarRightOpenContentOptions` 只有 `{ key?: string, destination?: 'sidebar' | 'float' }`（`service.ts:205-210`；实现 `458-464` 生成 `sidebar://<kind>/content/<encodeURIComponent(key)>` 地址）。`openContent` 的 `content` 参数会直接作为 navigation 的 `content`/`params` 传给 tab body。
- `openTab` 打开的是已注册 **page kind**（内部地址由库自己拼成 `sidebar://<kind>`，`contract/seed.ts:33-41`，调用方不要自己拼这个地址）；`kind` 未注册会抛错（`service.ts:271` 注释）。Paper Library 当前写的 `ctx.sidebarRight.openTab('paper-library')`、`openTab('paper-library-slides', { preferNewPane: true, revealIfOpened: false, params: { project: data.id } })`（`src/client/conversation-context.mjs:325, 428`）字段都是对的。
- `revealIfOpened`：resource 类 tab 默认复用已打开的（kind, contentId），`false` 允许重复开；page tab 总是在目标 pane 内去重（`service.ts:176-178`）。
- `openMode` 三个合法值来自 `ui-dockkit/src/client/contract/types.ts:24`：`'foreground' | 'background-lazy' | 'background-eager'`（默认 `'foreground'`；`background-*` 保留列展开状态和焦点）。
- `params` 类型由 `SidebarRightTabParamsMap` 映射（未声明的 kind 静态类型只允许 `undefined`，JS 里可传任意 JSON），tab body 里通过 `useTabInfo().tab.navigation.params` 读取（`contract/slots.ts:97-102, 189`）。

**`openResource(address: string, options?: SidebarRightOpenResourceOptions): void`**

`SidebarRightOpenResourceOptions`（`service.ts:185-202`）= `SidebarRightPlacement` 全部 5 个字段 +：

```ts
export interface SidebarRightOpenResourceOptions extends SidebarRightPlacement {
  readonly kind?: string
  readonly params?: SidebarRightResourceParams
  readonly destination?: SidebarRightDestination // 'sidebar' | 'float'
}
```

- **`address` 格式**：必须是以 **`dsh-resource://`** 开头的 URI，形如 `dsh-resource://<type>/…`（常量 `RESOURCE_SCHEME = 'dsh-resource://'`，`service.ts:218-219`，doc `service.ts:256`；资源协议 key 即 `dsh-resource://` 后的 host，`resources/src/client/resources.ts:31, 42`）。不是该 scheme、或没有任何注册的 tab type 认领（globs + `canOpen`），会**同步抛错**（`service.ts:248-249`）。
- `options` 字段：`kind`（指定用哪个 tab type 打开，仍要过该 type 的 `canOpen`）、`params`（传给资源导航参数，body 里 `navigation.params` 读）、`destination`（`'sidebar' | 'float'`，`contract/slots.ts:109`）：
  - `destination: 'sidebar'`：落到默认 docked pane 并展开列；`'float'`：新建浮动面板且不改变右侧列展开状态。
  - **`destination` 一旦指定，覆盖 `paneId`、`preferNewPane`、`replaceTab`、`revealIfOpened`、`openMode`**（`service.ts:190-201` 注释）。
- 还有个**同名但不同对象**的 `tab.actions.openResource` / `tab.actions.openTab`（`SidebarRightTabActions`，`contract/slots.ts:139-167`）：那是给“已挂载 tab body 内部”用的，默认落在**本 tab 所在 pane**，其 `replaceTab?: boolean` 是布尔值。别把 `tab.actions.openTab` 的 `replaceTab: true` 写法套到 `ctx.sidebarRight.openTab` 上。
- Paper Library 现在 `openResource(address, { kind: paperTabKind, ...(title ? { params: { title } } : {}) })`（`conversation-context.mjs:446`）符合真实签名；打开 `dsh-resource://` 地址时 `kind` 可省略让 registry 按 patterns 自动匹配（官方 `ui-reference/src/client/index.ts:190` 就是 `openResource(fileAddress)` 不带 options）。

### 7.3 `sidebar.right.tab.menu.item` slot 的 descriptor / props 与 `dismiss()`

这个 slot 和上面的 `ctx.contextMenus.register({ target: 'tab', ... })` 是**两套不同的扩展位**：它是**渲染自定义 React 菜单行的组件 slot**，由 `contextMenu.content` 的 `'tab'` 分支在打开右侧栏 tab 的共享菜单时渲染（`ui-sidebar-right/src/client/index.ts:158-162`，以及 `shell/TabMenuContent.tsx:10-18`）。

- Slot 声明（`ui-sidebar-right/src/client/contract/slots.ts:89`）：
  `'sidebar.right.tab.menu.item': { kind: 'list'; scope: 'session'; owner: SidebarRightTabMenuOwnerProps }`
- **`descriptor`（注册第一项对象，`ctx.slots.register(desc, Component)`）**：
  因为是 `list` kind，遵循 `KindOptions` 的 list 分支（`ui-slots/src/client/index.ts:818-824`）+ `BaseOptions`（`870-893`）：
  - `name: 'sidebar.right.tab.menu.item'`（必填）
  - `id: string`（**必填**，不是 `key`；同一 cell 下同 `id` + 同 `priority` 抛错）
  - `order?: number`（默认 0，升序排位置）
  - `priority?: number`（默认 0；注意 list cell 也是**最低 priority 渲染**，同 id 想要替换别人用不同 priority 规则，见 `ui-slots/src/client/index.ts:1201-1205`）
  - 可选 `label`、`locale`、`inject`（session scope 的 `inject` 签名为 `(sessionId) => businessFace`）、`store`、`children`。
  - 官方测试注册例：`ui-sidebar-right/tests/seat.client.spec.tsx:1171`：
    `slots.register({ name: 'sidebar.right.tab.menu.item', id: 'test' }, (props) => ...)`。
- **props 字段**（组件实参，`PropsRuntime<'sidebar.right.tab.menu.item'>`）：
  - owner 部分（`SidebarRightTabMenuOwnerProps`，`contract/slots.ts:208-219` 逐字）：
    ```ts
    export interface SidebarRightTabMenuOwnerProps {
      tab: TabRecord
      dismiss: () => void
    }
    ```
    注意 `tab` 是 `TabRecord`（`tab.id`、`tab.kind`、`tab.contentId` 等），没有单独的 `sessionId` 在 owner 里——但 `sessionId` 会作为 **session 标准 props** 传进来（`TabMenuContent` 外层包在 `<SessionProvider session={view.reference}>` 里，`TabMenuContent.tsx:16-17`），同时也有 `useSession`、`useInput`、`inputActions`、`useContextMenu` 等标准 props。
  - `inject` 返回的业务字段也会展开到 props 上。
- **`dismiss()` 位置**：在**组件 props 上（`props.dismiss`）**，由 `TabMenuContent.tsx:17` 的 `{ renderSlot('sidebar.right.tab.menu.item', { tab, dismiss }) }` 传入——**不在 descriptor 上，也不在 `ctx.sidebarRight` 上**。注释明确要求：执行型菜单项必须自己调 `dismiss()`，因为菜单壳只自动关它自己的内置 action，不关你的自定义 React 行（`contract/slots.ts:212-218`）。

可直接照抄示例（Paper Library `.mjs`）：

```js
import { createElement } from 'react'

ctx.effect(() => ctx.slots.inject('sidebar.right.tab.menu.item', () => ctx.slots.register({
  name: 'sidebar.right.tab.menu.item',
  id: 'paper-library-send-to-chat',
  order: 100,
}, ({ tab, dismiss, sessionId }) => {
  if (!String(tab.kind).startsWith('paper')) return null // 自行按 tab.kind 判断可见性
  return createElement('button', {
    type: 'button',
    role: 'menuitem',
    onClick: () => {
      dismiss() // 必须自己关菜单
      // 再做你的动作，例如插入引用到当前会话草稿
      const binding = ctx.sessions.binding(sessionId)
      if (binding) {
        ctx.conversation.input.for(binding.ctx).addReferences([...])
      }
    },
  }, '发送到对话'))
})), 'paper-library: tab menu item')
```

（样式上可以直接仿照共享菜单行外观，或改用 `ctx.contextMenus.register({ target: 'tab', ... })` 走纯数据 `MenuAction` 路线——那样无需自己写 React DOM 和调 `dismiss()`，宿主自动画行、关菜单并在 `run` 失败时提示。）

---

## 8. 客户端打包 external 规则

### 8.1 Paper Library 当前 esbuild 配置

文件：`E:\dev\github\mappedinfo\dsh-paper-library\scripts\build.mjs:8-22`（逐字关键部分）：

```js
const packageId = '@mappedinfo/dsh-paper-library'
await build({
  entryPoints: [local('src/client/index.mjs')],
  outfile: local('lib/client.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  external: ['react'],
  banner: { js: `window.__ModuleLoader__.load({ id: ${JSON.stringify(packageId)}, factory: (require) => { var module = { exports: {} }; var exports = module.exports;` },
  footer: { js: 'return module.exports; } });' },
})
```

- 主客户端 bundle 的 `external` **只有 `['react']`**（`scripts/build.mjs:19`）。其余三个/几个 `build(...)`（`latex-editor.js`、`latex-spelling.js`、`paper-markdown.js`）是独立 IIFE 静态资产，不走插件 `__ModuleLoader__`。
- 构建脚本没有用官方 `tsdown.client.ts` 预设，因此**也没有 DSH 的 `dsh-client-bundle-purity` 检查**——任何没在 `external` 里的包（包括 `@deepseek-ai/*` 或 `react-dom`）都会被 esbuild 内联进 `lib/client.js`。内联第二份 React 渲染库或与宿主不同实例的库可能造成重复 React/hooks 或实例不一致，应小心。
- Paper Library `package.json:109-122` 的 `dsh.client` 目前只有 `platform: 'web'` 和 `inject`（包名列表），**没有声明 `dsh.client.external`**。
- 源码侧 `src/client/index.mjs:1` 用的是 `import { createElement, ... } from 'react'`（非 JSX 自动转换）。若在 `.mjs` 中写 JSX，esbuild 默认 JSX transform 会引用 `React.createElement`（需确认 `jsxFactory` 或引入 `React`）；用 automatic JSX 则需额外让 `react/jsx-runtime` 也 external。

### 8.2 宿主 loader 的 external / `require` 解析逻辑（精确依据）

工厂里的 `require(spec)` 执行链（`packages/client/modules/src/client/system.ts`）：

1. `makeRequire` 的 `resolve(spec)`（`system.ts:483-493`）：`./` 开头走本包 chunk；其余 `const id = this.resolveModuleId(spec)`，然后查 `loadCache` / `factories` / `provided` 同步物化；找不到就抛：
   `client-modules: require("<spec>") missed the module table — not a materialized module, and no registered package factory (...)`。
2. `resolveModuleId(specifier)`（`system.ts:237-246`）：
   ```ts
   private resolveModuleId(specifier: string): string {
     if (this.staticIds.has(specifier) || this.factories.has(specifier) || this.loadCache.has(specifier)
       || this.provided.has(specifier)) return specifier
     const stripped = stripClientSuffix(specifier)
     if (this.provided.has(stripped)) return specifier
     return stripped
   }
   ```
   `stripClientSuffix` 只做一件事：去掉末尾的 `/client`（`protocol.ts:243-245`）。所以 `<包名>/client` 在模块表里解析到 `<包名>` 的入口 factory。
   **例外是 `provides` 提供的模块 id**：它们只按精确字符串注册在 `provided` 表里，**没有 `/client` 别名**（`modules/README.md:90` 明确说明；代码 `system.ts:241-244`）。

**模块表 baseline 列表**（`packages/client/web/src/platform.ts:13-20` 逐字）：

```ts
export const PLATFORM_MODULES = [
  'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@deepseek-ai/cordis',
  'zod', '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
] as const
```

这些 baseline specifier 被 DSH 官方 tsdown 预设自动视为 external（`packages/client/tsdown.client.ts:667-673`），并且都已由 shell 或 `immediately: true` 行在普通插件物化前就位：

- **`react` 与 `react/jsx-runtime`**：由 `@deepseek-ai/dsh-client-ui-react` 在其 `tsdown.config.ts:4-10` 的 `provides` 中原样提供：
  ```ts
  provides: {
    'react': 'src/client/react.ts',
    'react/jsx-runtime': 'src/client/react-jsx-runtime.ts',
    'react-dom': 'src/client/react-dom.ts',
    'react-dom/client': 'src/client/react-dom-client.ts',
    '@tanstack/react-virtual': 'src/client/react-virtual.ts',
  }
  ```
  `'react/jsx-runtime'` 本身就是 `provided` map 的精确 key，`resolveModuleId('react/jsx-runtime')` 在 `system.ts:241-242` 命中第一分支原样返回，**能被正确解析**。`react-dom` 和 `react-dom/client` 同理也在 baseline 和 `provides` 里，**建议也加进 `external`**，避免打包私有 ReactDOM。前提：宿主 Web composition 挂载了 `@deepseek-ai/dsh-client-ui-react`（标准 web 组合默认挂载；官方 README 指出自定义替换组合若删掉它会报 `require("react/jsx-runtime") missed the module table`，见 `ui-react/README.md:12`）。
- **`@deepseek-ai/dsh-client-ui-primitives/client`**：
  - 包 `package.json:21-24` 导出 `./client` → `./lib/client.js`，且 `dsh.client.immediately: true`（`package.json:30-35`）。
  - 它自身 client bundle 的注册 id 是裸包名 `'@deepseek-ai/dsh-client-ui-primitives'`（factory 在模块表里的 key 也是裸包名）。
  - 因此当 bundle 里执行 `require('@deepseek-ai/dsh-client-ui-primitives/client')` 时：`resolveModuleId` 查不到 `/client` 的精确 key，就 `stripClientSuffix` 成裸包名并命中其 factory（`system.ts:240-245`；`modules/README.md:43` 明确写了“`<id>/client` and the bare id resolve to the same exports”）。
  - 写裸包名 `'@deepseek-ai/dsh-client-ui-primitives'` 也同样命中同一个模块记录。
  - `lib/client.js` 由 `src/client/index.ts` 打包（官方 `clientBundle` 默认 `clientEntry = 'src/client/index.ts'`，`tsdown.client.ts:177`），`Icon*` 图标、`Tag`、`Button`、`ReferenceChip`、`QuotePreview` 等组件均从 `src/client/index.ts` 导出（如 `ui-primitives/src/client/index.ts` 导出各原子组件）。

**结论与给 Paper Library 的改法建议**（仅说明配置改法，本次未改文件）：

1. 在源码 `.mjs` 里直接写标准 ESM import（不要手写裸 `require`，因为源码是 ESM）：
   ```js
   import { ReferenceChip, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
   import { createElement, useSyncExternalStore } from 'react'
   import { jsx } from 'react/jsx-runtime' // 仅在真的用到时
   ```
2. 在 `E:\dev\github\mappedinfo\dsh-paper-library\scripts\build.mjs:19` 把 esbuild `external` 扩为（`'/client'` 后缀或裸包名都可被 loader 解析，但 esbuild 的 `external` 字符串是精确匹配，**写哪个 import 路径就得把哪个字符串放进 `external`**）：
   ```js
   external: [
     'react',
     'react/jsx-runtime',
     'react-dom',
     'react-dom/client',
     '@deepseek-ai/dsh-client-ui-primitives',
     '@deepseek-ai/dsh-client-ui-primitives/client',
   ],
   ```
   这样 esbuild 会把这些 import 编译成 bundle 内的 `require("...")` 调用，由 `__ModuleLoader__` 的工厂参数 `require` 接住并从共享模块表取实例。
3. 可选但推荐：在 Paper Library `package.json` 的 `dsh.client` 里加：
   `"external": ["@deepseek-ai/dsh-client-ui-primitives/client"]`（或裸包名）。
   作用：宿主组合图把 external 写进 `row.external`（`modules/src/index.ts:59, 535`），浏览器端 `arriveGraphRow` 会在加载 Paper Library 前确保这些 external 对应的图行先 arrive（`client/system.ts:417-422`，内部同样用 `resolveModuleId` 把 `/client` 归一成裸包 id）。其实因为 `ui-primitives` 是 `immediately: true` 的 baseline 包，不加 `dsh.client.external` 也已经能同步 `require` 到；加上只是让依赖关系在图里更显式。注意 `dsh.client.external` 里**不要**写 `'react'` 或 `'react/jsx-runtime'` 以外的非 baseline 包而不提供对应 client 行——组合校验会报缺失 supplier；`react` / `react/jsx-runtime` 本身就是 baseline 不需要声明。
4. **不要**为了拿图标/组件去 import 宿主 `ui-conversation`、`ui-commands` 等插件包的值代码：那些包大多不是 baseline `PLATFORM_MODULES`（`ui-conversation` 不在 `PLATFORM_MODULES` 列表里），不声明 `dsh.client.external` 时若被 esbuild `external` 掉，运行时会报 `missed the module table`；若不打 external 又会内联一份私有副本。宿主交互统一走 `ctx.conversation`、`ctx.uiConversation`、`ctx.commandUi` 等 Cordis 服务，组件原子走 ui-primitives 即可。

resume_hint: Continue with Agent(resume="agent-11", prompt="..."). Use agent_id only; do not set subagent_type. The subagent retains its prior context; redo any unfinished tool call if its result was lost.
