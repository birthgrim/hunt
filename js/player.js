/* Spieler-App: führt das Team Station für Station durch die Schatzsuche */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = $('#view');

let hunt = null;
let st = null;          // Spielstand
let stateKey = 'state';
let tab = 'mission';
let pos = null;         // {lat,lng,acc}
let heading = null;     // Grad, 0 = Norden
let geoWatch = null;
let wakeLock = null;

function toast(msg, ms = 2500) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}
const station = () => hunt.stations[st.idx];
const saveState = () => SJ.db.set(stateKey, st);

function freshState() {
  return { idx: 0, phase: 'intro', start: null, end: null, penalty: 0, hints: {}, tools: [], frags: [], roles: [], log: [] };
}

/* ------------------------------------------------------------ Laden */
async function loadHunt() {
  const q = new URLSearchParams(location.search);
  if (q.get('hunt') === 'editor') {
    const h = await SJ.db.get('editorHunt');
    if (h) return { hunt: h, key: 'state:editor' };
  }
  const imported = await SJ.db.get('playerHunt');
  if (imported) return { hunt: imported, key: 'state:import' };
  try {
    const r = await fetch('hunt.json', { cache: 'no-cache' });
    if (r.ok) return { hunt: await r.json(), key: 'state:file' };
  } catch (e) { /* offline – Cache des Service Workers greift ggf. */ }
  return null;
}

async function init() {
  const res = await loadHunt();
  if (!res) return viewImport();
  hunt = SJ.normalizeHunt(res.hunt);
  stateKey = res.key + ':' + SJ.norm(hunt.title);
  document.documentElement.style.setProperty('--accent', hunt.theme.color);
  document.documentElement.style.setProperty('--bg', hunt.theme.bg);
  document.title = hunt.title;
  $('#ttl').textContent = hunt.title;

  const q = new URLSearchParams(location.search);
  st = (!q.get('fresh') && await SJ.db.get(stateKey)) || freshState();
  if (q.get('fresh')) { saveState(); history.replaceState(null, '', location.pathname + '?hunt=editor' + location.hash); }

  setupTabs();
  setupAdmin();
  setInterval(updateTop, 1000);
  handleHash();
  window.addEventListener('hashchange', handleHash);
  render();
}

function viewImport() {
  $('#tabbar').classList.add('hidden');
  view.innerHTML = `<div class="card"><h2>Keine Schatzsuche gefunden</h2>
    <p>Lade die <code>hunt.json</code> aus dem Editor:</p>
    <input type="file" accept=".json,application/json" id="imp"></div>`;
  $('#imp').onchange = async e => {
    try {
      const h = SJ.normalizeHunt(JSON.parse(await e.target.files[0].text()));
      await SJ.db.set('playerHunt', h); location.reload();
    } catch (err) { toast('Datei ungültig'); }
  };
}

/* ------------------------------------------------------------ Kopfzeile */
function elapsedMin() {
  if (!st.start) return 0;
  return ((st.end || Date.now()) - st.start) / 60000 + st.penalty;
}
function updateTop() {
  if (!hunt) return;
  const n = hunt.stations.length;
  const done = st.phase === 'finale' ? n : st.idx;
  $('#pbar').style.width = (n ? done / n * 100 : 0) + '%';
  $('#prog').textContent = st.phase === 'intro' ? '' : st.phase === 'finale' ? 'Geschafft!' : `Station ${st.idx + 1}/${n}`;
  const tm = $('#timer');
  if (!st.start) { tm.textContent = ''; return; }
  const fmt = m => { m = Math.max(0, m); const h = Math.floor(m / 60), mm = Math.floor(m % 60), ss = Math.floor(m * 60 % 60); return (h ? h + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0'); };
  if (hunt.timeLimitMin) {
    const left = hunt.timeLimitMin - elapsedMin();
    tm.textContent = (left <= 0 && !st.end ? '⏳ Zeit abgelaufen' : '⏳ ' + fmt(left)) + (st.penalty ? ` (+${st.penalty})` : '');
    tm.classList.toggle('low', left < 10);
  } else tm.textContent = '⏱ ' + fmt(elapsedMin()) + (st.penalty ? ` (+${st.penalty})` : '');
}

/* ------------------------------------------------------------ Tabs */
function setupTabs() {
  $$('#tabbar button').forEach(b => b.onclick = () => {
    if (b.dataset.tab === 'sos') return viewSos();
    tab = b.dataset.tab; render();
  });
}
function render() {
  $$('#tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  updateTop();
  if (tab === 'tools') return viewTools();
  if (tab === 'team') return viewTeam();
  viewMission();
}

/* ------------------------------------------------------------ Mission */
function viewMission() {
  stopNav();
  if (st.phase === 'intro') return viewIntro();
  if (st.phase === 'finale') return viewFinale();
  if (!station()) { st.phase = 'finale'; saveState(); return viewFinale(); }
  if (st.phase === 'travel') return viewTravel();
  if (st.phase === 'call') return viewCall();
  if (st.phase === 'station') return viewStation();
  if (st.phase === 'reward') return viewReward();
}

function viewIntro() {
  view.innerHTML = `
    <div class="card story"><h2>${SJ.esc(hunt.title)}</h2>
      <div class="muted" style="margin-top:-.4em;margin-bottom:.8em">${SJ.esc(hunt.subtitle)}</div>
      ${SJ.rich(hunt.intro)}</div>
    <div class="card small muted">Bevor es losgeht: Erlaubt der App gleich den Zugriff auf <b>Standort</b>, <b>Kompass</b> und <b>Kamera</b>. Ton am Handy laut stellen!</div>
    <button class="primary big" id="go">Mission starten</button>`;
  $('#go').onclick = async () => {
    SJ.audio.ac(); // Audio freischalten (Browser verlangen einen Tipp)
    await requestCompass();
    st.start = st.start || Date.now(); st.phase = 'travel'; saveState(); render();
  };
}

/* ------------------------------------------------------------ Anreise */
async function requestCompass() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      await DeviceOrientationEvent.requestPermission();
    }
  } catch (e) { /* abgelehnt – Pfeil zeigt dann relativ zu Norden */ }
  startCompass();
}
let compassOn = false;
function startCompass() {
  if (compassOn) return; compassOn = true;
  const onOri = e => {
    if (e.webkitCompassHeading != null) heading = e.webkitCompassHeading;
    else if (e.absolute && e.alpha != null) heading = (360 - e.alpha) % 360;
    else return;
    // Bildschirmdrehung berücksichtigen
    const so = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    heading = (heading + so + 360) % 360;
    updateNav();
  };
  if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', onOri);
  else window.addEventListener('deviceorientation', onOri);
}
function startGeo() {
  if (geoWatch != null || !navigator.geolocation) return;
  geoWatch = navigator.geolocation.watchPosition(p => {
    pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy };
    updateNav();
  }, err => {
    const el = $('#gpsinfo'); if (el) el.textContent = '⚠ Kein GPS: ' + err.message;
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
}
function stopNav() {
  // Unterwegs läuft das GPS weiter, auch wenn gerade „Werkzeuge“ oder „Team“ offen ist
  if (st && st.phase === 'travel' && needsGeo(station())) return;
  if (geoWatch != null) { navigator.geolocation.clearWatch(geoWatch); geoWatch = null; }
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}
const hasCoords = s => !!s && s.travel.lat != null && s.travel.lng != null;
const needsGeo = s => hasCoords(s) && (s.travel.mode !== 'text' || s.arrival === 'gps');
async function keepAwake() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* egal */ }
}

let hcStart = null, lastBuzz = 0;
function viewTravel() {
  const s = station(), t = s.travel;
  const hasTarget = hasCoords(s) && t.mode !== 'text';
  view.innerHTML = `
    ${t.text ? `<div class="card story">${SJ.rich(t.text)}</div>` : ''}
    ${hasTarget && t.mode === 'arrow' ? `
      <div class="nav-arrow"><div class="compass-ring"><span class="n" id="nmark">N</span><div class="arrow" id="arrow"></div></div></div>
      ${t.showDistance ? '<div class="dist" id="dist">…</div>' : ''}
      <div class="subdist" id="sub">Suche GPS-Signal …</div>` : ''}
    ${hasTarget && t.mode === 'hotcold' ? `
      <div class="hotcold"><div class="orb" id="orb">?</div></div>
      ${t.showDistance ? '<div class="dist" id="dist">…</div>' : ''}
      <div class="subdist" id="sub">Lauft los – die Farbe verrät, ob ihr näher kommt.</div>` : ''}
    <div class="gpsinfo" id="gpsinfo"></div>
    ${s.arrival === 'qr' ? '<button class="primary big" id="scan">🔳 QR-Code scannen</button>' : ''}
    ${s.arrival === 'gps' && hasCoords(s) && !hasTarget ? '<div class="subdist">Die App merkt von selbst, wenn ihr angekommen seid. Lasst sie geöffnet.</div>' : ''}
    ${s.arrival === 'button' || (s.arrival === 'gps' && !hasCoords(s)) ? '<button class="primary big" id="here">📍 Wir sind da!</button>' : ''}
    ${heading == null && hasTarget && t.mode === 'arrow' ? '<button class="ghost big small" id="cmp">🧭 Kompass aktivieren</button>' : ''}`;
  if (needsGeo(s)) { startGeo(); if (!wakeLock) keepAwake(); }
  if ($('#scan')) $('#scan').onclick = () => scanQr(handleCode);
  if ($('#here')) $('#here').onclick = arrive;
  if ($('#cmp')) $('#cmp').onclick = async () => { await requestCompass(); $('#cmp').remove(); };
  hcStart = null;
  updateNav();
}

function updateNav() {
  if (!st || st.phase !== 'travel') return;
  const s = station(); if (!s) return;
  const t = s.travel;
  if (!hasCoords(s) || !pos) return;
  const target = { lat: t.lat, lng: t.lng };
  const d = SJ.geo.dist(pos, target), b = SJ.geo.bearing(pos, target);
  if (s.arrival === 'gps' && d <= (t.radius || 25)) return arrive();
  if (tab !== 'mission') return;
  const info = $('#gpsinfo');
  if (info) info.textContent = `GPS-Genauigkeit ±${Math.round(pos.acc)} m`;
  const dist = $('#dist'); if (dist) dist.textContent = SJ.geo.fmt(d);

  if (t.mode === 'arrow') {
    const arrow = $('#arrow'), sub = $('#sub'), nm = $('#nmark');
    if (arrow) {
      const rot = heading != null ? b - heading : b;
      arrow.style.transform = `rotate(${rot}deg)`;
      if (nm) nm.style.display = heading != null ? 'none' : '';
      if (sub) sub.textContent = heading != null ? 'Folgt dem Pfeil' : `Richtung ${SJ.geo.dir(b)} (${Math.round(b)}°) – Pfeil zeigt relativ zu Norden`;
    }
  } else if (t.mode === 'hotcold') {
    if (hcStart == null) hcStart = Math.max(d, 50);
    const r = Math.max(0, Math.min(1, 1 - d / hcStart)); // 0 = kalt, 1 = heiß
    const hue = 210 - r * 210;
    const orb = $('#orb');
    if (orb) {
      orb.style.background = `radial-gradient(circle, hsl(${hue},90%,65%), hsl(${hue},85%,40%))`;
      orb.style.boxShadow = `0 0 ${20 + r * 60}px hsl(${hue},90%,55%)`;
      orb.textContent = d < 30 ? 'Glühend!' : r > .75 ? 'Heiß' : r > .5 ? 'Warm' : r > .25 ? 'Lau' : 'Kalt';
    }
    const now = Date.now(), gap = 400 + (1 - r) * 4000;
    if (navigator.vibrate && now - lastBuzz > gap) { navigator.vibrate(60 + r * 140); lastBuzz = now; }
  }
}

function arrive() {
  if (st.phase !== 'travel') return;
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  const s = station();
  for (const t of s.unlockTools) if (!st.tools.includes(t)) st.tools.push(t);
  st.phase = s.call.enabled ? 'call' : 'station';
  tab = 'mission';
  stopNav();
  saveState(); render();
}

/* ------------------------------------------------------------ Anruf */
let ringStop = null;
function viewCall() {
  if ($('.call')) return;
  const s = station(), c = s.call;
  const ov = document.createElement('div'); ov.className = 'call';
  ov.innerHTML = `
    <div><div class="avatar">👤</div><div class="who">${SJ.esc(c.caller || 'Unbekannt')}</div><div class="status" id="cst">eingehender Anruf …</div><div id="wave"></div></div>
    <div class="buttons" id="cbtn">
      <button class="round decline" id="dec">✆</button>
      <button class="round accept" id="acc">✆</button>
    </div>`;
  document.body.appendChild(ov);
  view.innerHTML = '';
  setupAdmin($('.avatar', ov)); // Spielleitung erreicht das Menü auch während eines Anrufs
  ringStop = SJ.audio.ring();
  $('#dec', ov).onclick = () => {
    ringStop(); $('#cst', ov).textContent = 'Abgelehnt … es klingelt gleich wieder.';
    setTimeout(() => { if (document.body.contains(ov)) { $('#cst', ov).textContent = 'eingehender Anruf …'; ringStop = SJ.audio.ring(); } }, 3500);
  };
  $('#acc', ov).onclick = () => {
    ringStop();
    $('#cst', ov).textContent = 'verbunden';
    $('#wave', ov).innerHTML = '<div class="wave">' + Array.from({ length: 9 }, (_, i) => `<i style="animation-delay:${i * .1}s"></i>`).join('') + '</div>';
    $('#cbtn', ov).innerHTML = '<button class="round decline" id="hang">✆</button>';
    const done = () => { $('#cst', ov).textContent = 'Anruf beendet'; const w = $('.wave', ov); if (w) w.remove(); };
    if (c.audio) SJ.audio.playUrl(c.audio, done).catch(() => { if (c.text) SJ.audio.speak(c.text, done); });
    else if (c.text) SJ.audio.speak(c.text, done);
    else done();
    $('#hang', ov).onclick = () => {
      SJ.audio.stopUrl(); if ('speechSynthesis' in window) speechSynthesis.cancel();
      ov.remove(); st.phase = 'station';
      st.log.push({ t: Date.now(), call: s.id });
      saveState(); render();
    };
  };
}

/* ------------------------------------------------------------ Station */
function viewStation() {
  const s = station(), p = s.puzzle;
  const used = st.hints[s.id] || 0;
  view.innerHTML = `
    <div class="card story">
      <h2>${SJ.esc(s.title)}</h2>
      ${SJ.rich(s.content.text)}
      ${s.content.image ? `<img src="${s.content.image}" alt="">` : ''}
    </div>
    ${s.call.enabled && (s.call.audio || s.call.text) ? `<div class="card small"><b>📞 ${SJ.esc(s.call.caller)}</b>
      ${s.call.text ? `<div class="muted" style="margin-top:.3em">${SJ.rich(s.call.text)}</div>` : ''}
      ${s.call.audio ? '<button class="small" id="replay" style="margin-top:.5em">▶ Anruf nochmal anhören</button>' : ''}</div>` : ''}
    ${s.unlockTools.length ? `<div class="card small">🛠️ <b>Neu unter „Werkzeuge“:</b> ${s.unlockTools.map(t => SJ.TOOLS[t]).join(', ')}</div>` : ''}
    ${signalCard(s)}
    <div class="card" id="pz">
      ${p.prompt ? `<p><b>${SJ.esc(p.prompt)}</b></p>` : ''}
      ${p.type === 'code' ? `<input id="ans" autocomplete="off" autocapitalize="characters" placeholder="Lösung eingeben" style="font-size:1.2em;text-align:center"><button class="primary big" id="chk">Prüfen</button>` : ''}
      ${p.type === 'qr' ? `<button class="primary big" id="scan">🔳 Gefundenen QR-Code scannen</button>` : ''}
      ${p.type === 'photo' ? `<label class="btn primary big" style="color:#1a1408">📷 Beweisfoto aufnehmen<input type="file" accept="image/*" capture="environment" id="photo" class="hidden"></label><div id="phPrev"></div>` : ''}
      ${p.type === 'none' ? `<button class="primary big" id="next">Weiter</button>` : ''}
    </div>
    ${s.hints.length ? `<div class="card" id="hintbox">
      ${s.hints.slice(0, used).map((h, i) => `<p><b>Hinweis ${i + 1}:</b> ${SJ.rich(h)}</p>`).join('')}
      ${used < s.hints.length ? `<button class="ghost big" id="hint">💡 Hinweis holen${hunt.hintPenaltyMin ? ` (+${hunt.hintPenaltyMin} Min.)` : ''}</button>` : ''}
    </div>` : ''}`;

  if ($('#replay')) $('#replay').onclick = () => SJ.audio.playUrl(s.call.audio);
  wireSignal(s);
  if ($('#chk')) {
    const check = () => {
      const v = $('#ans').value;
      if (SJ.checkAnswer(v, p.answers)) solve();
      else { const pz = $('#pz'); pz.classList.remove('shake'); void pz.offsetWidth; pz.classList.add('shake'); if (navigator.vibrate) navigator.vibrate(300); st.log.push({ t: Date.now(), wrong: v }); saveState(); }
    };
    $('#chk').onclick = check;
    $('#ans').onkeydown = e => { if (e.key === 'Enter') check(); };
  }
  if ($('#scan')) $('#scan').onclick = () => scanQr(handleCode);
  if ($('#photo')) $('#photo').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    $('#phPrev').innerHTML = `<img src="${URL.createObjectURL(f)}" style="max-width:100%;border-radius:10px;margin-top:.6em"><button class="primary big" id="phOk">Foto passt – weiter!</button>`;
    $('#phOk').onclick = solve;
  };
  if ($('#next')) $('#next').onclick = solve;
  if ($('#hint')) $('#hint').onclick = () => {
    if (!confirm(hunt.hintPenaltyMin ? `Hinweis kostet ${hunt.hintPenaltyMin} Strafminuten. Sicher?` : 'Hinweis anzeigen?')) return;
    st.hints[s.id] = used + 1; st.penalty += hunt.hintPenaltyMin || 0; saveState(); render();
  };
}

function solve() {
  const s = station();
  if (st.phase !== 'station') return;
  st.frags = st.frags.filter(f => f.st !== st.idx); // nie doppelt, auch wenn die Spielleitung zurückspringt
  if (s.reward.fragment) st.frags.push({ st: st.idx, v: s.reward.fragment });
  st.frags.sort((a, b) => a.st - b.st);
  for (const r of (s.reward.reveal || [])) if (!st.roles.includes(r)) st.roles.push(r);
  st.phase = 'reward'; saveState();
  if (navigator.vibrate) navigator.vibrate([100, 50, 100, 50, 300]);
  render();
}

function viewReward() {
  const s = station();
  const roles = (s.reward.reveal || []).map(id => hunt.items.find(i => i.id === id)).filter(Boolean);
  view.innerHTML = `
    <div class="card reward">
      <div style="font-size:3em">✅</div>
      <h2>Gelöst!</h2>
      ${s.reward.text ? `<p class="story">${SJ.rich(s.reward.text)}</p>` : ''}
      ${s.reward.fragment ? `<div class="frag">${SJ.esc(s.reward.fragment)}</div><p class="muted small">Code-Teil gespeichert (siehe „Team“)</p>` : ''}
    </div>
    ${roles.map(r => `<div class="card"><div class="muted small">ROLLE ENTHÜLLT</div><h3>${SJ.esc(r.name)} → ${SJ.esc(r.role)}</h3><div class="story">${SJ.rich(r.desc)}</div></div>`).join('')}
    <button class="primary big" id="cont">${st.idx + 1 < hunt.stations.length ? 'Weiter zur nächsten Station' : 'Zum Finale!'}</button>`;
  $('#cont').onclick = () => {
    st.idx++;
    if (st.idx >= hunt.stations.length) { st.phase = 'finale'; st.end = st.end || Date.now(); }
    else st.phase = 'travel';
    saveState(); render(); window.scrollTo(0, 0);
  };
}

function viewFinale() {
  st.end = st.end || Date.now(); saveState();
  const min = Math.round(elapsedMin());
  view.innerHTML = `
    <div class="card reward story">
      <div style="font-size:3.5em">🏆</div>
      ${SJ.rich(hunt.finale)}
    </div>
    ${st.frags.length ? `<div class="card"><div class="muted small">EURE GESAMMELTEN CODE-TEILE</div><div class="frags" style="margin-top:.5em">${st.frags.map(f => `<span>${SJ.esc(f.v)}</span>`).join('')}</div></div>` : ''}
    <div class="card small muted">Zeit: ${Math.floor(min / 60)} h ${min % 60} min${st.penalty ? ` (davon ${st.penalty} Strafminuten)` : ''}</div>`;
}

/* ------------------------------------------------------------ QR-Codes */
function handleCode(raw) {
  const code = SJ.extractCode(raw);
  const s = station();
  if (!s || !code) return;
  if (st.phase === 'travel' && s.arrival === 'qr' && code === s.arrivalCode.toUpperCase()) return arrive();
  if (st.phase === 'station' && s.puzzle.type === 'qr' && code === s.puzzle.solveCode.toUpperCase()) return solve();
  // Code einer späteren / früheren Station?
  const other = hunt.stations.findIndex(x => (x.arrival === 'qr' && x.arrivalCode.toUpperCase() === code) || (x.puzzle.type === 'qr' && x.puzzle.solveCode.toUpperCase() === code));
  if (other > st.idx) toast('Dieser Code gehört zu einer späteren Station – noch zu früh!');
  else if (other === st.idx && st.phase === 'travel') toast('Diesen Code braucht ihr erst an der Station. Sucht zuerst den Ankunfts-Code.');
  else if (other === st.idx && st.phase === 'call') toast('Nehmt zuerst den Anruf an.');
  else if (other >= 0) toast('Diesen Code habt ihr schon benutzt.');
  else toast('Unbekannter Code.');
}
function handleHash() {
  const m = /code=([A-Za-z0-9]+)/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (st.phase === 'intro') { toast('Startet zuerst die Mission!'); return; }
  tab = 'mission';
  handleCode(m[1]);
}

async function scanQr(onCode) {
  const ov = document.createElement('div'); ov.className = 'scanner';
  ov.innerHTML = `<video playsinline muted></video><div class="frame"></div>
    <div class="bar"><button id="manual">⌨️ Code eintippen</button><button class="danger" id="close">Abbrechen</button></div>`;
  document.body.appendChild(ov);
  const video = $('video', ov);
  let stream = null, alive = true;
  const close = () => { alive = false; if (stream) stream.getTracks().forEach(t => t.stop()); ov.remove(); };
  $('#close', ov).onclick = close;
  $('#manual', ov).onclick = () => { const c = prompt('Code eingeben:'); if (c) { close(); onCode(c); } };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = stream; await video.play();
  } catch (e) { toast('Kamera nicht verfügbar – Code bitte eintippen.'); return; }
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
  const det = 'BarcodeDetector' in window ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
  const tick = async () => {
    if (!alive) return;
    if (video.readyState >= 2) {
      let txt = null;
      try {
        if (det) { const r = await det.detect(video); if (r[0]) txt = r[0].rawValue; }
        else {
          const w = Math.min(640, video.videoWidth), h = Math.round(video.videoHeight * w / video.videoWidth);
          canvas.width = w; canvas.height = h; ctx.drawImage(video, 0, 0, w, h);
          const r = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
          if (r) txt = r.data;
        }
      } catch (e) { /* weiter versuchen */ }
      if (txt) { if (navigator.vibrate) navigator.vibrate(100); close(); onCode(txt); return; }
    }
    setTimeout(tick, 200);
  };
  tick();
}


/* ------------------------------------------------------------ Signal-Player (Station & Werkzeuge) */
let sigUntil = 0, sigSlow = false, sigTimer = null;
function signalCard(s, compact) {
  if (!s || s.signal.type === 'none') return '';
  return `<div class="card sigcard"><div class="row" style="align-items:center;flex-wrap:nowrap">
      <div style="flex:1"><b>🔊 Signal ${compact ? 'der Station' : 'empfangen'}</b>
      ${compact ? '' : '<div class="muted small">Beliebig oft abspielen – und gleichzeitig unter „Werkzeuge“ entschlüsseln.</div>'}</div>
      <div class="lamp" style="flex:none"></div></div>
    <div class="row" style="margin-top:.5em">
      <button class="primary sigbtn" style="flex:2">▶ Abspielen</button>
      <label class="inline" style="flex:1;margin:0"><input type="checkbox" class="sigslow" ${sigSlow ? 'checked' : ''}> langsam</label>
    </div></div>`;
}
function updateSigUi() {
  const on = Date.now() < sigUntil;
  $$('.sigbtn').forEach(b => b.textContent = on ? '■ Stopp' : '▶ Abspielen');
}
function wireSignal(s) {
  if (!s || s.signal.type === 'none') return;
  SJ.audio.onBeep = v => $$('.lamp').forEach(l => l.classList.toggle('on', v));
  $$('.sigslow').forEach(c => c.onchange = () => { sigSlow = c.checked; $$('.sigslow').forEach(x => x.checked = sigSlow); });
  $$('.sigbtn').forEach(b => b.onclick = () => {
    SJ.audio.ac();
    const wasOn = Date.now() < sigUntil;
    SJ.audio.stopAll(); sigUntil = 0; clearTimeout(sigTimer);
    if (!wasOn) {
      const end = SJ.audio.signal(s.signal, null, sigSlow);
      sigUntil = Date.now() + end * 1000 + 150;
      sigTimer = setTimeout(updateSigUi, end * 1000 + 200);
    }
    updateSigUi();
  });
  updateSigUi();
}

/* ------------------------------------------------------------ Werkzeuge */
function viewTools() {
  stopNav();
  if (!st.tools.length) {
    const cur0 = st.phase === 'station' ? station() : null;
    view.innerHTML = signalCard(cur0, true) + `<div class="card"><h2>🛠️ Werkzeuge</h2><p class="muted">Noch keine Werkzeuge. Sie werden im Laufe der Mission freigeschaltet.</p></div>`;
    wireSignal(cur0);
    return;
  }
  const blocks = {
    caesar: `<h3>Caesar-Scheibe</h3><textarea id="cIn" rows="2" placeholder="Geheimtext"></textarea>
      <label>Verschiebung: <b id="cv">0</b></label><input type="range" id="cK" min="0" max="25" value="0">
      <div class="wheel" id="wheel"></div><div class="tool-out" id="cOut"></div>`,
    atbash: `<h3>Atbash (A↔Z, B↔Y …)</h3><textarea id="aIn" rows="2" placeholder="Geheimtext"></textarea><div class="tool-out" id="aOut"></div>`,
    vigenere: `<h3>Vigenère</h3><textarea id="vIn" rows="2" placeholder="Geheimtext"></textarea><label>Schlüsselwort</label><input id="vK" autocapitalize="characters"><div class="tool-out" id="vOut"></div>`,
    a1z26: `<h3>Zahlen ↔ Buchstaben (A=1 … Z=26)</h3><textarea id="nIn" rows="2" placeholder="z. B. 19-3-8-1-20-26 oder Text"></textarea><div class="tool-out" id="nOut"></div>`,
    morse: `<h3>Morse-Übersetzer</h3><textarea id="mIn" rows="2" placeholder="... --- ...  oder Text"></textarea><div class="row mkeys" style="margin-top:.4em">
        <button data-m=".">·</button><button data-m="-">–</button><button data-m=" " class="small">Buchst.</button><button data-m=" / " class="small">Wort</button><button data-m="del" class="small">⌫</button></div>
      <div class="small muted">Mittippen: · kurz, – lang, „Buchst.“ nach jedem Buchstaben, „Wort“ nach jedem Wort.</div><div class="tool-out" id="mOut"></div>
      <details style="margin-top:.6em"><summary>Morsetabelle</summary><div class="wheel">${Object.entries(SJ.cipher.MORSE).map(([k, v]) => `<div><b>${k}</b>${v}</div>`).join('')}</div></details>`,
    reverse: `<h3>Rückwärts-Leser</h3><textarea id="rIn" rows="2"></textarea><div class="tool-out" id="rOut"></div>`,
    compass: `<h3>Kompass</h3><div class="dist" id="hdg">–</div><div class="subdist" id="hdgTxt">Handy flach halten</div><button class="small ghost" id="hdgOn">Kompass aktivieren</button>`,
  };
  const cur = st.phase === 'station' ? station() : null;
  view.innerHTML = signalCard(cur, true) + st.tools.map(t => `<div class="card">${blocks[t] || ''}</div>`).join('');
  wireSignal(cur);
  const on = (id, fn) => { const el = $('#' + id); if (el) el.addEventListener('input', fn); };
  const c = SJ.cipher;
  const caesar = () => {
    const k = +$('#cK').value; $('#cv').textContent = k;
    $('#cOut').textContent = c.caesar($('#cIn').value, -k);
    $('#wheel').innerHTML = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(ch => `<div>${ch}<b>${c.caesar(ch, -k)}</b></div>`).join('');
  };
  if ($('#cK')) { on('cIn', caesar); on('cK', caesar); caesar(); }
  on('aIn', () => { $('#aOut').textContent = c.atbash($('#aIn').value); });
  const vig = () => { $('#vOut').textContent = c.vigenere($('#vIn').value, $('#vK').value, true); };
  on('vIn', vig); on('vK', vig);
  on('nIn', () => { const v = $('#nIn').value; $('#nOut').textContent = /\d/.test(v) ? c.fromNumbers(v) : c.toNumbers(v); });
  const morseUpd = () => { const v = $('#mIn').value; $('#mOut').textContent = /^[\s.\-·•–—_/]+$/.test(v) ? c.fromMorse(v) : c.toMorse(v); };
  on('mIn', morseUpd);
  $$('.mkeys button').forEach(b => b.onclick = () => {
    const t = $('#mIn'); t.value = b.dataset.m === 'del' ? t.value.replace(/( \/ |.)$/, '') : t.value + b.dataset.m; morseUpd();
  });
  on('rIn', () => { $('#rOut').textContent = c.reverse($('#rIn').value); });
  if ($('#hdg')) {
    const upd = () => { if (heading != null && $('#hdg')) { $('#hdg').textContent = Math.round(heading) + '°'; $('#hdgTxt').textContent = 'Richtung ' + SJ.geo.dir(heading); } };
    window.addEventListener('deviceorientation', upd); window.addEventListener('deviceorientationabsolute', upd);
    $('#hdgOn').onclick = async () => { await requestCompass(); $('#hdgOn').remove(); };
    if (heading != null) $('#hdgOn').remove();
    upd();
  }
}

/* ------------------------------------------------------------ Team */
function viewTeam() {
  stopNav();
  view.innerHTML = `
    <div class="card"><h2>🎒 Ausrüstung</h2>
      ${hunt.items.length ? hunt.items.map(it => {
        const known = st.roles.includes(it.id);
        return `<div class="list-item"><div class="ico">${known ? '✨' : '❔'}</div><div><b>${SJ.esc(it.name)}</b><br>
          <span class="${known ? '' : 'muted'}">${known ? SJ.esc(it.role) : 'Rolle noch unbekannt …'}</span>
          ${known && it.desc ? `<div class="small muted">${SJ.rich(it.desc)}</div>` : ''}</div></div>`;
      }).join('') : '<p class="muted">Keine Gegenstände.</p>'}
    </div>
    <div class="card"><h3>🔢 Gesammelte Code-Teile</h3>
      <div class="frags">${st.frags.length ? st.frags.map(f => `<span>${SJ.esc(f.v)}</span>`).join('') : '<span class="muted" style="border:0;background:none;font-weight:400;font-size:1em">noch keine</span>'}</div>
    </div>
    <div class="card"><h3>📜 Bisherige Stationen</h3>
      ${hunt.stations.slice(0, st.phase === 'finale' ? hunt.stations.length : st.idx).map((s, i) => `<details><summary>${i + 1}. ${SJ.esc(s.title)}</summary><div class="story small" style="margin:.5em 0">${SJ.rich(s.content.text)}</div></details>`).join('') || '<p class="muted">Noch keine.</p>'}
    </div>`;
}

/* ------------------------------------------------------------ Notfall */
function viewSos() {
  const m = document.createElement('div'); m.className = 'modal';
  const tel = (hunt.emergencyPhone || '').replace(/[^\d+]/g, '');
  m.innerHTML = `<div class="card"><h2>🆘 Notfall</h2>
    <p>Wenn etwas passiert ist, jemand verloren gegangen ist oder ihr nicht weiterwisst:</p>
    ${tel ? `<a class="btn primary big" href="tel:${tel}">📞 Eltern anrufen</a>` : '<p class="muted">Keine Nummer hinterlegt.</p>'}
    <p class="small muted">Bei echten Notfällen: <a href="tel:112">112</a></p>
    ${pos ? `<p class="small muted">Euer Standort: ${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}</p>` : ''}
    <button class="big" id="x">Schließen</button></div>`;
  document.body.appendChild(m);
  $('#x', m).onclick = () => m.remove();
}

/* ------------------------------------------------------------ Spielleitung (Admin) */
function setupAdmin(el = $('#ttl')) {
  let taps = 0, tm = null;
  el.addEventListener('click', () => {
    taps++; clearTimeout(tm); tm = setTimeout(() => taps = 0, 1500);
    if (taps >= 5) { taps = 0; if (prompt('Admin-PIN:') === String(hunt.adminPin)) viewAdmin(); }
  });
}
function viewAdmin() {
  const m = document.createElement('div'); m.className = 'modal'; m.style.zIndex = 300;
  const s = station();
  m.innerHTML = `<div class="card"><h2>🔧 Spielleitung</h2>
    <p class="small muted">Phase: ${st.phase} · Station ${st.idx + 1}</p>
    ${s ? `<p class="small">Lösung: <code>${SJ.esc(s.puzzle.type === 'code' ? s.puzzle.answers : s.puzzle.type)}</code></p>` : ''}
    <button class="big" id="aArr">📍 Ankunft auslösen</button>
    <button class="big" id="aSolve">✅ Aktuelle Station lösen</button>
    <label>Zu Station springen</label>
    <select id="aJump">${hunt.stations.map((x, i) => `<option value="${i}" ${i === st.idx ? 'selected' : ''}>${i + 1}. ${SJ.esc(x.title)}</option>`).join('')}</select>
    <button class="big" id="aGo">Springen</button>
    <button class="big" id="aPen">Strafminuten zurücksetzen</button>
    <button class="big danger" id="aReset">Spiel komplett zurücksetzen</button>
    ${new URLSearchParams(location.search).get('hunt') !== 'editor' ? '<button class="big danger" id="aForget">Importiertes Spiel entfernen</button>' : ''}
    <button class="big" id="aX">Schließen</button></div>`;
  document.body.appendChild(m);
  const close = () => m.remove();
  const clearCall = () => { if (ringStop) ringStop(); SJ.audio.stopUrl(); $$('.call').forEach(c => c.remove()); };
  $('#aX', m).onclick = close;
  $('#aArr', m).onclick = () => { close(); if (st.phase === 'intro') { st.start = Date.now(); st.phase = 'travel'; } tab = 'mission'; arrive(); };
  $('#aSolve', m).onclick = () => {
    close(); clearCall(); tab = 'mission';
    if (!station() || st.phase === 'finale') return render();
    if (st.phase === 'reward') return render();
    if (st.phase === 'intro') st.start = st.start || Date.now();
    for (const t of station().unlockTools) if (!st.tools.includes(t)) st.tools.push(t);
    st.phase = 'station'; solve();
  };
  $('#aGo', m).onclick = () => { clearCall(); st.idx = +$('#aJump', m).value; st.phase = 'travel'; st.start = st.start || Date.now(); st.end = null; saveState(); close(); tab = 'mission'; render(); };
  $('#aPen', m).onclick = () => { st.penalty = 0; saveState(); close(); render(); };
  $('#aReset', m).onclick = () => { if (confirm('Wirklich alles zurücksetzen?')) { clearCall(); st = freshState(); saveState(); close(); tab = 'mission'; render(); } };
  if ($('#aForget', m)) $('#aForget', m).onclick = async () => { await SJ.db.del('playerHunt'); location.reload(); };
}

/* ------------------------------------------------------------ Offline */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

document.addEventListener('pointerdown', () => { try { SJ.audio.ac(); } catch (e) { /* kein Audio */ } }, { passive: true });

init();
