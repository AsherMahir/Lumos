/*
 * Lumos content script.
 *  1. Brightness  – a black overlay in the browser's top layer, so it can go
 *                   far darker than the OS/monitor minimum (down to 3%).
 *  2. Night light – a warm overlay blended with "multiply", which removes blue
 *                   light the same way Windows Night light does.
 *  3. Smart dark  – reads every element's real colours and rewrites only the
 *                   light backgrounds/borders to dark and dark text to light.
 *                   Images, video, canvas and already-dark parts are untouched.
 *  4. Volume boost – per-tab gain up to 600% with a limiter against distortion.
 */
(() => {
  'use strict';
  if (window.__lumosLoaded) return;
  window.__lumosLoaded = true;

  // When the extension is reloaded/updated, the old copy of this script keeps
  // running in open tabs but loses contact with the extension. Tell any such
  // old copy to undo everything before this new copy takes over.
  // The event name carries this extension's id, so web pages can't fake it.
  const TAKEOVER_EVENT = 'lumos:takeover:' + (() => { try { return chrome.runtime.id; } catch (e) { return ''; } })();
  document.dispatchEvent(new Event(TAKEOVER_EVENT));

  const DEFAULTS = { dimOn: false, brightness: 60, warmOn: false, warmth: 40, dark: false, darkExcluded: [] };
  let dead = false;
  const IS_TOP = window === window.top;
  const TOP_HOST = (() => {
    if (IS_TOP) return location.hostname;
    try {
      const a = location.ancestorOrigins;
      if (a && a.length) return new URL(a[a.length - 1]).hostname;
    } catch (e) { /* ignore */ }
    return location.hostname;
  })();
  let S = { ...DEFAULTS };

  /* ================================================================
   * Overlays: brightness + night light (top frame only)
   * ================================================================ */
  const OVERLAY_TAG = 'lumos-overlay';
  const OVERLAY_ORDER = ['warm', 'dim'];
  const OVERLAY_BASE = [
    'position:fixed', 'inset:0', 'width:100vw', 'height:100vh',
    'max-width:none', 'max-height:none', 'margin:0', 'padding:0', 'border:0',
    'outline:0', 'display:block', 'pointer-events:none', 'overflow:hidden',
    'z-index:2147483647', 'transition:none', 'box-shadow:none', 'opacity:1'
  ].map((d) => d + ' !important').join(';');
  const overlays = { warm: null, dim: null };

  function getOverlay(name) {
    let el = overlays[name];
    if (!el) {
      el = document.createElement(OVERLAY_TAG);
      el.setAttribute('popover', 'manual');
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = OVERLAY_BASE;
      overlays[name] = el;
    }
    return el;
  }

  function removeOverlay(name) {
    const el = overlays[name];
    if (el) { el.remove(); overlays[name] = null; }
  }

  // Popovers live in the top layer, above every page element. Re-showing them
  // puts them back on top of fullscreen video or a freshly opened dialog.
  let raising = false;
  function raise() {
    raising = true;
    for (const name of OVERLAY_ORDER) {
      const el = overlays[name];
      if (!el || !el.isConnected) continue;
      try {
        if (el.matches(':popover-open')) el.hidePopover();
        el.showPopover();
      } catch (e) { /* old browser: z-index fallback still works */ }
    }
    raising = false;
  }

  function mountOverlays() {
    const root = document.documentElement;
    if (!root) return;
    let added = false;
    for (const name of OVERLAY_ORDER) {
      const el = overlays[name];
      if (el && !el.isConnected) { root.appendChild(el); added = true; }
    }
    if (added) raise();
  }

  function applyOverlays() {
    if (!IS_TOP) return;
    const dimA = !dead && S.dimOn ? Math.min(0.97, Math.max(0, (100 - S.brightness) / 100)) : 0;
    const warmK = !dead && S.warmOn ? Math.min(1, Math.max(0, S.warmth / 100)) : 0;

    if (warmK > 0) {
      const el = getOverlay('warm');
      const g = Math.round(255 - 100 * warmK);
      const b = Math.round(255 - 215 * warmK);
      el.style.setProperty('background', `rgb(255, ${g}, ${b})`, 'important');
      el.style.setProperty('mix-blend-mode', 'multiply', 'important');
    } else removeOverlay('warm');

    if (dimA > 0) {
      getOverlay('dim').style.setProperty('background', `rgba(0, 0, 0, ${dimA.toFixed(3)})`, 'important');
    } else removeOverlay('dim');

    mountOverlays();
  }

  if (IS_TOP) {
    for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
      document.addEventListener(ev, () => setTimeout(raise, 0), true);
    }
    // A page dialog/popover just opened above us: climb back on top.
    document.addEventListener('toggle', (e) => {
      if (raising || !e.target || e.target.localName === OVERLAY_TAG) return;
      if (e.newState === 'open') setTimeout(raise, 0);
    }, true);
    // Some sites rebuild <html>'s children; put the overlays back.
    new MutationObserver(() => {
      if ((overlays.dim && !overlays.dim.isConnected) || (overlays.warm && !overlays.warm.isConnected)) mountOverlays();
    }).observe(document, { childList: true, subtree: false });
    const rootWatch = () => document.documentElement &&
      new MutationObserver(() => {
        if ((overlays.dim && !overlays.dim.isConnected) || (overlays.warm && !overlays.warm.isConnected)) mountOverlays();
      }).observe(document.documentElement, { childList: true });
    rootWatch();
  }

  /* ================================================================
   * Colour maths
   * ================================================================ */
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function parseAlpha(s) {
    if (s == null) return 1;
    s = String(s).trim();
    if (!s) return 1;
    return s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s);
  }

  function oklabToRgb(L, A, B) {
    const l_ = L + 0.3963377774 * A + 0.2158037573 * B;
    const m_ = L - 0.1055613458 * A - 0.0638541728 * B;
    const s_ = L - 0.0894841775 * A - 1.2914855480 * B;
    const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
    const lin = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    ].map((x) => {
      const v = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(Math.max(x, 0), 1 / 2.4) - 0.055;
      return clamp(v * 255, 0, 255);
    });
    return { r: lin[0], g: lin[1], b: lin[2] };
  }

  function parseColor(str) {
    if (!str) return null;
    const s = str.trim();
    let m = /^rgba?\(([^)]+)\)$/i.exec(s);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean);
      if (p.length < 3) return null;
      const ch = (v) => (v.endsWith('%') ? parseFloat(v) * 2.55 : parseFloat(v));
      return { r: ch(p[0]), g: ch(p[1]), b: ch(p[2]), a: parseAlpha(p[3]) };
    }
    m = /^(oklch|oklab)\(([^)]+)\)$/i.exec(s);
    if (m) {
      const [main, alpha] = m[2].split('/');
      const p = main.trim().split(/\s+/).map((v) => (v === 'none' ? '0' : v));
      const num = (v, pctScale) => (v.endsWith('%') ? (parseFloat(v) / 100) * pctScale : parseFloat(v));
      const L = num(p[0], 1);
      let A, B;
      if (m[1].toLowerCase() === 'oklch') {
        const C = num(p[1], 0.4);
        const h = (parseFloat(p[2]) * Math.PI) / 180;
        A = C * Math.cos(h); B = C * Math.sin(h);
      } else {
        A = num(p[1], 0.4); B = num(p[2], 0.4);
      }
      const c = oklabToRgb(L, A, B);
      c.a = parseAlpha(alpha);
      return c;
    }
    m = /^color\(srgb\s+([^)]+)\)$/i.exec(s);
    if (m) {
      const [main, alpha] = m[1].split('/');
      const p = main.trim().split(/\s+/).map((v) => (v === 'none' ? 0 : parseFloat(v)));
      return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: parseAlpha(alpha) };
    }
    return null;
  }

  function luminance({ r, g, b }) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }

  function rgbToHsl({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return { h, s, l };
  }

  function hslToRgb(h, s, l) {
    if (s === 0) return { r: l * 255, g: l * 255, b: l * 255 };
    const hue = (p, q, t) => {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return { r: hue(p, q, h + 1 / 3) * 255, g: hue(p, q, h) * 255, b: hue(p, q, h - 1 / 3) * 255 };
  }

  const toCss = (c) => {
    const r = Math.round(c.r), g = Math.round(c.g), b = Math.round(c.b);
    return c.a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${+c.a.toFixed(3)})`;
  };

  // Thresholds are chosen so outputs never re-qualify: running the engine twice
  // over the same element changes nothing (safe for re-added React nodes).
  const BG_LIGHT = 0.42; // background luminance above this -> darken
  const FG_DARK = 0.25;  // text luminance below this -> lighten

  function darkBg(c) {
    const { h, s, l } = rgbToHsl(c);
    return { ...hslToRgb(h, s * 0.6, 0.075 + (1 - l) * 0.3), a: c.a };
  }
  function darkBorder(c) {
    const { h, s, l } = rgbToHsl(c);
    return { ...hslToRgb(h, s * 0.5, 0.2 + (1 - l) * 0.2), a: c.a };
  }
  function lightFg(c) {
    const { h, s, l } = rgbToHsl(c);
    const sat = s * 0.85;
    let L = 0.86 - l * 0.25;
    let out = hslToRgb(h, sat, L);
    while (luminance(out) < 0.42 && L < 0.97) { L += 0.03; out = hslToRgb(h, sat, L); }
    return { ...out, a: c.a };
  }

  /* ================================================================
   * Smart dark engine
   * ================================================================ */
  const HTML_NS = 'http://www.w3.org/1999/xhtml';
  const SKIP_TAGS = new Set([
    'IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'IFRAME', 'EMBED', 'OBJECT', 'AUDIO', 'SOURCE', 'TRACK',
    'SCRIPT', 'STYLE', 'LINK', 'META', 'HEAD', 'TITLE', 'NOSCRIPT', 'BR', 'TEMPLATE', 'LUMOS-OVERLAY'
  ]);
  const COLOR_IN_TEXT = /(?:rgba?|oklch|oklab|color)\([^()]*\)/gi;
  const SIDES = ['top', 'right', 'bottom', 'left'];
  const CHURN_LIMIT = 40;
  let churn = new WeakMap(); // el -> how often the page changed its class/style

  let darkActive = false;
  let observer = null;
  let watchedRoots = new WeakSet();
  const pending = new Set();
  const dirty = new Set();
  let records = new WeakMap(); // el -> Map(prop -> { orig, prio, mine })
  const tracked = new Set();   // WeakRefs of every element we touched
  const noStyleAttr = new WeakSet(); // elements that had no style="" before us
  let scheduled = false;
  let sweepTimer = null;

  function setProp(el, prop, val) {
    let rec = records.get(el);
    if (!rec) {
      rec = new Map();
      records.set(el, rec);
      tracked.add(new WeakRef(el));
      if (!el.hasAttribute('style')) noStyleAttr.add(el);
    }
    const st = el.style;
    if (!rec.has(prop)) rec.set(prop, { orig: st.getPropertyValue(prop), prio: st.getPropertyPriority(prop), mine: '' });
    st.setProperty(prop, val, 'important');
    rec.get(prop).mine = st.getPropertyValue(prop);
  }

  function restore(el) {
    const rec = records.get(el);
    if (!rec) return;
    const st = el.style;
    for (const [prop, r] of rec) {
      // If the site has since written its own value, keep the site's.
      if (st.getPropertyValue(prop) !== r.mine) continue;
      if (r.orig) st.setProperty(prop, r.orig, r.prio);
      else st.removeProperty(prop);
    }
    records.delete(el);
    liftedText.delete(el);
    if (noStyleAttr.has(el) && el.getAttribute('style') === '') el.removeAttribute('style');
    noStyleAttr.delete(el);
  }

  /* ---------- what counts as a "surface" ----------
   * Only real surfaces (page background, cards, panels, menus, inputs) are
   * darkened. Video players and their controls, sliders/progress bars, and
   * tiny accents (dots, knobs, icons) keep their colours. Thin light lines
   * become subtle dark dividers instead of glowing white stripes. */
  const PLAYER_SEL = [
    '.html5-video-player', '.ytp-chrome-bottom', '.video-js', '.vjs-control-bar', '.jwplayer',
    '.jw-wrapper', '.plyr', '.mejs__container', '.mejs-container', '.shaka-video-container',
    '.fp-player', '.art-video-player', '.dplayer', '.vds-player', 'media-controller', 'mux-player'
  ].join(',');
  let flushPlayers = [];
  const knownPlayers = new WeakSet();
  let surfaceMemo = new Map();
  const IMAGE = { img: true };
  const CANVAS = { lum: 0.012 }; // page canvas is dark once color-scheme is dark

  const parentOf = (n) => n.parentElement || (n.getRootNode && n.getRootNode().host) || null;

  // A <video>'s player = the largest box around it that is about the video's size.
  function findPlayers() {
    const out = [];
    for (const v of document.querySelectorAll('video')) {
      const vr = v.getBoundingClientRect();
      const va = vr.width * vr.height;
      if (va < 120 * 68) continue;
      let root = null;
      for (let n = parentOf(v); n && n !== document.body && n !== document.documentElement; n = parentOf(n)) {
        const r = n.getBoundingClientRect();
        // Must hug the video: same width, at most a control bar taller.
        if (r.width > vr.width + 8 || r.height > vr.height + 90 || r.width * r.height > va * 1.6) break;
        root = n;
      }
      if (root) out.push(root);
    }
    return out;
  }

  function inPlayer(el) {
    for (const p of flushPlayers) if (p === el || p.contains(el)) return true;
    return !!el.closest(PLAYER_SEL);
  }

  function isSkipped(el) {
    if (el.namespaceURI !== HTML_NS || SKIP_TAGS.has(el.tagName)) return true;
    if (el.tagName === 'INPUT' && (el.type === 'range' || el.type === 'color')) return true;
    return inPlayer(el);
  }

  // What we will paint as this element's background: a new colour, or null to keep it.
  function bgDecision(el, bg) {
    if (!bg || bg.a <= 0.04 || luminance(bg) <= BG_LIGHT || isSkipped(el)) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return darkBg(bg); // hidden right now (menu, dialog): treat as a surface
    const small = Math.min(r.width, r.height);
    const large = Math.max(r.width, r.height);
    if (small < 6 && large >= 40) return darkBorder(bg); // divider line
    if (small < 14) return null;                         // dot, knob, badge, icon
    return darkBg(bg);
  }

  // The colour that will actually sit behind this element's text after Lumos runs.
  function surfaceOf(node) {
    if (!node || node.nodeType !== 1) return CANVAS;
    let res = surfaceMemo.get(node);
    if (res) return res;
    const cs = getComputedStyle(node);
    const bi = cs.backgroundImage;
    const bg = parseColor(cs.backgroundColor);
    if (bi && bi.includes('url(')) res = IMAGE;
    else if (bi && bi.includes('gradient')) {
      const stops = (bi.match(COLOR_IN_TEXT) || []).map(parseColor).filter(Boolean);
      if (!stops.length) res = surfaceOf(parentOf(node));
      else {
        const dark = !isSkipped(node);
        const lums = stops.map((c) => luminance(dark && luminance(c) > BG_LIGHT ? darkBg(c) : c));
        res = { lum: lums.reduce((a, b) => a + b, 0) / lums.length };
      }
    } else if (bg && bg.a >= 0.5) {
      res = { lum: luminance(bgDecision(node, bg) || bg) };
    } else if (SKIP_TAGS.has(node.tagName) && node.tagName !== 'LUMOS-OVERLAY') {
      res = IMAGE; // text drawn over a video/canvas/iframe
    } else {
      res = surfaceOf(parentOf(node));
    }
    surfaceMemo.set(node, res);
    return res;
  }

  const onDarkSurface = (el) => { const s = surfaceOf(el); return !s.img && s.lum < 0.2; };

  // Text colour is inherited. When we lighten a parent's text, children that
  // sit on a surface that stays light (or inside a video player) would inherit
  // light-on-light. Pin those children back to the original colour.
  let textChange = new Map();      // this flush: el -> { from, to }
  let liftedText = new WeakMap();  // earlier flushes: el -> { from, to }
  function inheritedLift(el, color) {
    for (let n = parentOf(el), d = 0; n && d < 40; n = parentOf(n), d++) {
      const c = textChange.get(n) || liftedText.get(n);
      if (c) return color === c.from || color === c.to ? c.from : null;
    }
    return null;
  }

  function plan(el) {
    const out = [];
    if (el.namespaceURI !== HTML_NS || SKIP_TAGS.has(el.tagName)) return out;
    if (isSkipped(el)) {
      const pin = inheritedLift(el, getComputedStyle(el).color);
      if (pin) out.push(['color', pin]);
      return out;
    }
    const cs = getComputedStyle(el);

    const bg = parseColor(cs.backgroundColor);
    const nbg = bgDecision(el, bg);
    if (nbg) out.push(['background-color', toCss(nbg)]);

    const bi = cs.backgroundImage;
    if (bi && bi !== 'none' && bi.includes('gradient') && !bi.includes('url(')) {
      const nb = bi.replace(COLOR_IN_TEXT, (m) => {
        const c = parseColor(m);
        return c && luminance(c) > BG_LIGHT ? toCss(darkBg(c)) : m;
      });
      if (nb !== bi) out.push(['background-image', nb]);
    }

    // Text is only lightened when what's behind it really ends up dark.
    const fg = parseColor(cs.color);
    const needText = fg && fg.a > 0 && luminance(fg) < FG_DARK;
    const tf = cs.getPropertyValue('-webkit-text-fill-color');
    const t = tf && tf !== cs.color ? parseColor(tf) : null;
    const needFill = t && t.a > 0 && luminance(t) < FG_DARK;
    const dark = onDarkSurface(el);
    if ((needText || needFill) && dark) {
      if (needText) {
        const to = toCss(lightFg(fg));
        textChange.set(el, { from: cs.color, to });
        out.push(['color', to]);
      }
      if (needFill) out.push(['-webkit-text-fill-color', toCss(lightFg(t))]);
    } else if (!dark && fg && luminance(fg) >= FG_DARK) {
      const pin = inheritedLift(el, cs.color);
      if (pin) out.push(['color', pin]);
    }

    for (const side of SIDES) {
      if (parseFloat(cs.getPropertyValue(`border-${side}-width`)) <= 0) continue;
      const bc = parseColor(cs.getPropertyValue(`border-${side}-color`));
      if (bc && bc.a > 0.04 && luminance(bc) > BG_LIGHT) out.push([`border-${side}-color`, toCss(darkBorder(bc))]);
    }
    return out;
  }

  function schedule() {
    if (scheduled || !darkActive) return;
    scheduled = true;
    requestAnimationFrame(flush);
  }

  function enqueueTree(node) {
    if (!node) return;
    if (node.nodeType === 1) pending.add(node);
    if (node.querySelectorAll) for (const el of node.querySelectorAll('*')) pending.add(el);
    schedule();
  }

  function watchRoot(root) {
    if (watchedRoots.has(root)) return;
    watchedRoots.add(root);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  }

  function flush() {
    scheduled = false;
    if (!darkActive) { pending.clear(); dirty.clear(); return; }

    // 0. find video players; if one appeared since last time, undo anything we
    //    already changed inside it so its controls look as designed.
    surfaceMemo = new Map();
    flushPlayers = findPlayers();
    for (const p of [...flushPlayers, ...document.querySelectorAll(PLAYER_SEL)]) {
      if (knownPlayers.has(p)) continue;
      knownPlayers.add(p);
      if (records.has(p)) dirty.add(p);
      for (const k of p.getElementsByTagName('*')) if (records.has(k)) dirty.add(k);
    }

    // 1. undo our values on elements whose classes/styles changed (writes)
    if (dirty.size) {
      const undone = new Set(dirty);
      for (const el of dirty) { restore(el); pending.add(el); }
      dirty.clear();
      passForeign(undone);
      surfaceMemo = new Map(); // colours behind text changed
    }

    // 2. read phase – no writes in between, so the browser recalculates styles
    //    once. Time-sliced so huge pages never freeze: ~8 ms per frame, a bit
    //    more while the page is still loading (to avoid a white flash).
    const budget = document.readyState === 'loading' ? 24 : 8;
    const t0 = performance.now();
    const plans = [];
    const shadows = [];
    let n = 0;
    for (const el of pending) {
      pending.delete(el);
      if (!el.isConnected) continue;
      const p = plan(el);
      if (p.length) plans.push([el, p]);
      if (el.shadowRoot && !watchedRoots.has(el.shadowRoot)) shadows.push(el.shadowRoot);
      if ((++n & 63) === 0 && performance.now() - t0 > budget) break;
    }

    // 3. write phase
    const written = new Set();
    for (const [el, p] of plans) { written.add(el); for (const [prop, val] of p) setProp(el, prop, val); }
    for (const [el, c] of textChange) {
      const rec = records.get(el);
      liftedText.set(el, { from: c.from, to: rec && rec.get('color') ? rec.get('color').mine : c.to });
    }
    textChange = new Map();
    passForeign(written);

    for (const sr of shadows) { watchRoot(sr); enqueueTree(sr); }
    if (pending.size || dirty.size) schedule();
  }

  // Drain queued mutation records, ignoring the style changes we just made
  // ourselves, and hand everything else (new nodes, site changes) on.
  function passForeign(ownEls) {
    const foreign = observer.takeRecords().filter(
      (m) => !(m.type === 'attributes' && m.attributeName === 'style' && ownEls.has(m.target))
    );
    if (foreign.length) onMutations(foreign);
  }

  function onMutations(muts) {
    for (const m of muts) {
      if (m.type === 'childList') {
        for (const n of m.addedNodes) if (n.nodeType === 1) enqueueTree(n);
        continue;
      }
      const el = m.target;
      if (!el || el.nodeType !== 1 || el.localName === OVERLAY_TAG) continue;
      // Elements the page changes constantly (animations, sliders, tickers)
      // are re-checked a limited number of times, then left alone.
      const hits = (churn.get(el) || 0) + 1;
      churn.set(el, hits);
      if (hits > CHURN_LIMIT) continue;
      if (m.attributeName === 'class') {
        dirty.add(el);
        const kids = el.getElementsByTagName('*');
        if (kids.length <= 150) for (const k of kids) if (records.has(k)) dirty.add(k); else pending.add(k);
      } else { // style attribute
        const rec = records.get(el);
        if (!rec) pending.add(el);
        else for (const [prop, r] of rec) if (el.style.getPropertyValue(prop) !== r.mine) { dirty.add(el); break; }
      }
    }
    if (pending.size || dirty.size) schedule();
  }

  function startDark() {
    if (darkActive || !document.documentElement) return;
    darkActive = true;
    observer = new MutationObserver(onMutations);
    watchedRoots = new WeakSet();
    watchRoot(document);
    setProp(document.documentElement, 'color-scheme', 'dark'); // dark canvas, scrollbars, form controls
    passForeign(new Set([document.documentElement]));
    enqueueTree(document.documentElement);
    sweepTimer = setInterval(() => { for (const r of tracked) if (!r.deref()) tracked.delete(r); }, 30000);
  }

  function stopDark() {
    if (!darkActive) return;
    darkActive = false;
    observer.disconnect();
    observer = null;
    clearInterval(sweepTimer);
    for (const ref of tracked) { const el = ref.deref(); if (el) restore(el); }
    tracked.clear();
    records = new WeakMap();
    churn = new WeakMap();
    liftedText = new WeakMap();
    textChange = new Map();
    pending.clear();
    dirty.clear();
  }

  /* ================================================================
   * Volume boost (per tab, 0–600%)
   * Routes <video>/<audio> through Web Audio: source -> gain -> limiter.
   * The limiter keeps loud boosts from clipping into harsh distortion.
   * ================================================================ */
  let volume = 100;
  let actx = null;
  const hookedMedia = new WeakSet();
  const gains = new Set();

  function audioCtx() {
    if (!actx) {
      actx = new AudioContext();
      // Browsers only let audio start after the user interacts with the page.
      const resume = () => { if (actx.state === 'suspended') actx.resume().catch(() => {}); };
      for (const ev of ['pointerdown', 'keydown', 'play']) document.addEventListener(ev, resume, true);
      actx.addEventListener('statechange', () => { if (actx.state === 'running') applyVolume(); });
      resume();
    }
    return actx;
  }

  // Web Audio outputs silence for cross-origin media loaded without CORS,
  // so those players are left alone instead of being muted.
  function canHook(el) {
    if (el.srcObject || el.crossOrigin) return true;
    const src = el.currentSrc || el.src;
    if (!src) return false;
    if (/^(blob|data):/i.test(src)) return true;
    try { return new URL(src, location.href).origin === location.origin; } catch (e) { return false; }
  }

  function hookMedia(el) {
    if (hookedMedia.has(el) || !canHook(el)) return;
    const c = audioCtx();
    if (c.state !== 'running') return; // hooking now would mute it; retry once audio is allowed
    try {
      const src = c.createMediaElementSource(el);
      const gain = c.createGain();
      const limiter = c.createDynamicsCompressor();
      limiter.threshold.value = -1;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      src.connect(gain).connect(limiter).connect(c.destination);
      gain.gain.value = targetGain();
      hookedMedia.add(el);
      gains.add(gain);
    } catch (e) { /* already hooked by the page itself, etc. */ }
  }

  const targetGain = () => (dead ? 1 : volume / 100);

  function applyVolume() {
    const g = targetGain();
    for (const gain of gains) gain.gain.setTargetAtTime(g, actx.currentTime, 0.03);
    if (g !== 1) for (const el of document.querySelectorAll('video, audio')) hookMedia(el);
  }

  document.addEventListener('play', (e) => {
    const el = e.target;
    if (targetGain() !== 1 && (el instanceof HTMLMediaElement)) hookMedia(el);
  }, true);

  /* ================================================================
   * Settings
   * ================================================================ */
  function apply() {
    if (dead) return;
    applyOverlays();
    const excluded = Array.isArray(S.darkExcluded) && S.darkExcluded.includes(TOP_HOST);
    if (S.dark && !excluded) startDark(); else stopDark();
    if (gains.size || volume !== 100) applyVolume();
  }

  // Undo everything and go quiet for good: page back exactly as it was.
  function shutdown() {
    if (dead) return;
    dead = true;
    stopDark();
    removeOverlay('warm');
    removeOverlay('dim');
    if (actx) for (const gain of gains) gain.gain.value = 1;
    clearInterval(watchdog);
    document.removeEventListener(TAKEOVER_EVENT, shutdown);
  }
  document.addEventListener(TAKEOVER_EVENT, shutdown);

  // Extension turned off, removed or reloaded: this copy is cut off from it,
  // so clean the page up instead of leaving dark colours stuck on it.
  const isOrphaned = () => { try { return !chrome.runtime || !chrome.runtime.id; } catch (e) { return true; } };
  const watchdog = setInterval(() => { if (isOrphaned()) shutdown(); }, 1500);

  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || dead) return;
      if (msg.type === 'ping') sendResponse({ ok: true });
      else if (msg.type === 'setVolume') { volume = msg.value; applyVolume(); }
    });
    chrome.runtime.sendMessage({ type: 'getVolume' }, (res) => {
      if (chrome.runtime.lastError) return;
      if (res && typeof res.volume === 'number' && res.volume !== 100) { volume = res.volume; applyVolume(); }
    });
    chrome.storage.local.get(DEFAULTS, (items) => { S = { ...DEFAULTS, ...items }; apply(); });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      for (const k of Object.keys(changes)) S[k] = changes[k].newValue;
      apply();
    });
  } catch (e) { /* extension was reloaded; this old copy goes quiet */ }
})();
