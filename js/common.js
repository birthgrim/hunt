/* Gemeinsame Funktionen für Editor und Spieler-App
 * Speicher (IndexedDB), Geo-Mathematik, Chiffren, Audio (Morse, Töne, DTMF, Stimmeffekte)
 */
'use strict';

const SJ = {};

/* ---------------------------------------------------------------- Speicher */
SJ.db = (() => {
  let dbp = null;
  function open() {
    if (!dbp) {
      dbp = new Promise((res, rej) => {
        const r = indexedDB.open('schatzsuche', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    return dbp;
  }
  async function tx(mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode);
      const req = fn(t.objectStore('kv'));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  }
  return {
    get: key => tx('readonly', s => s.get(key)),
    set: (key, val) => tx('readwrite', s => s.put(val, key)),
    del: key => tx('readwrite', s => s.delete(key)),
  };
})();

/* ---------------------------------------------------------------- Datenmodell */
SJ.uid = () => Math.random().toString(36).slice(2, 8);
SJ.code = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');

SJ.newHunt = () => ({
  version: 1,
  title: 'Neue Schatzsuche',
  subtitle: 'Live-Escape-Geburtstag',
  intro: 'Willkommen, Team! Hier beginnt eure Mission …',
  finale: 'Geschafft! Ihr habt den Schatz gefunden.',
  appUrl: '',
  adminPin: '1234',
  emergencyPhone: '',
  markers: [],
  track: [],
  hintPenaltyMin: 2,
  timeLimitMin: 0,
  theme: { color: '#f5b942', bg: '#14171f' },
  skin: 'classic',            // classic | nord (Ermittlungssoftware des Nordpol-Geheimdienstes)
  // Intro vor dem Start: Video + Sprachnachricht (optional, v. a. für das NORD-Design)
  introMedia: { video: null, audio: null, effect: 'radio', sender: 'NORD-Zentrale', text: '', alert: 'CODE ROT – Prioritätsnachricht der Zentrale', caseNo: 'NP-1912' },
  items: [],
  stations: [],
});

SJ.SKINS = { classic: 'Klassisch (Schatzsuche)', nord: 'N.O.R.D. – Ermittlungssoftware des Nordpol-Geheimdienstes' };

SJ.newStation = (n = 1) => ({
  id: SJ.uid(),
  title: 'Station ' + n,
  planNote: '',               // Notiz der Spielleitung (z. B. aus dem Planungsmodus)
  // Anreise zur Station
  travel: {
    text: '',                 // Wegbeschreibung / Story-Text unterwegs
    mode: 'arrow',            // arrow | hotcold | text
    lat: null, lng: null,
    radius: 25,               // Meter
    showDistance: true,
  },
  // Wie wird die Ankunft erkannt?
  arrival: 'gps',             // gps | qr | button
  arrivalCode: SJ.code(),     // QR-Code für Ankunft
  arrivalAlias: '',           // optional: Inhalt eines fremden QR-Codes, der ebenfalls als Ankunft zählt
  arrivalAliasImg: null,      // kleines Vorschaubild des fotografierten Codes (nur zur Erinnerung im Editor)
  // Anruf bei Ankunft
  call: { enabled: false, caller: 'Unbekannt', audio: null, text: '', effect: 'none' },
  // Inhalt an der Station
  content: { text: '', image: null },
  signal: { type: 'none', payload: '', speed: 15 }, // none | morse | tones | dtmf
  unlockTools: [],
  // Rätsel / Aufgabe
  puzzle: { type: 'none', answers: '', prompt: '', solveCode: SJ.code(), solveAlias: '', solveAliasImg: null }, // none | code | qr | photo
  hints: [],
  // Belohnung
  reward: { text: '', fragment: '' },
});

SJ.MARKER_TYPES = { hide: { icon: '📦', name: 'Versteck' }, note: { icon: '📝', name: 'Notiz' } };

/* Prüft ein Spiel auf Lücken und Widersprüche – für Editor und Planungsmodus */
SJ.validate = h => {
  const out = [], add = (level, where, msg, st) => out.push({ level, where, msg, st });
  if (!h.stations.length) add('err', 'Spiel', 'Es gibt noch keine Station.');
  if (!h.emergencyPhone) add('warn', 'Spiel', 'Keine Notfall-Telefonnummer eingetragen.');
  const needsQr = h.stations.some(s => s.arrival === 'qr' || s.puzzle.type === 'qr');
  if (h.appUrl && /github\.com\//i.test(h.appUrl)) add('err', 'Spiel', `App-Adresse „${h.appUrl}“ zeigt auf das GitHub-Repository, nicht auf die App. Richtig ist die GitHub-Pages-Adresse, z. B. https://NAME.github.io/REPO/ – sonst öffnen die gedruckten QR-Codes nur die GitHub-Seite.`);
  if (needsQr && !h.appUrl) add('info', 'Spiel', 'Keine App-Adresse eingetragen: QR-Codes funktionieren dann nur mit dem Scanner in der App, nicht mit der Handy-Kamera.');
  const codes = {};
  const tools = new Set();
  const needTool = { morse: 'morse' };
  h.stations.forEach((s, i) => {
    const w = `Station ${i + 1} „${s.title}“`, t = s.travel, has = t.lat != null && t.lng != null;
    if (s.arrival === 'gps' && !has) add('err', w, 'Ankunft per GPS, aber kein Punkt auf der Karte gesetzt. In der App erscheint dann nur ein Knopf „Wir sind da“.', s.id);
    if (t.mode !== 'text' && !has) add('warn', w, 'Navigation mit Pfeil bzw. Heiß/Kalt gewählt, aber kein Zielpunkt gesetzt.', s.id);
    if (s.arrival === 'gps' && has && t.radius < 15) add('warn', w, `Radius ${t.radius} m ist für GPS sehr klein. Empfohlen sind mindestens 20 m, im Wald 25–40 m.`, s.id);
    for (const c of [s.arrival === 'qr' && s.arrivalCode, s.puzzle.type === 'qr' && s.puzzle.solveCode,
      s.arrival === 'qr' && s.arrivalAlias && SJ.normQr(s.arrivalAlias), s.puzzle.type === 'qr' && s.puzzle.solveAlias && SJ.normQr(s.puzzle.solveAlias)]) {
      if (!c) continue;
      if (codes[c]) add('err', w, `QR-Code ${c} wird doppelt verwendet (auch in ${codes[c]}).`, s.id);
      codes[c] = w;
    }
    if ((s.arrival === 'qr' && s.arrivalAlias) || (s.puzzle.type === 'qr' && s.puzzle.solveAlias)) add('info', w, 'Fremder QR-Code verknüpft: Die Kinder müssen ihn mit dem Scanner in der App scannen. Die normale Handy-Kamera würde dessen Webseite öffnen.', s.id);
    if (s.puzzle.type === 'code' && !SJ.norm(s.puzzle.answers)) add('err', w, 'Aufgabe „Lösungswort“ ohne richtige Antwort. Die Station wäre nicht lösbar.', s.id);
    if (s.signal.type !== 'none' && !s.signal.payload.trim()) add('err', w, 'Signal-Rätsel ohne Inhalt.', s.id);
    if (s.call.enabled && !s.call.audio && !s.call.text.trim()) add('err', w, 'Anruf ohne Aufnahme und ohne Text. Es wäre nichts zu hören.', s.id);
    if (s.call.enabled && !s.call.audio && s.call.text.trim()) add('info', w, 'Anruf ohne Aufnahme: Der Text wird von der Computerstimme des Handys vorgelesen.', s.id);
    if (!s.content.text.trim() && !s.content.image && s.signal.type === 'none' && s.puzzle.type !== 'none') add('warn', w, 'Aufgabe ohne Text, Bild oder Signal: Die Kinder sehen nur das Eingabefeld.', s.id);
    s.unlockTools.forEach(x => tools.add(x));
    if (s.signal.type === 'morse' && !tools.has('morse')) add('info', w, 'Morse-Signal, aber der Morse-Übersetzer ist bis hier nicht freigeschaltet (gewollt, wenn es eine gedruckte Tabelle gibt).', s.id);
    for (const id of (s.reward.reveal || [])) if (!h.items.some(it => it.id === id)) add('warn', w, 'Enthüllt eine Rolle, deren Gegenstand gelöscht wurde.', s.id);
    if (i > 0 && has) {
      const p = h.stations[i - 1].travel;
      if (p.lat != null && SJ.geo.dist(p, t) < (t.radius || 25) && s.arrival === 'gps') add('warn', w, 'Liegt so nah an der vorherigen Station, dass die Ankunft sofort ausgelöst wird.', s.id);
    }
  });
  if (h.skin === 'nord' && !h.introMedia.video) add('info', 'Intro', 'NORD-Design ohne Intro-Video: Die App springt nach dem Login direkt zur Sprachnachricht.');
  if (h.skin === 'nord' && !h.introMedia.audio && !h.introMedia.text.trim()) add('warn', 'Intro', 'Keine Intro-Sprachnachricht aufgenommen und kein Sprechtext eingetragen.');
  if (h.skin === 'nord' && !h.introMedia.audio && h.introMedia.text.trim()) add('info', 'Intro', 'Intro ohne Aufnahme: Der Sprechtext wird von der Computerstimme des Handys vorgelesen.');
  const relSeen = {};
  h.stations.forEach((s, i) => {
    const c = SJ.normRelease(s.releaseCode); if (!c) return;
    if (relSeen[c] != null) add('err', `Station ${i + 1}`, `Freigabe-Code „${c}“ gibt es auch bei Station ${relSeen[c] + 1}. Bitte einen ändern.`, s.id);
    else relSeen[c] = i;
    if (c.length < 4) add('warn', `Station ${i + 1}`, 'Freigabe-Code ist sehr kurz – lässt sich leicht erraten.', s.id);
  });
  const revealed = new Set(h.stations.flatMap(s => s.reward.reveal || []));
  h.items.filter(it => it.name && !revealed.has(it.id)).forEach(it => add('info', 'Gegenstände', `Die Rolle von „${it.name}“ wird an keiner Station enthüllt.`));
  h.stations.forEach((s, i) => {
    const hides = h.markers.filter(m => m.stationId === s.id && m.type === 'hide').length;
    if ((s.arrival === 'qr' || s.puzzle.type === 'qr') && !hides) add('info', `Station ${i + 1} „${s.title}“`, 'Braucht einen QR-Code vor Ort, aber es ist noch kein Versteck dafür markiert.', s.id);
  });
  h.markers.filter(m => m.stationId && !h.stations.some(s => s.id === m.stationId)).forEach(m => add('warn', 'Verstecke', `„${m.note || 'ohne Text'}“ gehört zu einer gelöschten Station.`));
  return out;
};

SJ.TOOLS = {
  caesar: 'Caesar-Scheibe',
  atbash: 'Atbash (Spiegel-Alphabet)',
  vigenere: 'Vigenère',
  a1z26: 'Zahlen ↔ Buchstaben',
  morse: 'Morse-Übersetzer',
  reverse: 'Rückwärts-Leser',
  compass: 'Kompass',
};

/* Lücken in alten Spielständen auffüllen */
/* Freigabe-Codes: 4 Ziffern, fest aus der Stations-ID abgeleitet (Editor und App kommen ohne Abgleich auf denselben Code) */
SJ.releaseDefault = (id, salt = '') => {
  let h = 2166136261; for (const ch of String(id) + salt) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return String(1000 + (h % 9000));
};
SJ.normRelease = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

SJ.normalizeHunt = h => {
  const base = SJ.newHunt();
  h = Object.assign(base, h || {});
  h.theme = Object.assign(SJ.newHunt().theme, h.theme || {});
  h.introMedia = Object.assign(SJ.newHunt().introMedia, h.introMedia || {});
  if (!SJ.SKINS[h.skin]) h.skin = 'classic';
  h.items = h.items || [];
  h.markers = (h.markers || []).filter(m => m && m.lat != null && m.lng != null); // Verstecke & Notizen aus dem Planungsmodus
  h.track = h.track || [];                                                       // abgelaufener Weg [[lat,lng], …]
  h.stations = (h.stations || []).map((s, i) => {
    const b = SJ.newStation(i + 1);
    const o = Object.assign(b, s);
    for (const k of ['travel', 'call', 'content', 'signal', 'puzzle', 'reward']) o[k] = Object.assign(SJ.newStation()[k], s[k] || {});
    o.hints = s.hints || [];
    o.unlockTools = s.unlockTools || [];
    return o;
  });
  // Jede Station hat einen Freigabe-Code (eindeutig)
  const usedRel = new Set();
  for (const o of h.stations) {
    let c = SJ.normRelease(o.releaseCode), k = 0;
    if (!c) { c = SJ.releaseDefault(o.id); while (usedRel.has(c)) c = SJ.releaseDefault(o.id, String(++k)); o.releaseCode = c; }
    usedRel.add(c);
  }
  return h;
};

/* Antworten vergleichen: Groß/Klein, Leerzeichen, Umlaute egal */
SJ.norm = s => (s || '').toString().toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]/g, '');
SJ.checkAnswer = (input, answers) =>
  answers.split(/[\n|;]/).map(SJ.norm).filter(Boolean).includes(SJ.norm(input));

/* Code aus QR-Inhalt extrahieren (URL mit #code=XYZ oder reiner Code) */
SJ.extractCode = txt => {
  const m = /[#?&]code=([A-Za-z0-9]+)/.exec(txt || '');
  return (m ? m[1] : (txt || '').trim().replace(/^SJ:/i, '')).toUpperCase();
};
/* Fremde QR-Codes: Inhalt vergleichen (ohne Groß/Klein, Leerzeichen am Rand, abschließendes /) */
SJ.normQr = t => (t || '').trim().replace(/\s+/g, ' ').replace(/\/+$/, '').toUpperCase();
SJ.qrMatch = (raw, code, alias) => {
  if (code && SJ.extractCode(raw) === code.toUpperCase()) return true;
  return !!(alias && alias.trim() && SJ.normQr(raw) === SJ.normQr(alias));
};
SJ.VERSION = '15';

/* ---------------------------------------------------------------- QR-Erkennung
   Erfahrung mit echten Fotos (Stoff-Banner, Abendlicht): jsQR liest Codes am zuverlässigsten, wenn das Bild
   SAUBER (gemittelt, nicht nur Pixel ausgelassen) auf wenige hundert Pixel verkleinert wird. Große Bilder oder
   grob verkleinerte scheitern an Struktur und Rauschen. Deshalb: stufenweise halbieren, mehrere kleine Größen. */
SJ.qrShrink = (src, sx, sy, sw, sh, tw) => {
  let cur = src, cx = sx, cy = sy, cw = sw, ch = sh;
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; return [c, g]; };
  while (cw / 2 >= tw) { // halbieren mittelt sauber, auch in Browsern ohne gute Verkleinerung
    const nw = Math.round(cw / 2), nh = Math.round(ch / 2), [c, g] = mk(nw, nh);
    g.drawImage(cur, cx, cy, cw, ch, 0, 0, nw, nh); cur = c; cx = 0; cy = 0; cw = nw; ch = nh;
  }
  const k = Math.min(1, tw / cw), w = Math.max(1, Math.round(cw * k)), h = Math.max(1, Math.round(ch * k)), [c, g] = mk(w, h);
  g.drawImage(cur, cx, cy, cw, ch, 0, 0, w, h);
  return { data: g.getImageData(0, 0, w, h).data, w, h };
};
SJ.qrTry = (src, sx, sy, sw, sh, tw, inversion = 'attemptBoth') => {
  if (!window.jsQR) return null;
  const f = SJ.qrShrink(src, sx, sy, sw, sh, tw);
  const r = jsQR(f.data, f.w, f.h, { inversionAttempts: inversion });
  return r && r.data ? r.data : null;
};
/* QR-Codes auf einem Foto erkennen (Editor: fremde Codes verknüpfen · App-Testmodus: Code-Foto prüfen) */
SJ.decodeQrImage = async function (file) {
  // createImageBitmap berücksichtigt die Drehung aus den Kamera-Daten (Hochformat-Fotos vom Handy)
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) {
    const url = URL.createObjectURL(file);
    img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Bild nicht lesbar')); i.src = url; });
  }
  const W0 = img.width || img.naturalWidth, H0 = img.height || img.naturalHeight;
  const found = new Set();
  if ('BarcodeDetector' in window) {
    try { (await new BarcodeDetector({ formats: ['qr_code'] }).detect(img)).forEach(r => r.rawValue && found.add(r.rawValue)); } catch (e) { /* jsQR */ }
  }
  const pause = () => new Promise(r => setTimeout(r, 0));
  // Riesige Handyfotos (z. B. 24 MP) einmal sauber auf ca. 1600 px vorverkleinern – alle Versuche arbeiten damit
  const pre = SJ.qrShrink(img, 0, 0, W0, H0, 1600);
  const base = document.createElement('canvas'); base.width = pre.w; base.height = pre.h;
  base.getContext('2d').putImageData(new ImageData(pre.data, pre.w, pre.h), 0, 0);
  const W = base.width, H = base.height;
  if (window.jsQR) {
    // 1) ganzes Bild, kleine Größen zuerst (schnell und am zuverlässigsten)
    for (const tw of [500, 640, 400, 800, 320, 1000]) {
      const c = SJ.qrTry(base, 0, 0, W, H, tw); await pause();
      if (c) { found.add(c); break; }
    }
    // 2) Ausschnitte: findet kleine Codes auf großen Fotos und weitere Codes auf demselben Foto
    // Schon einen Code gefunden? Dann nur kurz die vier Viertel nach weiteren Codes absuchen (schnell).
    const quick = found.size > 0;
    const crops = quick ? [[0, 0], [.5, 0], [0, .5], [.5, .5]] : [[0, 0], [.5, 0], [0, .5], [.5, .5], [.25, .25], [.25, 0], [.25, .5], [0, .25], [.5, .25]];
    for (const [fx, fy] of crops) {
      for (const tw of quick ? [500] : [500, 700]) {
        const c = SJ.qrTry(base, W * fx, H * fy, W / 2, H / 2, tw); await pause();
        if (c) { found.add(c); break; }
      }
    }
  }
  const t = SJ.qrShrink(base, 0, 0, W, H, 320);
  const c2 = document.createElement('canvas'); c2.width = t.w; c2.height = t.h;
  c2.getContext('2d').putImageData(new ImageData(t.data, t.w, t.h), 0, 0);
  if (img.close) img.close();
  return { codes: [...found], thumb: c2.toDataURL('image/jpeg', .7) };
};

SJ.codeUrl = (appUrl, code) => (appUrl ? appUrl.replace(/#.*$/, '') + '#code=' + code : 'SJ:' + code);

/* ---------------------------------------------------------------- Geo */
SJ.geo = {
  dist(a, b) {
    const R = 6371000, r = x => x * Math.PI / 180;
    const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  },
  bearing(a, b) {
    const r = x => x * Math.PI / 180;
    const y = Math.sin(r(b.lng - a.lng)) * Math.cos(r(b.lat));
    const x = Math.cos(r(a.lat)) * Math.sin(r(b.lat)) - Math.sin(r(a.lat)) * Math.cos(r(b.lat)) * Math.cos(r(b.lng - a.lng));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  },
  fmt: m => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km'),
  pathLen(pts) { let d = 0; for (let i = 1; i < pts.length; i++) d += this.dist({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: pts[i][0], lng: pts[i][1] }); return d; },
  dir: deg => ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8],
};

/* ---------------------------------------------------------------- Chiffren */
SJ.cipher = {
  caesar(t, k) {
    k = ((k % 26) + 26) % 26;
    return t.replace(/[a-z]/gi, c => {
      const b = c <= 'Z' ? 65 : 97;
      return String.fromCharCode((c.charCodeAt(0) - b + k) % 26 + b);
    });
  },
  atbash: t => t.replace(/[a-z]/gi, c => {
    const b = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(25 - (c.charCodeAt(0) - b) + b);
  }),
  vigenere(t, key, decrypt) {
    key = (key || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (!key) return t;
    let i = 0;
    return t.replace(/[a-z]/gi, c => {
      const b = c <= 'Z' ? 65 : 97;
      let k = key.charCodeAt(i++ % key.length) - 65;
      if (decrypt) k = 26 - k;
      return String.fromCharCode((c.charCodeAt(0) - b + k) % 26 + b);
    });
  },
  toNumbers: t => t.toUpperCase().split(/\s+/).map(w => [...w].filter(c => /[A-Z]/.test(c)).map(c => c.charCodeAt(0) - 64).join('-')).join(' / '),
  fromNumbers: t => t.split('/').map(w => w.trim().split(/[-,\s]+/).filter(Boolean).map(n => {
    const v = parseInt(n, 10);
    return v >= 1 && v <= 26 ? String.fromCharCode(64 + v) : '?';
  }).join('')).join(' '),
  reverse: t => [...t].reverse().join(''),
  MORSE: {
    A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
    K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
    U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
    0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  },
  toMorse(t) {
    t = t.toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß/g, 'SS');
    return t.split(/\s+/).map(w => [...w].map(c => this.MORSE[c] || '').filter(Boolean).join(' ')).join(' / ');
  },
  fromMorse(m) {
    const inv = Object.fromEntries(Object.entries(this.MORSE).map(([k, v]) => [v, k]));
    return m.replace(/[·•]/g, '.').replace(/[–—_]/g, '-').split(/\s*\/\s*|\s{3,}/)
      .map(w => w.trim().split(/\s+/).map(c => inv[c] || (c ? '?' : '')).join('')).join(' ');
  },
};

/* ---------------------------------------------------------------- Audio */
SJ.audio = (() => {
  let ctx = null;
  /* iPhone: Web Audio (Piepen, Klingeln, Morse) wird vom Lautlos-Schalter stummgeschaltet, Videos/Audio-Elemente nicht.
     Deshalb (1) Audio-Sitzung als „Wiedergabe“ anmelden, (2) beim ersten Tippen ein stilles Audio-Element in Schleife
     starten – das schaltet iOS in den Medien-Modus –, und (3) Aufnahmen über ein freigeschaltetes Audio-Element abspielen. */
  const silentWav = (() => {
    const n = 4000, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
    const w = (o, t) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    w(36, 'data'); v.setUint32(40, n, true); b.fill(128, 44);
    return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  })();
  let keepAlive = null, player = null, unlocked = false, unlocking = false;
  function unlockMedia() {
    if (unlocked || unlocking) return;
    unlocking = true;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* ältere Browser */ }
    try {
      if (!keepAlive) { keepAlive = new Audio(silentWav); keepAlive.loop = true; keepAlive.setAttribute('playsinline', ''); keepAlive.volume = 0.01; }
      if (!player) { player = new Audio(); player.setAttribute('playsinline', ''); player.preload = 'auto'; }
      const p1 = keepAlive.play();
      // Abspiel-Element im Tipp einmal „anstoßen“, damit es später ohne Tipp spielen darf
      player.src = silentWav; const p2 = player.play();
      Promise.all([p1, p2]).then(() => { unlocked = true; if (player.src === silentWav) player.pause(); }).catch(() => { /* nächster Tipp versucht es erneut */ }).finally(() => { unlocking = false; });
    } catch (e) { unlocking = false; }
  }
  const ac = () => {
    unlockMedia();
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    return ctx;
  };
  // Nach Video, Anruf oder App-Wechsel kann iOS die Audio-Ausgabe anhalten: beim nächsten Tippen wieder anwerfen
  ['touchend', 'click'].forEach(ev => document.addEventListener(ev, () => {
    if (!unlocked) unlockMedia();
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
    if (keepAlive && keepAlive.paused && unlocked) keepAlive.play().catch(() => {});
  }, true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); });
  let stopFns = [];
  function stopAll() { stopFns.forEach(f => { try { f(); } catch (e) { /* schon gestoppt */ } }); stopFns = []; }

  /* Folge von [startSek, dauerSek, [freq...]] abspielen */
  function playSeq(seq, vol = 0.25, onEnd) {
    const c = ac(), t0 = c.currentTime + 0.05;
    const g = c.createGain(); g.gain.value = vol; g.connect(c.destination);
    let end = 0;
    for (const [s, d, freqs] of seq) {
      for (const f of freqs) {
        const o = c.createOscillator(), e = c.createGain();
        o.frequency.value = f; o.type = 'sine';
        e.gain.setValueAtTime(0, t0 + s);
        e.gain.linearRampToValueAtTime(1, t0 + s + 0.005);
        e.gain.setValueAtTime(1, t0 + s + d - 0.005);
        e.gain.linearRampToValueAtTime(0, t0 + s + d);
        o.connect(e).connect(g); o.start(t0 + s); o.stop(t0 + s + d + 0.01);
        stopFns.push(() => o.stop());
      }
      end = Math.max(end, s + d);
    }
    const timer = setTimeout(() => onEnd && onEnd(), (end + 0.1) * 1000);
    stopFns.push(() => clearTimeout(timer));
    // Optionale Licht-Anzeige synchron zu den Tönen (z. B. blinkende Lampe beim Morsen)
    if (api.onBeep) {
      for (const [s, d] of seq) {
        const a = setTimeout(() => api.onBeep && api.onBeep(true), (s + 0.05) * 1000);
        const b = setTimeout(() => api.onBeep && api.onBeep(false), (s + d + 0.05) * 1000);
        stopFns.push(() => { clearTimeout(a); clearTimeout(b); api.onBeep && api.onBeep(false); });
      }
    }
    return end;
  }

  function morse(text, wpm = 15, freq = 650, onEnd) {
    const u = 1.2 / wpm, seq = [];
    let t = 0;
    const code = SJ.cipher.toMorse(text);
    for (const ch of code) {
      if (ch === '.') { seq.push([t, u, [freq]]); t += 2 * u; }
      else if (ch === '-') { seq.push([t, 3 * u, [freq]]); t += 4 * u; }
      else if (ch === ' ') t += 2 * u;
      else if (ch === '/') t += 2 * u;
    }
    return playSeq(seq, 0.25, onEnd);
  }

  /* Noten: "C D E F G A H C5" – auch Cis/Es usw. und Pausen "-" */
  const NOTE = { C: 0, CIS: 1, DES: 1, D: 2, DIS: 3, ES: 3, E: 4, F: 5, FIS: 6, GES: 6, G: 7, GIS: 8, AS: 8, A: 9, AIS: 10, B: 10, H: 11 };
  function noteFreq(n) {
    const m = /^([A-Za-z]+?)(\d)?$/.exec(n.trim());
    if (!m || NOTE[m[1].toUpperCase()] === undefined) return null;
    const oct = m[2] ? +m[2] : 4;
    return 440 * Math.pow(2, (NOTE[m[1].toUpperCase()] + (oct - 4) * 12 - 9) / 12);
  }
  function tones(str, speed = 15, onEnd) {
    const d = 6 / speed, seq = [];
    let t = 0;
    for (const tok of str.split(/[\s,]+/).filter(Boolean)) {
      if (tok === '-' || tok === '_') { t += d; continue; }
      const f = noteFreq(tok);
      if (f) seq.push([t, d * 0.85, [f]]);
      t += d;
    }
    return playSeq(seq, 0.25, onEnd);
  }

  const DTMF = { 1: [697, 1209], 2: [697, 1336], 3: [697, 1477], 4: [770, 1209], 5: [770, 1336], 6: [770, 1477], 7: [852, 1209], 8: [852, 1336], 9: [852, 1477], '*': [941, 1209], 0: [941, 1336], '#': [941, 1477] };
  function dtmf(digits, speed = 15, onEnd) {
    const d = 3 / speed, seq = [];
    let t = 0;
    for (const ch of digits) {
      if (ch === ' ') { t += d; continue; }
      if (DTMF[ch]) { seq.push([t, d * 0.6, DTMF[ch]]); t += d; }
    }
    return playSeq(seq, 0.18, onEnd);
  }

  function signal(sig, onEnd, slow) {
    const sp = (sig.speed || 15) * (slow ? 0.6 : 1);
    if (sig.type === 'morse') return morse(sig.payload, sp, 650, onEnd);
    if (sig.type === 'tones') return tones(sig.payload, sp, onEnd);
    if (sig.type === 'dtmf') return dtmf(sig.payload, sp, onEnd);
    return 0;
  }

  /* Klingelton (Schleife) – gibt Stopp-Funktion zurück */
  function ring() {
    let alive = true;
    const loop = () => {
      if (!alive) return;
      const seq = [];
      for (let i = 0; i < 10; i++) seq.push([i * 0.1, 0.05, [880, 1320]]);
      for (let i = 0; i < 10; i++) seq.push([1.2 + i * 0.1, 0.05, [880, 1320]]);
      playSeq(seq, 0.2);
      if (navigator.vibrate) navigator.vibrate([400, 200, 400, 200, 400]);
      setTimeout(loop, 3200);
    };
    loop();
    return () => { alive = false; stopAll(); if (navigator.vibrate) navigator.vibrate(0); };
  }

  /* Gespeicherte Datei (dataURL) abspielen */
  let current = null;
  // Aufnahmen über ein Audio-Element abspielen (klingt auf dem iPhone auch bei Lautlos-Schalter, wie das Video);
  // klappt das nicht, Rückfall auf Web Audio.
  let blobUrls = new Map();
  async function toPlayable(url) {
    if (!url.startsWith('data:')) return url;
    if (!blobUrls.has(url)) blobUrls.set(url, URL.createObjectURL(await (await fetch(url)).blob()));
    return blobUrls.get(url);
  }
  async function playUrl(url, onEnd) {
    stopUrl();
    ac();
    const token = {}; current = token;
    const finish = () => { if (current === token) { current = null; onEnd && onEnd(); } };
    if (!player) { player = new Audio(); player.setAttribute('playsinline', ''); }
    try {
      player.onended = finish; player.onerror = null;
      player.src = await toPlayable(url);
      if (current !== token) return 0;
      player.currentTime = 0; player.volume = 1;
      await player.play();
      token.stop = () => { player.onended = null; player.pause(); };
      return player.duration || 0;
    } catch (e) {
      player.onended = null;
      if (current !== token) return 0;
      // Rückfall: Web Audio
      const c = ac();
      const buf = await c.decodeAudioData(await (await fetch(url)).arrayBuffer());
      if (current !== token) return 0;
      const src = c.createBufferSource(); src.buffer = buf; src.connect(c.destination);
      src.onended = finish; src.start();
      token.stop = () => { src.onended = null; try { src.stop(); } catch (e2) { /* */ } };
      return buf.duration;
    }
  }
  function stopUrl() { const t = current; current = null; if (t && t.stop) t.stop(); else if (player) { player.onended = null; player.pause(); } }

  /* --------- Stimmeffekte (offline auf AudioBuffer anwenden) --------- */
  const EFFECTS = {
    none: 'Ohne Effekt',
    deep: 'Tief & bedrohlich',
    robot: 'Roboter',
    radio: 'Funkgerät mit Rauschen',
    phone: 'Telefonleitung',
    alien: 'Hoch & seltsam',
  };

  function distortionCurve(amount) {
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; curve[i] = (1 + amount) * x / (1 + amount * Math.abs(x)); }
    return curve;
  }

  async function applyEffect(buffer, effect) {
    const rate = { deep: 0.78, alien: 1.3 }[effect] || 1;
    const sr = 22050;
    const len = Math.ceil(buffer.duration / rate * sr) + sr / 2;
    const oc = new OfflineAudioContext(1, len, sr);
    const src = oc.createBufferSource(); src.buffer = buffer; src.playbackRate.value = rate;
    let node = src;
    const chain = n => { node.connect(n); node = n; return n; };

    if (effect === 'deep') {
      const lp = chain(oc.createBiquadFilter()); lp.type = 'lowshelf'; lp.frequency.value = 300; lp.gain.value = 6;
      // leichtes "Wabern" durch Ringmodulation mit tiefer Frequenz
      const g = oc.createGain(); g.gain.value = 0.75; const osc = oc.createOscillator(); osc.frequency.value = 18;
      const og = oc.createGain(); og.gain.value = 0.25; osc.connect(og).connect(g.gain); osc.start();
      chain(g);
    } else if (effect === 'robot') {
      const g = oc.createGain(); g.gain.value = 0;
      const osc = oc.createOscillator(); osc.type = 'square'; osc.frequency.value = 55; osc.connect(g.gain); osc.start();
      chain(g);
      const comp = chain(oc.createDynamicsCompressor()); comp.threshold.value = -30;
    } else if (effect === 'alien') {
      const g = oc.createGain(); g.gain.value = 0.6;
      const osc = oc.createOscillator(); osc.frequency.value = 7; const og = oc.createGain(); og.gain.value = 0.4;
      osc.connect(og).connect(g.gain); osc.start(); chain(g);
    }
    if (effect === 'radio' || effect === 'phone') {
      const hp = chain(oc.createBiquadFilter()); hp.type = 'highpass'; hp.frequency.value = effect === 'radio' ? 500 : 300;
      const lp = chain(oc.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = effect === 'radio' ? 2800 : 3400;
      const ws = chain(oc.createWaveShaper()); ws.curve = distortionCurve(effect === 'radio' ? 30 : 6);
    }
    const out = oc.createGain(); out.gain.value = effect === 'robot' ? 1.4 : 0.9;
    node.connect(out); out.connect(oc.destination);

    if (effect === 'radio') {
      // Rauschen + gelegentliches Knacken
      const nb = oc.createBuffer(1, len, sr), d = nb.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.03 + (Math.random() < 0.0004 ? (Math.random() * 2 - 1) * 0.5 : 0);
      const ns = oc.createBufferSource(); ns.buffer = nb; ns.connect(oc.destination); ns.start();
    }
    src.start();
    return oc.startRendering();
  }

  /* AudioBuffer -> WAV (16 bit mono) */
  function toWav(buf) {
    const data = buf.getChannelData(0), sr = buf.sampleRate;
    let peak = 0; for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    const gain = peak > 0 ? Math.min(4, 0.95 / peak) : 1;
    const ab = new ArrayBuffer(44 + data.length * 2), v = new DataView(ab);
    const ws = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    ws(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
    v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); ws(36, 'data');
    v.setUint32(40, data.length * 2, true);
    for (let i = 0; i < data.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i] * gain)) * 0x7fff, true);
    return new Blob([ab], { type: 'audio/wav' });
  }

  async function decode(blobOrArrayBuffer) {
    const ab = blobOrArrayBuffer instanceof Blob ? await blobOrArrayBuffer.arrayBuffer() : blobOrArrayBuffer;
    return ac().decodeAudioData(ab);
  }

  function speak(text, onEnd) {
    if (!('speechSynthesis' in window)) { onEnd && onEnd(); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE'; u.pitch = 0.4; u.rate = 0.9;
    u.onend = () => onEnd && onEnd();
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  const api = { ac, morse, tones, dtmf, signal, ring, playUrl, stopUrl, stopAll, applyEffect, toWav, decode, speak, EFFECTS, onBeep: null };
  return api;
})();

SJ.blobToDataUrl = blob => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });

/* Bild verkleinern, damit die Spieldatei handlich bleibt */
SJ.shrinkImage = (file, max = 1200) => new Promise((res, rej) => {
  const img = new Image();
  const isSvg = /svg/i.test(file.type) || /\.svg$/i.test(file.name || '');
  img.onload = () => {
    let w = img.naturalWidth || img.width || 800, h = img.naturalHeight || img.height || 800;
    // Vektorgrafiken (SVG) dürfen größer werden, Fotos werden nur verkleinert
    const s = isSvg ? max / Math.max(w, h) : Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); // durchsichtige Stellen weiß (sonst schwarz in JPEG)
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    res(c.toDataURL('image/jpeg', 0.85));
  };
  img.onerror = () => rej(new Error('Dieses Bildformat kann der Browser nicht öffnen (HEIC? Dann bitte als JPG speichern).'));
  img.src = URL.createObjectURL(file);
});

/* Einfaches Text-Format: **fett**, _kursiv_, Zeilenumbrüche, [[geheim]] in UV-Optik */
SJ.esc = s => (s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
SJ.rich = s => SJ.esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/(^|\s)_(.+?)_(?=\s|$|[.,!?])/g, '$1<i>$2</i>')
  .replace(/\[\[(.+?)\]\]/g, '<span class="secret">$1</span>')
  .replace(/`(.+?)`/g, '<code>$1</code>')
  .replace(/\n/g, '<br>');

SJ.download = (name, blob) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
