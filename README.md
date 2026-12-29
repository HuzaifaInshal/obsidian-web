# Obsidian Web

A browser-based, Obsidian-Desktop-style Markdown vault backed by a **private GitHub repository**. Built with Next.js (App Router), TypeScript, Tailwind CSS v4, Auth.js v5, CodeMirror 6, and a zero-knowledge client-side encryption layer for `.mdenc` notes.

Every save, rename, delete and folder creation is committed straight to your GitHub vault repository through `@octokit/rest`. Only one allow-listed GitHub account can open the vault.

---

## Features

### Workspace shell (Obsidian dark palette)

- **44px ribbon** — Quick Switcher, Global Search, New Note, New Encrypted Note, Graph View, and Settings / Vault Sync.
- **Collapsible, resizable left sidebar** — vault file tree (hidden paths such as `.obsidian`, `.git`, `node_modules` are never shown) with a lock icon beside `.mdenc` files, an inline filename filter, and a Search tab.
- **Multi-tab workspace** — open many notes at once; tabs show encrypted/lock state, an unsaved dot, a saving pulse, and a close button.
- **Note header** — folder breadcrumbs, Edit / Split / Reading view switcher, context-sensitive Encrypt / Decrypt / Lock button, bookmark toggle, Save button, right-sidebar toggle and a **More** menu (Bookmark note, Copy note link, Copy wikilink, Rename / move, Delete).
- **Right sidebar** — **Backlinks** (with highlighted match snippets), **Outline** (clickable headings), and **Tags** (clickable `#tags`).
- **24px status bar** — backlink count, word count, character count, sync state (`Saved`, `Unsaved changes`, `Committing...`, `Loading…`, `Load failed`) and Logout.
- **Top loading progress bar** — a bprogress/NProgress-style gradient bar animates at the top of the workspace whenever the vault tree, a note or a save is loading, then snaps to complete and fades out.
- **Shareable note URLs** — the address bar always reflects the active note (`/note/folder/Note.md`, URL-encoded for spaces/Unicode); copy or share it to open that note directly. Browser back/forward moves between notes and the homepage.
- **Mobile support** — under 1024px both sidebars become overlay drawers with safe-area insets, larger touch targets, 16px editor/form text (prevents iOS focus zoom) and layouts verified down to 320px wide.
- Palette: chrome `#1e1e1e`, editor `#181818`/`#1e1e1e`, borders `#262626`, elevated `#2f2f2f`, text `#dadada`, muted `#999999`, accents `#7c3aed` / `#8b5cf6` / `#7f6df2`.

### Bookmarks & vault homepage

- The ribbon logo opens the **vault homepage** (`/`), which shows quick actions (new note, new encrypted note, quick switcher, graph view) and a **Bookmarked notes** grid with note titles, folder paths, encrypted lock badges and one-tap open/remove controls.
- Bookmark/unbookmark a note from the note header (bookmark icon or **More → Bookmark note**). Bookmarks are stored **only in this browser's `localStorage`** (`obsidian-web:bookmarks:v1`) — they are never committed to GitHub.
- Bookmarks persist across reloads, update when a note is renamed, are cleaned up when a note is deleted, and tolerate missing paths (e.g. after a GitHub-side change).
- New unsaved notes live at `/` while they have no GitHub path; once saved they get their own `/note/...` URL.

### Editor & Markdown rendering

- **CodeMirror 6** Markdown editor with an Obsidian-dark theme, Markdown syntax highlighting (including fenced code languages), line wrapping, line numbers, fold gutter, bracket matching, multi-cursor/rectangular selection, undo history and active-line highlighting.
- **`react-markdown`** preview with:
  - GitHub-Flavored Markdown (`remark-gfm`) — tables, task lists, strikethrough, autolinks.
  - LaTeX math via `remark-math` + `rehype-katex`.
  - **Syntax-highlighted code blocks** (`rehype-highlight`) with language label and copy button.
  - **Mermaid diagrams** rendered client-side (loaded on demand).
  - **Read-only Dream Tables** for Obsidian `dreamtable` fenced blocks: the YAML table format is parsed and rendered as a real table with merged cells (`merges`), colors and per-cell styles, alignment/vertical alignment, padding/line-height/font overrides, border settings, column widths, collapsible headers, frozen rows/columns with sticky offsets, `maxHeight`/`maxWidth` scroll boxes, and inline Markdown cells (bold/italic, links, images, task lists, math and clickable `[[wikilinks]]`). Invalid blocks show the plugin-style error list instead of breaking the note. Editing the table in the visual grid is not supported — the code block stays untouched in the editor and GitHub.
  - **Excel Lite spreadsheets**:
    - Full `.sheet.md` / `.univer.md` files (or any note with `excel-lite` / `excel-pro-plugin` frontmatter) open in a dedicated spreadsheet editor: multiple sheet tabs (add/rename/delete), inline cell editing, formula bar, keyboard navigation, copy/paste TSV, frozen panes, merged cells, row/column sizes, hidden rows/columns, styles (bold/italic/underline/strikethrough, font size, text/fill colors, alignment, borders, number formats) and lazy loading controls for large sheets.
    - Formulas are recalculated in the browser with support for common functions (`SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `IF`, `SUMIF`, `COUNTIF`, `VLOOKUP`, `HLOOKUP`, `MATCH`, `INDEX`, `TEXT`, `DATE`, arithmetic/comparisons and cross-sheet references) plus Excel-style number/date formatting.
    - Edits are written back to the ```` ```sheet ```` block using the same `IWorkbookData` JSON and `excel-lite: parsed` frontmatter the Obsidian plugin expects, preserving unknown fields so files round-trip safely. Malformed sheets show an error screen with a raw Markdown editor fallback.
    - Inside ordinary notes, ```` ```sheet ```` fenced blocks render as a read-only preview with formulas, styles, merges, frozen panes and multi-sheet tabs.
  - **Foldable callouts** (`> [!info]`, `[!note]`, `[!tip]`, `[!warning]`, `[!faq]-` collapsed, `[!note]+` expanded, plus custom titles) rendered as `<details>`/`<summary>`.
  - **Clickable wikilinks** — `[[Note]]`, `[[Note|Alias]]`, `[[Note#Heading]]`, `[[folder/Note]]`. Opens an existing note at the right heading/line, or prompts to create a missing note.

### Zero-knowledge encrypted notes (`.mdenc`)

- All encryption/decryption happens **in the browser** using Web Crypto; passwords and plaintext never reach the server, are never put in URLs, cookies, `localStorage` or logs.
- **AES-256-GCM** with a **fresh 16-byte random salt** and **fresh 12-byte random IV on every save**, key derived with **PBKDF2-HMAC-SHA256, 200,000 iterations**.
- `.mdenc` files are stored on GitHub in this exact JSON envelope:

  ```json
  { "v": 1, "alg": "AES-256-GCM", "salt": "<base64>", "iv": "<base64>", "data": "<base64>" }
  ```

- **Locked note screen** — password prompt only; the raw ciphertext JSON is never displayed. Wrong passwords wipe the input, show an inline error and let you retry.
- **Unlocked banner** — `Decrypted in memory — Lock note when done`, with a **Lock** button that wipes the plaintext and password from memory. Closing the tab or locking discards in-memory plaintext.
- **Auto re-encryption** — saving an unlocked `.mdenc` note re-encrypts with a fresh salt and IV before committing.
- **New encrypted notes** require a filename and password (minimum 8 characters, confirmed) and are created in memory until you save.
- **Inline encrypted selections** — in the editor:
  - Select text → the header button becomes **Encrypt** → the selection is replaced by a fenced block:

    ````markdown
    ```mdenc
    { "v": 1, "alg": "AES-256-GCM", "salt": "...", "iv": "...", "data": "..." }
    ```
    ````

  - Place the cursor inside (or select) an `mdenc` fenced block → the button becomes **Decrypt** → enter the password to replace the block with its plaintext in the editor.
  - In preview, each `mdenc` block is an **encrypted snippet widget** that decrypts in memory behind a password prompt and can be re-locked.
- The API refuses to commit plaintext to any `.mdenc` path (it only accepts a valid encrypted envelope).

### Security & auth

- **Auth.js v5 (`next-auth` beta)** GitHub OAuth with `repo read:user` scopes. No static `GITHUB_TOKEN` or `APP_PASSWORD` is used anywhere.
- `signIn` rejects any GitHub login that does not case-insensitively match `ALLOWED_GITHUB_USERNAME` (returns `false`); rejected accounts are sent to `/unauthorized`.
- The GitHub `access_token` is persisted **only** inside Auth.js's encrypted, HttpOnly session JWT. It is **not** copied onto the session, so it never reaches the browser UI.
- **Expiring GitHub OAuth tokens** (GitHub's default for new OAuth apps: 8-hour access tokens): the `refresh_token` and expiry are stored in the same encrypted 30-day session JWT. When the access token is about to expire, data routes return `401 REFRESH_REQUIRED` without touching the session cookie. The browser API client then calls `POST /api/auth/refresh` once (single-flight in the page and serialised across tabs with `navigator.locks`), the server exchanges the refresh token, re-encrypts the session JWT and sets the new cookie on the refresh response, and the client retries the original request transparently. Keeping refresh out of the individual data routes avoids parallel requests racing to rotate GitHub's one-time refresh token, which previously looked like an authorization expiry after GitHub's 8-hour access-token lifetime. Middleware reads the JWT with `getToken` and never re-issues cookies, so it cannot overwrite a freshly refreshed session. Transient GitHub/network failures return `503 REFRESH_UNAVAILABLE` without clearing the session; if GitHub rejects the refresh token (expired, revoked, or the OAuth app was recreated), the dead session cookie is cleared and the UI sends you to `/login?error=SessionExpired`. Existing sessions created before this handling was added must sign in once more to pick up a refresh token.
- `src/middleware.ts` guards every page and API route except `/api/auth/*`, `/api/manifest`, `/login`, `/unauthorized` and static PWA assets (`/sw.js`, `/manifest.webmanifest`, `/offline.html`, favicon/icons):
  - unauthenticated page requests redirect to `/login`;
  - unauthenticated `/api/*` requests return `401`;
  - authenticated allow-listed users visiting `/login` or `/unauthorized` are sent to `/`.
- Every vault API handler independently calls `requireVaultAuth()` (`auth()` + allow-list check + server-side token extraction), so protection never relies on middleware alone. `/api/manifest` is the only public API route and only echoes the title/canonical URL of the validated `path` query parameter (no vault data).
- All vault paths are validated (no `..`, no absolute paths, no hidden dot-segments, no reserved folders), and hidden paths are filtered from the tree, search, graph and backlinks.

### Graph view

- `GraphModal` fetches `GET /api/search?graph=1`, builds a deterministic force-directed layout in the browser, renders an interactive SVG (nodes sized by degree, hover highlights neighbors, click opens the note) and shows stats (notes, links, hidden encrypted files, truncation).
- Encrypted `.mdenc` files are never decrypted or indexed for the graph, search or backlinks.

### Installable PWA (whole workspace + per-note apps)

- **Whole workspace app** — `/manifest.webmanifest` (`src/app/manifest.ts`) declares **Obsidian Web** (`short_name: Obsidian`), `start_url: /`, `scope: /`, standalone display and 192/512/maskable icons. Installing from the homepage or login screen creates the main vault app.
- **Per-note apps** — every note page (`/note/...`) links its own manifest at `/api/manifest?path=...`. The manifest's `name` and `short_name` are the note's title-cased basename (e.g. `auths.md` → **Auths**, `notes/idea.md` → **Idea**), and its `start_url`, `scope` and `id` are that note's URL. Installing from a note therefore adds a separate home-screen app named after the note that opens that note directly, without hijacking links to other notes. iOS uses `apple-mobile-web-app-title` for the home-screen label.
- **Metadata** — the document title is `<NoteTitle> · Obsidian Web` on note pages and `Obsidian Web` on the homepage; `theme-color` is `#1e1e1e`, `viewport-fit=cover` supports notched devices, and `apple-touch-icon` / dialog icons are generated PNGs in `public/icons/`.
- **Offline shell** — `public/sw.js` is registered from the root layout (`ServiceWorkerRegister`). It precaches the offline page, manifests, icons and favicon; serves static/manifest assets cache-first, `/_next/static/` network-first, and navigations network-first with `public/offline.html` as the offline fallback. API responses are never cached, so vault data is not stored in the service worker cache.
- **Install notes** — installing requires HTTPS (Vercel provides it; `localhost` is treated as secure). Per-note manifests are intentionally fetchable without cookies for the browser's installability checks; they only echo a title derived from the validated path and contain no vault data. The note page itself remains login-protected, so a freshly installed note app asks you to sign in on first launch.

**Install on mobile / desktop:** open the deployed site (or the specific note, e.g. `/note/auths.md`), sign in, then choose **Add to Home Screen** (iOS Safari share sheet / Android Chrome menu) or the install icon in desktop Chrome/Edge. Installed note apps appear as `Auths`, `Idea`, etc.; the homepage install appears as `Obsidian`.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/⌘ + O` | Quick Switcher (fuzzy note search) |
| `Ctrl/⌘ + S` | Save / commit the active note |
| `Ctrl/⌘ + E` | Toggle Edit ↔ Reading view |
| `Ctrl/⌘ + \` | Toggle the left sidebar |
| `Ctrl/⌘ + Shift + F` | Global search |
| `Esc` | Close modal / menu / mobile drawer |

On macOS use `⌘` in place of `Ctrl`. Workspace shortcuts pause while a dialog is open.

---

## Tech stack

- **Next.js 16** (App Router, Turbopack) + **React 19** + **TypeScript** (strict, `noUncheckedIndexedAccess`)
- **Tailwind CSS v4** (`@tailwindcss/postcss`)
- **Auth.js v5** (`next-auth@5.0.0-beta`)
- **@octokit/rest** (GitHub Git Trees / Contents APIs)
- **CodeMirror 6** (`@codemirror/lang-markdown`, `@codemirror/language-data`, etc.)
- **react-markdown**, `remark-gfm`, `remark-math`, `rehype-katex`, `rehype-highlight`, `mermaid`, `highlight.js`, `katex`
- **lucide-react** icons

---

## Getting started

### Prerequisites

- Node.js **>= 20.9** (developed on Node 24)
- A **private GitHub repository** to use as the vault (it can be empty — a README commit is fine).
- A **GitHub OAuth App** and the GitHub username that will be allowed in.

### 1. Create the private vault repository

Create a private repository, e.g. `your-username/vault`. Optionally add Markdown notes. The allow-listed account must have **write access** (owner or collaborator) because the app commits through the GitHub Contents API using that user's OAuth token.

### 2. Create a GitHub OAuth App

Go to <https://github.com/settings/developers> → **New OAuth App**:

- **Application name**: anything, e.g. `Obsidian Web`.
- **Homepage URL**: `http://localhost:3000` (for local dev) or your Vercel URL in production.
- **Authorization callback URL**:
  - Local: `http://localhost:3000/api/auth/callback/github`
  - Production: `https://<your-vercel-domain>/api/auth/callback/github`

You can add only one callback URL per OAuth App, so create a second OAuth App for production or edit the callback URL before deploying.

Copy the **Client ID** and generate a **Client secret**.

> **Expiring user tokens:** GitHub issues 8-hour access tokens (plus a refresh token) when the OAuth App's **Expire user authorization tokens** option is enabled (the default for new OAuth Apps). You can leave it enabled — the app refreshes tokens automatically before they expire. If you sign in *before* changing this setting, or the OAuth App was recreated, sign out and sign in once so the session stores a valid refresh token.

### 3. Configure environment variables

Copy `.env.example` to `.env.local` and fill it in:

| Variable | Required | Description |
| --- | --- | --- |
| `AUTH_SECRET` | Yes | Auth.js v5 secret used to encrypt the session JWT. Generate with `npx auth secret` or `openssl rand -base64 32`. |
| `AUTH_GITHUB_ID` | Yes | GitHub OAuth App Client ID. |
| `AUTH_GITHUB_SECRET` | Yes | GitHub OAuth App Client Secret. |
| `ALLOWED_GITHUB_USERNAME` | Yes | The single GitHub **login** (username, not email) allowed to open the vault. Case-insensitive. |
| `GITHUB_OWNER` | Yes | Owner (user or org) of the private vault repository. |
| `GITHUB_REPO` | Yes | Name of the private vault repository. |
| `GITHUB_BRANCH` | No | Branch to read from and commit to. Defaults to `main`. |

`ALLOWED_GITHUB_USERNAME` is checked against the GitHub `login` in the OAuth profile; if the vault repo is owned by an organization, set `GITHUB_OWNER` to the organization and make sure the allow-listed user can push to `GITHUB_REPO`.

### 4. Install and run locally

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. You will be redirected to `/login`; click **Continue with GitHub**.

> **Note:** Web Crypto (`crypto.subtle`) works on `http://localhost` and on HTTPS deployments. If you expose the dev server on a LAN IP over plain HTTP, encrypted notes will show a Web Crypto unavailable error until you use HTTPS or localhost.

### 5. Verify

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint .
npm run build       # production build
npm start           # serve the production build
```

---

## Deploying to Vercel

1. Push this project to a Git repository (private is fine).
2. In Vercel, **Add New → Project** and import the repository. Framework preset **Next.js** is detected automatically; no build command changes are needed (`npm run build`).
3. Before or after the first deploy, open **Project → Settings → Environment Variables** and add the variables from the table above for **Production** (and Preview/Development if desired):
   - `AUTH_SECRET` — e.g. `openssl rand -base64 32`
   - `AUTH_GITHUB_ID`
   - `AUTH_GITHUB_SECRET`
   - `ALLOWED_GITHUB_USERNAME`
   - `GITHUB_OWNER`
   - `GITHUB_REPO`
   - `GITHUB_BRANCH` (optional, default `main`)
4. Deploy. Note the production URL (e.g. `https://obsidian-web-you.vercel.app`).
5. In the GitHub OAuth App settings, set:
   - **Homepage URL**: `https://obsidian-web-you.vercel.app`
   - **Authorization callback URL**: `https://obsidian-web-you.vercel.app/api/auth/callback/github`
   If you use a separate production OAuth App, update `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` in Vercel and redeploy.
6. Visit `https://<your-domain>/login` and sign in with the allow-listed GitHub account. Try any other account to confirm it lands on `/unauthorized`.

No extra Vercel configuration (cron jobs, databases, storage) is required. The vault tree and Git blobs are cached briefly in the serverless function's memory; every mutation invalidates the tree cache and subsequent loads fetch fresh data from GitHub.

### Notes for Vercel

- GitHub Contents API commits work with files up to ~1 MB. The app rejects notes larger than 950,000 bytes before base64 encoding; binary files over the limit can still be seen in the tree but cannot be opened.
- Search/graph calls can scan several hundred blobs on a cold cache and are subject to GitHub rate limits. The search route sets `maxDuration = 30`; blob caching makes repeat searches fast while the function instance stays warm.
- Auth.js sets the `__Secure-` session cookie on HTTPS; middleware and `requireVaultAuth`/`refreshVaultSession` read the token using `getToken` with the matching secure-cookie mode (falling back to the other cookie flavour if a proxy changes the request protocol).

---

## API routes

All routes below except `GET /api/manifest` require an authenticated, allow-listed session; otherwise they return `401` JSON. Errors are `{ "error": "...", "code"?: "..." }` with an appropriate status.

| Route | Description |
| --- | --- |
| `POST /api/auth/refresh` | Refreshes an expiring GitHub access token using the refresh token stored in the encrypted session JWT and sets the re-encrypted session cookie. Called by the browser API client after `401 REFRESH_REQUIRED`; returns `401` and clears the session when GitHub rejects the refresh token, or `503` on transient failures. |
| `GET /api/tree` | Recursive Git tree of the vault branch, filtered to exclude hidden paths. Supports `?refresh=1` to bypass the in-memory tree cache. |
| `GET /api/file?path=...` | Reads and decodes a file (detects binary files). Returns content plus the blob `sha` needed for updates/deletes. |
| `PUT /api/file` | Body `{ path, content, sha?, message? }`. Creates (no `sha`) or updates a file on GitHub. `.mdenc` paths must contain a valid encrypted envelope. |
| `DELETE /api/file` | Body `{ path, sha?, message? }`. Deletes a file via GitHub. |
| `GET /api/search?q=...` | Filename/path matches. Add `content=1` to also search note contents (encrypted notes are skipped). Optional `limit` (1–200, default 60). |
| `GET /api/search?backlink=Title` | Notes that contain a `[[Title]]` wikilink, with match snippets (code blocks ignored). |
| `GET /api/search?graph=1` | Wikilink graph: nodes (Markdown files) and deduplicated links. |
| `GET /api/manifest?path=...` | Public per-note PWA manifest. Returns name/short_name from the note title, `start_url`/`scope`/`id` as the note URL, and app icons. Rejects invalid/hidden paths with `404`; never returns vault data. |

Rename/move is implemented client-side as create-at-new-path followed by delete-of-old-path, with rollback if the delete fails.

---

## Project structure

```text
src/
  app/
    layout.tsx                 Root layout, PWA metadata/icons, SW registration, CSS
    manifest.ts                Root PWA manifest (/manifest.webmanifest)
    globals.css                Tailwind v4 import, theme tokens, Obsidian + mobile styling
    (vault)/
      layout.tsx               Shared authenticated workspace shell (keeps tabs alive)
      page.tsx                 Vault homepage route `/` (bookmarks dashboard)
      note/[...path]/page.tsx  `/note/<encoded path>` route with per-note metadata/manifest
    login/page.tsx             GitHub sign-in screen
    unauthorized/page.tsx      Rejected-account screen
    actions.ts                 Server actions: signInWithGitHub, signOutFromVault
    api/
      auth/[...nextauth]/route.ts
      tree/route.ts            GET vault tree
      file/route.ts            GET / PUT / DELETE file
      search/route.ts          GET search / backlinks / graph
      manifest/route.ts        Public per-note PWA manifest
  auth.ts                      Auth.js v5 config (GitHub provider, signIn, jwt/session)
  middleware.ts                Route protection for pages + APIs
  types/
    vault.ts                   Shared API + workspace types
    next-auth.d.ts             JWT/session type augmentation
  hooks/useMediaQuery.ts       Responsive hook
  lib/
    crypto.ts                  Client zero-knowledge AES-256-GCM + PBKDF2 helpers
    paths.ts                   Path validation, tree building, wikilinks, note URLs/titles
    bookmarks.ts               localStorage bookmark store (useSyncExternalStore)
    markdown.ts                Outline, tags, word/char counts
    dreamtable.ts              Dream Table YAML parser/validator + style resolver
    excellite.ts               Excel Lite workbook parser/serializer + editing helpers
    excellite-formula.ts       Spreadsheet formula tokenizer/parser/evaluator
    excellite-format.ts        Excel-style number/date formatting
    mdenc-blocks.ts            Locate fenced mdenc blocks in editor text
    editor-bridge.ts           Imperative CodeMirror handle registry per tab
    fuzzy.ts                   Subsequence fuzzy matcher
    tabs.ts                    Dirty/readable tab helpers
    api-client.ts              fetch wrapper + ApiError
    clipboard.ts / utils.ts / constants.ts / auth-utils.ts
    server/
      auth.ts                  requireVaultAuth + refreshVaultSession (auth + allow-list + token refresh)
      github-token.ts          OAuth token refresh + short-lived token cache
      config.ts                Vault env config + in-memory caches
      github.ts                Git Trees / Contents / Blob helpers
      search.ts                Search, backlinks, graph builders
      http.ts                  JSON responses + error mapping
  components/
    workspace/                 WorkspaceShell, VaultProvider, NoteRouteSync, Ribbon,
                               LeftSidebar, FileExplorer, SearchPanel, RightSidebar,
                               TabBar, NoteHeader, TabBody, StatusBar, Toasts, EmptyState
    editor/                    CodeMirrorEditor + Obsidian theme
    markdown/                  MarkdownPreview, CodeBlock, MermaidDiagram, DreamTable, plugins
    spreadsheet/               SpreadsheetGrid, SpreadsheetEditor, SpreadsheetPreview
    modals/                    Modal base, ModalHost, QuickSwitcher, GraphModal,
                               NewNoteModal, NewFolderModal, RenameModal,
                               SelectionCryptoModal, SettingsModal, ConfirmDialog
    pwa/                       ServiceWorkerRegister
    icons/                     Custom Obsidian, GitHub marks + button icons
    ui/                        HighlightedText, TopProgressBar
public/
  favicon.svg
  sw.js                        Offline-capable service worker
  offline.html                 Offline fallback page
  icons/                       Generated 192/512/maskable/apple-touch PNG icons
```

### How the workspace fits together

- `VaultProvider` (`src/components/workspace/VaultProvider.tsx`) is the single client-side state container: vault tree, open tabs, dirty tracking, view mode, layout widths, mobile drawers, modals, confirmation promises, toasts, bookmarks, backlinks, search state, URL synchronization and keyboard shortcuts.
- `NoteRouteSync` connects the route (`/` or `/note/[...path]`) to the active tab: direct links load the note, in-app switches update the URL via `router.push/replace`, and browser back/forward reopens the matching tab without losing other open tabs.
- Each open tab stays mounted; inactive tabs are hidden so editor state, undo history, scroll position and jump targets survive tab switches.
- `TabBody` renders loading / error / binary / locked / readable states and handles line and heading jumps (`openFile` from search, backlinks, outline, quick switcher, or wikilink).
- `CodeMirrorEditor` registers an imperative handle per tab (`src/lib/editor-bridge.ts`) used for selection encryption/decryption and line jumps.

---

## Encryption details

Implementation: `src/lib/crypto.ts` (runs only in the browser; no Node crypto imports).

- **Cipher**: AES-256-GCM, 128-bit authentication tag.
- **KDF**: PBKDF2-HMAC-SHA-256, 200,000 iterations, 256-bit derived key.
- **Salt**: 16 random bytes from `crypto.getRandomValues`, stored base64 in `salt`.
- **IV**: 12 random bytes, freshly generated for every encryption (including every save of an encrypted note), stored base64 in `iv`.
- **Ciphertext**: AES-GCM output (ciphertext + tag) stored base64 in `data`.
- **Envelope**: `{"v":1,"alg":"AES-256-GCM","salt":"…","iv":"…","data":"…"}` — compact single-line JSON.

There is no key escrow and no server-side decryption path. If a note's password is lost, the note cannot be recovered. Passwords live only in React state while needed and are cleared on lock, failed unlock, tab close or page reload.

---

## Limitations & notes

- Text files are limited to about 1 MB by GitHub's Contents API; binary files and files over the limit are listed but not editable.
- The vault is a single repository/branch configured by environment variables; there is no multi-vault UI.
- `.mdenc` filenames, search never searches encrypted contents server-side, and encrypted notes are excluded from the graph; inline `mdenc` snippets inside otherwise-plaintext notes are not decrypted server-side either.
- Rename is create + delete (two commits) and requires a clean, already-saved note; concurrent edits on GitHub can cause a stale-SHA conflict, which surfaces as an inline save error with a Retry action.
- Rendering inline HTML in Markdown is disabled by `react-markdown` defaults; Mermaid uses `securityLevel: "strict"`.
- Dream Tables are rendered **read-only** (the block is edited as YAML text in the editor). Cell images render from standard Markdown image URLs (`![alt](https://…)`); Obsidian vault attachment embeds (`![[photo.png]]`) are not fetched. Inline `<sub>`/`<sup>` HTML tags in cells are escaped like other inline HTML — use the cell-level `script` style for whole-cell sub/superscript instead.
- Excel Lite support covers the spreadsheet JSON format (`IWorkbookData`), formulas, styles, merges, freeze panes and multi-sheet workbooks; Univer-only features such as charts, images, conditional formatting, pivot tables, data validation and plugin custom scripts are not rendered. Edits are committed as text to GitHub like any other note.
- Next.js 16 prints a deprecation warning suggesting `proxy.ts` instead of `middleware.ts`; `src/middleware.ts` remains supported and is used as required.
- No automated test suite is included; run `npm run typecheck`, `npm run lint` and `npm run build` to verify the project.
