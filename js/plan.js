/* Planungsmodus: Route mit dem Handy ablaufen, Stationen setzen, Verstecke und Notizen markieren.
 * Arbeitet auf demselben Entwurf wie der Editor (im Browser dieses Geräts gespeichert). */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

let hunt = SJ.newHunt();
let map = null, layer = null, meLayer = null;
let fixes = [], lastFix = null; // letzte GPS-Messungen
let manual = null;        // auf der Karte gewählter Punkt (statt GPS)
let follow = true;        // Karte folgt dem Standort
let recording = false;    // Weg wird aufgezeichnet
let inside = new Set();   // Stationen, in deren Radius man gerade steht
let saveTimer = null;

function toast(msg, ms = 2600) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => SJ.db.set('editorHunt', hunt).catch(e => toast('⚠ Speichern fehlgeschlagen: ' + e.message, 5000)), 250);
}

/* ------------------------------------------------------------ Standort */
/* Mittelt die letzten Messungen, solange man an derselben Stelle steht – genauer als ein einzelner GPS-Wert.
 * Ältere Messungen von einem anderen Ort zählen nicht mit, damit die Position beim Gehen nicht nachhängt. */
function gpsPos() {
  const now = Date.now();
  fixes = fixes.filter(f => now - f.t < 8000);
  if (!fixes.length) return lastFix && now - lastFix.t < 60000 ? { lat: lastFix.lat, lng: lastFix.lng, acc: lastFix.acc, n: 1 } : null;
  const last = fixes[fixes.length - 1];
  const near = fixes.filter(f => SJ.geo.dist(f, last) <= Math.max(4, last.acc * 0.6));
  let w = 0, lat = 0, lng = 0;
  for (const f of near) { const k = 1 / (f.acc * f.acc); w += k; lat += f.lat * k; lng += f.lng * k; }
  return { lat: lat / w, lng: lng / w, acc: last.acc, n: near.length };
}
const curPos = () => manual || gpsPos();

function startGeo() {
  if (!navigator.geolocation) { $('#gps').textContent = '⚠ Dieses Gerät hat kein GPS'; return; }
  navigator.geolocation.watchPosition(p => {
    lastFix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.max(1, p.coords.accuracy), t: Date.now() };
    fixes.push(lastFix);
    onPos();
  }, err => { $('#gps').textContent = '⚠ Kein GPS: ' + err.message + ' – ihr könnt Punkte auch auf der Karte antippen.'; },
  { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
}

function onPos() {
  const g = gpsPos(); if (!g) return;
  const q = g.acc <= 8 ? 'sehr gut' : g.acc <= 15 ? 'gut' : g.acc <= 30 ? 'mittel' : 'schlecht';
  $('#gps').textContent = `GPS ±${Math.round(g.acc)} m (${q})` + (recording ? ` · ● Weg ${SJ.geo.fmt(SJ.geo.pathLen(hunt.track))}` : '');
  $('#gps').style.color = g.acc > 30 ? 'var(--bad)' : '';
  // Weg aufzeichnen
  if (recording && g.acc <= 30) {
    const last = hunt.track[hunt.track.length - 1];
    if (!last || SJ.geo.dist({ lat: last[0], lng: last[1] }, g) >= 8) {
      hunt.track.push([+g.lat.toFixed(6), +g.lng.toFixed(6)]); save(); drawMap();
    }
  }
  // Ankunfts-Test: Meldung, sobald man den Radius einer GPS-Station betritt
  hunt.stations.forEach((s, i) => {
    if (s.arrival !== 'gps' || s.travel.lat == null) return;
    const inR = SJ.geo.dist(g, s.travel) <= (s.travel.radius || 25);
    if (inR && !inside.has(s.id)) {
      inside.add(s.id);
      if (navigator.vibrate) navigator.vibrate([150, 80, 150]);
      toast(`✓ Hier würde Station ${i + 1} „${s.title}“ auslösen`, 3500);
    } else if (!inR) inside.delete(s.id);
  });
  drawMe();
  if (follow && map && !manual) map.panTo([g.lat, g.lng], { animate: true });
  updateDistances();
}

/* ------------------------------------------------------------ Karte */
function icon(html, cls = '') {
  return L.divIcon({ className: '', html: `<div class="mk ${cls}">${html}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] });
}
function initMap() {
  if (typeof L === 'undefined') { $('#pmap').innerHTML = '<p class="muted small" style="padding:1em">Karte nicht verfügbar – Markieren funktioniert trotzdem.</p>'; return; }
  map = L.map('pmap', { zoomControl: false });
  L.tileLayer('https://{s}.tile.openstreetmap.de/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  layer = L.layerGroup().addTo(map); meLayer = L.layerGroup().addTo(map);
  const pts = hunt.stations.filter(s => s.travel.lat != null).map(s => [s.travel.lat, s.travel.lng]).concat(hunt.markers.map(m => [m.lat, m.lng]));
  if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 17 }); else map.setView([51.72, 8.75], 13);
  map.on('dragstart', () => { follow = false; drawBanner(); });
  map.on('click', e => { manual = { lat: e.latlng.lat, lng: e.latlng.lng, acc: 5, manual: true }; follow = false; drawMe(); drawBanner(); updateDistances(); });
}
function drawMe() {
  if (!map) return;
  meLayer.clearLayers();
  const g = gpsPos();
  if (g) {
    L.circle([g.lat, g.lng], { radius: g.acc, color: '#4aa3ff', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(meLayer);
    L.circleMarker([g.lat, g.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#4aa3ff', fillOpacity: 1, interactive: false }).addTo(meLayer);
  }
  if (manual) L.marker([manual.lat, manual.lng], { icon: icon('✚', 'pick'), interactive: false }).addTo(meLayer);
}
function drawMap() {
  if (!map) return;
  layer.clearLayers();
  if (hunt.track.length > 1) L.polyline(hunt.track, { color: '#4aa3ff', weight: 4, opacity: 0.7 }).addTo(layer);
  const pts = [];
  hunt.stations.forEach((s, i) => {
    if (s.travel.lat == null) return;
    const ll = [s.travel.lat, s.travel.lng]; pts.push(ll);
    if (s.arrival === 'gps') L.circle(ll, { radius: s.travel.radius || 25, color: '#f5b942', weight: 1, fillOpacity: 0.1, interactive: false }).addTo(layer);
    L.marker(ll, { icon: icon(i + 1) }).addTo(layer).on('click', ev => { L.DomEvent.stopPropagation(ev); editStation(s); });
  });
  if (pts.length > 1) L.polyline(pts, { color: '#f5b942', dashArray: '6 8', weight: 2, interactive: false }).addTo(layer);
  hunt.markers.forEach(m => {
    L.marker([m.lat, m.lng], { icon: icon(SJ.MARKER_TYPES[m.type].icon, 'hide') }).addTo(layer).on('click', ev => { L.DomEvent.stopPropagation(ev); editMarker(m); });
  });
}
function drawBanner() {
  const b = $('#banner');
  if (manual) {
    b.innerHTML = `<div class="card small planbanner">✚ <b>Kartenpunkt gewählt.</b> Die Knöpfe unten verwenden diesen Punkt statt eures Standorts. <button class="small" id="useGps">Wieder GPS verwenden</button></div>`;
    $('#useGps').onclick = () => { manual = null; follow = true; drawMe(); drawBanner(); onPos(); };
  } else if (!follow) {
    b.innerHTML = `<div class="card small planbanner">Karte verschoben. <button class="small" id="recenter">◎ Zu meinem Standort</button></div>`;
    $('#recenter').onclick = () => { follow = true; drawBanner(); onPos(); };
  } else b.innerHTML = '';
}

/* ------------------------------------------------------------ Dialoge */
function modal(html) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card">${html}</div>`;
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m) m.remove(); });
  return m;
}
function needPos() {
  const p = curPos();
  if (!p) { toast('Noch kein Standort. Wartet auf GPS oder tippt einen Punkt auf der Karte an.', 4000); return null; }
  if (!p.manual && p.acc > 30 && !confirm(`Das GPS ist gerade ungenau (±${Math.round(p.acc)} m). Trotzdem hier markieren? Besser: kurz stehen bleiben oder den Punkt auf der Karte antippen.`)) return null;
  return { lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6), acc: Math.round(p.acc), manual: !!p.manual };
}
/* Radius so wählen, dass er zur gemessenen GPS-Genauigkeit passt */
const suggestRadius = acc => Math.max(20, Math.min(60, Math.ceil(acc * 1.5 / 5) * 5));
const afterPlace = () => { manual = null; follow = true; drawBanner(); drawMe(); };
const stationOpts = sel => hunt.stations.map((s, i) => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${i + 1}. ${SJ.esc(s.title)}</option>`).join('');
const arrivalOpts = sel => [['gps', 'GPS – App merkt die Ankunft selbst'], ['qr', 'QR-Code, der hier hängt'], ['button', 'Knopf „Wir sind da“']]
  .map(([v, n]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${n}</option>`).join('');

function nearestStation(p) {
  let best = null, bd = Infinity;
  hunt.stations.forEach(s => { if (s.travel.lat == null) return; const d = SJ.geo.dist(p, s.travel); if (d < bd) { bd = d; best = s; } });
  return bd <= 150 ? best : null;
}

/* Neue Station am aktuellen Punkt */
function addStation() {
  const p = needPos(); if (!p) return;
  const r = suggestRadius(p.acc);
  const m = modal(`<h2>📍 Rätsel-Stelle</h2>
    <p class="small muted">Hier erscheint später in der App ein Rätsel oder ein Stück Geschichte. Den Inhalt tragt ihr im Editor ein.</p>
    <label>Name der Station</label><input id="sT" value="Station ${hunt.stations.length + 1}">
    <label>Ankunft erkannt durch</label><select id="sA">${arrivalOpts('gps')}</select>
    <label>Radius in Metern (Vorschlag passend zum GPS: ${r} m)</label><input id="sR" type="number" min="5" value="${r}">
    <label>Einfügen</label><select id="sPos"><option value="-1">am Ende</option>${hunt.stations.map((s, i) => `<option value="${i}">vor ${i + 1}. ${SJ.esc(s.title)}</option>`).join('')}</select>
    <label>Notiz für euch (optional)</label><input id="sN" placeholder="z. B. große Eiche links vom Weg">
    <button class="primary big" id="ok">Station hier setzen</button><button class="big" id="x">Abbrechen</button>`);
  $('#x', m).onclick = () => m.remove();
  $('#ok', m).onclick = () => {
    const s = SJ.newStation(hunt.stations.length + 1);
    s.title = $('#sT', m).value.trim() || s.title;
    s.arrival = $('#sA', m).value;
    s.travel.lat = p.lat; s.travel.lng = p.lng; s.travel.radius = parseFloat($('#sR', m).value) || r;
    s.planNote = $('#sN', m).value.trim();
    const at = +$('#sPos', m).value;
    if (at < 0) hunt.stations.push(s); else hunt.stations.splice(at, 0, s);
    save(); m.remove(); afterPlace(); renderAll();
    toast(`Station „${s.title}“ gesetzt`);
  };
}

/* Vorhandene Station bearbeiten oder an den aktuellen Punkt verschieben */
function editStation(s) {
  const i = hunt.stations.indexOf(s), p = curPos();
  const d = p && s.travel.lat != null ? SJ.geo.dist(p, s.travel) : null;
  const m = modal(`<h2>Station ${i + 1}</h2>
    <label>Name</label><input id="sT" value="${SJ.esc(s.title)}">
    <label>Ankunft erkannt durch</label><select id="sA">${arrivalOpts(s.arrival)}</select>
    <label>Radius in Metern</label><input id="sR" type="number" min="5" value="${s.travel.radius || 25}">
    <label>Notiz für euch</label><input id="sN" value="${SJ.esc(s.planNote || '')}">
    <p class="small muted">${s.travel.lat == null ? 'Noch kein Punkt gesetzt.' : `Punkt: ${s.travel.lat.toFixed(5)}, ${s.travel.lng.toFixed(5)}${d != null ? ' · ' + SJ.geo.fmt(d) + ' von hier' : ''}`}</p>
    <button class="primary big" id="here">📍 ${s.travel.lat == null ? 'Punkt hier setzen' : 'An diesen Punkt verschieben'}</button>
    <button class="big" id="ok">Speichern</button>
    <button class="big danger" id="del">Station löschen</button>`);
  const apply = () => {
    s.title = $('#sT', m).value.trim() || s.title; s.arrival = $('#sA', m).value;
    s.travel.radius = parseFloat($('#sR', m).value) || 25; s.planNote = $('#sN', m).value.trim();
  };
  $('#ok', m).onclick = () => { apply(); save(); m.remove(); renderAll(); };
  $('#here', m).onclick = () => {
    const q = needPos(); if (!q) return;
    apply(); s.travel.lat = q.lat; s.travel.lng = q.lng;
    if (s.arrival === 'gps' && suggestRadius(q.acc) > s.travel.radius) s.travel.radius = suggestRadius(q.acc);
    save(); m.remove(); afterPlace(); renderAll(); toast(`Station ${i + 1} liegt jetzt hier (Radius ${s.travel.radius} m)`);
  };
  $('#del', m).onclick = () => {
    if (!confirm(`Station „${s.title}“ mit allen Inhalten löschen?`)) return;
    hunt.stations.splice(i, 1); hunt.markers.forEach(k => { if (k.stationId === s.id) k.stationId = ''; });
    save(); m.remove(); renderAll();
  };
}

/* Versteck oder Notiz */
function editMarker(mk, type) {
  const isNew = !mk;
  let p = null;
  if (isNew) { p = needPos(); if (!p) return; const near = nearestStation(p); mk = { id: SJ.uid(), type, lat: p.lat, lng: p.lng, acc: p.acc, note: '', stationId: near ? near.id : '', photo: null, t: Date.now() }; }
  const T = SJ.MARKER_TYPES[mk.type];
  let photo = mk.photo;
  const m = modal(`<h2>${T.icon} ${T.name}</h2>
    <label>${mk.type === 'hide' ? 'Was wird hier versteckt, und wo genau?' : 'Notiz'}</label>
    <textarea id="mN" rows="3" placeholder="${mk.type === 'hide' ? 'z. B. QR-Code unter der Bank, mit Klebeband' : 'z. B. hier Straße überqueren, Ampel benutzen'}">${SJ.esc(mk.note)}</textarea>
    ${mk.type === 'hide' ? `<div class="chips">${['QR-Code Ankunft', 'QR-Code Lösung', 'UV-Botschaft', 'Zettel mit Geheimcode', 'Kiste / Dose', 'Schatz'].map(c => `<button class="small ghost chip">${c}</button>`).join('')}</div>` : ''}
    <label>Gehört zu Station</label><select id="mS"><option value="">(keine)</option>${stationOpts(mk.stationId)}</select>
    <label>Foto der Stelle (hilft beim Aufbau am Partytag)</label>
    <input type="file" accept="image/*" capture="environment" id="mF">
    <div id="mP"></div>
    <button class="primary big" id="ok">${isNew ? 'Hier markieren' : 'Speichern'}</button>
    ${isNew ? '<button class="big" id="x">Abbrechen</button>' : '<button class="big" id="move">📍 An aktuellen Punkt verschieben</button><button class="big danger" id="del">Löschen</button>'}`);
  const prev = () => { $('#mP', m).innerHTML = photo ? `<img src="${photo}" style="max-width:100%;border-radius:8px;margin-top:.5em"><button class="small danger" id="rmP">Foto entfernen</button>` : ''; if (photo) $('#rmP', m).onclick = () => { photo = null; prev(); }; };
  prev();
  $$('.chip', m).forEach(c => c.onclick = () => { const t = $('#mN', m); t.value = (c.textContent + (t.value ? ': ' + t.value.replace(/^[^:]*: /, '') : ': ')); t.focus(); });
  $('#mF', m).onchange = async e => { if (e.target.files[0]) { photo = await SJ.shrinkImage(e.target.files[0], 720); prev(); } };
  const apply = () => { mk.note = $('#mN', m).value.trim(); mk.stationId = $('#mS', m).value; mk.photo = photo; };
  $('#ok', m).onclick = () => {
    apply(); if (isNew) hunt.markers.push(mk);
    save(); m.remove(); if (isNew) afterPlace(); renderAll();
    if (isNew) toast(`${T.name} markiert`);
  };
  if ($('#x', m)) $('#x', m).onclick = () => m.remove();
  if ($('#move', m)) $('#move', m).onclick = () => { const q = needPos(); if (!q) return; apply(); mk.lat = q.lat; mk.lng = q.lng; mk.acc = q.acc; save(); m.remove(); afterPlace(); renderAll(); };
  if ($('#del', m)) $('#del', m).onclick = () => { hunt.markers = hunt.markers.filter(k => k !== mk); save(); m.remove(); renderAll(); };
}

/* ------------------------------------------------------------ Listen */
function renderLists() {
  const issues = SJ.validate(hunt).filter(x => x.level !== 'info');
  const noPt = hunt.stations.filter(s => s.travel.lat == null).length;
  const routeLen = SJ.geo.pathLen(hunt.stations.filter(s => s.travel.lat != null).map(s => [s.travel.lat, s.travel.lng]));
  $('#lists').innerHTML = `
    <div class="card">
      <h3>Stationen <span class="muted small">(${hunt.stations.length}${noPt ? `, ${noPt} ohne Punkt` : ''} · Luftlinie ${SJ.geo.fmt(routeLen)})</span></h3>
      ${hunt.stations.map((s, i) => {
        const hides = hunt.markers.filter(m => m.stationId === s.id);
        return `<div class="list-item planrow" data-st="${s.id}">
          <div class="mk">${i + 1}</div>
          <div style="flex:1;min-width:0"><b>${SJ.esc(s.title)}</b> <span class="small muted">${{ gps: '📍 GPS ' + (s.travel.radius || 25) + ' m', qr: '🔳 QR', button: '👆 Knopf' }[s.arrival]}</span>
            ${s.planNote ? `<div class="small muted">${SJ.esc(s.planNote)}</div>` : ''}
            ${hides.map(h => `<div class="small">${SJ.MARKER_TYPES[h.type].icon} ${SJ.esc(h.note || '(ohne Text)')}</div>`).join('')}
            <div class="small sd" data-d="${s.id}">${s.travel.lat == null ? '<span style="color:var(--bad)">Noch kein Punkt gesetzt</span>' : ''}</div></div>
          <button class="small" data-edit="${s.id}">✎</button>
        </div>`;
      }).join('') || '<p class="muted small">Noch keine Stationen. Geht zur ersten Stelle und tippt auf „Rätsel-Stelle“.</p>'}
    </div>
    <div class="card">
      <h3>Verstecke &amp; Notizen <span class="muted small">(${hunt.markers.length})</span></h3>
      ${hunt.markers.map(m => `<div class="list-item planrow"><div class="ico">${SJ.MARKER_TYPES[m.type].icon}</div>
        <div style="flex:1;min-width:0">${SJ.esc(m.note || '(ohne Text)')}${m.photo ? ' 📷' : ''}<div class="small muted sd" data-m="${m.id}"></div></div>
        <button class="small" data-mk="${m.id}">✎</button></div>`).join('') || '<p class="muted small">Noch nichts markiert.</p>'}
    </div>
    ${issues.length ? `<div class="card"><h3>Noch offen <span class="muted small">(${issues.length})</span></h3>
      ${issues.map(x => `<div class="small" style="margin:.4em 0">${x.level === 'err' ? '⛔' : '⚠️'} <b>${SJ.esc(x.where)}:</b> ${SJ.esc(x.msg)}</div>`).join('')}</div>` : ''}`;
  $$('[data-edit]').forEach(b => b.onclick = () => editStation(hunt.stations.find(s => s.id === b.dataset.edit)));
  $$('[data-mk]').forEach(b => b.onclick = () => editMarker(hunt.markers.find(m => m.id === b.dataset.mk)));
  $$('.planrow[data-st]').forEach(r => r.querySelector('.mk').onclick = () => {
    const s = hunt.stations.find(x => x.id === r.dataset.st);
    if (map && s.travel.lat != null) { follow = false; map.setView([s.travel.lat, s.travel.lng], 18); drawBanner(); window.scrollTo(0, 0); }
  });
  updateDistances();
}
function updateDistances() {
  const p = curPos(); if (!p) return;
  hunt.stations.forEach(s => {
    const el = $(`[data-d="${s.id}"]`); if (!el || s.travel.lat == null) return;
    const d = SJ.geo.dist(p, s.travel), inR = s.arrival === 'gps' && d <= (s.travel.radius || 25);
    el.innerHTML = inR ? `<span style="color:var(--ok)">✓ ${SJ.geo.fmt(d)} – würde hier auslösen</span>` : `<span class="muted">${SJ.geo.fmt(d)} entfernt</span>`;
  });
  hunt.markers.forEach(m => { const el = $(`[data-m="${m.id}"]`); if (el) el.textContent = SJ.geo.fmt(SJ.geo.dist(p, m)) + ' entfernt'; });
}
function renderAll() { $('#ttl').textContent = '🚶 ' + hunt.title; drawMap(); renderLists(); }

/* ------------------------------------------------------------ Menü */
async function exportHunt() {
  const blob = new Blob([JSON.stringify(hunt)], { type: 'application/json' });
  const file = new File([blob], 'hunt.json', { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: hunt.title }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  SJ.download('hunt.json', blob);
}
function openMenu() {
  const tl = SJ.geo.pathLen(hunt.track);
  const m = modal(`<h2>☰ Menü</h2>
    <button class="big ${recording ? 'danger' : ''}" id="rec">${recording ? '■ Weg-Aufzeichnung stoppen' : '● Weg aufzeichnen'}</button>
    <p class="small muted">${hunt.track.length > 1 ? `Aufgezeichnet: ${SJ.geo.fmt(tl)} (etwa ${Math.round(tl / 1000 * 15)} Minuten reine Gehzeit)` : 'Zeichnet den tatsächlich gelaufenen Weg auf. So seht ihr die echte Streckenlänge.'}
      ${hunt.track.length > 1 ? '<a href="#" id="clr">Weg löschen</a>' : ''}</p>
    <a class="btn big primary" href="index.html?hunt=editor&fresh=1">▶ Probespielen (von vorn)</a>
    <a class="btn big" href="index.html?hunt=editor">▶ Probespiel fortsetzen</a>
    <button class="big" id="exp">⬇ Als hunt.json sichern / teilen</button>
    <label class="btn big" style="color:var(--text)">⬆ hunt.json laden<input type="file" accept=".json,application/json" id="imp" class="hidden"></label>
    <button class="big" id="srv">☁ Veröffentlichtes Spiel vom Server laden</button>
    <a class="btn big" href="editor.html">✎ Editor öffnen</a>
    <button class="big" id="x">Schließen</button>
    <p class="small muted">Der Entwurf wird in diesem Browser gespeichert. Um ihn am Laptop weiterzubearbeiten: sichern, an euch selbst schicken und im Editor importieren.</p>`);
  $$('.btn.big, button.big', m).forEach(b => b.style.width = '100%');
  $('#x', m).onclick = () => m.remove();
  $('#rec', m).onclick = () => { recording = !recording; m.remove(); toast(recording ? 'Weg wird aufgezeichnet. Lasst die Seite geöffnet.' : 'Aufzeichnung gestoppt'); onPos(); };
  if ($('#clr', m)) $('#clr', m).onclick = e => { e.preventDefault(); if (confirm('Aufgezeichneten Weg löschen?')) { hunt.track = []; save(); m.remove(); renderAll(); } };
  $('#exp', m).onclick = exportHunt;
  const load = h => { hunt = SJ.normalizeHunt(h); save(); m.remove(); renderAll(); toast('Geladen: ' + hunt.title); };
  $('#imp', m).onchange = async e => { try { load(JSON.parse(await e.target.files[0].text())); } catch (err) { toast('Datei ungültig'); } };
  $('#srv', m).onclick = async () => {
    if (!confirm('Den Entwurf auf diesem Gerät durch das veröffentlichte Spiel ersetzen?')) return;
    try { const r = await fetch('hunt.json', { cache: 'no-store' }); if (!r.ok) throw 0; load(await r.json()); } catch (e) { toast('Konnte hunt.json nicht laden'); }
  };
}

/* ------------------------------------------------------------ Start */
(async () => {
  const stored = await SJ.db.get('editorHunt').catch(() => null);
  let from = 'stored';
  if (stored) hunt = SJ.normalizeHunt(stored);
  else {
    try { const r = await fetch('hunt.json', { cache: 'no-store' }); if (!r.ok) throw 0; hunt = SJ.normalizeHunt(await r.json()); from = 'server'; }
    catch (e) { from = 'new'; }
    save();
  }
  initMap(); renderAll(); drawBanner(); startGeo();
  if (from === 'server') toast('Veröffentlichtes Spiel geladen. Änderungen bleiben auf diesem Gerät, bis ihr sie sichert.', 5000);
  $('#addStation').onclick = addStation;
  $('#addHide').onclick = () => editMarker(null, 'hide');
  $('#addNote').onclick = () => editMarker(null, 'note');
  $('#menu').onclick = openMenu;
  try { if ('wakeLock' in navigator) { await navigator.wakeLock.request('screen'); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(() => {}); }); } } catch (e) { /* egal */ }
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
