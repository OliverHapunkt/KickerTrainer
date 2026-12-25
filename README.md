# KickerTrainer

Web-App für gezieltes Tischfußball-Training: Schüsse und Pässe üben, Treffer erfassen, Schwächen in der Statistik finden. Läuft komplett im Browser, optimiert für das iPad am Kickertisch.

![Version](https://img.shields.io/badge/version-3.21.0-green)
![Platform](https://img.shields.io/badge/platform-iPad%20%7C%20Web-orange)

Die aktuelle Version steht auf dem Home-Screen ganz unten (z. B. `v3.21.0 · 2026-11-26`). Nach einem Deploy kannst du dort prüfen, ob dein Gerät die neue Version geladen hat.

---

## Neu in v3.87 (25.12.2026): weniger Tippen, schneller Start

Anlass: Nutzungsdaten. Von 13 Trainingseinheiten anderer Nutzer wurde eine beendet (meist nach etwa 3 Schüssen Schluss), nur 4 von 24 Spielen liefen ohne Oliver.

- **10-Bälle-Training** (`js/block.js`): Block spielen, danach einmal eintippen, wie viele drin waren. Je Ball ein Eintrag mit `blk`; Serien, Session-Verlauf und Ermüdungskurve lassen diese Einträge aus, weil die Reihenfolge unbekannt ist
- **Trainingsseite:** drei fertige Übungen (`S.lvl='simple'`), alles andere hinter „Profi“
- **Spiel zählen** (`js/schnell.js`): Namen eintippen, ein Handy zählt, auch ohne Konto. Läuft über die Offline-Technik (`OFF`, `quick:true`), wird mit Konto nach dem letzten Tor hochgeladen. Spiele ohne Konto werden nur auf Knopfdruck übernommen
- **Lobby:** startet ohne Frage wie zuletzt (`S.lastTable`), flache QR-Karte, eine Einstellungszeile, ein Hauptknopf je Zustand

## Features

### Bedienung
- **Zwei Hälften (v3.9):** Ganz links in der Tab-Leiste steht kein Ziel, sondern der **Umschalter**. Er trägt den Namen der anderen Hälfte und tauscht die ganze Leiste aus. Standard beim Start ist **Üben**, die Wahl bleibt gespeichert
  - Üben: Training · Challenges · Statistik · Mehr (Bernstein)
  - Spielen: Spiel · Gruppen · Rangliste · Mehr (Türkis)
  - „Mehr" hieß bis v3.8 „Einstellungen" – mit fünf Plätzen passt das Wort auf dem iPhone nicht mehr in seinen Platz. Die Seite selbst heißt weiter „Einstellungen"
  - Die Leiste wird aus `MODES` in `js/core.js` aufgebaut. Ein neues Tab = ein Eintrag dort plus ein Abschnitt in `index.html`
  - In der Spielen-Hälfte sind die reinen Übungs-Karten der Einstellungen ausgeblendet (`data-only="train"`). Konto, Daten und Gamification gelten für beide
- **Tab-Leiste** ist während des Trainings ausgeblendet
- **Training:** Hauptkarte „Aktuelle Übung“ mit Start und „+ Plan“ ganz oben, Konfiguration über „Anpassen“; Level als Abzeichen neben der Überschrift (antippen = Details)
- **Meine Übungen:** eine Übung hat eine oder mehrere Stationen. ▶ startet direkt (mehrere Stationen nacheinander), Antippen lädt sie
- **Ablauf:** „+ Station“ hängt die aktuelle Übung an; Ablauf starten oder als Übung speichern
- **Einstellungen:** Ansage, Spracheingabe, Schusserkennung, Konto, Sichern/Import
- **Pass-Skizze** im Training: 5er→3er von oben, angesagtes Ziel (Wall/Lane) als Pfeil hervorgehoben
- Eigene Dialoge statt Browser-Popups; kurze Einführung beim allerersten Start (nicht für bestehende Nutzer)
- Statistik ab 1000 px Breite (iPad quer) zweispaltig

### Disziplinen
- **Schuss 3er** – Techniken: Pull, Push, Snake, Tic-Tac, Frei
- **Schuss 2er** – Gerade, Bande, Lücke, Frei
- **Pass 5er→3er** – Brush, Stick, Kick, Bande, Frei
- **Pass 2er→5er** und **Pass 2er→3er** – Gerade, Bande, Frei
- **Kombi Pass+Schuss** – Pass und Schuss in einer Wiederholung

### Ziele
- Schuss: Tor-Segment 1–5 (1 = links aus Sicht des Schützen) oder „Tor (egal)“
- Pass: Wall, Lane oder „Egal“
- Ziele werden per Sprachansage genannt (Schuss: nur die Zahl, Pass: „wall“ / „lane“)

### Trainingssteuerung
- **Reihenfolge:** Gemischt, Serie oder **Schwachstellen** (schwache Ziele und Techniken kommen häufiger, Datenbasis: letzte 5/10/20 Sessions)
- **Timing:** Freies Tempo oder **Auf Signal** (Ziel kommt zufällig innerhalb der Regelzeit, danach bleibt nur das Reaktionsfenster von 1 bis 3 s)
- **Wertung Schuss:** Einfach (Treffer/Daneben) oder Genau (Segment tippen)
- **Umfang:** 10/20/30/50 Wiederholungen oder 5/10/15 Minuten

### Aufbauzeit, Eingabe und Erklärungen (v3.8)
- **Aufbauzeit** (Anpassen › „Aufbauzeit / Bereit“, gilt für Schuss und Pass, auch bei freiem Tempo): Nach jedem Versuch bleibt Zeit für Ball holen, hinlegen, Griffe. **Auto 3/5/8 s** = Countdown, „Ja“ oder Tippen auf BEREIT beendet ihn früher. **Tippen** = wartet auf „Ja“/Tippen. **Aus** = Ziel kommt sofort (nur bei freiem Tempo). Nach „Bereit“ folgen **0,5 s Griffzeit**, dann kommt die Ansage. Bei „Auf Signal“ und beim Schuss der Kombi ist die Aufbauzeit Pflicht (nie „Aus“). Der Standardtest bleibt mit `ready:'off'` unverändert (Protokoll v1)
- **Wertung „Genau“**: Fußleiste mit **← links daneben · Daneben (unklar) · rechts daneben →** (aus Schützensicht), dazu die Segmente 1–5. Gespeichert wie bisher: `l` (Segment, 0 = nicht im Tor) und `md` (`'l'`/`'r'` = Wand links/rechts). **Unklar** = `l = 0` ohne `md`
  - Unklar zählt in der Quote als Fehlschuss, steht aber **nicht** in „Wohin geht der Ball?“ (dort nur bekannte Orte, Hinweis mit Anzahl)
  - „Wohin geht der Ball?“ hat die Spalten 1–5, ← und →
  - **Auto-Treffer** (Einstellungen, vorher „Erkannten Schuss automatisch zählen“) gilt auch bei „Genau“: Der erkannte Schuss zählt als Treffer auf das angesagte Segment, das Korrekturfenster (2/3/5 s) zeigt „Auto-Treffer · Segment n · falsch? … · Restzeit“. Überschreiben per Segment, links, rechts, „Miss“ (sagen oder tippen), „Ja“ bestätigt. Ohne Auto-Treffer meldest du jedes Ergebnis selbst, ohne Zeitdruck
  - „Daneben mit Richtung“ betrifft nur noch die Wertung „Einfach“
- **Sprach-Wörterbuch** (`WORDS` in `sensors.js`, Hilfe-Tabelle wird daraus erzeugt): „Ja“ je nach Phase = bereit / Treffer bzw. gefangen / Zielsegment / Korrektur bestätigt. „Bereit“, „Los“ = nur bereit. „Miss“ (auch „daneben“, „nein“, „verloren“) = daneben bzw. verloren. „Links“/„Rechts“ = neben dem Tor. Bei Wortgruppen wie „links daneben“ zählt nur das erste Wort. „Ja“ in den ersten 0,7 s der Aufbauzeit wird ignoriert (spät erkannte Ergebnis-Wörter)
- **Erklärungen (ⓘ)**: `TIPS` in `ui.js`, ein Knopf `tipBtn('schlüssel')` öffnet die Erklärung (Sprachbefehle, Segmente, Daneben, Wertung, Timing, Aufbauzeit, Schusserkennung, Auto-Zählen, Torkarte, Wohin geht der Ball). Neue Erklärung = neuer Eintrag in `TIPS`
- **Hinweise zur Verfügbarkeit** der Spracheingabe (Internet, Diktierfunktion, Mikrofon-Konflikt) in den Einstellungen und als Meldung bei Fehlern der Spracherkennung

### Besser trainieren (v3.7)
- **Lernpfad** (Einstellungen › Trainingshilfen, Standard: an): Karte auf der Trainingsseite für die gewählte Disziplin und Technik. Drei Stufen: **Serie** → **Gemischt** → **Signal**. Eine Stufe gilt als geschafft, wenn die letzten 30 Aktionen auf dieser Stufe (in mindestens 2 Sessions) über der Schwelle liegen: 75 % / 65 % / 55 %. Die Schwellen sind erste Schätzwerte (`LP` in `js/learn.js`) und werden mit echten Daten nachjustiert. „Stufe starten“ stellt die Übung passend ein und beginnt. Der Stand wird aus den Einträgen berechnet, nicht gespeichert. Standardtests und Druckserien zählen nicht mit. Nicht für Kombi
- **Druckmodus** (Anpassen › Druckmodus: Aus / 3 / 5 / 8 / 10): Fehlschuss = Serie zurück auf 0. Ende, sobald die Serie erreicht ist oder der Umfang aufgebraucht. Ein Treffer vor dem Ziel kommt die Ansage „Matchball“ (Anzeige „MATCHBALL“). Die Konfiguration zeigt aus deiner bisherigen Quote, wie viele Versuche eine Serie im Schnitt braucht. Ergebnis (geschafft / beste Serie) in der Auswertung und an der Session (`pr`). Nicht für Kombi
- **Standardtest** (monatlich, Erinnerung abschaltbar): zwei Stationen mit festen Bedingungen: Schuss 3er (Technik Frei, Ziele 1–5, 25×, Wertung einfach) und Pass 5er→3er (Frei, Wall/Lane, 20×). Sessions tragen `cfg.std = 1` (Protokoll-Version). Zählt nur vollständig gespielt, je Monat der letzte Durchlauf. Karte auf der Trainingsseite (ab 30 erfassten Aktionen), Vergleich zum Vormonat in der Auswertung, „Standardtest-Verlauf“ in der Statistik. Änderungen am Protokoll nur mit neuer Versionsnummer
- **Ermüdungskurve** (Statistik): Quote nach Aktionsnummer im Trainingsblock (Pause über 20 Minuten = neuer Block), Gruppen zu je 20 Aktionen, ab 20 Aktionen je Gruppe. Eine Aussage („Quote fällt“ / „wird besser“) erscheint nur, wenn der Unterschied über der Zufallsstreuung liegt (Zwei-Stichproben-z-Test, 90 %); sonst steht dort ausdrücklich „kein klarer Verlauf“. Druckserien sind ausgenommen (enden am Treffer)

### Daneben mit Richtung
- Bei Wertung „Genau“ immer vorhanden (siehe v3.8). Einstellungen › „Daneben mit Richtung“ (Standard: aus) gilt nur noch für Wertung „Einfach“: teilt „Daneben“ in **← links** und **rechts →** (aus Sicht des Schützen)
- Gespeichert als Feld `md` (`'l'`/`'r'`) am Eintrag, im Konto in `extra`
- Auswertung: Karte „Fehlschüsse: links oder rechts?“ je Ziel mit Hinweis auf auffällige Tendenzen (≥ 70 % einer Seite bei ≥ 5 Fehlschüssen); bei „Genau“ fließt auch das danebengetroffene Segment ein. Korrektur in der Session-Liste, Spalte „Richtung“ im CSV
- Spracheingabe: „links“ / „rechts“
- Grundlage für spätere Schwachstellenanalyse, Technik-Tipps und Trainer-Auswertung (`missSide()` in `training.js`)

### Simple und Profi
- Schalter oben in der Übungskachel. **Neue Installationen starten in Simple**, bestehende bleiben in Profi mit ihren Einstellungen
- **Simple:** Übung (Schuss 3er oder Pass 5er) und Anzahl (10/20/50). Technik wird nicht abgefragt (immer „Frei“). Fest vorgegeben: alle Ziele, gemischt, freies Tempo, Aufbauzeit Auto 3 s (Tippen beendet früher), Wertung „Einfach“, kein Druckmodus, keine Stationen, keine eigenen Übungen
- **Profi:** alle Einstellungen wie bisher. Beide Modi haben getrennte Einstellungen (`S.simple` / `S.cfg`), Umschalten verändert nichts
- Voreinstellungen für neue Installationen: Ansage an, Gamification an (Challenges aus), Trainings-Tipps, Standardtest, Auto-Treffer und Schusserkennung aus. Standardtechnik im Profi-Modus Snake
- **Regler statt Chips für Zahlenwerte** (`slider()` in `home.js`): Anzahl (5–100) bzw. Minuten (1–30), Reaktionsfenster, Auto-Aufbauzeit, Druckmodus, Tore pro Satz beim Spiel (3–15). Im Simple-Modus rastet die Anzahl nur auf 10/20/50. Kategorien, Gewinnsätze (1–3) und Korrekturfenster (2/3/5 s) bleiben Chips, weil zu wenige Stufen. Während des Ziehens wird nur der Wert daneben aktualisiert, gespeichert wird beim Loslassen
- Die ganze Kopfzeile der Kachel klappt die Auswahl auf (Pfeil ▾/▴ am Knopf)

### Reaktionsschießen (Profi, Schuss 3er)
Ein Chip „Reaktionsschießen“, darunter zwei Varianten (eigene Disziplinen `r3` / `r3s`, damit die Statistik sie trennt). Logik in `js/reaktion.js`.
- **Lücken:** Immer nur **ein** Segment ist grün (pulsiert zusätzlich). Die Lücke wandert in **Rhythmen**: kurze Muster aus Segment + Dauer, die sich am Stück wiederholen, dazwischen Chaos (z. B. A×4, B×3, Chaos, A×4 …)
  - **Mit Ansage** (Standard): Ziel wird angesagt und mit Bernstein-Rahmen markiert, geschossen wird, wenn das Ziel grün ist. Jeder Rhythmus und jeder Chaos-Block enthält das Ziel
  - **Ohne Ansage:** geschossen wird aufs Segment, das gerade grün ist. Das wird dann als Ziel gespeichert
  - Stufe 1: grün 1,6–2,4 s, 1 Rhythmus, 4–5 Wiederholungen. Stufe 10: grün meist 0,14–0,23 s (unter der Reaktionsschwelle, nur über den Rhythmus zu treffen) plus ca. 14 % längere Lücken (0,6–1,0 s), 4 Rhythmen, 1–2 Wiederholungen, mehr Chaos
  - **Ablenkfarben** ab Stufe 6 (blau), ab 8 (+violett), bei 10 (+weiß), höchstens zwei gleichzeitig, nie auf dem grünen Segment. Keine Rot/Orange/Gelb-Töne (Farbschwäche, Verwechslung mit dem Zielrahmen)
- **Signal:** Ziel wird angesagt, nach 1,5–4 s zufälliger Wartezeit kommt ein **Piep mit Aufleuchten** des ganzen Bildschirms, das Ziel wird grün. Reaktionsfenster Stufe 1 = 1,5 s, Stufe 10 = 0,4 s. Vor dem Piep = zu früh, nach dem Fenster = zu langsam (Zeit wird trotzdem gespeichert). **Nur mit Schusserkennung startbar**
- **Schwierigkeit:** Fest (Stufe 1–10), Dynamisch (Startstufe per Regler, Treffer +0,5, Daneben −1), **Individuell**: aus deinen letzten 20 Reaktionszeiten (Median, mindestens 5), sodass du etwa jeden zweiten schaffst. Signal: Fenster = Median (0,25–1,5 s). Lücken: Grün ≈ 1,3× Median
- **Wertung mit Schusserkennung:** Timing automatisch, Ergebnis (Segment getroffen) per Korrekturfenster. 150 ms Toleranz nach dem Schließen (Flugzeit). „Zu spät“ bei Lücken ist eine Heuristik (bis 0,7 s nach dem Schließen)
- **Hilfe** beim Start als Dialog, mit „Nicht mehr anzeigen“; immer erreichbar über das ⓘ in der Konfiguration
- Einträge: `tm` (ok/early/late/none), `lv` (Stufe), `w` (Fenster, Signal), `na` (ohne Ansage). Laufen über das `extra`-Feld in die Cloud, keine Datenbank-Änderung
- Eigene Pieptöne der App sperren die Schusserkennung nicht mehr 400 ms lang (vorher hätte ein schneller Schuss nach dem Piep verschluckt werden können)

### Labor: Kamera-Probe (aus der Live-Version genommen)
- **Seit v3.24 nicht mehr erreichbar**: `index.html` setzt `window.KT_LAB=false`, `js/lab.js` wird dann nicht einmal geladen, Knopf und 7×-Tippen entfallen. Code und Test (`kamera-labor.test.js`) bleiben unverändert liegen. Wiedereinschalten: `window.KT_LAB` in `index.html` auf `true`
- Beschreibung unten gilt für eingeschaltetes Labor
- Freischalten: in den Einstellungen **7× auf die Versionsnummer** tippen. Danach gibt es dort den Knopf „Labor · Kamera-Probe“. Kein Schutz, nur versteckt; der Code ist ohnehin öffentlich
- Zweck: prüfen, ob eine Kamera am Tischrand erkennt, in welches Segment der Ball ging. Ändert nichts am Training, das Bild bleibt auf dem Gerät
- Ablauf: Rotes Rechteck per Regler über die Toröffnung legen (5 Streifen). Pro Kamerabild wird die Veränderung je Streifen gemessen. Der Ton löst aus, ausgewertet wird 150 ms vor bis 400 ms nach dem Schuss. Ergebnis: stärkster Streifen, „eindeutig“ ab 1,5× Abstand zum zweitbesten und mindestens 3× Ruhepegel
- Nach jedem Schuss tippt man das echte Segment (oder „daneben“). Die Seite zählt die Trefferquote der Erkennung, „Ergebnis kopieren“ liefert alle Werte als Text
- Logik in `js/lab.js` (`labAnalyze` ist reine Rechnung, im Terminal getestet)

### Schusserkennung (optional)
- Erkennung über **Ton**, **Erschütterung** (iPad direkt auf dem Tisch), **Ton + Erschütterung** oder **Ton oder Erschütterung**
- „Ton + Erschütterung“ löst am seltensten fälschlich aus (Stimmen, Nachbartisch)
- **Auto-Treffer** (optional): Erkannte Schüsse zählen als Treffer auf das angesagte Ziel, im Korrekturfenster (2/3/5 s) wird korrigiert („Ja“ bestätigt und geht weiter). Gilt bei „Einfach“ und „Genau“
- Reaktionszeiten werden nur mit aktiver Schusserkennung gemessen
- **Erkennungsregel:** Ein Schuss ist ein *plötzlicher und lauter* Knall – Spitze über der Schwelle **und** mindestens 3× so laut wie die Zeit kurz davor (`js/detector.js`). Dauerhafte Geräusche (Sprechen, Musik, rollender Ball) fallen so durch, ohne dass die Schwelle hochgedreht werden muss
- **Kalibrierung** (Einstellungen › „Schusserkennung kalibrieren & testen“, `js/calibrate.js`): 3 s Ruhe messen, dann 3 Schüsse aufs Tor. Schwelle = 40 % des leisesten Schusses, mindestens 3× die lauteste Ruhe-Spitze. Die App wählt selbst, ob Ton, Erschütterung oder beides verlässlich ist, und schaltet die Schusserkennung ein. Gilt pro Gerät; bei anderem Tisch oder Ort neu kalibrieren
- Ohne Kalibrierung: Schwelle folgt dem Umgebungspegel, Empfindlichkeit für Ton und Erschütterung per Regler einstellbar
- Bekannte Grenze: Sprechen oder Schreien, das schlagartig aus der Stille einsetzt, kann den Ton-Kanal einmal auslösen. Schutz: „Ton + Erschütterung“
- Testseite für Mikrofon, Sprachansage und Spracheingabe
- **iPhone quer:** eigenes Layout (Segmente und Rückmeldung im Fokus, Status und Balken kompakt)

### Spracheingabe (Beta)
- Wörterbuch siehe v3.8 (in der App: ⓘ im Training oder bei Spracheingabe)
- Nur verfügbar, wenn der Browser Spracherkennung unterstützt

### Gamification (abschaltbar, Standard: an)
- Einstellungen › Gamification: Hauptschalter, einzeln **XP & Level** und **Challenges**. Aus = App wie bisher
- **XP** werden nie gespeichert, sondern immer aus den Einträgen berechnet (ausgeschlossene Sessions zählen nicht, Formeländerungen gelten rückwirkend):
  - 1 XP pro Aktion; Treffer zusätzlich 2 XP × Schwierigkeit (bestimmtes Segment ×2, Wall/Lane ×1,5, „egal“ ×1, auf Signal zusätzlich ×1,5)
  - ab der 301. Aktion eines Tages nur 25 %; +20 XP je Session mit mindestens 20 Aktionen; XP aus geschafften Challenges
- **Level:** benötigte Gesamt-XP = 100 · (Level − 1)^1,8 (L5: 1.213, L10: 5.220, L20: 20.033). Titel: Einsteiger, Vereinsspieler, Ligaspieler, Turnierspieler, Profi
- **10 Challenges** (`js/gamification.js`, Liste `CHAL`): Warmlaufen, Linke Ecke, Rechte Ecke, Achterkette, Scharfschütze, Unter Druck, Passmaschine, Durchmarsch, Schwachstelle knacken, Eiserner Wille
  - „Starten“ übernimmt die vorkonfigurierte Übung und startet sie; Fortschritt zählt ab diesem Zeitpunkt, auch aus normalen Trainings mit passender Übung
  - Grenzwerte vorläufig, kalibriert an den Daten vom Oktober 2026
  - Stand der Challenges liegt in `kt2_settings` und wird **nicht** zwischen Geräten abgeglichen
- Training: Trefferserie ab 3 in der Kopfzeile (🔥); Auswertung zeigt XP, Level-Aufstieg und Challenge-Fortschritt

### Statistik
- Zeitraum: Letzte Session, Heute, 7 Tage, 30 Tage, Alles
- Filter nach Disziplin, Technik und Timing (frei / auf Signal)
- Erfolgsquote mit Vergleich zum vorherigen Zeitraum, Anzahl Aktionen, Sessions, Minuten
- Verlauf über Sessions bzw. innerhalb einer Session
- Torkarte und Segment-Matrix (Schüsse)
- Auswertung je Technik und Technik × Ziel
- Kombi: Auswertung Pass → Tor
- Reaktionszeit-Auswertung
- Vergleich „frei vs. auf Signal“
- Ermüdungskurve und Standardtest-Verlauf
- Kalenderansicht und Session-Liste mit Notizen; einzelne Sessions können aus der Wertung ausgeschlossen werden

### Daten
- **Ohne Konto** liegt alles lokal im Browser (`localStorage`). Die App funktioniert dann wie bisher, sendet nichts und lädt keine externen Bibliotheken
- **Sichern (JSON)**, **Tabelle (CSV)**, **Importieren (zusammenführen)** – Duplikate werden erkannt, so lassen sich Daten zwischen iPad und iPhone übertragen
- **Alle Daten löschen** (mit doppelter Rückfrage; angemeldet zusätzlich mit Rückfrage zum Konto)

### Konto und Sync (optional)
- Karte „Konto & Sicherung“ auf dem Home-Screen
- **Anmeldung per E-Mail-Code** (6 Ziffern, kein Passwort). Der Code wird in der App eingetippt, ein Link würde auf dem iPhone in Safari statt in der Home-Screen-App landen
- **Abgleich** der eigenen Daten zwischen Geräten und als Sicherung im Konto: automatisch nach Änderungen (mit Verzögerung, nie mitten im Training), beim Zurückkehren in die App und per Knopf „Jetzt abgleichen“
- Training bleibt offline möglich, Änderungen werden später hochgeladen
- Beim ersten Anmelden mit vorhandenen Gerätedaten gibt es eine Rückfrage, ob sie ins Konto übernommen werden. Bei Daten eines anderen Kontos auf dem Gerät ebenfalls
- **Abmelden** behält alle Daten auf dem Gerät. **Konto löschen** entfernt E-Mail-Adresse und alle Daten im Konto, die Gerätedaten bleiben

### v3.40 – Lobby-Abend glätten
- Nach einem Lobby-Spiel gibt es nur noch **„Zurück zur Lobby“** (plus ggf. „Ergebnis korrigieren“). Schließen geht in der Lobby.
- **„Tor noch nicht gespeichert“** erscheint erst, wenn das Speichern länger als 2 s hängt (vorher blitzte es bei jedem Tor auf).
- **Tisch** in der Lobby: unauffällig ganz unten im Dialog „Einstellungen ändern“ (Auswahlliste). Wird zum aktuellen Tisch des Geräts.
- **Eine Lobby**: Solange ich in einer Lobby bin, gibt es auf „Spiel“ kein „Lobby öffnen“ und kein „Beitreten“, nur „Zur Lobby“.
- **Lobby kurz verlassen**: In der Lobby bleibt die Reiterleiste sichtbar. Auf den anderen Reitern führt oben ein Streifen „Zurück zur Lobby“ zurück.
- Tests: `lobby-weg.test.js`; alte Suiten an den neuen Ablauf angepasst (u. a. ein Test-Helfer in `abbrechen-loeschen`, der das Spiel-Argument verschluckte).

### v3.39 – Hinweise mit Haken, „?“-Hilfe, Tor-Effekt
- **Hinweise** (App auf den Home-Bildschirm, Einführung): verschwinden erst mit Haken **„Nicht mehr anzeigen“**; ohne Haken kommen sie beim nächsten App-Start wieder (je Start höchstens einmal). Aus der Hilfe aufgerufen ohne Haken.
- **„?“ neben dem Teilen-Symbol** auf jedem Reiter: Kurzanleitung zum Reiter, dazu „Einführung“ und „App installieren“ zum erneuten Ansehen (`HELP`, `helpDialog`).
- **Tor-Effekt** (Host-Zählansicht und eigenes Handy): Zahl der Torseite springt, die Seite leuchtet einmal in der Teamfarbe auf, kurze Vibration (wo das Gerät es kann; iPhone-Safari vibriert nicht). Nicht bei Rückgängig; respektiert „Bewegung reduzieren“.
- Tests: `hinweise.test.js`, Tor-Effekt in `spielzeit.test.js`.

### v3.38 – Löschen nur durch den Host
- Beendete Spiele löschen (sofort oder beantragen) kann nur noch der Host des Spiels; `request_end(…,'delete')` lehnt Mitspieler ab, der Knopf „Spiel löschen“ erscheint nur beim Host. Mitspieler widersprechen mit „Stimmt nicht“.
- Bestätigte Wertungsspiele: Host beantragt, Gegenseite stimmt zu (wie bisher). Abbruch laufender Spiele bleibt beantragbar.
- Migration `20261203180000_loeschen_nur_host.sql`.

### v3.37 – Spielzeit mit Pause, Bilanz-Review
- **Spielzeit**: Uhr am Spiel (`matches.played_ms`, `run_since`), läuft ab Start, steht nach dem Ende; Korrektur startet sie nicht neu. Antippen der Zeit (Host-Kopf, eigenes Handy, Live-Karte für Mitspieler) = Pause/weiter über `match_clock()`. Pause: orange, pulsiert, „Pause“. Ein Tor in der Pause lässt sie weiterlaufen. Offline-Spiele: ohne Uhr.
- Statistik/Detail: „Spielzeit (ohne Pausen)“; ältere Spiele weiter erstes bis letztes Tor.
- **Bilanz-Review**: Filter eingeklappt (eine Zeile mit Zusammenfassung), Unterreiter ungekürzt, neue Karte **Spielverhalten** (knappe Spiele, Entscheidungssätze, wer zuerst trifft, Comebacks/verspielte Führung, Zu-null-Sätze, Lieblings-/Angstgegner, bester Partner, Tische), Spiele-Liste zeigt bei einem Satz die Tore, Elo-Kurve mit Startwert.
- Migration `20261203170000_spielzeit.sql`. Tests: `spielzeit.test.js`, `99_test_historie_dauer.sql` (18), `bilanz.test.js` (Spielverhalten).

### v3.36 – Bilanz-Umbau
- **Vier Unterreiter:** Mein Bereich (Übersicht, Form, Serien, Tore mit Sturm/Abwehr-Anteil, Spieldauer), Spiele (alle Spiele je Tag, mit „Ältere Spiele“), Gegner (Gegner, Partner, Paarungen, Direktvergleich), Rangliste.
- **Elo-Verlauf je Spiel** (Elo-Karte antippen): Kurve nach Spielnummer, Trennlinien zwischen Spieltagen, Liste je Tag mit Änderung pro Spiel. Spiel antippen öffnet die Details.
- **Spielkarte** im Spieldetail: Zeitleiste mit Toren, oben Team 1, unten Team 2, ein Ball je Tor.
- **Lobby-Abende starten immer „Erweitert“** (Torschützen und Zeiten für Statistik und Details). Der Host kann in der Lobby umstellen.
- Migration `20261203150000_historie_dauer.sql`: `my_match_history()` liefert `dur` (Sekunden, erstes bis letztes Tor).
- Remis erscheint nur, wenn es Remis-Spiele gibt (war schon so, jetzt getestet).
- Tests: `bilanz-bereich.test.js`, `99_test_historie_dauer.sql`.

### v3.34 / v3.35 – Host-Wechsel, Spieldetail, Bestätigungs-Banner
- **Host-Antrag:** Jedes Konto kann „Host übernehmen“ beantragen. Der Host hat 60 s Zeit zum Ablehnen, sonst wechselt die Rolle, auch mitten im Spiel.
- **Host geht:** Die Rolle geht an das Konto, das am längsten da ist. Geht der Letzte, schließt die Lobby. Eine Lobby pro Person.
- **Spieldetail (nur lesen):** Beendete Spiele aus „Letzte Spiele“, Bilanz und Banner öffnen eine eigene Ansicht ohne Lobby-Knöpfe: Ergebnis, Torverlauf mit Zeit, Eckdaten (Dauer, Elo), Aufstellung. Bestätigen/Widersprechen steht dort, wenn man dran ist.
- **Banner:** Wartet ein Ergebnis auf meine Bestätigung (oder eine Abbruch-/Löschanfrage), steht oben auf jedem Reiter ein orangener Streifen. Antippen öffnet das Spiel (bei mehreren: die Liste).
- Test: `local-tests/spiel-detail.test.js`, `host-antrag.test.js`.

### v3.33 – Realtime als Türklingel
- Trigger auf `matches`, `match_sets`, `goals`, `match_players`, `match_confirmations`, `lobbies`, `lobby_members` rufen `rt_ring()` → `realtime.send('{}','chg','match:<id>'|'lobby:<id>', private)`. Fehler werden geschluckt (ein Tor scheitert nie an Realtime).
- Zugriff: Policy `kt_rt_read` auf `realtime.messages` über `rt_can(topic)` (Spiel sichtbar bzw. Lobby-Mitglied).
- Client (`rtWatch`, `rtNudge`, `rtSlow` in `js/play.js`): private Kanäle, bei „chg“ sofort nachladen; verbunden → Abfrage nur noch alle 20 s, sonst alter Takt. Beim Aufwachen aus dem Standby sofort nachsehen.
- `ping()` + GitHub Action „Supabase wachhalten“ (Mo/Do).

### v3.32 – Lobby-Abend
- Tabellen `lobbies` (fester Code, Host, offen/zu) und `lobby_members` (anwesend/weg, gesperrt); `matches.lobby_id`. Zugriff nur über Funktionen.
- `create_lobby` legt Lobby + erstes Spiel an; `join_lobby(code)` (Platz frei → mitspielen, sonst Bank; ohne Lobby altes `join_match_by_code`), `lobby_view`, `my_lobby`, `lobby_seat`, `lobby_remove` (gehen / rausnehmen / sperren), `lobby_new_code`, `lobby_set_host` (nur ohne laufendes Spiel), `lobby_close`. `next_match` hängt an der Lobby, macht aus einem Direktspiel eine Lobby, übernimmt nur Anwesende.
- Lobby gilt 12 h nach dem letzten Spiel als zu (`lobby_live`). Mitglieder sehen Spiele und Namen der Lobby (`can_see_match`, `players_select`).
- Abend-Tabelle wird im Client aus `lobby_view.games` gerechnet (S-U-N, Tore, Führender, Siegesserie).

### v3.31
- **Nächstes Spiel**: `next_match(p_prev)` legt aus einem beendeten Spiel eine neue Lobby an (gleiche Spieler, Teams, Regeln, Tisch, Gruppe; `matches.prev_match_id`). `successor_of` lässt die anderen Handys mitwechseln. Plätze tauscht der Host wie gewohnt.
- **Host entscheidet**: `host_end(p_match,p_kind)` bricht ab/löscht ohne Zustimmung. Ausnahme: bestätigtes, gewertetes Spiel (`rated`) braucht die Gegenseite. `request_end` bleibt als Option.
- **Sprache**: Ansage und Spracheingabe wechseln sich ab (`voicePause/voiceResume`), Mikrofon wird nach der Ansage geprüft und bei Bedarf neu geöffnet (`micRevive`).
- **Serienlänge** (`cfg.ser`: 0 = Auto, 3/5/7/10) für „Serie“ bei Anzahl und Zeit.
- Letzter Torschütze leicht grün markiert (`.ptile.lastg`).

### Tisch (v3.30)
- Auf welchem Tisch trainiert/gespielt wird. Liste nach ITSF: offiziell **Leonhart Tournament** (Vorgabe), Bonzini B90, Garlando, Roberto Sport, Tornado; anerkannt Fireball, Warrior, Rosengart, Ullrich Sport; dazu **Anderer** mit optionalem Namen (die letzten 5 Namen werden vorgeschlagen)
- **Standardtisch** unter Mehr › Training; auf der Trainingsseite („Tisch: …“) und bei „Neues Spiel“ steht der aktuelle Tisch vorbelegt und ist mit einem Tipp änderbar (Training und Spiel teilen sich den aktuellen Tisch, er bleibt bis zur nächsten Änderung)
- Training: Tisch steckt in der Konfiguration der Einheit (`cfg.tbl`, `cfg.tn`) und wird mit ihr synchronisiert. **Statistik**: Filter „Alle Tische“ / je Tisch / „Ohne Angabe“ (Altdaten), nur sichtbar bei mehr als einem Tisch; Session-Liste nennt den Tisch
- Spiele: `matches.tbl`, `matches.tbl_name`; gesetzt über `set_match_table()` (nur Host, solange nicht bestätigt) direkt nach dem Anlegen; Offline-Spiele geben ihn an `import_match` mit. Angezeigt in Lobby, Spielauswertung, „Letzte Spiele“ und der Begegnungsliste der Bilanz
- Quelle der Liste: ITSF (fünf offizielle Marken seit 2019, „anerkannt“ lt. ITSF-Seite/Wikipedia); Modellnamen nur bei Leonhart und Bonzini, weil dort so benannt

### App teilen (v3.29)
- **Teilen-Symbol oben rechts** auf allen Tab-Seiten (nicht beim Zählen/Lobby): öffnet Dialog mit QR-Code und „Link teilen“
- Zusätzlich Mehr › Hilfe: Karte **„App teilen“** mit festem QR-Code (`js/share.js`, einmal erzeugt, offline, kein Generator zur Laufzeit) und Knopf „Link teilen“ (Teilen-Menü, sonst Link kopieren). Ändert sich die Adresse, QR neu erzeugen (`APP_URL`, `APP_QR`)

### Gruppen (v3.28)
- Tab **Gruppen**: Gruppe anlegen (Name, 2–40 Zeichen), mit **8-stelligem Code** beitreten (Eingabe egal ob groß/klein, mit Leerzeichen/Bindestrich), Gruppe verlassen
- Beitritts-Dialog sagt vorher, was sichtbar wird: Mitglieder sehen Nickname, Wertung und Bilanz im Gruppenbereich. Nichts davon geht in die allgemeine Rangliste (die bleibt eigene Zustimmung)
- Detail: Code zum Weitergeben, **Gruppen-Rangliste** (Einzel/Doppel/Paarungen, Elo der Mitglieder), Mitglieder mit Rolle, **Gäste der Gruppe** (gemeinsame Liste, Löschen nur Gründer/Stellvertreter und nur ohne Spiele). Gründer kann nicht austreten; Löschen nur ohne Gäste
- Beim Spiel anlegen: Auswahl **Gruppe** (nur wenn man in einer ist). Gäste der Gruppe stehen dann zur Aufstellung; das Spiel trägt die Gruppe (auch Lobby und Offline-Spiele)
- Gast-Elo unverändert: Wertung nur, wenn beide Seiten ein Konto haben und bestätigen; reine Gastspiele zählen nur für die Bilanz
- Server: `group_preview`, `join_group`, `leave_group`, `my_groups`, `group_view`, `group_leaderboard`; `import_match` mit `p_group_id`. Später: Stellvertreter, Mitglieder entfernen, Besitz übertragen, Code erneuern

### Abbrechen und Löschen mit Zustimmung (v3.27)
- **Abbrechen** (laufendes Spiel, ohne Wertung): jeder Mitspieler beantragt – Host über „Ende“, eigenes Handy über „Abbruch“, Zuschauer über „Abbruch beantragen“. Zustimmen muss jemand mit Konto aus dem anderen Team. Gegen reine Gäste entscheidet der Host allein; die offene Lobby schließt der Host sofort
- **Löschen** (beendetes Spiel, endgültig): „Spiel löschen“ in der Ergebnisansicht, Zustimmung wie beim Abbrechen. Weg sind Spiel, Tore, Bestätigungen und der Anteil an Elo (wird neu gerechnet)
- Anfragen erscheinen beim Host in der Kopfzeile und als Dialog (Zustimmen / Ablehnen / Später), am eigenen Handy ebenso, auf der Startseite unter „Warten auf dich“ und als Karte im Spiel. Wer beantragt hat, kann zurückziehen; beantragt die Gegenseite dasselbe, gilt das als Zustimmung; passt die Anfrage nicht mehr zum Spielstand, verfällt sie
- Server: `request_end()`, `answer_end()`, `end_approvers()`; Spalten `matches.end_req/_by/_at`
- **Sicherheitslücke geschlossen**: Bisher durfte der Host `matches`, `match_sets` und `goals` direkt schreiben, also z. B. ein Spiel gegen Konten selbst auf „bestätigt“ setzen (Elo ohne Zustimmung), Stände ändern oder Spiele allein löschen. Jetzt nur noch über geprüfte Funktionen; direkt bleibt nur die Aufstellung in der offenen Lobby

### Jeder zählt am eigenen Handy (v3.26)
- In der Lobby wählt jeder Mitspieler mit Konto **„Wie zählst du?“**: *Host zählt* (Vorgabe), *Eigenes Handy* (nur eigene Tore) oder *Team-Handy* (Tore des eigenen Teams, Schütze wählbar; nur Doppel). Je Team entweder ein Team-Handy oder eigene Handys, sonst landet ein Tor doppelt. Umstellen geht auch im laufenden Spiel
- **Zählansicht „eigenes Handy“** (`#mine`): oben der Stand, groß und mit dem **eigenen Team links**, darunter der Tor-Knopf (Team-Handy: ein Knopf je Spieler). Unten Rückgängig, „Ich gehe vorne/hinten“ (Doppel, Erweitert) und „Eigentor vom Gegner“. Querformat: Stand links, Knopf rechts
- Regeln auf dem Server (`record_goal`, `undo_goal`, `set_device`, `swap_positions`): nie Tore für den Gegner; Eigentor des Gegners trägt das begünstigte Team ein; zurücknehmen nur das letzte Tor und nur, wer es eingetragen hat, der Schütze, das Team-Handy oder der Host; nach Spielende korrigiert nur der Host. `goals.by_player` hält fest, wer eingetragen hat. `record_goal` sperrt das Spiel, damit gleichzeitige Tore nacheinander zählen
- Ohne Netz ist der Tor-Knopf gesperrt („Verbindung weg“). Der Host darf immer für alle zählen und ist der Rückfall
- Gegen schnelles Mehrfachtippen sperrt der Knopf kurz; die Bestätigung durch die Gegenseite bleibt Pflicht
- Host: Kacheln zeigen „📱 zählt selbst“/„Team-Handy“; sein Bildschirm holt alle 3 s den Stand, sobald Mitspieler mit Konto dabei sind. Live-Ansicht für Zuschauer zeigt das eigene Team links

### Offline-Spiele (v3.25)
- **Ohne Netz neue Spiele anlegen**, beliebig viele: nur mit eigenen Gästen (wie „Nur Gäste“ online). Das Gerät vergibt die Spiel-Nummer, zählt lokal mit denselben Regeln (`rlPredict`) und zeigt in der Kopfzeile „Offline-Spiel“
- Auf der Spielen-Seite listet die Karte **„Auf diesem Gerät“** die wartenden Spiele (antippen = fortsetzen bzw. Auswertung). Hochladen passiert von selbst, sobald Netz da ist (Ereignis `online`, Aufruf der Spielen-Seite, App-Start)
- Hochladen über `import_match()`: legt das Spiel an und spielt jedes Tor über `record_goal()` ein, alles in einer Transaktion. Wiederholbar (gleiche Nummer = kein Doppel). Unstimmige Daten → Spiel bleibt mit „Abgelehnt“ auf dem Gerät und kann verworfen werden
- Netz kommt zurück, während das Spiel offen ist: Upload, danach läuft das Spiel normal über den Server weiter; Tipps während des Uploads werden nachgereicht
- Online gestartet, aber keine Antwort (8 s) oder „Failed to fetch“: Die App fällt auf ein Offline-Spiel mit derselben Nummer zurück. Kam das Anlegen doch an, bekommt das leere Spiel beim Upload die Tore
- Offline gesperrt: Regeln ändern, Lobby/Beitreten, neue Gäste anlegen. Offline heißt „Korrigieren“: letztes Tor zurücknehmen
- Speicher `kt2_offm`, je Konto getrennt: Ein Kontowechsel löscht nichts, Abmelden warnt
- **Fehler behoben**: Beim Öffnen eines anderen Spiels gingen noch nicht gesendete Tipps des vorherigen verloren. Jetzt sendet die Warteschlange alle Spiele der Reihe nach. Außerdem stellt „Rückgängig“ ohne Netz den alten Stand sofort her

### Mehr als Menü (v3.24)
- Statt einer langen Liste: Übersicht mit **Profil**, **Training** (in „Spielen“: nur Gamification), **Daten & Sicherung**, **Hilfe & Rechtliches**. Zurück über „‹ Mehr“; der Tab „Mehr“ öffnet immer die Übersicht
- **Profil** enthält Konto & Sicherung und, wenn angemeldet, die Karte „Spieler-Profil“: Nickname ändern, Teilnahme an der Rangliste ein/aus
- Technik: Karten tragen `data-grp`, `setView()`/`applySetView()` in `js/home.js`, `renderProf()` in `js/play.js`

### Konto mit Code und Web-App-Hinweis (v3.22)
- **Konto mit Code, ohne E-Mail**: Nickname wählen, die App zeigt einmal einen 12-stelligen Code (`K7P-M2X-9QF-H4T`, ohne verwechselbare Zeichen). Anmelden mit Nickname + Code. Code weg = Konto weg
- Code-Dialog lässt sich erst nach dem Haken „gesichert“ schließen, mit Kopieren und Teilen
- Angemeldet: **Neuen Anmelde-Code erzeugen** (alter wird ungültig), bei Code-Konten **E-Mail hinzufügen** (Bestätigung per E-Mail-Code). Auch E-Mail-Konten mit Nickname können sich einen Code holen
- Altershinweis: unter 18 Code-Anmeldung empfohlen, unter 16 Eltern fragen (Haken bei der Code-Registrierung, keine echte Prüfung)
- Technik: Edge Function `code-login` (`supabase/functions/code-login/`, `verify_jwt = false`, prüft selbst). Intern Platzhalter-Adresse `<uuid>@code.kickertrainer.invalid` + Code als Passwort. Die Adresse verlässt den Server nie, Anmelden läuft über die Funktion
- E-Mail nachtragen: Hilfs-Client bestätigt die Adresse per OTP (legt dabei ein leeres Konto an), die Funktion löscht dieses leere Konto und hängt die Adresse ans Code-Konto. Gehört die Adresse schon einem Konto mit Daten, wird abgelehnt
- Code zurücksetzen durch den Betreiber: neues Passwort für das Konto setzen (Supabase-Dashboard oder Admin-API) und dem Nutzer den Code geben
- Kopieren/Teilen im Code-Dialog melden sich am Knopf („Kopiert ✓“); Meldungen liegen jetzt über Dialogen
- **Rückgängig bei „Einfach“ (v3.23)**: `record_goal` speichert jedes Tor als Zeile (ohne Schützen), `undo_goal` nimmt das wirklich letzte Tor zurück. Spiele von vorher (ohne Zeilen) behalten die Schätzung. Migration `20261128120000_undo_einfach.sql`
- **Web-App-Hinweis**: beim ersten Aufruf im Browser (nicht als installierte App) eine Anleitung für iPhone/iPad, Android und Computer, die passende zuerst. Wichtig: erst installieren, dann anmelden (iOS trennt Safari und Home-Bildschirm-App). Später unter Mehr › Hilfe › App installieren

---

## Technik

- Kein Build-Schritt: `index.html` (Oberfläche), `css/app.css`, Vanilla JS in `js/`:
  | Datei | Inhalt |
  |---|---|
  | `ui.js` | Icons, Dialoge (`ask`, `askText`, `info`), Einführung |
  | `core.js` | Konstanten, Disziplinen, Speicher (`localStorage`), Hilfsfunktionen, Navigation und die beiden Hälften (`MODES`, `show`, `go`, `setMode`, `renderTabbar`) |
  | `detector.js` | Reine Rechenlogik der Schusserkennung und Kalibrierung (ohne DOM, im Terminal testbar) |
  | `sensors.js` | Signaltöne, Sprachansage, Schusserkennung (Ton/Erschütterung), Spracheingabe, Wake Lock |
  | `calibrate.js` | Ablauf und Anzeige der Kalibrierung |
  | `home.js` | Startseite, Konfiguration, Schwachstellen-Planung |
  | `training.js` | Trainingsablauf, Eingabe, Korrektur, Auswertung nach der Session |
  | `stats.js` | Statistikseite und Diagramme |
  | `gamification.js` | XP, Level, Challenges |
  | `learn.js` | Lernpfad, Druckmodus, Standardtest, Ermüdungskurve |
  | `play.js` | Spielen-Hälfte: Spiele, Gruppen, Ranglisten (im Aufbau) |
  | `tools.js` | Testseite, Export/Import, Alle Daten löschen |
  | `cloud.js` | Anmeldung und Cloud-Sync |
  | `main.js` | Start (läuft als letzte Datei) |
- Die Dateien sind klassische Skripte (keine ES-Module) und teilen sich einen globalen Gültigkeitsbereich. Grund: Der Zustand (`S`, `D`, `R`, `SY`) wird an vielen Stellen neu zugewiesen, was zwischen ES-Modulen nicht geht. Die **Ladereihenfolge** steht in `index.html` und ist verbindlich
- Einzige externe Abhängigkeit: `supabase-js` (fest auf Version 2.118.0 gepinnt, mit Prüfsumme/SRI), per jsDelivr **erst nach der Anmeldung** geladen
- Web Audio API (Signaltöne, Schusserkennung), Web Speech API (Ansage, Spracheingabe), DeviceMotion (Erschütterung)
- Hosting: GitHub Pages, Deployment per GitHub Actions bei jedem Push auf `main` (`.github/workflows/deploy.yml`)
- **Service Worker** (`sw.js`, registriert als `sw.js?v=<Version>`): Seite erst aus dem Netz (max. 3 s, am Browser-Cache vorbei), sonst aus dem Cache; CSS/JS aus dem Cache. Neue Version → neuer Service Worker → App lädt neu, außer mitten im Training (dann danach). **Neue JS-Dateien auch in `FILES` in `sw.js` eintragen**

### Datenspeicher

| Schlüssel | Inhalt |
|---|---|
| `kt2_data` | `{ v: 2, sessions: [...], shots: [...] }` – alle Sessions und Einzelaktionen |
| `kt2_settings` | Konfiguration, Trainingsplan, Optionen (Sprache, Erkennung, Empfindlichkeit) |
| `kt2_play` | Spielen-Hälfte: eigenes Profil, Gästeliste, letzte Spiel-Einstellung, Warteschlange noch nicht gespeicherter Tipps |
| `kt2_sync` | Sync-Stand: Konto-ID, letzter Abgleich, Prüfsummen der abgeglichenen Zeilen, vorgemerkte Löschungen |
| `sb-…-auth-token` | Anmeldung (von supabase-js verwaltet) |

Ältere Daten (Schema v1) werden beim Start automatisch auf v2 migriert.

### Sync-Regeln
- Abgleich = erst holen, dann hochladen. Geändert wird nur, was sich seit dem letzten Abgleich verändert hat (Vergleich über Prüfsummen)
- Wurde dieselbe Zeile auf mehreren Geräten geändert, gewinnt das Gerät, das zuletzt abgleicht
- Gelöscht wird nur, was ausdrücklich gelöscht wurde (Session löschen, Eintrag löschen, „Alle Daten löschen“). Gehen lokale Daten verloren, kommen sie aus dem Konto zurück, das Konto wird nie dadurch geleert
- Löschungen werden **nicht** auf andere Geräte übertragen
- Felder, die die Datenbank nicht kennt, landen verlustfrei in der Spalte `extra`

### Altbestand im Repo

Der Ordner `legacy/` enthält eine frühere Version. Er wird von der App **nicht** geladen.

---

## Backend (Supabase)

- Datenbank, Anmeldung und Zugriffsregeln laufen auf Supabase. Projekt-URL und der **öffentliche** (publishable) Schlüssel stehen in `js/cloud.js` (`SB_URL`, `SB_KEY`)
- Den geheimen Schlüssel (`service_role` / secret) und das Datenbank-Passwort **nie** ins Repo schreiben
- Der Schutz der Daten liegt in den Zugriffsregeln (Row Level Security): Jeder sieht und ändert nur eigene Zeilen, nicht angemeldete Besucher haben keinen Zugriff
- Das Schema liegt als Migrationen in `supabase/migrations/`. Die GitHub-Integration von Supabase spielt neue Migrationen beim Merge nach `main` ein – ein Merge verändert also sofort die echte Datenbank
- Tabellen **Üben** (Phase 1): `profiles`, `sessions`, `shots`
- Tabellen **Spielen** (Paket 4): `players`, `groups`, `group_members`, `matches`, `match_players`, `match_sets`, `goals`, `match_confirmations`
- Funktionen **Spielen**: `create_group()`, `create_match()`, `create_lobby()`, `join_match_by_code()`, `start_match()`, `leave_match()`, `record_goal()`, `undo_goal()`, `set_device()`, `swap_positions()`, `request_end()`, `answer_end()`, `import_match()`, `match_state()`, `confirm_match()`, `reopen_match()`, `team_confirmed()`, `settle_match()`, `my_match_history()`, `my_ratings()`, `leaderboard()`, `recompute_ratings()` (nur intern) – Schreibvorgänge, die mehrere Tabellen betreffen oder Daten ohne Leseberechtigung finden müssen, laufen bewusst über Funktionen statt über einzelne INSERTs
- Konto löschen läuft über die Funktion `delete_my_account()`
- Lokal prüfbar: Zugriffsregeln und Spiel-Funktionen gegen ein echtes Postgres (`supabase/local-tests/`, 608 Tests), Ablauf der Oberfläche gegen ein echtes Chromium (`local-tests/`)
- Neue Version der Bibliothek: in `js/cloud.js` Version und Prüfsumme (`SB_LIB`, `SB_SRI`) gemeinsam ändern

### Einrichtung in Supabase
1. Authentication › Templates: Vorlagen **Magic Link** und **Confirm signup** so ändern, dass sie `{{ .Token }}` enthalten (Code statt Link)
2. Authentication › URL Configuration: die URL der gehosteten App als Site-URL eintragen
3. Integrations › GitHub: Arbeitsverzeichnis `.`, Production-Branch `main`

### Spielen: Spiele erfassen (v3.10, Schritt 3a)

- **Konto nötig.** Die Spielen-Hälfte liegt auf dem Server, das Üben bleibt davon unberührt
- **Nickname** ist Pflicht, sobald man spielen will, und für Mitspieler sichtbar
- **Gäste** sind Mitspieler ohne eigenes Konto. Der Host legt sie an, sie bleiben gespeichert und tauchen beim nächsten Mal wieder auf
- **Spiel anlegen:** Einzel/Doppel, Einfach/Erweitert, Satz bis 3/5/7/10 Tore, Spiel bis 1/2/3 Gewinnsätze
- **Zählen:** Antippen einer Kachel zählt ein Tor. Bei „Erweitert" ist die angetippte Person der Torschütze. Eigentor-Schalter, Positionstausch je Team, Rückgängig auch über ein Satzende hinweg
- **Satz- und Spielende** erkennt der Server (`record_goal`), nicht der Client
- **Ohne Netz** zählt die App weiter: Jeder Tipp wirkt sofort und wandert in eine Warteschlange (`kt2_play`), die Kopfzeile zeigt Ausstehendes an. Antwortet der Server, gilt sein Stand

### Spielen: Mitspieler per Code (v3.11, Schritt 3b)

- **Mitspieler**-Schalter beim Anlegen: *Nur Gäste* (startet sofort) oder *Per Code einladen* (öffnet eine Lobby)
- **Lobby:** sechsstelliger Code groß auf dem Gerät des Hosts. Wer ihn in seiner App eingibt, ist dabei – mit eigenem Konto und eigener Wertung. Freie Plätze füllt der Host mit Gästen auf
- Der Host ordnet Teams und Positionen zu, entfernt Leute wieder und startet. **`start_match`** prüft dabei erst die Aufstellung; mit dem Start wird der Code ungültig
- Mitspieler sehen die Aufstellung, aber **nicht den Code**, und können nichts umstellen. Sie können die Lobby verlassen (`leave_match`), ein laufendes Spiel nicht mehr
- Beigetretene landen automatisch im Team mit weniger Leuten
- Bei falschem Code kommt immer dieselbe Meldung – sonst ließe sich herauslesen, welche Codes existieren
- Solange die Lobby offen ist, wird alle 3 s nachgesehen, wer dazugekommen ist; während des Spiels alle 15 s
- Spiele erscheinen auch bei Mitspielern in der Liste, gekennzeichnet als „als Mitspieler"
- Noch nicht dabei: Gruppen (6). QR-Code und Scanner stehen im Backlog

### Spielen: Ergebnis bestätigen und korrigieren (v3.12, Schritt 4)

Nur der Host zählt die Tore. Damit ein Spiel gewertet werden kann, braucht es eine Gegenprobe – sonst stünde das Elo aller Beteiligten auf dem Wort einer einzigen Person.

- **Ein Team gilt als bestätigt**, wenn der Host darin spielt (er hat es selbst eingetragen), wenn niemand darin ein Konto hat (reine Gäste – sonst wäre ein Gästespiel nie wertbar), oder wenn ein Konto-Spieler daraus zustimmt. Beide Teams bestätigt → `confirmed`
- **Widerspruch** von irgendjemandem → `disputed`, mit optionalem Hinweis für den Host. Das Spiel wird nicht gewertet
- **Karte „Warten auf dich"** auf dem Spiel-Bildschirm führt zu allen Spielen, die noch auf das eigene Wort warten
- **Korrektur:** Der Host nimmt das Spiel innerhalb von **2 Stunden** nach Spielende wieder auf (`reopen_match`), ändert mit Zählen und Zurücknehmen und beendet erneut. `matches.rev` zählt dabei hoch – alle Bestätigungen der alten Fassung verfallen, bleiben aber als Verlauf erhalten. Nach 2 Stunden ist das Ergebnis endgültig
- Ein Spiel aus Host und Gästen steht **sofort** auf `confirmed`; `record_goal` wertet die Lage am Spielende selbst aus (`settle_match`)
- Zurücknehmen (`undo_goal`) ist die Korrektur: Es geht auch bei `confirmed`/`disputed`, solange die 2 Stunden laufen, und zählt `rev` hoch

### Spielen: Bilanz und Art des Spiels (v3.19)

- **Art beim Anlegen:** *Wertung* (zählt für Elo und Ranglisten, sobald es sie gibt) oder *Locker* (nur für die eigene Bilanz). Fällt vor dem Spiel; Mitspieler sehen sie in der Lobby. Spalte `matches.category` (`ranked` / `casual`), bestehende Spiele sind `ranked`
- **Tab „Bilanz“** (ersetzt den Platzhalter „Rangliste“): Siege – Niederlagen, Form der letzten 10, Serien, Sätze und Tore, Einzel/Doppel und Wertung/locker getrennt. Gegner-Liste, Partner im Doppel, feste Gegner-Paare, eigene Tore (nur „Erweitert“)
- **Direktvergleich** je Gegner: Bilanz, Verlauf je Monat, alle Begegnungen
- **Filter:** Zeitraum (alle / 12 M / 3 M / 30 T), Einzel/Doppel, Wertung/locker – werden gemerkt
- **Welche Spiele zählen:** bestätigte und noch unbestätigte (ausgewiesen), **nicht** strittige. Quote erst ab 5 Spielen
- **Gegner = Person, nicht Name.** Grundlage ist `my_match_history()`: alle eigenen Spiele mit Aufstellung, Sätzen und Toren in einem Aufruf. Gerechnet wird im Client (`js/bilanz.js`), zwischengespeichert in `kt2_bilanz` – offline lesbar
- **Gastnamen** sind nur noch je Besitzer (bzw. je Gruppe) eindeutig, Konto-Nicknames weiter weltweit. Vorher sperrte ein Gast „Frank“ den Namen für alle anderen Nutzer und für Konten. Gäste ab 2 Zeichen (Kürzel)
- Behoben: Die Gästeauswahl zeigte auch fremde Gäste aus gemeinsamen Spielen

### Spielen: Regeln, Vorlagen, Unentschieden (v3.21)

- **Regeln je Spiel:** zwei Tore Vorsprung (aus / nur Entscheidungssatz / jeder Satz), Obergrenze, Remis bei (Ziel−1):(Ziel−1) im Entscheidungssatz. Spalten `win_by`, `win_by_scope`, `goal_cap`, `draw_at`; Satzende rechnet `set_end()`, die App rechnet dasselbe in `js/regeln.js` vor
- **Vorlagen** speichern Einzel/Doppel, Erfassung, Tore, Sätze, Art und Regeln (lokal je Gerät)
- **Regeln ändern** (`update_match_rules`): in der Lobby alles inkl. Einzel/Doppel und Art, im laufenden Spiel über ⚙ – abgelehnt, wenn damit etwas rückwirkend entschieden wäre
- **Unentschieden:** Satz mit `winner_team = 0`, Elo 0,5, Bilanz S–U–N
- **Elo nur mit Konto auf beiden Seiten** (Option A). Spiele gegen reine Gäste stehen in der Bilanz, zählen aber nicht
- Zählbildschirm: große Satzanzeige, **Seitenwechsel** (⇆). Mitspieler sehen den **Spielstand live** (alle 4 s). Historie mit ✓/⏳/⚠. Falscher Code: Dialog „Keine Lobby gefunden“
- Bekannt: Rückgängig bei Erfassung **Einfach** kennt den letzten Torschützen nicht und nimmt bei Gleichstand Team 1 zurück (bestand schon vorher)

### Spielen: Elo (v3.20, Schritt 5)

- **Drei Wertungen:** Einzel, Doppel persönlich (über alle Partner, Teamstärke = Mittel beider), feste Doppel-Paarung. Tabellen `ratings`, `team_ratings`, Verlauf `rating_history`
- **Gewertet** werden nur Spiele mit `state = 'confirmed'` **und** `category = 'ranked'` und (seit v3.21) mit Konto auf beiden Seiten. Nur Sieg/Niederlage zählt, kein Satz- oder Torabstand
- **Parameter:** Start 1000, K = 24, in den ersten 10 Spielen je Wertung K = 48 („vorläufig“). Im Doppel ist die Erwartung für beide gleich, das K das eigene
- **Nur der Server rechnet**, und immer komplett neu aus dem Verlauf (`recompute_ratings()`). Ein Trigger auf `matches` löst das aus, sobald ein Spiel in `confirmed` hinein- oder herausfällt oder die Art eines bestätigten Spiels wechselt. Korrekturen brauchen damit keinen Sonderweg. Gemessen ~0,4 ms je Spiel: ab etwa 2000 bestätigten Spielen (≈ 0,8 s je Bestätigung) auf inkrementell umstellen
- **Client schreibt nie:** Die Tabellen sind nur lesbar, sichtbar wie der Spieler selbst; `recompute_ratings()` ist für Clients gesperrt
- **Oberfläche:** Karte „Wertung“ oben in der Bilanz mit Kurve je Wertung und festen Paarungen; Elo-Änderung in der Auswertung nach dem Spiel und bei jeder Begegnung; Gegner-Elo im Direktvergleich
- **Rangliste** (`leaderboard()`): nur Konten mit ausdrücklicher Zustimmung und mindestens 10 Spielen, Gäste nie, Paarungen nur wenn beide zugestimmt haben. Zustimmung mit Dialog, Widerruf sofort

### Spielen: Datenmodell (Paket 4)

Entwurf und Begründungen stehen im Projekt-Dokument „Paket 4 – Datenmodell". Das Wichtigste:

- **Zwei Hälften, getrennte Daten.** Trainingsdaten (`sessions`, `shots`) gehören einer Person allein. Spieldaten gehören mehreren gemeinsam. Daraus folgen unterschiedliche Sicht- und Löschregeln
- **`players` ist die einzige Spielidentität.** Eine Zeile je Person, egal ob registriertes Konto oder Gast. Außer `players.user_id` zeigt keine Spalte auf `auth.users`, sondern immer auf `players`
- **Löschen:** Trainingsdaten verschwinden per CASCADE vollständig. Spieldaten bleiben, die Person wird anonymisiert (`nickname` → „Gelöschter Spieler", `user_id` → null, `deleted_at` gesetzt). Sonst wäre die Elo-Bilanz der Mitspieler falsch. **Das muss so in der Datenschutzerklärung stehen**
- **Sichtbar ist nur der Nickname**, und auch der nur für: einen selbst, Mitspieler aus gemeinsamen Spielen, Mitglieder derselben Gruppe, und bei Zustimmung zur allgemeinen Rangliste. E-Mail-Adressen werden nie an andere Spieler ausgegeben
- **Nur der Host schreibt** Aufstellung, Sätze und Tore. Mitspieler lesen und bestätigen
- **Korrektur:** Eine Änderung nach der Bestätigung zählt `matches.rev` hoch, alte Bestätigungen verfallen dadurch automatisch
- Elo-Tabellen und die Funktionen zum Beitreten per Code kommen mit den jeweiligen Schritten, damit ihre Form dem tatsächlichen Verfahren folgt

### Datenschutz
- Gespeichert werden E-Mail-Adresse, Sessions und Einträge, nichts davon wird ohne Anmeldung übertragen
- **`impressum.html` und `datenschutz.html`** liegen als eigene Seiten im Wurzelverzeichnis und sind aus der App unter *Mehr › Rechtliches* verlinkt
- **Vor dem Teilen mit anderen noch zu erledigen** (in beiden Seiten als Kasten markiert):
  1. Verantwortlichen im Impressum eintragen – ladungsfähige Anschrift, keine erfundenen Angaben
  2. Auftragsverarbeitungsvertrag mit Supabase abschließen
  3. Versand der Anmelde-Codes: läuft derzeit über ein privates Google-Mail-Konto, dafür gibt es keinen AV-Vertrag
- Projekt-Region Supabase: erledigt, EU (Frankfurt)
- Der Service Worker legt die Rechtsseiten unter ihrer eigenen Adresse ab; sonst käme offline unter `/impressum.html` die App-Startseite

---

## Installation und Entwicklung

### Nutzung auf dem iPad
1. Die App-URL in Safari öffnen
2. „Zum Home-Bildschirm“ hinzufügen – sonst kann Safari lokale Daten nach 7 Tagen ohne Besuch löschen
3. Mikrofon-Zugriff erlauben, wenn Schusserkennung genutzt wird (iOS: Einstellungen › Safari › Mikrofon)

### Lokal starten
```bash
git clone https://github.com/OliverHapunkt/KickerTrainer.git
cd KickerTrainer
python3 -m http.server 8000
# dann http://localhost:8000 öffnen
```
Mikrofon und Bewegungssensoren funktionieren nur über HTTPS oder `localhost`.

### Versionierung
- Version und Datum stehen **nur** in `index.html` (`window.KT_VER`). Sie werden als `?v=…` an CSS und alle Skripte gehängt, damit iOS nach einem Update keine alten und neuen Dateien mischt
- Bei jeder Änderung hochzählen und das Badge in dieser README anpassen
- Schema: Patch (`3.1.x`) für Fixes, Minor (`3.x.0`) für neue Funktionen, Major für Datenmodell-Änderungen

### Arbeitsweise
- Änderungen auf einem Feature-Branch, Merge nach `main` erst nach Test auf dem Gerät
- Ein Push auf `main` deployt sofort live

---

## Bekannte Einschränkungen

- Offline: Die App startet ohne Netz aus dem Cache des Service Workers. Anmeldung und Abgleich brauchen Netz. Spiele: offline nur mit eigenen Gästen (Offline-Spiel), Lobby und Bestätigen brauchen Netz
- Ohne Konto sind Daten an Browser und Gerät gebunden; ohne regelmäßiges Sichern (JSON) gehen sie bei gelöschten Website-Daten verloren
- Mit Konto werden Löschungen nicht auf andere Geräte übertragen, und bei Konflikten gewinnt das zuletzt abgleichende Gerät
- Der Sync-Stand liegt ebenfalls im Browser-Speicher (bei sehr vielen Einträgen wächst er mit)
- Spracheingabe ist Beta und browserabhängig: braucht bei Safari Internet, kann mit dem Mikrofon der Schusserkennung kollidieren. Wie gut „miss“ erkannt wird, ist nicht getestet (Testseite nutzen)
- Erschütterungserkennung setzt voraus, dass das iPad direkt auf dem Tisch liegt

## Roadmap

- Rangliste (freiwillig, nur zusammengefasste Werte, Server-Funktion) und Challenge-Stand im Konto speichern
- Gruppen mit Einladungscode und gemeinsame Challenges (gleiche Konfiguration, Rangliste je Challenge)
- Gespielte Partien erfassen (beide Seiten bestätigen) und daraus eine Elo-Rangliste berechnen (serverseitig)
- Löschungen zwischen Geräten übertragen

## v3.40.1 (03.12.2026)
- Spieldetail: Stand-Zeilen und Zeitleiste nennen die Spielernamen („Basti & Cara“) statt „Team 1/2“; Name oben und unten an der Zeitleiste
- **Positionstausch im Spiel** (Doppel): wird aus den Torschützen abgeleitet (trifft A aus dem Sturm, stand der Mitspieler hinten; ändert sich das von einem Tor des Teams zum nächsten, wurde getauscht). Markierung ⇄ auf der Zeitleiste und Zeile „Positionstausch · A vorne, B hinten“ im Torverlauf. Grenze: ohne Tor dazwischen ist kein Tausch erkennbar
- Neue Suite `spielkarte-namen`

## v3.41.0 (04.12.2026) – Rechtliches in Ordnung, Name KickerApp
- **Name**: sichtbarer App-Name jetzt „KickerApp“ (Titel, Homescreen-Name für neue Installationen, Teilen-Texte). Repo und Adresse bleiben `KickerTrainer`, ein Adresswechsel würde die lokalen Daten auf den Geräten abtrennen
- **Impressum**: echter Name, Anschrift, E-Mail (vorläufig `o.huebel@gmail.com`, später Domain-Adresse)
- **Datenschutzerklärung** auf Stand gebracht: Verantwortlicher mit Anschrift, Löschen nur durch den Host, Spielzeit, Zustimmung (Abschnitt 14), Aufsichtsbehörde BayLDA. Offen bleiben der AV-Vertrag mit Supabase und der Mailversand über ein privates Konto (Abschnitt 6)
- **Nutzungsregeln** (`nutzung.html`): Nickname, fair spielen, Gäste, Sperren, Haftung; verlinkt unter Mehr › Hilfe & Rechtliches
- **Zustimmungsfenster** vor Konto anlegen/Anmelden (E-Mail und Code): Kurzfassung, Links, zwei Haken (Datenschutz gelesen; Regeln + mindestens 16). Bereits angemeldete sehen es einmal beim Start (Zustimmen oder Abmelden). Üben ohne Konto bleibt frei. Version `LEGAL_VER` in `js/ui.js`; Zählen hoch → alle sehen es erneut
- **Nachweis**: Tabelle `legal_accepts` + `accept_legal(version)` (Migration `20261204100000`); lokal `kt2_legal`
- **jsDelivr entfernt**: `supabase-js` 2.118.0 liegt unter `js/vendor` (MIT, Lizenz beiliegend, byte-identisch zur bisherigen CDN-Datei)
- Tests: neu `legal-gate`, `99_test_legal.sql`; `rechtliches` angepasst; `konto-code-browser` repariert (war seit v3.39 veraltet)

## v3.58.1 (06.12.2026) – Werbeseite erweitert

- `info.html` neu gegliedert, zum Weiterschicken an Leute, die die App nicht kennen: nach dem Einstieg **„Auf einen Blick“** mit 7 Kacheln (Spiele zählen, Gemeinsam spielen, Tische mit QR-Code, Bilanz & Elo, Gruppen & Rangliste, Trainieren, Fortschritt sehen), die zum jeweiligen Abschnitt springen.
- Neue Abschnitte **Tische mit QR-Code** (Tischbuch, Zuschauen, Hausregeln) und **Fortschritt** (Quote über Zeit, Torkarte, Wohin geht der Ball); **Training** ausführlicher mit zwei aktuellen Bildern; Lobby-Bild aktualisiert (Kopfzeile „Gewertet“).
- Jeder Abschnitt endet mit **„Mehr erfahren ›“** und Themen-Links direkt in die Hilfe-Seite (25 Verweise, alle geprüft); Band „Alles im Detail – Zur Hilfe“ vor dem Schluss.

## v3.58.0 (06.12.2026) – Hilfe-Seite

- Neue Seite **`hilfe.html`** im Stil der Werbeseite: Start mit 7 Themen-Kacheln (Erste Schritte, Spielen & Zählen, Tische & QR-Code, Gruppen & Teams, Bilanz & Rangliste, Training, Konto & Daten), darunter „Häufig gesucht“. Antippen → Unterthemen → Erklärung mit Schritten, Tabellen, Hinweisen und echten Screenshots (antippen = groß). Weiter/Zurück im Thema, verwandte Einträge, Suche über alle Texte.
- Navigation über die Adresse (`#t=tische&i=tischbuch`, Suche `#q=…`), Zurück im Browser funktioniert, Einträge sind direkt verlinkbar.
- Screenshots unter `promo/hilfe/` (20 Bilder, ca. 520 KB, aus der aktuellen App mit Testdaten erzeugt); Bilanz/Rangliste/Profil/Zählen aus `promo/`.
- Verlinkt: Mehr › Hilfe › **Hilfe-Seite**; im „?“ jedes Reiters **Ausführliche Hilfe mit Bildern ›** (springt ins passende Thema); Fußzeile von `info.html`.
- Browsertest `hilfe.test.js`.

## v3.57.0 (06.12.2026) – Tische für Kneipen und Vereine

- **Tischbuch für alle, die am Tisch gespielt haben**: Wer den QR-Code gescannt hat und in einer Lobby am Tisch war, sieht Tischbuch und Zuschauen – zusätzlich zu Gruppe und Ersteller. Nicht abschaltbar (Entscheidung Oliver: wer nicht gezählt werden will, scannt nicht). Vom Host Entfernte sehen es nicht. Neue Karte „Hier hast du gespielt“ unter Gruppen (fremde Tische, nur ansehen).
- **Lobby-Kopfzeile**: „Gewertet“ (grün) / „Locker“, Gruppe und Tisch als Chips, ⓘ „Was zählt wo?“. Tisch antippen öffnet das Tischbuch. Gruppe und Tisch stehen nicht mehr doppelt in der Aufstellung.
- **Zusammenführen** doppelt angelegter Tische: Wer beide verwaltet, führt einen in den anderen. Lobbys, Spiele und Tischbuch wandern mit; der alte QR-Aufkleber führt künftig zum verbleibenden Tisch (`kicker_table_codes`). „Code erneuern“ macht auch diese alten Aufkleber ungültig. Verschiedene Ersteller (z. B. Spieler und Wirt): beide Tische in dieselbe Gruppe geben, dann kann ein Admin der Gruppe zusammenführen.
- **Gruppe ändern** für Tische (Verwalter): nötig für das Zusammenführen und vor dem Löschen einer Gruppe.
- **Gruppe mit Tischen nicht löschbar** (wie bei Gästen) – vorher wurden ihre Tische still privat.
- **Hinweis beim Anlegen**: „Klebt schon ein QR-Code der KickerApp am Tisch? Dann scannen statt neu anlegen.“
- **„Tischmodell“** statt „Tisch“ für Leonhart, Bonzini usw. (Training, Spiel, Mehr, Statistik-Filter). „Tisch“ heißt nur noch der Tisch vor Ort mit QR-Code.
- Datenschutz § 7 ergänzt, `LEGAL_VER` 2026-12-09.
- Migration `20261206120000_tische_orte.sql`: `table_seen`, `tables_played`, `tables_managed`, `table_merge`, `kicker_table_codes`; `table_book`, `table_watch`, `table_enter`, `table_edit`, `guard_group_delete` angepasst. SQL-Test `99_test_tische_orte.sql` (32), `tische.test.js` erweitert.

## v3.56.0 (06.12.2026) – Training: Feinschliff

- **Segment-Info mit Grafik**: stilisiertes Tor (Kasten) über den Segmenten 1–5 in den App-Farben, rote Pfeile „links daneben“ / „rechts daneben“, „Blick vom Schützen aufs Tor“.
- **Ablauf**: je Reihenfolge (Gemischt, Serie, Schwächen) ein kurzer Infotext. Abgeschnittene Auswahlfelder behoben („Schwac…“, „10 Sessi…“): Chips in Schritten richten sich nach Inhalt; „Schwachstellen“ heißt dort „Schwächen“, die Sessions-Auswahl „5 / 10 / 20“ unter „Berücksichtigte Sessions“.
- **Reaktionsfenster-Regler entfernt**: Es bleibt fest bei 2 s (Standard bisher). Es war nie eine harte Grenze – nach Ablauf kommen zwei tiefe Töne, und die Statistik zählt „im Fenster“. Gespeicherte Übungen behalten ihren Wert.
- **Erkennungsart**: nur noch „Nur Ton“ oder „Ton + Erschütterung“. „Erschütterung allein“ und „Ton oder Erschütterung“ sind weg (ODER löst öfter falsch aus als jedes einzeln). Alte Einstellungen werden auf „Ton + Erschütterung“ gesetzt; die Kalibrierung wählt nie mehr „nur Erschütterung“. Die Testseite nutzt intern weiter beides für die Anzeige.
- **Simple-Modus**: statt „Für alle Übungen“ ein Schalter „Schusserkennung“; ist er an, erscheint „Kalibrieren & testen“. Ansage und Spracheingabe gibt es im Simple-Modus nicht als Option; eine in Profi eingeschaltete Spracheingabe wird in Simple nicht benutzt. Die Ansage lässt sich im Lauf weiter über das Lautsprecher-Symbol umschalten.

## v3.55.0 (06.12.2026) – Training einfacher: Schritte, Daneben am Rand, Erkennung beim Training

- **Profi-Einstellungen als Faden**: fünf nummerierte Schritte (Übung, Ziele, Ablauf, Wertung, Umfang), jeder mit Kurztext der aktuellen Auswahl. Immer nur einer offen, beim Öffnen der Seite alles zu – „Start“ ist ohne Scrollen sichtbar (vorher ~2 Bildschirmhöhen). Kein „Anpassen“ mehr im Profi-Modus. „Als eigene Übung speichern“ erscheint, wenn ein Schritt offen ist.
- **„Für alle Übungen“** unter den Schritten: Schusserkennung und Ansage & Spracheingabe, aus „Mehr“ hierher verschoben (gelten nur fürs Training). Klar getrennt: Ansage (die App spricht) und Spracheingabe (du sprichst, Beta). Beim ersten Einschalten erklärt ein Pop-up, wie es funktioniert und dass es nicht immer zuverlässig ist. Simple-Modus zeigt den Block nur, wenn etwas davon an ist. „Daneben mit Richtung“ steht jetzt im Schritt „Wertung“.
- **Kalibrierung**: Erkennung läuft weiter auch ohne Kalibrierung (Umgebungspegel). Neu: Zeile über „Start“, wenn nicht heute kalibriert („zuletzt vor 6 Tagen … Kalibrieren ›“); einmalige Frage beim Start, wenn noch nie kalibriert; im Ergebnis ein Hinweis, wenn ≥ 8 Auto-Treffer und > 30 % davon korrigiert wurden. Die Testseite führt zurück zum Training, wenn sie von dort geöffnet wurde.
- **Lauf**: „Daneben links/rechts“ als Randstreifen direkt neben Segment 1 und 5 (vorher in der Fußleiste). Fußleiste nur noch Rückgängig · Daneben (unklar wohin) · Ende. Lautsprecher-Symbol in der Kopfzeile schaltet die Ansage während der Übung; Signaltöne bleiben (Startsignal bei „Auf Signal“).
- **Kamera-Labor** nur per `?lab=1` (bleibt auf dem Gerät, `?lab=0` schaltet ab) – ein Versteck, kein Schutz.
- Tests: neu `training-schritte.test.js`; `simple-modus`, `reaktionsschiessen`, `konto-code-browser` an die zugeklappten Schritte bzw. verschobene Einstellungen angepasst.

## v3.54.1 (06.12.2026) – Bierdeckel: klarere Wege, Namensfeld geprüft

- Unten zwei klar getrennte Wege: „Neu hier? Einfach mit der Handy-Kamera scannen.“ (kostenlos, im Browser, ohne App Store) und „App schon auf dem Home-Bildschirm? Dort scannen: Spiel › „Spiel beitreten“ › Code scannen“. Grund: Die iPhone-Kamera öffnet Safari, nicht die installierte App. Schrift größer, mehr Luft.
- **Namensfeld gemessen**: verdeckt höchstens ~8,5 % der QR-Fläche (vorher bis ~10 %). Gegentest: Der Code wird noch gelesen, wenn zusätzlich bis ~15 % weiß übermalt sind, erst ab ~20 % nicht mehr. Dazu Scan-Tests mit zwei Dekodern (OpenCV, jsQR) bei Verkleinerung, Unschärfe, Schrägblick (~35°) und Spiegelung.
- **Lange Namen** (Text > 16 mm bei mind. 7,5 pt) stehen nicht mehr im Code, sondern als Überschrift „Tisch: …“ oben; der Code bleibt dann ganz unverdeckt. Kurze Namen bleiben mittig im Code.
- Bewusst nicht aufgenommen: Hinweis zu Konto/E-Mail (kann sich noch ändern), Tisch-Code als Fallback (nicht eintippbar).

## v3.54.0 (05.12.2026) – Bierdeckel als PDF

- Tisch › „QR-Code drucken“ › **Bierdeckel (PDF)**: quadratisch mit abgerundeten Ecken, 107 mm, türkiser Rand. Oben „KickerApp“ und worum es geht („Tore zählen · Spiele speichern · Statistik · Rangliste“), in der Mitte der QR-Code mit dem Tischnamen, unten „Mit der KickerApp scannen“, der Hinweis für Leute ohne App (Kamera, kostenlos, im Browser, ohne App Store), der Weg in der App. Den Tisch-Code selbst drucken wir nicht: Er lässt sich nirgends eintippen, nur scannen. Alternative weiterhin: A4-Aushang (`tisch.html`).
- PDF entsteht im Gerät (`js/tischpdf.js`, eigener kleiner PDF-Schreiber, Vektoren + Standardschriften, keine Bibliothek). Fehlerkorrektur „H“, damit das Namensfeld den Code nicht stört; lesbar geprüft auch stark verkleinert. Lange Namen werden kleiner bzw. gekürzt.
- Handy: Teilen-Menü (Drucken, In Dateien sichern); sonst Download.

## v3.53.0 (05.12.2026) – Einstieg für neue Spieler, Hausregeln am Tisch

- **Über einen QR-Link gekommen** (`?t=`, `?join=`, `?group=`; Merker `kt_vialink` in der Sitzung): kein Installations-Hinweis (Installieren hätte den Scan verloren, iOS trennt Browser- und App-Speicher) und keine Einführung. Der Installations-Hinweis kommt nach dem ersten Spiel, mit dem Satz, dass man sich in der App einmal mit Nickname + Code anmeldet.
- **Spiel-Seite ohne Konto**: „Mitspielen“ mit „Ich bin neu“ (Zustimmung → Nickname → Code sichern) und „Ich habe schon ein Konto“ (im Browser zuerst der Hinweis, in der installierten App zu scannen; darunter Nickname + Code). E-Mail-Anmeldung als kleiner Link. Kein Umweg über Mehr › Profil mehr; danach geht es direkt in die Tisch-Lobby. Profil nutzt dieselben Funktionen (`acSignupNick`, `acLoginNick`).
- Code-Fenster: große Aufforderung „Jetzt einen Screenshot machen!“, Häkchen „Screenshot gemacht bzw. Code gesichert“.
- Fix: Gescannte Codes werden erst nach dem Laden des Profils eingelöst – vorher überschrieb das Nachladen die frisch geöffnete Lobby.
- **Lobby am Tisch**: „Mitspieler dazuholen – die anderen scannen den QR-Code am Tisch“, der Lobby-Code nur als Ausweichweg. Kein „Tisch Tisch 1“ mehr.
- **Hausregeln je Tisch** (`kicker_tables.house`, `table_set_house`): Ersteller/Admins legen Modus, Satzziel, Gewinnsätze, Art und Regeln fest; jede neue Lobby per Scan startet damit. Prüfung per Probe-Lobby mit Rücksprung, plus klare Grenzen (Satzziel 1–50, Gewinnsätze 1–5).
- „Spiel beitreten“ mit Zusatz „per Code oder QR-Code“. Aufkleber (`tisch.html`): „Mit der KickerApp scannen“.
- Migration `20261205235000_hausregeln.sql`; Tests `99_test_tisch_qr.sql` (61), `einstieg-qr.test.js` (neu), `tische.test.js`

## v3.52.1 (05.12.2026) – Kein Durchscrollen hinter Fenstern

- Auf iOS scrollte bei offenem Dialog (z. B. Tisch in der Gruppe), Zuschauer-Ansicht oder Scanner die Seite dahinter mit. Jetzt wird der Hintergrund zentral fixiert, solange irgendein Fenster offen ist (`js/ui.js`, MutationObserver auf `.overlay`, `.twview`, `.qrscan`), und die Scrollposition beim Schließen wiederhergestellt. Dazu `overscroll-behavior:contain` an Fenstern.

## v3.52.0 (05.12.2026) – Zuschauen am Tisch

- Tisch antippen › **Zuschauen** (nur wenn dort eine Lobby offen ist oder gespielt wird): Vollbild nur zum Lesen mit Teams, Stand, Satz, Spielzeit und Torverlauf (neuestes oben; Schützen und Position bei „Erweitert“). Alle 4 s neu vom Server, die Uhr tickt lokal; im Hintergrund wird nicht abgefragt. Nach dem Spiel bleibt das Ergebnis stehen, bis das nächste beginnt.
- `table_watch(p_table)`: gleiche Sichtbarkeit wie Tischbuch (Gruppenmitglieder, ohne Gruppe nur der Ersteller). Polling statt Realtime, damit keine neuen Kanal-Rechte nötig sind.
- Datenschutz § 7 ergänzt, `LEGAL_VER` 2026-12-08.
- Migration `20261205230000_zuschauen.sql`; Tests `99_test_tisch_qr.sql` (53), `tische.test.js`

## v3.51.0 (05.12.2026) – Tischbuch

- Tisch antippen › **Tischbuch**: Spiele insgesamt, Spieler, seit wann, die fünf mit den meisten Siegen am Tisch (nur Konten) und die letzten acht Spiele mit Nicknames und Satzstand. Gezählt werden beendete Spiele in Lobbys am Tisch (`lobbies.table_id`); wird ein Tisch gelöscht, verschwinden sie aus dem Tischbuch.
- `table_book(p_table)`: sichtbar für Mitglieder der Tisch-Gruppe, bei Tischen ohne Gruppe nur für den Ersteller.
- Datenschutz § 7 ergänzt, `LEGAL_VER` 2026-12-07 (alle sehen den Hinweis erneut).
- Migration `20261205220000_tischbuch.sql`; Tests: `99_test_tisch_qr.sql` (47), `tische.test.js`
- Zuschauer-Ansicht mit Live-Torverlauf bleibt Backlog.

## v3.50.0 (05.12.2026) – Tische mit QR-Code

- **Tisch** = echter Tisch mit festem QR-Code zum Aufkleben (≠ Tischmodell `matches.tbl`). Tabelle `kicker_tables` (Name, Code 8 Zeichen, Gruppe optional, Modell, gesperrt), `lobbies.table_id`.
- Scan (`?t=CODE` mit der Handy-Kamera oder in der App über „Spiel beitreten › Code scannen“): `table_enter()` – offene Lobby am Tisch → beitreten (nie Host), sonst neue Lobby mit dem Scanner als Host. Atomar über Zeilensperre, dazu Unique-Index „eine offene Lobby je Tisch“. Jeder mit Konto darf, auch ohne Gruppe.
- Auto-Schließen ohne Cron in `lobby_live()`: Tisch-Lobby ohne begonnenes Spiel nach 30 min, sonst nach 3 h ohne Aktivität (Tore zählen); normale Lobbys unverändert 12 h.
- Gruppe › Karte **Tische**: Status frei / Lobby offen (Spieler) / Spiel läuft (Teams, Stand), alle 20 s aufgefrischt. Antippen: QR-Code, „Zum Drucken öffnen“ (`tisch.html`, A4 hell), für Ersteller und Gruppen-Admins Bearbeiten, Sperren, Code erneuern (alter Aufkleber ungültig), Löschen. Tische ohne Gruppe: nur der Ersteller sieht sie (Gruppen-Übersicht).
- Lobby nennt den Tisch. Höchstens 20 Tische je Konto.
- Datenschutz § 7 ergänzt, `LEGAL_VER` 2026-12-06 (alle sehen den Hinweis erneut). Info-Seite: ein Satz im Ablauf, ein Punkt bei Gruppen.
- Migration `20261205200000_tisch_qr.sql`; Tests `99_test_tisch_qr.sql` (42), `tische.test.js`
- Bewusst nicht: Zuschauer-Ansicht mit Live-Torverlauf, Tisch-Bilanz (Stufe 2). Der QR-Code ist ein fester Link – eine Hürde, kein Zugangsschutz.

## v3.49.0 (05.12.2026) – Ergebnis eintragen

- Spiele ohne Zähler und Uhr: Stand je Satz direkt eintragen, auch nachträglich (Datum bis 1 Jahr zurück) und mit Feld „Turnier / Anlass“ (max. 40 Zeichen).
- Zwei Wege: **Spielen › „Ergebnis nachtragen ›“** (ohne Lobby, Ich + eigene Gäste, `record_result`; mit Gästen immer „locker“, serverseitig erzwungen) und **„Stattdessen Endergebnis eintragen ›“** im Zählbildschirm des Hosts, solange nichts gezählt wurde (`enter_result`; mit Konten kann es Wertung sein, die Gegenseite bestätigt wie sonst).
- Server spielt die Stände Tor für Tor durch `record_goal` (Regeln, Elo, Bestätigung bleiben identisch), löscht danach die künstlichen Tor-Zeilen. Spiel trägt `result_only`, kein Torverlauf, keine Zeiten (Spieldetail erklärt das).
- Bilanz: Filter „Turnier / Anlass“, sobald es welche gibt.
- Korrektur eines falschen Eintrags: löschen und neu eintragen (`reopen_match` gilt nur 2 h und ohne Tore sinnlos).
- Migration `20261205120000_ergebnis_eintragen.sql`; Tests `99_test_ergebnis.sql` (42), `ergebnis.test.js`
- Bekannt: `bilanz-browser.test.js` „Lobby nennt die Art“ schlug schon vorher fehl.

## v3.48.0 (05.12.2026) – Betrieb (nur Admin)

- **Mehr › Betrieb** zeigt dem Betreiber Zahlen zur Nutzung: Registrierungen (gesamt, 7/30 Tage, Code/E-Mail, Verlauf, zuletzt neu mit Nickname), aktive Konten, Spiele (Verlauf, Einzel/Doppel, Wertung/locker, Abbruchquote, Ø Spielzeit), Lobbys, Gruppen, Teams, Training, Bindung (Anteil Konten mit 1 bzw. 3 Spielen), Zustimmungen
- Der Eintrag erscheint nur für Konten in `public.admins` (Migration `20261205030000_betrieb.sql`, derzeit Konto „OliverH“). Zahlen liefert `admin_stats()`; Prüfung `is_admin()` in der Datenbank. Weitere Admins: Zeile in `public.admins` einfügen (SQL im Supabase-Dashboard)
- Nur Zahlen, keine einzelnen Spiele oder Trainingsdaten. Datenschutz Abschnitt 10 ergänzt (ohne `LEGAL_VER`-Erhöhung)
- Tests: `99_test_betrieb.sql` (18), `betrieb.test.js`
- `sw.js`: `teams.js`, `qr.js`, `betrieb.js` im Vorab-Cache

## v3.47.0 (04.12.2026) – „Spiel starten“
- **Reiter Spiel vereinfacht** (Entscheidung Oliver): nur noch **„Spiel starten“** (öffnet sofort eine Lobby) und **„Spiel beitreten“** (Code oder Scan); darunter wie bisher offene Bestätigungen, laufende und letzte Spiele. Das Formular (Modus, Erfassung, Sätze, Regeln, Art, Gruppe, Tisch, Aufstellung) entfällt online.
- **Einstellungen in der Lobby** („Einstellungen ändern“, Tisch, Ablauf) und neu **Gruppe** (`lobby_set_group`, Zeile „Gruppe: …“ für den Host).
- **Zuletzt benutzt:** Änderungen in der Lobby werden gemerkt; die Startseite zeigt sie („zuletzt: Doppel · bis 5 · …“). Erster Start: Einzel, bis 5, ein Satz, +2 (max 8), locker, keine Gruppe, Tisch wie eingestellt.
- **Ohne Netz:** das bisherige Formular, nur mit Gästen (wird später hochgeladen); bei Wechsel online/offline zeichnet sich die Seite neu.
- Hilfe („?“) im Reiter Spiel angepasst.
- **Review „neuer Nutzer“ (04.12.):**
  - Erster Start: nach dem Installations-Hinweis die Frage **„Spiele zählen“ oder „Trainieren“** (setzt die Hälfte), danach Einführung nur dieser Hälfte (je 2 Folien, `ONB_P`/`ONB_T`).
  - Konto: kein zweiter Alters-Haken (steht im Zustimmungsfenster); Text und Knöpfe gestrafft, E-Mail nur als kleiner Link „Bestehendes Konto mit E-Mail“; nach dem Anmelden zurück in Spiel bzw. Gruppen, wenn man von dort kam (`AC_BACK`).
  - Lobby: alle Einstellungen in **einer Zeile** („⚙ Einzel · bis 5 · … ›“ → Auswahl Modus/Regeln/Tisch, Nächstes Spiel, Gruppe); „Spiel starten“ direkt unter der Aufstellung; Bank-Karte nur, wenn jemand wartet; „Aufstellung vorschlagen“ nur mit Bank oder nach dem ersten Spiel; „Neuen Code erzeugen“ als kleiner Link; „→ Team 2“ statt „Team 2“; „Ich bin weg“ für den Host nur, wenn andere da sind.
  - Gast einsetzen ohne vorhandene Gäste: gleich das Eingabefeld.
  - Ergebnis: „bestätigt · locker, zählt nicht für Wertungen“ statt „bestätigt und wertbar“.
  - Regeln ohne Fachsprache: „2 Tore Vorsprung (max 8)“ statt „+2 im Entscheid“.
- Server: Migration `20261204180000_spiel_starten.sql` (`lobby_set_group()`, `lobby_view` mit `group`/`group_name`). SQL in `99_test_rotation.sql` (jetzt 64).
- Tests: neue Suite `spiel-starten.test.js`; ältere Browsertests laufen über einen Test-Schalter (`window.__ktClassic` in `fake-supabase.js`) weiter mit dem alten Formular und den alten Standardwerten.

## v3.46.0 (04.12.2026) – Ablauf im Lobby-Abend
- **„Nächstes Spiel“** in der Lobby (Host, Knopf in der Aufstellungs-Karte): **Bank zuerst** (Standard; wer wartet, spielt; dann wer heute am wenigsten gespielt hat), **Gewinner bleibt** (Sieger bleiben, Herausforderer von der Bank; nach 3 Siegen in Folge auf die Bank), **Gleiche Aufstellung** (bisheriges Verhalten).
- **Teams nach Elo ausgleichen** (Doppel): die vier Ausgewählten so verteilt, dass die Doppel-Elo-Summen möglichst gleich sind (ohne Wertung/Gäste 1000).
- **Host setzt aus:** „Ich spiele mit“ abschalten oder ✕ bei sich selbst → Host stellt nur auf, startet und zählt; von der Bank selbst einsetzen = spielt wieder mit. Bestätigen müssen dann beide Teams; Löschantrag des Hosts kann jedes Konto aus dem Spiel bestätigen.
- „↻ Aufstellung vorschlagen“ rechnet neu; das nächste Spiel bekommt den Vorschlag automatisch. Alles bleibt änderbar.
- Server: Migration `20261204160000_lobby_rotation.sql` (`lobbies.rot/balance/host_plays`, `lobby_lineup()` intern, `lobby_set_mode()`, `lobby_suggest()`, `next_match`/`lobby_view`/`end_approvers`/`request_end` angepasst). Folgespiel aus Einzelspiel ohne Lobby: Ablauf „gleich“. SQL-Test `99_test_rotation.sql` (55), `99_test_lobby_abend` auf „gleich“ festgelegt.
- Browsertest `lobby-ablauf.test.js`.

## v3.45.1 (04.12.2026)
- **Scan-Treffer sichtbar:** Bild hält an, Rahmen leuchtet grün mit Haken, „Erkannt · CODE“, kurzer Ton/Vibration (Android), nach 0,65 s weiter. Vorher verschwand der Scanner schlagartig und wirkte wie ein Grafikfehler.
- **Kein gelbes Aufblitzen beim Start:** Ursache: Die Farbe der Hälfte („Spielen“ = türkis) wurde erst in `main.js` gesetzt, also nachdem alle Skripte geladen waren; bis dahin war der gelbe Übungs-Bildschirm sichtbar. Jetzt setzt ein Mini-Skript direkt nach `<body>` die Farbe, und der Übungs-Bildschirm ist anfangs versteckt. Browsertest `start-farbe.test.js`.

## v3.45.0 (04.12.2026) – QR-Code für Lobby und Gruppen
- **Zeigen:** kleines QR-Symbol oben rechts in der Lobby-Code-Karte; antippen → großer QR-Code im Dialog. Design der Karte sonst unverändert.
- **Scannen:** Beitritts-Dialog hat „Code scannen“ → Kamera im App-Fenster (bleibt angemeldet – die System-Kamera würde auf iOS in Safari öffnen), erkennt den Code und tritt bei. Ziffernblock bleibt als Ausweg; Kamera verweigert → Hinweis.
- **QR-Inhalt:** App-Link `…/?join=CODE`. Mit der System-Kamera gescannt: App öffnet, wechselt zu „Spielen“, tritt bei (nach Anmeldung/Nickname), Adresse wird aufgeräumt.
- Bibliotheken lokal und erst bei Bedarf geladen: `js/vendor/qrcode.js` (qrcode-generator, MIT, 20 KB), `js/vendor/jsqr.js` (jsQR, Apache-2.0, 130 KB), Lizenzen daneben. Neues Modul `js/qr.js`.
- Datenschutz Abschnitt 10: Kamera nur beim Scannen, Bild bleibt auf dem Gerät.
- Browsertest `qr-lobby.test.js` (Kamera per Canvas-Stream ersetzt).
- **Gruppen genauso:** QR-Symbol neben „Einladungscode“ (Link `…/?group=CODE`), „Code scannen“ im Dialog „Mit Code beitreten“, danach dieselbe Rückfrage wie beim Eintippen. Lobby- und Gruppen-Scanner nehmen nur ihren eigenen Code.
- Fix: Gruppen-Bildschirm wird neu aufgebaut, wenn die Anmeldung beim Start eintrifft (stand vorher auf „Konto nötig“).
- Entscheidung „QR-Code wird nicht gebaut“ von Oliver am 04.12. aufgehoben. NFC geprüft: in Web-Apps auf iOS nicht möglich.

## v3.44.0 (04.12.2026) – Backup
- **Server-Sicherung wöchentlich** (`.github/workflows/backup.yml`, sonntags 02:41 UTC, per Hand startbar unter Actions › „Datenbank sichern“): `pg_dump` 17 von Schema `public` + `auth.users`/`auth.identities` → tar → **gpg AES-256 mit Passphrase** → Artefakt, 90 Tage. Verschlüsselt, weil das Repo öffentlich ist.
- **App-Sicherung:** „Sichern (JSON)“ heißt jetzt `kickerapp-sicherung-JJJJ-MM-TT.json`, enthält zusätzlich noch nicht hochgeladene Offline-Spiele; Import übernimmt sie (ohne Duplikate), altes Format geht weiter.
- **Keine sichtbare Erinnerung** (Wunsch Oliver): Sicherung läuft leise auf dem Server. Mehr › Daten zeigt nur „Zuletzt vor N Tagen gesichert“.
- Datenschutz: Abschnitt 9 (Sicherungskopien, 90 Tage) und 11 ergänzt.
- Browsertest `sicherung.test.js`.

### Backup einrichten (einmalig)
GitHub › Repo › Settings › Secrets and variables › Actions › *New repository secret*:
1. `SUPABASE_DB_URL` – Supabase › **Connect** › **Session pooler** (Port 5432), `[YOUR-PASSWORD]` durch das Datenbank-Passwort ersetzen. Nicht „Direct connection“ (nur IPv6, GitHub-Runner können kein IPv6).
2. `BACKUP_PASSPHRASE` – lange Zufallsphrase, **im Passwortmanager ablegen**. Ohne sie ist jede Sicherung wertlos.
Danach Actions › „Datenbank sichern“ › *Run workflow* zum Testen.

### Wiederherstellen
1. Artefakt herunterladen, entschlüsseln: `gpg -d kickerapp-JJJJ-MM-TT.tgz.gpg | tar xz`
2. Leeres Supabase-Projekt: alle Migrationen aus `supabase/migrations` einspielen (Schema).
3. Daten: `PGOPTIONS='-c session_replication_role=replica' pg_restore -d "$DB" --data-only --no-owner auth.dump` und danach dasselbe mit `public.dump`.
4. App auf das neue Projekt zeigen lassen (URL/Key in `js/cloud.js`), Edge Function `code-login` neu ausrollen.
Lokal geprüft (04.12.): Sichern → Verschlüsseln → Entschlüsseln → Zurückspielen in frische Datenbank, Zeilenzahlen identisch.

## v3.43.0 (04.12.2026)
- **Teams:** Gruppen › Unterreiter **Teams**. Jede feste Doppel-Paarung aus zwei Konten ist ein Team (entsteht von selbst). Anzeige: Spiele, Bilanz, Team-Elo, Stufe als Abzeichen und Fortschritt bis zur nächsten Stufe.
- Stufen nach gemeinsam beendeten Doppeln (Wertung + locker, strittige nicht): **Team 6 · Eingespielt 25 · Veteranen 50 · Legenden 100**.
- **Teamname ab 6 Spielen**, max. 24 Zeichen; jeder der beiden darf setzen/ändern/löschen, angezeigt wird „Name von …“. Gäste bilden keine Teams.
- Teamname erscheint in Spielkarte/Aufstellung, Lobby („Team 1 · Name“), Zählkachel im einfachen Modus, Bilanz „Feste Paarungen“, Ranglisten „Paarungen“ (app-weit und Gruppe).
- Server: Migration `20261204140000_teams.sql` – Tabelle `teams`, `my_teams()`, `set_team_name()`, `team_games()` (intern), `leaderboard`/`group_leaderboard` mit `tname`; Konto löschen entfernt Teamnamen. SQL-Test `99_test_teams.sql` (27).
- Datenschutz Abschnitt 7: Teams ergänzt (ohne neue Zustimmungsrunde – freiwilliges Feld).
- Browsertest `teams.test.js`.

## v3.42.1 (04.12.2026)
- **Regelanzeige im Spielkopf:** Regel-Knopf zeigt „bis 5“ und – sobald es im laufenden Satz gilt – „+2 · max 8“ bzw. „Remis 4:4“. Ab Satzziel ohne Entscheidung erscheint „Verlängerung · +2 nötig, bei 8 Schluss“. Ebenso in der Mitspieler-Ansicht. `rlNow()` in regeln.js.
- Werbeseite `info.html` (Screenshots mit Demo-Daten in `promo/`).
- Browsertest `regelanzeige.test.js`.

## v3.42.0 (05.12.2026)
- **Spielerprofile (Stufe 1):** Antippen eines Namens (Aufstellung, Gruppen-Mitglieder, Rangliste, Gegner-Detail) öffnet das Profil: Elo je Modus (vorläufig unter 10 Spielen), Spiele/Siege, Elo-Verlauf, Tore Sturm/Abwehr/Eigentore. Keine einzelnen Spiele, keine E-Mail, kein Training.
- Sichtbar für Mitspieler, Gruppen- und Lobby-Mitglieder; Schalter „Profil verbergen“ unter Mehr › Spieler-Profil (`players.profile_vis`: mates/private).
- Server: Migration `20261204120000_spielerprofil.sql` (`player_profile()`, security definer), SQL-Test `99_test_profil.sql`.
- Datenschutz Abschnitt 7 ergänzt, `LEGAL_VER` = 2026-12-05 (alle müssen neu zustimmen).
- Browsertest `profil.test.js`.

## v3.41.1 (04.12.2026)
- **Anmelde-Code mit Nickname**: Beim Anzeigen steht der Nickname im selben Rahmen wie der Code (ein Screenshot enthält beides); „Kopieren“ legt „Nickname: … / Code: …“ ab
- **E-Mail vorerst nur für bestehende Konten**: Anmeldung per E-Mail erzeugt keine neuen Konten mehr (`shouldCreateUser:false`, verständliche Meldung bei unbekannter Adresse); „E-Mail hinzufügen“ ausgegraut. Bis die eigene Domain für den Mailversand steht. Rein clientseitig – die Supabase-Einstellung „Allow new users to sign up“ ist davon unabhängig

## v3.59.0 (07.12.2026) – Herausfordern
- **Schlange in der Lobby** (Entscheidungen Oliver 06.12.): Wer auf der Bank sitzt, tippt „⚔ Herausfordern“; im Doppel ergänzt ein Zweiter mit „＋ Platz frei“, der Host setzt Gäste ein oder nimmt Leute heraus. Format und Regeln vom laufenden Spiel
- **Nächstes Spiel automatisch**: Endet ein Spiel und wartet ein vollständiges Team, legt die Datenbank das nächste an (Trigger `lobby_q_match` → `lobby_spawn`). Sieger bleiben auf ihrer Seite, Verlierer gehen auf die Bank. Ohne Schlange gilt der bisherige Ablauf (`rot`)
- **Duell-Karte** oben in der Lobby: Sieger VS Herausforderer, Countdown 3:00, „Los!“ für jeden im Spiel (der Host kann vorher umstellen), nach 3 Minuten „Nicht da – nächstes Team“ (1. Mal Tausch mit dem nächsten Team, 2. Mal ans Ende). Unvollständige Teams werden ohne Strafe übersprungen. Sieger können „Platz machen“, wenn mindestens zwei Teams warten
- **Einblendung** „⚔ … fordern heraus“ am Zählbildschirm, sobald ein Team vollständig ist
- Datenbank: Tabelle `lobby_queue` (RLS, kein direkter Zugriff), Spalten `lobbies.q_entry/q_since/q_yield`; Funktionen `queue_join`, `queue_leave`, `queue_skip`, `queue_yield`; `lobby_lineup`, `start_match`, `lobby_view` erweitert. Migration `20261207120000_herausfordern.sql`
- Hilfe-Seite: neuer Eintrag „Herausfordern“ mit zwei Bildern; Werbeseite nennt es in der Lobby
- Tests: neu `99_test_herausfordern.sql` (67), Browsertest `herausfordern` (26); alle SQL- und Browsersuiten grün
- **Ungeprüft**: echter Abend mit mehreren Handys; Countdown nach Standby (springt beim nächsten Abruf auf die richtige Zeit)

## v3.60.0 (10.12.2026) – Lobby neu: der Tisch im Mittelpunkt
- **Kopfzeile**: „📍 Tisch · Tischlobby“ oder „Freie Lobby“; Code als Pille (antippen: Code, QR, neuer Code). Großer Code nur, solange weniger als vier da sind. Chips: gewertet/locker, Modus und Regeln, Gruppe, 🔒 bei gesperrten Plätzen
- **Tisch-Grafik** statt Aufstellungsliste: zwei farbige Team-Hälften, im Doppel **Abwehr links, Sturm rechts**; Bank als Kreise darunter, mit „Nächstes Spiel: …“; ein Hauptknopf („Los!“ / „Warte auf Spieler · 3 von 4“)
- **Antippen**: freier Platz = selbst einsteigen (`lobby_take_seat`, Standard für alle), auf sich = Sturm/Abwehr tauschen (`lobby_swap_pos`), auf andere = Profil-Karte; Host bekommt eine Auswahl (umsetzen, Team, Bank, Gast, rausnehmen, sperren)
- **Host sperrt** die Plätze unter „Mehr“ (`lobby_set_lock`, `lobbies.seats_locked`); Tauschen im eigenen Team geht trotzdem
- **Mehr** (eingeklappt): Spiel-Einstellungen, Aufstellung vorschlagen, Plätze sperren, Ich setze aus, Auf die Bank, Host übergeben/übernehmen, Ich bin weg, Lobby schließen
- **Profil-Karte**: zusätzlich Form (letzte 5 gewertete Spiele S/N/U, ohne Gegner) und Ranglistenplatz (nur mit Zustimmung zur Rangliste, ab 10 Spielen) – `player_profile` erweitert
- Migration `20261210120000_lobby_plaetze.sql`; Tests: neu `99_test_lobby_plaetze.sql` (31), Browsertest `lobby-neu`; angepasst `lobby-abend`, `lobby-ablauf`, `lobby-beitritt`, `lobby-weg`, `naechstes-spiel`, `spiel-starten`, `regeln-browser`. Test-Hilfe in `fake-supabase.js` hält „Mehr“ für ältere Tests offen
- Hilfe: Eintrag „Die Lobby“ neu, Bild `lobby.webp` ersetzt (`lobby2.webp` zeigt noch die alte Aufstellung)
- Bekannt, unabhängig davon: `bilanz-bereich` (2 Prüfungen zu Spieltagen) schlägt schon vorher fehl

## v3.64.0 (10.12.2026) – Tisch-Ort und Seriennummer

- Jeder Tisch kann **Ortsname, Stadt, Koordinaten und Seriennummer** bekommen (Tischseite › Tisch › Verwalten › „Ort und Seriennummer“, nur Ersteller/Admins). Standort nur per Knopf „Standort hier setzen“ (Geolocation, einmalig, auf 5 Nachkommastellen gerundet). Die Tischseite zeigt Ort, Kartenlink (OpenStreetMap) und Seriennummer.
- Entscheidung Oliver: **Tische mit Ort sind später auf der Karte öffentlich** (kein extra Freigabeschalter). Der Dialog warnt, dass Tische zu Hause besser keinen Standort bekommen. Karte selbst und öffentliche Kartenabfrage sind **nicht gebaut**.
- Seriennummer nur Hinweis (kein Unique): `table_set_place` meldet `serial_dup`, wenn ein anderer Tisch gleichen Modells dieselbe Nummer hat (Groß-/Kleinschreibung und Leerzeichen egal); die App weist aufs Zusammenführen hin.
- Datenbank `20261210180000_tisch_ort.sql`: Spalten `place_name, place_city, lat, lon, serial` auf `kicker_tables` (Breite/Länge nur zusammen), `table_json` liefert `place` und `serial`, `table_set_place`. Tests `99_test_tisch_ort.sql` (31 PASS), `tisch-ort.test.js`.
- Datenschutz § 7 und Hilfe („Ort und Seriennummer“) ergänzt. **`LEGAL_VER` nicht erhöht**: erst beim Start der öffentlichen Karte nötig.
- Offen: Karte (Kartenanbieter, Datenschutz wegen Tile-Abfragen), öffentliche Funktion „Tische in der Nähe“, Tisch-Zusammenführen übernimmt Ort/Seriennummer noch nicht automatisch.

## v3.63.0 (10.12.2026) – Feedback

- **Feedback-Link unten auf jeder Seite** („Etwas aufgefallen? Feedback zu dieser Seite“; Spiel, Gruppen, Bilanz, Lobby, Training, Challenges, Statistik, Mehr): öffnet den Dialog mit „Betrifft: <Seite>“, die Seite geht mit. Für die Beta-Phase gedacht, abschaltbar über `FB_FOOT` in `js/feedback.js`.
- **Mehr › Feedback**: Idee, Fehler, Lob oder Frage an den Betreiber schicken (nur mit Konto). Mitgeschickt werden Nickname, Version, zuletzt geöffneter Bereich, Sprache, Bildschirmgröße, App oder Browser. Zu kurzer Text und Serverfehler lassen den Dialog mit dem Text offen.
- **Betrieb (nur Admin)**: neue Karte „Rückmeldungen“ ganz oben, mit Status (neu, gelesen, erledigt), Löschen und „Erledigte zeigen“. Das Menü zeigt die Zahl neuer Rückmeldungen.
- Datenbank (`20261210170000_feedback.sql`): Tabelle `feedback` für die App gesperrt; `send_feedback` (höchstens 5 pro Stunde, 20 pro Tag, nur bekannte Kontextfelder), `admin_feedback`, `admin_feedback_set`, `admin_feedback_delete` (Admin-Prüfung in der Datenbank); Konto löschen löscht das Feedback mit.
- Datenschutz (Abschnitte 4, 11) und Hilfe (Konto & Daten › Feedback senden) ergänzt. Tests: `99_test_feedback.sql` (25 PASS), `feedback.test.js`.

## v3.62.0 (10.12.2026) – Tischliste mit Nutzung
- Jeder Tisch in der Gruppe und unter „Hier hast du gespielt“ zeigt unter dem Status **Spiele gesamt** und **zuletzt gespielt** („heute“, „gestern“, „vor 3 Tagen“, Datum), rechts **Mini-Balken je Wochentag** (Mo–So, stärkster Tag hervorgehoben). Ohne Spiele: „noch kein Spiel“.
- Zeilen der Tischliste jetzt volle Breite, Status linksbündig.
- Migration `20261210160000_tischliste_nutzung.sql`: `table_usage` (intern), `tables_list`/`tables_played` liefern `use`. SQL-Test 42 PASS.

## v3.61.1 (10.12.2026) – Torschützen: Sturm, Abwehr und Einzel getrennt
- Unter jedem Namen steht jetzt die Aufteilung, die zusammen die Zahl rechts ergibt: „26 Sturm · 3 Abwehr · 13 Einzel“. Einzel-Tore haben keine Position und fehlten bisher unter dem Namen.
- Sturm/Abwehr-Balken ist als „im Doppel“ gekennzeichnet und zählt nur Doppel-Tore.
- Migration `20261210150000_tischseite_tore.sql` (`table_stats` mit `single`/`nopos` je Schütze, `goals.single`). SQL-Test 37 PASS.

## v3.61.0 (10.12.2026) – Tischseite statt Tischbuch
- **Eigene Seite je Tisch** (legt sich über Gruppen bzw. Lobby, „‹ Zurück“ führt zurück) mit zwei Reitern:
  - **Statistik** (Standard): Tischkönig (meiste Siege, ab 3 Spielen), Eckzahlen (Spiele, Spieler, diese Woche ± Vorwoche, Ø Spielzeit), Rangliste am Tisch, **Elo am Tisch** (am meisten gewonnen/verloren, Ø Elo Einzel/Doppel), Tore (Torschützenkönig, Anteil Sturm/Abwehr, Eigentore), Rekorde (Siegesserie, längstes Spiel, bestes Duo), **Krabbeln** (Sätze zu null), Spiele je Woche/Wochentag/Uhrzeit, letzte Spiele mit Satzstand
  - **Tisch**: QR und Code, Drucken, Hausregeln, Zuschauen, Verwalten (nur Ersteller/Admins)
- Filter Zeitraum (alles/30/7 Tage) und Einzel/Doppel/beide, gemerkt
- Namen in Rangliste und beim Tischkönig antippen → Profil
- Elo-Zahlen einzelner Spieler nur mit Ranglisten-Zustimmung; Ø Elo erst ab 3 Spielern
- Neuer Tisch öffnet gleich den Reiter „Tisch“ (QR, Drucken)
- Server: `table_stats(p_table, p_days, p_mode)` in Migration `20261210140000_tischseite.sql` (`table_book` bleibt für ältere Clients)
- Datenschutz § 7 und Ranglisten-Zustimmung ergänzt, `LEGAL_VER` 2026-12-10; Hilfe/Info und Hilfebild aktualisiert
- Tests: SQL `99_test_tischseite.sql` (35), Browser `tische.test.js` umgestellt

## v3.60.4 (10.12.2026) – Torverlauf je Satz mit Dominanzlinie
- Das Spieldetail zeigt den Torverlauf **je Satz**: Zeile „Satz 1 · 3:5 · 7:00 min“, darunter die Zeitleiste mit den Toren (Team 1 oben, Team 2 unten).
- **Dominanzlinie** in der Zeitleiste: der Vorsprung im Satz. Abwechselnde Tore halten sie flach in der Mitte, eine Serie zieht sie zum führenden Team.
- Kennzahlen je Satz: längste Serie, Führungswechsel.
- Die einzelnen Tore (Wer, Position, Zwischenstand, Zeit, Positionstausch) sind **zugeklappt** („Tore anzeigen (8)“).
- Nur Oberfläche, keine Migration. Test `spiel-detail` bleibt grün; Bild mit zwei Sätzen: `X2=1 node spiel-detail.test.js`.

## v3.60.3 (10.12.2026) – Spiel-Seite baut ruhig auf, QR-Dialog zeigt gleich den QR-Code
- **Kein Wackeln mehr beim Laden**: „Warten auf dich“, Lobby-Karte und „Letzte Spiele“ laden gemeinsam in einen Zwischenspeicher und erscheinen in einem Zug. Beim ersten Aufbau bleibt die Seite bis dahin durchsichtig (höchstens 1,2 s), danach stehen die zuletzt gezeigten Karten sofort wieder da. „Spiel starten“/„Beitreten“ blitzen in einer Lobby nicht mehr kurz auf. Der zweite Aufbau nach dem Profil-Laden entfällt, wenn sich nichts geändert hat.
- **Code-Pille**: Der Dialog zeigt gleich den QR-Code, darunter den Code zum Eintippen und die Erklärung.
- Tests: neuer `spiel-ruhig.test.js` (Bildaufzeichnung je Frame), `qr-lobby` und `lobby-neu` angepasst.

## v3.60.2 (10.12.2026) – Lobby: Pillen antippbar, Code nur in der Pille, Ladebalken beim Host-Antrag
- **Regel-Pille** („Doppel · bis 5 · 2 Gewinnsätze“) öffnet für den Host direkt die Regeln; **Art-Pille** („Locker“/„Gewertet“) schaltet mit einem Tipp um.
- Die große Code-Karte ist weg: Code und QR stehen nur noch in der Pille oben rechts; unter der Tisch-Grafik bleibt eine schlanke Zeile „Mitspieler dazuholen“ (nur solange weniger als vier da sind).
- **Host übernehmen**: Der Antrag zeigt einen Balken, der über die 60 Sekunden herunterläuft.
- Reine App-Änderung, keine Migration. Tests angepasst (Code-Pille statt Code-Karte), neue Prüfungen in `lobby-neu.test.js`.

## v3.60.1 (10.12.2026) – Abbruch hält die Lobby, Bank-Knopf, Gäste gekennzeichnet
- **Fehler behoben**: Nach dem Abbruch eines laufenden Lobby-Spiels war die Lobby weg (`lobby_current` überspringt abgebrochene Spiele, `my_lobby` fand kein Spiel). Jetzt legt der Trigger sofort ein neues offenes Spiel an – gleiche Regeln, gleiche Aufstellung, außer eine Herausforderung wartet (`lobby_after_cancel`). Hängende Lobbys werden beim Einspielen repariert. Migration `20261210130000_abbruch_lobby.sql`
- **Auf die Bank** direkt unter dem Tisch statt im Menü (Host: „Auf die Bank – ich zähle nur“)
- **Gäste überall gleich gekennzeichnet**: kleines „Gast“ hinter dem Namen (`gTag`/`gName` in `core.js`): Tisch, Bank, Schlange, Duell, Zählkacheln, Live-Karte, Ergebnis/Spieldetail, Abend-Tabelle, Bilanz (Spiele, Gegner), Ergebnis eintragen. Gast-Kreise am Tisch gestrichelt. Offen: Tischbuch (kommt mit der Tischseite)
- Backlog: „Gast übernehmen“ (Spiele eines Gastes an das neue Konto der echten Person übergeben)

## v3.65.0 (10.12.2026) – Entdecken
- Tab „Gruppen“ heißt jetzt **Entdecken** mit den Ansichten **Tische | Gruppen | Teams** (Auswahl wird gemerkt).
- Tische: „Meine Tische“ (alle, an denen du gespielt hast oder die zu deinen Gruppen gehören), Suche nach Name/Ort/Stadt, „In der Nähe“ (Standort nur auf Tipp, einmalig).
- Öffentlich findbar sind nur Tische mit eingetragenem Ort. Die Suche liefert nie QR-Code, Spieler oder Statistik – mitspielen geht nur per QR-Code am Tisch.
- Gruppenseite: Karte „Orte“, abgeleitet aus den Orten der Gruppentische.
- DB: `tables_mine()`, `tables_search(q, lat, lon, limit)` (Migration `20261210190000_entdecken.sql`, Test `99_test_entdecken.sql`).
- Noch offen: Kartenansicht (MapLibre), Gruppensuche mit Opt-in.

## v3.66.0 (10.12.2026) – Lobby ohne Host
- Kein Host mehr: Jeder mit Konto in der Lobby stellt Regeln, Ablauf, Gruppe und Tisch ein, setzt Plätze und Gäste, nimmt andere heraus (ohne Sperre), erneuert den Code, startet und schließt.
- Regeländerungen: Hinweis „Basti hat geändert: …“ oben in der Lobby für alle anderen (kein Popup), mit OK ausblendbar.
- „Wer zählt“ statt Host: Ein Handy zählt beide Teams (wichtig für Gäste). „Ich zähle“ übernimmt sofort, auch mitten im Spiel – kein Antrag, keine 60-s-Frist, kein Übergeben.
- Korrigieren: jeder Mitspieler (bis 2 h nach Spielende); er zählt dann dieses Spiel, die Gegenseite bestätigt die neue Fassung.
- Abbrechen/Löschen: immer über die Zustimmung der Gegenseite (`host_end` = `request_end`); ohne Gegenseite mit Konto sofort.
- Weg: Host übergeben, Host-Antrag, Plätze sperren, „Host spielt mit“.
- Freien Platz antippen: wer noch nicht sitzt, setzt sich sofort; wer sitzt, bekommt die Auswahl (andere, Gast, selbst wechseln).
- DB: `lobby_can`, `lobby_note`, `can_edit_lineup`, Spalten `lobbies.note_*`, RLS `match_players` für alle in der Lobby (Migration `20261210200000_ohne_host.sql`, Test `99_test_ohne_host.sql`).
- Leitplanken (10.12., nach Risikoprüfung): „Lobby schließen“ nur für den Letzten (sonst „Ich bin weg“); „Ich zähle“ im laufenden Spiel mit Rückfrage und 2 Minuten Ruhe; bestätigtes Spiel korrigieren nur per Antrag (`request_end` 'reopen', Gegenseite stimmt zu); Korrigieren und Löschen nur bis 2 h nach Spielende, danach endgültig.
- Härtung: `match_players` direkt nur Team/Position änderbar, eintragen nur Gäste oder Anwesende (`lineup_player_ok`).

## v3.67.0 (10.12.2026) – Spieltag
- **Tisch-Lobby = ein Spieltag:** Sie lebt von 6:00 bis 6:00 (Berlin, `spieltag()`), schließt weder per Knopf noch nach Leerlauf noch wenn der Letzte geht. Der erste Scan nach 6:00 öffnet eine frische Lobby (neuer Code, leere Schlange, Hausregeln). Ein Spiel, das über 6:00 hinaus läuft, wird zu Ende gespielt.
- **„Abend“ wird „Heute“:** Die Tabelle rechnet über alle Spiele der Lobby, also des ganzen Spieltags (Tischbuch unverändert).
- **Geister:** Beim nächsten Scan fliegen alle raus, die seit 45 Minuten nichts getan haben (`lobby_idle_sweep`; nicht bei laufendem Spiel). Ist der Zähler gegangen, zählt der Neue.
- **Tisch-Status:** Ist niemand da und läuft nichts, steht der Tisch auf „frei“, obwohl die Lobby offen ist.
- Lobbys ohne Tisch wie bisher (Letzter geht → zu, 12 h Verfall). Migration `20261210210000_spieltag.sql`, Test `99_test_spieltag.sql`.

## v3.68.0 (10.12.2026) – Gruppen finden
- **Opt-in:** Ein Admin schaltet „auffindbar“ ein (Standard aus) und trägt optional einen Ort ein (`group_set_find`). Sichtbar sind nur Name, Ort und Mitgliederzahl.
- **Liste und Suche:** Entdecken › Gruppen › „Gruppen finden“ (`groups_discover`, Suche nach Name oder Ort, ohne eigene Gruppen; nie Code, Mitglieder oder Ergebnisse).
- **Beitritt per Anfrage:** `group_request` → Admin sieht „Anfragen“ in der Gruppenliste und in der Gruppe, nimmt auf oder lehnt ab (`group_request_answer`). Erst nach der dritten Ablehnung 7 Tage Sperre (danach Zähler zurück), höchstens 5 offene Anfragen; zurückziehen geht (`group_request_cancel`).
- Tabelle `group_requests` ohne Clientzugriff (RLS, alle Rechte entzogen). Migration `20261210220000_gruppen_finden.sql`, Test `99_test_gruppen_finden.sql` (46 Prüfungen), Browsertest `gruppen-finden.test.js`.
- Datenschutz und Hilfe ergänzt (Datenschutz-Satz zur Lobby-Dauer an v3.67 angepasst).

## v3.69.0 (10.12.2026) – Ansagen als Tonaufnahmen, Mikro bleibt an
- **Problem:** Die iOS-Sprachausgabe (`speechSynthesis`) schaltet das Mikrofon stumm (WebKit-Bug 218815); danach kam es teils nicht zurück.
- **Lösung:** Ansagen im Training („Eins“–„Fünf“, „Wall“, „Lane“, „Matchball“) sind fertige Aufnahmen (`audio/*.mp3`, erzeugt mit espeak-ng + MBROLA de6/us2) und laufen über Web Audio wie die Pieptöne – das Mikro bleibt an. Das Mikro wird weder während der Ansage noch beim Piep ausgeblendet – ein schneller Schuss darf nie am Mikro scheitern. Fehlt eine Aufnahme, bleibt die Sprachausgabe als Rückfall. Die Zusammenfassung am Ende bleibt Sprachausgabe (dann wird nicht mehr geschossen).
- Ersatz-Ende der Sprachausgabe ohne `onend` aus der Textlänge geschätzt statt pauschal 2,5 s.
- „Matchball“ kommt in der Aufbauzeit, nicht mehr vor der Zielansage.
- Aufnahmen werden vom Service Worker für offline vorgehalten.

## v3.70.0 (11.12.2026) – Spielstart-Frage, Tisch nur auf Wunsch öffentlich
- **Spiel starten fragt zuerst:** Tischlobby (empfohlen, mit Tischstatistik: Rangliste, Elo-Verlauf, Rekorde) oder Freies Spiel. Jede Karte hat ein „i“ mit Erklärtext, was man hat bzw. verpasst.
- **Tischlobby → Tischwahl:** Meine Tische, Suche, „In der Nähe“ oder „Neuen Tisch anlegen“. Einstieg ohne QR-Code über `table_enter_id` (erlaubt: gelistete Tische und Tische, die ich ohnehin sehe; delegiert an `table_enter`, der Code verlässt den Server nie). Freies Spiel wie bisher.
- **„Öffentlich auffindbar“** (`kicker_tables.listed`, Standard aus): Nur gelistete Tische erscheinen in Suche und „In der Nähe“ (später Karte). Bisher reichte ein eingetragener Ort. Bestehende Tische sind danach nicht gelistet. Ohne Ort lässt sich ein Tisch nicht listen.
- **Koordinaten auf ca. 100 m gerundet** (3 Nachkommastellen, serverseitig, auch für bestehende Tische).
- Suche › Tisch antippen: neuer Knopf „Hier spielen“; Hinweistexte („nur über den QR-Code“) angepasst.
- Datenschutz und Hilfe aktualisiert, `LEGAL_VER` auf 2026-12-11.
- Migration `20261211080000_tisch_oeffentlich.sql`, SQL-Test `99_test_tisch_oeffentlich.sql`, Browsertest `spielstart-frage.test.js`. Die Browsertests klicken beim Start jetzt „Freies Spiel“.

## v3.71.0 (11.12.2026) – Ort der Gruppe für ihre Tische
- **Ort der Gruppe** (Gruppenseite, Karte „Ort der Gruppe“; Admins): Ortsname, Stadt, Standort einmal eintragen (`group_set_place`, Standort auf ca. 100 m gerundet). Mitglieder sehen ihn.
- **Tische übernehmen ihn:** Neue Tische der Gruppe und bestehende Tische ohne eigenen Ort bekommen ihn von selbst (`place_from_group`). Tische mit eigenem Ort bleiben unberührt; im Dialog „Ort und Seriennummer“ gibt es den Haken „Ort der Gruppe übernehmen“ (und wieder abwählen = eigener Ort, eingefroren). Ändert die Gruppe den Ort, ziehen alle folgenden Tische nach.
- Technik: Trigger `kt_apply_group_place` (BEFORE INSERT/UPDATE auf `kicker_tables`) schreibt die Gruppenwerte in die Ortsfelder des Tisches, `kt_group_place_changed` stößt das bei Änderung der Gruppe an. Alle Abfragen (Suche, Nähe, Tischseite) bleiben unverändert. Fällt der Ort weg, ist der Tisch nicht mehr gelistet.
- „Öffentlich auffindbar“ bleibt je Tisch. Der Gruppen-Ort ist nur für Mitglieder sichtbar (`group_view.loc`, `table_json.group_loc`).
- Migration `20261211090000_gruppen_ort.sql`, SQL-Test `99_test_gruppen_ort.sql` (45 Prüfungen), Browsertest `gruppen-ort.test.js`. Datenschutz und Hilfe ergänzt, `LEGAL_VER` 2026-12-11.2.

## v3.72.0 (11.12.2026) – Tisch verlassen, QR-Scan in der Tischwahl
- **Fehler behoben:** Wer allein in einer Tischlobby war, kam nicht mehr heraus („Ich bin weg“ fehlte für den Zählenden ohne andere, „Lobby schließen“ gibt es am Tisch seit v3.67 nicht mehr). Jetzt steht **„Tisch verlassen“** am Tisch immer offen da, auch als Einziger; die Lobby läuft bis 6:00 weiter.
- **„Ich bin weg“ / „Tisch verlassen“ steht offen unter dem Tisch**, nicht mehr versteckt unter „Mehr“. „Lobby schließen“ bleibt bewusst unter „Mehr“.
- **Tischwahl beim Spielstart:** oben „QR-Code am Tisch scannen“, darunter die Liste (Meine Tische, Suche, In der Nähe, neu anlegen). Ein anderer QR-Code (z. B. Lobby-Code) gibt einen Hinweis.
- Test: `spielstart-frage.test.js` erweitert, `99_test_tisch_oeffentlich.sql` um Verlassen als Einziger.

## v3.73.0 (11.12.2026) – Anmelden: Gerätedaten löschen als dritter Weg
- Beim Anmelden mit Daten auf dem Gerät gibt es jetzt drei Wege statt zwei: **Zusammenführen** (bzw. „Übernehmen“), **Gerätedaten löschen** und **Wieder abmelden**. „Gerätedaten löschen“ ist der Weg, sich mit einem ganz anderen Konto anzumelden (Testkonto, geliehenes Gerät): Das Gerät startet leer mit den Daten des neuen Kontos.
- Löschen fragt noch einmal nach und nennt die Folgen (was im alten Konto noch nicht abgeglichen war, geht verloren; was dort schon liegt, bleibt dort). Wartende Offline-Spiele bleiben auf dem Gerät.
- Liegen keine Daten auf dem Gerät, wechselt das Konto ohne Rückfrage.
- Test: `anmelden-geraetedaten.test.js`.

## v3.74.0 (11.12.2026) – Lobby: Mitspieler dazuholen auf den ersten Blick
- Allein in einer offenen Lobby steht in der Mitte die Karte „Zeig das deinen Mitspielern“ mit QR-Code und Code. QR antippen öffnet ihn groß. In Tischlobbys genauso; die App setzt keinen QR-Aufkleber am Tisch voraus und erwähnt ihn nicht.
- Sobald ein Zweiter in der Lobby ist, verschwindet die Karte. Stattdessen steht ein kleiner Hinweis „Der Code zum Dazuholen steht jetzt oben rechts“ mit „Nicht mehr zeigen“ (merkt sich das Gerät, `S.lobQrHint`).
- Kein Pop-up mit Pfeil: würde weggeklickt und ist auf wechselnden Bildschirmgrößen schwer sauber zu platzieren.
- Test: `lobby-einladen.test.js`.

## v3.75.0 (11.12.2026) – Beitreten: erst die Kamera
- „Spiel beitreten“ öffnet zuerst den QR-Scanner. Abbrechen oder keine Kamera → Code eintippen (Rückfall wie bisher). Tisch-QR-Codes wirken weiter. Untertitel am Knopf: „QR-Code scannen oder Code eintippen“.
- Test: `beitreten-scan.test.js`.
- **Zählen am eigenen Handy als Standard:** Wer mit Konto mitspielt und nicht der Zähler ist, steht automatisch auf „Eigenes Handy“ (einmal pro Spiel; wer selbst „Zähl-Handy“ oder „Team-Handy“ wählt, wird nicht zurückgestellt; schlägt die Serverregel fehl, bleibt es still beim Alten).
- **Bugfix Abbruch:** Nach einem bestätigten Abbruch (oder Löschen) eines Lobby-Spiels geht es zurück in die Lobby statt ins Spielmenü (`pBackToLobby`, nutzt `my_lobby`; der Server legt das nächste Spiel schon bereit).
- **Herausfordern erst, wenn das Spiel steht:** Knopf „⚔ Herausfordern“, „Gast fordert heraus“ und die leere Karte erscheinen nur, wenn alle Plätze besetzt sind (`qGameSet`). Im Doppel fordert man mit einem Partner heraus („＋ Platz frei“, „wartet auf Partner“) – das gilt unverändert.
- Test: `v375.test.js`.

## v3.76.0 (11.12.2026) – Herausfordern: Rückmeldung und Doppeltipp-Schutz
- „Herausfordern“, „Verlassen“, „Überspringen“, „Platz frei“ und „Los!“ reagieren sofort: Knopf gesperrt, Ladezeichen, kurzes Brummen (wo das Gerät es kann).
- Alle Schlange-Aktionen teilen sich eine kurze Sperre (mindestens 0,6 s). Ein zweiter Tipp läuft nicht mehr ins Leere und löst keine Fehlermeldung mehr aus. Bei einem echten Fehler wird der Knopf wieder frei.
- Test: Mehrfach-Tipp in `herausfordern.test.js`.

## v3.77.0 (11.12.2026) – Spielmenü: zwei gleichwertige Kacheln
- „Neues Spiel starten“ und „Einem Spiel beitreten“ stehen als zwei gleich große, klar als Knopf erkennbare Kacheln nebeneinander. Beitreten öffnet direkt den QR-Scanner, Code-Eingabe nur als Rückfall.
- „Ergebnis nachtragen“ und der Erklärtext sind aus dem Spielmenü entfernt.
- Kopfzeile der Lobby: „Spiellobby“ bzw. „Tischlobby“; ohne Tisch steht „Freies Spiel“ statt „Freie Lobby“.

## v3.83.0 (13.12.2026) – Alle Spiele im Spielmenü, Admin-Löschen
- „Letzte Spiele“ zeigt jetzt alle beendeten Spiele der App (Umschalter „Alle“/„Meine“, gemerkt), 20 je Seite, „Ältere Spiele“ lädt nach.
- Privatsphäre bleibt: Namen nur, wenn man die Person ohnehin sehen darf (Mitspieler, Gruppe, Lobby, eigene Gäste, Rangliste); sonst „Spieler“ bzw. „Gast“. Details öffnen nur Mitspieler, Gruppe und Lobby.
- Admin (Betreiber-Konto): sieht alle Namen, öffnet jedes Spiel und kann jedes beendete Spiel löschen – ohne 2-Stunden-Grenze und ohne Zustimmung. Bilanz und Elo rechnen neu. Ausgenommen: Spiele eines noch laufenden Turniers.
- Migration `20261213190000_spiele_admin.sql` (`games_feed`, `admin_delete_match`, Lese-Policies für Admins). Tests `99_test_spiele_admin.sql`, `spiele-admin.test.js`.

## v3.82.0 (13.12.2026) – Turnier Stufe 2: K.-o.-Runde
- Leitung: „Auf K.-o. umschalten …“ öffnet einen Vorschlag. Wählbar: wer weiterkommt (Alle, Top 8/16/32; bei ungerader Zahl bleibt der Letzte draußen), Stärke für die Setzliste (Schieberegler Vorrunde ↔ Elo Doppel; unter 5 gewerteten Doppeln zählt nur die Vorrunde), Teams „Ausgleich“ (1+N, 2+N−1 …) oder „Stark mit stark“ (1+2, 3+4 …), Spiel um Platz 3.
- Setzliste anpassen: zwei Spieler antippen tauscht sie (auch mit jemandem, der draußen ist), ▲ setzt ein Team höher. Dann „K.-o. starten“.
- Einfacher K.-o. mit Standard-Setzung (1 gegen 8, 4 gegen 5 …) und Freilosen für die Bestgesetzten. Partien werden automatisch auf freie Tische verteilt.
- Eigene Regeln: Tore je Satz, Gewinnsätze je Partie, Gewinnsätze im Finale, Spiel um Platz 3 (neuer Schritt „K.-o.-Runde“ im Assistenten). Kein Unentschieden: Bei Gleichstand nach Ablauf der Zeit entscheidet das nächste Tor; das Zeitlimit gilt nur bei einem Satz.
- Turnierbaum (Finale, Platz 3, Halbfinale, Viertelfinale …) mit Live-Stand und Tischen, antippen → Torverlauf; auch in der Zuschauer-Ansicht. Ergebnis eintragen auch für mehrere Sätze. Korrektur nur, solange die Folgepartie noch nicht begonnen hat.
- Ausgeschiedene und nicht Qualifizierte sind sofort frei für andere Spiele. Endplatzierung aus dem K.-o., danach aus der Vorrunde. Siegerehrung mit Treppchen.
- Migration `20261213150000_turnier_ko.sql` (Status `done`, `tournament_teams`, `tournament_ko`, Slot-Regeln `gps`/`stw`, `tour_ko_preview`, `tour_ko_start`; `tour_result` mit `p_sets`). Tests `99_test_turnier_ko.sql`, `turnier-ko.test.js`.

## v3.81.1 (13.12.2026)
- Zuschauen am Tisch (Entdecken › Gruppe › Tisch › Zuschauen) zeigt jetzt ebenfalls den Torverlauf je Satz mit Dominanzlinie statt der flachen Torliste.

## v3.81.0 (13.12.2026) – Turnier: Termine, Korrekturen, Live-Torverlauf
- Rhythmus beim Anlegen: Einmalig, Jede Woche, Alle 2 Wochen, Monatlich (1./2./3./4./letzter Wochentag), Eigene Termine (Liste). Regelmäßige Termine hängen immer an einem Wochentag; die App plant die nächsten 4 im Voraus.
- Mehrere geplante Termine je Turnier; Anmeldung je Termin („Weitere Termine“ mit Anmelden/Abmelden). Gespielt wird immer nur einer.
- Leitung: Termin verschieben, absagen, wieder ansetzen, Zusatztermin; Serie pausieren (bis Datum oder bis auf Weiteres), fortsetzen, beenden.
- „Jetzt starten“: spontanes Turnier, wird angelegt und sofort geöffnet (Check-in-Code).
- „Gespielt“: alle fertigen Partien; die Leitung kann jedes Ergebnis nachträglich ändern (Tabelle und Elo rechnen neu).
- Live-Torverlauf: Tisch in „Läuft“ (oder eine gespielte Partie) antippen → Tore je Satz mit Dominanzlinie, aktualisiert alle 3 s, auch ohne Konto per Turnierlink. Auch in der Lobby sieht die Bank den Torverlauf des laufenden Spiels live.
- Migration `20261213120000_turnier_termine.sql` (`schedule`, `paused_until`, `ended_at`, `tour_plan`, `tour_edition`, `tour_edition_add`, `tour_series`, `tour_match_view`; `tour_create`/`tour_update` mit `p_schedule`, `tour_register`/`tour_leave` mit `p_edition`). Tests `99_test_turnier_termine.sql`, `turnier-termine.test.js`.

## v3.80.0 (12.12.2026) – Turnier, Stufe 1 (Monster-DYP)
- Turniere gehören zu einer Gruppe; jedes Mitglied legt an (Gruppe › Turniere oder Entdecken › Turniere): „Schritt für Schritt“ oder „Alle Einstellungen“, danach bearbeitbar.
- Einmalig oder wöchentlich (nach dem Beenden entsteht der nächste Termin, Link und Name bleiben). Öffentlich wählbar → Entdecken › Turniere (auch ohne Konto ansehen).
- Anmeldelink `?turnier=CODE` (dauerhaft, teilbar, als QR); Check-in-QR `?ci=CODE` entsteht erst beim „Turnier öffnen“. Einchecken meldet auch gleich an; Konto nötig, keine Gäste, max. 60.
- Vorrunde Monster-DYP: Leitung startet Runden von Hand, auch überlappend. Partien stehen in einer Warteschlange, jeder freie Turniertisch bekommt sofort die nächste Partie, deren Spieler frei sind. Partner möglichst nie doppelt, Freilose gleichmäßig.
- Sichtbar für alle: Läuft (Tisch, Stand, Uhr), Als Nächstes, Tabelle. Spieler: „Du spielst jetzt an Tisch 2“ mit Ton/Vibration, „Zum Zählen“ (Zählen pro Person), „Kurz weg“ (ans Ende der Schlange), „Ich gehe“.
- Wertung Sieg 2 / Unentschieden 1 / Niederlage 0, Freilos und verpasste Runden je 1; Gleichstand: Tordifferenz der Partien, Gegnerstärke (Buchholz), Siege.
- Zeitlimit je Partie (Uhr in der Zählansicht, Ton bei 0:00, „Ende“ bzw. automatisch nach 30 s); Gleichstand = Unentschieden oder nächstes Tor entscheidet.
- Leitung (Ersteller, Co-Leitung, Gruppen-Admins): Hauptknopf „Als Nächstes“, Ergebnis eintragen/korrigieren, Tisch raus/Partie verschieben, Teilnehmer ein-/auschecken/herausnehmen, beenden/absagen. Zuschauer-Ansicht für Fernseher.
- Turnierspiele gelten nach Spielende sofort als bestätigt und zählen für die Elo. Abbrechen/Korrigieren nur über die Leitung. Eingecheckte starten keine freien Spiele; Turniertische sind für Lobbys gesperrt.
- K.-o.-Runde folgt in Stufe 2. Migration `20261213090000_turnier.sql`, Tests `99_test_turnier.sql`, `turnier.test.js`.

## v3.79.0 (12.12.2026) – Zählen pro Person
- Jeder zählt standardmäßig nur seine eigenen Tore am eigenen Handy – auch der, der das Spiel angelegt hat (sobald mindestens zwei mit Konto dabei sind; allein mit Gästen zählt der Host wie bisher alles).
- Der Tor-Knopf trägt den eigenen Namen (+ Position). Gäste des eigenen Teams: kleine Zeile „Gast Max +“ darunter.
- Umschalter oben „Nur ich | Alle zählen“, immer sichtbar (Zählansicht und Alle-zählen-Bildschirm). „Alle zählen“ darf jeder aus der Lobby.
- Wer für alle zählt, sperrt die Einzelknöpfe der anderen (Server: `matches.count_all`, `record_goal` → „X zählt für alle“). Andere sehen gelben Hinweis „X zählt für alle. Dein Knopf ist aus.“ mit „Wieder ich ›“ (mit Rückfrage; beendet den Alle-zählen-Modus für alle).
- Neue RPC `count_mode(p_match, p_all)`; Migration `20261212110000_zaehlen_pro_person.sql`. Die Auswahl „Wie zählst du?“ vor dem Spiel entfällt.
- Tests: `99_test_zaehlen_pro_person.sql`, `zaehlen-pro-person.test.js`.

## v3.78.0 (12.12.2026) – Gruppen-Einladungslink
- Gruppe › „Einladungslink teilen“: Teilen-Menü des Handys (z. B. WhatsApp) mit Text und Link `?group=CODE`; ohne Teilen-Menü wird der Text mit Link kopiert. „Nur den Code kopieren“ bleibt als kleiner Link.
- Wer den Link ohne Konto öffnet, sieht eine Begrüßung „Einladung: <Gruppenname>“ mit „Konto anlegen und beitreten“ / „Ich habe schon ein Konto“ / „Einladung verwerfen“. Danach kommt von selbst die Beitritts-Rückfrage.
- Der Einladungscode wird 48 Stunden auf dem Gerät gemerkt (nicht nur im Tab), damit er die Registrierung übersteht.
- Migration `20261212100000_gruppen_einladung.sql`: `group_invite_info(code)` liefert ohne Anmeldung nur den Gruppennamen (kein Fehler bei falschem Code).
- Grenze: Öffnet jemand den Link in einem anderen Browser als dem, in dem er sich später anmeldet (z. B. WhatsApp-Browser, dann installierte App), geht der Code verloren; dann hilft der Code oder erneut der Link.
- Tests: `gruppen-einladung.test.js`, `99_test_gruppen_einladung.sql`.

## v3.84.0 (18.12.2026) – Kein Bestätigen mehr, Anfechten; Gäste der Gegenseite zählen
- Ein beendetes Spiel zählt sofort (Elo, Bilanz). Das Bestätigen der Gegenseite entfällt; damit hängt auch niemand mehr im Bestätigen-Modus fest, wenn der Host gleich das nächste Spiel startet.
- Stattdessen: Mitspieler können das Ergebnis bis 2 Stunden nach Spielende **anfechten** (mit Hinweis) und die Anfechtung zurückziehen. Angefochtene Spiele zählen nicht, bis sie korrigiert sind. Im Turnier korrigiert die Turnierleitung.
- Korrigieren (`reopen_match`) geht für jeden Mitspieler direkt, ohne Zustimmung, bis 2 Stunden nach Spielende.
- Selbst zählen im Doppel mit Gästen: Hat die Gegenseite nur Gäste, zählt genau ein Spieler (`guest_counter`: Sturm zuerst) deren Tore mit – Knopf „Gast der Gegner“. Der Server prüft das in `record_goal`.
- Migration `20261218200000_anfechten_gaeste.sql` (wertet alle wartenden Spiele sofort). Tests: `99_test_anfechten_gaeste.sql`, bestehende Suiten angepasst.

## v3.85.0 (18.12.2026) – Nur Team zählen, Weiter-Knopf oben
- Team-Handy im Doppel: Umschalter „Nur Team zählen, ohne Schützen“ (gemerkt). Dann gibt es einen TOR-Knopf fürs Team statt eines je Spieler.
- Nach dem Spiel steht „Zum nächsten Spiel“ bzw. „Zurück zur Lobby“ oben und bleibt beim Scrollen sichtbar.

## v3.85.1 (18.12.2026) – Reaktion auf Signal: Höchstwartezeit einstellbar
- Neuer Regler „Signal kommt nach höchstens“ (2–12 s, Standard 4 s). Das Signal kommt zufällig zwischen 1,5 s und diesem Wert, nie später als 12 s.

## v3.86.0 (18.12.2026) – Tisch scannen: erst auf die Bank
- Wer am Tisch in eine bestehende Lobby scannt, sitzt zuerst auf der Bank und wählt Team und Position selbst. Vorher landete er zufällig in einem Team. Wer eine neue Lobby eröffnet, ist wie bisher Host und sitzt.
- Auch der Beitritt per Code setzt auf die Bank (`join_lobby(p_code, p_bank)`, die App sendet `p_bank=true`).
- Migration `20261218230000_tisch_bank.sql` (`table_enter`, `join_lobby`).
