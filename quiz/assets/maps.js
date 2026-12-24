// Google Maps for the quiz: the Street View scene, the guess map and the results map.
// With FAKE_MAPS (local testing only) the same functions draw stand-ins and call nothing.
import { MAPS_KEY, FAKE_MAPS, USE_EMULATORS } from './config.js';

let loading;
function google() {
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      if (!MAPS_KEY) return reject(new Error('The Google Maps key is not set up yet.'));
      window.__quizMapsReady = () => resolve(window.google.maps);
      window.gm_authFailure = () => document.dispatchEvent(new CustomEvent('quiz:maps-error', { detail: 'Google Maps refused the key.' }));
      const s = document.createElement('script');
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(MAPS_KEY)}&v=weekly&loading=async&callback=__quizMapsReady`;
      s.async = true;
      s.onerror = () => { loading = null; reject(new Error('Google Maps did not load. Check the connection.')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

// Taps on Google's own links (logo, "Report a problem", terms) would take players to
// Google Maps, which names the place. Swallow them, but leave the logo and text visible.
function blockGoogleLinks(el) {
  const stop = (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (a && el.contains(a)) { e.preventDefault(); e.stopPropagation(); }
  };
  for (const t of ['click', 'auxclick']) el.addEventListener(t, stop, true);
  el.classList.add('no-callout');
}

// ------------------------------------------------------------------ Street View
// Returns { show(scene) }. Loads the nearest panorama to the stored lat/lng (pano ids can
// change, positions don't). Look around and zoom only: no moving, no address, no road names.
export async function sceneView(el) {
  if (FAKE_MAPS) {
    return {
      async show(scene) {
        el.innerHTML = `<div class="fake-scene" data-fake-scene="${scene.q}"><span>Street View<br><small>test mode: no Google calls</small></span></div>`;
      },
    };
  }
  const g = await google();
  const sv = await g.importLibrary('streetView');
  const service = new sv.StreetViewService();
  let pano = null, target = null;
  blockGoogleLinks(el);
  // Arrow-up / Page Up step forward even with keyboardShortcuts off: swallow keys inside
  // the scene (Tab still moves focus out). Phones have no keyboard; this is for laptops.
  el.addEventListener('keydown', (e) => { if (e.key !== 'Tab') { e.preventDefault(); e.stopPropagation(); } }, true);
  return {
    async show(scene) {
      // Google's own imagery first (user-uploaded photo spheres can sit elsewhere and carry
      // the uploader's name); any imagery only if Google has none within 2 km.
      let found = null;
      const own = sv.StreetViewSource && sv.StreetViewSource.GOOGLE;
      const tries = [[50, own], [300, own], [2000, own], [50, null], [300, null], [2000, null]].filter(([, src], i) => src || i >= 3 || !own);
      for (const [radius, src] of tries) {
        try {
          const req = { location: { lat: scene.lat, lng: scene.lng }, radius, preference: sv.StreetViewPreference.NEAREST };
          if (src) req.sources = [src];
          const { data } = await service.getPanorama(req);
          found = data; break;
        } catch { /* try a wider radius */ }
      }
      if (!found) throw new Error('No Street View near this spot.');
      const opts = {
        pano: found.location.pano,
        pov: { heading: scene.heading || 0, pitch: scene.pitch || 0 },
        zoom: scene.zoom ?? 1,
        addressControl: false, linksControl: false, clickToGo: false, showRoadLabels: false,
        fullscreenControl: false, enableCloseButton: false, motionTracking: false, motionTrackingControl: false,
        panControl: false, zoomControl: true, keyboardShortcuts: false, disableDoubleClickZoom: false, visible: true,
      };
      target = found.location.pano;
      if (!pano) {
        pano = new sv.StreetViewPanorama(el, opts);
        // Belt and braces: clickToGo/linksControl/keyboardShortcuts are off, but if the
        // scene ever steps to another panorama anyway, put it straight back.
        pano.addListener('pano_changed', () => { if (target && pano.getPano() !== target) pano.setPano(target); });
      } else pano.setOptions(opts);
      if (USE_EMULATORS) window.__quizPano = pano; // local tests only
    },
  };
}

// ------------------------------------------------------------------ guess map
// Starts on the whole world. Tap to place the pin, drag it (or tap again) to move it.
// Returns { setPin(pos|null), getPin(), reset() }.
export async function guessMap(el, { onChange }) {
  if (FAKE_MAPS) return fakeGuessMap(el, onChange);
  const g = await google();
  const { Map, OverlayView } = await g.importLibrary('maps');
  const map = new Map(el, {
    center: { lat: 20, lng: 0 }, zoom: el.clientWidth < 520 ? 1 : 2, minZoom: 1,
    disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy', clickableIcons: false, keyboardShortcuts: false,
  });
  blockGoogleLinks(el);
  let pos = null;

  class Pin extends OverlayView {
    constructor() {
      super();
      this.div = document.createElement('div');
      this.div.className = 'guess-pin';
      this.div.innerHTML = '<svg viewBox="0 0 32 44" aria-hidden="true"><path d="M16 1C7.7 1 1 7.6 1 15.8 1 27 16 43 16 43s15-16 15-27.2C31 7.6 24.3 1 16 1z"/><circle cx="16" cy="16" r="5.5"/></svg>';
      OverlayView.preventMapHitsAndGesturesFrom(this.div);
      this.div.addEventListener('pointerdown', (e) => this.drag(e));
    }
    onAdd() { this.getPanes().overlayMouseTarget.appendChild(this.div); }
    onRemove() { this.div.remove(); }
    draw() {
      if (!pos) { this.div.style.display = 'none'; return; }
      const p = this.getProjection().fromLatLngToDivPixel(new g.LatLng(pos));
      Object.assign(this.div.style, { display: 'block', left: `${p.x}px`, top: `${p.y}px` });
    }
    drag(e) {
      e.preventDefault();
      this.div.setPointerCapture(e.pointerId);
      this.div.classList.add('is-dragging');
      const rect = el.getBoundingClientRect();
      const pinBox = this.div.getBoundingClientRect();
      const dx = pinBox.left + pinBox.width / 2 - e.clientX, dy = pinBox.bottom - e.clientY; // finger -> tip
      const move = (ev) => {
        const ll = this.getProjection().fromContainerPixelToLatLng(new g.Point(ev.clientX + dx - rect.left, ev.clientY + dy - rect.top));
        if (ll) set(clamp(ll.toJSON()));
      };
      const up = () => {
        this.div.classList.remove('is-dragging');
        this.div.removeEventListener('pointermove', move);
        this.div.removeEventListener('pointerup', up);
        this.div.removeEventListener('pointercancel', up);
      };
      this.div.addEventListener('pointermove', move);
      this.div.addEventListener('pointerup', up);
      this.div.addEventListener('pointercancel', up);
    }
  }
  const pin = new Pin();
  pin.setMap(map);
  const clamp = (p) => ({ lat: Math.max(-85, Math.min(85, p.lat)), lng: ((p.lng + 540) % 360) - 180 });
  function set(p) { pos = p; pin.draw(); onChange && onChange(pos); }
  map.addListener('click', (e) => set(clamp(e.latLng.toJSON())));
  return {
    setPin(p) { pos = p; pin.draw(); },
    getPin: () => pos,
    reset() { pos = null; pin.draw(); map.setCenter({ lat: 20, lng: 0 }); map.setZoom(el.clientWidth < 520 ? 1 : 2); },
  };
}

function fakeGuessMap(el, onChange) {
  el.innerHTML = '<div class="fake-map" data-fake-map><div class="fake-pin" hidden></div></div>';
  const box = el.firstElementChild, dot = box.firstElementChild;
  let pos = null;
  const draw = () => {
    dot.hidden = !pos;
    if (pos) Object.assign(dot.style, { left: `${((pos.lng + 180) / 360) * 100}%`, top: `${((90 - pos.lat) / 180) * 100}%` });
  };
  const set = (p) => { pos = p; draw(); onChange && onChange(pos); };
  box.addEventListener('click', (e) => {
    const r = box.getBoundingClientRect();
    set({ lat: 90 - ((e.clientY - r.top) / r.height) * 180, lng: ((e.clientX - r.left) / r.width) * 360 - 180 });
  });
  box.__place = (lat, lng) => set({ lat, lng }); // used by the automated tests
  return { setPin(p) { pos = p; draw(); }, getPin: () => pos, reset() { pos = null; draw(); } };
}

// ------------------------------------------------------------------ results map
// For the host and the TV: the correct spot plus labelled team pins.
// Returns { show({ correct, pins }) }, reusing one map so the TV loads it once.
export async function resultsMap(el, { big = false } = {}) {
  if (FAKE_MAPS) {
    return {
      show({ correct, pins }) {
        el.innerHTML = `<div class="fake-map fake-map--results" data-fake-results>
          <p>Map (test mode): correct spot + ${pins.length} pin(s)</p>
          <ul>${pins.map((p) => `<li data-pin="${p.letter}">${p.letter}</li>`).join('')}</ul></div>`;
      },
    };
  }
  const g = await google();
  const { Map, OverlayView, Polyline } = await g.importLibrary('maps');
  const map = new Map(el, {
    center: { lat: 20, lng: 0 }, zoom: 2, minZoom: 1, disableDefaultUI: true, zoomControl: !big,
    gestureHandling: big ? 'none' : 'cooperative', clickableIcons: false, keyboardShortcuts: false,
  });
  blockGoogleLinks(el);
  class Label extends OverlayView {
    constructor(p, html, cls) { super(); this.p = p; this.div = document.createElement('div'); this.div.className = cls; this.div.innerHTML = html; }
    onAdd() { this.getPanes().overlayMouseTarget.appendChild(this.div); }
    onRemove() { this.div.remove(); }
    draw() {
      const px = this.getProjection().fromLatLngToDivPixel(new g.LatLng(this.p));
      Object.assign(this.div.style, { left: `${px.x}px`, top: `${px.y}px` });
    }
  }
  let drawn = [];
  let lastKey = '';
  return {
    show({ correct, pins }) {
      drawn.forEach((o) => o.setMap(null));
      drawn = [];
      const flag = new Label(correct, '<span>★</span>', 'map-answer' + (big ? ' map-answer--big' : ''));
      flag.setMap(map); drawn.push(flag);
      const placed = pins.filter((p) => p.lat !== null && p.lat !== undefined);
      for (const p of placed) {
        const line = new Polyline({ path: [p, correct], geodesic: true, strokeOpacity: 0, icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, strokeColor: p.color, scale: big ? 3 : 2 }, offset: '0', repeat: big ? '14px' : '10px' }] });
        line.setMap(map); drawn.push(line);
        const m = new Label({ lat: p.lat, lng: p.lng }, `<b style="--c:${p.color}">${p.letter}</b>`, 'map-team' + (big ? ' map-team--big' : ''));
        m.setMap(map); drawn.push(m);
      }
      // Re-fit only when the set of points changes, so the TV doesn't jump about needlessly.
      const key = JSON.stringify([correct, placed.map((p) => p.letter)]);
      if (key === lastKey) return;
      lastKey = key;
      if (!placed.length) { map.setCenter(correct); map.setZoom(big ? 4 : 3); return; }
      const b = new g.LatLngBounds();
      b.extend(correct);
      placed.forEach((p) => b.extend(p));
      map.fitBounds(b, big ? 90 : 40);
    },
  };
}

// ------------------------------------------------------------------ links
// Reads a pasted Google Maps Street View link. Returns { lat, lng, heading, pitch, zoom }
// or throws with a message for the host.
export function parseStreetViewLink(raw) {
  const url = String(raw || '').trim();
  if (!url) throw new Error('Empty line.');
  if (/^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)/i.test(url)) {
    throw new Error('This is a shortened link, which can\u2019t be read. Open it, then copy the full link from the browser\u2019s address bar.');
  }
  let lat, lng, heading = 0, pitch = 0, zoom = 1;
  // https://www.google.com/maps/@48.8584,2.2945,3a,75y,90h,95t/data=...
  const at = url.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)((?:,[\d.]+[a-z])*)/i);
  if (at) {
    lat = +at[1]; lng = +at[2];
    for (const [, v, k] of at[3].matchAll(/,([\d.]+)([a-z])/gi)) {
      if (k === 'h') heading = +v;
      if (k === 't') pitch = +v - 90;
      if (k === 'y') zoom = Math.log2(180 / Math.max(10, Math.min(120, +v)));
    }
  } else {
    // https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=48.85,2.29&heading=90&pitch=5&fov=80
    let u;
    try { u = new URL(url); } catch { throw new Error('This doesn\u2019t look like a Google Maps link.'); }
    const vp = (u.searchParams.get('viewpoint') || u.searchParams.get('cbll') || '').split(',');
    if (vp.length === 2) {
      lat = +vp[0]; lng = +vp[1];
      heading = +(u.searchParams.get('heading') || 0);
      pitch = +(u.searchParams.get('pitch') || 0);
      const fov = +(u.searchParams.get('fov') || 0);
      if (fov) zoom = Math.log2(180 / Math.max(10, Math.min(120, fov)));
    }
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new Error('No Street View position in this link. In Street View, copy the full link from the address bar.');
  }
  if (!/,\d+(\.\d+)?a,/.test(url) && !/map_action=pano|cbll=/.test(url)) {
    // A plain map link, not Street View. Still usable (nearest panorama), but warn.
    return { lat, lng, heading, pitch, zoom: Math.max(0, Math.min(4, zoom)), warning: 'This looks like a map link, not Street View. The nearest Street View will be used.' };
  }
  return { lat, lng, heading: ((heading % 360) + 360) % 360, pitch: Math.max(-90, Math.min(90, pitch)), zoom: Math.max(0, Math.min(4, zoom)) };
}
