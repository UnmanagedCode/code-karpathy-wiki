# Protocol

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET`/`HEAD` | `/api/health` | readiness/liveness probe → `200 {"ok":true}` |
| `POST` | `/api/mcp` | the single MCP tool endpoint |
| `GET`/`HEAD` | `/api/sources`, `/api/tree`, `/api/page`, `/api/lint`, `/api/search` | the browser API — see [Browser API](#browser-api) |
| `GET`/`HEAD` | `/`, `/index.html`, `/theme-init.js`, `/assets/<name>.(js\|css)` | the built browser page, from `frontend/dist` — see [Static assets](#static-assets) |

Manifest: `backend {start:"node server.js", healthPath:"/api/health"}`, `mcp {endpoint:"/api/mcp"}`, `frontend {path:"/", navLabel:"Wiki", category:"Review & knowledge", icon:"book-open"}`. `mcp` and `frontend` each require `backend`. `frontend` accepts only `path` (must start with `/`), `navLabel` (non-empty), and the optional `category` (free-form string, groups the entry in the Apps menu) and `icon` (a built-in icon name); any other key marks the plugin `invalid`.

The MCP wire contract below covers `/api/mcp` only. The browser routes have their own error shape.

## Wire contract

The conductor POSTs `{tool, arguments, caller:{sessionId, project}, format}`. `format` is `"text"` or `"json"`. An absent `format` is answered as text, since a host that predates typed tools sends none; any other value is refused `FORMAT_UNKNOWN`. `caller` is accepted and ignored — `read_index` is not session-scoped.

**HTTP 200 for every well-formed invocation.** Non-200 means a transport failure or a malformed envelope only:

| Status | Body | When |
|---|---|---|
| 200 | `{structured}` | success, `format:"json"` |
| 200 | `{text, meta}` | success, text format (or no `format`) |
| 200 | `{error, code}` | every refusal — see [Refusals](#refusals) |
| 400 | `{error, code:"BAD_REQUEST"}` | `tool` missing/empty |
| 400 | `{error}` | a body that isn't valid JSON |
| 405 | `{error}` | wrong method (`Allow` header set) |
| 413 | `{error}` | request body over 256 KiB |
| 404 | `{error}` | any other path |

## `read_index`

`inputSchema` is **flat** — nested `properties`, `$ref`, `oneOf`/`anyOf`/`allOf`/`not` are rejected at manifest load and would mark the plugin `invalid`.

```jsonc
{ "type": "object", "properties": {
  "project":   { "type":"string", "minLength":1, "pattern":"^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$", "description":"…" },
  "workspace": { "type":"string", "minLength":1, "pattern":"^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$", "description":"…" }
} }
```

No `required` array — both arguments are optional and may be combined. The declared `pattern` string-equals `SEGMENT_RE.source` in `src/paths.js`; `tests/manifest.test.mjs` asserts that equality so the manifest and runtime layers cannot drift.

### Output schema

Declared as `outputSchema` on the manifest tool entry and checked against the host's schema subset by `tests/manifest.test.mjs` (via the test-only port `tests/_jsonSchemaSubset.mjs`). Fields: `wikiRoot`, `resolvedWorkspace` (string or `null`), `indexes` (`[{scope, name, path, content}]`), `missing` (`[path]`).

```jsonc
{
  "wikiRoot": "/…/.conduct/wiki",
  "resolvedWorkspace": "CC-Dev",
  "indexes": [
    { "scope": "root", "name": null, "path": "index.md", "content": "# Orchestrator wiki\n…" },
    { "scope": "project", "name": "demo", "path": "projects/demo/index.md", "content": "…" }
  ],
  "missing": ["global/index.md"]
}
```

### JSON format — `{structured}`

- The complete data, never cut: `indexes[].content` is the whole file.
- `scope` is `root`, `global`, `workspace` or `project`; `name` is the workspace or project name, `null` for `root` and `global`; `path` is posix, relative to `wikiRoot`.
- `missing` holds the same relative paths as the text meta's `missing`; there is no `truncated`.
- Order and dedupe are as in the text format: broad → narrow, deduped by resolved absolute path.

### Text format — `{text, meta}`

`text` and `meta` ride at the **top level** of the body. The host renders `meta` as one compact-JSON block and each entry of `text` as its own raw, unescaped block.

```jsonc
{
  "meta": { "wikiRoot": "/…/.conduct/wiki", "resolvedWorkspace": "CC-Dev", "missing": [], "truncated": [] },
  "text": [ "<!-- .conduct/wiki/index.md -->\n\n# Orchestrator wiki\n…", "…" ]
}
```

- `text` is a list of bodies. Each is led by a one-line self-labelling HTML comment `<!-- .conduct/wiki/<relpath> -->` followed by a blank line, so a body stays identifiable when blocks are flattened. Everything after that prefix is the file (unless cut, below).
- Emission order is broad → narrow — root, `global/`, workspace, project — deduped by resolved absolute path.
- `meta` is exactly `wikiRoot`, `resolvedWorkspace`, `missing`, `truncated`; `truncated` exists only in the text view. There is no `ok:true` on success.
- `missing` / `truncated` hold bare relative paths (`global/index.md`) — the same `<relpath>` that appears inside the header comment. They are disjoint by construction: a file must be read to be truncated.
- `resolvedWorkspace` is the raw host value, or `null` when it could not be resolved (no `project` argument, no `CONDUCTOR_URL`, conductor unreachable, project absent from the host list, or project unassigned).

Per-file cap: `MAX_FILE_BYTES` in `src/wiki.js`, a module constant — not a tool argument — applied to the text format only. An over-cap body is cut on a UTF-8 codepoint boundary, gains a trailing `<!-- truncated at <MAX_FILE_BYTES> bytes; the full page is <wikiRoot>/<relpath> -->` marker, and its path is listed in `meta.truncated`.

### Refusals

`{error, code, details?}` at HTTP 200, identical in both formats, except the malformed-envelope 400 (missing/empty `tool`), which carries `{error, code:"BAD_REQUEST"}`. No current code carries `details`:

```jsonc
{ "error": "project must be a single path segment matching …", "code": "PROJECT_INVALID" }
```

| Code | Fires when |
|---|---|
| `PROJECT_INVALID` | `project` is not a string, or fails `^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$` |
| `WORKSPACE_INVALID` | same, for `workspace` |
| `FORMAT_UNKNOWN` | `format` is present and not `"text"` or `"json"` (`null` included) |
| `TOOL_UNKNOWN` | tool name not in the manifest; prototype-property names (`toString`, `constructor`, …) included |
| `BAD_REQUEST` | `arguments` is not an object; also the HTTP 400 for a missing/empty `tool` |
| `INTERNAL` | an unexpected throw; `error` is `read_index failed unexpectedly: <message>` |

That is the whole set. In particular these are **not** refusals:

- a scope with no `index.md` yet, or an absent wiki root → listed in `missing` (the json field and the text meta's);
- a project the host doesn't list, or a host that can't be reached → `resolvedWorkspace: null`;
- a **resolved** workspace name that isn't addressable as a path segment → skipped, listed in `missing`, `resolvedWorkspace` still reports the raw value. The host's workspace rule (`/^[\w][\w \-./]{0,39}$/`) permits spaces and `/`, so this is reachable with a legal upstream name such as `CC Dev`. The caller did nothing wrong, and refusing would deny them every other scope too. An explicit `workspace` **argument** in that shape is still refused — the asymmetry is deliberate.

## Browser API

### Mounting

The host mounts the plugin at `/plugins/code-wiki/` and proxies **every** path and method to this backend with the prefix stripped (`/plugins/code-wiki/api/tree?source=x` arrives as `/api/tree?source=x`); a bare `/plugins/code-wiki` is redirected to the trailing-slash form. The nav entry opens the backend root in a full-page iframe, so `frontend.path` is `/`. **Every URL in `frontend/` must be relative with no leading `/`** (`./assets/…`, `api/tree?…`, `?view=…`) — a leading `/` would hit the host itself. The two host-served URLs in `frontend/index.html`, `../../pluginBridge.js` and `../../pluginTheme.css`, follow the same rule: the page sits at the plugin root (`/plugins/code-wiki/`), so `../../` climbs to the host root under any URL prefix cc is served at (`pluginTheme.css` names the host's `/pluginTheme/fonts/…`). `tests/frontend.test.mjs` scans `frontend/index.html`, `frontend/public/` and `frontend/src/` for violations; `tests/dist.test.mjs` checks the built `frontend/dist`.

### Routes

All are `GET`/`HEAD`, JSON, and read-only. `source` is a source id from `/api/sources`.

| Path | Params | 200 body |
|---|---|---|
| `/api/sources` | — | `{sources:[{id, kind, label}], conductor, projectsError?}` — `kind` is `orchestrator` or `project`; `conductor` is whether `CONDUCTOR_URL` is set. `projectsError` (a string) is present only when the host `/api/projects` lookup failed, and carries its reason; the sources then hold the orchestrator only. Filesystem roots are never sent. |
| `/api/tree` | `source` | `{source, tree, truncated}`; `tree` is a dir node `{name, path, index, archived, error, dirs:[node], pages:[{path, name, title}]}` — root has `name:''`, `path:''`; `index` is the dir's `index.md` rel path or `null` and is not repeated in `pages`; `error` is `"READ_FAILED"` when the directory exists but could not be listed, else `null`; dirs and pages are sorted by name. |
| `/api/page` | `source`, `path` | `{source, path, title, frontmatter, blocks, backlinks:[{path, title}], archived, truncated, error, stale, lowConfidence}` |
| `/api/lint` | `source` | `{source, now, staleAfterDays, rootIndex, truncated, counts, deadLinks, ambiguousLinks, orphans, unreachableIndexes, lowConfidence, stale}` |
| `/api/search` | `q`, optional `source` | `{q, results:[{source, sourceLabel, path, title, archived, hits, snippets:[{line, text}]}], truncated}` |

- `path` is posix, relative to the source root, every segment non-empty and not starting with `.`, no `\` or NUL, ending in `.md` (`validateRelPath` in `src/paths.js`).
- `title` is the first `# ` heading, else the file's basename without `.md`.
- `frontmatter` is the flat `key: value` map from a leading `---` block (values unquoted), `{}` if none.
- `stale`/`lowConfidence` on a page apply the Health definitions in `docs/features.md`; `truncated` means the file exceeded `MAX_PAGE_BYTES` (`src/snapshot.js`) and was cut on a codepoint boundary — at most that many bytes (plus one) are ever read.
- `error` on a page is `null`, `"READ_FAILED"` (the file exists but could not be read) or `"PARSE_FAILED"` (the parser threw). An errored page is still listed in the tree and served with `200`: its `blocks` and `frontmatter` are empty, its `title` is the basename, and it contributes no links or search text. Only a file that vanished (`ENOENT`) is treated as absent.
- `truncated` on `/api/tree` and `/api/lint` is `true` when the walk hit `MAX_WALK_ENTRIES` (`src/snapshot.js`) entries for that source — possible only through symlinked directories multiplying logical paths. The tree and lint then cover an unspecified subset of the source.
- Lint items: `deadLinks` `{from, raw, line, archived}`; `ambiguousLinks` `{from, raw, line, candidates, archived}`; `orphans` `{path, index, archived}` (`index` null when no index is above the page); `unreachableIndexes` `{path, archived}`; `lowConfidence` `{path, confidence, archived}`; `stale` `{path, updated, ageDays, archived}` (`ageDays` null when `updated` is not a real date). `counts` holds each list's length. `rootIndex` is `"index.md"` or `null`.
- Search: at most `MAX_RESULTS` results (`truncated:true` when more matched), each with at most `MAX_SNIPPETS` snippet lines (`src/search.js`), each at most 200 characters.

### Page AST

The markdown subset and its limits (nesting depth `MAX_NESTING`, leading tabs expanded to 4-column stops) are described under Rendering in `docs/features.md`.

`blocks` is the renderer's input. Block nodes: `{t:'h', level, id, c}`, `{t:'p', c}`, `{t:'pre', lang, text}`, `{t:'ul'|'ol', tight, start?, items:[[block]]}` (the renderer ignores an `ol` node's `start`: every list numbers from 1), `{t:'quote', c:[block]}`, `{t:'table', align:[left|center|right|null], head:[cell], rows:[[cell]]}` (a cell is an inline list), `{t:'hr'}`. Inline nodes: `{t:'text', v}`, `{t:'code', v}`, `{t:'em'|'strong'|'del', c}`, and links:

```jsonc
{ "t": "link", "form": "wiki|md|auto", "raw": "[[x]]", "line": 12, "c": [/* label inlines */],
  "ref": "x",               // wiki form: the text inside [[ ]]
  "href": "dir/x.md",       // md/auto form: the destination (never entity-decoded)
  "kind": "page|ambiguous|dead|external|anchor|outside|blocked",
  "target": "global/x.md",  // kind page
  "candidates": ["…"] }     // kind ambiguous
```

### Errors

Real HTTP statuses with `{error, code}` (these are not MCP routes):

| Status | `code` | When |
|---|---|---|
| 400 | `SOURCE_REQUIRED` | `source` missing on `tree`/`page`/`lint` |
| 400 | `PATH_INVALID` | `path` missing or fails `validateRelPath` |
| 400 | `QUERY_INVALID` | `q` missing, or under 2 / over 200 characters after trimming |
| 404 | `SOURCE_UNKNOWN` | no listed source has that id |
| 404 | `NOT_FOUND` | no such page |
| 403 | `PATH_ESCAPES` | `path` resolves (through a symlink) outside the source root |
| 400 | `URL_INVALID` | the request URL cannot be parsed (any path) |
| 500 | `INTERNAL` | an unexpected server error; the body is always `{error:"internal error", code:"INTERNAL"}`, never the exception text |

Any method other than `GET`/`HEAD` on any path except `/api/mcp` is `405` with `allow: GET, HEAD`. Unknown paths are `404 {error}`.

### Headers

Every response — browser API, static, `/api/health`, `/api/mcp`, and every 400/404/405/413/500 — carries:

- `x-content-type-options: nosniff`
- `content-security-policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'` (`CSP` in `server.js`)

| Directive | Admits | For |
|---|---|---|
| `script-src 'self'` | same-origin script files only: no inline script, no `eval` | the bundle, `theme-init.js`, the host's `../../pluginBridge.js` |
| `style-src 'self' 'unsafe-inline'` | same-origin stylesheets, plus `<style>` elements and `style` attributes | the bundle's CSS and the host's `../../pluginTheme.css`; Radix (the phone drawer's scroll lock) and sonner (toasts) inject `<style>`. The renderer never emits a `style` attribute or `<style>` element from page content (pinned by `frontend/src/lib/render.test.tsx`) |
| `font-src 'self'` | same-origin fonts | the host's Geist fonts, `/pluginTheme/fonts/…` |
| `connect-src 'self'` | same-origin `fetch` | `api/…` |
| `frame-ancestors 'self'` | framing by the same origin only | the conductor's iframe |

Everything else (images, objects, frames, forms, `<base>`) is refused. `index.html` therefore carries no inline `<script>`, `<style>` or `style=` attribute, and no build output may reference a `data:` URL.

### Static assets

Served from `frontend/dist`, which `npm install` builds (the `prepare` script, `vite build`) and git ignores.

| Path | Serves | When absent |
|---|---|---|
| `/`, `/index.html` | `index.html` | `503 text/plain; charset=utf-8` `UI not built — run npm install` (with the security headers); the server also logs `UI not built: … is missing` at start |
| `/<name>.(html\|js\|css)`, `/assets/<name>.(html\|js\|css)` | that file (`theme-init.js`, Vite's `assets/index-<hash>.js` / `.css`) | `404 {error}` |

- A path must match `ASSET_RE` (`src/static.js`): `^\/((?:assets\/)?[A-Za-z0-9][A-Za-z0-9_-]*\.(html|js|css))$` — one optional `assets/` segment, no dot beyond the extension, so no traversal and no source maps.
- Responses add `content-type` (`text/html`, `text/javascript`, `text/css`, each `; charset=utf-8`) and `cache-control: no-cache`.
- No SPA fallback: an unknown path is `404 {error}`. Standalone, the host URLs `/pluginBridge.js` and `/pluginTheme.css` are therefore 404s, which the page tolerates.
- Routes are in the query string (`/?view=…`), so every route is served by `/`.
