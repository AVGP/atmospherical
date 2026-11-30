# Atmospheric.al

**Atmospheric.al** is a web app that visualizes an [AT Protocol (`atproto`)](https://atproto.com/) account's connected applications as satellites orbiting your ATmosphere identity "home planet".

I wanted something that

- has zero-dependencies, 
- is an offline-capable Progressive Web App (PWA) 
- kinda space-y and fun.

Enter any Bluesky / AT Protocol handle (such as `splitti.online`) or DID (`did:plc:...` / `did:web:...`) of an ATmosphere account, see the apps they use(d) and explore the lexicons and collections.

---

## How AT Protocol Discovery Works

When you scan a handle, [js/atproto-client.js](js/atproto-client.js) runs a 4-step public XRPC pipeline directly from the browser:

1. **Handle → DID:** `GET https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=<handle>`
2. **DID → PDS Endpoint:** Fetches the DID Document from `https://plc.directory/<did>` (or `https://<domain>/.well-known/did.json` for `did:web`) and extracts the `#atproto_pds` service endpoint.
3. **Profile Metadata:** `GET https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=<did>` for display name, bio, handle, and avatar.
4. **Connected Apps (Lexicon Collections):** `GET <pdsEndpoint>/xrpc/com.atproto.repo.describeRepo?repo=<did>` returns all Lexicon collection NSIDs stored in the account's repository. Known ecosystems (`app.bsky.*`, `social.pinksky.*`, `to.atpota.*`, `org.tangled.*`, `social.grain.*`, `pub.leaflet.*`, `fm.teal.*`, etc.) are enriched from `APP_CATALOG`, and any other third-party NSID is automatically grouped into a satellite from its reversed domain authority (e.g. `com.example.post` → `example.com`).
5. **Background Recency Enrichment:** After the orbit renders, a throttled background worker (max 3 concurrent requests, 1 when `Save-Data` is enabled) probes `<pdsEndpoint>/xrpc/com.atproto.repo.listRecords?repo=<did>&collection=<nsid>&limit=1`, decodes the latest record's ATProto TID (`rkey`) or ISO timestamp, and displays a recency dot only when an activity timestamp is known (**green** ≤ 14d, **amber** ≤ 90d, **slate** > 90d, **no dot** when unknown).

> **Note on private OAuth grants:** Public `describeRepo` discovers apps that have written public Lexicon records to your PDS. Read-only clients or apps that only write standard `app.bsky.*` records do not create separate NSIDs. `fetchOAuthAuthorizations()` in [js/atproto-client.js](js/atproto-client.js) provides a documented integration hook for merging private PDS OAuth 2.1 + DPoP authorizations or app passwords when user authentication is wired.

---

## Code Architecture

Atmospheric.al is built entirely with native ES modules, HTML5 Canvas 2D, and layered vanilla CSS—no build step, bundler, or third-party runtime libraries required.

```text
atmospherical/
├── index.html                 # Semantic HTML5 shell + inlined critical dark-space CSS
├── manifest.webmanifest       # PWA homescreen install manifest
├── sw.js                      # Versioned Service Worker (offline shell, XRPC & avatar caching)
├── css/
│   └── components.css         # Deferred layered CSS (@layer, @starting-style, popovers, table)
├── js/
│   ├── main.js                # App controller, form validation, SW/install prompt, keyboard nav
│   ├── atproto-client.js      # Live XRPC client, APP_CATALOG, & overlap-free 8-orbit allocator
│   ├── orbital-engine.js      # 60fps Canvas 2D physics, offscreen sprite caches, camera tracking
│   ├── ui-panel.js            # Safe DOM renderers (zero innerHTML) & popover/invoker fallbacks
│   └── storage.js             # IndexedDB offline visualization store + scheduler.yield() helper
└── icons/
    ├── icon.svg               # Vector app icon
    ├── icon-192.png           # PWA standard icon (192x192)
    ├── icon-512.png           # PWA large icon (512x512)
    └── icon-maskable-512.png  # Adaptive maskable icon (512x512)
```

### Module Responsibilities

| Module | Responsibility |
| :--- | :--- |
| **`index.html`** | Declares `<meta name="color-scheme" content="dark">`, inlines critical above-the-fold layout styles for 1-RTT First Paint, defers `css/components.css` without inline event handlers, and defines the `<search>` form, `<canvas>`, floating `<aside id="control-panel">`, and `<dialog popover="auto">` drawers. |
| **`js/atproto-client.js`** | Validates handles/DIDs, executes timeout-guarded XRPC fetches, generates lightweight inline SVG fallback planet avatars, and implements `assignOrbitalParameters()` / `computeVisibleSatellites()` to distribute apps evenly across 1–8+ orbits with uniform per-ring velocity. |
| **`js/orbital-engine.js`** | Pre-bakes the deep-space nebula & 180-star backdrop and per-satellite/planet offscreen canvas sprites (avoiding expensive per-frame `ctx.shadowBlur`), steps frame-rate-independent orbital kinematics, tracks focused satellites with critically-damped pan/zoom, and pauses automatically when `document.hidden` is true. |
| **`js/ui-panel.js`** | Builds Control Panel views (Satellite & Profile Planet), the **Saved Orbits** history list, and the **App List** table with per-app **Show** checkboxes purely via `document.createElement` + `textContent` (zero `innerHTML`). Includes offline-safe feature-detected fallbacks for `commandfor`, `[popover]`, and `transition-behavior: allow-discrete`. |
| **`js/storage.js`** | Persists up to 25 resolved visualization snapshots (including per-handle `hiddenAppIds` visibility choices) in IndexedDB (`atmospherical-offline-db`) with a `localStorage` fallback. |
| **`js/main.js`** | Coordinates initial bootstrap (URL `?handle=` query param or last cached orbit when offline), stale-while-revalidate IndexedDB hydration on slow networks, visibility toggling, keyboard shortcuts, Service Worker registration, and PWA `beforeinstallprompt`. |
| **`sw.js`** | Versioned Cache Storage (`v7`) using `NetworkFirst` (3.5s slow-3G timeout fallback) for HTML navigations, `StaleWhileRevalidate` for JS/CSS modules, XRPC responses (max 80), and cross-origin CDN avatars (max 12), and `CacheFirst` for static icons/manifest. |

### Interactions & Shortcuts

- **Pointer / Touch:** Hover a satellite or center planet for the HUD tooltip; click to pan/zoom and open the Control Panel; drag to pan; scroll wheel or pinch to zoom; double-click or click empty space to reset.
- **Keyboard:** `ArrowLeft` / `ArrowRight` cycles satellites, `+` / `-` zooms, `0` resets the camera, and `Escape` closes the Control Panel.
- **App List (`☰ App List`):** Toggle individual app checkboxes, click **Show all** or **Core only**, or click any app name to focus it (automatically re-enabling hidden apps).
- **Saved Orbits (`◷ Saved Orbits`):** Reopen or delete previously cached visualizations while online or offline.

---

## Running Locally

Because ES modules and Service Workers require HTTP(S) in a secure context (`http://localhost` or `https://`), serve the directory with any local static server rather than opening `index.html` over `file://`:

### Option 1: Node (`serve`)

```sh
npx -y serve . -l 4173
```

### Option 2: Python 3

```sh
python3 -m http.server 4173
```

Then open **http://localhost:4173** in your browser. You can also deep-link directly to any handle via `http://localhost:4173/?handle=splitti.online`.

---

## Deployment

Atmospheric.al is a pure static site with no build step and can be deployed directly to any HTTPS static host (**Cloudflare Pages**, **Netlify**, **Vercel**, **GitHub Pages**, **S3 + CloudFront**, or **Nginx/Caddy**):

1. Upload the repository root (everything except any local dev notes/dotfiles) as your publish directory—no build command is needed.
2. Serve over **HTTPS** (required for Service Worker registration and PWA installation).

### Recommended Server Configuration

- **MIME types:** Ensure `.webmanifest` is served as `application/manifest+json`, `.js` as `text/javascript; charset=utf-8`, and `.svg` as `image/svg+xml`.
- **Caching headers:**
  - Serve `index.html` and `sw.js` with `Cache-Control: no-cache` (never `no-store`, so browsers keep bfcache support and always check for Service Worker updates).
  - Static versioned assets (`?v=...`) and `icons/` can be cached aggressively.
- **Security headers:**
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `X-Frame-Options: SAMEORIGIN` (or CSP `frame-ancestors 'self'`)
  - `Permissions-Policy: camera=(), geolocation=(), microphone=()`

### Updating Assets & Cache Versioning

When deploying changes to `css/components.css` or files under `js/`:

1. Increment the `?v=N` query version in `index.html`, `js/main.js`, `js/ui-panel.js`, and `sw.js` (`APP_SHELL_ASSETS`).
2. Increment `CACHE_VERSION` in `sw.js` (e.g. `v6` → `v7`).

This guarantees returning users with an active Service Worker immediately fetch matching JS/CSS modules without stale-cache mismatches and cleanly prune older caches on activation.
