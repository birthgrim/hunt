# Schatzsuche-App – Anleitung

Zwei Teile:

- **`editor.html`** – für euch: Geschichte, Stationen, Karte, Anrufe, QR-Codes
- **`index.html`** – die Spieler-App für das Handy der Kinder
- **`plan.html`** – der Planungsmodus fürs Handy: Route ablaufen, Stationen, Verstecke und Notizen vor Ort markieren

Keine Installation, kein Server-Code, kein App Store. Es sind reine Web-Dateien.

## 1. Online stellen (einmalig, kostenlos)

Standort, Kamera und Mikrofon funktionieren in Browsern **nur über HTTPS**. Am einfachsten geht das mit **GitHub Pages**:

1. Auf github.com ein neues Repository anlegen, z. B. `schatzsuche`. Es muss „Public“ sein.
2. „Add file → Upload files“ wählen und den **Inhalt** dieses Ordners hochladen, mit allen Unterordnern.
3. Unter Settings → Pages bei Source „Deploy from a branch“ wählen, dann `main` / `root` und Save.
4. Nach ca. einer Minute ist die App erreichbar unter `https://<name>.github.io/schatzsuche/`.

Alternative ohne GitHub: Netlify Drop (app.netlify.com/drop). Dort zieht ihr den Ordner einfach hinein.

## 2. Spiel bauen

1. `…/schatzsuche/editor.html` am Laptop öffnen. Zum Start ist ein Demo-Spiel geladen.
2. Unter **Geschichte & Einstellungen** tragt ihr ein:
   - die **App-Adresse** (für die QR-Codes)
   - eine Notfallnummer
   - die Admin-PIN
3. Stationen anlegen. Jede Station hat sechs Bausteine, die sich beliebig kombinieren lassen:
   1. **Weg dorthin:**
      - Text unterwegs
      - Navigation: Pfeil, Heiß/Kalt oder nur Text
      - Ankunft per GPS-Radius, QR-Code oder Knopf
   2. **Anruf:** Das Handy klingelt bei der Ankunft. Die Nachricht nehmt ihr direkt im Editor auf und wählt einen Stimmeffekt.
   3. **Inhalt:** Story- oder Rätseltext und ein Bild
   4. **Signal-Rätsel:** Morsecode, Melodie oder Telefon-Wähltöne
   5. **Aufgabe:** Lösungswort, versteckter QR-Code, Beweisfoto oder einfach „Weiter“. Dazu gestufte Hinweise mit Strafminuten.
   6. **Belohnung:**
      - Code-Teil fürs Zahlenschloss
      - neue Werkzeuge
      - Rollen-Enthüllung für die Gegenstände
4. **Gegenstände & Rollen:** Jedes Kind trägt einen Gegenstand. Die Rolle erscheint erst, wenn eine Station sie enthüllt.
5. **Verschlüsselungs-Helfer:** Klartext eingeben und Caesar, Atbash, Vigenère, Zahlen, Morse oder Rückwärts wählen. Das Ergebnis kopiert ihr in eine Station.
6. **▶ Testen** öffnet die Spieler-App mit eurem aktuellen Stand im selben Browser.

Die Entwürfe werden **im Browser** gespeichert. Gleicher Rechner und gleicher Browser heißt also: Alles ist noch da. Zur Sicherheit ab und zu exportieren.

## 2b. Route ablaufen (Planungsmodus)

Voraussetzung: Die App liegt schon online (Schritt 1). Dann auf dem Handy `…/schatzsuche/plan.html` öffnen und den Standort erlauben.

1. **Spiel aufs Handy holen:** Beim ersten Öffnen lädt der Planungsmodus das veröffentlichte Spiel (`hunt.json`). Einen neueren Stand vom Laptop ladet ihr über Menü → „hunt.json laden“.
2. **Ablaufen und markieren:** An jeder Stelle kurz stehen bleiben, bis oben „GPS gut“ steht, dann:
   - **📍 Rätsel-Stelle** legt hier eine neue Station an. Eine vorhandene Station verschiebt ihr über das Stift-Symbol in der Liste („An diesen Punkt verschieben“).
   - **📦 Versteck** markiert, wo etwas Physisches hinkommt (QR-Code, UV-Botschaft, Kiste), mit Text, zugehöriger Station und Foto.
   - **📝 Notiz** für alles andere, z. B. „hier Straße überqueren“.
   - Ist das GPS schlecht, tippt den Punkt auf der Karte an. Die Knöpfe verwenden dann diesen Punkt.
3. **Radien prüfen:** Der Radius wird passend zur gemessenen GPS-Genauigkeit vorgeschlagen. Lauft ihr später wieder in den Radius einer GPS-Station, meldet das Handy „Hier würde Station X auslösen“. So seht ihr, wo die Kinder die Ankunft tatsächlich bekommen.
4. **Weg aufzeichnen** (Menü): zeigt die echte Streckenlänge und eine grobe Gehzeit.
5. **Probespielen** (Menü): startet die Spieler-App mit genau diesem Entwurf.
6. **Zurück zum Laptop:** Menü → „Als hunt.json sichern / teilen“, die Datei an euch selbst schicken und im Editor importieren. Der Editor bietet dann an, **nur die Planungsdaten** zu übernehmen (Positionen, Radien, neue Stationen, Verstecke, Weg). Eure Texte, Rätsel und Aufnahmen am Laptop bleiben dabei unverändert.

Im Editor findet ihr die Markierungen unter **Verstecke & Notizen** und auf allen Karten. **Drucken** erzeugt daraus eine Aufbau-Checkliste für den Partytag. **Prüfung** listet Lücken und Widersprüche im Spiel auf, z. B. Stationen ohne Kartenpunkt oder Rätsel ohne Lösung.

## 3. Für die Kinder veröffentlichen

1. **⬇ Export** speichert die Datei `hunt.json`.
2. Diese `hunt.json` ins Repository hochladen. Sie ersetzt das Demo.
3. **🖨 Drucken** erzeugt die QR-Codes und die Anhänger für die Gegenstände.
4. Den Start-QR-Code (oder den Link) bekommen die Kinder. Sie öffnen ihn, tippen auf „Mission starten“ und erlauben Standort, Kompass und Kamera.

Tipp: Im Browser „Zum Home-Bildschirm hinzufügen“ wählen. Dann läuft die App wie eine normale App, und nach dem ersten Öffnen funktioniert sie auch **offline** (Funkloch im Wald).

## 4. Spielleitung während des Spiels

Tippt in der App **5× schnell auf den Titel** und gebt die Admin-PIN ein. Dann könnt ihr:

- die Ankunft auslösen (falls das GPS spinnt)
- eine Station als gelöst markieren
- zu einer Station springen
- die Lösung anzeigen
- das Spiel zurücksetzen

Der Spielstand wird auf dem Handy gespeichert. Auch nach versehentlichem Schließen geht es an derselben Stelle weiter.

## Vor dem großen Tag

- Die Route **einmal komplett mit der App ablaufen**, am besten mit dem Handy, das die Kinder benutzen. GPS-Radien im Wald großzügig wählen (25–40 m).
- Den Ton am Handy laut stellen und das Handy aus dem Lautlos-Modus nehmen. Sonst hört man Anruf und Signale nicht.
- iPhone: Der Kompass muss beim Start einmal erlaubt werden. Die App fragt danach.
- Die App muss unterwegs **geöffnet bleiben**. Bei gesperrtem Bildschirm oder in einer anderen App erkennt das Handy die Ankunft per GPS nicht.
- QR-Codes am besten mit dem **Scanner in der App** scannen. Ist die App auf einem iPhone auf dem Home-Bildschirm installiert, öffnet die normale Kamera den Code in Safari, und dort beginnt das Spiel von vorn.
- Die Datei `hunt.json` enthält auch Lösungen und Verstecke. Wer die Adresse kennt, könnte sie lesen.
- Powerbank mitgeben: GPS und ein dauerhaft eingeschalteter Bildschirm kosten Akku.

## 5. Weihnachts-Escape im NORD-Design

Im Editor unter **Geschichte & Einstellungen → 🎄 Design & Intro**:

1. **Aussehen** auf „N.O.R.D. – Ermittlungssoftware“ stellen.
2. Optional **„Vorlagetexte einsetzen“**: füllt Einleitung (Einsatzbefehl), Finale, Sprechtext, Absender und Eilmeldung. Titel, Stationen und Aufnahmen bleiben unverändert.
3. **Intro-Video** wählen (`intro_weihnachtsmann.mp4`, ca. 0,5 MB). Es wird in die Spieldatei eingebettet.
4. **Sprachnachricht aufnehmen**: Sprechtext ablesen, Stimmeffekt wählen (z. B. Funkgerät). Der Effekt lässt sich nachträglich wechseln.
5. Exportieren und die `hunt.json` wie gewohnt hochladen.

Ablauf in der App: Agenten-Login → Eilmeldung → „Nachricht öffnen“ → Video → Sprachnachricht → Einsatzbefehl → „Einsatz starten“.
Das Intro läuft nur beim ersten Start. Danach ist es unter „Akte“ oder auf dem Einsatzbefehl wiederholbar. Spielleitung: 5× auf die Schneeflocke tippen (im Intro) bzw. auf den Titel.

Aus „Station“ wird „Einsatzort“, aus Werkzeuge „Labor“, aus Team „Akte“, aus Anrufen „Funksprüche“. Alles andere funktioniert wie im klassischen Design.

## 6. Fremde QR-Codes verwenden (Schild, Plakat, Verpackung …)

Bei einer Station mit Ankunft „QR-Code“ oder Aufgabe „QR-Code finden“ erscheint der Kasten **📷 Fremder QR-Code**:

1. **Foto wählen** – der Editor liest den Code aus (auch klein, schräg oder hell auf dunkel). Sind mehrere Codes auf dem Foto, wählt ihr den richtigen aus. Klappt es nicht: näher ran, gerade von vorn, scharf – oder den Inhalt per Hand einfügen.
2. Die App akzeptiert dann **diesen fremden Code und zusätzlich euren eigenen** (der eigene Ausdruck dient als Ersatz, falls das Schild weg oder beschädigt ist).
3. Wichtig: Die Kinder müssen mit dem **Scanner in der App** scannen. Die normale Handy-Kamera würde die Webseite hinter dem fremden Code öffnen.

Vor dem Spieltag den fremden Code einmal vor Ort mit der App scannen – manche Schilder sind verkratzt oder spiegeln.

## 7. Testen

- **Am Laptop (sofort, ohne Hochladen):** In jeder Station oben **„▶ Diese Station testen“**. Die App öffnet sich in einem neuen Fenster direkt auf dem Weg zu dieser Station – ohne Intro. Oben erscheint eine lila **Testleiste**: 📍 Ankunft, ✅ Lösen, ⏭ Nächste, 🎬 Intro. So geht man alles am Schreibtisch durch, auch GPS-Stationen.
  „▶ Ganzes Spiel testen“ startet von vorn mit Intro.
- **Am Handy (draußen, echtes GPS):** Das Handy kennt den Entwurf vom Laptop nicht. Also: Exportieren → `hunt.json` auf GitHub hochladen → App-Adresse auf dem Handy öffnen. (Alternativ den Editor direkt auf dem Handy öffnen und dort „Diese Station testen“.)
- Nach dem Test am Handy das Spiel über die Spielleitung (5× auf den Titel tippen) zurücksetzen.
- **Fremden QR-Code am Laptop prüfen:** „▶ Diese Station testen“ → in der Testleiste **🖼 Code-Foto** → Foto des Schildes wählen. Die App reagiert genau so, als hätte das Team den Code gescannt. Bei einem falschen Code zeigt sie im Test an, was sie gelesen hat.
- **Welche Version läuft?** Im Editor steht sie neben der Überschrift, in der App in der Testleiste und im Spielleiter-Menü. Stimmt sie nach dem Hochladen nicht, Seite einmal neu laden.
- Findet das Team den Lösungs-Code, bevor GPS die Ankunft erkennt (im Wald häufig): Spielleitung öffnen (5× auf den Titel tippen) → „Lösungs-Code schon jetzt scannen“. Zählt als Ankunft und Lösung.

## 8. Freigabe-Codes (Notfall-Joker der Spielleitung)

Jede Station hat einen geheimen, vierstelligen **Freigabe-Code** (im Editor beim Rätsel, änderbar mit „Neuer Code“).
Alle Codes stehen auf dem **Spickzettel** im Druckbogen – zusammen mit Lösungen, Code-Teilen und Admin-PIN.

So geht's, wenn eine Station nicht lösbar ist (Handy war aus, GPS verpasst, Schild weg):
1. Das Team ruft dich an.
2. Du nennst den Freigabe-Code der Station, an der es hängt.
3. Das Team tippt ihn in der App unter **„Notfall“ → „Freigabe-Code“** ein (oder einfach ins Lösungsfeld).
4. Die Station gilt als gelöst – mit Code-Teil, Rollen und freigeschalteten Werkzeugen. Weiter geht's zur nächsten.

Ein Code gilt nur für die Station, an der das Team gerade ist. Nach 3 falschen Codes ist die Eingabe 30 Sekunden gesperrt.
