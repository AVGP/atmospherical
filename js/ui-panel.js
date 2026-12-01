/**
 * Atmospheric.al — Safe DOM UI Renderers & Progressive Enhancement Fallbacks
 *
 * Security hygiene:
 * - Zero `innerHTML` usage with data; every node is built via `createElement` + `textContent`.
 * - External URLs are validated to `http:`/`https:` with `rel="noopener noreferrer"`.
 *
 * Progressive enhancement:
 * - Supports native Invoker Commands (`commandfor`/`command`) and `[popover]`,
 *   with a zero-CDN local event-delegation fallback for browsers lacking native support.
 * - Supports CSS `@starting-style` + `transition-behavior: allow-discrete` with JS fallback.
 */

import { formatActivityAge, sanitizeExternalUrl } from './atproto-client.js?v=10';

const supportsDiscreteTransitions =
  typeof window !== 'undefined' &&
  Boolean(window.CSS?.supports?.('transition-behavior', 'allow-discrete'));

const supportsNativePopover =
  typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;

const supportsInvokerCommands =
  typeof HTMLButtonElement !== 'undefined' &&
  'commandForElement' in HTMLButtonElement.prototype;

/**
 * Installs lightweight offline-safe fallbacks for browsers lacking native
 * `commandfor` Invoker Commands or the Popover API.
 */
export function initOverlayFallbacks() {
  if (!supportsInvokerCommands) {
    document.addEventListener('click', (event) => {
      const btn = event.target?.closest?.('button[commandfor]');
      if (!btn) return;
      const targetId = btn.getAttribute('commandfor');
      const command = btn.getAttribute('command');
      const target = targetId ? document.getElementById(targetId) : null;
      if (!target || !command) return;

      if (command === 'toggle-popover') {
        togglePopoverCompat(target, btn);
      } else if (command === 'show-popover') {
        showPopoverCompat(target, btn);
      } else if (command === 'hide-popover') {
        hidePopoverCompat(target, btn);
      }
    });
  }

  // Light-dismiss + Escape key fallback when native Popover API is unavailable
  if (!supportsNativePopover) {
    document.addEventListener('click', (event) => {
      const openPopovers = document.querySelectorAll('[popover].\\:popover-open');
      for (const pop of openPopovers) {
        if (pop.contains(event.target)) continue;
        const invoker = event.target?.closest?.(`button[commandfor="${pop.id}"]`);
        if (invoker) continue;
        hidePopoverCompat(pop);
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      document
        .querySelectorAll('[popover].\\:popover-open')
        .forEach((pop) => hidePopoverCompat(pop));
    });
  }

  // Keep `aria-expanded` in sync on command buttons for both native & fallback popovers
  document.querySelectorAll('[popover]').forEach((pop) => {
    pop.addEventListener('toggle', (event) => {
      const isOpen = event.newState === 'open';
      syncInvokerAriaExpanded(pop.id, isOpen);
    });
  });
}

function syncInvokerAriaExpanded(targetId, isOpen) {
  if (!targetId) return;
  document
    .querySelectorAll(`button[commandfor="${CSS.escape(targetId)}"]`)
    .forEach((btn) => btn.setAttribute('aria-expanded', String(isOpen)));
}

export function showPopoverCompat(el, triggerBtn) {
  if (!el) return;
  if (supportsNativePopover) {
    try {
      if (!el.matches(':popover-open')) el.showPopover();
    } catch {
      // Ignore if already open
    }
  } else {
    el.classList.add(':popover-open');
    syncInvokerAriaExpanded(el.id, true);
  }
  if (triggerBtn) triggerBtn.setAttribute('aria-expanded', 'true');
}

export function hidePopoverCompat(el, triggerBtn) {
  if (!el) return;
  if (supportsNativePopover) {
    try {
      if (el.matches(':popover-open')) el.hidePopover();
    } catch {
      // Ignore if already closed
    }
  } else {
    el.classList.remove(':popover-open');
    syncInvokerAriaExpanded(el.id, false);
  }
  if (triggerBtn) triggerBtn.setAttribute('aria-expanded', 'false');
}

function togglePopoverCompat(el, triggerBtn) {
  const isOpen = supportsNativePopover
    ? el.matches(':popover-open')
    : el.classList.contains(':popover-open');
  if (isOpen) {
    hidePopoverCompat(el, triggerBtn);
  } else {
    showPopoverCompat(el, triggerBtn);
  }
}

/**
 * Shows or hides the floating Control Panel using `@starting-style` +
 * `transition-behavior: allow-discrete` natively, or a clean rAF fallback on older engines.
 */
export function setPanelVisible(panelEl, visible) {
  if (!panelEl) return;

  if (supportsDiscreteTransitions) {
    if (visible) {
      panelEl.removeAttribute('hidden');
    } else {
      panelEl.setAttribute('hidden', '');
    }
    return;
  }

  // Fallback for browsers without discrete display transitions
  if (visible) {
    panelEl.removeAttribute('hidden');
    panelEl.classList.add('is-animating-fallback');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        panelEl.classList.remove('is-animating-fallback');
      });
    });
  } else {
    panelEl.setAttribute('hidden', '');
  }
}

/**
 * Helper to create an element cleanly with optional className and textContent.
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Formats relative timestamps cleanly for offline cached visualization items.
 */
export function formatSavedTime(timestamp) {
  if (!timestamp) return 'Saved';
  const diffSec = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
    }).format(new Date(timestamp));
  } catch {
    return 'Cached';
  }
}

const RECENCY_LABELS = {
  active: { badge: '● Active (≤14d)', status: 'active', signal: 'Active' },
  recent: { badge: '◐ Recent (≤90d)', status: 'recent', signal: 'Recent' },
  dormant: { badge: '○ Older (>90d)', status: 'dormant', signal: 'Quiet' },
  unknown: { badge: '◇ Connected App', status: 'unknown', signal: 'Unknown' },
};

function formatActivityDetail(sat) {
  if (Number.isFinite(sat.lastActivityAt)) {
    const rel = formatActivityAge(sat.lastActivityAt);
    const isoDate = new Date(sat.lastActivityAt).toISOString().slice(0, 10);
    return `${rel} (${isoDate})`;
  }
  return sat.lastActive || 'Unknown';
}

/**
 * Renders the selected Satellite app details into the floating Control Panel.
 */
export function renderSatellitePanel(panelRefs, sat, { onCopyDid }) {
  const { panel, badge, title, subtitle, body } = panelRefs;
  panel.style.setProperty('--panel-accent', sat.color || '#38bdf8');

  const meta = RECENCY_LABELS[sat.recency || 'unknown'] || RECENCY_LABELS.unknown;
  badge.textContent = meta.badge;
  badge.dataset.status = meta.status;

  title.textContent = sat.name;
  subtitle.textContent = sat.category || 'AT Protocol App';

  body.replaceChildren();

  // Description
  const desc = el('p', 'panel-description', sat.description);
  body.appendChild(desc);

  // DID block with copy button
  const didGroup = el('div', 'did-box');
  const didLabel = el('span', 'field-label', 'Application DID');
  const didRow = el('div', 'did-row');
  const didCode = el('code', 'did-code', sat.did);
  const copyBtn = el('button', 'icon-pill-btn', 'Copy');
  copyBtn.type = 'button';
  copyBtn.setAttribute('aria-label', `Copy DID for ${sat.name}`);
  copyBtn.addEventListener('click', () => onCopyDid(sat.did, sat.name));
  didRow.append(didCode, copyBtn);
  didGroup.append(didLabel, didRow);
  body.appendChild(didGroup);

  // Orbital Telemetry metadata (<dl>)
  const dl = el('dl', 'telemetry-grid');
  const metrics = [
    ['Orbit Ring', `Ring ${sat.orbitRing}`],
    ['Recency', meta.signal],
    ['Source', sat.authorizedAt || 'PDS Repo'],
    ['Last Activity', formatActivityDetail(sat)],
  ];
  for (const [term, value] of metrics) {
    const item = el('div', 'telemetry-item');
    item.append(el('dt', null, term), el('dd', null, value));
    dl.appendChild(item);
  }
  body.appendChild(dl);

  // OAuth Scopes / Lexicon Permissions
  if (Array.isArray(sat.scopes) && sat.scopes.length > 0) {
    const scopeSection = el('section', 'scope-section');
    scopeSection.appendChild(el('h3', 'section-subheading', 'Authorized Scopes / Lexicons'));
    const ul = el('ul', 'scope-list');
    ul.setAttribute('role', 'list');
    for (const scope of sat.scopes) {
      const li = el('li', 'scope-chip');
      li.appendChild(el('code', null, scope));
      ul.appendChild(li);
    }
    scopeSection.appendChild(ul);
    body.appendChild(scopeSection);
  }

  // External Link CTA
  const safeUrl = sanitizeExternalUrl(sat.url);
  if (safeUrl) {
    const actions = el('div', 'panel-actions');
    const link = el('a', 'primary-link-btn', `Open ${sat.name}`);
    link.href = safeUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const arrow = el('span', 'ext-arrow', '↗');
    arrow.setAttribute('aria-hidden', 'true');
    link.append(' ', arrow);
    actions.appendChild(link);
    body.appendChild(actions);
  }
}

/**
 * Renders the Central Profile Planet summary into the floating Control Panel.
 */
export function renderPlanetPanel(panelRefs, profile, { onCopyDid, onSelectSatellite }) {
  const { panel, badge, title, subtitle, body } = panelRefs;
  panel.style.setProperty('--panel-accent', '#38bdf8');

  const sourceLabel =
    profile.source === 'offline-cache'
      ? '◈ Offline Cached Profile'
      : '● AT Protocol Profile';
  badge.textContent = sourceLabel;
  badge.dataset.status = profile.source === 'offline-cache' ? 'cached' : 'active';

  title.textContent = profile.displayName || profile.handle;
  subtitle.textContent = `@${profile.handle}`;

  body.replaceChildren();

  // Profile avatar preview + bio
  const headerCard = el('div', 'planet-preview');
  const img = document.createElement('img');
  img.src = profile.avatarUrl || profile.fallbackAvatarUrl || '';
  img.alt = `${profile.displayName || profile.handle} avatar`;
  img.width = 56;
  img.height = 56;
  img.decoding = 'async';
  img.className = 'planet-preview-avatar';
  const bio = el('p', 'panel-description', profile.bio || 'AT Protocol identity');
  headerCard.append(img, bio);
  body.appendChild(headerCard);

  // Account DID with copy button
  const didGroup = el('div', 'did-box');
  const didLabel = el('span', 'field-label', 'Account DID');
  const didRow = el('div', 'did-row');
  const didCode = el('code', 'did-code', profile.did);
  const copyBtn = el('button', 'icon-pill-btn', 'Copy');
  copyBtn.type = 'button';
  copyBtn.setAttribute('aria-label', `Copy DID for ${profile.handle}`);
  copyBtn.addEventListener('click', () => onCopyDid(profile.did, profile.handle));
  didRow.append(didCode, copyBtn);
  didGroup.append(didLabel, didRow);
  body.appendChild(didGroup);

  // PDS & Satellite counts
  const allCount = (profile.allSatellites || profile.satellites || []).length;
  const visibleCount = (profile.satellites || []).length;
  const ringCount = (profile.satellites || []).reduce(
    (max, s) => Math.max(max, s.orbitRing || 1),
    0
  );
  const dl = el('dl', 'telemetry-grid');
  const metrics = [
    ['Connected Apps', visibleCount === allCount ? `${allCount} satellites` : `${visibleCount} of ${allCount} shown`],
    ['Active Orbits', `${ringCount} ring${ringCount === 1 ? '' : 's'}`],
    ['PDS Endpoint', profile.pdsEndpoint?.replace(/^https?:\/\//, '').replace(/\/$/, '') || 'bsky.social'],
    ['Snapshot', formatSavedTime(profile.savedAt || profile.fetchedAt)],
  ];
  for (const [term, value] of metrics) {
    const item = el('div', 'telemetry-item');
    item.append(el('dt', null, term), el('dd', null, value));
    dl.appendChild(item);
  }
  body.appendChild(dl);

  // Quick-jump satellite list
  if (Array.isArray(profile.satellites) && profile.satellites.length > 0) {
    const sec = el('section', 'scope-section');
    sec.appendChild(el('h3', 'section-subheading', 'Orbiting Satellites'));
    const ul = el('ul', 'quick-sat-list');
    ul.setAttribute('role', 'list');

    for (const sat of profile.satellites) {
      const li = el('li');
      const btn = el('button', 'quick-sat-btn');
      btn.type = 'button';
      btn.style.setProperty('--sat-dot', sat.color);
      const dot = el('span', 'sat-color-dot');
      dot.setAttribute('aria-hidden', 'true');
      const name = el('span', 'quick-sat-name', sat.name);
      const ring = el('span', 'quick-sat-ring', `Ring ${sat.orbitRing}`);
      btn.append(dot, name, ring);
      btn.addEventListener('click', () => onSelectSatellite(sat.id));
      li.appendChild(btn);
      ul.appendChild(li);
    }

    sec.appendChild(ul);
    body.appendChild(sec);
  }
}

/**
 * Populates the History / Offline Cached Visualizations popover and search <datalist>.
 */
export function renderCachedHistory(listEl, datalistEl, items, currentHandle, { onLoad, onDelete }) {
  // Update search autocomplete suggestions (<datalist>)
  if (datalistEl) {
    datalistEl.replaceChildren();
    const defaults = ['splitti.online', 'jay.bsky.team', 'pfrazee.com'];
    const seen = new Set();
    for (const item of items) {
      const h = item.handle;
      if (h && !seen.has(h)) {
        seen.add(h);
        const opt = document.createElement('option');
        opt.value = h;
        datalistEl.appendChild(opt);
      }
    }
    for (const def of defaults) {
      if (!seen.has(def)) {
        const opt = document.createElement('option');
        opt.value = def;
        datalistEl.appendChild(opt);
      }
    }
  }

  if (!listEl) return;
  listEl.replaceChildren();

  if (!items || items.length === 0) {
    listEl.appendChild(
      el('li', 'empty-state', 'No saved orbits yet. Scan a handle to cache it for offline replay.')
    );
    return;
  }

  for (const item of items) {
    const li = el('li', 'history-item');
    if (item.handle === currentHandle) {
      li.classList.add('is-current');
    }

    const loadBtn = el('button', 'history-load-btn');
    loadBtn.type = 'button';

    const topRow = el('span', 'history-handle', `@${item.handle}`);
    const meta = el(
      'span',
      'history-meta',
      `${item.satellites?.length ?? 0} apps · ${formatSavedTime(item.savedAt)}`
    );
    loadBtn.append(topRow, meta);
    loadBtn.addEventListener('click', () => onLoad(item));

    const delBtn = el('button', 'history-delete-btn', '×');
    delBtn.type = 'button';
    delBtn.setAttribute('aria-label', `Remove cached orbit for ${item.handle}`);
    delBtn.addEventListener('click', () => onDelete(item.handle));

    li.append(loadBtn, delBtn);
    listEl.appendChild(li);
  }
}

/**
 * Renders the semantic accessible data table alternative to the Canvas visualization,
 * including per-app Show/Hide checkboxes so users can toggle any discovered app on/off.
 */
export function renderSatelliteManifestTable(
  tbodyEl,
  captionEl,
  summaryEl,
  profile,
  { onSelectSatellite, onToggleApp }
) {
  if (!tbodyEl) return;
  tbodyEl.replaceChildren();

  const allApps = profile?.allSatellites || profile?.satellites || [];
  const visibleById = new Map((profile?.satellites || []).map((sat) => [sat.id, sat]));
  const visibleCount = visibleById.size;
  const ringCount = (profile?.satellites || []).reduce(
    (max, sat) => Math.max(max, sat.orbitRing || 1),
    0
  );

  if (summaryEl) {
    summaryEl.textContent = `${visibleCount} of ${allApps.length} apps visible · ${ringCount} orbit${ringCount === 1 ? '' : 's'}`;
  }

  if (captionEl && profile) {
    captionEl.textContent = `Connected AT Protocol apps for @${profile.handle} (${visibleCount} of ${allApps.length} shown)`;
  }

  for (const app of allApps) {
    const visibleSat = visibleById.get(app.id);
    const isVisible = Boolean(visibleSat);

    const tr = document.createElement('tr');
    if (!isVisible) {
      tr.classList.add('is-hidden-app');
    }

    // Show / Hide native checkbox cell
    const toggleCell = document.createElement('td');
    const checkLabel = el('label', 'manifest-check-label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'manifest-toggle-checkbox';
    checkbox.checked = isVisible;
    checkbox.setAttribute('aria-label', `Show ${app.name} in orbit`);
    checkbox.addEventListener('change', () => {
      onToggleApp?.(app.id, checkbox.checked, app.name);
    });
    checkLabel.appendChild(checkbox);
    toggleCell.appendChild(checkLabel);

    // App Name button (auto-enables & focuses in orbit)
    const nameCell = document.createElement('th');
    nameCell.scope = 'row';
    const focusBtn = el('button', 'table-sat-btn', app.name);
    focusBtn.type = 'button';
    focusBtn.style.setProperty('--sat-dot', app.color);
    focusBtn.addEventListener('click', () => onSelectSatellite(app.id));
    nameCell.appendChild(focusBtn);

    const catCell = el('td', null, app.category);
    const ringCell = el('td', null, isVisible ? `Ring ${visibleSat.orbitRing}` : 'Hidden');

    const recencyCell = document.createElement('td');
    const recency = app.recency || 'unknown';
    const recencyTag = el('span', `recency-pill recency-${recency}`);
    if (recency !== 'unknown') {
      const dot = el('span', 'recency-dot');
      dot.setAttribute('aria-hidden', 'true');
      recencyTag.appendChild(dot);
    }
    const labelText = Number.isFinite(app.lastActivityAt)
      ? formatActivityAge(app.lastActivityAt)
      : app.lastActive === 'Checking…'
        ? 'Checking…'
        : 'Unknown';
    recencyTag.append(labelText);
    recencyCell.appendChild(recencyTag);

    const didCell = el('td');
    didCell.appendChild(el('code', 'table-did', app.did));

    tr.append(toggleCell, nameCell, catCell, ringCell, recencyCell, didCell);
    tbodyEl.appendChild(tr);
  }
}
