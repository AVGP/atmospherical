/**
 * Atmospheric.al — High-Performance 2D Orbital Physics & Canvas Renderer
 *
 * Performance engineering highlights:
 * - Static deep-space nebula + 180-star field pre-baked onto an offscreen canvas on resize.
 * - Pre-rendered satellite icon sprites & planet sphere texture (zero `ctx.shadowBlur` per frame).
 * - Frame-rate independent critically-damped camera pan/zoom & satellite lock-on tracking.
 * - Automatic pause on hidden tab (`visibilitychange`) and `prefers-reduced-motion` awareness.
 */

const RING_BASE_RADIUS = 138;
const RING_STEP_RADIUS = 72;
const RING_PALETTE = [
  '#38bdf8',
  '#818cf8',
  '#2dd4bf',
  '#c084fc',
  '#f472b6',
  '#fbbf24',
  '#34d399',
  '#60a5fa',
];
const PLANET_RADIUS = 54;
const SATELLITE_RADIUS = 23;
const MAX_DPR = 2;

function getRingRadius(ring) {
  return RING_BASE_RADIUS + Math.max(0, ring - 1) * RING_STEP_RADIUS;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function hexToRgb(hex) {
  const clean = String(hex || '#38bdf8').replace('#', '');
  const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 56, g: 189, b: 248 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Draws crisp minimalist app glyphs onto a satellite's cached offscreen sprite.
 */
function drawSatelliteGlyph(ctx, glyph, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (glyph) {
    case 'butterfly': {
      // Stylized Bluesky-inspired wings
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.bezierCurveTo(-4, -9, -12, -10, -10, -1);
      ctx.bezierCurveTo(-9, 4, -3, 5, 0, 2);
      ctx.bezierCurveTo(3, 5, 9, 4, 10, -1);
      ctx.bezierCurveTo(12, -10, 4, -9, 0, 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.bezierCurveTo(-3, 5, -8, 10, -4, 10);
      ctx.bezierCurveTo(-1, 10, 0, 6, 0, 4);
      ctx.bezierCurveTo(0, 6, 1, 10, 4, 10);
      ctx.bezierCurveTo(8, 10, 3, 5, 0, 2);
      ctx.fill();
      break;
    }
    case 'columns': {
      // DeckBlue multi-column bars
      ctx.fillRect(-9, -8, 4.5, 16);
      ctx.fillRect(-2.25, -8, 4.5, 16);
      ctx.fillRect(4.5, -8, 4.5, 16);
      break;
    }
    case 'comet': {
      // Graysky comet arc
      ctx.beginPath();
      ctx.arc(3, -3, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-1, 1);
      ctx.lineTo(-9, 9);
      ctx.moveTo(-4, -1);
      ctx.lineTo(-9, 4);
      ctx.moveTo(1, 4);
      ctx.lineTo(-4, 9);
      ctx.stroke();
      break;
    }
    case 'orbit': {
      // Atmospheric.al orbital node
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, 0, 10.5, 4.8, -0.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(7.2, -4.4, 2.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'feather': {
      // WhiteWind quill/leaf
      ctx.beginPath();
      ctx.moveTo(-8, 9);
      ctx.quadraticCurveTo(-5, -4, 8, -9);
      ctx.quadraticCurveTo(6, 4, -8, 9);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-8, 9);
      ctx.lineTo(4, -3);
      ctx.stroke();
      break;
    }
    case 'flame': {
      // Frontpage spark
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.bezierCurveTo(8, -2, 8, 7, 0, 10);
      ctx.bezierCurveTo(-8, 7, -8, -2, 0, -10);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 3, 2.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'branch': {
      // Tangled Git knot
      ctx.beginPath();
      ctx.arc(-5, -6, 2.5, 0, Math.PI * 2);
      ctx.arc(-5, 6, 2.5, 0, Math.PI * 2);
      ctx.arc(6, -1, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-5, -3.5);
      ctx.lineTo(-5, 3.5);
      ctx.moveTo(-5, 3.5);
      ctx.quadraticCurveTo(2, 3.5, 5, 1);
      ctx.stroke();
      break;
    }
    case 'beacon': {
      // Smoke Signal waves
      ctx.beginPath();
      ctx.arc(0, 2, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 2, 6.5, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 2, 10.5, -Math.PI * 0.82, -Math.PI * 0.18);
      ctx.stroke();
      break;
    }
    case 'brush': {
      // Pinksea art stroke
      ctx.beginPath();
      ctx.moveTo(-8, 7);
      ctx.bezierCurveTo(-4, -5, 4, 5, 8, -7);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-8, 7, 2.2, 0, Math.PI * 2);
      ctx.arc(8, -7, 2.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'leaf': {
      // Leaflet document/leaf
      ctx.beginPath();
      ctx.roundRect(-6.5, -8.5, 13, 17, 2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-3.5, -3);
      ctx.lineTo(3.5, -3);
      ctx.moveTo(-3.5, 1);
      ctx.lineTo(3.5, 1);
      ctx.moveTo(-3.5, 5);
      ctx.lineTo(1, 5);
      ctx.stroke();
      break;
    }
    default: {
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

const RECENCY_DOT_COLORS = {
  active: '#34d399',  // <= 14 days
  recent: '#fbbf24',  // 15..90 days
  dormant: '#64748b', // > 90 days
};

/**
 * Pre-renders a satellite badge + soft neon glow into an offscreen canvas sprite.
 * Only renders a recency status dot when recency is known (`active`, `recent`, `dormant`).
 */
function buildSatelliteSprite(sat) {
  const size = 96;
  const half = size / 2;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  const recency = sat.recency || 'unknown';
  const isDormant = recency === 'dormant';
  const isActive = recency === 'active';

  // Soft outer glow halo (replaces expensive per-frame shadowBlur)
  const glow = ctx.createRadialGradient(half, half, SATELLITE_RADIUS * 0.65, half, half, half);
  glow.addColorStop(0, rgba(sat.color, isDormant ? 0.24 : isActive ? 0.56 : 0.44));
  glow.addColorStop(0.55, rgba(sat.color, isDormant ? 0.06 : isActive ? 0.18 : 0.13));
  glow.addColorStop(1, rgba(sat.color, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(half, half, half, 0, Math.PI * 2);
  ctx.fill();

  // Chassis sphere background
  const bodyGrad = ctx.createRadialGradient(
    half - 7,
    half - 7,
    2,
    half,
    half,
    SATELLITE_RADIUS
  );
  bodyGrad.addColorStop(0, '#17254a');
  bodyGrad.addColorStop(0.7, '#0b1229');
  bodyGrad.addColorStop(1, '#060a18');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(half, half, SATELLITE_RADIUS, 0, Math.PI * 2);
  ctx.fill();

  // Neon rim border
  ctx.strokeStyle = isDormant ? rgba(sat.color, 0.52) : sat.color;
  ctx.lineWidth = isDormant ? 1.6 : isActive ? 2.3 : 2.0;
  ctx.beginPath();
  ctx.arc(half, half, SATELLITE_RADIUS - 0.5, 0, Math.PI * 2);
  ctx.stroke();

  // Inner glyph
  ctx.save();
  ctx.translate(half, half);
  drawSatelliteGlyph(ctx, sat.glyph, isDormant ? rgba(sat.color, 0.72) : sat.color);
  ctx.restore();

  // Recency beacon dot — ONLY drawn when recency is known
  const dotColor = RECENCY_DOT_COLORS[recency];
  if (dotColor) {
    const bx = half + SATELLITE_RADIUS * 0.7;
    const by = half - SATELLITE_RADIUS * 0.7;
    ctx.fillStyle = '#050814';
    ctx.beginPath();
    ctx.arc(bx, by, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  return off;
}

/**
 * Pre-renders the Center Planet's clipped avatar + 3D atmospheric sphere shading.
 */
function buildPlanetSprite(img) {
  const size = 256;
  const half = size / 2;
  const r = 92;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  // Outer atmospheric glow halo
  const halo = ctx.createRadialGradient(half, half, r * 0.85, half, half, half);
  halo.addColorStop(0, 'rgba(56, 189, 248, 0.62)');
  halo.addColorStop(0.42, 'rgba(99, 102, 241, 0.24)');
  halo.addColorStop(0.76, 'rgba(168, 85, 247, 0.08)');
  halo.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(half, half, half, 0, Math.PI * 2);
  ctx.fill();

  // Clipped avatar texture
  ctx.save();
  ctx.beginPath();
  ctx.arc(half, half, r, 0, Math.PI * 2);
  ctx.clip();

  if (img && img.naturalWidth > 0) {
    const scale = Math.max((r * 2) / img.naturalWidth, (r * 2) / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, half - dw / 2, half - dh / 2, dw, dh);
  } else {
    const fallback = ctx.createRadialGradient(half - 28, half - 28, 8, half, half, r);
    fallback.addColorStop(0, '#bae6fd');
    fallback.addColorStop(0.45, '#38bdf8');
    fallback.addColorStop(1, '#312e81');
    ctx.fillStyle = fallback;
    ctx.fillRect(half - r, half - r, r * 2, r * 2);
  }

  // Spherical limb-darkening shadow (gives 3D planet curvature over any avatar)
  const shade = ctx.createRadialGradient(
    half - r * 0.34,
    half - r * 0.34,
    r * 0.15,
    half,
    half,
    r * 1.06
  );
  shade.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  shade.addColorStop(0.55, 'rgba(15, 23, 42, 0)');
  shade.addColorStop(0.86, 'rgba(5, 8, 20, 0.38)');
  shade.addColorStop(1, 'rgba(5, 8, 20, 0.68)');
  ctx.fillStyle = shade;
  ctx.fillRect(half - r, half - r, r * 2, r * 2);

  // Subtle top-left atmospheric Fresnel sheen
  const sheen = ctx.createRadialGradient(
    half - r * 0.36,
    half - r * 0.42,
    2,
    half - r * 0.36,
    half - r * 0.42,
    r * 0.55
  );
  sheen.addColorStop(0, 'rgba(224, 242, 254, 0.32)');
  sheen.addColorStop(1, 'rgba(224, 242, 254, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(half - r, half - r, r * 2, r * 2);
  ctx.restore();

  // Crisp glowing atmosphere rim
  const rimGrad = ctx.createLinearGradient(half - r, half - r, half + r, half + r);
  rimGrad.addColorStop(0, 'rgba(186, 230, 253, 0.95)');
  rimGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.75)');
  rimGrad.addColorStop(1, 'rgba(192, 132, 252, 0.85)');
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(half, half, r, 0, Math.PI * 2);
  ctx.stroke();

  return off;
}

export class OrbitalEngine {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{
   *   onSelectSatellite?: (sat: object) => void,
   *   onSelectPlanet?: (profile: object) => void,
   *   onDeselect?: () => void,
   *   onHoverChange?: (info: { kind: 'satellite' | 'planet', data: object, x: number, y: number } | null) => void,
   *   onAvatarLoaded?: (img: HTMLImageElement, url: string) => void,
   * }} callbacks
   */
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.callbacks = callbacks;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.rect = { left: 0, top: 0, width: 0, height: 0 };

    // Account & satellite physics state
    this.profile = null;
    this.satellites = [];
    this.maxRing = 4;
    this.planetSprite = buildPlanetSprite(null);
    this.avatarRequestToken = 0;

    // Static backdrop offscreen cache & lightweight foreground twinklers
    this.backdropCanvas = document.createElement('canvas');
    this.twinkleStars = [];

    // Camera state in world space (center planet = (0, 0))
    this.baseZoom = 1;
    this.cam = { x: 0, y: 0, zoom: 1 };
    this.targetCam = { x: 0, y: 0, zoom: 1 };

    // Interaction state
    this.hoveredTarget = null; // { kind: 'satellite'|'planet', id?: string }
    this.selectedTarget = null; // { kind: 'satellite'|'planet', id?: string }
    this.lastTooltipPos = { x: -999, y: -999, key: '' };

    // Pointer / drag / pinch tracking
    this.activePointers = new Map();
    this.isDragging = false;
    this.dragMoved = false;
    this.dragStart = { x: 0, y: 0, camX: 0, camY: 0 };
    this.pinchStartDist = 0;
    this.pinchStartZoom = 1;

    // Motion & timing
    this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.prefersReducedMotion = this.reducedMotionQuery.matches;
    this.paused = this.prefersReducedMotion;
    this.elapsed = 0;
    this.lastFrameTime = 0;
    this.rafId = 0;
    this.isHidden = document.hidden;

    this._onFrame = this._onFrame.bind(this);
    this._onVisibilityChange = this._onVisibilityChange.bind(this);
    this._onReducedMotionChange = this._onReducedMotionChange.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onPointerLeave = this._onPointerLeave.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onDoubleClick = this._onDoubleClick.bind(this);

    this._bindEvents();
    this._setupResizeObserver();
    this._startLoop();
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove, { passive: true });
    window.addEventListener('pointerup', this._onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this._onPointerUp, { passive: true });
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
    this.canvas.addEventListener('dblclick', this._onDoubleClick);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    this.reducedMotionQuery.addEventListener('change', this._onReducedMotionChange);
  }

  _setupResizeObserver() {
    let resizeTimer = 0;
    const applyResize = () => {
      const box = this.canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(box.width));
      const h = Math.max(1, Math.round(box.height));
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

      this.rect = { left: box.left, top: box.top, width: w, height: h };
      if (w === this.width && h === this.height && dpr === this.dpr) return;

      this.width = w;
      this.height = h;
      this.dpr = dpr;

      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);

      const minDim = Math.min(w, h);
      const nextBaseZoom = this._computeBaseZoom(minDim);
      const wasAtOverview = !this.selectedTarget && Math.abs(this.targetCam.zoom - this.baseZoom) < 0.05;
      this.baseZoom = nextBaseZoom;
      if (wasAtOverview || this.elapsed === 0) {
        this.targetCam.zoom = nextBaseZoom;
        if (this.elapsed === 0) {
          this.cam.zoom = nextBaseZoom;
        }
      }

      this._rebuildBackdrop();
      this._render();
    };

    applyResize();

    this.resizeObserver = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(applyResize, 60);
    });
    this.resizeObserver.observe(this.canvas);
  }

  /**
   * Pre-bakes the deep space radial nebula, coordinate reticle, and 180 static stars.
   */
  _rebuildBackdrop() {
    const w = this.width;
    const h = this.height;
    const dpr = this.dpr;
    if (!w || !h) return;

    this.backdropCanvas.width = Math.round(w * dpr);
    this.backdropCanvas.height = Math.round(h * dpr);
    const ctx = this.backdropCanvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Base deep-space void gradient
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.46, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bg.addColorStop(0, '#0d1533');
    bg.addColorStop(0.45, '#070c1f');
    bg.addColorStop(1, '#040611');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle atmospheric nebula clouds
    const nebulaCyan = ctx.createRadialGradient(w * 0.24, h * 0.26, 0, w * 0.24, h * 0.26, w * 0.42);
    nebulaCyan.addColorStop(0, 'rgba(34, 211, 238, 0.075)');
    nebulaCyan.addColorStop(0.6, 'rgba(56, 189, 248, 0.025)');
    nebulaCyan.addColorStop(1, 'rgba(5, 8, 20, 0)');
    ctx.fillStyle = nebulaCyan;
    ctx.fillRect(0, 0, w, h);

    const nebulaViolet = ctx.createRadialGradient(w * 0.78, h * 0.72, 0, w * 0.78, h * 0.72, w * 0.45);
    nebulaViolet.addColorStop(0, 'rgba(168, 85, 247, 0.08)');
    nebulaViolet.addColorStop(0.55, 'rgba(99, 102, 241, 0.03)');
    nebulaViolet.addColorStop(1, 'rgba(5, 8, 20, 0)');
    ctx.fillStyle = nebulaViolet;
    ctx.fillRect(0, 0, w, h);

    // Deterministic pseudo-random stars (consistent & sharp across resizes)
    let seed = 42913;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    const starPalette = ['#f8fafc', '#bae6fd', '#e0e7ff', '#f5d0fe', '#fef3c7'];
    const staticCount = Math.min(200, Math.max(95, Math.round((w * h) / 7200)));

    for (let i = 0; i < staticCount; i++) {
      const sx = rand() * w;
      const sy = rand() * h;
      const radius = 0.55 + Math.pow(rand(), 2.6) * 1.45;
      const alpha = 0.22 + rand() * 0.62;
      ctx.fillStyle = starPalette[i % starPalette.length];
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Build lightweight animated twinkling star subset
    this.twinkleStars = Array.from({ length: 28 }, (_, i) => ({
      x: rand() * w,
      y: rand() * h,
      r: 0.9 + rand() * 1.35,
      color: starPalette[(i + 1) % starPalette.length],
      phase: rand() * Math.PI * 2,
      freq: 0.9 + rand() * 1.6,
    }));
  }

  _computeBaseZoom(minDim = Math.min(this.width || 800, this.height || 600)) {
    const outerRadius = getRingRadius(this.maxRing) + SATELLITE_RADIUS + 38;
    return clamp((minDim * 0.46) / outerRadius, 0.26, 1.14);
  }

  _buildSatelliteRuntimeList(rawSatellites) {
    let highestRing = 2;
    const list = (rawSatellites || []).map((sat) => {
      const ring = Math.max(1, sat.orbitRing || 2);
      if (ring > highestRing) highestRing = ring;
      const ringRadius = getRingRadius(ring);
      const angle = (sat.initialAngle ?? 0) + (sat.angularSpeed ?? 0) * this.elapsed;
      const wx = Math.cos(angle) * ringRadius;
      const wy = Math.sin(angle) * ringRadius;
      return {
        ...sat,
        orbitRing: ring,
        ringRadius,
        angle,
        wx,
        wy,
        scale: 1,
        sprite: buildSatelliteSprite(sat),
      };
    });
    return { list, highestRing };
  }

  /**
   * Loads a resolved account visualization into the orbital simulation.
   */
  setVisualization(payload) {
    this.profile = payload;
    this.selectedTarget = null;
    this.hoveredTarget = null;
    this._emitHover(null);

    const { list, highestRing } = this._buildSatelliteRuntimeList(payload.satellites);
    this.satellites = list;
    this.maxRing = highestRing;
    if (this.width && this.height) {
      this.baseZoom = this._computeBaseZoom();
    }

    this._loadPlanetAvatar(payload.avatarUrl, payload.fallbackAvatarUrl);
    this.resetCamera(true);
  }

  /**
   * Updates the visible subset of satellites in-place (e.g. when user toggles apps
   * in the App List) without reloading the planet avatar, smoothly re-fitting zoom.
   */
  updateVisibleSatellites(visibleSatellites) {
    if (this.profile) {
      this.profile = { ...this.profile, satellites: visibleSatellites };
    }

    const { list, highestRing } = this._buildSatelliteRuntimeList(visibleSatellites);
    this.satellites = list;
    this.maxRing = highestRing;

    if (this.width && this.height) {
      this.baseZoom = this._computeBaseZoom();
    }

    // Clear selection if the currently focused satellite was hidden
    if (
      this.selectedTarget?.kind === 'satellite' &&
      !this.satellites.some((s) => s.id === this.selectedTarget.id)
    ) {
      this.resetCamera(false);
    } else if (!this.selectedTarget) {
      this.targetCam.x = 0;
      this.targetCam.y = 0;
      this.targetCam.zoom = this.baseZoom;
    }

    this._render();
  }

  /**
   * Incrementally updates a single satellite's recency state and rebuilds only its
   * cached 96x96 offscreen sprite—zero layout or camera disruption.
   */
  updateSatelliteRecency(satId, patch) {
    const sat = this.satellites.find((s) => s.id === satId);
    if (!sat) return;
    Object.assign(sat, patch);
    sat.sprite = buildSatelliteSprite(sat);

    if (this.hoveredTarget?.kind === 'satellite' && this.hoveredTarget.id === satId) {
      const screen = this.worldToScreen(sat.wx, sat.wy - SATELLITE_RADIUS * sat.scale - 10);
      this.lastTooltipPos.key = '';
      this._emitHover({ kind: 'satellite', data: sat, x: screen.x, y: screen.y });
    }
  }

  _loadPlanetAvatar(primaryUrl, fallbackUrl) {
    const token = ++this.avatarRequestToken;

    // Immediately show procedural fallback if primary is remote, so frame 0 is never blank
    if (fallbackUrl && primaryUrl !== fallbackUrl) {
      const quickImg = new Image();
      quickImg.decoding = 'async';
      quickImg.onload = () => {
        if (token === this.avatarRequestToken) {
          this.planetSprite = buildPlanetSprite(quickImg);
          this._render();
        }
      };
      quickImg.src = fallbackUrl;
    }

    if (!primaryUrl) {
      this.planetSprite = buildPlanetSprite(null);
      return;
    }

    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      if (token !== this.avatarRequestToken) return;
      this.planetSprite = buildPlanetSprite(img);
      this.callbacks.onAvatarLoaded?.(img, primaryUrl);
      this._render();
    };
    img.onerror = () => {
      if (token !== this.avatarRequestToken) return;
      if (fallbackUrl && primaryUrl !== fallbackUrl) {
        this._loadPlanetAvatar(fallbackUrl, null);
      }
    };
    img.src = primaryUrl;
  }

  /**
   * Smoothly pans & zooms the camera onto a specific satellite by ID.
   */
  focusSatellite(id, { notify = true } = {}) {
    const sat = this.satellites.find((s) => s.id === id);
    if (!sat) return;
    this.selectedTarget = { kind: 'satellite', id: sat.id };
    this._updateSelectionCameraTarget(sat);
    if (notify) {
      this.callbacks.onSelectSatellite?.(sat);
    }
  }

  /**
   * Smoothly focuses the central profile planet.
   */
  focusPlanet({ notify = true } = {}) {
    if (!this.profile) return;
    this.selectedTarget = { kind: 'planet' };
    const panelOffsetX = this._getSidebarWorldOffset(Math.max(this.baseZoom * 1.45, 1.25));
    this.targetCam.zoom = Math.max(this.baseZoom * 1.45, 1.25);
    this.targetCam.x = panelOffsetX;
    this.targetCam.y = 0;
    if (notify) {
      this.callbacks.onSelectPlanet?.(this.profile);
    }
  }

  /**
   * Cycles keyboard/button selection across orbiting satellites.
   */
  cycleSatellite(delta = 1) {
    if (this.satellites.length === 0) return null;
    let index = -1;
    if (this.selectedTarget?.kind === 'satellite') {
      index = this.satellites.findIndex((s) => s.id === this.selectedTarget.id);
    }
    const nextIndex = (index + delta + this.satellites.length) % this.satellites.length;
    const nextSat = this.satellites[nextIndex];
    this.focusSatellite(nextSat.id, { notify: true });
    return nextSat;
  }

  /**
   * Returns camera smoothly to the full orbital system overview.
   */
  resetCamera(silent = false) {
    const hadSelection = Boolean(this.selectedTarget);
    this.selectedTarget = null;
    this.targetCam.x = 0;
    this.targetCam.y = 0;
    this.targetCam.zoom = this.baseZoom;
    if (!silent && hadSelection) {
      this.callbacks.onDeselect?.();
    }
  }

  zoomBy(factor) {
    this.targetCam.zoom = clamp(this.targetCam.zoom * factor, 0.28, 3.2);
  }

  _getPanLimit() {
    return Math.max(620, getRingRadius(this.maxRing) + 260);
  }

  setPaused(isPaused) {
    this.paused = Boolean(isPaused);
    return this.paused;
  }

  togglePaused() {
    this.paused = !this.paused;
    return this.paused;
  }

  isPaused() {
    return this.paused;
  }

  _getSidebarWorldOffset(zoom) {
    // On wide desktop screens, nudge focused target left so the floating right sidebar never covers it
    if (this.width >= 860) {
      return 155 / zoom;
    }
    return 0;
  }

  _updateSelectionCameraTarget(sat) {
    const zoom = clamp(Math.max(this.baseZoom * 1.9, 1.45), 1.35, 2.15);
    this.targetCam.zoom = zoom;
    this.targetCam.x = sat.wx + this._getSidebarWorldOffset(zoom);
    this.targetCam.y = sat.wy;
  }

  worldToScreen(wx, wy) {
    return {
      x: this.width * 0.5 + (wx - this.cam.x) * this.cam.zoom,
      y: this.height * 0.5 + (wy - this.cam.y) * this.cam.zoom,
    };
  }

  screenToWorld(sx, sy) {
    return {
      x: this.cam.x + (sx - this.width * 0.5) / this.cam.zoom,
      y: this.cam.y + (sy - this.height * 0.5) / this.cam.zoom,
    };
  }

  _hitTest(sx, sy) {
    const world = this.screenToWorld(sx, sy);

    // Check satellites first (topmost visual layer) with generous hit radius for comfortable touch/pointer selection
    const satHitRadius = Math.max(SATELLITE_RADIUS + 8, 26 / this.cam.zoom);
    let closestSat = null;
    let closestDist = satHitRadius;

    for (let i = 0; i < this.satellites.length; i++) {
      const sat = this.satellites[i];
      const dist = Math.hypot(world.x - sat.wx, world.y - sat.wy);
      if (dist <= closestDist) {
        closestDist = dist;
        closestSat = sat;
      }
    }

    if (closestSat) {
      return { kind: 'satellite', id: closestSat.id, data: closestSat };
    }

    // Check center planet
    const planetDist = Math.hypot(world.x, world.y);
    if (this.profile && planetDist <= PLANET_RADIUS + 8) {
      return { kind: 'planet', data: this.profile };
    }

    return null;
  }

  _onPointerDown(event) {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    this.canvas.setPointerCapture?.(event.pointerId);
    const sx = event.clientX - this.rect.left;
    const sy = event.clientY - this.rect.top;
    this.activePointers.set(event.pointerId, { x: sx, y: sy });

    if (this.activePointers.size === 1) {
      this.isDragging = true;
      this.dragMoved = false;
      this.dragStart = { x: sx, y: sy, camX: this.targetCam.x, camY: this.targetCam.y };
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      this.pinchStartZoom = this.targetCam.zoom;
      this.dragMoved = true;
    }
  }

  _onPointerMove(event) {
    const sx = event.clientX - this.rect.left;
    const sy = event.clientY - this.rect.top;

    if (this.activePointers.has(event.pointerId)) {
      this.activePointers.set(event.pointerId, { x: sx, y: sy });

      if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const ratio = dist / this.pinchStartDist;
        this.targetCam.zoom = clamp(this.pinchStartZoom * ratio, 0.28, 3.2);
        return;
      }

      if (this.isDragging) {
        const dx = sx - this.dragStart.x;
        const dy = sy - this.dragStart.y;
        if (!this.dragMoved && Math.hypot(dx, dy) > 6) {
          this.dragMoved = true;
          // Detach active lock-on tracking when user manually pans
          if (this.selectedTarget) {
            this.selectedTarget = null;
          }
          this.canvas.style.cursor = 'grabbing';
        }
        if (this.dragMoved) {
          const limit = this._getPanLimit();
          this.targetCam.x = clamp(this.dragStart.camX - dx / this.cam.zoom, -limit, limit);
          this.targetCam.y = clamp(this.dragStart.camY - dy / this.cam.zoom, -limit, limit);
        }
        return;
      }
    }

    // Only hit-test hover when pointer is inside the canvas bounds
    if (sx < 0 || sy < 0 || sx > this.width || sy > this.height) {
      if (this.hoveredTarget) {
        this.hoveredTarget = null;
        this.canvas.style.cursor = 'grab';
        this._emitHover(null);
      }
      return;
    }

    const hit = this._hitTest(sx, sy);
    if (hit) {
      this.hoveredTarget = hit.kind === 'satellite' ? { kind: 'satellite', id: hit.id } : { kind: 'planet' };
      this.canvas.style.cursor = 'pointer';
      this._emitHoverForHit(hit);
    } else if (this.hoveredTarget) {
      this.hoveredTarget = null;
      this.canvas.style.cursor = 'grab';
      this._emitHover(null);
    }
  }

  _onPointerUp(event) {
    if (!this.activePointers.has(event.pointerId)) return;
    const sx = event.clientX - this.rect.left;
    const sy = event.clientY - this.rect.top;
    this.activePointers.delete(event.pointerId);

    const wasClick = this.isDragging && !this.dragMoved && this.activePointers.size === 0;
    if (this.activePointers.size === 0) {
      this.isDragging = false;
      this.canvas.style.cursor = this.hoveredTarget ? 'pointer' : 'grab';
    }

    if (wasClick) {
      const hit = this._hitTest(sx, sy);
      if (hit?.kind === 'satellite') {
        this.focusSatellite(hit.id, { notify: true });
      } else if (hit?.kind === 'planet') {
        this.focusPlanet({ notify: true });
      } else {
        this.resetCamera(false);
      }
    }
  }

  _onPointerLeave() {
    if (!this.isDragging && this.hoveredTarget) {
      this.hoveredTarget = null;
      this.canvas.style.cursor = 'grab';
      this._emitHover(null);
    }
  }

  _onWheel(event) {
    event.preventDefault();
    const sx = event.clientX - this.rect.left;
    const sy = event.clientY - this.rect.top;

    const before = this.screenToWorld(sx, sy);
    const zoomFactor = Math.exp(-event.deltaY * 0.0014);
    const nextZoom = clamp(this.targetCam.zoom * zoomFactor, 0.28, 3.2);
    this.targetCam.zoom = nextZoom;

    // Zoom smoothly toward cursor when not locked to a tracked satellite
    if (!this.selectedTarget) {
      const limit = this._getPanLimit();
      const afterX = this.targetCam.x + (sx - this.width * 0.5) / nextZoom;
      const afterY = this.targetCam.y + (sy - this.height * 0.5) / nextZoom;
      this.targetCam.x = clamp(this.targetCam.x + (before.x - afterX) * 0.55, -limit, limit);
      this.targetCam.y = clamp(this.targetCam.y + (before.y - afterY) * 0.55, -limit, limit);
    }
  }

  _onDoubleClick() {
    this.resetCamera(false);
  }

  _onVisibilityChange() {
    this.isHidden = document.hidden;
    if (this.isHidden) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else {
      this.lastFrameTime = performance.now();
      this._startLoop();
    }
  }

  _onReducedMotionChange(event) {
    this.prefersReducedMotion = event.matches;
    if (this.prefersReducedMotion) {
      this.paused = true;
    }
  }

  _emitHoverForHit(hit) {
    if (hit.kind === 'satellite') {
      const screen = this.worldToScreen(hit.data.wx, hit.data.wy - SATELLITE_RADIUS - 10);
      this._emitHover({ kind: 'satellite', data: hit.data, x: screen.x, y: screen.y });
    } else {
      const screen = this.worldToScreen(0, -PLANET_RADIUS - 14);
      this._emitHover({ kind: 'planet', data: hit.data, x: screen.x, y: screen.y });
    }
  }

  _emitHover(info) {
    if (!info) {
      if (this.lastTooltipPos.key !== '') {
        this.lastTooltipPos = { x: -999, y: -999, key: '' };
        this.callbacks.onHoverChange?.(null);
      }
      return;
    }
    const key = info.kind === 'satellite' ? `sat:${info.data.id}` : 'planet';
    const rx = Math.round(info.x);
    const ry = Math.round(info.y);
    if (
      key !== this.lastTooltipPos.key ||
      Math.abs(rx - this.lastTooltipPos.x) >= 1 ||
      Math.abs(ry - this.lastTooltipPos.y) >= 1
    ) {
      this.lastTooltipPos = { x: rx, y: ry, key };
      this.callbacks.onHoverChange?.({ ...info, x: rx, y: ry });
    }
  }

  _startLoop() {
    if (this.rafId || this.isHidden) return;
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this._onFrame);
  }

  _onFrame(now) {
    if (this.isHidden) {
      this.rafId = 0;
      return;
    }

    const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = now;

    this._stepPhysics(dt);
    this._render();

    this.rafId = requestAnimationFrame(this._onFrame);
  }

  _stepPhysics(dt) {
    if (!this.paused) {
      this.elapsed += dt;
    }

    // Update orbiting satellite coordinates & sinusoidal weightless vertical drift
    let trackedSat = null;
    for (let i = 0; i < this.satellites.length; i++) {
      const sat = this.satellites[i];
      if (!this.paused) {
        sat.angle += sat.angularSpeed * dt;
      }
      const driftY = this.prefersReducedMotion
        ? 0
        : Math.sin(this.elapsed * sat.driftFreq + sat.driftPhase) * sat.driftAmp;

      sat.wx = Math.cos(sat.angle) * sat.ringRadius;
      sat.wy = Math.sin(sat.angle) * sat.ringRadius + driftY;

      const isHovered =
        this.hoveredTarget?.kind === 'satellite' && this.hoveredTarget.id === sat.id;
      const isSelected =
        this.selectedTarget?.kind === 'satellite' && this.selectedTarget.id === sat.id;
      const desiredScale = isSelected ? 1.26 : isHovered ? 1.16 : 1;
      const scaleLerp = 1 - Math.exp(-12 * dt);
      sat.scale += (desiredScale - sat.scale) * scaleLerp;

      if (isSelected) trackedSat = sat;
    }

    // Keep camera locked cleanly onto selected satellite as it glides along its orbit
    if (trackedSat) {
      this._updateSelectionCameraTarget(trackedSat);
    }

    // Critically-damped exponential camera smoothing
    const camSpeed = this.prefersReducedMotion ? 16 : 6.8;
    const camLerp = 1 - Math.exp(-camSpeed * dt);
    this.cam.x += (this.targetCam.x - this.cam.x) * camLerp;
    this.cam.y += (this.targetCam.y - this.cam.y) * camLerp;
    this.cam.zoom += (this.targetCam.zoom - this.cam.zoom) * camLerp;

    // Keep hovered HUD tooltip glued smoothly to a moving satellite
    if (this.hoveredTarget?.kind === 'satellite') {
      const sat = this.satellites.find((s) => s.id === this.hoveredTarget.id);
      if (sat) {
        const screen = this.worldToScreen(sat.wx, sat.wy - SATELLITE_RADIUS * sat.scale - 10);
        this._emitHover({ kind: 'satellite', data: sat, x: screen.x, y: screen.y });
      }
    } else if (this.hoveredTarget?.kind === 'planet' && this.profile) {
      const screen = this.worldToScreen(0, -PLANET_RADIUS - 14);
      this._emitHover({ kind: 'planet', data: this.profile, x: screen.x, y: screen.y });
    }
  }

  _render() {
    const ctx = this.ctx;
    if (!ctx || !this.width || !this.height) return;

    // 1. Blit pre-baked deep-space backdrop in device pixels (1 fast drawImage)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.backdropCanvas, 0, 0);

    // 2. Switch to CSS pixel coordinates for twinkling stars
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (let i = 0; i < this.twinkleStars.length; i++) {
      const star = this.twinkleStars[i];
      const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.elapsed * star.freq + star.phase));
      ctx.fillStyle = star.color;
      ctx.globalAlpha = twinkle * 0.82;
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 3. Apply world-space camera transform
    ctx.save();
    ctx.translate(this.width * 0.5, this.height * 0.5);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    // Subtle deep-space polar telemetry axes
    this._drawPolarGrid(ctx);

    // 4. Concentric glowing neon orbital paths
    this._drawOrbitalRings(ctx);

    // 5. Glowing connecting dashed beams from Center Planet to satellites
    this._drawConnectingBeams(ctx);

    // 6. Central Profile Planet
    this._drawCenterPlanet(ctx);

    // 7. Orbiting Satellite Nodes
    this._drawSatellites(ctx);

    ctx.restore();
  }

  _drawPolarGrid(ctx) {
    const extent = getRingRadius(this.maxRing) + 55;
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1 / this.cam.zoom;
    ctx.beginPath();
    ctx.moveTo(-extent, 0);
    ctx.lineTo(extent, 0);
    ctx.moveTo(0, -extent);
    ctx.lineTo(0, extent);
    ctx.stroke();
    ctx.restore();
  }

  _drawOrbitalRings(ctx) {
    const highlightedRing = (() => {
      const activeId =
        this.selectedTarget?.kind === 'satellite'
          ? this.selectedTarget.id
          : this.hoveredTarget?.kind === 'satellite'
            ? this.hoveredTarget.id
            : null;
      if (!activeId) return -1;
      return this.satellites.find((s) => s.id === activeId)?.orbitRing ?? -1;
    })();

    for (let ring = 1; ring <= this.maxRing; ring++) {
      const r = getRingRadius(ring);
      const color = RING_PALETTE[(ring - 1) % RING_PALETTE.length];
      const isLit = ring === highlightedRing;

      // Soft wide neon aura pass
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(color, isLit ? 0.28 : 0.1);
      ctx.lineWidth = isLit ? 6 : 4;
      ctx.stroke();

      // Crisp inner neon filament
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(color, isLit ? 0.85 : 0.34);
      ctx.lineWidth = isLit ? 1.7 : 1.1;
      ctx.stroke();

      // Subtle orbiting luminous sweep arc on highlighted ring
      if (isLit && !this.prefersReducedMotion) {
        const sweepStart = this.elapsed * (ring % 2 === 0 ? -0.55 : 0.55);
        ctx.beginPath();
        ctx.arc(0, 0, r, sweepStart, sweepStart + Math.PI * 0.45);
        ctx.strokeStyle = rgba(color, 0.95);
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    }
  }

  _drawConnectingBeams(ctx) {
    for (let i = 0; i < this.satellites.length; i++) {
      const sat = this.satellites[i];
      const isSelected =
        this.selectedTarget?.kind === 'satellite' && this.selectedTarget.id === sat.id;
      const isHovered =
        this.hoveredTarget?.kind === 'satellite' && this.hoveredTarget.id === sat.id;

      const recency = sat.recency || 'unknown';
      const isDormant = recency === 'dormant';
      const isKnownActive = recency === 'active';

      if (isDormant && !isSelected && !isHovered) {
        // Faint dormant telemetry line for apps with known older activity (> 90 days)
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([3, 10]);
        ctx.moveTo(0, 0);
        ctx.lineTo(sat.wx, sat.wy);
        ctx.strokeStyle = rgba(sat.color, 0.14);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const dist = Math.hypot(sat.wx, sat.wy) || 1;
      const ux = sat.wx / dist;
      const uy = sat.wy / dist;
      const startX = ux * (PLANET_RADIUS + 4);
      const startY = uy * (PLANET_RADIUS + 4);
      const endX = sat.wx - ux * (SATELLITE_RADIUS * sat.scale + 4);
      const endY = sat.wy - uy * (SATELLITE_RADIUS * sat.scale + 4);

      const grad = ctx.createLinearGradient(startX, startY, endX, endY);
      const dense = this.satellites.length > 14;
      const baseIntensity = isKnownActive
        ? dense
          ? 0.44
          : 0.62
        : dense
          ? 0.24
          : 0.4;
      const intensity = isSelected ? 0.95 : isHovered ? 0.85 : baseIntensity;
      grad.addColorStop(0, `rgba(125, 211, 252, ${intensity * 0.65})`);
      grad.addColorStop(1, rgba(sat.color, intensity));

      // Glow pass (no shadowBlur!)
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([9, 8]);
      ctx.lineDashOffset = -this.elapsed * (isSelected || isHovered ? 38 : isKnownActive ? 24 : 15);
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.strokeStyle = rgba(sat.color, isSelected || isHovered ? 0.28 : dense ? 0.08 : 0.13);
      ctx.lineWidth = isSelected || isHovered ? 5.5 : dense ? 2.4 : 3.4;
      ctx.stroke();

      // Core crisp dashed beam
      ctx.strokeStyle = grad;
      ctx.lineWidth = isSelected ? 2.1 : isHovered ? 1.8 : isKnownActive ? 1.45 : dense ? 1.05 : 1.25;
      ctx.stroke();

      // Energized data packet traveling along beam for focused or known-active satellites
      if (!this.prefersReducedMotion && (isSelected || isHovered || isKnownActive)) {
        const pulseSpeed = isSelected || isHovered ? 0.75 : 0.34;
        const t = (this.elapsed * pulseSpeed + i * 0.27) % 1;
        const px = startX + (endX - startX) * t;
        const py = startY + (endY - startY) * t;
        ctx.fillStyle = isSelected || isHovered ? '#f0f9ff' : sat.color;
        ctx.globalAlpha = Math.sin(t * Math.PI) * (isSelected || isHovered ? 0.95 : 0.62);
        ctx.beginPath();
        ctx.arc(px, py, isSelected || isHovered ? 3.2 : 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawCenterPlanet(ctx) {
    const pulse = this.prefersReducedMotion ? 1 : 1 + Math.sin(this.elapsed * 1.4) * 0.025;
    const isPlanetSelected = this.selectedTarget?.kind === 'planet';
    const isPlanetHovered = this.hoveredTarget?.kind === 'planet';
    const drawSize = (PLANET_RADIUS / 92) * 256 * (isPlanetSelected ? 1.06 : isPlanetHovered ? 1.03 : 1);

    // Subtle breathing aura expansion
    if (!this.prefersReducedMotion) {
      ctx.save();
      const auraR = PLANET_RADIUS * (1.28 * pulse);
      const aura = ctx.createRadialGradient(0, 0, PLANET_RADIUS * 0.9, 0, 0, auraR);
      aura.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
      aura.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.drawImage(this.planetSprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize);

    // Selection ring around center planet if focused
    if (isPlanetSelected || isPlanetHovered) {
      ctx.save();
      ctx.strokeStyle = isPlanetSelected ? '#7dd3fc' : 'rgba(125, 211, 252, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, PLANET_RADIUS + 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Crisp planet handle label underneath
    if (this.profile?.handle) {
      ctx.save();
      ctx.font = '600 13px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const label = `@${this.profile.handle}`;
      const metrics = ctx.measureText(label);
      const pillW = metrics.width + 18;
      const pillH = 22;
      const py = PLANET_RADIUS + 14;

      ctx.fillStyle = 'rgba(5, 8, 20, 0.78)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(-pillW / 2, py, pillW, pillH, 11);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#e0f2fe';
      ctx.fillText(label, 0, py + 4.5);
      ctx.restore();
    }
  }

  _drawSatellites(ctx) {
    for (let i = 0; i < this.satellites.length; i++) {
      const sat = this.satellites[i];
      const isSelected =
        this.selectedTarget?.kind === 'satellite' && this.selectedTarget.id === sat.id;
      const isHovered =
        this.hoveredTarget?.kind === 'satellite' && this.hoveredTarget.id === sat.id;

      const drawSize = 96 * sat.scale;
      ctx.drawImage(
        sat.sprite,
        sat.wx - drawSize * 0.5,
        sat.wy - drawSize * 0.5,
        drawSize,
        drawSize
      );

      // Orbiting telemetry reticle when selected or hovered
      if (isSelected || isHovered) {
        ctx.save();
        ctx.translate(sat.wx, sat.wy);
        ctx.rotate(this.prefersReducedMotion ? 0 : this.elapsed * 0.9);
        const reticleR = SATELLITE_RADIUS * sat.scale + 7;
        ctx.strokeStyle = isSelected ? '#f8fafc' : sat.color;
        ctx.lineWidth = isSelected ? 1.8 : 1.3;
        for (let q = 0; q < 4; q++) {
          const a0 = q * (Math.PI / 2) + 0.25;
          ctx.beginPath();
          ctx.arc(0, 0, reticleR, a0, a0 + 0.55);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Crisp compact label with soft backdrop pill so names stay legible even across 8 orbits
      if (isSelected || isHovered || this.cam.zoom >= Math.min(0.45, this.baseZoom * 0.85)) {
        ctx.save();
        const fontPx = clamp(11.5 / Math.sqrt(Math.max(this.cam.zoom, 0.32)), 11, 16);
        ctx.font = `600 ${fontPx.toFixed(1)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const ly = sat.wy + SATELLITE_RADIUS * sat.scale + 6;
        const textW = ctx.measureText(sat.name).width;
        const padX = 5;
        const pillH = fontPx + 4;
        ctx.fillStyle = 'rgba(5, 8, 20, 0.72)';
        ctx.beginPath();
        ctx.roundRect(sat.wx - textW * 0.5 - padX, ly - 1, textW + padX * 2, pillH, 5);
        ctx.fill();
        ctx.fillStyle = isSelected ? '#f8fafc' : 'rgba(226, 232, 240, 0.92)';
        ctx.fillText(sat.name, sat.wx, ly + 1);
        ctx.restore();
      }
    }
  }

  destroy() {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    this.canvas.removeEventListener('wheel', this._onWheel);
    this.canvas.removeEventListener('dblclick', this._onDoubleClick);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    this.reducedMotionQuery.removeEventListener('change', this._onReducedMotionChange);
  }
}
