/**
 * Atmospheric.al — Real AT Protocol (atproto) XRPC Client
 *
 * Resolves live AT Protocol identities and discovers ALL connected ecosystem apps:
 * 1. `com.atproto.identity.resolveHandle` -> canonical DID (`did:plc:...` / `did:web:...`)
 * 2. PLC Directory (`plc.directory`) / `did:web` -> Personal Data Server (PDS) endpoint
 * 3. `app.bsky.actor.getProfile` -> display name, bio, handle, and avatar
 * 4. `<pds>/xrpc/com.atproto.repo.describeRepo` -> all public Lexicon collection NSIDs (uncapped)
 * 5. `fetchOAuthAuthorizations` -> documented OAuth 2.1 + DPoP hook for private PDS grants
 */

const PUBLIC_BSKY_API = 'https://public.api.bsky.app';
const PLC_DIRECTORY_API = 'https://plc.directory';
const TID_ALPHABET = '234567abcdefghijklmnopqrstuvwxyz';
const MIN_VALID_EPOCH_MS = Date.UTC(2022, 0, 1);

// Recency classification thresholds (milliseconds)
const ACTIVE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000; // <= 14 days -> Active (green dot)
const RECENT_WINDOW_MS = 90 * 24 * 60 * 60 * 1000; // 15..90 days -> Recent (amber dot)

// Orbital geometry constants shared with the renderer for guaranteed overlap-free layout
export const RING_BASE_RADIUS = 138;
export const RING_STEP_RADIUS = 72;
export const MAX_ORBITS = 8;
export const DEFAULT_VISIBLE_LIMIT = 32;
const MIN_ARC_SPACING = 112; // Minimum world-unit arc distance between neighbors on any ring

export function getRingRadius(ring) {
  return RING_BASE_RADIUS + Math.max(0, ring - 1) * RING_STEP_RADIUS;
}

/**
 * Known AT Protocol ecosystem applications mapped by their Lexicon NSID prefixes.
 * Any additional Lexicon namespaces found in a user's PDS repository are also
 * automatically mapped into satellites with no artificial count limit.
 */
export const APP_CATALOG = [
  {
    id: 'bluesky',
    name: 'Bluesky',
    category: 'Microblogging',
    description:
      'Primary decentralized social microblogging client built on the AT Protocol AppView and Lexicon feed system.',
    did: 'did:web:bsky.app',
    url: 'https://bsky.app',
    color: '#38bdf8',
    glyph: 'butterfly',
    lexiconPrefixes: ['app.bsky.'],
    priorityRing: 1,
  },
  {
    id: 'pinksky',
    name: 'Pinksky',
    category: 'Visual & Photo Social',
    description:
      'Instagram-inspired visual photo & media client built natively on the AT Protocol social graph.',
    did: 'did:web:pinksky.app',
    url: 'https://pinksky.app',
    color: '#f472b6',
    glyph: 'brush',
    lexiconPrefixes: ['social.pinksky.'],
  },
  {
    id: 'atpotato',
    name: 'atpota.to',
    category: 'Digital Garden & Pets',
    description:
      'Playful AT Protocol digital garden, sprouting records, and virtual pet companion stored in your PDS.',
    did: 'did:web:atpota.to',
    url: 'https://atpota.to',
    color: '#f59e0b',
    glyph: 'leaf',
    lexiconPrefixes: ['to.atpota.'],
  },
  {
    id: 'tangled',
    name: 'Tangled',
    category: 'Git Collaboration',
    description:
      'Social code hosting and Git knot federation built natively atop AT Protocol identities and verifiable repo state.',
    did: 'did:web:tangled.org',
    url: 'https://tangled.org',
    color: '#fb7185',
    glyph: 'branch',
    lexiconPrefixes: ['sh.tangled.', 'org.tangled.'],
  },
  {
    id: 'whitewind',
    name: 'WhiteWind',
    category: 'Long-form Blogging',
    description:
      'Markdown-powered long-form blogging platform storing essays and articles directly inside your personal AT Protocol repository.',
    did: 'did:web:whtwnd.com',
    url: 'https://whtwnd.com',
    color: '#34d399',
    glyph: 'feather',
    lexiconPrefixes: ['com.whtwnd.'],
  },
  {
    id: 'frontpage',
    name: 'Frontpage',
    category: 'Link Aggregator',
    description:
      'Decentralized link aggregation and technical discussion forum backed by open AT Protocol Lexicon records.',
    did: 'did:web:frontpage.fyi',
    url: 'https://frontpage.fyi',
    color: '#fbbf24',
    glyph: 'flame',
    lexiconPrefixes: ['fyi.unravel.frontpage.'],
  },
  {
    id: 'smokesignal',
    name: 'Smoke Signal',
    category: 'Events & RSVPs',
    description:
      'Community event planning and verifiable RSVP coordination stored cleanly in user-owned AT Protocol repositories.',
    did: 'did:web:smokesignal.events',
    url: 'https://smokesignal.events',
    color: '#fb7185',
    glyph: 'beacon',
    lexiconPrefixes: ['events.smokesignal.', 'community.lexicon.calendar.'],
  },
  {
    id: 'pinksea',
    name: 'Pinksea',
    category: 'Oekaki & Art',
    description:
      'Playful oekaki drawing board and creative canvas publishing sketches as portable AT Protocol records.',
    did: 'did:web:pinksea.art',
    url: 'https://pinksea.art',
    color: '#e879f9',
    glyph: 'brush',
    lexiconPrefixes: ['com.shinolabs.pinksea.'],
  },
  {
    id: 'leaflet',
    name: 'Leaflet',
    category: 'Publishing & Docs',
    description:
      'Lightweight collaborative publishing and rich document canvas connected to the AT Protocol social graph.',
    did: 'did:web:leaflet.pub',
    url: 'https://leaflet.pub',
    color: '#4ade80',
    glyph: 'leaf',
    lexiconPrefixes: ['pub.leaflet.'],
  },
  {
    id: 'grain',
    name: 'Grain',
    category: 'Photo Galleries',
    description:
      'Photography galleries, EXIF albums, and visual collections published natively to AT Protocol repositories.',
    did: 'did:web:grain.social',
    url: 'https://grain.social',
    color: '#c084fc',
    glyph: 'brush',
    lexiconPrefixes: ['social.grain.'],
  },
  {
    id: 'teal',
    name: 'Teal.fm',
    category: 'Music Scrobbling',
    description:
      'Open music scrobbling and live listening status stored as portable AT Protocol play records.',
    did: 'did:web:teal.fm',
    url: 'https://teal.fm',
    color: '#14b8a6',
    glyph: 'beacon',
    lexiconPrefixes: ['fm.teal.'],
  },
  {
    id: 'bookhive',
    name: 'BookHive',
    category: 'Books & Reading',
    description:
      'Social reading log and book reviews stored directly inside your AT Protocol repository.',
    did: 'did:web:bookhive.buzz',
    url: 'https://bookhive.buzz',
    color: '#facc15',
    glyph: 'feather',
    lexiconPrefixes: ['buzz.bookhive.'],
  },
  {
    id: 'sifa',
    name: 'Sifa',
    category: 'Professional Profile',
    description:
      'Decentralized professional identity, endorsements, skills, and career portfolio on AT Protocol.',
    did: 'did:web:sifa.id',
    url: 'https://sifa.id',
    color: '#60a5fa',
    glyph: 'columns',
    lexiconPrefixes: ['id.sifa.'],
  },
  {
    id: 'popfeed',
    name: 'Popfeed',
    category: 'Media Reviews & Lists',
    description:
      'Social ratings, reviews, and curated lists for films, games, and culture backed by AT Protocol records.',
    did: 'did:web:popfeed.social',
    url: 'https://popfeed.social',
    color: '#38bdf8',
    glyph: 'flame',
    lexiconPrefixes: ['social.popfeed.'],
  },
  {
    id: 'streamplace',
    name: 'Streamplace',
    category: 'Live Video',
    description:
      'Open-source decentralized live video streaming built on the AT Protocol ecosystem.',
    did: 'did:web:stream.place',
    url: 'https://stream.place',
    color: '#f43f5e',
    glyph: 'beacon',
    lexiconPrefixes: ['place.stream.'],
  },
  {
    id: 'wisp',
    name: 'Wisp',
    category: 'Static Hosting',
    description:
      'Decentralized static site hosting and domain verification powered by AT Protocol records.',
    did: 'did:web:wisp.place',
    url: 'https://wisp.place',
    color: '#818cf8',
    glyph: 'comet',
    lexiconPrefixes: ['place.wisp.'],
  },
  {
    id: 'anisota',
    name: 'Anisota',
    category: 'ATProto Gaming',
    description:
      'Decentralized game sessions, progress logs, and interactive experiences stored on AT Protocol.',
    did: 'did:web:anisota.net',
    url: 'https://anisota.net',
    color: '#a78bfa',
    glyph: 'comet',
    lexiconPrefixes: ['net.anisota.'],
  },
  {
    id: 'standard-site',
    name: 'Standard.site',
    category: 'Open Publishing',
    description:
      'Interoperable open publishing documents and subscriptions shared across the AT Protocol Atmosphere.',
    did: 'did:web:standard.site',
    url: 'https://standard.site',
    color: '#22d3ee',
    glyph: 'leaf',
    lexiconPrefixes: ['site.standard.'],
  },
  {
    id: 'linkat',
    name: 'Linkat',
    category: 'Link Board',
    description:
      'Personal link-in-bio board stored directly as portable AT Protocol repository records.',
    did: 'did:web:linkat.blue',
    url: 'https://linkat.blue',
    color: '#60a5fa',
    glyph: 'columns',
    lexiconPrefixes: ['blue.linkat.'],
  },
  {
    id: 'statusphere',
    name: 'Statusphere',
    category: 'Emoji Status',
    description:
      'Lightweight AT Protocol social status app publishing emoji status records to your repository.',
    did: 'did:web:statusphere.xyz',
    url: 'https://atproto.com/guides/applications',
    color: '#facc15',
    glyph: 'comet',
    lexiconPrefixes: ['xyz.statusphere.'],
  },
  {
    id: 'skylights',
    name: 'Skylights',
    category: 'Media Reviews',
    description:
      'Social books, films, and media tracking backed by public AT Protocol Lexicon collections.',
    did: 'did:web:skylights.my',
    url: 'https://skylights.my',
    color: '#a78bfa',
    glyph: 'comet',
    lexiconPrefixes: ['my.skylights.'],
  },
  {
    id: 'rocksky',
    name: 'Rocksky',
    category: 'Music Scrobbling',
    description:
      'Decentralized music scrobbling and listening history stored in your AT Protocol PDS.',
    did: 'did:web:rocksky.app',
    url: 'https://rocksky.app',
    color: '#fb923c',
    glyph: 'beacon',
    lexiconPrefixes: ['app.rocksky.'],
  },
  {
    id: 'popsky',
    name: 'Popsky',
    category: 'Reviews & Lists',
    description:
      'Community pop-culture ratings, reviews, and curated lists built on open AT Protocol records.',
    did: 'did:web:popsky.social',
    url: 'https://popsky.social',
    color: '#38bdf8',
    glyph: 'flame',
    lexiconPrefixes: ['app.popsky.'],
  },
  {
    id: 'deckblue',
    name: 'DeckBlue',
    category: 'Multi-column Client',
    description:
      'Multi-column web deck for monitoring AT Protocol feeds, lists, and notifications.',
    did: 'did:web:deck.blue',
    url: 'https://deck.blue',
    color: '#0ea5e9',
    glyph: 'columns',
    lexiconPrefixes: ['blue.deck.'],
  },
  {
    id: 'graysky',
    name: 'Graysky',
    category: 'Mobile Client',
    description:
      'Third-party mobile AT Protocol client with custom feeds, translation, and accessibility tooling.',
    did: 'did:web:graysky.app',
    url: 'https://graysky.app',
    color: '#818cf8',
    glyph: 'comet',
    lexiconPrefixes: ['app.graysky.'],
  },
];

/**
 * Fast deterministic string hash (FNV-1a 32-bit) for stable orbital phases
 * and zero-latency fallback planet textures.
 */
function hashString(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Generates an ultra-compact inline SVG planet avatar used as a zero-latency
 * placeholder while a remote profile avatar loads (or when an account has no avatar).
 */
export function createProceduralAvatar(handle) {
  const h = hashString(handle);
  const a = h % 360;
  const b = (a + 68 + (h % 45)) % 360;
  const c = (a + 145) % 360;
  const initials =
    handle
      .replace(/^@/, '')
      .replace(/^did:[a-z]+:/, '')
      .split(/[.\-_]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'AT';

  const bandOffset = 68 + (h % 38);
  const ringTilt = -24 + (h % 48);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160">
    <defs>
      <radialGradient id="g" cx="32%" cy="28%" r="72%">
        <stop offset="0%" stop-color="hsl(${a} 95% 78%)"/>
        <stop offset="45%" stop-color="hsl(${a} 82% 52%)"/>
        <stop offset="85%" stop-color="hsl(${b} 76% 32%)"/>
        <stop offset="100%" stop-color="hsl(${b} 80% 16%)"/>
      </radialGradient>
      <linearGradient id="band" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="hsl(${c} 95% 76%)" stop-opacity="0"/>
        <stop offset="50%" stop-color="hsl(${c} 95% 78%)" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="hsl(${a} 95% 80%)" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <circle cx="80" cy="80" r="80" fill="url(#g)"/>
    <ellipse cx="80" cy="${bandOffset}" rx="92" ry="18" transform="rotate(${ringTilt} 80 80)" fill="url(#band)"/>
    <ellipse cx="58" cy="48" rx="30" ry="16" transform="rotate(-26 58 48)" fill="#ffffff" opacity="0.24"/>
    <text x="80" y="94" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="44" font-weight="700" letter-spacing="2" fill="#f8fafc" opacity="0.92">${initials}</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Normalizes and validates an AT Protocol handle or DID.
 * @param {string} raw
 * @returns {{ value: string, isDid: boolean } | null}
 */
export function normalizeIdentifier(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^@+/, '');
  if (!trimmed) return null;

  if (/^did:[a-z]+:[a-zA-Z0-9._:%-]+$/.test(trimmed)) {
    return { value: trimmed, isDid: true };
  }

  const lower = trimmed.toLowerCase();
  const handlePattern =
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
  if (handlePattern.test(lower)) {
    return { value: lower, isDid: false };
  }

  return null;
}

/**
 * Safely validates external app URLs so only http(s) destinations are ever rendered.
 */
export function sanitizeExternalUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    // Invalid URL
  }
  return null;
}

/**
 * Formats an auto-discovered domain into a clean human-readable app name.
 */
function formatAuthorityName(domain) {
  const label = domain.split('.')[0] || domain;
  return label
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Computes maximum collision-free satellite count for a given orbital ring based
 * on its circumference and minimum inter-satellite arc spacing.
 */
function getRingCapacity(ring) {
  if (ring === 1) return 3;
  const circumference = 2 * Math.PI * getRingRadius(ring);
  return Math.max(4, Math.floor(circumference / MIN_ARC_SPACING));
}

/**
 * Chooses an airy, balanced number of orbital rings (up to `MAX_ORBITS = 8`, expanding
 * further only if > 50 satellites are enabled simultaneously) based on satellite count.
 * Targets ~3–5 satellites per outer ring so up to 32 apps sit spaciously across 8 orbits.
 */
function chooseOuterRingCount(outerCount) {
  if (outerCount <= 0) return 0;

  // Desired spacious ring count targeting ~3.5–4.5 apps per outer ring up to 8 total orbits (7 outer rings)
  let desiredOuterRings = Math.min(MAX_ORBITS - 1, Math.max(1, Math.ceil(outerCount / 4.3)));
  if (outerCount >= 4 && desiredOuterRings < 2) desiredOuterRings = 2;
  if (outerCount >= 9 && desiredOuterRings < 3) desiredOuterRings = 3;

  // Ensure total circumference capacity across rings 2..(1 + desiredOuterRings) fits all satellites
  let totalCap = 0;
  for (let i = 0; i < desiredOuterRings; i++) {
    totalCap += getRingCapacity(2 + i);
  }
  while (totalCap < outerCount) {
    desiredOuterRings += 1;
    totalCap += getRingCapacity(1 + desiredOuterRings);
  }

  return desiredOuterRings;
}

/**
 * Overlap-free Keplerian orbital allocator (exported so UI visibility toggles can
 * dynamically re-balance rings whenever apps are enabled/disabled):
 * - Places core apps (`priorityRing === 1`, e.g. Bluesky & Atmospheric.al) on Ring 1.
 * - Dynamically scales across 2..8 rings (e.g. 32 apps spread evenly over 8 spacious orbits).
 * - Enforces **exact uniform angular velocity** per ring and **exact `2π / n` spacing**
 *   with zero angle jitter, mathematically preventing intra-ring collisions forever.
 */
export function assignOrbitalParameters(apps, seedSource) {
  const seedHash = typeof seedSource === 'number' ? seedSource : hashString(String(seedSource || 'atproto'));

  const coreApps = apps.filter((a) => a.priorityRing === 1);
  const outerApps = apps
    .filter((a) => a.priorityRing !== 1)
    .sort((a, b) => (b.scopes?.length || 0) - (a.scopes?.length || 0) || a.name.localeCompare(b.name));

  const rings = new Map();

  // Ring 1 holds core apps (capped cleanly at Ring 1 capacity)
  const ring1Cap = getRingCapacity(1);
  const ring1Items = coreApps.slice(0, ring1Cap);
  const overflowCore = coreApps.slice(ring1Cap);
  if (ring1Items.length > 0) {
    rings.set(1, ring1Items);
  }

  const remaining = [...overflowCore, ...outerApps];

  if (remaining.length > 0) {
    const outerRingCount = chooseOuterRingCount(remaining.length);
    const outerRingNumbers = [];
    for (let i = 0; i < outerRingCount; i++) {
      const r = 2 + i;
      outerRingNumbers.push(r);
      rings.set(r, []);
    }

    // Weight each outer ring softly by circumference^0.55 so inner rings aren't starved
    // and outer rings stay airy (~3-5 apps per ring for 23-32 total apps)
    const capacities = outerRingNumbers.map((r) => getRingCapacity(r));
    const weights = outerRingNumbers.map((r) => Math.pow(getRingRadius(r), 0.55));
    const weightSum = weights.reduce((acc, w) => acc + w, 0);

    const quotas = capacities.map((cap, i) =>
      Math.min(cap, Math.floor((remaining.length * weights[i]) / weightSum))
    );

    // Guarantee every chosen ring receives at least 1 satellite when remaining >= outerRingCount
    if (remaining.length >= outerRingNumbers.length) {
      for (let i = 0; i < quotas.length; i++) {
        if (quotas[i] === 0) quotas[i] = 1;
      }
      // Trim if we overshot remaining.length
      let sum = quotas.reduce((a, b) => a + b, 0);
      for (let i = quotas.length - 1; i >= 0 && sum > remaining.length; i--) {
        if (quotas[i] > 1) {
          quotas[i] -= 1;
          sum -= 1;
        }
      }
    }

    // Distribute remaining slots to rings with lowest weighted fill ratio
    let assigned = quotas.reduce((acc, q) => acc + q, 0);
    while (assigned < remaining.length) {
      let bestIdx = 0;
      let bestScore = Infinity;
      for (let i = 0; i < outerRingNumbers.length; i++) {
        if (quotas[i] >= capacities[i]) continue;
        const score = quotas[i] / weights[i];
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      quotas[bestIdx] += 1;
      assigned += 1;
    }

    let cursor = 0;
    for (let i = 0; i < outerRingNumbers.length; i++) {
      const r = outerRingNumbers[i];
      const count = quotas[i];
      if (count > 0) {
        rings.set(r, remaining.slice(cursor, cursor + count));
        cursor += count;
      } else {
        rings.delete(r);
      }
    }
  }

  const positioned = [];
  for (const [ring, group] of rings.entries()) {
    if (group.length === 0) continue;

    // Golden-angle staggered starting phase per ring so satellites don't line up radially at t=0
    const basePhase = ((seedHash % 360) * Math.PI) / 180 + ring * 2.39996;
    const step = (Math.PI * 2) / group.length;

    // Strict Keplerian uniform velocity for ALL satellites on this ring (prevents overtaking/overlap!)
    const direction = ring % 2 === 0 ? -1 : 1;
    const ringAngularSpeed = direction * (0.21 / Math.pow(ring, 0.72));

    group.forEach((app, idx) => {
      const appHash = hashString(`${app.id}:${seedHash}`);
      positioned.push({
        ...app,
        orbitRing: ring,
        initialAngle: basePhase + idx * step,
        angularSpeed: ringAngularSpeed,
        // Gentle weightless vertical drift bounded well inside radial ring clearance (72px)
        driftAmp: 3.0 + (appHash % 3),
        driftFreq: 1.0 + (appHash % 8) * 0.14,
        driftPhase: (appHash % 628) / 100,
      });
    });
  }

  return positioned.sort((a, b) => a.orbitRing - b.orbitRing || a.name.localeCompare(b.name));
}

/**
 * Fetch JSON with AbortSignal composition and slow-3G-friendly timeout.
 */
async function fetchJsonWithTimeout(url, { timeoutMs = 10000, signal, headers = {} } = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);

  const onExternalAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutId);
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
    });
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errBody = await response.json();
        if (errBody?.message) detail = errBody.message;
      } catch {
        // Non-JSON error body
      }
      throw new Error(detail);
    }
    return await response.json();
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * XRPC 1: Resolve an AT Protocol domain handle (e.g. `splitti.online`) to its canonical DID.
 * Endpoint: `GET https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle`
 */
export async function resolveHandleToDid(handle, options = {}) {
  const url = `${PUBLIC_BSKY_API}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`;
  const data = await fetchJsonWithTimeout(url, options);
  if (!data?.did) {
    throw new Error(`Could not resolve DID for handle "@${handle}".`);
  }
  return data.did;
}

/**
 * XRPC 2: Resolve a DID Document (`did:plc` via PLC Directory or `did:web` via `.well-known/did.json`)
 * to discover the account's Personal Data Server (PDS) endpoint (`#atproto_pds`).
 */
export async function resolveDidDocument(did, options = {}) {
  let docUrl;
  if (did.startsWith('did:plc:')) {
    docUrl = `${PLC_DIRECTORY_API}/${encodeURIComponent(did)}`;
  } else if (did.startsWith('did:web:')) {
    const domain = decodeURIComponent(did.slice('did:web:'.length));
    docUrl = `https://${domain}/.well-known/did.json`;
  } else {
    throw new Error(`Unsupported DID method: ${did}`);
  }

  const didDoc = await fetchJsonWithTimeout(docUrl, options);
  const pdsService = didDoc?.service?.find(
    (svc) => svc.id === '#atproto_pds' || svc.type === 'AtprotoPersonalDataServer'
  );
  const pdsEndpoint = sanitizeExternalUrl(pdsService?.serviceEndpoint) || 'https://bsky.social';

  return { didDoc, pdsEndpoint };
}

/**
 * XRPC 3: Fetch public actor profile metadata (displayName, avatar, bio, handle).
 * Endpoint: `GET https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile`
 */
export async function fetchPublicProfile(actor, options = {}) {
  const url = `${PUBLIC_BSKY_API}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`;
  return fetchJsonWithTimeout(url, options);
}

/**
 * XRPC 4: Inspect an account's public repository Lexicon collections directly from their PDS.
 * Endpoint: `GET <pdsEndpoint>/xrpc/com.atproto.repo.describeRepo?repo=<did>`
 */
export async function fetchRepoCollections(did, pdsEndpoint, options = {}) {
  const endpoint = pdsEndpoint.replace(/\/$/, '');
  const url = `${endpoint}/xrpc/com.atproto.repo.describeRepo?repo=${encodeURIComponent(did)}`;
  const repoInfo = await fetchJsonWithTimeout(url, options);
  return Array.isArray(repoInfo?.collections) ? repoInfo.collections : [];
}

/**
 * Decodes a 13-character AT Protocol TID (Timestamp Identifier) into Unix epoch ms.
 * Top 53 bits represent UTC microseconds since Unix epoch.
 */
export function decodeTidTimestampMs(rkey) {
  if (typeof rkey !== 'string' || rkey.length !== 13) return null;
  let value = 0n;
  for (let i = 0; i < 13; i++) {
    const idx = TID_ALPHABET.indexOf(rkey[i]);
    if (idx < 0) return null;
    value = (value << 5n) | BigInt(idx);
  }
  const micros = Number(value >> 10n);
  const ms = Math.floor(micros / 1000);
  if (!Number.isFinite(ms) || ms < MIN_VALID_EPOCH_MS || ms > Date.now() + 86_400_000) {
    return null;
  }
  return ms;
}

/**
 * Extracts a reliable Unix epoch ms timestamp from an AT Protocol repo record.
 * Prefers the rkey TID (exact PDS write time), falling back to record timestamp fields.
 */
function extractRecordTimestampMs(record) {
  if (!record || typeof record !== 'object') return null;

  const rkey = typeof record.uri === 'string' ? record.uri.split('/').pop() : null;
  const tidMs = decodeTidTimestampMs(rkey);
  if (tidMs !== null) return tidMs;

  const val = record.value;
  if (val && typeof val === 'object') {
    const candidateKeys = [
      'updatedAt',
      'createdAt',
      'playedTime',
      'publishedAt',
      'indexedAt',
      'timestamp',
      'addedAt',
      'startedAt',
    ];
    const maxAllowed = Date.now() + 86_400_000;
    for (const key of candidateKeys) {
      const raw = val[key];
      if (typeof raw !== 'string') continue;
      const parsed = Date.parse(raw);
      if (Number.isFinite(parsed) && parsed >= MIN_VALID_EPOCH_MS && parsed <= maxAllowed) {
        return parsed;
      }
    }
  }

  return null;
}

/**
 * Classifies a known activity timestamp into `'active'`, `'recent'`, `'dormant'`, or `'unknown'`.
 */
export function classifyRecency(timestampMs) {
  if (!Number.isFinite(timestampMs)) return 'unknown';
  const ageMs = Math.max(0, Date.now() - timestampMs);
  if (ageMs <= ACTIVE_WINDOW_MS) return 'active';
  if (ageMs <= RECENT_WINDOW_MS) return 'recent';
  return 'dormant';
}

/**
 * Formats a known epoch timestamp into a concise human-readable relative age.
 */
export function formatActivityAge(timestampMs) {
  if (!Number.isFinite(timestampMs)) return 'Unknown';
  const ageSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (ageSec < 60) return 'Just now';
  if (ageSec < 3600) return `${Math.floor(ageSec / 60)}m ago`;
  if (ageSec < 86400) return `${Math.floor(ageSec / 3600)}h ago`;
  const days = Math.floor(ageSec / 86400);
  if (days === 1) return '1d ago';
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  const years = Math.floor(days / 365);
  return `${years}y ago`;
}

/**
 * Ranks an app's Lexicon collections so activity streams (posts, plays, photos, votes)
 * are probed before singleton config/profile collections (`self`, `preference`, `profile`).
 */
function prioritizeCollectionsForRecency(collections) {
  const lowSignal = /(?:^|\.)(?:profile|self|preference|preferences|declaration|actor|domain)$/i;
  const highSignal =
    /(?:^|\.)(?:post|feed|play|status|sprout|tend|photo|gallery|vote|book|review|document|entry|like|repost|follow|session|log|rsvp|oekaki|visit|use)$/i;

  return [...collections].sort((a, b) => {
    const score = (nsid) => {
      if (highSignal.test(nsid)) return 2;
      if (lowSignal.test(nsid)) return 0;
      return 1;
    };
    return score(b) - score(a);
  });
}

/**
 * Fetches the newest record timestamp for a single collection via `com.atproto.repo.listRecords`.
 */
async function fetchCollectionLatestTimestampMs(did, pdsEndpoint, collection, { signal } = {}) {
  const endpoint = pdsEndpoint.replace(/\/$/, '');
  const url = `${endpoint}/xrpc/com.atproto.repo.listRecords?repo=${encodeURIComponent(did)}&collection=${encodeURIComponent(collection)}&limit=1`;
  const data = await fetchJsonWithTimeout(url, { timeoutMs: 6500, signal });
  const latest = Array.isArray(data?.records) ? data.records[0] : null;
  return extractRecordTimestampMs(latest);
}

/**
 * Sorts an array of satellites by recency (newest activity first), keeping Ring 1
 * core apps at the top and placing apps with unknown recency last.
 */
export function sortSatellitesByRecency(satellites) {
  return [...(satellites || [])].sort((a, b) => {
    const aCore = a.priorityRing === 1 ? 1 : 0;
    const bCore = b.priorityRing === 1 ? 1 : 0;
    if (aCore !== bCore) return bCore - aCore;

    const aTs = Number.isFinite(a.lastActivityAt) ? a.lastActivityAt : -1;
    const bTs = Number.isFinite(b.lastActivityAt) ? b.lastActivityAt : -1;
    if (aTs !== bTs) return bTs - aTs;

    return (b.allCollections?.length || b.scopes?.length || 0) -
      (a.allCollections?.length || a.scopes?.length || 0) ||
      a.name.localeCompare(b.name);
  });
}

/**
 * Background recency enricher: queries `listRecords?limit=1` across **every**
 * collection of every discovered satellite (no premature cutoff) using bounded
 * concurrency (max 3, or 1 on Save-Data).
 *
 * For each app:
 * - Emits an immediate update whenever a newer timestamp is discovered.
 * - Sorts all of the app's collections by recency descending BEFORE trimming `scopes`.
 *
 * @param {object} profile - Resolved profile payload (`did`, `pdsEndpoint`, `allSatellites`)
 * @param {{ signal?: AbortSignal, onUpdate?: (satId: string, patch: object) => void }} [options]
 */
export async function enrichSatellitesRecency(profile, { signal, onUpdate } = {}) {
  if (!profile?.did || !profile?.pdsEndpoint || !Array.isArray(profile.allSatellites)) {
    return;
  }

  const queue = profile.allSatellites.filter(
    (sat) =>
      Array.isArray(sat.allCollections || sat.scopes) &&
      (sat.allCollections || sat.scopes).length > 0
  );

  if (queue.length === 0) return;

  const saveData = Boolean(navigator?.connection?.saveData);
  const concurrency = saveData ? 1 : 3;
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < queue.length) {
      if (signal?.aborted) return;
      const sat = queue[nextIndex++];
      const rawCollections = sat.allCollections || sat.scopes || [];
      // Check ALL collections (prioritized so high-signal collections resolve earliest, never truncated)
      const candidates = prioritizeCollectionsForRecency(rawCollections);

      let newestMs = null;
      const collectionTimestamps = new Map();

      for (const col of candidates) {
        if (signal?.aborted) return;
        let ts = null;
        try {
          ts = await fetchCollectionLatestTimestampMs(
            profile.did,
            profile.pdsEndpoint,
            col,
            { signal }
          );
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }

        collectionTimestamps.set(col, ts);

        if (ts !== null && (newestMs === null || ts > newestMs)) {
          newestMs = ts;
          // Emit progressive update immediately so dots light up as soon as newer activity is found
          const recency = classifyRecency(newestMs);
          onUpdate?.(sat.id, {
            recency,
            lastActivityAt: newestMs,
            active: recency === 'active',
            lastActive: formatActivityAge(newestMs),
          });
        }
      }

      if (signal?.aborted) return;

      // Sort ALL collections for this app by recency descending BEFORE slicing `scopes`
      const sortedCollections = [...candidates].sort((a, b) => {
        const aTs = collectionTimestamps.get(a) ?? -1;
        const bTs = collectionTimestamps.get(b) ?? -1;
        if (aTs !== bTs) return bTs - aTs;
        return a.localeCompare(b);
      });

      const recency = classifyRecency(newestMs);
      const patch = {
        recency,
        lastActivityAt: newestMs,
        active: recency === 'active',
        lastActive: newestMs !== null ? formatActivityAge(newestMs) : 'Unknown',
        allCollections: sortedCollections,
        scopes: sortedCollections.slice(0, 8),
        collectionTimestamps: Object.fromEntries(collectionTimestamps),
      };

      onUpdate?.(sat.id, patch);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, () => worker());
  await Promise.all(workers);
}

/**
 * XRPC 5 (Authenticated OAuth 2.1 + DPoP Hook):
 *
 * Private OAuth client authorizations and App Passwords require an authenticated
 * DPoP-bound session with the account owner's PDS. Pass an `accessToken` when wired
 * to `@atproto/oauth-client-browser` to merge private OAuth grants alongside public
 * repository Lexicon collections.
 */
export async function fetchOAuthAuthorizations(did, pdsEndpoint, accessToken = null) {
  if (!accessToken) {
    return [];
  }

  /*
   * Authenticated PDS integration template:
   *
   * const url = `${pdsEndpoint.replace(/\/$/, '')}/xrpc/com.atproto.server.listAppPasswords`;
   * const res = await fetch(url, {
   *   headers: {
   *     Authorization: `DPoP ${accessToken}`,
   *     DPoP: await createDpopProof('GET', url, accessToken),
   *     Accept: 'application/json',
   *   },
   * });
   * const { passwords = [] } = await res.json();
   * return passwords.map(...);
   */
  void did;
  void pdsEndpoint;
  return [];
}

/**
 * Maps ALL real Lexicon NSIDs returned by `com.atproto.repo.describeRepo` into orbiting satellites
 * with no arbitrary truncation cap.
 */
function mapCollectionsToSatellites(collections, seedHash, extraApps = []) {
  const matched = new Map();
  const unmatchedAuthorities = new Map();

  for (const nsid of collections) {
    let foundCatalogApp = false;
    for (const app of APP_CATALOG) {
      if (app.lexiconPrefixes?.some((prefix) => nsid.startsWith(prefix))) {
        foundCatalogApp = true;
        if (!matched.has(app.id)) {
          matched.set(app.id, {
            id: app.id,
            name: app.name,
            category: app.category,
            description: app.description,
            did: app.did,
            url: sanitizeExternalUrl(app.url),
            color: app.color,
            glyph: app.glyph,
            priorityRing: app.priorityRing || null,
            active: false,
            recency: 'unknown',
            lastActivityAt: null,
            scopes: [nsid],
            allCollections: [nsid],
            authorizedAt: 'PDS Repo',
            lastActive: 'Checking…',
          });
        } else {
          const existing = matched.get(app.id);
          if (!existing.allCollections.includes(nsid)) {
            existing.allCollections.push(nsid);
          }
          if (existing.scopes.length < 8 && !existing.scopes.includes(nsid)) {
            existing.scopes.push(nsid);
          }
        }
        break;
      }
    }

    if (!foundCatalogApp) {
      // Derive third-party app authority from reversed NSID segments (e.g. `to.atpota.garden.sprout` -> `atpota.to`)
      const segments = nsid.split('.');
      if (segments.length >= 3) {
        const authority = `${segments[1]}.${segments[0]}`;
        if (!unmatchedAuthorities.has(authority)) {
          unmatchedAuthorities.set(authority, []);
        }
        unmatchedAuthorities.get(authority).push(nsid);
      }
    }
  }

  // Promote EVERY discovered third-party Lexicon namespace into an orbiting satellite (no cap)
  const palette = ['#22d3ee', '#c084fc', '#fbbf24', '#34d399', '#f472b6', '#60a5fa', '#fb923c', '#a78bfa'];
  const glyphs = ['orbit', 'comet', 'beacon', 'branch', 'flame', 'columns', 'leaf', 'feather'];
  let extraIdx = 0;

  for (const [domain, nsids] of unmatchedAuthorities.entries()) {
    const id = `lexicon-${domain}`;
    matched.set(id, {
      id,
      name: formatAuthorityName(domain),
      category: 'ATProto Lexicon App',
      description: `Discovered via ${nsids.length} public Lexicon collection${nsids.length > 1 ? 's' : ''} (${nsids.slice(0, 3).join(', ')}) stored in this account's PDS repository.`,
      did: `did:web:${domain}`,
      url: sanitizeExternalUrl(`https://${domain}`),
      color: palette[extraIdx % palette.length],
      glyph: glyphs[extraIdx % glyphs.length],
      priorityRing: null,
      active: false,
      recency: 'unknown',
      lastActivityAt: null,
      scopes: nsids.slice(0, 8),
      allCollections: [...nsids],
      authorizedAt: 'PDS Repo',
      lastActive: 'Checking…',
    });
    extraIdx += 1;
  }

  for (const oauthApp of extraApps) {
    if (oauthApp?.id && !matched.has(oauthApp.id)) {
      matched.set(oauthApp.id, oauthApp);
    }
  }

  const allRanked = sortSatellitesByRecency(Array.from(matched.values()));
  return allRanked;
}

/**
 * Given all discovered apps and a set/array of hidden app IDs, returns the
 * overlap-free orbital layout for the currently enabled satellites.
 */
export function computeVisibleSatellites(allSatellites, hiddenAppIds = [], handle = 'atproto') {
  const hiddenSet = new Set(hiddenAppIds || []);
  const visible = (allSatellites || []).filter((app) => !hiddenSet.has(app.id));
  return assignOrbitalParameters(visible, handle);
}

/**
 * Computes default hidden app IDs AFTER sorting by recency: shows ALL apps up to
 * `DEFAULT_VISIBLE_LIMIT` (32), and defers any apps ranked 33+ to unchecked in the App List.
 */
export function getDefaultHiddenAppIds(allSatellites) {
  const sorted = sortSatellitesByRecency(allSatellites);
  if (sorted.length <= DEFAULT_VISIBLE_LIMIT) {
    return [];
  }
  return sorted.slice(DEFAULT_VISIBLE_LIMIT).map((app) => app.id);
}

/**
 * Resolves a live AT Protocol account and all of its orbiting connected apps via XRPC.
 *
 * @param {string} rawInput - Bluesky/atproto handle (e.g. `splitti.online`) or DID (`did:plc:...`)
 * @param {{ signal?: AbortSignal, accessToken?: string | null }} [options]
 */
export async function resolveAccount(rawInput, { signal, accessToken = null } = {}) {
  const normalized = normalizeIdentifier(rawInput);
  if (!normalized) {
    throw new Error('Please enter a valid Bluesky/atproto handle (e.g. splitti.online) or DID.');
  }

  const did = normalized.isDid
    ? normalized.value
    : await resolveHandleToDid(normalized.value, { signal });

  const [profileResult, didDocResult] = await Promise.allSettled([
    fetchPublicProfile(did, { signal }),
    resolveDidDocument(did, { signal }),
  ]);

  const profile = profileResult.status === 'fulfilled' ? profileResult.value : null;
  const pdsEndpoint =
    didDocResult.status === 'fulfilled' ? didDocResult.value.pdsEndpoint : 'https://bsky.social';

  let collections = [];
  let repoWarning = null;
  try {
    collections = await fetchRepoCollections(did, pdsEndpoint, { signal });
  } catch {
    repoWarning = 'PDS repository listing unavailable; showing primary profile collections.';
    collections = ['app.bsky.actor.profile'];
  }

  const oauthApps = await fetchOAuthAuthorizations(did, pdsEndpoint, accessToken);
  const handle = profile?.handle || (normalized.isDid ? did : normalized.value);
  const seedHash = hashString(handle);

  const allSatellites = mapCollectionsToSatellites(collections, seedHash, oauthApps);
  const hiddenAppIds = getDefaultHiddenAppIds(allSatellites);
  const satellites = computeVisibleSatellites(allSatellites, hiddenAppIds, handle);
  const fallbackAvatarUrl = createProceduralAvatar(handle);
  const safeAvatar =
    profile?.avatar && sanitizeExternalUrl(profile.avatar) ? profile.avatar : fallbackAvatarUrl;

  return {
    handle,
    did,
    displayName: profile?.displayName || handle.split('.')[0],
    bio: profile?.description || 'Public AT Protocol account resolved via XRPC.',
    pdsEndpoint,
    avatarUrl: safeAvatar,
    fallbackAvatarUrl,
    allSatellites,
    hiddenAppIds,
    satellites,
    collectionCount: collections.length,
    repoWarning,
    source: 'live',
    fetchedAt: Date.now(),
  };
}
