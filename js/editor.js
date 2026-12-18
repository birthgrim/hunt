/* Editor: Schatzsuche erstellen, auf Karte planen, Anrufe aufnehmen, exportieren, drucken */
'use strict';

let hunt = SJ.newHunt();
let view = 'game';
let map = null;
let saveTimer = null;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const main = $('#main');

function toast(msg, ms = 2200) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}

/* ------------------------------------------------------------ Speichern */
function save() {
  clearTimeout(saveTimer);
  $('#saveState').textContent = 'Speichert …';
  saveTimer = setTimeout(async () => {
    try {
      await SJ.db.set('editorHunt', hunt);
      $('#saveState').textContent = 'Gespeichert ' + new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      $('#saveState').textContent = '⚠ Speichern fehlgeschlagen: ' + e.message;
    }
  }, 400);
}

/* ------------------------------------------------------------ Pfad-Bindung */
const getP = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function setP(o, p, v) {
  const ks = p.split('.'); const last = ks.pop();
  const t = ks.reduce((a, k) => a[k], o); t[last] = v;
}
function bind(root, obj, onChange) {
  $$('[data-k]', root).forEach(el => {
    const k = el.dataset.k, v = getP(obj, k);
    if (el.type === 'checkbox') el.checked = !!v;
    else if (el.type === 'radio') el.checked = el.value === String(v);
    else el.value = v == null ? '' : v;
    const ev = (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio') ? 'change' : 'input';
    el.addEventListener(ev, () => {
      let val = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.type === 'num') val = val === '' ? null : parseFloat(String(val).replace(',', '.'));
      if (el.type === 'radio' && !el.checked) return;
      setP(obj, k, val);
      save();
      onChange && onChange(k, val);
    });
  });
}

/* ------------------------------------------------------------ Navigation */
function renderNav() {
  const nav = $('#nav');
  const icon = s => (s.arrival === 'gps' ? '📍' : s.arrival === 'qr' ? '🔳' : '👆') +
    (s.call.enabled ? '📞' : '') + (s.signal.type !== 'none' ? '🔊' : '') +
    ({ code: '🔐', qr: '🔳', photo: '📷' }[s.puzzle.type] || '');
  nav.innerHTML = `
    <div class="sect">Spiel</div>
    <button class="navbtn" data-v="game">📜 Geschichte &amp; Einstellungen</button>
    <button class="navbtn" data-v="items">🎒 Gegenstände &amp; Rollen</button>
    <button class="navbtn" data-v="map">🗺️ Routenübersicht</button>
    <button class="navbtn" data-v="markers">📦 Verstecke &amp; Notizen <span class="badges">${hunt.markers.length || ''}</span></button>
    <button class="navbtn" data-v="check">✅ Prüfung <span class="badges">${(n => n ? '⚠ ' + n : '')(SJ.validate(hunt).filter(x => x.level !== 'info').length)}</span></button>
    <button class="navbtn" data-v="cipher">🔏 Verschlüsselungs-Helfer</button>
    <div class="sect">Stationen (${hunt.stations.length})</div>
    ${hunt.stations.map((s, i) => `
      <div class="st">
        <button class="navbtn" data-v="st:${s.id}"><span class="num">${i + 1}</span> ${SJ.esc(s.title)} <span class="badges">${icon(s)}</span></button>
      </div>`).join('')}
    <button class="navbtn" id="addSt">➕ Station hinzufügen</button>
    <div class="sect">Ende</div>
    <button class="navbtn" data-v="finale">🏆 Finale</button>`;
  $$('[data-v]', nav).forEach(b => {
    b.classList.toggle('active', b.dataset.v === view);
    b.onclick = () => show(b.dataset.v);
  });
  $('#addSt').onclick = () => {
    const s = SJ.newStation(hunt.stations.length + 1);
    const prev = hunt.stations[hunt.stations.length - 1];
    if (prev && prev.travel.lat) { s.travel.lat = prev.travel.lat + 0.001; s.travel.lng = prev.travel.lng + 0.001; }
    hunt.stations.push(s); save(); show('st:' + s.id);
  };
}

function show(v) {
  view = v;
  if (map) { map.remove(); map = null; }
  renderNav();
  main.scrollTop = 0;
  if (v === 'game') return viewGame();
  if (v === 'items') return viewItems();
  if (v === 'map') return viewMap();
  if (v === 'markers') return viewMarkers();
  if (v === 'check') return viewCheck();
  if (v === 'cipher') return viewCipher();
  if (v === 'finale') return viewFinale();
  if (v === 'print') return viewPrint();
  if (v.startsWith('st:')) return viewStation(v.slice(3));
}

/* ------------------------------------------------------------ Ansicht: Spiel */
function viewGame() {
  main.innerHTML = `
    <h2>Geschichte &amp; Einstellungen</h2>
    <fieldset><legend>Rahmen</legend>
      <label>Titel</label><input data-k="title">
      <label>Untertitel</label><input data-k="subtitle">
      <label>Einleitung (erster Bildschirm der App)</label><textarea data-k="intro" rows="7"></textarea>
      <div class="help">Formatierung: <code>**fett**</code>, <code>_kursiv_</code>, <code>[[Geheimtext]]</code> erscheint leuchtend violett.</div>
    </fieldset>
    <fieldset><legend>🎄 Design &amp; Intro</legend>
      <label>Aussehen der Spieler-App</label>
      <select data-k="skin">${Object.entries(SJ.SKINS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
      <div id="nordBox">
        <div class="help">Im NORD-Design startet die App mit einem Agenten-Login, dann kommt eine Eilmeldung, das Video und die Sprachnachricht der Zentrale. Danach sehen die Kinder die Einleitung oben als „Einsatzbefehl“.</div>
        <button id="nordTpl" class="small" style="margin-top:.6em">✨ Vorlagetexte „Rettet den Weihnachtsmann“ einsetzen</button>
        <div class="row">
          <div><label>Aktenzeichen</label><input data-k="introMedia.caseNo" placeholder="NP-1912"></div>
          <div style="flex:2"><label>Eilmeldung (rote Zeile vor dem Video)</label><input data-k="introMedia.alert"></div>
        </div>
        <label>Intro-Video (kurz, Hochformat; wird in die Spieldatei eingebettet)</label>
        <input type="file" accept="video/*" id="introVid">
        <div id="introVidPrev"></div>
        <div class="row">
          <div><label>Absender der Sprachnachricht</label><input data-k="introMedia.sender" placeholder="NORD-Zentrale"></div>
          <div><label>Stimmeffekt</label><select data-k="introMedia.effect">${Object.entries(SJ.audio.EFFECTS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></div>
        </div>
        <label>Sprachnachricht nach dem Video</label>
        <div class="rec" id="introRec"></div>
        <label>Sprechtext (zum Ablesen beim Aufnehmen · Mitschrift in der App · wird vorgelesen, falls keine Aufnahme da ist)</label>
        <textarea data-k="introMedia.text" rows="6"></textarea>
        <div class="help">Tipp: Die Aufnahme unter 30 Sekunden halten. Den Effekt könnt ihr nachträglich wechseln, ohne neu aufzunehmen.</div>
      </div>
    </fieldset>
    <fieldset><legend>Spielregeln</legend>
      <div class="row">
        <div><label>Zeitlimit (Minuten, 0 = keins)</label><input data-k="timeLimitMin" data-type="num" type="number" min="0"></div>
        <div><label>Strafminuten pro Hinweis</label><input data-k="hintPenaltyMin" data-type="num" type="number" min="0"></div>
      </div>
    </fieldset>
    <fieldset><legend>Sicherheit &amp; Spielleitung</legend>
      <div class="row">
        <div><label>Notfall-Telefonnummer (Eltern)</label><input data-k="emergencyPhone" type="tel" placeholder="+49 …"></div>
        <div><label>Admin-PIN (Spielleitung in der App)</label><input data-k="adminPin"></div>
      </div>
      <div class="help">Mit der PIN könnt ihr in der App Stationen überspringen, Lösungen sehen und das Spiel zurücksetzen. In der App: 5× schnell auf den Titel tippen.</div>
    </fieldset>
    <fieldset><legend>Veröffentlichung</legend>
      <label>Adresse der Spieler-App (wo ihr sie hochladet)</label>
      <input data-k="appUrl" placeholder="https://deinname.github.io/schatzsuche/">
      <div class="help">Wird in die QR-Codes geschrieben. Dann öffnet auch die normale Handy-Kamera direkt die App an der richtigen Stelle. Leer lassen geht auch – dann nur mit dem Scanner in der App.</div>
      <div class="row">
        <div><label>Akzentfarbe</label><input data-k="theme.color" type="color"></div>
        <div><label>Hintergrund</label><input data-k="theme.bg" type="color"></div>
      </div>
    </fieldset>
    <fieldset><legend>Daten</legend>
      <button class="danger" id="reset">Alles löschen &amp; neu beginnen</button>
      <button id="demo">Demo-Spiel laden</button>
    </fieldset>`;
  const nordVis = () => $('#nordBox').classList.toggle('hidden', hunt.skin !== 'nord');
  bind(main, hunt, k => {
    if (k === 'title') renderNav();
    if (k === 'skin') { nordVis(); renderNav(); }
    if (k === 'introMedia.effect') introRec.rerender();
  });
  nordVis();
  const introRec = recorder(hunt.introMedia, 'raw:intro', $('#introRec'));
  const showVid = () => {
    const v = hunt.introMedia.video;
    $('#introVidPrev').innerHTML = v ? `<video src="${v}" controls playsinline class="thumb" style="max-height:260px"></video>
      <div class="row" style="align-items:center"><span class="small muted" style="flex:none">${(v.length * 0.75 / 1048576).toFixed(1)} MB</span><button class="small danger" id="rmVid" style="flex:none">Video entfernen</button></div>` : '';
    if (v) $('#rmVid').onclick = () => { hunt.introMedia.video = null; save(); showVid(); };
  };
  $('#introVid').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const mb = f.size / 1048576;
    if (mb > 8) { toast(`Das Video ist ${mb.toFixed(1)} MB groß. Bitte unter 8 MB verkleinern, sonst lädt die App unterwegs zu lange.`, 6000); e.target.value = ''; return; }
    if (mb > 3) toast(`Hinweis: ${mb.toFixed(1)} MB – geht, aber kleiner (1–2 MB) lädt schneller.`, 4500);
    hunt.introMedia.video = await SJ.blobToDataUrl(f); save(); showVid();
  };
  showVid();
  $('#nordTpl').onclick = () => {
    if (!confirm('Einleitung, Finale, Sprechtext, Absender und Eilmeldung durch die Vorlage ersetzen? Titel, Stationen und Aufnahmen bleiben.')) return;
    Object.assign(hunt, NORD_TEMPLATE.hunt);
    Object.assign(hunt.introMedia, NORD_TEMPLATE.introMedia);
    save(); show('game'); toast('Vorlage eingesetzt – Texte gern anpassen');
  };
  $('#reset').onclick = () => { if (confirm('Wirklich das ganze Spiel löschen?')) { hunt = SJ.newHunt(); save(); show('game'); } };
  $('#demo').onclick = async () => {
    if (hunt.stations.length && !confirm('Aktuelles Spiel durch das Demo-Spiel ersetzen?')) return;
    try { hunt = SJ.normalizeHunt(await (await fetch('hunt.json', { cache: 'no-store' })).json()); save(); show('game'); toast('Demo geladen'); }
    catch (e) { toast('Demo konnte nicht geladen werden'); }
  };
}

/* Vorlage für das Weihnachts-Escape (NORD-Design) */
const NORD_TEMPLATE = {
  hunt: {
    skin: 'nord',
    subtitle: 'Einsatz: Rettet den Weihnachtsmann',
    intro: '**Lage:** Der Weihnachtsmann wurde gefangen genommen. Die Überwachungskamera zeigt ihn in **Zelle A-7**. Wer dahintersteckt, wissen wir noch nicht.\n\n**Euer Auftrag:** Findet die Zelle und befreit ihn – bevor Weihnachten ausfällt.\n\n**Material:** Vor eurer Tür hat der NORD einen **Sack mit Materialien** abgelegt. Alles darin werdet ihr brauchen. Nutzt es weise!\n\nDiese Software führt euch zu den Einsatzorten, empfängt Funksprüche der Zentrale und hilft beim Entschlüsseln. Bleibt immer zusammen und passt im Straßenverkehr aufeinander auf.',
    finale: '**Zelle A-7 ist offen!**\n\nDer Weihnachtsmann ist frei – Weihnachten ist gerettet. Der NORD dankt euch, Agenten. Ihr wart großartig.\n\nGebt den Befreiungscode am Schloss ein. Was darin liegt, gehört euch.',
  },
  introMedia: {
    sender: 'NORD-Zentrale',
    alert: 'CODE ROT – Prioritätsnachricht der Zentrale',
    caseNo: 'NP-1912',
    effect: 'radio',
    text: 'Hier spricht die Zentrale des NORD, des Nordpol-Geheimdienstes. Code Rot!\nIhr habt die Aufnahme gesehen: Der Weihnachtsmann ist gefangen, in Zelle A-7.\nWenn wir ihn nicht befreien, fällt Weihnachten dieses Jahr aus.\nIhr seid unser bestes Einsatzteam. Vor eurer Tür haben wir einen Sack mit Materialien abgelegt. Ihr werdet alles brauchen – nutzt es weise.\nDiese Software führt euch. Viel Glück, Agenten. Ende der Übertragung.',
  },
};

function viewFinale() {
  main.innerHTML = `
    <h2>🏆 Finale</h2>
    <fieldset><legend>Abschluss-Text</legend>
      <textarea data-k="finale" rows="8"></textarea>
      <div class="help">Erscheint nach der letzten Station. Die gesammelten Code-Teile werden darunter angezeigt (z. B. für das Zahlenschloss der Schatzkiste).</div>
    </fieldset>
    <fieldset><legend>Gesammelte Code-Teile in Reihenfolge</legend>
      <div class="frags">${hunt.stations.filter(s => s.reward.fragment).map(s => `<span>${SJ.esc(s.reward.fragment)}</span>`).join('') || '<span class="muted">Noch keine – bei den Stationen unter „Belohnung“ eintragen.</span>'}</div>
    </fieldset>`;
  bind(main, hunt);
}

/* ------------------------------------------------------------ Ansicht: Gegenstände */
function viewItems() {
  const render = () => {
    main.innerHTML = `
      <h2>🎒 Gegenstände &amp; Rollen</h2>
      <p class="muted">Jedes Kind bekommt einen Gegenstand. Die Rolle wird in der App erst enthüllt, wenn eine Station sie „freischaltet“ (bei der Station unter <i>Belohnung</i> auswählbar). So entdeckt jedes Kind nach und nach, wofür es gebraucht wird.</p>
      <fieldset><legend>Liste</legend>
        <div class="itemrow small muted"><div>Gegenstand</div><div>Rolle</div><div>Rollen-Beschreibung (wird bei Enthüllung gezeigt)</div><div></div></div>
        <div id="items"></div>
        <button id="addItem">➕ Gegenstand</button>
      </fieldset>`;
    const box = $('#items');
    hunt.items.forEach((it, i) => {
      const row = document.createElement('div'); row.className = 'itemrow';
      row.innerHTML = `<input data-k="name" placeholder="z. B. UV-Lampe"><input data-k="role" placeholder="z. B. Spurenleser*in"><textarea data-k="desc" rows="2" placeholder="Du siehst, was anderen verborgen bleibt …"></textarea><button class="small danger">✕</button>`;
      bind(row, it);
      $('button', row).onclick = () => { hunt.items.splice(i, 1); save(); render(); };
      box.appendChild(row);
    });
    $('#addItem').onclick = () => { hunt.items.push({ id: SJ.uid(), name: '', role: '', desc: '' }); save(); render(); };
  };
  render();
}

/* ------------------------------------------------------------ Ansicht: Routenübersicht */
function numIcon(n, cur) {
  return L.divIcon({ className: '', html: `<div class="mk${cur ? ' cur' : ''}">${n}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] });
}
function makeMap(el) {
  const m = L.map(el);
  L.tileLayer('https://{s}.tile.openstreetmap.de/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
  return m;
}
function drawRoute(m, currentId, group) {
  const pts = [];
  m = group || m;
  hunt.stations.forEach((s, i) => {
    if (s.travel.lat == null) return;
    const ll = [s.travel.lat, s.travel.lng]; pts.push(ll);
    if (s.id !== currentId) {
      L.marker(ll, { icon: numIcon(i + 1) }).addTo(m).bindTooltip(SJ.esc(s.title)).on('click', () => show('st:' + s.id));
      if (s.arrival === 'gps') L.circle(ll, { radius: s.travel.radius || 25, color: '#f5b942', weight: 1, fillOpacity: 0.08 }).addTo(m);
    }
  });
  if (pts.length > 1) L.polyline(pts, { color: '#f5b942', dashArray: '6 8', weight: 3 }).addTo(m);
  if (hunt.track.length > 1) L.polyline(hunt.track, { color: '#4aa3ff', weight: 4, opacity: 0.7, interactive: false }).addTo(m);
  hunt.markers.forEach(k => {
    L.marker([k.lat, k.lng], { icon: L.divIcon({ className: '', html: `<div class="mk hide">${SJ.MARKER_TYPES[k.type].icon}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }) })
      .addTo(m).bindTooltip(SJ.esc(k.note || SJ.MARKER_TYPES[k.type].name)).on('click', ev => { L.DomEvent.stopPropagation(ev); show('markers'); });
    pts.push([k.lat, k.lng]);
  });
  return pts;
}
function viewMap() {
  let total = 0;
  const pts = hunt.stations.filter(s => s.travel.lat != null);
  for (let i = 1; i < pts.length; i++) total += SJ.geo.dist(pts[i - 1].travel, pts[i].travel);
  const tl = SJ.geo.pathLen(hunt.track);
  main.innerHTML = `<h2>🗺️ Routenübersicht</h2>
    <p class="muted">Luftlinie gesamt: <b>${SJ.geo.fmt(total)}</b> · ${hunt.stations.length} Stationen${tl ? ` · abgelaufener Weg (blau): <b>${SJ.geo.fmt(tl)}</b>, etwa ${Math.round(tl / 1000 * 15)} Minuten reine Gehzeit` : ''}. Klick auf eine Nummer öffnet die Station.</p>
    <p><a class="btn primary" href="plan.html" target="planung">🚶 Planungsmodus öffnen</a> <span class="muted small">Auf dem Handy die Route ablaufen und Stationen, Verstecke und Notizen direkt vor Ort markieren.</span></p>
    <div id="map" class="overview-map"></div>`;
  map = makeMap($('#map'));
  const ll = drawRoute(map, null);
  if (ll.length) map.fitBounds(ll, { padding: [40, 40] }); else map.setView([51.72, 8.75], 13);
}

/* ------------------------------------------------------------ Ansicht: Station */
function viewStation(id) {
  const idx = hunt.stations.findIndex(s => s.id === id);
  const s = hunt.stations[idx];
  if (!s) return show('game');
  const toolChecks = Object.entries(SJ.TOOLS).map(([k, n]) =>
    `<label class="inline"><input type="checkbox" value="${k}" class="tool" ${s.unlockTools.includes(k) ? 'checked' : ''}> ${n}</label>`).join('');
  const itemOpts = hunt.items.map(it => `<label class="inline"><input type="checkbox" value="${it.id}" class="reveal" ${(s.reward.reveal || []).includes(it.id) ? 'checked' : ''}> ${SJ.esc(it.name || '?')} → ${SJ.esc(it.role || '?')}</label>`).join('') || '<span class="muted small">Noch keine Gegenstände angelegt.</span>';

  main.innerHTML = `
    <div class="row" style="align-items:center">
      <h2 style="flex:3">Station ${idx + 1}</h2>
      <div style="flex:none">
        <button class="small primary" id="testSt" title="Spieler-App direkt an dieser Station öffnen">▶ Diese Station testen</button>
        <button class="small" id="up" ${idx === 0 ? 'disabled' : ''}>▲</button>
        <button class="small" id="down" ${idx === hunt.stations.length - 1 ? 'disabled' : ''}>▼</button>
        <button class="small" id="dup">⧉ Kopieren</button>
        <button class="small danger" id="del">✕ Löschen</button>
      </div>
    </div>
    <fieldset><legend>Name (Überschrift der Station in der App)</legend><input data-k="title">
      <label>Notiz für euch (die Kinder sehen sie nicht)</label><input data-k="planNote" placeholder="z. B. große Eiche links vom Weg">
      <div class="help">${hunt.markers.filter(k => k.stationId === s.id).map(k => `${SJ.MARKER_TYPES[k.type].icon} ${SJ.esc(k.note || '(ohne Text)')}`).join(' · ') || 'Noch keine Verstecke für diese Station markiert.'} <a href="#" id="toMarkers">Verstecke &amp; Notizen</a></div>
    </fieldset>

    <fieldset><legend>① Weg zur Station</legend>
      <label>Text unterwegs (Wegbeschreibung, Story, Bus-Info …)</label>
      <textarea data-k="travel.text" rows="4" placeholder="Nehmt den Bus um 14:32 Richtung Wald, steigt an der 3. Haltestelle aus …"></textarea>
      <div class="row">
        <div><label>Navigation in der App</label>
          <select data-k="travel.mode">
            <option value="arrow">Pfeil + Entfernung</option>
            <option value="hotcold">Heiß/Kalt (nur Farbe &amp; Vibration)</option>
            <option value="text">Keine – nur Text</option>
          </select></div>
        <div><label>Ankunft erkannt durch</label>
          <select data-k="arrival">
            <option value="gps">GPS (Radius erreicht)</option>
            <option value="qr">QR-Code vor Ort scannen</option>
            <option value="button">Knopf „Wir sind da“</option>
          </select></div>
        <div><label>Radius (m)</label><input data-k="travel.radius" data-type="num" type="number" min="5"></div>
      </div>
      <label class="inline"><input type="checkbox" data-k="travel.showDistance"> Entfernung in Metern anzeigen</label>
      <div class="help" id="qrHint"></div>
      <div id="arrAlias"></div>
      <div class="row" style="margin-top:.6em">
        <div><label>Breitengrad</label><input data-k="travel.lat" data-type="num" id="lat"></div>
        <div><label>Längengrad</label><input data-k="travel.lng" data-type="num" id="lng"></div>
        <div style="flex:none"><button id="here">📍 Mein Standort</button></div>
      </div>
      <div id="map"></div>
      <div class="help">In die Karte klicken oder Marker ziehen, um den Zielpunkt festzulegen. Gestrichelt: eure Route. Der Pfeil führt die Kinder zu diesem Punkt.</div>
    </fieldset>

    <fieldset><legend>② Anruf bei Ankunft 📞</legend>
      <label class="inline"><input type="checkbox" data-k="call.enabled"> Bei Ankunft klingelt das Handy</label>
      <div id="callBox">
        <div class="row">
          <div><label>Anrufer-Name</label><input data-k="call.caller" placeholder="Unbekannt"></div>
          <div><label>Stimmeffekt</label><select data-k="call.effect" id="effect">${Object.entries(SJ.audio.EFFECTS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></div>
        </div>
        <div class="rec" id="rec"></div>
        <label>Text (wird vorgelesen, falls keine Aufnahme da ist – und zum Nachlesen angezeigt)</label>
        <textarea data-k="call.text" rows="3"></textarea>
      </div>
    </fieldset>

    <fieldset><legend>③ An der Station</legend>
      <label>Text / Rätsel / Story</label>
      <textarea data-k="content.text" rows="7"></textarea>
      <div class="help"><code>**fett**</code> · <code>_kursiv_</code> · <code>[[Geheimtext]]</code> leuchtet violett · Verschlüsselte Texte erzeugt ihr im <a href="#" id="toCipher">Verschlüsselungs-Helfer</a>.</div>
      <label>Werkzeuge, die ab hier in der App verfügbar sind</label><div>${toolChecks}</div>
    </fieldset>

    <fieldset><legend>④ Signal-Rätsel 🔊</legend>
      <div class="row">
        <div><label>Art</label><select data-k="signal.type">
          <option value="none">Keins</option>
          <option value="morse">Morsecode</option>
          <option value="tones">Melodie (Noten)</option>
          <option value="dtmf">Telefon-Wähltöne</option>
        </select></div>
        <div id="sigSpeed"><label>Tempo</label><input type="range" min="5" max="30" data-k="signal.speed" data-type="num"></div>
      </div>
      <div id="sigBody">
      <label>Inhalt</label>
      <input data-k="signal.payload" id="sigPayload">
      <div class="help" id="sigHelp"></div>
      <button id="playSig" style="margin-top:.5em">▶ Probehören</button>
      </div>
    </fieldset>

    <fieldset><legend>⑤ Aufgabe zum Weiterkommen</legend>
      <div class="row">
        <div><label>Art</label><select data-k="puzzle.type">
          <option value="none">Keine – einfach „Weiter“</option>
          <option value="code">Lösungswort / Zahlencode eingeben</option>
          <option value="qr">Versteckten QR-Code finden &amp; scannen</option>
          <option value="photo">Beweisfoto machen</option>
        </select></div>
      </div>
      <label>Frage / Aufforderung (optional)</label><input data-k="puzzle.prompt" placeholder="Wie lautet das Lösungswort?">
      <label>Bild zur Frage (optional, z. B. Bilderrätsel, Karte, Symbol) – steht in der App direkt unter der Frage; antippen vergrößert</label>
      <input type="file" accept="image/*" id="img">
      <div id="imgPrev"></div>
      <div id="pzCode"><label>Richtige Antworten (mehrere mit | trennen – Groß/Klein &amp; Leerzeichen egal)</label><input data-k="puzzle.answers" placeholder="FALKE | der falke"></div>
      <div id="pzQr" class="help"></div>
      <div id="solAlias"></div>
      <label>Hinweise (einer pro Zeile – werden nacheinander freigegeben)</label>
      <textarea id="hints" rows="3"></textarea>
      <label>🔓 Freigabe-Code (geheim – nur für dich)</label>
      <div class="row" style="align-items:center"><input data-k="releaseCode" inputmode="numeric" style="flex:2;font-size:1.2em;letter-spacing:.15em"><button class="small" id="relNew" style="flex:none">Neuer Code</button></div>
      <div class="help">Geht hier etwas schief (Handy aus, GPS verpasst, Code-Schild weg), nennst du dem Team am Telefon diesen Code. Es gibt ihn unter „Notfall“ ein (oder ins Lösungsfeld), und die Station gilt als gelöst – mit Code-Teil und Rollen. Gilt nur für diese Station. Alle Codes stehen auf dem Spickzettel im Druckbogen.</div>
    </fieldset>

    <fieldset><legend>⑥ Belohnung</legend>
      <div class="row">
        <div style="flex:3"><label>Text nach dem Lösen</label><input data-k="reward.text" placeholder="Ausgezeichnet! Merkt euch diese Ziffer:"></div>
        <div><label>Code-Teil</label><input data-k="reward.fragment" placeholder="7"></div>
      </div>
      <label>Rollen enthüllen</label><div>${itemOpts}</div>
    </fieldset>`;

  bind(main, s, k => {
    if (k === 'title' || k === 'arrival' || k.startsWith('call.enabled') || k === 'signal.type' || k === 'puzzle.type') { renderNav(); updateVis(); }
    if (k === 'travel.lat' || k === 'travel.lng') placeMarker(false);
    if (k === 'travel.radius') placeMarker(false);
    if (k === 'call.effect') recUi.rerender();
  });

  // Hinweise
  $('#hints').value = s.hints.join('\n');
  $('#hints').oninput = e => { s.hints = e.target.value.split('\n').filter(x => x.trim()); save(); };
  // Werkzeuge & Rollen
  $$('.tool').forEach(c => c.onchange = () => { s.unlockTools = $$('.tool').filter(x => x.checked).map(x => x.value); save(); });
  $$('.reveal').forEach(c => c.onchange = () => { s.reward.reveal = $$('.reveal').filter(x => x.checked).map(x => x.value); save(); });
  $('#toCipher').onclick = e => { e.preventDefault(); show('cipher'); };
  $('#toMarkers').onclick = e => { e.preventDefault(); show('markers'); };

  // Bild
  const showImg = () => {
    $('#imgPrev').innerHTML = s.content.image ? `<img class="thumb" src="${s.content.image}"><button class="small danger" id="rmImg">Bild entfernen</button>` : '';
    if (s.content.image) $('#rmImg').onclick = () => { s.content.image = null; save(); showImg(); };
  };
  $('#img').onchange = async e => {
    if (!e.target.files[0]) return;
    try { s.content.image = await SJ.shrinkImage(e.target.files[0]); save(); showImg(); toast('Bild gespeichert – erscheint in der App direkt unter der Frage'); }
    catch (err) { toast(err.message, 6000); }
  };
  showImg();

  // Signal
  $('#playSig').onclick = () => { SJ.audio.stopAll(); SJ.audio.signal(s.signal); };

  // Sichtbarkeit
  function updateVis() {
    $('#callBox').classList.toggle('hidden', !s.call.enabled);
    const t = s.signal.type;
    $('#sigPayload').placeholder = { morse: 'SOS IM WALD', tones: 'E D C D E E E', dtmf: '0815', none: '' }[t];
    $('#sigHelp').innerHTML = {
      morse: 'Text wird als Morsecode abgespielt. Die Kinder brauchen eine Morsetabelle (ausgedruckt oder als Werkzeug).',
      tones: 'Noten mit Leerzeichen: <code>C D E F G A H</code>, Oktave anhängen (<code>C5</code>), Halbtöne <code>Fis</code>, <code>Es</code>, Pause <code>-</code>. Idee: Jede Note steht auf einem Geheimcode-Blatt für einen Buchstaben.',
      dtmf: 'Ziffern 0–9, * und #. Klingt wie Telefontasten – auf einer gedruckten Tastatur-Tabelle lassen sich die Töne zuordnen.',
      none: '',
    }[t];
    $('#sigBody').classList.toggle('hidden', t === 'none');
    $('#sigSpeed').classList.toggle('hidden', t === 'none');
    $('#pzCode').classList.toggle('hidden', s.puzzle.type !== 'code');
    $('#pzQr').innerHTML = s.puzzle.type === 'qr' ? `QR-Code-Inhalt: <code>${s.puzzle.solveCode}</code> – wird unter „Drucken“ erzeugt. Versteckt ihn irgendwo an der Station.` : '';
    $('#qrHint').innerHTML = s.arrival === 'qr' ? `Ankunfts-QR-Code: <code>${s.arrivalCode}</code> – unter „Drucken“ erzeugen und am Zielort befestigen. Die Navigation führt trotzdem zum Kartenpunkt (falls gesetzt).` :
      s.arrival === 'gps' ? 'Tipp: Im Wald ist GPS oft nur auf 10–20 m genau – Radius lieber 25–40 m wählen.' : '';
    if (s.arrival === 'qr') aliasUi($('#arrAlias'), s, 'arrivalAlias', 'arrivalAliasImg', 'Ankunft'); else $('#arrAlias').innerHTML = '';
    if (s.puzzle.type === 'qr') aliasUi($('#solAlias'), s.puzzle, 'solveAlias', 'solveAliasImg', 'Lösung'); else $('#solAlias').innerHTML = '';
  }
  updateVis();

  // Karte
  map = makeMap($('#map'));
  const routeLayer = L.layerGroup().addTo(map);
  let mk = null, circ = null;
  function placeMarker(fit) {
    routeLayer.clearLayers(); drawRoute(map, s.id, routeLayer);
    if (mk) { mk.remove(); circ.remove(); mk = null; }
    if (s.travel.lat == null || s.travel.lng == null || isNaN(s.travel.lat)) return;
    const ll = [s.travel.lat, s.travel.lng];
    mk = L.marker(ll, { icon: numIcon(idx + 1, true), draggable: true }).addTo(map);
    circ = L.circle(ll, { radius: s.travel.radius || 25, color: '#fff', weight: 1, fillOpacity: 0.12 }).addTo(map);
    mk.on('drag', e => circ.setLatLng(e.latlng));
    mk.on('dragend', e => setLL(e.target.getLatLng()));
    if (fit) map.setView(ll, Math.max(map.getZoom() || 16, 16));
  }
  function setLL(ll) {
    s.travel.lat = +ll.lat.toFixed(6); s.travel.lng = +ll.lng.toFixed(6);
    $('#lat').value = s.travel.lat; $('#lng').value = s.travel.lng; save(); placeMarker(false);
  }
  map.on('click', e => setLL(e.latlng));
  const prev = hunt.stations[idx - 1];
  if (s.travel.lat != null) map.setView([s.travel.lat, s.travel.lng], 17);
  else if (prev && prev.travel.lat != null) map.setView([prev.travel.lat, prev.travel.lng], 16);
  else map.setView([51.72, 8.75], 13);
  placeMarker(false);
  $('#here').onclick = () => navigator.geolocation.getCurrentPosition(p => { setLL({ lat: p.coords.latitude, lng: p.coords.longitude }); map.setView([s.travel.lat, s.travel.lng], 17); }, e => toast('Standort nicht verfügbar: ' + e.message), { enableHighAccuracy: true });

  // Reihenfolge
  const move = d => { const [x] = hunt.stations.splice(idx, 1); hunt.stations.splice(idx + d, 0, x); save(); show('st:' + s.id); };
  $('#up').onclick = () => move(-1);
  $('#down').onclick = () => move(1);
  $('#del').onclick = () => { if (confirm('Station löschen?')) { hunt.stations.splice(idx, 1); hunt.markers.forEach(k => { if (k.stationId === s.id) k.stationId = ''; }); SJ.db.del('raw:' + s.id); save(); show(hunt.stations[idx - 1] ? 'st:' + hunt.stations[idx - 1].id : 'game'); } };
  if (!s.releaseCode) { s.releaseCode = SJ.releaseDefault(s.id); $('[data-k=releaseCode]').value = s.releaseCode; save(); }
  $('#testSt').onclick = () => openTest(idx);
  $('#relNew').onclick = () => {
    const used = new Set(hunt.stations.filter(x => x !== s).map(x => SJ.normRelease(x.releaseCode)));
    let c; do { c = String(1000 + Math.floor(Math.random() * 9000)); } while (used.has(c));
    s.releaseCode = c; $('[data-k=releaseCode]').value = c; save(); toast('Neuer Freigabe-Code: ' + c);
  };
  $('#dup').onclick = () => {
    const c = JSON.parse(JSON.stringify(s)); c.id = SJ.uid(); c.title += ' (Kopie)'; c.arrivalCode = SJ.code(); c.puzzle.solveCode = SJ.code();
    hunt.stations.splice(idx + 1, 0, c); save(); show('st:' + c.id);
  };

  const recUi = recorder(s.call, 'raw:' + s.id, $('#rec'));
}

/* ------------------------------------------------------------ Aufnahme mit Stimmeffekt */
/* ---------------------------------------------------------------- Fremde QR-Codes */
// Oberfläche: einen fremden QR-Code (vom Foto oder per Hand) als zusätzliche gültige Lösung verknüpfen
function aliasUi(box, obj, key, imgKey, what) {
  const v = obj[key] || '';
  const short = v.length > 90 ? v.slice(0, 90) + ' …' : v;
  box.innerHTML = `<div class="card" style="margin-top:.6em;padding:.8em">
    <b>📷 Fremder QR-Code für die ${what}</b>
    ${v ? `<div class="row" style="align-items:center;margin-top:.5em">
        ${obj[imgKey] ? `<img src="${obj[imgKey]}" style="flex:none;max-width:110px;max-height:110px;border-radius:6px">` : ''}
        <div style="flex:3"><div class="small muted">Gilt zusätzlich zum eigenen Code als ${what}:</div><code style="word-break:break-all">${SJ.esc(short)}</code></div></div>
      <div class="help" style="margin-top:.4em">Prüfen: „▶ Diese Station testen“ → in der lila Testleiste „🖼 Code-Foto“ und dasselbe Foto wählen. Unterwegs mit dem Scanner <b>in der App</b> scannen, nicht mit der Handy-Kamera.</div>
      <div class="row" style="margin-top:.5em"><label class="btn small" style="flex:none">📷 Anderes Foto<input type="file" accept="image/*" class="hidden" data-a="photo"></label>
        <button class="small danger" style="flex:none" data-a="del">Verknüpfung entfernen</button></div>`
    : `<div class="help">Steht am Ort schon ein QR-Code (Schild, Plakat, Verpackung)? Foto davon wählen – der Editor liest den Inhalt aus, und die App akzeptiert dann genau diesen Code als ${what}.</div>
      <div class="row" style="margin-top:.5em;align-items:center"><label class="btn small" style="flex:none">📷 Foto wählen<input type="file" accept="image/*" class="hidden" data-a="photo"></label>
        <input placeholder="… oder Inhalt des Codes einfügen" data-a="txt" style="flex:3"></div>`}
    <div data-a="pick"></div></div>`;
  const set = (val, thumb) => { obj[key] = val.trim(); obj[imgKey] = thumb || null; save(); renderNav(); aliasUi(box, obj, key, imgKey, what); toast('Fremder QR-Code verknüpft'); };
  $('[data-a=photo]', box).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    toast('Suche QR-Code im Foto …');
    let res;
    try { res = await SJ.decodeQrImage(f); } catch (err) { toast('Foto konnte nicht gelesen werden.'); return; }
    if (!res.codes.length) { toast('Kein QR-Code erkannt. Näher ran, gerade von vorn und scharf fotografieren – oder den Inhalt per Hand eintragen.', 6000); return; }
    if (res.codes.length === 1) return set(res.codes[0], res.thumb);
    $('[data-a=pick]', box).innerHTML = '<div class="small muted" style="margin-top:.5em">Mehrere Codes erkannt – welcher ist gemeint?</div>' +
      res.codes.map((c, i) => `<button class="small" style="display:block;margin-top:.3em;text-align:left;word-break:break-all" data-i="${i}">${SJ.esc(c.slice(0, 120))}</button>`).join('');
    $$('[data-i]', box).forEach(b => b.onclick = () => set(res.codes[+b.dataset.i], res.thumb));
  };
  const del = $('[data-a=del]', box); if (del) del.onclick = () => { obj[key] = ''; obj[imgKey] = null; save(); aliasUi(box, obj, key, imgKey, what); };
  const txt = $('[data-a=txt]', box); if (txt) txt.onchange = () => txt.value.trim() && set(txt.value, null);
}

function recorder(target, rawKey, box) {
  // target: Objekt mit .audio (fertige Aufnahme) und .effect (Stimmeffekt), z. B. station.call oder hunt.introMedia
  let mr = null, chunks = [], t0 = 0, tick = null;

  async function process(rawBlob) {
    box.innerHTML = '<span class="muted">Effekt wird angewendet …</span>';
    try {
      const buf = await SJ.audio.decode(rawBlob);
      const out = await SJ.audio.applyEffect(buf, target.effect);
      target.audio = await SJ.blobToDataUrl(SJ.audio.toWav(out));
      save();
    } catch (e) { toast('Audio konnte nicht verarbeitet werden: ' + e.message, 4000); }
    render();
  }

  function render() {
    const has = !!target.audio;
    box.innerHTML = `
      <button id="recBtn" class="primary">🎙️ ${has ? 'Neu aufnehmen' : 'Aufnehmen'}</button>
      <label class="btn ghost" style="margin:0;color:var(--text)">📁 Datei<input type="file" accept="audio/*" id="recFile" class="hidden"></label>
      ${has ? `<button id="recPlay">▶ Anhören</button><button id="recDel" class="danger small">✕</button>
      <span class="small muted">${Math.round(target.audio.length * 0.75 / 1024)} KB</span>` : '<span class="small muted">Noch keine Aufnahme</span>'}`;
    $('#recBtn', box).onclick = start;
    $('#recFile', box).onchange = async e => { const f = e.target.files[0]; if (f) { await SJ.db.set(rawKey, f); process(f); } };
    if (has) {
      $('#recPlay', box).onclick = () => SJ.audio.playUrl(target.audio);
      $('#recDel', box).onclick = () => { target.audio = null; SJ.db.del(rawKey); save(); render(); };
    }
  }

  async function start() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } }); }
    catch (e) { toast('Kein Mikrofonzugriff: ' + e.message, 4000); return; }
    chunks = []; mr = new MediaRecorder(stream);
    mr.ondataavailable = e => chunks.push(e.data);
    mr.onstop = async () => {
      stream.getTracks().forEach(t => t.stop()); clearInterval(tick);
      const blob = new Blob(chunks, { type: mr.mimeType });
      await SJ.db.set(rawKey, blob); // Original behalten, damit der Effekt später gewechselt werden kann
      process(blob);
    };
    mr.start(); t0 = Date.now();
    box.innerHTML = `<span class="dot"></span><span id="recT">0 s</span><button id="recStop" class="danger">■ Stopp</button>`;
    tick = setInterval(() => { const el = $('#recT', box); if (el) el.textContent = Math.round((Date.now() - t0) / 1000) + ' s'; }, 250);
    $('#recStop', box).onclick = () => mr.stop();
  }

  render();
  return {
    // Effekt geändert: Original neu verarbeiten
    async rerender() {
      const raw = await SJ.db.get(rawKey);
      if (raw) process(raw);
      else if (target.audio) toast('Originalaufnahme nicht mehr vorhanden – bitte neu aufnehmen, um den Effekt zu ändern.', 4000);
    },
  };
}

/* ------------------------------------------------------------ Verschlüsselungs-Helfer */
function viewCipher() {
  main.innerHTML = `
    <h2>🔏 Verschlüsselungs-Helfer</h2>
    <p class="muted">Klartext eingeben, Verfahren wählen, Ergebnis kopieren und in eine Station einfügen (oder ausdrucken). Die Kinder knacken es dann mit dem passenden Werkzeug in der App.</p>
    <fieldset><legend>Klartext</legend>
      <textarea id="cIn" rows="3">TREFFPUNKT AN DER ALTEN EICHE</textarea>
      <div class="row">
        <div><label>Verfahren</label><select id="cMode">
          <option value="caesar">Caesar (verschieben)</option>
          <option value="atbash">Atbash (A↔Z)</option>
          <option value="vigenere">Vigenère (Schlüsselwort)</option>
          <option value="a1z26">Buchstaben → Zahlen</option>
          <option value="morse">Morsecode</option>
          <option value="reverse">Rückwärts</option>
        </select></div>
        <div><label>Schlüssel (Zahl oder Wort)</label><input id="cKey" value="3"></div>
      </div>
    </fieldset>
    <fieldset><legend>Geheimtext</legend>
      <div class="tool-out" id="cOut" style="font-size:1.2em"></div>
      <button id="cCopy" style="margin-top:.6em">📋 Kopieren</button>
    </fieldset>`;
  const run = () => {
    const t = $('#cIn').value, k = $('#cKey').value, m = $('#cMode').value, c = SJ.cipher;
    $('#cOut').textContent = {
      caesar: () => c.caesar(t, parseInt(k, 10) || 0), atbash: () => c.atbash(t), vigenere: () => c.vigenere(t, k),
      a1z26: () => c.toNumbers(t), morse: () => c.toMorse(t), reverse: () => c.reverse(t),
    }[m]();
  };
  ['cIn', 'cKey', 'cMode'].forEach(id => $('#' + id).addEventListener('input', run));
  $('#cCopy').onclick = () => navigator.clipboard.writeText($('#cOut').textContent).then(() => toast('Kopiert'));
  run();
}

/* ------------------------------------------------------------ Druckansicht */
function qrImg(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  return q.createDataURL(8, 2);
}
function viewPrint() {
  const cards = [];
  if (hunt.appUrl) cards.push({ lbl: '🚀 START', sub: 'Mit der Handy-Kamera scannen', txt: hunt.appUrl });
  hunt.stations.forEach((s, i) => {
    if (s.arrival === 'qr') cards.push({ lbl: `Station ${i + 1}: Ankunft`, sub: s.title + (s.arrivalAlias ? ' (Ersatz – fremder Code verknüpft)' : ''), txt: SJ.codeUrl(hunt.appUrl, s.arrivalCode) });
    if (s.puzzle.type === 'qr') cards.push({ lbl: `Station ${i + 1}: Lösung`, sub: s.title + (s.puzzle.solveAlias ? ' (Ersatz – fremder Code verknüpft)' : ' (verstecken!)'), txt: SJ.codeUrl(hunt.appUrl, s.puzzle.solveCode) });
  });
  const roleCards = hunt.items.filter(it => it.name);
  main.innerHTML = `
    <div class="noprint">
      <h2>🖨 Druckbogen</h2>
      <p class="muted">${hunt.appUrl ? '' : '⚠ Unter „Geschichte &amp; Einstellungen“ ist keine App-Adresse eingetragen – die QR-Codes funktionieren dann nur mit dem Scanner in der App, nicht mit der normalen Kamera. '}Kleine Beschriftungen bitte vor dem Verstecken abschneiden oder umknicken.</p>
      <button class="primary" onclick="window.print()">Drucken</button>
      <hr style="border-color:var(--line);margin:1.5em 0">
    </div>
    <div class="printpage"><div class="qrgrid">
      ${cards.map(c => `<div class="qrcard"><div class="lbl">${SJ.esc(c.lbl)}</div><img src="${qrImg(c.txt)}"><div class="sub">${SJ.esc(c.sub)}</div></div>`).join('') || '<p>Keine QR-Codes nötig (keine Station mit QR-Ankunft oder QR-Rätsel).</p>'}
    </div></div>
    ${roleCards.length ? `<div class="printpage"><h3 class="noprint">Anhänger für die Gegenstände</h3><div class="qrgrid">
      ${roleCards.map((it, i) => `<div class="qrcard"><div class="sub">Gegenstand ${i + 1}</div><div class="lbl" style="font-size:1.6em;margin:.4em 0">${SJ.esc(it.name)}</div><div class="sub">Deine Rolle wird sich zeigen …</div></div>`).join('')}
    </div></div>` : ''}`;
  // Spickzettel für die Spielleitung (geheim!)
  const sol = s => s.puzzle.type === 'code' ? (s.puzzle.answers || '–') : s.puzzle.type === 'qr' ? 'QR-Code scannen' + (s.puzzle.solveAlias ? ' (auch fremder Code)' : '') : s.puzzle.type === 'photo' ? 'Beweisfoto' : 'Weiter';
  main.insertAdjacentHTML('beforeend', `<div class="printpage"><h3 class="noprint">Spickzettel für die Spielleitung</h3>
    <div class="qrcard" style="text-align:left;border-style:solid"><div class="lbl">🔒 Spickzettel Spielleitung: ${SJ.esc(hunt.title)}</div>
    <div class="sub" style="margin:.3em 0 .8em">Nicht den Kindern zeigen. Freigabe-Code am Telefon nennen → Team gibt ihn unter „Notfall“ ein → Station gilt als gelöst.</div>
    <table class="cheat"><tr><th>#</th><th>Station</th><th>Freigabe-Code</th><th>Lösung</th><th>Code-Teil</th></tr>
    ${hunt.stations.map((s, i) => `<tr><td>${i + 1}</td><td>${SJ.esc(s.title)}</td><td class="rc">${SJ.esc(s.releaseCode || '')}</td><td>${SJ.esc(sol(s))}</td><td>${SJ.esc(s.reward.fragment || '')}</td></tr>`).join('')}
    </table>
    <div style="margin-top:.8em">Admin-PIN der App: <b>${SJ.esc(hunt.adminPin || '–')}</b> &nbsp;·&nbsp; Spielleitung öffnen: 5× auf den Titel tippen${hunt.emergencyPhone ? ` &nbsp;·&nbsp; Notfallnummer in der App: ${SJ.esc(hunt.emergencyPhone)}` : ''}</div>
    </div></div>`);
  const act = [];
  hunt.stations.forEach((s, i) => {
    const todo = [];
    if (s.arrival === 'qr') todo.push('QR-Code „Ankunft“ gut sichtbar anbringen');
    if (s.puzzle.type === 'qr') todo.push('QR-Code „Lösung“ verstecken');
    hunt.markers.filter(k => k.stationId === s.id).forEach(k => todo.push(k));
    if (todo.length || s.planNote) act.push({ head: `Station ${i + 1}: ${s.title}`, s, todo });
  });
  const loose = hunt.markers.filter(k => !hunt.stations.some(s => s.id === k.stationId));
  if (loose.length) act.push({ head: 'Ohne Station', todo: loose });
  const line = t => typeof t === 'string' ? `<div class="chk"><span class="box"></span><div>${SJ.esc(t)}</div></div>`
    : `<div class="chk"><span class="box"></span><div>${SJ.MARKER_TYPES[t.type].icon} ${SJ.esc(t.note || SJ.MARKER_TYPES[t.type].name)}
        <div class="sub">${t.lat.toFixed(5)}, ${t.lng.toFixed(5)}</div>${t.photo ? `<img src="${t.photo}" style="width:45%;border-radius:6px;margin-top:4px">` : ''}</div></div>`;
  if (act.length) main.insertAdjacentHTML('beforeend', `<div class="printpage"><h3 class="noprint">Aufbau-Checkliste für den Partytag</h3>
    <div class="qrcard" style="text-align:left;border-style:solid"><div class="lbl">Aufbau-Checkliste: ${SJ.esc(hunt.title)}</div>
    ${act.map(a => `<div style="margin-top:.9em;break-inside:avoid"><b>${SJ.esc(a.head)}</b>${a.s && a.s.planNote ? ` <span class="sub">– ${SJ.esc(a.s.planNote)}</span>` : ''}
      ${a.s && a.s.travel.lat != null ? `<div class="sub">${a.s.travel.lat.toFixed(5)}, ${a.s.travel.lng.toFixed(5)}</div>` : ''}
      ${a.todo.map(line).join('')}</div>`).join('')}</div></div>`);
  $('aside').classList.add('noprint');
}

/* ------------------------------------------------------------ Verstecke & Notizen */
function viewMarkers() {
  const render = () => {
    main.innerHTML = `
      <h2>📦 Verstecke &amp; Notizen</h2>
      <p class="muted">Stellen, an denen ihr etwas Physisches versteckt (QR-Code, UV-Botschaft, Kiste …), und Notizen zur Route. Am einfachsten markiert ihr sie vor Ort im <a href="plan.html" target="planung">Planungsmodus</a> auf dem Handy. Hier könnt ihr sie bearbeiten oder per Klick in die Karte neue anlegen. Die Kinder sehen davon nichts. Unter „Drucken“ entsteht daraus eine Aufbau-Checkliste.</p>
      <div id="map"></div>
      <fieldset style="margin-top:1.2em"><legend>Liste (${hunt.markers.length})</legend><div id="mlist"></div></fieldset>`;
    if (map) { map.remove(); map = null; }
    map = makeMap($('#map'));
    const ll = drawRoute(map, null);
    if (ll.length) map.fitBounds(ll, { padding: [40, 40], maxZoom: 18 }); else map.setView([51.72, 8.75], 13);
    map.on('click', e => {
      hunt.markers.push({ id: SJ.uid(), type: 'hide', lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6), acc: null, note: '', stationId: '', photo: null, t: Date.now() });
      save(); renderNav(); render();
    });
    const box = $('#mlist');
    if (!hunt.markers.length) box.innerHTML = '<p class="muted small">Noch nichts markiert.</p>';
    hunt.markers.forEach((k, i) => {
      const row = document.createElement('div'); row.className = 'itemrow'; row.style.gridTemplateColumns = '140px 2fr 1fr auto';
      row.innerHTML = `<select data-k="type">${Object.entries(SJ.MARKER_TYPES).map(([v, t]) => `<option value="${v}">${t.icon} ${t.name}</option>`).join('')}</select>
        <div><textarea data-k="note" rows="2" placeholder="Was wird hier versteckt, und wo genau?"></textarea>
          <div class="small muted">${k.lat.toFixed(5)}, ${k.lng.toFixed(5)}${k.acc ? ` · GPS ±${k.acc} m` : ''}</div>
          ${k.photo ? `<img class="thumb" src="${k.photo}">` : ''}</div>
        <select data-k="stationId"><option value="">(keine Station)</option>${hunt.stations.map((s, n) => `<option value="${s.id}">${n + 1}. ${SJ.esc(s.title)}</option>`).join('')}</select>
        <button class="small danger">✕</button>`;
      bind(row, k, key => { if (key === 'type') render(); });
      $('button', row).onclick = () => { hunt.markers.splice(i, 1); save(); renderNav(); render(); };
      box.appendChild(row);
    });
  };
  render();
}

/* ------------------------------------------------------------ Prüfung */
function viewCheck() {
  const res = SJ.validate(hunt);
  const grp = (lvl, title, icon) => {
    const xs = res.filter(x => x.level === lvl);
    return xs.length ? `<fieldset><legend>${icon} ${title} (${xs.length})</legend>${xs.map(x =>
      `<p style="margin:.5em 0"><b>${SJ.esc(x.where)}:</b> ${SJ.esc(x.msg)} ${x.st ? `<a href="#" data-go="${x.st}">öffnen</a>` : ''}</p>`).join('')}</fieldset>` : '';
  };
  main.innerHTML = `<h2>✅ Prüfung</h2>
    <p class="muted">Sucht nach Lücken und Widersprüchen im Spiel. Die Prüfung ersetzt nicht den Probelauf vor Ort, findet aber alles, was sich am Schreibtisch finden lässt.</p>
    ${res.length ? '' : '<fieldset><legend>Alles in Ordnung</legend><p>Keine Auffälligkeiten gefunden.</p></fieldset>'}
    ${grp('err', 'Fehler – so würde das Spiel hängen bleiben', '⛔')}
    ${grp('warn', 'Warnungen', '⚠️')}
    ${grp('info', 'Hinweise', 'ℹ️')}`;
  $$('[data-go]', main).forEach(a => a.onclick = e => { e.preventDefault(); show('st:' + a.dataset.go); });
}

/* Planungsdaten aus einer Datei (vom Handy) in das Spiel hier übernehmen */
function mergePlan(inc) {
  const order = [];
  inc.stations.forEach(x => {
    let s = hunt.stations.find(y => y.id === x.id);
    if (!s) s = x; // im Planungsmodus neu angelegt
    else {
      s.travel.lat = x.travel.lat; s.travel.lng = x.travel.lng; s.travel.radius = x.travel.radius;
      s.arrival = x.arrival; s.planNote = x.planNote; s.title = x.title;
    }
    order.push(s);
  });
  // Stationen, die es nur hier gibt, bleiben am Ende erhalten
  hunt.stations.forEach(s => { if (!order.includes(s)) order.push(s); });
  hunt.stations = order;
  hunt.markers = inc.markers;
  hunt.track = inc.track;
}

/* ------------------------------------------------------------ Export / Import / Testen */
$('#btnExport').onclick = () => {
  SJ.download('hunt.json', new Blob([JSON.stringify(hunt)], { type: 'application/json' }));
  const errs = SJ.validate(hunt).filter(x => x.level === 'err').length;
  toast(errs ? `hunt.json gespeichert. Achtung: Die Prüfung meldet noch ${errs} Fehler.` : 'hunt.json gespeichert – neben index.html hochladen', 4000);
};
$('#btnImport').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const inc = SJ.normalizeHunt(JSON.parse(await f.text()));
    const shared = inc.stations.filter(x => hunt.stations.some(y => y.id === x.id)).length;
    if (shared && confirm(`Die Datei gehört zu diesem Spiel (${shared} gleiche Stationen).\n\nOK = nur Planungsdaten übernehmen: Positionen, Radien, Ankunftsart, Notizen, neue Stationen, Verstecke und Weg. Texte, Rätsel und Aufnahmen hier bleiben unverändert.\n\nAbbrechen = das komplette Spiel durch die Datei ersetzen.`)) {
      mergePlan(inc); save(); show('map'); toast('Planungsdaten übernommen');
    } else { hunt = inc; save(); show('game'); toast('Importiert: ' + hunt.title); }
  }
  catch (err) { toast('Datei ungültig: ' + err.message, 4000); }
  e.target.value = '';
};
// Testen: Die Spieler-App liest den aktuellen Entwurf direkt aus dem Browser-Speicher (kein Export/Upload nötig).
function openTest(startIdx) {
  // Fenster SOFORT im Klick öffnen – sonst blockieren Safari/Firefox es als Popup
  const url = 'index.html?hunt=editor&fresh=1' + (startIdx != null ? '&start=' + startIdx : '');
  const w = window.open('', 'spieltest');
  SJ.db.set('editorHunt', JSON.parse(JSON.stringify(hunt))).then(() => {
    if (w) { w.location.href = url; w.focus(); }
    else { toast('Das Testfenster wurde blockiert – die App öffnet sich in diesem Tab. Zurück zum Editor mit „Zurück“.', 5000); setTimeout(() => { location.href = url; }, 1200); }
  }).catch(e => { if (w) w.close(); toast('Speichern für den Test fehlgeschlagen: ' + e.message, 6000); });
}
$('#btnTest').onclick = () => openTest(null);
$('#btnPrint').onclick = () => show('print');

/* ------------------------------------------------------------ Start */
$('#ver').textContent = 'Version ' + SJ.VERSION;
(async () => {
  const stored = await SJ.db.get('editorHunt').catch(() => null);
  if (stored) hunt = SJ.normalizeHunt(stored);
  else {
    try { hunt = SJ.normalizeHunt(await (await fetch('hunt.json', { cache: 'no-store' })).json()); } catch (e) { /* kein Demo */ }
  }
  show('game');
})();
