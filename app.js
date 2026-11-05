// Sant Martí Sightlines: the index is computed in the browser from per-segment component scores (0..1),
// so changing a weight only re-colours the map - no server, no re-processing.
// The isovist under the cursor is cast live over a 1 m grid of what stops the eye, as barcelona/pipeline.py does.

const COMPONENTS = [
  { key: 'g', label: 'Greenery', w: 25, raw: p => `${p.gr}% of view` },
  { key: 'n', label: 'Quiet', w: 24, raw: p => `${p.db} dB` },
  { key: 's', label: 'Human scale', w: 21, raw: p => (p.h ? `tallest ${p.h} m` : 'none within 50 m') },
  { key: 'e', label: 'Enclosure', w: 15, raw: p => `H/W ${p.hw}` },
  { key: 'w', label: 'Water view', w: 15, raw: p => `${p.wv}% of directions` },
];
// ColorBrewer RdYlBu, 5 classes (worse -> better)
const RAMP = ['#d7191c', '#fdae61', '#ffffbf', '#abd9e9', '#2c7bb6'];
const R = 110, N_RAYS = 720, CANOPY_DEPTH = 10;                 // as in pipeline.py
const STYLE = new URLSearchParams(location.search).get('style') || 'streets-v2-light';   // ?style=backdrop etc.

const $ = s => document.querySelector(s);
let map, popup, segments, sight, grid, last, sorted = [], breaks = [];

const weights = () => {
  const w = COMPONENTS.map(c => +$(`#w-${c.key}`).value);
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  return w.map(x => x / sum);
};
const score = (p, w) => COMPONENTS.reduce((acc, c, i) => acc + w[i] * p[c.key], 0);
const colorOf = v => RAMP[breaks.filter(b => v >= b).length];  // same classes as the 'step' expression
const percentile = v => {                                  // share of segments scoring strictly below v
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi = mid; }
  return lo / sorted.length;
};
const showWeights = w => COMPONENTS.forEach((c, i) => {
  $(`#v-${c.key}`).textContent = `${Math.round(w[i] * 100)}%`;
  const s = $(`#w-${c.key}`);
  s.style.setProperty('--p', `${s.value}%`);              // filled part of the slider track
});

function restyle() {
  const w = weights();
  showWeights(w);
  if (!map) return;
  sorted = segments.features.map(f => score(f.properties, w)).sort((a, b) => a - b);
  breaks = [];
  for (let k = 1; k < RAMP.length; k++)                    // quantile classes; 'step' needs strictly rising stops
    breaks.push(Math.max(sorted[Math.floor(k * sorted.length / RAMP.length)], (breaks[k - 2] ?? -Infinity) + 1e-9));
  const sum = ['+', ...COMPONENTS.map((c, i) => ['*', w[i], ['get', c.key]])];
  map.setPaintProperty('segments', 'line-color', ['step', sum, RAMP[0], ...breaks.flatMap((b, k) => [b, RAMP[k + 1]])]);
  if (last) showSight(...last);                            // re-colour the isovist on screen
}

// lng/lat <-> grid pixel: quadratic fits written by export_web.py
const poly = (k, x, y) => [0, 6].map(o => k[o] * x + k[o + 1] * y + k[o + 2] * x * x + k[o + 3] * x * y + k[o + 4] * y * y + k[o + 5]);

function isovist([lng, lat]) {
  const [c, r] = poly(sight.fwd, lng - sight.lng0, lat - sight.lat0);
  const c0 = Math.floor(c), r0 = Math.floor(r), ring = [];
  for (let i = 0; i <= N_RAYS; i++) {
    const a = (i % N_RAYS) * 2 * Math.PI / N_RAYS, ca = Math.cos(a), sa = Math.sin(a);
    let d = 1;
    for (let g = 0; d <= R; d++) {                         // buildings stop a ray, groves after CANOPY_DEPTH m
      const v = grid[(r0 - Math.round(sa * d)) * sight.w + c0 + Math.round(ca * d)];
      if (v === 1 || (v === 2 && ++g > CANOPY_DEPTH)) break;
    }
    const [x, y] = poly(sight.inv, c + ca * Math.min(d, R), r - sa * Math.min(d, R));
    ring.push([x + sight.lng0, y + sight.lat0]);
  }
  return ring;
}

function showSight(at, p) {
  last = [at, p];
  const props = { c: colorOf(score(p, weights())) };
  map.getSource('sight').setData({ type: 'FeatureCollection', features: [
    { type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [isovist(at)] } },
    { type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: at } },
  ] });
}

function snap(f, pt) {                                     // nearest point of the hovered line, in screen pixels
  const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
  let best, bd = Infinity;
  for (const line of lines) for (let i = 1; i < line.length; i++) {
    const a = map.project(line[i - 1]), b = map.project(line[i]), d = b.sub(a), len = d.mag() ** 2;
    const t = len ? Math.min(1, Math.max(0, pt.sub(a).x * d.x / len + pt.sub(a).y * d.y / len)) : 0;
    const q = a.add(d.mult(t));
    if (q.dist(pt) < bd) { bd = q.dist(pt); best = q; }
  }
  return map.unproject(best).toArray();
}

function popupHtml(p) {
  const w = weights(), v = score(p, w);
  const rows = COMPONENTS.map(c => `<tr><td>${c.label}</td><td>${c.raw(p)}</td>
    <td><span class="meter" title="score ${Math.round(p[c.key] * 100)}/100"><i style="width:${p[c.key] * 100}%"></i></span></td></tr>`);
  return `<div class="pop"><div class="score">${Math.round(v * 100)}<small> / 100</small></div>
    <div class="rank">better than ${Math.floor(percentile(v) * 100)}% of Sant Martí</div>
    <table>${rows.join('')}</table></div>`;
}

function buildPanel() {
  $('#legend-bar').innerHTML = RAMP.map(c => `<span style="background:${c}"></span>`).join('');
  $('#weights').innerHTML = COMPONENTS.map(c => `<div class="w">
      <label for="w-${c.key}">${c.label}</label><output id="v-${c.key}" for="w-${c.key}"></output>
      <input id="w-${c.key}" type="range" min="0" max="100" value="${c.w}"></div>`).join('');
  $('#weights').addEventListener('input', restyle);
  $('#reset').onclick = () => { COMPONENTS.forEach(c => { $(`#w-${c.key}`).value = c.w; }); restyle(); };
  showWeights(weights());
}

function addLayers() {
  const labels = map.getStyle().layers.find(l => l.type === 'symbol')?.id;   // keep basemap labels on top
  map.addSource('segments', { type: 'geojson', data: segments });
  map.addSource('sight', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const isPoly = ['==', ['geometry-type'], 'Polygon'];
  map.addLayer({ id: 'segments', type: 'line', source: 'segments', layout: { 'line-cap': 'round' },
    paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.2, 15, 3, 18, 8] } }, labels);
  map.addLayer({ id: 'segments-hit', type: 'line', source: 'segments',                      // wider hover target
    paint: { 'line-width': 12, 'line-opacity': 0 } }, labels);
  map.addLayer({ id: 'iso-fill', type: 'fill', source: 'sight', filter: isPoly,
    paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.35 } }, labels);
  map.addLayer({ id: 'iso-line', type: 'line', source: 'sight', filter: isPoly,             // neutral: pale classes stay visible
    paint: { 'line-color': 'rgba(10, 10, 10, .7)', 'line-width': 1.2 } }, labels);
  map.addLayer({ id: 'observer', type: 'circle', source: 'sight', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 5, 'circle-color': ['get', 'c'], 'circle-stroke-width': 1.5, 'circle-stroke-color': '#0a0a0a' } });
}

async function loadSight() {
  const [meta, buf] = await Promise.all([fetch('data/sight.json').then(r => r.json()), fetch('data/sight.bin.gz').then(r => r.arrayBuffer())]);
  let bytes = new Uint8Array(buf);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b)              // gzip, unless the server already unpacked it
    bytes = new Uint8Array(await new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return [meta, bytes];
}

async function main() {
  [segments, [sight, grid]] = await Promise.all([fetch('data/segments.geojson').then(r => r.json()), loadSight()]);
  buildPanel();
  if (!window.MAPTILER_KEY) {
    $('#map').innerHTML = '<div id="notice"><p>No MapTiler key: put <code>MAPTILER_KEY</code> into <code>.env</code> and run <code>./serve.sh</code>.</p></div>';
    return;
  }
  map = new maplibregl.Map({
    container: 'map', style: `https://api.maptiler.com/maps/${STYLE}/style.json?key=${window.MAPTILER_KEY}`,
    center: [2.199, 41.405], zoom: 13.4, hash: true, attributionControl: false,
  });
  // all credits live in the collapsible (i) next to MapTiler / OSM
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: [
    'LiDAR 2021–23 © <a href="https://www.icgc.cat/">ICGC</a> (CC BY 4.0)',
    'Noise map 2022 © <a href="https://opendata-ajuntament.barcelona.cat/">Ajuntament de Barcelona</a> (CC BY 4.0)',
  ] }));
  popup = new maplibregl.Popup({ maxWidth: '320px', offset: 10 });
  await new Promise(r => map.on('load', r));
  const attrib = document.querySelector('.maplibregl-ctrl-attrib');
  attrib?.removeAttribute('open');                         // start collapsed
  attrib?.classList.remove('maplibregl-compact-show');
  addLayers();
  restyle();
  const under = e => map.queryRenderedFeatures(e.point, { layers: ['segments-hit'] })[0];
  map.on('mousemove', e => {                               // the isovist follows the cursor along the street
    const f = under(e);
    map.getCanvas().style.cursor = f ? 'pointer' : '';
    if (f) showSight(snap(f, e.point), f.properties);
  });
  map.on('click', e => {                                   // touch has no hover: a tap shows the isovist too
    const f = under(e);
    if (!f) return;
    showSight(snap(f, e.point), f.properties);
    popup.setLngLat(e.lngLat).setHTML(popupHtml(f.properties)).addTo(map);
  });
}

main();
