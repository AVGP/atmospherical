/**
 * Atmospheric.al — Main Application Controller
 *
 * Orchestrates:
 * - Deferred non-critical CSS activation & header layout offset measurement
 * - Service Worker registration, offline/online status monitoring, & PWA install prompt
 * - Real AT Protocol (atproto) XRPC account resolution with IndexedDB offline caching
 * - Orbital Canvas physics engine, GPU-composited HUD tooltip, Control Panel, & keyboard navigation
 */

import {
  DEFAULT_VISIBLE_LIMIT,
  computeVisibleSatellites,
  enrichSatellitesRecency,
  formatActivityAge,
  getDefaultHiddenAppIds,
  normalizeIdentifier,
  resolveAccount,
  sortSatellitesByRecency,
} from './atproto-client.js?v=10';
import { OrbitalEngine } from './orbital-engine.js?v=10';
import {
  compressAvatarForOffline,
  deleteVisualization,
  getLatestVisualization,
  getVisualization,
  listVisualizations,
  saveVisualization,
  yieldToMain,
} from './storage.js?v=10';
import {
  hidePopoverCompat,
  initOverlayFallbacks,
  renderCachedHistory,
  renderPlanetPanel,
  renderSatelliteManifestTable,
  renderSatellitePanel,
  setPanelVisible,
} from './ui-panel.js?v=10';

const DEFAULT_HANDLE = 'splitti.online';

// Activate deferred component CSS without inline event handlers
const deferredCss = document.getElementById('deferred-css');
if (deferredCss) {
  deferredCss.media = 'all';
}

// Install progressive-enhancement fallbacks for `commandfor` / `[popover]`
initOverlayFallbacks();

// DOM references
const topBar = document.getElementById('top-bar');
const form = document.getElementById('handle-form');
const handleInput = document.getElementById('handle-input');
const handleError = document.getElementById('handle-error');
const scanBtn = document.getElementById('scan-btn');
const recentHandlesList = document.getElementById('recent-handles');

const offlineBadge = document.getElementById('offline-badge');
const installBtn = document.getElementById('install-btn');

const canvas = document.getElementById('orbital-canvas');
const hudTooltip = document.getElementById('hud-tooltip');
const hudTooltipName = document.getElementById('hud-tooltip-name');
const hudTooltipTag = document.getElementById('hud-tooltip-tag');

const panelRefs = {
  panel: document.getElementById('control-panel'),
  badge: document.getElementById('panel-status-badge'),
  title: document.getElementById('panel-title'),
  subtitle: document.getElementById('panel-subtitle'),
  body: document.getElementById('panel-body'),
};
const panelCloseBtn = document.getElementById('panel-close-btn');

const pauseBtn = document.getElementById('pause-btn');
const pauseIcon = document.getElementById('pause-icon');
const pauseLabel = document.getElementById('pause-label');
const resetViewBtn = document.getElementById('reset-view-btn');
const zoomInBtn = document.getElementById('zoom-in-btn');
const zoomOutBtn = document.getElementById('zoom-out-btn');
const prevSatBtn = document.getElementById('prev-sat-btn');
const nextSatBtn = document.getElementById('next-sat-btn');

const historyPopover = document.getElementById('history-popover');
const historyList = document.getElementById('history-list');
const manifestPopover = document.getElementById('manifest-popover');
const manifestSummary = document.getElementById('manifest-summary');
const manifestShowAllBtn = document.getElementById('manifest-show-all');
const manifestCoreOnlyBtn = document.getElementById('manifest-core-only');
const manifestCaption = document.getElementById('manifest-caption');
const manifestTbody = document.getElementById('manifest-tbody');

const livePolite = document.getElementById('live-polite');
const liveAssertive = document.getElementById('live-assertive');

// Application state
let currentProfile = null;
let selectedSatelliteId = null;
let activeController = null;
let recencyController = null;
let manifestRenderTimer = 0;
let deferredInstallPrompt = null;
let politeTimer = 0;

/**
 * Centralized screen-reader announcements (debounced politely to avoid speech collisions).
 */
function announce(message, urgency = 'polite') {
  const region = urgency === 'assertive' ? liveAssertive : livePolite;
  if (!region) return;
  if (urgency === 'polite') {
    clearTimeout(politeTimer);
    politeTimer = window.setTimeout(() => {
      region.textContent = '';
      requestAnimationFrame(() => {
        region.textContent = message;
      });
    }, 120);
  } else {
    region.textContent = '';
    requestAnimationFrame(() => {
      region.textContent = message;
    });
  }
}

/**
 * Updates top-bar offset token so floating drawers never collide with the search bar.
 */
function observeHeaderHeight() {
  if (!topBar) return;
  const syncHeight = () => {
    const h = Math.ceil(topBar.getBoundingClientRect().height);
    if (h > 0) {
      document.documentElement.style.setProperty('--header-offset', `${h}px`);
    }
  };
  syncHeight();
  new ResizeObserver(syncHeight).observe(topBar);
}

function setOfflineBadgeVisible(isOfflineOrCached) {
  if (!offlineBadge) return;
  offlineBadge.hidden = !isOfflineOrCached;
}

function syncPauseButton(paused) {
  if (!pauseBtn) return;
  pauseBtn.setAttribute('aria-pressed', String(paused));
  pauseBtn.setAttribute('aria-label', paused ? 'Resume orbital motion' : 'Pause orbital motion');
  if (pauseIcon) pauseIcon.textContent = paused ? '▶' : '⏸';
  if (pauseLabel) pauseLabel.textContent = paused ? 'Resume' : 'Pause';
}

function showInputError(message) {
  if (!handleError || !handleInput) return;
  handleError.textContent = message;
  handleError.hidden = false;
  handleInput.setCustomValidity(message);
  handleInput.setAttribute('aria-invalid', 'true');
}

function clearInputError() {
  if (!handleError || !handleInput) return;
  handleError.textContent = '';
  handleError.hidden = true;
  handleInput.setCustomValidity('');
  handleInput.removeAttribute('aria-invalid');
}

/**
 * Updates the tiny HUD tooltip position using GPU-composited `translate3d`.
 */
function handleHoverChange(info) {
  if (!hudTooltip) return;
  if (!info) {
    hudTooltip.hidden = true;
    return;
  }

  const isSat = info.kind === 'satellite';
  const name = isSat ? info.data.name : `@${info.data.handle}`;
  let tag = 'Profile Planet';
  if (isSat) {
    const recency = info.data.recency || 'unknown';
    const age = Number.isFinite(info.data.lastActivityAt)
      ? formatActivityAge(info.data.lastActivityAt)
      : null;
    if (recency === 'active') {
      tag = age ? `Active · ${age}` : 'Active';
    } else if (recency === 'recent') {
      tag = age ? `Recent · ${age}` : 'Recent';
    } else if (recency === 'dormant') {
      tag = age ? `Older · ${age}` : 'Older';
    } else {
      tag = info.data.category || 'Connected';
    }
  }
  const accent = isSat ? info.data.color : '#38bdf8';

  hudTooltipName.textContent = name;
  hudTooltipTag.textContent = tag;
  hudTooltip.style.setProperty('--tooltip-accent', accent);
  hudTooltip.hidden = false;

  // Clamp tooltip inside viewport bounds cleanly
  const vw = window.innerWidth;
  const clampedX = Math.max(88, Math.min(vw - 88, info.x));
  const clampedY = Math.max(76, info.y);
  hudTooltip.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0) translate(-50%, -100%)`;
}

async function copyDidToClipboard(did, label) {
  try {
    await navigator.clipboard.writeText(did);
    announce(`Copied DID for ${label} to clipboard.`);
  } catch {
    announce(`DID for ${label}: ${did}`);
  }
}

// Initialize Canvas Orbital Physics Engine
const engine = new OrbitalEngine(canvas, {
  onSelectSatellite(sat) {
    selectedSatelliteId = sat.id;
    renderSatellitePanel(panelRefs, sat, { onCopyDid: copyDidToClipboard });
    setPanelVisible(panelRefs.panel, true);
    announce(`Selected ${sat.name}, ${sat.category}, on orbit ring ${sat.orbitRing}.`);
  },
  onSelectPlanet(profile) {
    selectedSatelliteId = null;
    renderPlanetPanel(panelRefs, profile, {
      onCopyDid: copyDidToClipboard,
      onSelectSatellite: (satId) => engine.focusSatellite(satId, { notify: true }),
    });
    setPanelVisible(panelRefs.panel, true);
    announce(`Inspecting profile planet ${profile.handle}.`);
  },
  onDeselect() {
    selectedSatelliteId = null;
    setPanelVisible(panelRefs.panel, false);
  },
  onHoverChange: handleHoverChange,
  async onAvatarLoaded(img, loadedUrl) {
    // Compress a compact offline copy of the live avatar into IndexedDB for offline replay
    if (
      currentProfile &&
      loadedUrl &&
      !loadedUrl.startsWith('data:') &&
      currentProfile.avatarUrl === loadedUrl
    ) {
      await yieldToMain();
      const dataUrl = await compressAvatarForOffline(img);
      if (dataUrl && currentProfile.avatarUrl === loadedUrl) {
        await saveVisualization({ ...currentProfile, avatarUrl: dataUrl });
        await refreshHistoryUI();
      }
    }
  },
});

syncPauseButton(engine.isPaused());

async function refreshHistoryUI() {
  const items = await listVisualizations();
  renderCachedHistory(historyList, recentHandlesList, items, currentProfile?.handle, {
    onLoad(saved) {
      hidePopoverCompat(historyPopover);
      applyVisualization({
        ...saved,
        source: navigator.onLine ? saved.source : 'offline-cache',
      });
      handleInput.value = saved.handle;
      announce(`Loaded saved visualization for @${saved.handle}.`);
    },
    async onDelete(handle) {
      await deleteVisualization(handle);
      await refreshHistoryUI();
      announce(`Removed cached visualization for @${handle}.`);
    },
  });
}

function renderManifest() {
  if (!currentProfile) return;
  renderSatelliteManifestTable(manifestTbody, manifestCaption, manifestSummary, currentProfile, {
    async onSelectSatellite(satId) {
      // Auto-enable app if the user clicks a hidden app to inspect it
      const hiddenSet = new Set(currentProfile.hiddenAppIds || []);
      if (hiddenSet.has(satId)) {
        hiddenSet.delete(satId);
        await updateHiddenApps(Array.from(hiddenSet), { silent: true });
      }
      hidePopoverCompat(manifestPopover);
      engine.focusSatellite(satId, { notify: true });
    },
    async onToggleApp(appId, shouldShow, appName) {
      const hiddenSet = new Set(currentProfile.hiddenAppIds || []);
      if (shouldShow) {
        hiddenSet.delete(appId);
      } else {
        hiddenSet.add(appId);
      }
      await updateHiddenApps(Array.from(hiddenSet), {
        announcePrefix: shouldShow ? `Showing ${appName}.` : `Hid ${appName}.`,
      });
    },
  });
}

async function updateHiddenApps(nextHiddenIds, { silent = false, announcePrefix = '' } = {}) {
  if (!currentProfile) return;
  const allApps = currentProfile.allSatellites || currentProfile.satellites || [];
  const validIds = new Set(allApps.map((a) => a.id));
  const cleanedHidden = Array.from(new Set(nextHiddenIds)).filter((id) => validIds.has(id));
  const satellites = computeVisibleSatellites(allApps, cleanedHidden, currentProfile.handle);

  currentProfile = {
    ...currentProfile,
    allSatellites: allApps,
    hiddenAppIds: cleanedHidden,
    hasCustomVisibility: true,
    satellites,
  };

  engine.updateVisibleSatellites(satellites);
  renderManifest();

  const ringCount = satellites.reduce((max, s) => Math.max(max, s.orbitRing || 1), 0);
  if (!silent) {
    announce(
      `${announcePrefix} ${satellites.length} of ${allApps.length} apps visible across ${ringCount} orbit${ringCount === 1 ? '' : 's'}.`.trim()
    );
  }

  await saveVisualization(currentProfile);
  await refreshHistoryUI();
}

function scheduleManifestRefresh() {
  if (manifestRenderTimer) return;
  manifestRenderTimer = window.setTimeout(() => {
    manifestRenderTimer = 0;
    renderManifest();
  }, 150);
}

/**
 * Runs low-concurrency PDS `listRecords?limit=1` recency checks in the background
 * after the orbital system is already interactive, progressively illuminating dots
 * only for satellites whose real recency timestamp is resolved.
 */
function startBackgroundRecencyEnrichment(profileSnapshot) {
  if (!navigator.onLine || !profileSnapshot?.did || !profileSnapshot?.pdsEndpoint) {
    return;
  }

  if (recencyController) {
    recencyController.abort();
  }
  recencyController = new AbortController();
  const { signal } = recencyController;
  const targetDid = profileSnapshot.did;

  enrichSatellitesRecency(profileSnapshot, {
    signal,
    onUpdate(satId, patch) {
      if (signal.aborted || !currentProfile || currentProfile.did !== targetDid) return;

      const allMatch = currentProfile.allSatellites?.find((s) => s.id === satId);
      if (allMatch) Object.assign(allMatch, patch);

      const visMatch = currentProfile.satellites?.find((s) => s.id === satId);
      if (visMatch) Object.assign(visMatch, patch);

      engine.updateSatelliteRecency(satId, patch);

      // Keep Control Panel live if this satellite is currently focused
      if (selectedSatelliteId === satId && visMatch && !panelRefs.panel.hidden) {
        renderSatellitePanel(panelRefs, visMatch, { onCopyDid: copyDidToClipboard });
      }

      scheduleManifestRefresh();
    },
  })
    .then(async () => {
      if (signal.aborted || !currentProfile || currentProfile.did !== targetDid) return;
      clearTimeout(manifestRenderTimer);
      manifestRenderTimer = 0;

      // Sort all discovered apps by recency descending now that every collection is measured
      currentProfile.allSatellites = sortSatellitesByRecency(currentProfile.allSatellites);

      // If the account has > 32 apps and the user hasn't manually customized checkboxes,
      // apply the 32-app default cutoff AFTER sorting by recency so the most active apps win
      if (
        !currentProfile.hasCustomVisibility &&
        currentProfile.allSatellites.length > DEFAULT_VISIBLE_LIMIT
      ) {
        currentProfile.hiddenAppIds = getDefaultHiddenAppIds(currentProfile.allSatellites);
        currentProfile.satellites = computeVisibleSatellites(
          currentProfile.allSatellites,
          currentProfile.hiddenAppIds,
          currentProfile.handle
        );
        engine.updateVisibleSatellites(currentProfile.satellites);
      }

      renderManifest();
      await saveVisualization(currentProfile);
    })
    .catch(() => {
      // Background enrichment is best-effort; never interrupt user interaction
    });
}

function applyVisualization(payload) {
  selectedSatelliteId = null;
  const allSatellites = payload.allSatellites || payload.satellites || [];
  const hiddenAppIds = Array.isArray(payload.hiddenAppIds) ? payload.hiddenAppIds : [];
  const satellites = computeVisibleSatellites(allSatellites, hiddenAppIds, payload.handle);

  currentProfile = {
    ...payload,
    allSatellites,
    hiddenAppIds,
    satellites,
  };

  engine.setVisualization(currentProfile);
  setPanelVisible(panelRefs.panel, false);
  renderManifest();

  document.title = `@${currentProfile.handle} | Atmospheric.al`;

  // Sync URL query string without cluttering browser history stack
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('handle', currentProfile.handle);
    window.history.replaceState(null, '', url.toString());
  } catch {
    // Ignore history API errors in restricted contexts
  }

  setOfflineBadgeVisible(!navigator.onLine || currentProfile.source === 'offline-cache');
}

/**
 * Resolves and renders an AT Protocol account via live XRPC, with instant
 * IndexedDB cache hydration for slow 3G and full offline replay.
 */
async function loadAccount(rawHandle, { save = true } = {}) {
  const normalized = normalizeIdentifier(rawHandle);
  if (!normalized) {
    showInputError('Use a valid handle (e.g. splitti.online) or DID.');
    announce('Invalid handle format. Enter a Bluesky handle like splitti.online.', 'assertive');
    return;
  }

  clearInputError();

  if (activeController) {
    activeController.abort();
  }
  if (recencyController) {
    recencyController.abort();
  }
  activeController = new AbortController();
  const { signal } = activeController;

  // Check local IndexedDB cache first for instant display offline or on slow 3G
  const cached = await getVisualization(normalized.value);

  if (!navigator.onLine) {
    if (cached) {
      applyVisualization({ ...cached, source: 'offline-cache' });
      await refreshHistoryUI();
      announce(`Offline: displaying previously saved visualization for @${cached.handle}.`);
      return;
    }
    showInputError('Offline — no cached orbit found for this handle.');
    announce(
      `You are offline and @${normalized.value} has not been cached yet. Open Saved Orbits to view previous visualizations.`,
      'assertive'
    );
    return;
  }

  // If online and we already have a cached snapshot, show it immediately while refreshing live
  if (cached) {
    applyVisualization({ ...cached, source: 'offline-cache' });
  }

  scanBtn.disabled = true;
  scanBtn.textContent = 'Resolving…';

  try {
    const result = await resolveAccount(normalized.value, { signal });
    if (signal.aborted) return;

    // Preserve any user-customized hidden app selections from the cached record
    if (cached?.hasCustomVisibility && Array.isArray(cached?.hiddenAppIds)) {
      const validIds = new Set(result.allSatellites.map((a) => a.id));
      result.hiddenAppIds = cached.hiddenAppIds.filter((id) => validIds.has(id));
      result.hasCustomVisibility = true;
      result.satellites = computeVisibleSatellites(
        result.allSatellites,
        result.hiddenAppIds,
        result.handle
      );
    }

    applyVisualization(result);
    if (save) {
      await saveVisualization(currentProfile);
      await refreshHistoryUI();
    }
    startBackgroundRecencyEnrichment(currentProfile);
    if (result.repoWarning) {
      announce(
        `Loaded @${result.handle} with ${result.satellites.length} satellites. ${result.repoWarning}`
      );
    } else {
      announce(
        `Loaded @${result.handle} with ${result.satellites.length} orbiting AT Protocol applications.`
      );
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;

    if (cached) {
      applyVisualization({ ...cached, source: 'offline-cache' });
      showInputError('AT Protocol XRPC unreachable — showing cached snapshot.');
      announce(
        `Live lookup failed; displaying cached visualization for @${cached.handle}.`,
        'assertive'
      );
    } else {
      const msg = err?.message
        ? `Could not resolve @${normalized.value}: ${err.message}`
        : `Could not resolve @${normalized.value} via AT Protocol XRPC.`;
      showInputError(msg);
      announce(msg, 'assertive');
    }
  } finally {
    scanBtn.disabled = false;
    scanBtn.textContent = 'Scan Orbit';
  }
}

// Form Validation Event Timing (clear on `input`, validate on `blur` & `submit`)
handleInput.addEventListener('input', () => {
  clearInputError();
});

handleInput.addEventListener('blur', () => {
  const val = handleInput.value.trim();
  if (val && !normalizeIdentifier(val)) {
    showInputError('Enter a domain handle (e.g. splitti.online) or did:plc:…');
  }
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  loadAccount(handleInput.value);
});

// Control Panel & Viewport Toolbar handlers
panelCloseBtn.addEventListener('click', () => {
  engine.resetCamera(false);
  setPanelVisible(panelRefs.panel, false);
});

pauseBtn.addEventListener('click', () => {
  const paused = engine.togglePaused();
  syncPauseButton(paused);
  announce(paused ? 'Orbital motion paused.' : 'Orbital motion resumed.');
});

resetViewBtn.addEventListener('click', () => {
  engine.resetCamera(false);
  setPanelVisible(panelRefs.panel, false);
  announce('Camera reset to full orbital overview.');
});

zoomInBtn.addEventListener('click', () => engine.zoomBy(1.25));
zoomOutBtn.addEventListener('click', () => engine.zoomBy(0.8));
prevSatBtn.addEventListener('click', () => engine.cycleSatellite(-1));
nextSatBtn.addEventListener('click', () => engine.cycleSatellite(1));

manifestShowAllBtn?.addEventListener('click', () => {
  updateHiddenApps([], { announcePrefix: 'Enabled all apps.' });
});

manifestCoreOnlyBtn?.addEventListener('click', () => {
  if (!currentProfile) return;
  const allApps = currentProfile.allSatellites || currentProfile.satellites || [];
  const hasCore = allApps.some((a) => a.priorityRing === 1);
  const hidden = hasCore
    ? allApps.filter((a) => a.priorityRing !== 1).map((a) => a.id)
    : allApps.slice(1).map((a) => a.id);
  updateHiddenApps(hidden, { announcePrefix: 'Showing core apps only.' });
});

// Keyboard accessibility shortcuts
document.addEventListener('keydown', (event) => {
  const target = event.target;
  const isTyping =
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target?.isContentEditable;

  if (event.key === 'Escape') {
    if (!panelRefs.panel.hidden) {
      engine.resetCamera(false);
      setPanelVisible(panelRefs.panel, false);
      announce('Closed detail panel and reset camera.');
    }
    return;
  }

  if (isTyping) return;

  if (event.key === 'ArrowRight') {
    event.preventDefault();
    engine.cycleSatellite(1);
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    engine.cycleSatellite(-1);
  } else if (event.key === '+' || event.key === '=') {
    engine.zoomBy(1.2);
  } else if (event.key === '-') {
    engine.zoomBy(0.82);
  } else if (event.key === '0') {
    engine.resetCamera(false);
    setPanelVisible(panelRefs.panel, false);
  }
});

// Online / Offline transitions
window.addEventListener('online', () => {
  setOfflineBadgeVisible(false);
  announce('Back online.');
});

window.addEventListener('offline', () => {
  setOfflineBadgeVisible(true);
  announce('You are offline. Previous visualizations remain available in Saved Orbits.');
});

// PWA Homescreen Install Prompt handling
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  installBtn.hidden = false;
});

installBtn.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  installBtn.disabled = true;
  try {
    await deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice?.outcome === 'accepted') {
      installBtn.hidden = true;
      announce('Atmospheric.al is installing to your home screen.');
    }
  } finally {
    deferredInstallPrompt = null;
    installBtn.disabled = false;
  }
});

window.addEventListener('appinstalled', () => {
  installBtn.hidden = true;
  deferredInstallPrompt = null;
  announce('Atmospheric.al installed to your home screen.');
});

// Register Service Worker for offline shell & cached replay
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const swStatusEl = document.getElementById('sw-status-text');

  const register = async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      await navigator.serviceWorker.ready;
      if (swStatusEl) {
        swStatusEl.textContent =
          'Offline engine active — app shell & saved orbits cached for offline replay.';
      }
    } catch (err) {
      console.warn('Service Worker registration skipped:', err);
    }
  };

  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}

// Initial bootstrap
async function init() {
  observeHeaderHeight();
  registerServiceWorker();
  await refreshHistoryUI();

  const params = new URLSearchParams(window.location.search);
  const requestedHandle = params.get('handle');

  if (requestedHandle && normalizeIdentifier(requestedHandle)) {
    handleInput.value = requestedHandle;
    await loadAccount(requestedHandle);
    return;
  }

  // If reopening while offline, restore the user's most recent cached visualization automatically
  const latest = await getLatestVisualization();
  if (!navigator.onLine && latest) {
    handleInput.value = latest.handle;
    applyVisualization({ ...latest, source: 'offline-cache' });
    await refreshHistoryUI();
    return;
  }

  handleInput.value = latest?.handle || DEFAULT_HANDLE;
  await loadAccount(handleInput.value);
}

init();
