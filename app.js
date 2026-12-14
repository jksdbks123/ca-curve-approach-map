// Map page. Data comes from window.SITE (inlined by ctr/site_build.py) and three JSON files:
// data/curves.json (first paint), data/details.json (after first paint), data/crashes.json (first time zoomed in).
// Structure and behaviour follow the animal-collision map's page (Wild Animal Collision/web/app.js): panel, Rankings
// page over the map, welcome card, "How it works" sheet, basemaps, Street View figure, shareable link.
// One thing on this map is new: a curve has two directions of travel, so every box shows the two side by side and the
// map draws the straight before the curve for each of them.
'use strict';
const S = window.SITE;
const $ = q => document.querySelector(q);
const CRASH_MINZOOM = 10;
const DIR_COLOR = ['#00796b', '#ad1457'];   // the two directions of the picked curve: table headers, straights, year bars
const QUIET_COLOR = '#6a3d9a';

// ---------------- small helpers ----------------
function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
function readHash() {
  const o = {};
  location.hash.slice(1).split('&').forEach(kv => { const i = kv.indexOf('='); if (i > 0) o[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
  return o;
}
const HASH = readHash();
let busyN = 0;
function busy(d) { busyN = Math.max(0, busyN + d); document.body.classList.toggle('busy', busyN > 0); }
async function getJSON(url) {
  busy(1);
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} answered ${r.status}`);
    return await r.json();
  } finally { busy(-1); }
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtInt = v => Math.round(v).toLocaleString('en-US');
const fmtX = v => v >= 10 ? Math.round(v) + '×' : v >= 1 ? v.toFixed(1) + '×' : v.toFixed(2) + '×';
const fmtE = v => v >= 10 ? v.toFixed(1) : v.toFixed(2);          // expected crashes in ten years
const fmtP = v => Math.round(v * 100) + '%';
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const isPhone = () => window.matchMedia('(max-width: 700px)').matches;
const decode = flat => { const c = []; let x = 0, y = 0; for (let j = 0; j < flat.length; j += 2) { x += flat[j]; y += flat[j + 1]; c.push([x / 1e5, y / 1e5]); } return c; };
// same rule as the build (ctr/site_build.py tier_codes): 0 below = hi < 1; 1 unclear = range reaches both sides; 2-5 = lo >= 1, 3, 10, 30
const tierOf = (lo, hi) => { lo /= S.avg; hi /= S.avg; return hi < 1 ? 0 : lo >= 30 ? 5 : lo >= 10 ? 4 : lo >= 3 ? 3 : lo >= 1 ? 2 : 1; };
const chip = t => `<span class="chip" style="background:${S.tiers[t].color};color:${S.tiers[t].dark ? '#fff' : '#222'}">${S.tiers[t].label}</span>`;
// The spot of a road line nearest `near` ([lng, lat]), else its middle, and the road's compass heading there.
function nearestOnLine(coords, near) {
  const k = Math.cos(coords[0][1] * Math.PI / 180);   // degrees of longitude are shorter than of latitude
  let best = { d: Infinity, p: coords[Math.floor(coords.length / 2)], j: Math.max(0, Math.floor(coords.length / 2) - 1) };
  if (near) for (let j = 0; j + 1 < coords.length; j++) {
    const [a, b] = [coords[j], coords[j + 1]], dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
    const u = Math.max(0, Math.min(1, ((near[0] - a[0]) * k * dx + (near[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const p = [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])], d = ((p[0] - near[0]) * k) ** 2 + (p[1] - near[1]) ** 2;
    if (d < best.d) best = { d, p, j };
  }
  const [a, b] = [coords[best.j], coords[Math.min(best.j + 1, coords.length - 1)]];
  return { p: best.p, d: best.d, heading: bearing(a, b) };
}
function bearing(a, b) {
  const k = Math.cos(a[1] * Math.PI / 180);
  return Math.round((Math.atan2((b[0] - a[0]) * k, b[1] - a[1]) * 180 / Math.PI + 360) % 360);
}
const metres = (a, b) => Math.hypot((b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]) * 111320;
// Google Maps URL (no key needed): opens Google's street-level photo nearest to the point, looking along `heading` if given.
const panoURL = (p, heading) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p[1].toFixed(6)},${p[0].toFixed(6)}` +
  (heading == null ? '' : `&heading=${heading}`);

// ---------------- basemaps (same set as the animal-collision map) ----------------
const OFM = 'https://tiles.openfreemap.org/styles/';
// USGS The National Map orthoimagery (USDA NAIP, public domain; no key).
const USGS_TILES = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}';
const BASEMAPS = {
  light:     { label: 'Light',     style: OFM + 'positron' },
  streets:   { label: 'Streets',   style: OFM + 'liberty' },
  dark:      { label: 'Dark',      style: OFM + 'dark', dark: true },
  satellite: { label: 'Satellite', style: OFM + 'liberty', dark: true, imagery: true },
};
async function basemapStyle(key) {
  const b = BASEMAPS[key];
  if (!b.imagery) return b.style;
  const r = await fetch(b.style);
  if (!r.ok) throw new Error(`label style answered ${r.status}`);
  const s = await r.json();
  s.sources.usgs = { type: 'raster', tiles: [USGS_TILES], tileSize: 256, maxzoom: 16,
    attribution: 'Imagery <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank">USGS The National Map</a> (USDA NAIP)' };
  const labels = s.layers.filter(l => l.type === 'symbol' && !/poi/.test(l.id))
    .map(l => ({ ...l, paint: { ...(l.paint || {}), 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.85)', 'text-halo-width': 1.4 } }));
  s.layers = [{ id: 'usgs-imagery', type: 'raster', source: 'usgs' }, ...labels];
  return s;
}

// ---------------- state ----------------
const state = {
  basemap: BASEMAPS[HASH.bm] ? HASH.bm : (BASEMAPS[lsGet('ctr.basemap')] ? lsGet('ctr.basemap') : 'light'),
  sel: HASH.s !== undefined && HASH.s !== '' ? +HASH.s : null,
  segGeo: null, ptGeo: null, details: null, crashGeo: null, crashReq: null, view: 'map',
  signs: null, signGeo: null,   // trial: curve warnings read from street photos (only in builds that carry them)
  mcty: S.counties[HASH.mc] ? HASH.mc : '',   // county index of the overview, '' = all of California
};
function saveHash() {
  const c = map.getCenter();
  const p = [`map=${map.getZoom().toFixed(2)}/${c.lat.toFixed(4)}/${c.lng.toFixed(4)}`, `bm=${state.basemap}`];
  if (state.sel !== null) p.push(`s=${state.sel}`);
  if (state.mcty !== '') p.push(`mc=${state.mcty}`);
  if (!$('#showQuiet').checked) p.push('qr=0');
  if (!$('#showRest').checked) p.push('rest=0');
  if (S.signs && $('#showSigns').checked) p.push('sn=1');
  if (state.view === 'find') p.push('v=find');
  if (state.view === 'rank') {
    p.push('v=rank');
    if (R.unit === 'quiet') p.push('u=quiet');
    if (R.q) p.push(`q=${encodeURIComponent(R.q)}`);
    if (R.county !== '') p.push(`cty=${R.county}`);
    if (R.sharp !== '') p.push(`sh=${R.sharp}`);
    if (R.tan !== '') p.push(`tn=${R.tan}`);
    if (R.sign !== '') p.push(`sg=${R.sign}`);
  }
  history.replaceState(null, '', '#' + p.join('&'));
}

// ---------------- map ----------------
const view = (HASH.map || '').split('/').map(Number);
const map = new maplibregl.Map({
  container: 'map', style: BASEMAPS[state.basemap].style, hash: false, attributionControl: false,
  ...(view.length === 3 && view.every(v => !isNaN(v))
    ? { zoom: view[0], center: [view[2], view[1]] }
    : { bounds: [[-124.5, 32.5], [-114.1, 42.0]], fitBoundsOptions: { padding: 20 } }),
});
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
map.addControl(new maplibregl.AttributionControl({ compact: true,
  customAttribution: 'Crashes: CHP CCRS · Roads and bridges: Caltrans (no endorsement) · Traffic: FHWA HPMS · Elevation: USGS' }), 'bottom-right');
map.on('moveend', saveHash);
// the compact credits box starts open; keep it folded on phones so it does not cover the map
map.once('load', () => { if (isPhone()) document.querySelectorAll('.maplibregl-ctrl-attrib').forEach(e => e.classList.remove('maplibregl-compact-show')); });

const tierColor = ['match', ['get', 't'], ...S.tiers.flatMap((t, i) => [i, t.color]), '#999'];
// With "below average or unclear" switched off, the ringed quiet curves stay: they are grey by their record.
const restFilter = () => $('#showRest').checked ? null : ['any', ['>=', ['get', 't'], 2], ['==', ['get', 'q'], 1]];
function arrowImage(color) {   // a small arrowhead pointing along +x; the symbol layer turns it to the line's direction
  const n = 24, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.beginPath(); g.moveTo(5, 4); g.lineTo(20, 12); g.lineTo(5, 20); g.closePath();
  g.fillStyle = color; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
  return g.getImageData(0, 0, n, n);
}
function addLayers() {
  if (!state.segGeo || map.getSource('seg')) return;
  const dark = !!BASEMAPS[state.basemap].dark;
  const before = (map.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  map.addSource('seg', { type: 'geojson', data: state.segGeo });
  // A curve is tens of metres long: zoomed out its line is thinner than a pixel and is not drawn at all. So each curve
  // is also a dot at its middle (zoomed out), and its true line takes over when zoomed in; between zoom 11 and 14 both
  // are drawn and the dot sits inside the line. The highest colors are drawn last.
  map.addSource('pt', { type: 'geojson', data: state.ptGeo });
  map.addLayer({ id: 'pt', type: 'circle', source: 'pt', maxzoom: 14, layout: { 'circle-sort-key': ['get', 't'] },
    paint: { 'circle-color': tierColor, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 1.8, 8, 2.8, 11, 3.4, 14, 4.5],
             'circle-stroke-color': dark ? '#000' : '#fff', 'circle-stroke-opacity': 0.8,
             'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.3, 8, 0.8, 11, 1.2] } }, before);
  map.addLayer({ id: 'seg-case', type: 'line', source: 'seg', minzoom: 11, layout: round,
    paint: { 'line-color': dark ? '#000' : '#fff', 'line-opacity': 0.8,
             'line-width': ['interpolate', ['linear'], ['zoom'], 11, 9, 14, 12] } }, before);
  map.addLayer({ id: 'seg', type: 'line', source: 'seg', minzoom: 11, layout: { ...round, 'line-sort-key': ['get', 't'] },
    paint: { 'line-color': tierColor, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6.5, 14, 9] } }, before);
  map.addLayer({ id: 'quiet', type: 'circle', source: 'pt', filter: ['==', ['get', 'q'], 1], layout: { visibility: $('#showQuiet').checked ? 'visible' : 'none' },
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2.2, 8, 4.5, 10, 7, 14, 13], 'circle-color': 'rgba(0,0,0,0)',
             'circle-stroke-color': dark ? '#d9c2f0' : QUIET_COLOR,   // faint when the whole state is on screen, so the colors lead
             'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.45, 8, 1],
             'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.7, 8, 1.6, 10, 2.5] } });
  // the straight before the picked curve, one line per direction of travel, drawn the way it is driven
  map.addSource('tan', { type: 'geojson', data: tangentGeo() });
  map.addLayer({ id: 'tan-case', type: 'line', source: 'tan', layout: round,
    paint: { 'line-color': dark ? '#000' : '#fff', 'line-width': 7, 'line-opacity': 0.85 } });
  map.addLayer({ id: 'tan', type: 'line', source: 'tan', layout: round,
    paint: { 'line-color': ['match', ['get', 'k'], 0, DIR_COLOR[0], DIR_COLOR[1]], 'line-width': 3.5 } });
  DIR_COLOR.forEach((c, k) => { if (!map.hasImage('arrow' + k)) map.addImage('arrow' + k, arrowImage(c), { pixelRatio: 2 }); });
  map.addLayer({ id: 'tan-arrow', type: 'symbol', source: 'tan',
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 70, 'icon-image': ['match', ['get', 'k'], 0, 'arrow0', 'arrow1'],
              'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map' } });
  map.addLayer({ id: 'seg-sel', type: 'line', source: 'seg', filter: ['==', ['id'], state.sel ?? -1],
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': dark ? '#fff' : '#111', 'line-gap-width': ['interpolate', ['linear'], ['zoom'], 5, 2, 14, 9], 'line-width': 2.5 } });
  applyRest();
  if (state.crashGeo) addCrashLayer();
  if (state.signGeo) addSignLayer();
}
function applyRest() {
  ['pt', 'seg', 'seg-case'].forEach(id => { if (map.getLayer(id)) map.setFilter(id, restFilter()); });
}
function addCrashLayer() {
  if (map.getSource('crash')) return;
  map.addSource('crash', { type: 'geojson', data: state.crashGeo });
  map.addLayer({ id: 'crash', type: 'circle', source: 'crash', minzoom: CRASH_MINZOOM,
    layout: { visibility: $('#showCrashes').checked ? 'visible' : 'none' },
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2, 14, 4.5],
             'circle-color': BASEMAPS[state.basemap].dark ? '#fff' : '#222',  // one neutral color: the curve colors stay readable
             'circle-stroke-color': BASEMAPS[state.basemap].dark ? '#000' : '#fff', 'circle-stroke-width': 0.8 } });
}
// Trial layer: where a curve warning (arrow sign, arrow board, winding-road sign, yellow speed plate) was read from street photos.
function addSignLayer() {
  if (map.getSource('sign') || !map.getSource('seg')) return;
  map.addSource('sign', { type: 'geojson', data: state.signGeo });
  map.addLayer({ id: 'sign', type: 'circle', source: 'sign', minzoom: 11.5,
    layout: { visibility: $('#showSigns').checked ? 'visible' : 'none' },
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11.5, 2.5, 15, 5.5],
             'circle-color': ['match', ['get', 'k'], 3, '#ff9800', 2, '#fff3a0', '#ffd400'],
             'circle-stroke-color': '#222', 'circle-stroke-width': 1.2 } });
}
async function loadSigns() {
  const js = await getJSON(`data/signs.json?v=${S.build}`).catch(e => { console.error(e); return null; });
  if (!js) return;
  state.signs = new Map(js.i.map((i, j) => [i, { s: js.s[j], y: js.y[j], p: js.p[j], a: js.a[j] }]));
  state.signGeo = { type: 'FeatureCollection', features: js.px.map((x, j) => ({ type: 'Feature',
    properties: { k: js.pk[j], v: js.pv[j], f: js.pf[j], l: js.pl[j], m: js.pm[j] }, geometry: { type: 'Point', coordinates: [x / 1e5, js.py[j] / 1e5] } })) };
  if (styleReady) addSignLayer();
}
// A click on a sign dot: what it is, when it was photographed, and that it may not be there.
let signPop = null;
const monthOf = v => v ? new Date(Math.floor(v / 10000), Math.floor(v / 100) % 100 - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' }) : 'unknown date';
function signPopup(f) {
  const p = f.properties, c = f.geometry.coordinates;
  if (signPop) signPop.remove();
  signPop = new maplibregl.Popup({ maxWidth: '270px' }).setLngLat(c).setHTML(`<div class="sgpop"><b>${esc(S.signs.names[p.v])}</b>
    <div>Read from street photos by Mapillary. First photographed ${monthOf(p.f)}, last photographed ${monthOf(p.l)}.</div>
    <div class="warn">It may no longer be there, may be misread, and may be a few metres off.</div>
    ${p.m ? '' : '<div class="muted">Not matched to a direction of a checked curve.</div>'}
    <div><a href="https://www.mapillary.com/app/?lat=${c[1].toFixed(6)}&lng=${c[0].toFixed(6)}&z=18" target="_blank" rel="noopener">Photos here on Mapillary ↗</a>
      · <a data-signnote="1">About these dots</a></div></div>`).addTo(map);
  signPop.getElement().querySelector('[data-signnote]').addEventListener('click', () => openModal('#signNote'));
}
const signState = (i, k) => { const e = state.signs && state.signs.get(i); return e ? e.s[k] : 0; };
function signCell(i, k) {   // what the street photos say about a warning for direction k of curve i
  const e = state.signs && state.signs.get(i), c = e ? e.s[k] : 0;
  if (!c) return '<span class="muted">not checked</span>';
  const adv = e.a[k] ? ` · speed plate ${e.a[k].split(',').join('/')} mph` : '';
  const photo = e.p[k] ? `latest photo ${e.p[k]}` : '';
  const txt = c === 1 ? `<b>seen</b>${e.y[k] ? ', first in ' + e.y[k] : ''}${adv}`
    : c === 2 ? `winding-road sign only${e.y[k] ? ', first in ' + e.y[k] : ''}${adv}`
    : c === 3 ? `<b>none seen</b> (${photo})${adv}` : 'no street photos';
  return `<span class="sgn s${c}">${txt}</span>`;
}
// style.load can fire before or after the curve data arrives; whichever comes second adds the layers
let styleReady = false;
map.on('style.load', () => { styleReady = true; addLayers(); });

let basemapReq = 0;
async function setBasemap(key) {
  const id = ++basemapReq;
  let style;
  try { style = await basemapStyle(key); } catch (e) { $('#detail').textContent = `Could not load that basemap (${e.message}).`; return; }
  if (id !== basemapReq) return;
  state.basemap = key; lsSet('ctr.basemap', key); saveHash();
  document.querySelectorAll('#basemap .btn').forEach(b => b.classList.toggle('on', b.dataset.k === key));
  styleReady = false;
  map.setStyle(style, { diff: false });
}
$('#basemap').innerHTML = Object.entries(BASEMAPS).map(([k, b]) => `<button class="btn${k === state.basemap ? ' on' : ''}" data-k="${k}">${b.label}</button>`).join('');
document.querySelectorAll('#basemap .btn').forEach(b => b.addEventListener('click', () => setBasemap(b.dataset.k)));
if (BASEMAPS[state.basemap].imagery) map.once('load', () => setBasemap(state.basemap));

// ---------------- data ----------------
function decodeCurves(js) {
  const features = js.g.map((flat, i) => ({ type: 'Feature', id: i, properties: { t: js.t[i], q: js.q[i] },
    geometry: { type: 'LineString', coordinates: decode(flat) } }));
  state.ptGeo = { type: 'FeatureCollection', features: features.map(f => {
    const c = f.geometry.coordinates, m = Math.floor(c.length / 2);   // two-point curves: half-way between the ends
    const mid = c.length % 2 ? c[m] : [(c[m - 1][0] + c[m][0]) / 2, (c[m - 1][1] + c[m][1]) / 2];
    return { type: 'Feature', id: f.id, properties: f.properties, geometry: { type: 'Point', coordinates: mid } }; }) };
  return { type: 'FeatureCollection', features };
}
async function loadCrashes() {
  if (state.crashReq) return state.crashReq;
  state.crashReq = getJSON(`data/crashes.json?v=${S.build}`).then(js => {
    state.crashGeo = { type: 'FeatureCollection', features: js.x.map((x, i) => ({ type: 'Feature',
      properties: { k: js.k[i] }, geometry: { type: 'Point', coordinates: [x / 1e5, js.y[i] / 1e5] } })) };
    if (styleReady && map.getSource('seg')) addCrashLayer();
  }).catch(e => { state.crashReq = null; console.error(e); });
  return state.crashReq;
}
function maybeCrashes() { if (map.getZoom() >= CRASH_MINZOOM - 0.5 && $('#showCrashes').checked) loadCrashes(); }
map.on('zoomend', maybeCrashes);
$('#showCrashes').addEventListener('change', e => {
  if (map.getLayer('crash')) map.setLayoutProperty('crash', 'visibility', e.target.checked ? 'visible' : 'none');
  maybeCrashes();
});
$('#showQuiet').checked = HASH.qr !== '0';
$('#showQuiet').addEventListener('change', e => {
  if (map.getLayer('quiet')) map.setLayoutProperty('quiet', 'visibility', e.target.checked ? 'visible' : 'none');
  legend(); saveHash();
});
$('#showRest').checked = HASH.rest !== '0';
$('#showRest').addEventListener('change', () => { applyRest(); saveHash(); });
// The sign dots stay off until the reader has seen the notice about them once (remembered in this browser).
const SIGNS_OK = 'ctr.signs.ok';
function showSigns(on) {
  $('#showSigns').checked = on;
  if (map.getLayer('sign')) map.setLayoutProperty('sign', 'visibility', on ? 'visible' : 'none');
  if (!on && signPop) signPop.remove();
  legend(); saveHash();
}
if (S.signs) {
  $('#signRow').classList.remove('hide');
  $('#showSigns').checked = HASH.sn === '1' && lsGet(SIGNS_OK) === '1';
  $('#showSigns').addEventListener('change', e => {
    if (e.target.checked && lsGet(SIGNS_OK) !== '1') { e.target.checked = false; openModal('#signNote'); return; }
    showSigns(e.target.checked);
  });
  $('#snOk').addEventListener('click', () => { lsSet(SIGNS_OK, '1'); closeModals(); showSigns(true); });
}

// ---------------- the two directions of a curve ----------------
// details.json holds one entry per curve; fields with two values are [increasing postmile, decreasing postmile].
const lead = i => { const e = state.details.e[i]; return e[0] >= e[1] ? 0 : 1; };   // the higher direction
const headName = (i, k) => S.heads[state.details.hd[i][k]];
function gradeText(i, k) {
  const d = state.details, g = d.gr[i][k], note = S.gnotes[d.gn[i][k]];
  if (g === null) return 'unknown' + (note ? ` (${note})` : '');
  return Math.abs(g) < 0.5 ? 'flat' : `${Math.abs(g).toFixed(1)}% ${g < 0 ? 'downhill' : 'uphill'}`;
}
// The straights before the picked curve as map lines; each is stored far end first, so it reads the way it is driven.
function tangentGeo() {
  const i = state.sel, d = state.details, features = [];
  if (i !== null && d) d.tg[i].forEach((flat, k) => { if (flat.length >= 4) features.push({ type: 'Feature', properties: { k },
    geometry: { type: 'LineString', coordinates: decode(flat) } }); });
  return { type: 'FeatureCollection', features };
}
// Where a driver is just before the curve, and which way they look: up to 60 m back on the straight, else the curve's first metres.
function approachView(i, k) {
  const curve = state.segGeo.features[i].geometry.coordinates, flat = state.details.tg[i][k];
  const entry = k === 0 ? curve[0] : curve[curve.length - 1], into = k === 0 ? curve[1] : curve[curve.length - 2];
  if (flat.length >= 4) {
    const t = decode(flat);
    let j = t.length - 1, p = t[j], left = 60;
    while (j > 0 && left > 0) {
      const step = metres(t[j - 1], t[j]);
      if (step <= left) { p = t[j - 1]; left -= step; j--; }
      else { const u = left / step; p = [t[j][0] + (t[j - 1][0] - t[j][0]) * u, t[j][1] + (t[j - 1][1] - t[j][1]) * u]; left = 0; }
    }
    if (metres(p, entry) > 5) return { p, heading: bearing(p, entry) };
  }
  return { p: entry, heading: bearing(entry, into) };
}
// Crashes by year for one curve, stacked by direction. codes: one per counted crash, year index * 2 + direction.
function yearChart(i) {
  const d = state.details, codes = d.yc[i];
  if (!codes.length) return `<div class="yrs muted">No lane departure recorded here in ${S.years}.</div>`;
  const m = Array.from({ length: S.ny }, () => [0, 0]);
  codes.forEach(c => { m[c >> 1][c & 1]++; });
  const tot = m.map(r => r[0] + r[1]), W = 300, top = 12, base = 70, bw = W / S.ny, ymax = Math.max(...tot, 1);
  const y = v => base - v / ymax * (base - top);
  const bars = m.map((r, j) => {
    let h0 = 0;
    const segs = r.map((v, k) => { if (!v) return ''; const y1 = y(h0 + v), y0 = y(h0); h0 += v;
      return `<rect x="${j * bw + 3}" y="${y1}" width="${bw - 6}" height="${y0 - y1 - (k === 0 && r[1] ? 1 : 0)}" fill="${DIR_COLOR[k]}"/>`; }).join('');
    return `<g><title>${S.y0 + j}: ${tot[j]} (${headName(i, 0)} ${r[0]}, ${headName(i, 1)} ${r[1]})</title>${segs}` +
      `<rect x="${j * bw}" y="${top}" width="${bw}" height="${base - top}" fill="transparent"/>` +
      (tot[j] ? `<text x="${(j + .5) * bw}" y="${y(tot[j]) - 2}" class="v">${tot[j]}</text>` : '') +
      `<text x="${(j + .5) * bw}" y="${base + 11}">’${String(S.y0 + j).slice(2)}</text></g>`;
  }).join('');
  return `<div class="yrs"><div class="mh">Lane departures by year, ${S.years}</div>
    <svg viewBox="0 0 ${W} ${base + 14}" role="img" aria-label="Crashes by year">${bars}<line x1="0" x2="${W}" y1="${base + .5}" y2="${base + .5}" class="axis"/></svg>
    <div class="muted">${[0, 1].map(k => `<span class="dirsw" style="background:${DIR_COLOR[k]}"></span>${headName(i, k)}`).join(' &nbsp; ')}.
      With this few crashes, the years mostly show chance.</div></div>`;
}
// Everything about one curve: used by the map panel and by the Rankings detail box.
function curveHTML(i, k0) {   // k0: the direction the big number is about (a list's own direction); default the higher one
  const d = state.details, L = k0 ?? lead(i), t = tierOf(d.lo[i][L], d.hi[i][L]);
  const two = f => [0, 1].map(k => `<td>${f(k)}</td>`).join('');
  const tags = k => {
    const a = [];
    if (d.rk[i] !== null && d.rkd[i] === k) a.push(`<span class="tag t">highest expected #${fmtInt(d.rk[i])}</span>`);
    if (d.qd[i][k]) a.push(`<span class="tag q">quiet, but high on paper${d.rq[i] !== null && d.rqd[i] === k ? ' #' + fmtInt(d.rq[i]) : ''}</span>`);
    return a.join(' ') || '–';
  };
  const flagged = [0, 1].some(k => d.fl[i][k]);
  const sv = [0, 1].map(k => { const v = approachView(i, k);
    return `<a class="btn sv" href="${panoURL(v.p, v.heading)}" target="_blank" rel="noopener"><span class="dirsw" style="background:${DIR_COLOR[k]}"></span>${cap(headName(i, k))} ↗</a>`; }).join(' ');
  return `<h3>${d.r[i]} · ${esc(S.counties[d.c[i]])} County · postmile ${d.p[i]}</h3>
    <div>${chip(t)}</div>
    <div class="big">${fmtE(d.e[i][L])}</div>
    <div class="muted">lane departures expected in ten years, ${headName(i, L)}: ${fmtX(d.e[i][L] / S.avg)} the state average
      (likely between ${fmtX(d.lo[i][L] / S.avg)} and ${fmtX(d.hi[i][L] / S.avg)})</div>
    <div class="note">${cap(S.sharp[d.sh[i]])} curve, radius about ${fmtInt(d.rad[i])} m${d.ru[i] ? ' (uncertain: short arc)' : ''}, turns ${d.td[i]}°
      over ${fmtInt(d.ln[i])} m · ${fmtInt(d.a[i])} vehicles a day, both directions</div>
    <table class="dirs">
      <tr><th></th>${[0, 1].map(k => `<th><span class="dirsw" style="background:${DIR_COLOR[k]}"></span>${cap(headName(i, k))}</th>`).join('')}</tr>
      <tr><td>Driver sees</td>${two(k => d.sl[i][k] ? 'left curve' : 'right curve')}</tr>
      <tr><td>Straight before the curve</td>${two(k => d.tn[i][k] === null ? 'unknown' : fmtInt(d.tn[i][k]) + ' m')}</tr>
      <tr><td>Grade into the curve</td>${two(k => gradeText(i, k))}</tr>
      <tr><td>Recorded, ${S.years}</td>${two(k => d.n[i][k])}</tr>
      <tr><td>On paper (model alone)</td>${two(k => fmtE(d.mo[i][k]))}</tr>
      <tr class="est"><td>Best estimate, ten years</td>${two(k => `${fmtE(d.e[i][k])} <span class="rng">(${d.lo[i][k].toFixed(1)}–${d.hi[i][k].toFixed(1)})</span>`)}</tr>
      <tr><td>Chance of a crash, next ten years</td>${two(k => fmtP(d.pc[i][k]))}</tr>
      <tr><td>Color</td>${two(k => chip(tierOf(d.lo[i][k], d.hi[i][k])))}</tr>
      <tr><td>On a list</td>${two(tags)}</tr>
      ${S.signs ? `<tr><td>Curve warning in street photos <span class="muted">(trial)</span></td>${two(k => signCell(i, k))}</tr>` : ''}
      ${flagged ? `<tr><td>Kept off the lists</td>${two(k => S.flags[d.fl[i][k]] || '–')}</tr>` : ''}
    </table>
    <div class="muted note">Best estimate = what curves like this usually have, blended with this curve's own record in both
      directions. State average: ${S.avg.toFixed(2)} per direction in ten years.${d.u[i] ? ` ${d.u[i]} more lane departure${d.u[i] > 1 ? 's' : ''} here
      had no usable direction of travel and count${d.u[i] > 1 ? '' : 's'} for neither side.` : ''}</div>
    ${yearChart(i)}
    <div class="note">See the approach in Google Street View: ${sv}
      <div class="muted fineprint">Opens Google's nearest street-level photo just before the curve, looking the way that direction drives. It may be a few years old.</div></div>`;
}

// ---------------- overview in the map panel (no curve picked) ----------------
// Crashes per 100 million vehicles entering, by sharpness and by the length of the straight before the curve. All of
// California from the page's own numbers; a county from details.json. Counts: [sharpness][class] = [crashes, million vehicles].
const TAN_MIN = 10;   // fewer crashes than this in a bar: drawn pale
const tanClass = v => S.tan_edges.filter(e => v >= e).length;
function overviewCounts() {
  if (state.mcty === '') return S.state_tan;
  const d = state.details;
  if (!d) return null;
  const m = S.sharp.map(() => S.tan_labels.map(() => [0, 0]));
  d.c.forEach((c, i) => { if (c === +state.mcty) [0, 1].forEach(k => { const v = d.tn[i][k]; if (v === null) return;
    const cell = m[d.sh[i]][tanClass(v)]; cell[0] += d.n[i][k]; cell[1] += d.ev[i]; }); });
  return m;
}
function renderOverview() {
  const el = $('#overview'); if (!el) return;
  const counts = overviewCounts(), W = 110, top = 12, base = 62, bw = W / S.tan_labels.length;
  if (!counts) { el.querySelector('.minis').innerHTML = 'Loading…'; return; }
  const rate = c => c[1] > 0 ? c[0] / c[1] * 100 : 0;
  const ymax = Math.max(...counts.flat().map(c => c[0] >= TAN_MIN ? rate(c) : 0), 1);   // one scale for the three charts
  const y = v => base - Math.min(v, ymax) / ymax * (base - top);
  el.querySelector('.minis').innerHTML = S.sharp.map((name, s) => {
    const n = counts[s].reduce((a, c) => a + c[0], 0);
    const bars = counts[s].map((c, k) => {
      const v = rate(c), thin = c[0] < TAN_MIN;
      return `<g><title>${cap(name)} curves after a straight of ${S.tan_labels[k]}: ${fmtInt(c[0])} crashes for ${c[1].toFixed(0)} million vehicles entering${c[1] > 0 ? ` = ${v.toFixed(1)} per 100 million` : ''}</title>` +
        (c[1] > 0 ? `<rect x="${k * bw + 2}" y="${y(v)}" width="${bw - 4}" height="${base - y(v)}" rx="2" fill="#44546a" fill-opacity="${thin ? .25 : 1}"/>` +
          `<text x="${(k + .5) * bw}" y="${y(v) - 2}" class="v">${thin ? '' : v >= 10 ? v.toFixed(0) : v.toFixed(1)}</text>` : '') +
        `<rect x="${k * bw}" y="${top}" width="${bw}" height="${base - top}" fill="transparent"/></g>`;
    }).join('');
    return `<div class="mini"><div class="mh">${cap(name)}</div><div class="muted">${fmtInt(n)} crashes</div>
      <svg viewBox="0 0 ${W} ${base + 12}" role="img" aria-label="${name} curves: crash rate by length of the straight before">${bars}
        <line x1="0" x2="${W}" y1="${base + .5}" y2="${base + .5}" class="axis"/>
        <text x="${bw / 2}" y="${base + 10}">&lt;100</text><text x="${W - bw / 2}" y="${base + 10}">800+</text></svg></div>`;
  }).join('');
  const all = counts.flat().reduce((a, c) => a + c[0], 0);
  el.querySelector('.tot').innerHTML = `${fmtInt(all)} lane departures, ${S.years} (directions whose straight is known)`;
}
function overviewHTML() {
  const opts = S.counties.map((n, i) => `<option value="${i}"${String(i) === state.mcty ? ' selected' : ''}>${esc(n)} County</option>`).join('');
  return `<div id="overview"><div class="oh">Does a long straight before the curve matter?</div><div>Curves by sharpness in <select id="mCounty" aria-label="Area">
      <option value="">all of California</option>${opts}</select></div>
    <div class="muted tot"></div><div class="minis"></div>
    <div class="muted">Lane departures per 100 million vehicles entering the curve, on one scale. Bars, left to right: straight
      before the curve ${S.tan_labels.join(', ')}. Pale: fewer than ${TAN_MIN} crashes.</div>
    <div class="muted" style="margin-top:4px">Plain rates across different curves. The same curve driven from its two sides
      gives ${S.sc} times as many from the long side: <a class="linkish" data-how="1">How it works</a>.</div></div>`;
}

// ---------------- legend and detail ----------------
function legend() {
  $('#legend').innerHTML = `<div class="legcap">Lane departures expected in ten years in the curve's higher direction, as a multiple of the state average, at least:</div>` +
    S.tiers.slice().reverse().map(t => `<div class="leg"><span class="sw" style="background:${t.color}"></span>${t.label}<span class="mi">${fmtInt(t.n)} curves</span></div>`).join('') +
    ($('#showQuiet').checked ? `<div class="leg" style="margin-top:4px"><span class="sw ring"></span>Quiet, but high on paper<span class="mi">${fmtInt(S.quiet_n)} curves</span></div>
      <div class="legcap">Ringed: high on paper, no crash on record. Grey is not the same as safe.</div>` : '') +
    (S.signs && $('#showSigns').checked ? `<div class="leg" style="margin-top:4px"><span class="sw sign"></span>Warning sign read from street photos<span class="mi">${fmtInt(S.signs.points)} dots</span></div>
      <div class="legcap">Trial. A dot may be gone, misread or out of date; no dot is not "no sign". <a class="linkish" id="legSign">Read this first</a></div>
      <div class="legcap">Signs © <a class="linkish" href="https://www.mapillary.com" target="_blank" rel="noopener">Mapillary</a>
      <a class="mly" href="https://www.mapillary.com" target="_blank" rel="noopener"><img src="${S.signs.logo}" alt="Mapillary" width="96" height="32"></a></div>` : '');
  const ls = $('#legSign'); if (ls) ls.addEventListener('click', () => openModal('#signNote'));
}
function select(i, fly) {
  state.sel = i;
  if (map.getLayer('seg-sel')) map.setFilter('seg-sel', ['==', ['id'], i ?? -1]);
  if (map.getSource('tan')) map.getSource('tan').setData(tangentGeo());
  saveHash();
  renderDetail();
  if (fly === true && i !== null && state.segGeo) {
    const c = state.segGeo.features[i].geometry.coordinates, b = new maplibregl.LngLatBounds(c[0], c[0]);
    c.forEach(p => b.extend(p));
    // show the last 500 m of each straight too, not all of a straight that runs for kilometres
    tangentGeo().features.forEach(f => { const t = f.geometry.coordinates; let left = 500;
      for (let j = t.length - 1; j >= 0 && left > 0; j--) { b.extend(t[j]); if (j > 0) left -= metres(t[j - 1], t[j]); } });
    map.fitBounds(b, { padding: isPhone() ? { top: 40, bottom: window.innerHeight * 0.45, left: 30, right: 30 } : { top: 80, bottom: 80, left: 400, right: 80 }, maxZoom: 16 });
  }
}
function wireHow(root) {
  // data-how="about" opens the sheet at the statement of what this analysis is and is not; any other value, at the top
  root.querySelectorAll('[data-how]').forEach(a => a.addEventListener('click', ev => {
    ev.preventDefault(); openModal('#how');
    const card = $('#how .card'), at = a.dataset.how === 'about' ? $('#about') : null;
    card.scrollTop = at ? at.offsetTop - 12 : 0;
  }));
}
function renderDetail() {
  const i = state.sel, d = state.details;
  if (i === null) {
    $('#detail').innerHTML = 'Tap a curve to see its numbers.' + overviewHTML();
    $('#mCounty').addEventListener('change', e => { state.mcty = e.target.value; saveHash(); renderOverview(); });
    wireHow($('#detail'));
    renderOverview();
    return;
  }
  if (!d) { $('#detail').innerHTML = 'Loading…'; return; }
  $('#detail').innerHTML = curveHTML(i);
}
map.on('click', e => {
  if (!map.getLayer('pt')) return;
  if (map.getLayer('sign') && $('#showSigns').checked) {   // a sign dot under the finger wins over the curve beneath it
    const q = isPhone() ? 10 : 5, sf = map.queryRenderedFeatures([[e.point.x - q, e.point.y - q], [e.point.x + q, e.point.y + q]], { layers: ['sign'] });
    if (sf.length) { signPopup(sf[0]); return; }
  }
  const r = isPhone() ? 12 : 6, layers = ['pt', 'seg'].concat($('#showQuiet').checked ? ['quiet'] : []).filter(id => map.getLayer(id));
  const f = map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers });
  // several curves under the finger: take the one nearest to it
  let best = null;
  for (const id of new Set(f.map(x => x.id))) {
    const q = nearestOnLine(state.segGeo.features[id].geometry.coordinates, [e.lngLat.lng, e.lngLat.lat]);
    if (!best || q.d < best.d) best = { id, d: q.d };
  }
  select(best ? best.id : null, 'click');
  if (best && isPhone()) $('#panel').classList.remove('full');
});
['pt', 'seg', 'quiet', 'sign'].forEach(id => {
  map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
});

// ---------------- Street View figure ----------------
// Drag the yellow figure from the map's corner and drop it: Google Maps opens a new tab at the nearest street-level photo.
// A drop within SNAP_PX of a curve on the map lands on that road, looking along it; anywhere else opens at the drop point.
const SNAP_PX = 24;
const PEG_SVG = `<svg viewBox="0 0 20 32" aria-hidden="true"><g fill="#f6b900" stroke="#8a6500" stroke-width="1.2" stroke-linejoin="round">
  <circle cx="10" cy="5.5" r="4.3"/><path d="M4.5 12.5a3 3 0 0 1 3-3h5a3 3 0 0 1 3 3V20h-2.2v10.5H6.7V20H4.5z"/></g></svg>`;
class PegControl {
  onAdd() {
    const box = document.createElement('div');
    box.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    box.innerHTML = `<button type="button" id="peg" title="Drag onto a road to see it in Google Street View" aria-label="Street View: drag onto a road">${PEG_SVG}</button>`;
    return box;
  }
  onRemove() {}
}
map.addControl(new PegControl(), 'top-right');
document.body.insertAdjacentHTML('beforeend',
  `<div id="pegGhost">${PEG_SVG}</div><div id="pegDot"></div><div id="pegHint"></div><div id="pegTip"></div>`);

function pegSnap(pt) {   // pt: pixel on the map; the nearest curve spot within SNAP_PX, or null
  if (!map.getLayer('pt')) return null;
  const f = map.queryRenderedFeatures([[pt.x - SNAP_PX, pt.y - SNAP_PX], [pt.x + SNAP_PX, pt.y + SNAP_PX]], { layers: ['pt', 'seg'].filter(id => map.getLayer(id)) });
  const ll = map.unproject(pt), near = [ll.lng, ll.lat];
  let best = null;
  for (const id of new Set(f.map(x => x.id))) {
    const r = nearestOnLine(state.segGeo.features[id].geometry.coordinates, near);
    if (!best || r.d < best.d) best = r;
  }
  if (!best) return null;
  const q = map.project(best.p);
  return Math.hypot(q.x - pt.x, q.y - pt.y) <= SNAP_PX ? best : null;
}
function pegTip(html, x, y) {   // small bubble at a screen point; closes on the next click elsewhere
  const t = $('#pegTip');
  t.innerHTML = html;
  t.style.left = Math.max(8, Math.min(x, window.innerWidth - 228)) + 'px';
  t.style.top = Math.max(8, y) + 'px';
  t.classList.add('on');
}
document.addEventListener('pointerdown', e => { if (!e.target.closest('#pegTip, #peg')) $('#pegTip').classList.remove('on'); });

function pegHowTo() {
  const b = $('#peg').getBoundingClientRect();
  pegTip('Drag me onto a road to see it in Google Street View.', b.left - 224, b.bottom + 6);
}
const peg = { on: false };
function pegMove(e) {
  if (!peg.on) return;
  if (!peg.moved && Math.hypot(e.clientX - peg.x0, e.clientY - peg.y0) < 4) return;
  peg.moved = true;
  document.body.classList.add('pegdrag');
  $('#pegTip').classList.remove('on');
  const x = e.clientX, y = e.clientY - (e.pointerType === 'touch' ? 44 : 0);   // on phones the drop spot sits above the finger
  $('#pegGhost').style.transform = `translate(${x}px, ${y}px)`;
  const el = document.elementFromPoint(x, y), r = map.getContainer().getBoundingClientRect();
  const pt = new maplibregl.Point(x - r.left, y - r.top);
  if (!el || !map.getCanvasContainer().contains(el)) peg.at = null;   // over the panel, a control or off the map
  else { const ll = map.unproject(pt); peg.at = pegSnap(pt) || { p: [ll.lng, ll.lat], heading: null, free: true }; }
  const dot = $('#pegDot');
  dot.classList.toggle('on', !!peg.at && !peg.at.free);
  if (peg.at && !peg.at.free) { const q = map.project(peg.at.p); dot.style.transform = `translate(${r.left + q.x}px, ${r.top + q.y}px)`; }
  document.body.classList.toggle('pegout', !peg.at);
  $('#pegHint').textContent = !peg.at ? 'Release here to cancel' : peg.at.free ? 'Drop on a curve to land on the road · Esc to cancel'
    : 'Release to open Google Street View · Esc to cancel';
}
function pegEnd(e, drop) {
  if (!peg.on) return;
  peg.on = false;
  document.body.classList.remove('pegdrag', 'pegout');
  $('#pegDot').classList.remove('on');
  if (!peg.moved) { if (drop) pegHowTo(); return; }
  if (!drop || !peg.at) return;
  const url = panoURL(peg.at.p, peg.at.heading), w = window.open(url, '_blank');
  if (w) { w.opener = null; return; }
  // the browser blocked the new tab (e.g. a very long drag): offer the link where the figure was dropped
  pegTip(`<a href="${url}" target="_blank" rel="noopener">Open Google Street View here ↗</a>`, e.clientX - 100, e.clientY + 8);
}
const pegBtn = $('#peg');
pegBtn.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  e.preventDefault();
  pegBtn.setPointerCapture(e.pointerId);
  Object.assign(peg, { on: true, moved: false, x0: e.clientX, y0: e.clientY, at: null });
});
pegBtn.addEventListener('pointermove', pegMove);
pegBtn.addEventListener('pointerup', e => pegEnd(e, true));
pegBtn.addEventListener('pointercancel', e => pegEnd(e, false));
pegBtn.addEventListener('lostpointercapture', e => pegEnd(e, false));
pegBtn.addEventListener('click', e => { if (e.detail === 0) pegHowTo(); });   // keyboard press: explain how it works
document.addEventListener('keydown', e => { if (e.key === 'Escape' && peg.on) { peg.at = null; pegEnd(e, false); } });

// ---------------- rankings page ----------------
// Two lists, one row per curve under the listed direction of travel (ctr/rank.py). # is the statewide rank and stays
// fixed under filters. "Highest expected" is ordered by the best estimate; "Quiet, but high on paper" holds the directions
// in the model's highest tenth with no crash on record, ordered the same way.
const PAGE = 100;
const R = { unit: HASH.u === 'quiet' ? 'quiet' : 'top', county: HASH.cty ?? '', q: HASH.q || '',
            sharp: ['0', '1', '2'].includes(HASH.sh) ? HASH.sh : '', tan: S.tan_labels[HASH.tn] ? HASH.tn : '',
            sign: S.signs && S.signs.labels[HASH.sg] ? HASH.sg : '',
            sort: { k: 'rank', dir: 1 }, shown: PAGE, rows: null };
function buildRows() {
  const d = state.details, top = [], quiet = [];
  const row = (i, k, rank, both) => ({ i, k, rank, both, name: d.r[i], c: d.c[i], county: S.counties[d.c[i]], pm: d.p[i], head: S.heads[d.hd[i][k]],
    e: d.e[i][k], lo: d.lo[i][k], hi: d.hi[i][k], n: d.n[i][k], mo: d.mo[i][k], pc: d.pc[i][k], tan: d.tn[i][k], sh: d.sh[i], rad: d.rad[i],
    a: d.a[i], eo: d.e[i][1 - k], no: d.n[i][1 - k], t: tierOf(d.lo[i][k], d.hi[i][k]), sg: signState(i, k) });
  d.r.forEach((_, i) => {
    if (d.rk[i] !== null) top.push(row(i, d.rkd[i], d.rk[i], d.ob[i]));
    if (d.rq[i] !== null) quiet.push(row(i, d.rqd[i], d.rq[i], d.oq[i]));
  });
  R.rows = { top, quiet };
  R.byCurve = { top: new Map(top.map(r => [r.i, r])), quiet: new Map(quiet.map(r => [r.i, r])) };
}
const norm = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
function nameMatch(name, q) {   // "99" finds SR-99 only, not SR-299; "us395" finds US-395
  const n = norm(q);
  return !n || (/^\d+[A-Z]?$/.test(n) ? name.split('-')[1] === n : norm(name) === n);
}
function rankList() {
  return R.rows[R.unit].filter(r => nameMatch(r.name, R.q) && (R.county === '' || r.c === +R.county) &&
    (R.sharp === '' || r.sh === +R.sharp) && (R.tan === '' || (r.tan !== null && tanClass(r.tan) === +R.tan)) &&
    (R.sign === '' || r.sg === +R.sign));
}
const COLS = [
  { k: 'rank', t: '#', num: 1, get: r => r.rank, show: r => fmtInt(r.rank) },
  { k: 'name', t: 'Highway', get: r => r.name, show: r => `<span class="sw" style="background:${S.tiers[r.t].color}"></span>${r.name}` },
  { k: 'where', t: 'Where', get: r => r.county + r.pm.padStart(8, '0'), show: r => `${esc(r.county)} <span class="muted">${r.pm}</span>` },
  { k: 'head', t: 'Direction', get: r => r.head, show: r => `${r.head}${r.both ? ' <span title="The other direction would be listed too">⇄</span>' : ''}` },
  { k: 'e', t: 'Expected, 10 yr', num: 1, get: r => r.e, show: r => `<b>${fmtE(r.e)}</b>` },
  { k: 'lo', t: 'Likely range', num: 1, wide: 1, get: r => r.lo, show: r => `${r.lo.toFixed(1)}–${r.hi.toFixed(1)}` },
  { k: 'n', t: 'Recorded', num: 1, get: r => r.n, show: r => r.n },
  { k: 'mo', t: 'On paper', num: 1, wide: 1, get: r => r.mo, show: r => fmtE(r.mo) },
  { k: 'pc', t: 'Chance, next 10 yr', num: 1, get: r => r.pc, show: r => fmtP(r.pc) },
  { k: 'tan', t: 'Straight before', num: 1, wide: 1, get: r => r.tan ?? -1, show: r => r.tan === null ? '' : fmtInt(r.tan) + ' m' },
  { k: 'rad', t: 'Curve', num: 1, wide: 1, get: r => r.rad, show: r => `${S.sharp[r.sh]} <span class="muted">${fmtInt(r.rad)} m</span>` },
  { k: 'sg', t: 'Warning sign (trial)', wide: 1, signs: 1, get: r => r.sg || 9, show: r => `<span style="white-space:nowrap">${r.sg ? S.signs.labels[r.sg] : '<span class="muted">not checked</span>'}</span>` },
  { k: 'a', t: 'Vehicles/day', num: 1, wide: 2, get: r => r.a, show: r => fmtInt(r.a) },
  { k: 'eo', t: 'Other direction', num: 1, wide: 2, get: r => r.eo, show: r => `${fmtE(r.eo)} <span class="muted">(${r.no} recorded)</span>` },
].filter(c => !c.signs || S.signs);
const curRow = () => state.sel === null || !R.byCurve ? null : R.byCurve[R.unit].get(state.sel) || null;
// The page head stays on screen and its height changes when the filters wrap onto a second row; the table's column
// titles and the detail box stick just under it, wherever that is.
function headHeight() { document.documentElement.style.setProperty('--rhead', $('#rHead').offsetHeight + 'px'); }
function renderRank() {
  headHeight();
  if (!R.rows) { $('#rLead').textContent = 'Loading…'; return; }
  document.querySelectorAll('#rUnit .btn').forEach(b => b.classList.toggle('on', b.dataset.u === R.unit));
  $('#rSearch').value = R.q; $('#rCounty').value = R.county; $('#rSharp').value = R.sharp; $('#rTan').value = R.tan; $('#rSign').value = R.sign;
  const all = R.rows[R.unit].length;
  $('#rLead').innerHTML = R.unit === 'top'
    ? `<h2>Highest expected</h2><div class="muted">All ${fmtInt(all)} curves on rural two-lane state highways, ordered by the lane departures
       expected over ten years in one direction of travel: what curves like it usually have, blended with its own record (${S.years}).
       These are places with a record and a reason. ⇄ = the other direction would be among the first ${S.list_n} too.
       <a class="linkish" data-how="1">How the numbers are made</a></div>`
    : `<h2>Quiet, but high on paper</h2><div class="muted">${fmtInt(all)} curves with a direction that is in the highest tenth on paper
       (shape, traffic, grade, straight before the curve) yet recorded <b>no</b> lane departure in ${S.years}. Checked on held-out years: of
       ${S.bt.n} such directions picked with ${S.bt.first} data, <b>${S.bt.crash}</b> had a crash in ${S.bt.second} (the method had said ${S.bt.said});
       other clean-record directions: ${S.bt.other}. Places to look at, not places known to need treatment.
       <a class="linkish" data-how="1">How the numbers are made</a></div>`;
  wireHow($('#rLead'));
  const list = rankList();
  renderScatter(list);
  renderRankDetail(list);
  renderTable(list);
  saveHash();
}
// scatter: what the curve looks like on paper against the estimate after its own record, on fixed axes so a filtered
// view stays comparable with the whole list. Dots go on a canvas (there are over 20,000); axes and labels on an SVG above it.
let scatterPts = [];
function renderScatter(list) {
  const box = $('#rScatter'), W = Math.max(300, box.clientWidth || 800), H = isPhone() ? 260 : 340, m = { l: 48, r: 12, t: 10, b: 38 };
  const rows = R.rows[R.unit], FLOOR = 0.02;
  const lx0 = Math.log10(FLOOR), lx1 = Math.log10(Math.max(...rows.map(r => r.mo), 20)), ly0 = Math.log10(FLOOR), ly1 = Math.log10(Math.max(...rows.map(r => r.e), 20));
  const X = v => m.l + (Math.log10(Math.max(v, FLOOR)) - lx0) / (lx1 - lx0) * (W - m.l - m.r);
  const Y = v => H - m.b - (Math.log10(Math.max(v, FLOOR)) - ly0) / (ly1 - ly0) * (H - m.t - m.b);
  const dpr = window.devicePixelRatio || 1, cv = document.createElement('canvas');
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  const on = new Set(list.map(r => r.i)), filtered = list.length < rows.length, rad = rows.length > 5000 ? 2 : 3;
  const dot = (r, fill, alpha) => { ctx.globalAlpha = alpha; ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(X(r.mo), Y(r.e), rad, 0, 6.2832); ctx.fill(); };
  if (filtered) for (const r of rows) if (!on.has(r.i)) dot(r, '#bbb', .25);
  const drawn = list.slice().sort((a, b) => a.t - b.t || b.rank - a.rank);   // highest colors and top ranks drawn last, on top
  for (const r of drawn) dot(r, S.tiers[r.t].color, .85);
  scatterPts = list.map(r => [X(r.mo), Y(r.e), r.i]);
  let g = '';
  for (const t of [0.1, 1, 10, 100]) {
    if (Math.log10(t) <= lx1) g += `<line x1="${X(t)}" x2="${X(t)}" y1="${m.t}" y2="${H - m.b}" stroke="#eee"/><text x="${X(t)}" y="${H - m.b + 14}" font-size="11" text-anchor="middle" fill="#666">${t}</text>`;
    if (Math.log10(t) <= ly1) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="#eee"/><text x="${m.l - 6}" y="${Y(t) + 4}" font-size="11" text-anchor="end" fill="#666">${t}</text>`;
  }
  const hi = Math.min(10 ** lx1, 10 ** ly1);
  g += `<line x1="${X(FLOOR)}" y1="${Y(FLOOR)}" x2="${X(hi)}" y2="${Y(hi)}" stroke="#999" stroke-dasharray="4 3"/>`;
  g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(S.avg)}" y2="${Y(S.avg)}" stroke="#999" stroke-dasharray="1 3"/>`;
  const narrow = W < 560;
  g += `<text x="${(m.l + W - m.r) / 2}" y="${H - 6}" font-size="12" text-anchor="middle" fill="#333">on paper: what curves like it usually have, ten years (log) →</text>`;
  g += `<text transform="translate(12 ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="12" text-anchor="middle" fill="#333">${narrow ? 'best estimate' : 'best estimate, ten years (log)'} →</text>`;
  // labels go on top of the dots with a white halo; each takes the first free spot (right, left, above, below) or is dropped
  const placed = [], LH = 14, mctx = document.createElement('canvas').getContext('2d');
  mctx.font = `11px ${getComputedStyle(document.body).fontFamily}`;
  const free = b => b.x0 >= m.l && b.x1 <= W - m.r && b.y0 >= 0 && b.y1 <= H - m.b &&
    !placed.some(p => b.x0 < p.x1 && b.x1 > p.x0 && b.y0 < p.y1 && b.y1 > p.y0);
  const put = (text, x, y, o, force) => {
    const w = mctx.measureText(text).width + 6;   // + the white halo
    for (const [ax, bx, by] of [['start', x + o, y + 4], ['end', x - o, y + 4], ['middle', x, y - o - 2], ['middle', x, y + o + 11]]) {
      const x0 = ax === 'start' ? bx : ax === 'end' ? bx - w : bx - w / 2, b = { x0, x1: x0 + w, y0: by - LH + 3, y1: by + 3 };
      // a forced label (the picked curve) may sit on other labels, but stays inside the plot when it can
      if (free(b) || (force && b.x0 >= m.l && b.x1 <= W - m.r && b.y0 >= 0)) { placed.push(b); g += `<text class="lab" x="${bx}" y="${by}" text-anchor="${ax}">${esc(text)}</text>`; return; }
    }
  };
  const label = r => `${r.name} ${S.codes[r.c]}`;
  const s = curRow();
  if (s) put(`${label(s)} ${s.pm}`, X(s.mo), Y(s.e), rad + 5, true);
  const fixed = (text, x, y) => { const w = mctx.measureText(text).width + 6;   // right-aligned notes on the two guide lines
    placed.push({ x0: x - w, x1: x, y0: y - LH + 3, y1: y + 3 }); g += `<text class="lab" x="${x}" y="${y}" text-anchor="end">${text}</text>`; };
  fixed('record matches paper', X(hi) - 8, Y(hi) + 22);
  fixed('state average', W - m.r - 2, Y(S.avg) - 4);
  const seen = new Set(s ? [label(s)] : []);   // one label per highway and county, or one road piles up
  list.slice().sort((a, b) => a.rank - b.rank).filter(r => !seen.has(label(r)) && seen.add(label(r))).slice(0, narrow ? 6 : 12)
    .forEach(r => put(label(r), X(r.mo), Y(r.e), rad + 3));
  if (s) g += `<circle cx="${X(s.mo)}" cy="${Y(s.e)}" r="${rad + 4}" fill="none" stroke="#000" stroke-width="2"/>`;
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${g}</svg>`;
  box.prepend(cv);
  box.querySelector('svg').addEventListener('click', ev => {
    const b = box.getBoundingClientRect(), x = ev.clientX - b.left, y = ev.clientY - b.top;
    let best = null, bd = 100;   // within 10 px
    for (const p of scatterPts) { const dd = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (dd < bd) { bd = dd; best = p[2]; } }
    if (best !== null) pickRank(best);
  });
  $('#rScatterNote').innerHTML = `Each dot is a curve in its listed direction, colored as on the map. Across: what curves like it usually have
    (the model alone). Up: the estimate after the curve's own record is added. Above the dashed diagonal the record is worse than the
    paper; below it, better. ${R.unit === 'quiet' ? 'Every curve on this list has a clean record, so all sit below the diagonal: the estimate is roughly half of the number on paper. ' : ''}Click a dot for details.`;
}
function renderRankDetail(list) {
  const el = $('#rDetail'), r = curRow();
  if (!r) {
    const top = list.slice().sort((a, b) => a.rank - b.rank).slice(0, 5), all = R.rows[R.unit].length;
    el.innerHTML = `<h3>Top ${top.length}${list.length < all ? ' in this view' : ''}</h3>` + (top.length
      ? `<ol>${top.map(r => `<li><a data-i="${r.i}">${r.name} · ${esc(r.county)}</a> <span class="muted">${r.pm}, ${r.head}</span> <b>${fmtE(r.e)}</b></li>`).join('')}</ol>`
      : '<div class="muted">Nothing matches.</div>') +
      `<div class="muted">Lane departures expected in ten years in the listed direction (state average ${S.avg.toFixed(2)}). Click a row or a dot for details.</div>`;
    el.querySelectorAll('a[data-i]').forEach(a => a.addEventListener('click', () => pickRank(+a.dataset.i)));
    return;
  }
  el.innerHTML = `<div class="muted"><b>#${fmtInt(r.rank)}</b> of ${fmtInt(R.rows[R.unit].length)} on this list, ${r.head}</div>${curveHTML(r.i, r.k)}
    <div style="margin-top:10px"><button class="btn" id="rOnMap">Show on the map</button> <a id="rClear">back to the list</a></div>`;
  $('#rOnMap').addEventListener('click', () => { setView('map'); select(r.i, true); });
  $('#rClear').addEventListener('click', () => pickRank(null));
}
function renderTable(list) {
  const col = COLS.find(c => c.k === R.sort.k) || COLS[0];
  const sorted = list.slice().sort((a, b) => { const va = col.get(a), vb = col.get(b); return (va < vb ? -1 : va > vb ? 1 : 0) * R.sort.dir || a.rank - b.rank; });
  const shown = sorted.slice(0, R.shown), sel = state.sel;
  const cls = c => [c.num ? 'num' : '', c.wide ? 'wide' : '', c.wide === 2 ? 'wider' : ''].join(' ');
  const head = COLS.map(c => `<th data-k="${c.k}" class="${cls(c)}${c.k === col.k ? ' sorted' : ''}">${c.t}${c.k === col.k ? (R.sort.dir < 0 ? ' ▼' : ' ▲') : ''}</th>`).join('');
  const body = shown.map(r => `<tr class="row${r.i === sel ? ' cur' : ''}" data-i="${r.i}">${COLS.map(c => `<td class="${cls(c)}">${c.show(r)}</td>`).join('')}</tr>`).join('');
  $('#rTable').innerHTML = `<table><tr>${head}</tr>${body}</table>` + (list.length ? '' : '<div class="muted">Nothing matches.</div>');
  $('#rTable').querySelectorAll('th').forEach(th => th.addEventListener('click', () => {
    const c = COLS.find(c => c.k === th.dataset.k);
    R.sort = R.sort.k === c.k ? { k: c.k, dir: -R.sort.dir } : { k: c.k, dir: c.k === 'rank' || !c.num ? 1 : -1 };
    renderTable(rankList());
  }));
  $('#rTable').querySelectorAll('tr.row').forEach(tr => tr.addEventListener('click', () => pickRank(+tr.dataset.i)));
  const rest = sorted.length - shown.length;
  $('#rMore').classList.toggle('hide', rest <= 0);
  $('#rMore').textContent = `Show ${Math.min(PAGE, rest)} more (${fmtInt(rest)} left)`;
}
function pickRank(i) {
  select(i, false);
  renderRank();
  if (i !== null && window.matchMedia('(max-width: 900px)').matches) $('#rDetail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function setView(v) {
  state.view = v;
  document.body.classList.toggle('rank', v === 'rank');
  document.body.classList.toggle('find', v === 'find');
  if (v === 'rank') renderRank(); else { saveHash(); if (v === 'map') renderDetail(); }
  if (v === 'find') $('#findView').scrollTop = 0;
}
document.querySelectorAll('[data-goto]').forEach(a => a.addEventListener('click', () => setView(a.dataset.goto)));
document.querySelectorAll('#tabs [data-v], #rTabs [data-v], #fTabs [data-v]').forEach(b => b.addEventListener('click', () => setView(b.dataset.v)));
document.querySelectorAll('#rUnit .btn').forEach(b => b.addEventListener('click', () => { R.unit = b.dataset.u; R.shown = PAGE; R.sort = { k: 'rank', dir: 1 }; renderRank(); }));
$('#rCounty').innerHTML = '<option value="">All counties</option>' +
  S.counties.map((n, i) => [n, i]).sort().map(([n, i]) => `<option value="${i}">${esc(n)}</option>`).join('');
$('#rTan').innerHTML = '<option value="">any</option>' + S.tan_labels.map((t, i) => `<option value="${i}">${t}</option>`).join('');
$('#rCounty').addEventListener('change', e => { R.county = e.target.value; R.shown = PAGE; renderRank(); });
$('#rSharp').addEventListener('change', e => { R.sharp = e.target.value; R.shown = PAGE; renderRank(); });
$('#rTan').addEventListener('change', e => { R.tan = e.target.value; R.shown = PAGE; renderRank(); });
if (S.signs) {
  $('#rSignWrap').classList.remove('hide');
  $('#rSign').innerHTML = '<option value="">any</option>' + S.signs.labels.map((t, i) => [t, i]).slice(1).concat([[S.signs.labels[0], 0]])
    .map(([t, i]) => `<option value="${i}">${t}</option>`).join('');
  $('#rSign').addEventListener('change', e => { R.sign = e.target.value; R.shown = PAGE; renderRank(); });
}
$('#rSearch').addEventListener('input', e => { R.q = e.target.value.trim(); R.shown = PAGE; renderRank(); });
$('#rMore').addEventListener('click', () => { R.shown += PAGE; renderTable(rankList()); });
window.addEventListener('resize', () => { if (state.view === 'rank') headHeight(); if (state.view === 'rank' && R.rows) renderScatter(rankList()); });

// ---------------- modals ----------------
function openModal(id) {
  document.querySelectorAll('.modal').forEach(m => m.classList.toggle('on', '#' + m.id === id));
}
function closeModals() {
  document.querySelectorAll('.modal.on').forEach(m => m.classList.remove('on')); lsSet(WELCOMED, '1');
}
wireHow(document);
document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', ev => { if (ev.target === m) closeModals(); }));
document.querySelectorAll('.modal .x').forEach(b => b.addEventListener('click', closeModals));
$('#wGo').addEventListener('click', closeModals);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModals(); });
$('#grab').addEventListener('click', () => $('#panel').classList.toggle('full'));
const WELCOMED = 'ctr.welcomed';
if (lsGet(WELCOMED) !== '1' && HASH.intro !== '0') openModal('#welcome');
else if (S.signs && HASH.sn === '1' && lsGet(SIGNS_OK) !== '1') openModal('#signNote');   // a shared link with the dots on: notice first

// ---------------- start ----------------
legend();
(async () => {
  try {
    state.segGeo = decodeCurves(await getJSON(`data/curves.json?v=${S.build}`));
  } catch (e) { $('#detail').textContent = `Could not load the map data (${e.message}).`; return; }
  if (styleReady) addLayers();
  renderDetail();
  maybeCrashes();
  const signsReq = S.signs ? loadSigns() : null;
  state.details = await getJSON(`data/details.json?v=${S.build}`).catch(e => { console.error(e); return null; });
  await signsReq;
  if (state.sel !== null && state.sel < state.segGeo.features.length) select(state.sel, !HASH.map); else state.sel = null;
  renderDetail();
  if (!state.details) return;
  buildRows();
  if (state.view === 'rank') renderRank();
})();
if (HASH.v === 'rank' || HASH.v === 'find') setView(HASH.v);
