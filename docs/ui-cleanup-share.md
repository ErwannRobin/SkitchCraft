# UI clean-up + Share from the export sheet (contract)

User requests (2026-11-22):

1. The left tool strip must not move whatever tool is picked. The size well is always shown, greyed out when the tool has no size.
2. The size well icon must say "size": show the current tool's own icon at different sizes.
3. With no image open, no tool is picked and none can be picked: the whole strip is greyed out.
4. Remove the performance HUD (status bar button, ⇧⌘H, command, overlays).
5. Remove the top-right hamburger menu (New window / New from clipboard / Settings stay in the native menu and ⌘K).
6. Simple mode (Advanced switch off): the header shows only the emoji/stickers panel button. Info, History and Notifications buttons only in Advanced mode.
7. Remove the Copy button from the header; Copy moves into the export sheet.
8. The export sheet shows (or estimates) the size of what will be written, for every choice.
9. The export sheet can send the picture: system services (AirDrop, Mail, Messages, Notes, Photos… — macOS), common social networks, cloud providers.

> Changed by issue #306: the sheet below is now two sheets, Save As (formats) and Export (share tiles). See
> "Save semantics" in [p0-completion.md](p0-completion.md).
>
> Added by issue #327: the destinations used most are one-click buttons next to Share and come first in the Export
> sheet (`app/src/session/shareUsage.ts`). See the same section.

## Ownership

| Owner | Files |
|---|---|
| A (Rust + backend) | `app/src-tauri/src/share.rs`, new `app/src-tauri/src/cloud.rs`, `app/src-tauri/src/lib.rs` (register), `app/src/lib/backend.ts` |
| B (palette) | `app/src/ui/ToolPalette.tsx`, `app/src/ui/sizeGlyphs.tsx` (+ test), palette rules in `app/src/styles.css` (`.palette…` only) |
| D (export sheet) | `app/src/session/ExportSheet.tsx`, `app/src/session/session.css`, `app/src/session/useSave.ts`, new `app/src/session/sendTargets.ts` (+ test) |
| main thread | `App.tsx`, `TopBar.tsx`, `StatusBar.tsx`, `ImageCanvas.tsx`, `commands.ts`, `ShortcutsSheet.tsx`, HUD css, i18n |

Commits and translations follow [CLAUDE.md](../CLAUDE.md). No new npm/cargo dependencies. Strings go through `t('English text')` and are translated in every locale file.

## A — backend

```ts
// lib/backend.ts, Backend interface (optional members: absent = not offered)
export interface ShareService { title: string; /** data:image/png;base64,… 36 px, or null */ icon: string | null }
export interface CloudFolder { id: 'icloud' | 'dropbox' | 'gdrive' | 'onedrive' | 'box' | string; name: string; path: string; icon: string | null }
shareServices?(): Promise<ShareService[]>;   // tauri: invoke('share_services'); macOS only, [] elsewhere
cloudFolders?(): Promise<CloudFolder[]>;     // tauri: invoke('cloud_folders')
```

- `share_services`: reuse `share::services()` (already probes with a tiny PNG); icon → PNG → base64 data URL (crate `base64` 0.22 is a dependency). Run on the main thread if AppKit requires it (`share_file` shows the pattern).
- `cloud_folders`: existing directories only, de-duplicated, in this order: iCloud Drive (`~/Library/Mobile Documents/com~apple~CloudDocs`), then every `~/Library/CloudStorage/*` entry (Dropbox*, GoogleDrive-*, OneDrive*, Box*; id by prefix, name = provider name, plus the account part when there are several of one provider, e.g. "Google Drive (me@x.com)"; for Google Drive use the "My Drive" subfolder when present), then legacy `~/Dropbox`, `~/Google Drive`, `~/OneDrive*`, `~/Box`. Windows: `%USERPROFILE%\OneDrive*`, `\Dropbox`, `\iCloudDrive`, `\Google Drive`, `\Box`. Icon on macOS: `NSWorkspace.iconForFile` (36 px PNG data URL), else null. Unit-test the pure classification (dir name → id/name).
- Mock backend: `shareServices` → AirDrop, Mail, Messages, Notes, Photos (icon null); `cloudFolders` → iCloud Drive and Dropbox with fake paths under `/mock/`.

## B — palette

- `ToolPalette({ annot, disabled })`: `disabled` (no image) → every tool button, both colour wells and the size well are `disabled` (native attribute) and greyed; no tool shows as pressed (`aria-pressed=false`); popovers can't open.
- The size well is always rendered (fixed slot) so nothing in the strip moves. When `sizeContext(...)` is null it is disabled + greyed, title `t('Size: not for this tool')`.
- New size icon: the well shows the current tool's own glyph twice, small and big (the "A A" convention of font-size buttons), with the current step's short letter (S, M, L, XL, XXL) as a tiny caption. The flyout shows the tool's own glyph at 5 scales (S smallest → XXL full). "The tool" = the selection's kind when there is one (arrow, line, pen, highlighter, rect/ellipse → its shape, text, marker/stamp, emoji → a smiley glyph), else the active tool + its variant. Keep `SizeGlyph`/`SizeChips` (used by the floating context bar) working.
- Export a helper from `sizeGlyphs.tsx` that maps a `SizeContext`/subject to the glyph to draw, and unit-test it.

## D — export sheet + send

```ts
// session/sendTargets.ts
export type SendGroup = 'copy' | 'system' | 'social' | 'cloud';
export interface SendTarget { id: string; group: SendGroup; label: string; icon: string | null; /** brand colour for the monogram when there is no icon */ tint?: string; monogram?: string; /** why it is unavailable (disabled, shown as tooltip) */ reason?: string }
export interface SocialSite { id: string; label: string; url: string; tint: string; monogram: string }
export const SOCIAL: SocialSite[];  // X, Facebook, Instagram, LinkedIn, Reddit, Bluesky, Threads, WhatsApp, Pinterest (compose / create pages, https only)
/** ids: 'copy' | `system:${title}` | `social:${id}` | `cloud:${path}`; a social site whose name a system service already has (e.g. WhatsApp) is dropped */
export function buildSendTargets(o: { canCopy: boolean | string; services: ShareService[]; clouds: CloudFolder[] }): SendTarget[];
export function parseSendId(id: string): { kind: 'copy' } | { kind: 'system'; title: string } | { kind: 'social'; site: SocialSite } | { kind: 'cloud'; path: string } | null;
```

- `ExportSheetProps` gains `send?: SendTarget[]` and `ExportExtra` gains `estimate?: () => Promise<number>`. `ExportChoice` gains `send?: string` (a target id). A "Send to" section under the formats lists the targets as tiles (icon or monogram + label; grouped: Copy, system, social, cloud, small group captions). Clicking a tile resolves `onSubmit({ ...currentChoice, send: id })`: the current picture options (or `extra`) travel with it, so the shared file uses the chosen format and quality.
- Sizes: every format card shows "≈ 1.2 MB" (its own estimate: picture formats at the current quality/lossless where they apply, else the defaults; computed one at a time, the selected one first, debounced like today, cached by options key, nothing shown on failure). Extras show `bytes` or their `estimate()`. The summary line keeps the selected one.
- `useSave`: deps gain `sendTargets?(): Promise<SendTarget[]>` (built by App) and `send?(choice: ExportChoice): Promise<boolean>` (performed by App). `saveAsItem` passes `send` to the sheet; when the choice has `send`: `cloud:` targets are handled in useSave (native save dialog opened at `<cloud path>/<suggested name>`, then the normal write); everything else calls `deps.current.send(choice)`.
- Keep the arrow-key navigation over format cards working (tiles are separate buttons, not radios).
- Tests: `sendTargets.test.ts` (ids round-trip, de-dup with system services, https only, disabled copy reason).
