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
  document.querySelectorAll('.toast').forEach(x => x.remove()); // immer nur die neueste Meldung zeigen
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}
const station = () => hunt.stations[st.idx];
/* Design: klassisch oder NORD-Ermittlungssoftware. L(klassisch, nord) wählt den passenden Text. */
const NORD = () => !!hunt && hunt.skin === 'nord';
const L = (classic, nord) => (NORD() ? nord : classic);
let introVideoUrl = null;
let isTestMode = false;
const saveState = () => SJ.db.set(stateKey, st);

function freshState() {
  return { idx: 0, phase: 'intro', introSeen: false, pendingSolve: false, start: null, end: null, penalty: 0, hints: {}, tools: [], frags: [], roles: [], log: [] };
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
  if (NORD()) setupNordSkin();
  else {
    document.documentElement.style.setProperty('--accent', hunt.theme.color);
    document.documentElement.style.setProperty('--bg', hunt.theme.bg);
  }
  document.title = hunt.title;
  $('#ttl').textContent = hunt.title;

  const q = new URLSearchParams(location.search);
  const isTest = q.get('hunt') === 'editor';
  isTestMode = isTest;
  st = (!q.get('fresh') && await SJ.db.get(stateKey)) || freshState();
  // „Diese Station testen“ aus dem Editor: Intro überspringen, direkt unterwegs zu dieser Station
  if (q.get('fresh') && q.get('start') != null && hunt.stations.length) {
    st.idx = Math.max(0, Math.min(+q.get('start') || 0, hunt.stations.length - 1));
    st.phase = 'travel'; st.introSeen = true; st.start = Date.now();
  }
  if (q.get('fresh')) { saveState(); history.replaceState(null, '', location.pathname + '?hunt=editor' + location.hash); }

  setupTabs();
  setupAdmin();
  if (isTest) setupTestBar();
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
  $('#prog').textContent = st.phase === 'intro' ? '' : st.phase === 'finale' ? L('Geschafft!', 'Fall gelöst') : `${L('Station', 'Einsatzort')} ${st.idx + 1}/${n}`;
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
  if (st && st.pendingSolve && st.phase === 'station' && station()) {
    st.pendingSolve = false;
    if (station().puzzle.type === 'qr') return solve();
  }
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
  if (NORD()) return viewNordIntro();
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

/* ------------------------------------------------------------ NORD: Design & Intro */
function setupNordSkin() {
  document.body.classList.add('skin-nord');
  const meta = $('meta[name=theme-color]'); if (meta) meta.content = '#06100c';
  const labels = { mission: ['📡', 'Einsatz'], tools: ['🧪', 'Labor'], team: ['🗂️', 'Akte'], sos: ['🆘', 'Notfall'] };
  $$('#tabbar button').forEach(b => { const l = labels[b.dataset.tab]; if (l) b.innerHTML = `<span class="ic">${l[0]}</span>${l[1]}`; });
  const sys = document.createElement('div'); sys.className = 'nord-sys'; sys.textContent = 'N.O.R.D. · Ermittlungssystem';
  $('#ttl').before(sys);
  const snow = document.createElement('div'); snow.className = 'snow'; document.body.appendChild(snow);
  // Video einmal als Blob bereitstellen (zuverlässiger auf iPhones als eine data-URL)
  const v = hunt.introMedia.video;
  if (v && v.startsWith('data:')) fetch(v).then(r => r.blob()).then(b => { introVideoUrl = URL.createObjectURL(b); }).catch(() => { introVideoUrl = v; });
  else if (v) introVideoUrl = v; // Dateiname neben index.html, z. B. intro.mp4
}

const NORD_BOOT = [
  'Verbindung zur Nordpol-Zentrale …',
  'Verschlüsselung Eiskristall-256 … ✓',
  'Agentenstatus: AKTIV ✓',
  'Einsatzteam identifiziert ✓',
  '⚠ Neue Nachricht · Priorität ROT',
];

/* Ablauf: boot (Login) → alert (Eilmeldung) → video → voice (Sprachnachricht) → fertig */
function runNordIntro(step = 'boot', onDone) {
  if ($('.nord-ov')) return;
  const im = hunt.introMedia;
  const ov = document.createElement('div'); ov.className = 'nord-ov';
  document.body.appendChild(ov);
  let video = null, timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const cleanup = () => {
    timers.forEach(clearTimeout); SJ.audio.stopAll(); SJ.audio.stopUrl();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
  };
  const finish = () => { cleanup(); ov.remove(); if (onDone) onDone(); };
  const skipBtn = '<button class="small ghost nord-skip" id="skip">Überspringen ›</button>';
  const wireSkip = () => { const b = $('#skip', ov); if (b) b.onclick = finish; };

  function boot() {
    ov.innerHTML = `<div class="nord-boot">
      <div class="nord-logo" id="logo">❄</div>
      <div class="nord-name">N.O.R.D.</div>
      <div class="nord-sub">Nordpol-Operations- &amp; Recherchedienst</div>
      <div class="nord-sub small">Ermittlungssystem · Freigabe nur für Agenten</div>
      <div class="term" id="term"></div>
      <div id="loginBox"><button class="primary big" id="login">🔐 Agentenzugang starten</button>
      <div class="small muted" style="margin-top:.8em">🔊 Ton am Handy laut stellen</div></div></div>`;
    setupAdmin($('#logo', ov));
    $('#login', ov).onclick = () => {
      SJ.audio.ac();
      $('#loginBox', ov).innerHTML = '';
      const term = $('#term', ov);
      NORD_BOOT.forEach((line, i) => later(() => {
        const d = document.createElement('div'); d.textContent = '> ' + line;
        if (i === NORD_BOOT.length - 1) d.className = 'red';
        term.appendChild(d); SJ.audio.tones(i === NORD_BOOT.length - 1 ? 'E5' : 'E6', 40);
      }, 300 + i * 750));
      later(alert, 300 + NORD_BOOT.length * 750 + 700);
    };
  }

  function alert() {
    const hasMedia = !!(introVideoUrl || im.audio || im.text.trim());
    if (!hasMedia) return finish();
    ov.innerHTML = `<div class="nord-alert">
      <div class="siren"></div>
      <div class="nord-tag red">⚠ ${SJ.esc(im.alert || 'Prioritätsnachricht')}</div>
      <h2>Eingehende Übertragung</h2>
      <p class="muted">Absender: ${SJ.esc(im.sender || 'NORD-Zentrale')} · Verschlüsselung aufgehoben</p>
      <button class="primary big pulse" id="open">▶ Nachricht öffnen</button></div>${skipBtn}`;
    wireSkip();
    SJ.audio.tones('A5 - E5 - A5 - E5', 10);
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
    $('#open', ov).onclick = () => { SJ.audio.stopAll(); introVideoUrl ? playVideo() : voice(); };
  }

  function playVideo() {
    ov.innerHTML = `<div class="nord-video"><video playsinline preload="auto"></video><div class="rec-dot">● LIVE</div></div>${skipBtn}`;
    wireSkip();
    video = $('video', ov);
    video.src = introVideoUrl;
    video.onended = voice;
    video.onerror = voice;
    // play() direkt im Tipp aufrufen, sonst blockieren manche Handys den Ton
    const p = video.play();
    if (p) p.catch(() => {
      const b = document.createElement('button'); b.className = 'primary big nord-playbtn'; b.textContent = '▶ Video abspielen';
      b.onclick = () => { b.remove(); video.play().catch(voice); };
      $('.nord-video', ov).appendChild(b);
    });
  }

  function voice() {
    if (!im.audio && !im.text.trim()) return finish();
    if (video) { video.onended = null; video.muted = true; video.loop = true; video.classList.add('bg'); video.play().catch(() => {}); }
    else ov.innerHTML = '';
    const box = document.createElement('div'); box.className = 'nord-voice';
    box.innerHTML = `<div class="nord-tag">📡 FUNKSPRUCH · ${SJ.esc(im.sender || 'NORD-Zentrale')}</div>
      <div class="wave">${Array.from({ length: 11 }, (_, i) => `<i style="animation-delay:${i * .09}s"></i>`).join('')}</div>
      <div id="vstat" class="small muted">Übertragung läuft …</div><div id="vbtn"></div>`;
    $$('.nord-video, .nord-voice', ov).forEach(x => { if (x.classList.contains('nord-voice')) x.remove(); });
    (video ? $('.nord-video', ov) : ov).appendChild(box);
    if (!video) { ov.insertAdjacentHTML('beforeend', skipBtn); wireSkip(); }
    const done = () => {
      const w = $('.wave', box); if (w) w.classList.add('off');
      $('#vstat', box).textContent = 'Übertragung beendet';
      $('#vbtn', box).innerHTML = `${im.text.trim() ? `<details class="transcript"><summary>Mitschrift anzeigen</summary><div class="story small">${SJ.rich(im.text)}</div></details>` : ''}
        <button class="primary big" id="vnext">Weiter zum Einsatzbefehl ›</button>
        <button class="ghost big small" id="vagain">↻ Nochmal anhören</button>`;
      $('#vnext', box).onclick = finish;
      $('#vagain', box).onclick = () => { $('#vbtn', box).innerHTML = ''; $('#vstat', box).textContent = 'Übertragung läuft …'; const w2 = $('.wave', box); if (w2) w2.classList.remove('off'); play(); };
    };
    const play = () => {
      if (im.audio) SJ.audio.playUrl(im.audio, done).catch(() => { if (im.text.trim()) SJ.audio.speak(im.text, done); else done(); });
      else SJ.audio.speak(im.text, done);
    };
    later(play, 400);
  }

  ({ boot, alert, video: playVideo, voice }[step] || boot)();
}

function startMission() {
  SJ.audio.ac(); // Audio freischalten (Browser verlangen einen Tipp)
  requestCompass().then(() => { st.start = st.start || Date.now(); st.phase = 'travel'; saveState(); render(); });
}

function viewNordIntro() {
  const im = hunt.introMedia;
  if (!st.introSeen) runNordIntro('boot', () => { st.introSeen = true; saveState(); render(); });
  view.innerHTML = `
    <div class="card story">
      <div class="nord-tag">EINSATZBEFEHL · AKTE ${SJ.esc(im.caseNo || '')} · STRENG GEHEIM</div>
      <h2>${SJ.esc(hunt.title)}</h2>
      <div class="muted" style="margin-top:-.4em;margin-bottom:.8em">${SJ.esc(hunt.subtitle)}</div>
      ${SJ.rich(hunt.intro)}</div>
    <div class="card small muted">Gleich fragt das Handy nach <b>Standort</b>, <b>Kompass</b> und <b>Kamera</b>. Alles erlauben – sonst funktionieren Ortung und Beweis-Scanner nicht. Ton laut lassen!</div>
    <button class="primary big" id="go">🚨 Einsatz starten</button>
    ${introVideoUrl || im.video || im.audio || im.text.trim() ? '<button class="ghost big small" id="again">▶ Video &amp; Funkspruch nochmal</button>' : ''}`;
  $('#go').onclick = startMission;
  if ($('#again')) $('#again').onclick = () => runNordIntro('alert');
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
      <div class="subdist" id="sub">${L('Suche GPS-Signal …', 'Peilsender sucht Signal …')}</div>` : ''}
    ${hasTarget && t.mode === 'hotcold' ? `
      <div class="hotcold"><div class="orb" id="orb">?</div></div>
      ${t.showDistance ? '<div class="dist" id="dist">…</div>' : ''}
      <div class="subdist" id="sub">Lauft los – die Farbe verrät, ob ihr näher kommt.</div>` : ''}
    <div class="gpsinfo" id="gpsinfo"></div>
    ${s.arrival === 'qr' ? `<button class="primary big" id="scan">🔳 ${L('QR-Code scannen', 'Beweis-Scanner öffnen')}</button>` : ''}
    ${s.arrival === 'gps' && hasCoords(s) && !hasTarget ? `<div class="subdist">${L('Die App merkt von selbst, wenn ihr angekommen seid. Lasst sie geöffnet.', 'Die Ortung meldet sich, sobald ihr am Einsatzort seid. Lasst die App geöffnet.')}</div>` : ''}
    ${s.arrival === 'button' || (s.arrival === 'gps' && !hasCoords(s)) ? `<button class="primary big" id="here">📍 ${L('Wir sind da!', 'Einsatzort erreicht')}</button>` : ''}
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
      if (sub) sub.textContent = heading != null ? L('Folgt dem Pfeil', 'Peilung aktiv – folgt dem Pfeil') :`Richtung ${SJ.geo.dir(b)} (${Math.round(b)}°) – Pfeil zeigt relativ zu Norden`;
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
  const ov = document.createElement('div'); ov.className = 'call' + (NORD() ? ' nord' : '');
  ov.innerHTML = `
    <div>${NORD() ? '<div class="nord-tag" style="margin-bottom:1.2em">NORD-FUNK · VERSCHLÜSSELTE VERBINDUNG</div>' : ''}<div class="avatar">${L('👤', '📡')}</div><div class="who">${SJ.esc(c.caller || 'Unbekannt')}</div><div class="status" id="cst">${L('eingehender Anruf …', 'eingehender Funkspruch …')}</div><div id="wave"></div></div>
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
      ${NORD() ? `<div class="nord-tag">EINSATZORT ${st.idx + 1} · AKTE ${SJ.esc(hunt.introMedia.caseNo || '')}</div>` : ''}
      <h2>${SJ.esc(s.title)}</h2>
      ${SJ.rich(s.content.text)}
    </div>
    ${s.call.enabled && (s.call.audio || s.call.text) ? `<div class="card small"><b>${L('📞', '📡')} ${SJ.esc(s.call.caller)}</b>
      ${s.call.text ? `<div class="muted" style="margin-top:.3em">${SJ.rich(s.call.text)}</div>` : ''}
      ${s.call.audio ? `<button class="small" id="replay" style="margin-top:.5em">▶ ${L('Anruf', 'Funkspruch')} nochmal anhören</button>` : ''}</div>` : ''}
    ${s.unlockTools.length ? `<div class="card small">🛠️ <b>${L('Neu unter „Werkzeuge“', 'Neu im Labor')}:</b> ${s.unlockTools.map(t => SJ.TOOLS[t]).join(', ')}</div>` : ''}
    ${signalCard(s)}
    <div class="card" id="pz">
      ${p.prompt ? `<p><b>${SJ.esc(p.prompt)}</b></p>` : ''}
      ${s.content.image ? `<img class="pz-img q" src="${s.content.image}" alt="Bild zur Frage"><div class="small muted center" style="margin-bottom:.8em">Antippen zum Vergrößern</div>` : ''}
      ${p.type === 'code' ? `<input id="ans" autocomplete="off" autocapitalize="characters" placeholder="Lösung eingeben" style="font-size:1.2em;text-align:center"><button class="primary big" id="chk">Prüfen</button>` : ''}
      ${p.type === 'qr' ? `<button class="primary big" id="scan">🔳 Gefundenen QR-Code scannen</button>` : ''}
      ${p.type === 'photo' ? `<label class="btn primary big" style="color:#1a1408">📷 Beweisfoto aufnehmen<input type="file" accept="image/*" capture="environment" id="photo" class="hidden"></label><div id="phPrev"></div>` : ''}
      ${p.type === 'none' ? `<button class="primary big" id="next">Weiter</button>` : ''}
    </div>
    ${s.hints.length ? `<div class="card" id="hintbox">
      ${s.hints.slice(0, used).map((h, i) => `<p><b>Hinweis ${i + 1}:</b> ${SJ.rich(h)}</p>`).join('')}
      ${used < s.hints.length ? `<button class="ghost big" id="hint">💡 ${L('Hinweis holen', 'Analyseabteilung fragen')}${hunt.hintPenaltyMin ? ` (+${hunt.hintPenaltyMin} Min.)` : ''}</button>` : ''}
    </div>` : ''}`;

  if ($('#replay')) $('#replay').onclick = () => SJ.audio.playUrl(s.call.audio);
  wireSignal(s);
  if ($('#chk')) {
    const check = () => {
      const v = $('#ans').value;
      if (SJ.checkAnswer(v, p.answers)) solve();
      else if (SJ.normRelease(v) && SJ.normRelease(v) === SJ.normRelease(s.releaseCode)) tryRelease(v);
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

/* Freigabe-Code: gibt die AKTUELLE Station frei (wie gelöst), z. B. wenn das Handy aus war oder etwas fehlt.
   Code-Teile und Rollen werden vergeben, damit das Finale aufgeht. Nach 3 Fehlversuchen 30 s Sperre. */
function tryRelease(raw) {
  const v = SJ.normRelease(raw);
  if (!v) return false;
  const now = Date.now();
  if (st.relLockUntil && now < st.relLockUntil) { toast(`Zu viele Fehlversuche – bitte ${Math.ceil((st.relLockUntil - now) / 1000)} Sekunden warten.`, 3000); return false; }
  const i = hunt.stations.findIndex(x => SJ.normRelease(x.releaseCode) === v);
  if (i < 0) {
    st.relFails = (st.relFails || 0) + 1;
    if (st.relFails >= 3) { st.relFails = 0; st.relLockUntil = now + 30000; }
    saveState(); toast('Dieser Freigabe-Code ist nicht gültig.', 2500); return false;
  }
  st.relFails = 0;
  if (st.phase === 'finale' || i < st.idx || (i === st.idx && st.phase === 'reward')) { toast(L('Diese Station ist schon gelöst.', 'Dieser Einsatzort ist schon abgeschlossen.'), 2500); return true; }
  if (i > st.idx) { toast(L('Dieser Code gehört zu einer späteren Station.', 'Dieser Code gehört zu einem späteren Einsatzort.'), 3000); return false; }
  // aktuelle Station freigeben
  clearOverlays(); stopNav();
  if (st.phase === 'intro') { st.introSeen = true; st.start = st.start || now; }
  for (const t of station().unlockTools) if (!st.tools.includes(t)) st.tools.push(t);
  st.pendingSolve = false;
  st.log.push({ t: now, released: i });
  st.phase = 'station'; tab = 'mission';
  toast(L('🔓 Freigegeben von der Spielleitung', '🔓 Die Zentrale hat den Einsatzort freigegeben'), 3500);
  solve();
  return true;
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
      ${NORD() ? '<div class="stamp ok">SPUR GESICHERT</div>' : '<div style="font-size:3em">✅</div><h2>Gelöst!</h2>'}
      ${s.reward.text ? `<p class="story">${SJ.rich(s.reward.text)}</p>` : ''}
      ${s.reward.fragment ? `<div class="frag">${SJ.esc(s.reward.fragment)}</div><p class="muted small">${L('Code-Teil gespeichert (siehe „Team“)', 'Teil des Befreiungscodes gesichert (siehe „Akte“)')}</p>` : ''}
    </div>
    ${roles.map(r => `<div class="card"><div class="muted small">${L('ROLLE ENTHÜLLT', 'AGENTENROLLE ENTSCHLÜSSELT')}</div><h3>${SJ.esc(r.name)} → ${SJ.esc(r.role)}</h3><div class="story">${SJ.rich(r.desc)}</div></div>`).join('')}
    <button class="primary big" id="cont">${st.idx + 1 < hunt.stations.length ? L('Weiter zur nächsten Station', 'Weiter zum nächsten Einsatzort') : L('Zum Finale!', 'Zum letzten Einsatz!')}</button>`;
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
      ${NORD() ? '<div class="stamp ok">FALL ABGESCHLOSSEN</div><div style="font-size:3.5em">🎅</div>' : '<div style="font-size:3.5em">🏆</div>'}
      ${SJ.rich(hunt.finale)}
    </div>
    ${st.frags.length ? `<div class="card"><div class="muted small">${L('EURE GESAMMELTEN CODE-TEILE', 'BEFREIUNGSCODE')}</div><div class="frags" style="margin-top:.5em">${st.frags.map(f => `<span>${SJ.esc(f.v)}</span>`).join('')}</div></div>` : ''}
    <div class="card small muted">Zeit: ${Math.floor(min / 60)} h ${min % 60} min${st.penalty ? ` (davon ${st.penalty} Strafminuten)` : ''}</div>`;
}

/* ------------------------------------------------------------ QR-Codes */
function handleCode(raw) {
  const code = SJ.extractCode(raw);
  const s = station();
  if (!s || !code) return;
  if (st.phase === 'travel' && s.arrival === 'qr' && SJ.qrMatch(raw, s.arrivalCode, s.arrivalAlias)) return arrive();
  const isSolve = s.puzzle.type === 'qr' && SJ.qrMatch(raw, s.puzzle.solveCode, s.puzzle.solveAlias);
  if (st.phase === 'station' && isSolve) return solve();
  // Lösungs-Code gefunden, bevor GPS die Ankunft erkannt hat: wer den Code hat, ist offensichtlich da
  if (st.phase === 'travel' && isSolve) { st.pendingSolve = true; return arrive(); }
  if (st.phase === 'call' && isSolve) { st.pendingSolve = true; saveState(); return toast('Code erkannt! Nehmt zuerst den Funkspruch an.'); }
  // Code einer späteren / früheren Station?
  const other = hunt.stations.findIndex(x => (x.arrival === 'qr' && SJ.qrMatch(raw, x.arrivalCode, x.arrivalAlias)) || (x.puzzle.type === 'qr' && SJ.qrMatch(raw, x.puzzle.solveCode, x.puzzle.solveAlias)));
  if (other > st.idx) toast('Dieser Code gehört zu einer späteren Station – noch zu früh!');
  else if (other === st.idx && st.phase === 'travel') toast('Diesen Code braucht ihr erst an der Station.');
  else if (other === st.idx && st.phase === 'call') toast('Nehmt zuerst den Anruf an.');
  else if (other >= 0) toast('Diesen Code habt ihr schon benutzt.');
  else toast(isTestMode ? `Unbekannter Code. Gelesen: „${String(raw).slice(0, 80)}“` : 'Unbekannter Code.', isTestMode ? 6000 : 2500);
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
  let stream = null, alive = true, frameNo = 0;
  const close = () => { alive = false; if (stream) stream.getTracks().forEach(t => t.stop()); ov.remove(); };
  $('#close', ov).onclick = close;
  $('#manual', ov).onclick = () => { const c = prompt('Code eingeben:'); if (c) { close(); onCode(c); } };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = stream; await video.play();
  } catch (e) { toast('Kamera nicht verfügbar – Code bitte eintippen.'); return; }
  const det = 'BarcodeDetector' in window ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
  const tick = async () => {
    if (!alive) return;
    if (video.readyState >= 2) {
      let txt = null;
      try {
        if (det) { const r = await det.detect(video); if (r[0]) txt = r[0].rawValue; }
        else {
          // abwechselnd verschiedene Größen und der mittlere Bildteil: so klappt es nah und fern, auch bei Stoff/Rauschen
          const vw = video.videoWidth, vh = video.videoHeight, n = frameNo++;
          const plan = [[480, 0], [640, 0], [360, 0], [480, 1], [800, 0], [640, 1]][n % 6];
          const inv = (n >> 1) % 2 ? 'invertFirst' : 'dontInvert';
          txt = plan[1] ? SJ.qrTry(video, vw * .2, vh * .2, vw * .6, vh * .6, plan[0], inv) : SJ.qrTry(video, 0, 0, vw, vh, plan[0], inv);
        }
      } catch (e) { /* weiter versuchen */ }
      if (txt) { if (navigator.vibrate) navigator.vibrate(100); close(); onCode(txt); return; }
    }
    setTimeout(tick, det ? 200 : 60);
  };
  tick();
}


/* ------------------------------------------------------------ Signal-Player (Station & Werkzeuge) */
let sigUntil = 0, sigSlow = false, sigTimer = null;
function signalCard(s, compact) {
  if (!s || s.signal.type === 'none') return '';
  return `<div class="card sigcard"><div class="row" style="align-items:center;flex-wrap:nowrap">
      <div style="flex:1"><b>🔊 Signal ${compact ? 'der Station' : 'empfangen'}</b>
      ${compact ? '' : `<div class="muted small">Beliebig oft abspielen – und gleichzeitig ${L('unter „Werkzeuge“', 'im „Labor“')} entschlüsseln.</div>`}</div>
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
/* Rätselbild der aktuellen Station auch im Labor zeigen (zum Entschlüsseln daneben) */
function puzzleImgCard(s) {
  if (!s || !s.content.image || st.phase !== 'station') return '';
  return `<div class="card">${s.puzzle.prompt ? `<p><b>${SJ.esc(s.puzzle.prompt)}</b></p>` : '<div class="muted small" style="margin-bottom:.4em">🖼 BILD ZUR FRAGE</div>'}<img class="pz-img" src="${s.content.image}" alt="Bild zur Frage"></div>`;
}

/* Bild antippen: Vollbild, nochmal antippen = doppelte Größe zum Absuchen, ✕ schließt */
document.addEventListener('click', e => {
  const im = e.target.closest && e.target.closest('img.pz-img'); if (!im) return;
  const ov = document.createElement('div'); ov.className = 'img-zoom';
  ov.innerHTML = `<button class="img-x" aria-label="Schließen">✕</button><div class="img-sc"><img src="${im.src}" alt=""></div><div class="img-hint">Antippen: vergrößern · ✕ schließt</div>`;
  document.body.appendChild(ov);
  const big = $('img', ov);
  big.onclick = () => ov.classList.toggle('z2');
  $('.img-x', ov).onclick = () => ov.remove();
});

function viewTools() {
  stopNav();
  if (!st.tools.length) {
    const cur0 = st.phase === 'station' ? station() : null;
    view.innerHTML = signalCard(cur0, true) + puzzleImgCard(cur0) + `<div class="card"><h2>${L('🛠️ Werkzeuge', '🧪 Labor')}</h2><p class="muted">${L('Noch keine Werkzeuge. Sie werden im Laufe der Mission freigeschaltet.', 'Noch keine Analysewerkzeuge. Die Zentrale schaltet sie im Laufe des Einsatzes frei.')}</p></div>`;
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
    morse: `<h3>Morse-Übersetzer</h3><textarea id="mIn" rows="2" placeholder="... --- ...  oder Text"></textarea><div class="mkeys2">
        <button data-m=".">·</button><button data-m="-">–</button><button data-m="del">⌫</button>
        <button data-m=" " class="small">Buchstabe fertig</button><button data-m=" / " class="small">Wort fertig</button></div>
      <div class="small muted">Mittippen: · kurz, – lang, nach jedem Buchstaben „Buchstabe fertig“, nach jedem Wort „Wort fertig“.</div><div class="tool-out" id="mOut"></div>
      <details style="margin-top:.6em"><summary>Morsetabelle</summary><div class="mtab">${Object.entries(SJ.cipher.MORSE).map(([k, v]) => `<div><b>${k}</b><span>${v.replace(/\./g, '·').replace(/-/g, '–')}</span></div>`).join('')}</div></details>`,
    reverse: `<h3>Rückwärts-Leser</h3><textarea id="rIn" rows="2"></textarea><div class="tool-out" id="rOut"></div>`,
    compass: `<h3>Kompass</h3><div class="dist" id="hdg">–</div><div class="subdist" id="hdgTxt">Handy flach halten</div><button class="small ghost" id="hdgOn">Kompass aktivieren</button>`,
  };
  const cur = st.phase === 'station' ? station() : null;
  view.innerHTML = signalCard(cur, true) + puzzleImgCard(cur) + st.tools.map(t => `<div class="card">${blocks[t] || ''}</div>`).join('');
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
    ${NORD() ? `<div class="card"><div class="nord-tag">EINSATZAKTE ${SJ.esc(hunt.introMedia.caseNo || '')} · STRENG GEHEIM</div><h2 style="margin-bottom:.2em">${SJ.esc(hunt.title)}</h2><div class="muted small">${SJ.esc(hunt.subtitle)}</div>
      ${hunt.introMedia.video || hunt.introMedia.audio || hunt.introMedia.text ? '<button class="ghost big small" id="replayIntro">▶ Video &amp; Funkspruch der Zentrale nochmal</button>' : ''}</div>` : ''}
    <div class="card"><h2>${L('🎒 Ausrüstung', '🎒 Material aus dem NORD-Sack')}</h2>
      ${hunt.items.length ? hunt.items.map(it => {
        const known = st.roles.includes(it.id);
        return `<div class="list-item"><div class="ico">${known ? '✨' : '❔'}</div><div><b>${SJ.esc(it.name)}</b><br>
          <span class="${known ? '' : 'muted'}">${known ? SJ.esc(it.role) : L('Rolle noch unbekannt …', 'Zweck noch nicht entschlüsselt …')}</span>
          ${known && it.desc ? `<div class="small muted">${SJ.rich(it.desc)}</div>` : ''}</div></div>`;
      }).join('') : '<p class="muted">Keine Gegenstände.</p>'}
    </div>
    <div class="card"><h3>${L('🔢 Gesammelte Code-Teile', '🔢 Befreiungscode (bisher)')}</h3>
      <div class="frags">${st.frags.length ? st.frags.map(f => `<span>${SJ.esc(f.v)}</span>`).join('') : '<span class="muted" style="border:0;background:none;font-weight:400;font-size:1em">noch keine</span>'}</div>
    </div>
    <div class="card"><h3>${L('📜 Bisherige Stationen', '📜 Einsatzprotokoll')}</h3>
      ${hunt.stations.slice(0, st.phase === 'finale' ? hunt.stations.length : st.idx).map((s, i) => `<details><summary>${i + 1}. ${SJ.esc(s.title)}</summary><div class="story small" style="margin:.5em 0">${SJ.rich(s.content.text)}</div></details>`).join('') || '<p class="muted">Noch keine.</p>'}
    </div>`;
  if ($('#replayIntro')) $('#replayIntro').onclick = () => runNordIntro('alert');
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
    ${st.phase !== 'finale' ? `<hr style="border-color:var(--line);margin:1em 0">
    <label><b>${L('🔓 Freigabe-Code der Spielleitung', '🔓 Freigabe-Code der Zentrale')}</b></label>
    <p class="small muted" style="margin:.2em 0 .5em">${L('Kommt ihr an einer Station nicht weiter, kann die Spielleitung sie per Code freigeben.', 'Hängt ihr an einem Einsatzort fest, kann die Zentrale ihn per Code freigeben.')}</p>
    <input id="rel" inputmode="numeric" autocomplete="off" placeholder="Code eingeben" style="font-size:1.3em;text-align:center;letter-spacing:.2em">
    <button class="primary big" id="relGo">Freigeben</button>` : ''}
    <button class="big" id="x">Schließen</button></div>`;
  document.body.appendChild(m);
  $('#x', m).onclick = () => m.remove();
  if ($('#relGo', m)) {
    const go = () => { if (tryRelease($('#rel', m).value)) m.remove(); else { $('#rel', m).select(); } };
    $('#relGo', m).onclick = go;
    $('#rel', m).onkeydown = e => { if (e.key === 'Enter') go(); };
  }
}

/* ------------------------------------------------------------ Spielleitung (Admin) */
function setupAdmin(el = $('#ttl')) {
  let taps = 0, tm = null;
  el.addEventListener('click', () => {
    taps++; clearTimeout(tm); tm = setTimeout(() => taps = 0, 1500);
    if (taps >= 5) { taps = 0; if (prompt('Admin-PIN:') === String(hunt.adminPin)) viewAdmin(); }
  });
}
function clearOverlays() {
  if (ringStop) ringStop(); SJ.audio.stopUrl(); SJ.audio.stopAll();
  $$('.call, .nord-ov').forEach(c => { $$('video', c).forEach(v => v.pause()); c.remove(); });
}

/* Testleiste (nur beim Testen aus dem Editor): Ankunft/Lösen/Weiter ohne Admin-PIN */
function setupTestBar() {
  document.body.classList.add('test-mode');
  const bar = document.createElement('div'); bar.className = 'testbar';
  bar.innerHTML = `<span>🧪 TEST v${SJ.VERSION}</span><button data-t="arr">📍 Ankunft</button><button data-t="solve">✅ Lösen</button><label class="tb">🖼 Code-Foto<input type="file" accept="image/*" hidden></label><button data-t="next">⏭ Nächste</button><button data-t="intro">🎬 Intro</button>`;
  document.body.appendChild(bar);
  // Code-Foto: ein Foto eines QR-Codes so prüfen, als hätte man ihn mit dem Scanner gescannt
  $('input', bar).onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    clearOverlays();
    if (st.phase === 'intro') { st.introSeen = true; st.start = st.start || Date.now(); st.phase = 'travel'; saveState(); }
    tab = 'mission'; render();
    toast('Lese Code aus Foto …');
    try {
      const r = await SJ.decodeQrImage(f);
      if (!r.codes.length) return toast('Auf dem Foto wurde kein QR-Code erkannt.', 4000);
      toast('Gelesen: „' + r.codes[0].slice(0, 60) + '“', 2000);
      setTimeout(() => handleCode(r.codes[0]), 900);
    } catch (err) { toast('Foto nicht lesbar: ' + err.message, 4000); }
  };
  bar.onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    const a = t.dataset.t;
    if (a === 'intro') { clearOverlays(); st = freshState(); saveState(); tab = 'mission'; return render(); }
    clearOverlays(); tab = 'mission';
    if (st.phase === 'intro') { st.introSeen = true; st.start = st.start || Date.now(); st.phase = 'travel'; }
    if (a === 'arr') {
      if (st.phase === 'travel') arrive(); else if (st.phase === 'call') { st.phase = 'station'; saveState(); render(); } else { toast('Ihr seid schon an der Station.'); render(); }
    } else if (a === 'solve') {
      if (!station() || st.phase === 'finale' || st.phase === 'reward') return render();
      for (const x of station().unlockTools) if (!st.tools.includes(x)) st.tools.push(x);
      st.phase = 'station'; solve();
    } else if (a === 'next') {
      stopNav();
      if (st.idx + 1 < hunt.stations.length) { st.idx++; st.phase = 'travel'; }
      else { st.phase = 'finale'; st.end = st.end || Date.now(); }
      saveState(); render();
    }
  };
}

function viewAdmin() {
  const m = document.createElement('div'); m.className = 'modal'; m.style.zIndex = 300;
  const s = station();
  m.innerHTML = `<div class="card"><h2>🔧 Spielleitung</h2>
    <p class="small muted">Phase: ${st.phase} · Station ${st.idx + 1} · App-Version ${SJ.VERSION}</p>
    ${s ? `<p class="small">Lösung: <code>${SJ.esc(s.puzzle.type === 'code' ? s.puzzle.answers : s.puzzle.type)}</code></p>` : ''}
    <button class="big" id="aArr">📍 Ankunft auslösen</button>
    <button class="big" id="aSolve">✅ Aktuelle Station lösen</button>
    ${s && st.phase === 'travel' && s.puzzle.type === 'qr' ? '<button class="big" id="aScan">🔳 Lösungs-Code schon jetzt scannen</button><p class="small muted" style="margin-top:-.3em">Falls GPS die Ankunft nicht erkennt: zählt als Ankunft + Lösung.</p>' : ''}
    <label>Zu Station springen</label>
    <select id="aJump">${hunt.stations.map((x, i) => `<option value="${i}" ${i === st.idx ? 'selected' : ''}>${i + 1}. ${SJ.esc(x.title)}</option>`).join('')}</select>
    <button class="big" id="aGo">Springen</button>
    <button class="big" id="aPen">Strafminuten zurücksetzen</button>
    <button class="big danger" id="aReset">Spiel komplett zurücksetzen</button>
    ${new URLSearchParams(location.search).get('hunt') !== 'editor' ? '<button class="big danger" id="aForget">Importiertes Spiel entfernen</button>' : ''}
    <button class="big" id="aX">Schließen</button></div>`;
  document.body.appendChild(m);
  const close = () => m.remove();
  const clearCall = clearOverlays;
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
  if ($('#aScan', m)) $('#aScan', m).onclick = () => { close(); tab = 'mission'; scanQr(handleCode); };
  $('#aGo', m).onclick = () => { clearCall(); st.idx = +$('#aJump', m).value; st.phase = 'travel'; st.start = st.start || Date.now(); st.end = null; saveState(); close(); tab = 'mission'; render(); };
  $('#aPen', m).onclick = () => { st.penalty = 0; saveState(); close(); render(); };
  $('#aReset', m).onclick = () => { if (confirm('Wirklich alles zurücksetzen?')) { clearCall(); st = freshState(); saveState(); close(); tab = 'mission'; render(); } };
  if ($('#aForget', m)) $('#aForget', m).onclick = async () => { await SJ.db.del('playerHunt'); location.reload(); };
}

/* ------------------------------------------------------------ Offline */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

document.addEventListener('pointerdown', () => { try { SJ.audio.ac(); } catch (e) { /* kein Audio */ } }, { passive: true });

init();
