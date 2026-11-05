// Sant Martí Sightlines: the index is computed in the browser from per-segment component scores (0..1),
// so changing a weight only re-colours the map - no server, no re-processing.

const COMPONENTS = [
  { key: 'g', label: 'Greenery', hint: 'trees (and half of lawns) in what you see', w: 25,
    raw: p => `${p.gr}% of view` },
  { key: 'n', label: 'Quiet', hint: 'Lden 2022, official noise map', w: 24, raw: p => `${p.db} dB` },
  { key: 's', label: 'Human scale', hint: 'no towers within 50 m', w: 21, raw: p => `tallest ${p.h} m` },
  { key: 'e', label: 'Enclosure', hint: 'street height / width', w: 15, raw: p => `H/W ${p.hw}` },
  { key: 'w', label: 'Water view', hint: 'directions with water in sight', w: 15, raw: p => `${p.wv}% of view` },
];
// diverging worse -> better: red arm, neutral grey, blue arm (OKLCH lightness matched per step)
const RAMP = ['#980e13', '#d7302e', '#ee6157', '#fd8e82', '#a9a7a1', '#86b6ef', '#5598e7', '#2a78d6', '#184f95'];
const COLOR_PROPS = { segments: 'line-color', 'iso-fill': 'fill-color', 'iso-line': 'line-color', observers: 'circle-color' };
const ISO_LAYERS = ['iso-fill', 'iso-line', 'observers', 'observer-labels'];

const $ = s => document.querySelector(s);
let map, popup, segments, isovists, sorted = [];

const weights = () => {
  const w = COMPONENTS.map(c => +$(`#w-${c.key}`).value);
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  return w.map(x => x / sum);
};
const score = (p, w) => COMPONENTS.reduce((acc, c, i) => acc + w[i] * p[c.key], 0);
const percentile = v => {                                  // share of segments scoring below v
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi = mid; }
  return lo / sorted.length;
};

const showWeights = w => COMPONENTS.forEach((c, i) => { $(`#v-${c.key}`).textContent = `${Math.round(w[i] * 100)}%`; });

function restyle() {
  const w = weights();
  showWeights(w);
  sorted = segments.features.map(f => score(f.properties, w)).sort((a, b) => a - b);
  const expr = ['step', ['+', ...COMPONENTS.map((c, i) => ['*', w[i], ['get', c.key]])], RAMP[0]];
  let prev = -Infinity;
  for (let k = 1; k < RAMP.length; k++) {                  // ninths; 'step' needs strictly rising stops
    prev = Math.max(sorted[Math.floor(k * sorted.length / RAMP.length)], prev + 1e-9);
    expr.push(prev, RAMP[k]);
  }
  for (const [id, prop] of Object.entries(COLOR_PROPS)) map.setPaintProperty(id, prop, expr);
}

function popupHtml(p) {
  const w = weights(), v = score(p, w);
  const rows = COMPONENTS.map(c => `<tr><td>${c.label}</td><td>${c.raw(p)}</td>
    <td><span class="meter" title="score ${Math.round(p[c.key] * 100)}/100"><i style="width:${p[c.key] * 100}%"></i></span></td></tr>`);
  return `<div class="pop">${p.name ? `<h2>${p.name}</h2>` : ''}
    <div class="score">${Math.round(v * 100)}<small> / 100</small></div>
    <div>better than ${Math.round(percentile(v) * 100)}% of Sant Martí</div>
    <table>${rows.join('')}</table></div>`;
}

function bbox(features) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = c => (typeof c[0] === 'number'
    ? (b[0] = Math.min(b[0], c[0]), b[1] = Math.min(b[1], c[1]), b[2] = Math.max(b[2], c[0]), b[3] = Math.max(b[3], c[1]))
    : c.forEach(walk));
  features.forEach(f => walk(f.geometry.coordinates));
  return [[b[0], b[1]], [b[2], b[3]]];
}

const padding = () => (innerWidth > 600 ? { top: 60, bottom: 60, left: 380, right: 60 } : { top: 40, bottom: innerHeight * 0.5, left: 30, right: 30 });

function showIsovist(i) {
  const iso = isovists.features.filter(f => f.properties.kind === 'isovist')[i];
  const obs = isovists.features.filter(f => f.properties.kind === 'observer')[i];
  map.fitBounds(bbox([iso]), { padding: padding(), maxZoom: 17.5 });
  popup.setLngLat(obs.geometry.coordinates).setHTML(popupHtml(obs.properties)).addTo(map);
}

function setIsovists(on) {
  ISO_LAYERS.forEach(id => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
  map.setPaintProperty('segments', 'line-opacity', on ? 0.25 : 0.9);
  $('#iso-toggle').textContent = on ? 'Hide isovists' : 'Show 10 isovists';
  $('#iso-toggle').setAttribute('aria-pressed', on);
  $('#iso-list').hidden = !on;
  if (on) map.fitBounds(bbox(isovists.features), { padding: padding() });
}

function buildPanel() {
  $('#weights').innerHTML = COMPONENTS.map(c => `<div class="w">
      <label for="w-${c.key}">${c.label}</label><output id="v-${c.key}"></output>
      <small>${c.hint}</small>
      <input id="w-${c.key}" type="range" min="0" max="100" value="${c.w}"></div>`).join('');
  $('#legend-bar').innerHTML = RAMP.map(c => `<span style="background:${c}"></span>`).join('');
  showWeights(weights());
  $('#weights').addEventListener('input', restyle);
  $('#reset').onclick = () => { COMPONENTS.forEach(c => { $(`#w-${c.key}`).value = c.w; }); restyle(); };
  const names = isovists.features.filter(f => f.properties.kind === 'isovist').map(f => f.properties.name);
  $('#iso-list').innerHTML = names.map((n, i) => `<li tabindex="0" data-i="${i}">${n}</li>`).join('');
  $('#iso-list').onclick = e => e.target.dataset.i && showIsovist(+e.target.dataset.i);
  $('#iso-list').onkeydown = e => e.key === 'Enter' && e.target.dataset.i && showIsovist(+e.target.dataset.i);
  $('#iso-toggle').onclick = () => setIsovists($('#iso-toggle').getAttribute('aria-pressed') !== 'true');
}

function addLayers() {
  map.addSource('segments', { type: 'geojson', data: segments });
  map.addSource('isovists', { type: 'geojson', data: isovists });
  const isPoly = ['==', ['geometry-type'], 'Polygon'], isPoint = ['==', ['geometry-type'], 'Point'];
  const hidden = { visibility: 'none' };
  map.addLayer({ id: 'segments', type: 'line', source: 'segments', slot: 'middle', layout: { 'line-cap': 'round' },
    paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 15, 2.6, 18, 7],
             'line-opacity': 0.9, 'line-emissive-strength': 1 } });
  map.addLayer({ id: 'segments-hit', type: 'line', source: 'segments', slot: 'middle',     // wider click target
    paint: { 'line-width': 12, 'line-opacity': 0 } });
  map.addLayer({ id: 'iso-fill', type: 'fill', source: 'isovists', slot: 'middle', filter: isPoly, layout: hidden,
    paint: { 'fill-opacity': 0.4, 'fill-emissive-strength': 1 } });
  map.addLayer({ id: 'iso-line', type: 'line', source: 'isovists', slot: 'middle', filter: isPoly, layout: hidden,
    paint: { 'line-width': 1.6, 'line-emissive-strength': 1 } });
  map.addLayer({ id: 'observers', type: 'circle', source: 'isovists', slot: 'top', filter: isPoint, layout: hidden,
    paint: { 'circle-radius': 6, 'circle-stroke-width': 2, 'circle-stroke-color': '#fff', 'circle-emissive-strength': 1 } });
  map.addLayer({ id: 'observer-labels', type: 'symbol', source: 'isovists', slot: 'top', filter: isPoint,
    layout: { ...hidden, 'text-field': ['get', 'label'], 'text-size': 12, 'text-offset': [0, 1.1], 'text-anchor': 'top' },
    paint: { 'text-color': '#0b0b0b', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
}

const clickable = () => ['observers', 'iso-fill', 'segments-hit'].filter(id => map.getLayoutProperty(id, 'visibility') !== 'none');

async function main() {
  [segments, isovists] = await Promise.all(['segments', 'isovists'].map(n => fetch(`data/${n}.geojson`).then(r => r.json())));
  buildPanel();
  if (!/^pk\./.test(window.MAPBOX_TOKEN || '')) {
    $('#map').innerHTML = '<div id="notice"><p>Add your public Mapbox token (pk.…) to <code>config.js</code>.</p></div>';
    return;
  }
  mapboxgl.accessToken = window.MAPBOX_TOKEN;
  map = new mapboxgl.Map({
    container: 'map', style: 'mapbox://styles/mapbox/standard', center: [2.199, 41.405], zoom: 13.4, hash: true,
    config: { basemap: { theme: 'faded', lightPreset: 'day', showPointOfInterestLabels: false, showTransitLabels: false } },
    customAttribution: 'LiDAR © ICGC · Noise © Ajuntament de Barcelona · © OpenStreetMap contributors',
  });
  popup = new mapboxgl.Popup({ maxWidth: '300px' });
  await new Promise(r => map.on('load', r));
  addLayers();
  restyle();
  map.on('click', e => {
    const f = map.queryRenderedFeatures(e.point, { layers: clickable() })[0];
    if (f) popup.setLngLat(e.lngLat).setHTML(popupHtml(f.properties)).addTo(map);
  });
  map.on('mousemove', e => {
    map.getCanvas().style.cursor = map.queryRenderedFeatures(e.point, { layers: clickable() }).length ? 'pointer' : '';
  });
  if (location.search.includes('isovists')) setIsovists(true);   // ?isovists opens straight in the 'sight' view
}

main();
