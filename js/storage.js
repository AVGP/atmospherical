/**
 * Atmospheric.al — Offline Visualization Persistence (IndexedDB + fallback)
 *
 * Persists resolved orbital visualizations locally so previously scanned accounts
 * can be re-opened and explored smoothly even while completely offline.
 */

const DB_NAME = 'atmospherical-offline-db';
const DB_VERSION = 1;
const STORE_NAME = 'visualizations';
const MAX_SAVED_ITEMS = 25;
const LS_FALLBACK_KEY = 'atmospherical:cached-visualizations:v1';

let dbPromise = null;

/**
 * Yields to the browser main thread using `scheduler.yield()` when available
 * to maintain low Interaction to Next Paint (INP) latency.
 */
export async function yieldToMain() {
  if ('scheduler' in globalThis && typeof globalThis.scheduler?.yield === 'function') {
    return globalThis.scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function openDatabase() {
  if (dbPromise) return dbPromise;
  if (!('indexedDB' in globalThis)) {
    return Promise.resolve(null);
  }

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('savedAt', 'savedAt', { unique: false });
          store.createIndex('did', 'did', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function readFallbackMap() {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeFallbackMap(map) {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(map));
  } catch {
    // Quota exceeded or storage disabled; fail gracefully
  }
}

function normalizeKey(handle) {
  return String(handle || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
}

/**
 * Saves a resolved visualization snapshot for instant offline replay.
 * Automatically trims oldest entries beyond `MAX_SAVED_ITEMS`.
 */
export async function saveVisualization(payload) {
  if (!payload?.handle) return null;

  const key = normalizeKey(payload.handle);
  const record = {
    ...payload,
    key,
    savedAt: Date.now(),
  };

  const db = await openDatabase();
  if (!db) {
    const map = readFallbackMap();
    map[key] = record;
    const entries = Object.values(map)
      .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))
      .slice(0, MAX_SAVED_ITEMS);
    const pruned = {};
    for (const item of entries) pruned[item.key] = item;
    writeFallbackMap(pruned);
    return record;
  }

  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  // Trim old entries asynchronously without blocking interaction
  await pruneOldVisualizations(db);
  return record;
}

async function pruneOldVisualizations(db) {
  const all = await listVisualizations();
  if (all.length <= MAX_SAVED_ITEMS) return;

  const toDelete = all.slice(MAX_SAVED_ITEMS);
  await yieldToMain();

  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of toDelete) {
        store.delete(item.key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Retrieves a previously cached visualization by handle or DID.
 */
export async function getVisualization(identifier) {
  const key = normalizeKey(identifier);
  if (!key) return null;

  const db = await openDatabase();
  if (!db) {
    const map = readFallbackMap();
    if (map[key]) return map[key];
    return Object.values(map).find((item) => item.did?.toLowerCase() === key) || null;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const byHandle = store.get(key);

      byHandle.onsuccess = () => {
        if (byHandle.result) {
          resolve(byHandle.result);
          return;
        }
        // Fallback lookup by DID index
        const didReq = store.index('did').get(identifier.trim());
        didReq.onsuccess = () => resolve(didReq.result || null);
        didReq.onerror = () => resolve(null);
      };
      byHandle.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Lists all cached visualizations sorted newest-first.
 */
export async function listVisualizations() {
  const db = await openDatabase();
  if (!db) {
    return Object.values(readFallbackMap()).sort(
      (a, b) => (b.savedAt || 0) - (a.savedAt || 0)
    );
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? req.result : [];
        items.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
        resolve(items);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

/**
 * Returns the most recently viewed visualization, if any.
 */
export async function getLatestVisualization() {
  const items = await listVisualizations();
  return items[0] || null;
}

/**
 * Deletes a single cached visualization by handle.
 */
export async function deleteVisualization(handle) {
  const key = normalizeKey(handle);
  if (!key) return;

  const db = await openDatabase();
  if (!db) {
    const map = readFallbackMap();
    delete map[key];
    writeFallbackMap(map);
    return;
  }

  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Downsamples a CORS-enabled remote avatar image into a compact 160x160 data URL
 * so live profile planets still render their avatar offline.
 */
export async function compressAvatarForOffline(imgElement) {
  try {
    if (!imgElement || !imgElement.naturalWidth || !imgElement.naturalHeight) {
      return null;
    }
    const size = 160;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Center-crop cover draw
    const scale = Math.max(size / imgElement.naturalWidth, size / imgElement.naturalHeight);
    const drawW = imgElement.naturalWidth * scale;
    const drawH = imgElement.naturalHeight * scale;
    ctx.drawImage(imgElement, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH);

    // Prefer WebP for tiny storage footprint, fall back to JPEG
    const webp = canvas.toDataURL('image/webp', 0.8);
    if (webp.startsWith('data:image/webp')) {
      return webp;
    }
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    // Tainted canvas (no CORS header on avatar host) — skip silently
    return null;
  }
}
