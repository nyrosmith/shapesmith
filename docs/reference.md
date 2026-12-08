# shapesmith – Referenz

Ausführliche Beschreibung aller Bereiche (deutsch, wie die Oberfläche). Überblick und Einstieg: [README](../README.md).

Ein leichtgewichtiges Werkzeug im Browser, mit dem Maker schnell druckfertige **Ausstecher und Stempel**, **Anhänger**, **Schriftzüge, Schilder, Schablonen und Aufsteller** sowie **Flaschendeckel** erstellen – komplett clientseitig.

Die Startseite fragt „Was möchtest du machen?“: oben die Bereiche als Tab-Leiste (Anhänger & Schrift · Ausstecher · Flaschendeckel · Laser; am Handy 2 × 2; der gewählte bleibt gemerkt: `shapesmith.homeArea`), darunter die Vorlagen dieses Bereichs als Karten mit kurzem Untertitel; jede ist sofort druckbereit. **Was gemacht wird, wird beim Anlegen gewählt und bleibt fest** – für etwas anderes zurück zur Startseite über „shapesmith“ oben links.

| Gruppe | Vorlagen | Adresse |
|---|---|---|
| Anhänger | Name-Anhänger, Logo-Anhänger (Editor) · Kachel-Anhänger, Gelenk-Anhänger (Spezialvorlagen) | `#/neu/name`, `#/neu/logo`, `#/spezial/kachel`, `#/spezial/gelenk` |
| Schriftzüge & Schilder | Schriftzug, Schild, Schablone, Aufsteller (Editor) | `#/neu/schriftzug`, `/schild`, `/schablone`, `/aufsteller` |
| Flaschendeckel | Flaschendeckel (Editor mit festem Kreis) | `#/neu/deckel` |
| Ausstecher & Stempel | Aus Bild oder Logo · Monogramm N | `#/ausstecher`, `#/ausstecher/monogramm-n` (öffnet das Beispielbild direkt) |
| Schachteln (Laser) | Offene Schachtel, mit Deckel, mit Scharnier, mit Fächern, Herz-Schachtel, Runde Dose | `#/schachtel/<offen\|deckel\|scharnier\|faecher\|herz\|rund>`, offen: `#/schachtel` |
| Eigenes (im Bereich Anhänger & Schriftzüge) | Leer beginnen | `#/neu/leer`; ein geöffnetes Projekt („Projekt öffnen …“ auf der Startseite): `#/editor` |

Unbekannte Adressen führen zur Startseite. **Einheitlicher Aufbau**: oben eine Leiste (shapesmith · Titel des Teils · Speichern · Einstellungen ⚙), in der Mitte die Zeichenfläche, rechts die Eigenschaften, unten Status und „Herunterladen“; im Editor links die Kacheln zum Hinzufügen. Die Arbeitsfläche (Druckbett) steht in den Einstellungen ⚙.

Alle Bereiche teilen sich Worker (manifold-3d) und 3D-Ansicht; die 3D-Druck-Bereiche dazu Netzprüfung und 3MF/STL-Export, die Schachteln SVG-Export. Anhänger, Schilder, Schriftzüge und Schablonen gibt es zusätzlich als **SVG (Laser)** (`tag.flat`, `partSheet`): Umriss und Löcher geschnitten (rot), alles darauf graviert (schwarz) – Erhabenes und Vertieftes gleich; ohne Platte sind die Buchstaben der Schnitt. Nicht für Aufsteller, Kachel/Gelenk und Flaschendeckel (echtes 3D).

**Serie** (`src/tools/batch.ts`, Link „Serie …“ bei den Downloads im Editor): eine Liste von Namen (eine Zeile je Teil) ersetzt den ersten Text; jedes Teil wird wie das am Bildschirm gebaut (eigene, negative Auftrags-IDs am Worker). Ergebnis: ein 3MF mit allen Teilen in Reihen auf dem Druckbett (`to3mfSets`; mehrteilige Teile wie Flaschendeckel als ein Objekt je Name) und – wenn das Teil gelasert werden kann – die Teile auf den Laserplatten (Größe von der Schachtel-Seite) als SVG/ZIP. Namen mit Warnung werden aufgelistet.

**QR-Code** (Kachel im Editor, `src/core/qr.ts`, Bibliothek `qrcode-generator`): eine Form `shape: 'qr'` mit Inhalt Link/Text oder WLAN (Netzwerk + Passwort → `WIFI:`-Text). Fehlerkorrektur M, UTF-8. Wirkung erhaben, vertieft oder durch (graviert beim Laser). Die Kästchen überlappen um 3 % (diagonal sich berührende Kästchen wären sonst kein Körper). Warnung unter 1 mm Kästchengröße.

**Verbrauch und Kosten** (`src/ui/costs.ts`, Preise in den Einstellungen ⚙, `shapesmith.costs.v1`, Standard 25 €/kg Filament, 3 € je Laserplatte): beim Druck Gramm Filament (Volumen × 1,24 g/cm³, voll gerechnet) und Preis in der Statuszeile; beim Laser Plattenpreis, in den Details Schnittlänge und Ausnutzung der Platten (`sheetStats`). Auch in der Serie.

**Projekte speichern und öffnen** (`src/core/project.ts`, `src/ui/project.ts`): „Speichern“ lädt `<Name>.shapesmith.json` herunter (Dateiname nur ASCII, ä → ae); öffnen über „Projekt öffnen …“ neben der Überschrift der Startseite oder indem man die Datei auf die Seite zieht. Gespeichert wird je nach Bereich der Entwurf des Editors (mit der Vorlage, aus der er stammt), die Spezialvorlage mit ihren Werten oder beim Ausstecher Bild und Einstellungen. **Eigene Bilder und eigene Schriften sind eingebettet** (Bild als Data-URL, Schrift base64), dazu die Bearbeitung jedes verwendeten Bildes – die Datei ist für sich vollständig. Beispiele, Symbole und eingebaute Schriften werden über ihre Kennung referenziert, auf dem Rechner installierte Schriften nur über den Namen. Beim Öffnen werden Bilder und Schriften in die Bibliothek übernommen (dasselbe Bild wird nicht doppelt angelegt; geänderte Kennungen werden im Entwurf nachgezogen). Format-Version 1; fremde, unvollständige (auch ohne `id`) oder neuere Dateien werden mit einer Meldung abgelehnt. Keine Übernahme älterer Formate oder Speicherstände (noch keine Nutzer). Tests: `tests/project.test.ts`.

**An Kramuri senden** (`src/ui/kramuri.ts`, `src/ui/projectId.ts`): In den Einstellungen (⚙ oben rechts) unter „Kramuri“ Adresse und API-Token eintragen (Token in Kramuri unter Einstellungen → Externe Tools), „Verbinden“ prüft beides per `GET /api/v1/ping`. Gespeichert in `shapesmith.kramuri.v1`. Erst dann steht bei den Downloads aller Bereiche „An Kramuri senden“: `POST /api/v1/import` mit 3MF (Schachtel: ein SVG je Platte), Projektdatei, Vorschaubild (`Viewer.snapshot`, 512 px, ohne Raster) und Tags. Die Projekt-ID (`id` in der Projektdatei, `shapesmith.projectIds.v1`) sorgt dafür, dass erneutes Senden dasselbe Design aktualisiert; neue Vorlage, neues Ausstecher-Bild oder neue Schachtel-Vorlage = neue ID. Fehler (nicht erreichbar, Token falsch, Upload-Ordner offline, zu groß) stehen unter dem Knopf. Nicht automatisiert getestet (braucht ein laufendes Kramuri).

## Ausprobieren

- **Ohne Installation:** `dist/index.html` (nach `npm run build`) im Browser öffnen (alles inklusive WASM in einer Datei, funktioniert auch offline).
- **Entwicklung:**
  ```bash
  npm install
  npm run dev        # Dev-Server
  npm test           # Geometrie- und STL-Tests (vitest)
  npm run build      # erzeugt dist/index.html (Single File)
  ```


### Prüfmatrix (Browser)

`npm test` prüft Geometrie und Netze mit festen Text-Rastern. Wie verschiedene Schriften und Namen wirklich aussehen, prüft zusätzlich die Prüfmatrix – im echten Browser, mit denselben Funktionen wie das Werkzeug:

```bash
npx playwright install chromium   # einmalig: Browser für die Prüfung
npm run check:matrix              # alle Schriften × Namen × Varianten (einige Minuten)
npm run check:matrix -- --quick   # 3 Schriften × 2 Namen
npm run check:matrix -- --fonts=pacifico,titan --names=Martin,Li --variants=circle,heart
```

- **Umfang:** die Grundformen des Editors für „Name“ mit allen eingebetteten Schriften, den Namen Martin, Alexander, Li, Jürgen, Zoë und „Ich liebe dich“ (drei Zeilen), jeweils als Kontur, Rechteck (Radius 4 und 30 mm), Oval, Kreis und Herz sowie Kontur + Rahmen, Rechteck + Loch + Rahmen, Oval + Loch und Herz + Loch + Rahmen; Schriftgröße 12 mm (Kreis 50 mm, Herz 55 mm breit, Text eingepasst), Öse bzw. Loch links (feste Formen: oben). Varianten sind kombinierbar (`--variants=circle+hole+frame`).
- **Regeln (Fehler):** gültiges Netz, 1 Körper, keine losen Teile, die Schrift liegt ganz auf der Platte.
- **Hinweise (gelb):** dünne Stellen, wenig Platz in der Form – kein Fehler, aber im Bild anschauen.
- **Ergebnis:** `test-results/matrix/index.html` – pro Schrift eine Tabelle mit Bild jedes Falls, Maßen, Rechenzeit, Fehlern und Hinweisen; dazu `results.json`. Der Befehl endet mit Fehlercode 1, wenn ein Fall eine Regel verletzt.
- **Technik:** `scripts/matrix/run.mjs` startet einen Vite-Server und Chromium (Playwright; ein anderer Browser über `CHROMIUM_PATH`), `scripts/matrix/harness.ts` baut jeden Fall wie das Werkzeug (Text vom Browser gezeichnet, `buildLettering` im Seiten-Thread). Neue Namen, Varianten oder Regeln: oben in `run.mjs` (`NAMES`, `VARIANTS`, `judge`) und in `partFor` der Prüfseite.
## Bedienung: Ausstecher & Stempel

Das Werkzeug startet leer (über „Monogramm N“ auf der Startseite direkt mit diesem Motiv), nur mit der Ablagefläche: Bild hineinziehen, einfügen (Strg+V) oder auswählen; dort stehen auch die Beispiele, die eigenen Bilder und „Text als Motiv“. Erst mit einem Motiv erscheint die Seitenleiste mit Motiv („Anderes Bild …“, „Bearbeiten …“) und Einstellungen. Die Hauptfläche schaltet zwischen „Keks“ (2D-Vorschau, Standard) und „3D“ (druckbare Teile) um; die Legende zeigt nur, was im Ergebnis vorkommt. Die Statusleiste zeigt „Druckbereit“ bzw. Probleme und Warnungen, alles Weitere unter „Details“; die Größenempfehlung steht nur am Größenfeld. Unter „Gestaltung“ stehen nur echte Entscheidungen: Umriss (mit Abstand), Innenkontur, beim Stempel Linien vertieft statt erhaben, beim reinen Ausstecher das Gitter; abweichende Werte sind markiert (↺ setzt einen Wert zurück). Objektart (Standard: Ausstecher + Stempel), Größe und Teigdicke (beim reinen Stempel: Prägetiefe) prüfen, „Herunterladen (3MF)“. Alles andere ist optional.

**Teigdicke (Standard 6 mm):** Die Prägung im Ausstecher drückt etwa ein Drittel tief in den Teig, mindestens 1,5 mm, und lässt immer mindestens 1 mm Teig darunter. Das Stempelrelief beträgt bei „Ausstecher + Stempel“ 40 % der Teigdicke (1,2–3 mm). Beim reinen Stempel spielt die Teigdicke keine Rolle: dort wird die Prägetiefe direkt eingestellt (Standard 2,4 mm, 1–3 mm; Hinweis „passt für Teig ab …“ = Prägetiefe + 1,5 mm). Unter 5 mm Teigdicke empfiehlt das Tool „Ausstecher + Stempel“, weil eine feste Prägung im Ausstecher bei dünnem Teig ungenau wird.

Der Automatik-Modus wertet das Bild aus:

- **Motiv vs. Hintergrund** über den Farbabstand zur Hintergrundfarbe (CIE Lab, Median des Bildrands) mit Schwellwert nach Otsu; der Schwellwert wird so weit gelockert, dass jede deutliche Farbe des Motivs (ΔE ≥ 18 zum Hintergrund) erhalten bleibt – z. B. ein hellgrauer Buchstabe neben dunkelblauer Schrift – funktioniert mit weißem, farbigem und dunklem Hintergrund sowie transparenten PNGs
- **Feine Linien nachziehen** (nur bei kleinen Bildern unter 500 px, die hochgerechnet werden): Haarlinien, die über eine längere Strecke dünner als 1,5 Bildpixel sind und im Kantenglätten auslaufen (z. B. die Nähte eines Balls in einem kleinen Logo), werden weiterverfolgt und auf eine abdruckfähige Breite gebracht (Standard 1,5 mm). Kurze dünne Enden von Spitzen und Buchstabenecken zählen nicht; normale Striche behalten ihre Form.
- **Farbgrenzen** innerhalb des Motivs (z. B. blauer Winkel auf rotem Schild) werden als Kanten erkannt; Verläufe, Schatten und Kantenglättung zählen nicht als Grenze
- **Kleine Bilder** (Logos unter 500 px) werden vor der Auswertung hochgerechnet
- **Innenkontur:** Strichzeichnung (Motiv bedeckt < 50 % der Fläche) → Linien als Prägung; flächiges Motiv mit Aussparungen oder mehreren Farben → Kanten nachzeichnen; reine Silhouette → nur Umriss (ein Stempel prägt dann eine Randlinie). Als Aussparung zählen beim Umriss in Form des Motivs nur echte Löcher im Motiv, nicht die Brücken des Lückenschlusses – ein einfarbiger Buchstabe aus zwei Teilen wie das Neuhofen-N bleibt eine Silhouette
- **Umriss:** Form des Motivs; bei wenigen getrennten Teilen werden Lücken bis 6 mm geschlossen – dabei bleibt nur, was zwei Teile verbindet (Brücke); enge Kerben an einem Teil (z. B. zwischen den Strichen eines Buchstabens) bleiben offen, der Umriss behält die Form des Motivs. Bei vielen Teilen (Logo, Schriftzug) entsteht eine gemeinsame Hülle mit 3 mm Abstand. Alternativ wählbar: Kreis, abgerundetes Rechteck
- **Dünne Linien** unter der Mindest-Wandstärke werden gezielt verbreitert, der Rest bleibt unverändert
- **Lose Innenteile** werden mit Stegen am Rand verbunden: je Teil werden 16 Richtungen geprüft, ein Steg kostet seine Länge plus einen Aufschlag für jede gekreuzte Prägung – Stege laufen daher bevorzugt kurz und zwischen Buchstaben hindurch. Unter „Stege bearbeiten“ (2D-Vorschau) lassen sich Stege zeichnen, verschieben, in der Breite ändern und löschen; noch lose Teile werden rot angezeigt

Was erkannt wurde, steht in der Statusleiste.

**Wenig Einstellungen – bewusst.** Konstruktion (Klinge, Wand, Griffrand, Stempelrücken, Spiel), Backregeln und Bildauswertung sind fest im Code; früher waren es 41 Werte in der Feinabstimmung. Liest die Automatik ein Bild falsch, wird das Bild korrigiert („Bild bearbeiten“: Farben entfernen, invertieren, zuschneiden) oder die Stege im Steg-Editor – nicht an Zahlen gedreht. Druckerdetails (Düse usw.) gehören in den Slicer; das Tool kennt nur die Größe der Arbeitsfläche. Gespeichert werden nur die eigenen Entscheidungen (`shapesmith.params.v5`); ältere, von Hand geänderte Konstruktionswerte werden beim Laden verworfen.

**Klinge und Wand – gleich für jede Größe:** Die Wand ist bis zur Schneide 1,8 mm dick; die Schneide verjüngt sich auf den letzten 3 mm auf 0,45 mm (wie ein Messer: dicker Rücken, kurzer Anschliff). Griffrand 2,5 × 5 mm mit 45°-Fase (1,5 mm) zur Wand, Stempelrücken 4 mm. Die Wand wächst nur nach außen, die Schnittkante innen bleibt exakt – auch feine Motive leiden nicht, und große Ausstecher sind ohne eigene Verstärkung steif genug.

**Arbeitsfläche (Standard 250 × 250 mm, einstellbar in den Einstellungen ⚙, gilt für alle Werkzeuge):** Die Teile werden darauf angeordnet; das Raster in der 3D-Ansicht ist die Arbeitsfläche. Passen Ausstecher und Stempel nicht nebeneinander, werden sie diagonal in gegenüberliegende Ecken gelegt und alle 90°-Drehungen probiert – geprüft wird die tatsächliche Grundfläche, nicht das umschließende Rechteck. Ein runder 120-mm-Satz passt so auf 250 × 250 mm. Passt es trotzdem nicht, erscheint eine Warnung.

**Details und Backen (Standard 3 mm):** Feine Strukturen laufen beim Backen zu. Jedes Prägeteil wird für sich betrachtet – benachbarte Teile wie Buchstaben eines Worts werden nie verschmolzen. Geschlossene Öffnungen unter 3 mm (z. B. das Innere eines kleinen „o“) werden gefüllt, offene Bögen bleiben Linien. Ein Teil, das überwiegend aus solchen Öffnungen besteht, wird entfernt. Punkte zwischen 1,5 und 3 mm werden auf 3 mm vergrößert, kleinere entfernt; vergrößerte Punkte, die zu dritt oder mehr zusammenlaufen (Textur), ebenfalls. Die Vorschau zeigt Gefülltes gelb und Entferntes rot gestrichelt. Die Linienbreite selbst wird nur auf Druckbarkeit (0,8 mm) geprüft.

**Gitter (nur „Ausstecher“):** Auf der Griffseite liegt ein Gitter aus geraden Querstegen (alle 20 mm, 3 mm breit) als Druckfläche und Versteifung; es verbindet die meisten Innenteile, für den Rest kommen einzelne Stege dazu. Im Steg-Editor lassen sich alle Stege einzeln ändern oder löschen.

**Gesamthöhe:** 12 mm, bei dickem Teig Teigdicke + 5 mm (z. B. 15 mm bei 10 mm Teig) – der Teig erreicht nie den Griffrand.

**Empfohlene Mindestgröße:** Die App prüft das Motiv bei Größen von 30 bis 200 mm und empfiehlt die kleinste, bei der (a) höchstens 10 % der Prägung verloren gehen – gewichtet nach Teilgröße, damit jeder Buchstabe zählt; verloren ist ein Teil, das kleiner als 1,5 mm ist, zu einem Viertel näher als 1,5 mm an einem Nachbarteil liegt (Teig läuft zusammen) oder bei Strichzeichnungen eine Innenöffnung unter 3 mm hat – und (b) höchstens 4 % des Kekses schmaler als 6 mm sind (bricht leicht). Darunter erscheint eine Warnung mit „Auf … mm setzen“. Die Schwellen sind Schätzwerte und sollten mit echten Backversuchen nachjustiert werden (Konstanten am Ende von `geometry.ts`).

## Funktionsumfang

| Bereich | Umgesetzt |
|---|---|
| Eingabe | PNG/JPG/WebP/SVG, Drag & Drop, Einfügen aus der Zwischenablage, Text als Motiv, Beispielmotive (Monogramm N, Lebkuchenmann, Herz, Emblem, Emblem mit Schriftzug) |
| Bildaufbereitung | automatisch (Schwellwert, Glättung, Flecken, Lücken, Hülle); Korrekturen über „Bild bearbeiten“ (drehen, zuschneiden, Farben entfernen, invertieren) |
| Objekte | Ausstecher, Stempel, Ausstecher + Stempel (mit Spiel) |
| Innenkontur | Linien aus dem Bild (Strichzeichnung), Kanten nachzeichnen (flächige Bilder), Außenlinie automatisch entfernen |
| Klinge | feste Form: 1,8 mm Wand, 3 mm Anschliff auf 0,45 mm, Griffrand mit Fase; Höhe aus der Teigdicke |
| Prägung | Tiefe aus der Teigdicke, Boden um Linien, automatische oder selbst gezeichnete Stege für lose Innenteile |
| Stempel | Prägetiefe (reiner Stempel direkt, mit Ausstecher aus der Teigdicke), Linien erhaben oder vertieft; immer gespiegelt (wird umgedreht benutzt) |
| Prüfung | Mindest-Wandstärke 0,8 mm mit Markierung, Arbeitsfläche |
| Export | Binäres STL je Teil, 3MF mit allen Teilen (Einheit mm) |

Bewusst **nicht** übernommen (Cookiecad-Spezialfälle oder Premium): Gewindegriffe, Namensschilder/Text an der Wand, Multi-Cutter-Raster, Sandwich-Ausstecher, Cake-Pop-Formen, Texturrollen, Schablonen, Tortenaufsätze, Tiefenkurven (Dome/Chamfer), Skizzen-Editor, Teilen-Link, Bibliothek/Konten, OBJ-Export, Zoll.

## Architektur

```
src/core/          framework-frei, ohne DOM – auch in Node testbar
  trace.ts         Bild → Graustufen → Glättung → Marching Squares (Subpixel-Konturen)
  geometry.ts      Automatik, Konturen → 2D-Operationen (Clipper2) → Extrusion/Booleans (manifold-3d)
  validate.ts      unabhängige Mesh-Prüfung + STL-Parser
  export.ts        STL (binär), 3MF
  params.ts        Parameter und Standardwerte
  project.ts       Projektdatei: Format, Prüfung beim Öffnen, Kennungen nachziehen
  imageEdit.ts     Bild vorbereiten: drehen, zuschneiden, Farben entfernen, invertieren
  lettering.ts     Texte ohne Platte (Punkte, automatisch verbinden, Linie), Bildanalyse für den Druck, Kachel- und Gelenk-Anhänger
  design.ts        Modell des Editors: Elemente mit Wirkung, Grundformen, Aufsteller
  tag.ts           Aufbau im Editor: Platte, Oberschicht, Vertieft, Durch, Schablonen-Stege, Öse, Rahmen, Einpassen, Aufsteller, Prüfungen
src/worker.ts      Web Worker: Berechnung + STL-Prüfung, hält die Bilder und das WASM-Modul
src/tools/         cookie.ts (Ausstecher & Stempel), lettering.ts (Seite des Editors und der Spezialvorlagen),
                   tagEditor.ts (Editor: Zeichenfläche, Kacheln, rechte Seite, Vorlagen)
src/ui/            Einstellungs-Schema, three.js-Vorschau (rendert nur bei Bedarf), Beispielmotive,
                   Bildbibliothek (images.ts), Bildauswahl (imagePicker.ts), Bild-Editor
                   (imageEditor.ts), Testdruck-Dialog (calibration.ts), Projekte (project.ts)
src/main.ts        Kopfleiste, Startseite mit Vorlagen, Routen, Projekte öffnen, Arbeitsfläche
```

Die Berechnung läuft in einem Web Worker; die Oberfläche bleibt dabei bedienbar. Das Bild wird einmal an den Worker übertragen, danach nur noch die Parameter. Ändern sich Einstellungen während einer Berechnung, wird danach genau einmal mit dem neuesten Stand gerechnet. Im Build wird der Worker samt WASM inline eingebettet, deshalb funktioniert die einzelne HTML-Datei auch über `file://`.

**Schräge Schneide:** Die Klinge ist die Minkowski-Summe der Kontur mit einem senkrechten „Bleistift“-Profil (Zylinder mit Klingenstärke, oben ein Kegel bis zur Spitzenbreite). Umgesetzt als Vereinigung konvexer Hüllen dieses Profils an jeweils zwei aufeinanderfolgenden Konturpunkten; danach wird die Öffnung abgezogen. Ergebnis: Innenwand senkrecht, Außenseite oben linear schräg, auch an Ecken und Rundungen korrekt.

**Seitenwand ohne Kanten:** Wand und Schneide entstehen in einem Durchgang (`sweep`): Minkowski-Summe der Kontur mit dem Drehkörper des Profils (Wand in voller Stärke, oben der Anschliff), umgesetzt als Vereinigung konvexer Hüllen an benachbarten Konturpunkten; ebenso die Fase am Griffrand. Gedruckt wird mit dem Griffrand unten, die Wand wird nach oben nur dünner – kein Überhang.

Geometrie-Pipeline: Konturen werden in Pixeln erzeugt, auf die Zielgröße in mm skaliert und dann ausschließlich über `CrossSection`-Operationen (Offset, Union, Intersect) und `Manifold`-Booleans aufgebaut. Der Außenkörper des Ausstechers entsteht als Vereinigung gefüllter Offsets; die Öffnung wird einmal abgezogen, damit alle Teile eine gemeinsame Innenwand haben.

## Wie gültige STL-Dateien sichergestellt werden

1. **Konstruktiv:** Alle 3D-Körper entstehen über manifold-3d, das per Design geschlossene 2-Mannigfaltigkeiten liefert.
2. **Saubere 2D-Daten:** Clipper2 entfernt Selbstüberschneidungen; `simplify` beseitigt Mini-Segmente.
3. **Nachbearbeitung:** Booleans auf koplanaren Flächen können getrennte Vertices an identischer Position hinterlassen. Diese werden verschweißt, kollabierte Dreiecke entfernt und das Ergebnis erneut in manifold-3d importiert – der Import schlägt fehl, wenn das Netz nicht mehr mannigfaltig ist. Danach wird erneut vereinfacht; das wiederholt sich, bis weder Duplikate noch Dreiecke ohne Fläche übrig sind.
4. **Prüfung der Exportdatei:** Nach jeder Berechnung wird das STL tatsächlich erzeugt, wieder eingelesen (Vertices exakt über float32 verschweißt) und geprüft: jede Kante genau zweimal in entgegengesetzter Richtung, keine degenerierten Dreiecke, positives Volumen, erwartete Anzahl Körper. Das Ergebnis steht unten in der Statusleiste.
5. **Druckbarkeit:** Innenlinien unter der Mindest-Wandstärke werden per morphologischem Öffnen gefunden und rot markiert. Lose Teile werden mit Stegen verbunden oder gemeldet.
6. **Wappen-Testreihe:** `scripts/make_crests.py` erzeugt eigene Test-Wappen mit typischen Merkmalen von Vereinslogos (Rundabzeichen mit Ringschrift, gestreiftes Schild, mehrfarbig, Monogramm transparent, hell auf dunkel, dünne Linien, Verlauf mit Schatten, 96 px, JPEG-Artefakte). `tests/crests.test.ts` verlangt für jedes im Automatik-Modus ein gültiges Ergebnis aus einem Körper ohne Warnungen.
7. **Tests:** `tests/core.test.ts` prüft feste Fälle (inkl. Automatik und Schneidenprofil) und 24 zufällig erzeugte Motive über alle Objekttypen. Umfang und Startwert sind einstellbar, z. B. `SEED=7 FUZZ=150 npm test`; zuletzt liefen 270 Zufallsmotive fehlerfrei. Die erzeugten Dateien wurden zusätzlich mit trimesh gegengeprüft (wasserdicht, konsistente Orientierung).

## Bekannte Grenzen

- Eine Berechnung dauert je nach Motiv 0,5–3 s (die schräge Schneide ist der teuerste Schritt).
- Für Fotos ist die Vektorisierung über einen Schwellwert begrenzt – klare Strichzeichnungen oder Silhouetten funktionieren am besten.

## Kalibrierung

Grenzwerte wie kleinstes Detail oder dünnste Linie sind Annahmen. Zwei Teststücke messen, was mit dem eigenen Drucker bzw. Teig wirklich geht. Sie sind in die Seite eingebaut (zusammen ca. 240 KB) und in den Werkzeugen unter **„Testdruck …“** (unten in der Seitenleiste) zu finden: ein Dialog mit beschrifteter Ansicht (Klick vergrößert), Erklärung und Download (3MF) – im Ausstecher der Kalibrierstempel, bei Anhänger und Text der Linientest.

**Kalibrierstempel** (Ausstecher & Stempel) – Grenzwerte `minDetail` 3 mm, Mindestabstand 1,5 mm:
- Inhalt (Ansicht im Teig, Werte steigen von der abgeschnittenen Ecke weg): Linien 0,6–3 mm, Spalten 0,6–3 mm, Löcher Ø 1–4 mm, Punkte Ø 1–4 mm, Schriftprobe „SHAPESMITH“ mit 4 und 6 mm Höhe (Ubuntu Medium)
- Größe 75 × 76,5 mm, Platte 3 mm, Relief 2,4 mm (wie der Stempel für 6 mm Teig), gespiegelt

**Linientest** (Anhänger & Text) – Grenzwerte `minLine` 0,5 mm und `minWall` 0,8 mm:
- Aufbau wie ein Anhänger: Platte 2 mm, Linien 1,5 mm erhaben, Öse Ø 6 mm (prüft auch, ob der Schlüsselring passt), 80 × 44 mm
- Spalten 0,3 / 0,4 / 0,5 / 0,6 / 0,7 / 0,8 / 1,0 mm, beschriftet: erhabene Linien, Spalten zwischen zwei erhabenen Balken, freie Stege in voller Höhe über Fenstern in der Platte (wie ein Haarstrich zwischen zwei Buchstaben ohne Unterlage)

**Zwei Grenzen bei Anhänger und Text:** Erhabene Linien auf einer Platte (Logo-Details, Schrift auf der Konturplatte) tragen nichts, sie müssen nur gedruckt werden – markiert erst unter `minLine` 0,5 mm (eine Bahn einer 0,4-mm-Düse). Ohne Platte hält die Schrift das Teil zusammen – dort gilt `minWall` 0,8 mm (zwei Bahnen). Die 0,8 mm stammen ursprünglich aus dem Ausstecher (Klinge und Prägestege müssen Druck aushalten). Nach dem Linientest werden beide Werte durch gemessene ersetzt.

**Erzeugen:** `npm run calibration` (`scripts/calibration/build.sh`) baut beide Teile mit Netzprüfung, rendert die Ansichten (die des Linientests aus dem fertigen Netz) und legt 3MF und Bilder nach `src/assets/calibration`. Layouts: `layout.py` (Stempel, braucht Ubuntu Medium, nur bei Layoutänderungen; `layout.json` liegt bei) und `linetest.py` (Beschriftung in Montserrat ExtraBold aus `src/assets/fonts`).

## Farben der Vorschau

Die Oberfläche ist neutral grau (dunkle Kopfleiste), warme Töne hat nur das Material (Teig, Holz) – eine Akzentfarbe (Orange) nur für Bedienelemente. Eine Farbe pro Bedeutung, Orange ist den Bedienelementen vorbehalten: Schnittkante blau (Linie), Innenkontur dunkelbraun (Fläche), Steg grün, gefüllt violett schraffiert, Problem (zu dünn / lose / entfernt) rot mit dunklem Rand. In der 3D-Ansicht ist der Ausstecher blau, der Stempel karamell. Im dunklen Modus gleiche Farbtöne, heller abgestuft.

## Editor: Anhänger, Schriftzüge, Schilder, Schablonen, Aufsteller

Ein Editor für alles außer dem Ausstecher und den Spezialvorlagen (`src/core/design.ts` Modell, `src/core/tag.ts` Aufbau, `src/tools/tagEditor.ts` Oberfläche, Seite `#lt-app` in `src/tools/lettering.ts`).

### Modell

Ein Teil hat **höchstens zwei Schichten**: die **Grundplatte** und die **Oberschicht** darüber. Jedes Element hat genau **eine Wirkung**:

| Wirkung | Bedeutung | Standard für |
|---|---|---|
| Platte | gehört zur Grundplatte (gleiche Wirkungen verschmelzen) | gezeichnete Formen außerhalb einer Platte |
| Erhaben | steht auf der Platte | Text, Bild neben anderem, Formen ganz auf einer Platte |
| Vertieft | in die Platte eingesenkt, so tief wie „Erhaben“ hoch ist, aber mindestens 1 mm Boden | – |
| Durch | geht durch alles (Schablone, Durchbruch) | Loch |
| Logo-Platte (nur Bild) | Umriss wird Platte, Linien erhaben | ein Bild allein (Logo-Anhänger) |

- Es gibt **keine Bool-Knöpfe**: Abziehen ist „Vertieft“ oder „Durch“, Verschweißen passiert von selbst.
- **Ohne Platte** ist die Oberschicht das ganze Teil (Schriftzug). Text hält dann selbst zusammen – Eigenschaft **Verbinden** am Text (siehe unten); „Vertieft“ und „Durch“ gibt es dort nicht.
- **Loch**: Wirkung „Durch“ mit **Tiefe** *durch alles* oder *nur Oberschicht* (öffnet nur das Erhabene, die Platte bleibt; wo nichts erhaben ist, kommt ein Hinweis).
- **Öse**: flach auf Plattenhöhe, setzt sich an die nächste Plattenkante; **nur mit Platte** (ohne Platte verschmilzt sie im Druck mit dem ersten Buchstaben) – die Kachel ist dann ausgegraut, mit Begründung.
- **Schablone**: Inseln der Platte (Innenteil von A, O, e) bekommen **Stege** – ein gerader Balken waagrecht oder senkrecht aus der Mitte der Insel, je nachdem, welcher die Platte am kürzesten erreicht; Breite 12 % der Schriftgröße, mindestens 1,5 × Mindestwandstärke (`stencilBridges`). Ohne Erhabenes ist die Platte so dick wie das ganze Teil.
- **Dicken**: Gesamtdicke und „Erhaben“ (Höhe der Oberschicht, Standard 1,5 mm) rechts beim Teil.

### Ausrichtung: liegend oder Aufsteller

Beim Anlegen gewählt (die Bedeutung der Platte ändert sich):

- **Liegend**: die Zeichenfläche ist die Draufsicht.
- **Aufsteller** (Vorlage „Aufsteller“): die Zeichenfläche ist die Vorderansicht; der Entwurf wird aufgestellt (Vorderseite = Oberseite des liegenden Teils), **senkrecht oder schräg** (45–85°, rechts beim Teil, jederzeit wechselbar) und steht auf einem **Fuß** (3 mm hoch, 4 mm Rand um die Grundfläche, runde Ecken). Er steht auf der Grundlinie des untersten Texts (bzw. der Unterkante) und sinkt so weit ein, dass auch runde Unterkanten und die Vorderkante bei Neigung fest im Fuß sitzen; was unter den Tisch reicht (Unterlängen), wird abgeschnitten. Gedruckt in einem Stück, so wie er steht. Der Fuß hält die Buchstaben zusammen – sie werden nicht verbunden, nur i- und Umlautpunkte sitzen auf ihrem Buchstaben. Die Zeichenfläche zeigt den Fuß als Band; die Maße schließen ihn ein.
- Die alte Variante „flach gedruckt mit Standsteg oder Standfläche“ (und „einzelnes Zeichen“) ist entfallen.

### Text ohne Platte: Verbinden

| Verbinden | Wirkung | Schriften |
|---|---|---|
| *Automatisch* | nur die Schrift; was nicht von selbst zusammenhängt, wird verbunden | nur verbundene Schreibschrift (Pacifico, Leckerli One, Norican, Dancing Script, Cookie) – sonst ausgegraut |
| *Auf Linie* | eine schmale Linie auf der Grundlinie hält alles: mindestens 2 mm bzw. 6 % der Höhe über der Grundlinie breit, ragt 0,8 mm (bzw. 3 %) in die Buchstaben, runde Enden; Teile, die sie nicht berühren, bekommen einen Verbindungsstrich | jede Schrift, auch mehrere Wörter |

Neuer Text ohne Platte bekommt *Automatisch* bei Schreibschrift, sonst *Auf Linie*; wählt man eine Schrift, die nicht von selbst zusammenhängt, springt er auf *Auf Linie*.

- **Punkte** (`lowerDots`): i-, j- und Umlautpunkte rücken zum nächsten Punkt *eines Buchstabens* darunter (nicht zum anderen Umlautpunkt), bis sie ihn um ein Viertel ihrer Höhe überlappen – bei schrägen Schriften also schräg.
- **Automatisch verbinden** (`joinLetters`): von links nach rechts (nach der Mitte jedes Teils – ein j greift mit seinem Bogen nach links) rückt alles nach einer Lücke nach links, bis die Verbindung mindestens 1,5 × Mindestwandstärke bzw. 4 % der Höhe breit ist, höchstens 30 % der Höhe – so rutscht ein „a“ unter den Balken eines „T“. Erst in 0,5-mm-Schritten, dann fein; verglichen wird nur mit dem, was in der Nähe liegt. Berührt es nur oder reicht das nicht, kommt ein kurzer Verbindungsstrich zwischen die nächsten Punkte (bis 12 % der Höhe). Ein Teil ohne Kontakt in Reichweite bleibt, wo es ist. Die so viele breitesten Lücken, wie der Text Leerzeichen hat, bleiben offen – mehrere Wörter brauchen *Auf Linie*, die Meldung sagt das.
- **Bekannt:** „ij“ zeichnet der Browser bei einigen Schriften als Ligatur „ĳ“.
- **Test:** `tests/texte.test.ts` – je Schreibschrift jedes Paar benachbarter Kleinbuchstaben (ab … yz), „äöüßij“ und jeder Großbuchstabe mit „a“ (A … Ü), automatisch und auf Linie: ein Körper, keine losen Teile, gültiges Netz (550 Fälle, etwa eine halbe Minute). Raster: `node scripts/texte/make-fixtures.mjs` (Chromium wie im Werkzeug). Zum Anschauen legt der Test `test-results/texte-none.svg` und `texte-line.svg` ab (`SHEET_SCALE=3` für größere Bilder).

### Vorlagen

| Vorlage | Entwurf |
|---|---|
| Name-Anhänger | Kontur als Platte, Name (Pacifico) erhaben, Öse links; 3,5 mm |
| Logo-Anhänger | Bild (Herz) als Logo-Platte, Öse oben; 3,5 mm |
| Schriftzug | Name (Pacifico) ohne Platte, automatisch verbunden; 4 mm |
| Schild | Rechteck, das mit dem Inhalt wächst (Rand 6 mm), Schrift (Titan One) erhaben, Rahmen, je ein Loch Ø 4 links und rechts; 3 mm |
| Schablone | Rechteck (Rand 8 mm), Text (Montserrat) durch, Stege; 1,5 mm |
| Aufsteller | Text (Titan One), senkrecht auf Fuß; 8 mm tief |
| Leer beginnen | leere Fläche, liegend |

Eine Vorlage ist ein fertiger Entwurf (`EDITOR_TEMPLATES` in `tagEditor.ts`); beim Öffnen ist der Text gewählt und das Textfeld aktiv – tippen, herunterladen. Der Titel des Teils (Anhänger, Schriftzug, Schild, Schablone, Aufsteller) steht oben in der Leiste, bei „← …“ rechts und im Dateinamen.

### Oberfläche

- **Links – Hinzufügen:** Kacheln Text, Kreis, Rechteck, Vieleck, Stern, Herz, Loch, Öse, Symbol …, Bild …; Kachel wählen, dann auf der Fläche klicken (Standardgröße: Rechteck 20 × 12, Kreis Ø 12, Vieleck und Stern 12, Herz 12 × 10,5 mm, Loch mit dem eingestellten Durchmesser) oder aufziehen (Umschalt: gleich breit wie hoch, Alt: von der Mitte aus). Danach ist wieder die Auswahl aktiv. Darunter die Liste „Elemente“ mit der Wirkung jedes Elements (wählt auch verdeckte Elemente; Gruppen als eigene Zeile).
- **Werkzeugleiste:** Rückgängig/Wiederholen, Gruppieren/Gruppierung aufheben, **Ausrichten** (Menü: links, mittig, rechts, oben, mittig, unten, waagrecht/senkrecht verteilen), Mittig (auf die Platte), Löschen, Ansicht einpassen. Knöpfe ohne Wirkung sind ausgegraut. Unter 1240 px nur Symbole.
- **Rechts – immer genau eine Sache:**
  - nichts gewählt → **das Teil**: Platte (keine, Kontur, Rechteck, Oval, Kreis, Herz, Stern, Kleeblatt, Blume, Krone, Haus, Tanne, Unendlich, „eigene Form“) bzw. beim Aufsteller Stellung und Winkel; Breite × Höhe des fertigen Teils (eintippen skaliert alles; Rand, Loch und Öse bleiben in mm gleich, nachkorrigiert bis auf 0,05 mm); Dicke bzw. Tiefe; Erhaben; Rahmen.
  - etwas gewählt → **das Element** mit „← Titel“ zurück: Text und Schrift, **Wirkung** (Knöpfe mit kurzer Erklärung darunter), Verbinden (Text ohne Platte), **Größe** B × H mit Schloss (zu, wenn Text, Bilder oder schräge Formen dabei sind) und Drehung – bei mehreren Elementen für alle gemeinsam –, dazu was zur Art gehört (Zeilen, Abstand, Einpassen, Symbol, Eckradius, Ecken/Zacken, „Wächst mit dem Inhalt“ mit Rand, Lochdurchmesser und Position).
- **Platte „keine“** entfernt die Plattenformen und die Öse (Rückgängig holt sie zurück); Logos werden erhaben.
- **Zeichenfläche:** Raster immer an, das fertige Teil bemaßt wie auf einer Zeichnung, unter der Auswahl ihre Größe; Erhabenes dunkel, Vertieftes halb, „Durch“ als gestrichelter Umriss (die Platte zeigt die Öffnung).

Es gibt keinen Einfach/Profi-Umschalter, keine Zahlenleiste, keine Lineale und kein Messwerkzeug.

**Bedienung:** Klicken wählt (eine Gruppe als Ganzes; Umschalt/Strg+Klick mehrere, Rahmen aufziehen wählt alles darin – Gruppen nur, wenn sie ganz im Rahmen liegen), Doppelklick wählt ein einzelnes Element in einer Gruppe bzw. springt bei Text ins Textfeld, Rechtsklick öffnet das Kontextmenü (Verdoppeln, Löschen, Gruppieren, Gruppierung aufheben, Ausrichten, Alles auswählen). Ziehen verschiebt (Umschalt: nur waagrecht/senkrecht, Alt: ohne Einrasten); Kanten und Mitten rasten an Platte und anderen Elementen ein, sonst am Raster. Pfeiltasten 1 mm (Umschalt 0,1 mm), Entf, Strg+D, Strg+A, Strg+G, Strg+U, Strg+Z/Y, Esc; Mausrad zoomt, Leertaste oder mittlere Maustaste + Ziehen verschiebt die Ansicht. Mit gedrückter Alt-Taste erscheinen die Abstände der Auswahl zu den Rändern des Teils bzw. zum Element unter der Maus.

**Rahmen der Auswahl:** ein einzelnes Element hat seinen eigenen, mitgedrehten Rahmen, mehrere oder eine Gruppe einen gemeinsamen. Eckgriffe skalieren proportional, Seitengriffe dehnen (nur gerade stehende Formen), der runde Griff dreht (rastet bei 0/90/180°, Umschalt: 15°-Schritte). Loch und Öse ändern beim Skalieren nur ihre Lage. Reine Funktionen `scaleObjects`, `rotateObjects`, `canStretch` in `design.ts`, getestet in `tests/design.test.ts`.

**Kopplungen**, solange man nichts von Hand ändert: Formen mit „wächst mit dem Inhalt“ umschließen Text, Bilder und Löcher mit ihrem Rand (Rechteck gleichmäßig, Oval durch die Ecken × √2, Vieleck/Stern/Symbol in ihren Proportionen); Text mit „In die Form einpassen“ wird so groß wie möglich in eine feste Form gesetzt (`fitInPlate`); Loch und Öse mit Seite sitzen mittig neben dem Inhalt bzw. an der freien Stelle einer festen Form.

**Prüfung** (zusätzlich zu Netz und Körpern): Erhabenes über die Platte hinaus, ein Loch in der Schrift, dünne Stellen der Schrift (auf der Platte unter 0,5 mm, ohne Platte unter der Mindestwandstärke 0,8 mm, jeweils mit der Größe, ab der es passt), feine Linien im Bild, Platte schmäler als 1,2 mm *wo sie bricht*, lose Teile (ohne Platte mit dem Hinweis auf „Auf Linie“), Öse ohne Platte, „Vertieft“/„Durch“ ohne Platte, „nur Oberschicht“ ohne Erhabenes darunter, größer als die Arbeitsfläche.

**Technik:** Der Browser zeichnet den Text auf ein Canvas (480 px Schriftgröße) – Shaping, Kerning und die Verbindungen von Schreibschriften kommen von seiner Text-Engine. Die Kontur wird wie Bilder im Ausstecher nachgezogen (Marching Squares, subpixelgenau) und erst danach skaliert.

**Schriften:** neun eingebettete freie Schriften (SIL OFL bzw. Apache 2.0, `src/assets/fonts/LICENSE.md`): Pacifico, Leckerli One, Norican, Dancing Script, Cookie (Schreibschrift, verbunden), Montserrat, Titan One, Luckiest Guy, Playfair Display. Dazu die installierten Schriften (Chromium, „Installierte Schriften anzeigen“) und eigene Schriftdateien (TTF/OTF/WOFF/WOFF2, im Browser gespeichert, in Projektdateien eingebettet).

**Verworfen:** „jede Zeile so breit wie die Form an ihrer Höhe“ beim Einpassen; Hufeisen, Anker, Musiknote, Mond, Schneeflocke, Pfote und Fußball als Grundform; Bool-Knöpfe (durch die Wirkungen ersetzt); Einfach/Profi.

**Tests:** `tests/cap.test.ts` (Flaschendeckel), `tests/tag.test.ts` (Platten, Wirkungen, Schablone, Loch nur Oberschicht, Öse, Einpassen, Rahmen, Aufsteller, Prüfungen), `tests/texte.test.ts` (Text ohne Platte, alle Buchstaben), `tests/lettering.test.ts` (Bilder), mit Text-Rastern aus Chromium (`tests/fixtures/lettering`, `tests/fixtures/texte`); `tests/flex.test.ts` für die Spezialvorlagen.

### Bilder im Editor

Ein Bild nutzt die Bildauswertung des Ausstechers (`printMotif` → `analyzeMotif`: Farberkennung, Umriss), aber nichts von dem, was ein Keks braucht: keine Backregeln, kein Verstärken dünner Linien, kein Nachzeichnen von Kanten und kein Entfernen der Außenlinie. Erhaben steht immer die Farbe selbst – ein Symbol mit Löchern (Hufeisen, Anker) behält seine Löcher, ein flächiges Logo seine Flächen. Das Bild wird einmal bei 100 mm ausgewertet und danach nur skaliert – kleiner ist dasselbe Bild in klein. Linien, die dabei zu dünn zum Drucken werden (mehr als 3 % der Linienfläche schmaler als die Grenze), werden rot markiert, mit der Bildhöhe, ab der alles passt. Kleine erhabene Reste der Außenlinie am Rand (z. B. am Hals des Lebkuchenmanns) werden entfernt – Kriterium relativ zur Motivgröße (Randstreifen 2,5 %, Fläche unter 0,25 % des Umrisses). Wirkung *Logo-Platte*: der Umriss wird Platte, die Linien erhaben; *Erhaben*, *Vertieft*, *Durch*: die Farbe des Motivs. Der Worker bekommt jedes Bild (in seiner aktuellen Bearbeitung) nur einmal. Tests: `tests/lettering.test.ts`.

## Flaschendeckel

Insektenschutz zum Aufklippen auf Bierflaschen: Klippring, Gelenk und Deckel in einem Stück gedruckt (print in place). Der Körper wird aus Parametern gebaut (`src/core/capBody.ts`, `CAP_BODY`; nur im Worker, einmal je Sitzung): Deckel mit Rille für den Flaschenrand, Zentrierzapfen und Schnappwulst; C-förmiger Klippring um den Hals (innen Ø 24,8 mm); Steg mit je zwei Zapfen (r 1,8 mm, 0,22 mm Spiel) in den Gabeln von Deckel und Ring. Bettseite z = 0, Deckelmitte bei 0,0, Gelenk Richtung +y. Die Passmaße prüft `tests/cap.test.ts`; ein Testdruck steht noch aus.

Der Editor läuft mit `design.cap = { d }`: die Fläche ist ein fester **Kreis Ø 30 mm** (die flache Außenseite des Deckels hat ~32,5 mm). Text, Bilder (ihre Linien bzw. Farbe) und Formen sind der Inhalt; „Einpassen“ passt in den Kreis. Was über den Kreis ragt, wird abgeschnitten und rot markiert. Am Deckel selbst gibt es nichts einzustellen; Löcher und Ösen gibt es nicht. Jedes Element hat stattdessen die **Wirkung**:

| Wirkung | Aufbau |
|---|---|
| *Bündig* (Standard) | 0,4 mm (2 Schichten) in den Deckel eingesenkt, die Fläche bleibt glatt |
| *Erhaben* | dazu liegt ein Graben von 1,5 mm rund um das Element 0,4 mm tiefer: das Element steht hervor (beim Druck überbrückt der Drucker den Graben) |

Der Deckel wird mit der Außenseite nach unten gedruckt; der Inhalt wird dafür gespiegelt, sodass er von außen richtig herum liest (oben = zum Gelenk). Der Deckel ist an der dünnsten Stelle (Rille innen) 1,5 mm stark.

Ergebnis sind **zwei Teile**, „Deckel“ und „Logo“, in gemeinsamer Lage. Die 3MF enthält **ein Objekt aus zwei Teilen** (`to3mf(parts, assembly)`, `<components>`): im Slicer (Bambu Studio, OrcaSlicer, PrusaSlicer) jedem Teil seine Farbe zuweisen; dieselbe Farbe für beide geht auch. Zusätzlich je Teil eine STL. Die 3D-Ansicht zeigt den Deckel umgedreht (Außenseite oben) in zwei Farben. Tests: `tests/cap.test.ts`.

## Spezialvorlagen

### Gelenk-Anhänger

Name aus dicken Blockbuchstaben, jeder Buchstabe ein eigenes Glied, in einem Stück ohne Stützen gedruckt – nach dem Vorbild der bekannten „Articulated Name Keychains“ (Maße aus einer solchen 3MF nachgemessen). Einstellbar sind nur Text (wird in Großbuchstaben umgewandelt), Höhe (10–30 mm) und die Öse; Schrift (Luckiest Guy) und alles andere sind fest und wachsen mit der Höhe (`FLEX` in `src/core/lettering.ts`, Maße für 14 mm Höhe):

- Buchstaben 10 mm dick, liegend, 0,8 mm Abstand an der engsten Stelle (dichter dürfen sie beim Drucken nicht stehen; ein Paar darf höchstens ¼ der Höhe ineinanderrücken).
- Zwischen zwei Buchstaben ein Scharnier, Achse quer zur Schrift (der Name rollt sich nach oben und unten), 4 mm über dem Bett, mittig auf Buchstabenhöhe: Der rechte Buchstabe trägt eine Walze (Radius 4 mm, 2 mm breit) mit Loch, und über seine ganze Höhe eine Rille um die Achse; der linke reicht mit einem Block bis zur Achse, endet dort in 45°-Nasen und hält einen Tropfen-Stift (Radius 1,05 mm, Spitze oben) durch das Loch. Um die Walze ist der linke Buchstabe freigeschnitten (1 mm Spiel, 0,75 mm seitlich). Das Spiel ist bewusst groß – die Glieder sollen auch etwas kippen.
- Die Gelenke enden 2 mm unter der Oberseite: von oben sieht man nur die Buchstaben. Die Vorschau zeigt sie hell.
- Die Öse ist eine Walze mit Loch (Ø 4,2 mm) links am ersten Buchstaben.
- Ä, Ö, Ü: die Punkte hält eine verdeckte Brücke unter der Oberseite.

Tests: `tests/flex.test.ts` mit Buchstaben-Rastern (`tests/fixtures/flex`) – ein Körper pro Buchstabe, gültige Netze, Gelenke unter der Oberseite.

### Kachel-Anhänger

Wie der Schlüsselanhänger auf Platte, aber jeder Buchstabe auf einer eigenen Platte – dadurch beweglich. Alle Platten sind gleich große abgerundete Rechtecke (mindestens quadratisch, so breit wie der breiteste Buchstabe plus Rand; Rand 12 % der Höhe, mind. 1,8 mm; Eckradius 18 %), die Buchstaben stehen mittig auf gemeinsamer Grundlinie 1,5 mm erhaben. Einstellbar: Text (Groß- und Kleinbuchstaben), Schrift (nur die, die als Einzelbuchstaben auf einer Platte gut wirken: Luckiest Guy, Montserrat, Titan One, Playfair Display), Höhe der Platten (14–40 mm), Öse links mit Lochdurchmesser (wie beim Schlüsselanhänger, mit Radien angebunden).

Die Gelenke sind dasselbe Scharnier wie beim Gelenk-Anhänger (Walze mit Loch auf der rechten Platte, 45°-Nasen und Tropfen-Stift an der linken), verkleinert, damit es in der Platte unter einer geschlossenen Deckschicht liegt: Platte 5,5 mm, Achse 2,1 mm über dem Bett, Walze r 2,1 mm, Stift r 0,85 mm mit 0,45 mm Spiel, Freischnitt um die Walze 0,5 mm, darüber mindestens 0,8 mm Deckschicht; 1 mm Abstand zwischen den Platten. Von oben sieht man nur glatte Platten (`TILES` in `src/core/lettering.ts`). Tests: `tests/flex.test.ts` („letter tiles“).

## Monogramm N

Ein eigenes Beispielbild (`src/ui/assets/monogram-n.svg`) aus zwei Teilen: links Stamm und Diagonale, rechts der zweite Stamm, mit einer schmalen Lücke am Fuß. Es prüft, dass der Umriss die Lücke überbrückt (ein Keks), die Kerbe zwischen Stamm und Diagonale aber offen bleibt. Test: `tests/logo.test.ts` („monogram N“, Fixture `tests/fixtures/monogram/n-1200.png` = das SVG so gerendert wie im Werkzeug).

## Bildbibliothek und „Bild bearbeiten“

Jedes Werkzeug hat **seine eigene Bildbibliothek** – Bilder und Bearbeitungen werden nicht zwischen den Werkzeugen geteilt (`setImageScope` in `src/ui/images.ts`; das Werkzeug auf dem Bildschirm setzt den Bereich). Die Auswahl (`src/ui/imagePicker.ts`) zeigt:

- **Ausstecher:** Beispiele (Monogramm N, Emblem, Emblem mit Schriftzug, Lebkuchenmann, Herz mit Punkt) und eigene Bilder
- **Editor und Spezialvorlagen:** Symbole (zuerst, als kompaktes Raster), Monogramm N, Emblem-Beispiele und eigene Bilder

Die Symbole sind eigene, einfache Zeichnungen (SVG in `src/ui/assets/symbols`, schwarz auf weiß): Herz, Stern, Kleeblatt, Hufeisen, Unendlich, Blume, Pfote, Krone, Haus, Anker, Musiknote, Fußball, Mond, Tanne, Schneeflocke. Alles, was man lädt, einfügt, hineinzieht oder als Text-Motiv erzeugt, landet in „Eigene Bilder“ dieses Werkzeugs (im Browser gespeichert, IndexedDB; mit × entfernbar).

**Bild bearbeiten** (Ausstecher: „Bearbeiten …“ neben dem Bild; Editor: „Bild bearbeiten …“ beim gewählten Bild) öffnet einen Editor über der Vorschau:

- **Drehen** in 90°-Schritten und fein per Winkel (±45°, z. B. für schief fotografierte Logos); die neuen Ecken bekommen die Hintergrundfarbe.
- **Zuschneiden**: im Bild ziehen, an den Griffen anpassen, Rahmen verschieben; „Zuschnitt aufheben“.
- **Farben entfernen**: die erkannten Farben stehen unten als Chips; Klick auf einen Chip oder ins Bild entfernt die Farbe bzw. holt sie zurück (Entferntes wird kariert gezeigt). Eine Farbe, die nicht erkannt wurde, wird beim Klick ins Bild ergänzt. Der Hintergrund bleibt immer; mindestens eine Farbe muss bleiben. Kanten bleiben glatt: jedes Pixel gilt als Mischung zweier Farben, nur der entfernte Anteil wird durch den Hintergrund ersetzt.
- **Invertieren**.

Die Bearbeitung ist nicht-destruktiv: das Original bleibt, gespeichert wird nur die Beschreibung (`localStorage` `shapesmith.imageEdits.v2`, pro Werkzeug). Nach „Übernehmen“ wird sofort neu gerechnet; bearbeitete Bilder sind in der Auswahl markiert. „Alles zurücksetzen“ stellt das Original wieder her. Reihenfolge: drehen → zuschneiden → Farben → invertieren (`src/core/imageEdit.ts`, reine Funktionen, getestet in `tests/imageEdit.test.ts`).

## Schachteln, Kuverts, Kartenhalter (Laser)

Schachteln zum Lasern aus Plattenmaterial (`src/core/box.ts` Konstruktion, `src/tools/box.ts` Seite `#box-app`). Vorbilder: makercase, boxes.py, gravolab – übernommen nur, was ein Einsteiger braucht: Form, Maße, Material, Deckel, Fächer – und jedes Teil im Editor gestalten. Alles Konstruktive ist fest (Konstanten `BOX`).

- **Eckig:** fünf Platten mit Fingerzinken (ungerade Anzahl, etwa 3 × Materialdicke breit, 8–20 mm). Jede Verbindung ist ein Prisma t × t entlang der Kante, abwechselnd aufgeteilt; die unteren Eckwürfel gehören Vorder- und Rückwand. Getestet: die Platten füllen die Wände exakt – keine Überschneidung, keine Lücke (`tests/box.test.ts`).
- **Rund, Herz:** Boden mit Schlitzen, die Wand ist ein Streifen mit Biegeschnitten (Living Hinge: Schnittreihen 0,6 × t Abstand, Stege ≥ 2 mm, versetzt) und Laschen in die Schlitze; die Länge ist die der Wandmitte. Die Naht liegt an der geradesten Stelle (verleimen). Engste Biegung `minBend` = max(6 mm, 2,5 × t); das Herz ist aus Kreisen gebaut, Spitze und Kerbe mit diesem Radius gerundet. Nur Holz bis 4 mm.
- **Stülpdeckel:** dieselbe Konstruktion, umgedreht, 0,5 mm Spiel je Seite; „Deckelrand“ = wie weit er übergreift.
- **Scharnier** (nur eckig, `hingeGeometry`): der Deckel liegt bündig zwischen den Seitenwänden und dreht auf zwei Zapfen t × t, die zum Deckel gehören, in runden Löchern (Ø t·√2 + 0,3) der Seitenwände. Um das Loch bekommt jede Seitenwand oben hinten eine runde Nase; die Achse sitzt so weit innen, dass die Nase nicht übersteht. Die Rückwand ist um das niedriger, was der Deckel hinter der Achse überstreicht; die Vorderwand trägt den Deckel und hat eine Griffmulde. Kein Leim, keine Beschläge: drei Wände stecken, Deckel einlegen, letzte Seitenwand. Getestet: geschlossen und bis 95° geöffnet berührt der Deckel nichts. Die 3D-Ansicht zeigt ihn 70° offen.
- **Schiebedeckel** (nur eckig): Der Deckel gleitet über die niedrigere Vorderwand in einer Nut bis zur Rückwand. Die Nut entsteht aus zwei aufgeleimten Teilen je Seitenwand: einer Führung vom Boden bis unter den Deckel und einer Leiste (max(4 mm, 1,5 × t) hoch) bündig am oberen Rand; Spiel 0,3 mm seitlich, 0,4 mm nach oben (`BOX.slidePlay`). Griffmulde vorne im Deckel. Innenmaße gelten zwischen den Führungen (`boxWalls`). Keine Fächer. 3D: Deckel ein Stück herausgezogen. Getestet: keine Überschneidung, Höhe der Vorderwand.
- **Vorlagen ohne eigene Konstruktion:** Spardose (Stülpdeckel mit Münzschlitz 50 × 4 mm, „Durch“) und Tablett (offen, niedrig, Grifflöcher in den Seiten) – nur Maße und Gestaltung.
- **Fächer** (nur eckig): Trennwände mit Schlitzen bis zur halben Höhe, ineinandergesteckt, lose eingestellt, 1 mm unter dem Rand.
- **Maße** innen (Standard) oder außen; der Umschalter rechnet die Zahlen um, die Schachtel bleibt gleich.
- **Material:** Dicke 3 / 4 / 6 mm oder gemessen. **Passung** Stufe 1–5 = 0 … 0,2 mm Schnittbreite: jede Kontur wächst um die Hälfte. Der **Passungstest** (zwei Kämme mit fünf Schlitzen, je Stufe enger, Ziffern graviert, über „Passungstest …“ als SVG) zeigt die richtige Stufe.
- **Teile gestalten:** jedes Teil (nicht die Trennwände) – im Zuschnitt anklicken oder rechts unter „Gestalten“ – öffnet den Editor (`#/schachtel/teil/<id>`) mit dem Umriss des Teils als fester Fläche (`design.laser`, wie der Kreis beim Flaschendeckel): Text, Formen, Symbole, Bilder, Ausrichten, Gruppieren wie überall. Wirkung **Gravur** oder **Durch** (ausgeschnitten); Ausschnitte bleiben `BOX.cutMargin` × t vom Rand weg (Zinken), was darüber reicht, wird weggelassen und rot markiert. „Fertig“ führt zurück. Gestaltet wird immer die Außenseite, so wie man sie sieht: Teile, deren Außenseite beim Bauen unten liegt (Boden, Rückwand, linke Seite, Stülpdeckel-Platte, Deckelrand der Dose), werden gespiegelt geschnitten – die Gravur auf der Platte steht wie gezeichnet, die gravierte Seite kommt nach außen. Getestet: Lage und Leserichtung der Gravur auf jedem Teil im fertigen Modell. Gespeichert: `faces` je Teil-ID. Eigene Bildbibliothek `laser`.
- **Platte** (Standard 400 × 300 mm, `shapesmith.laserSheet.v1`): Teile in Reihen, quer wenn möglich, jedes in die erste Reihe mit Platz, bei Bedarf mehrere Platten (Download dann als ZIP). Ein Teil größer als die Platte ist ein Fehler.
- **SVG:** Einheit mm, Schnitt rot (#ff0000, 0,1 mm), Gravur schwarz gefüllt – direkt für LightBurn, LaserGRBL, xTool, Inkscape.
- **Vorschau:** „Zuschnitt“ zeigt die Platten (Schnitt blau, Gravur braun – die Farben der Werkzeuge), „3D“ die fertige Schachtel (Stülpdeckel daneben, Klappdeckel offen, die gebogene Wand mit ihren Schnitten); „auseinander“ zieht die Teile auseinander.
- **Schubladen-Box** (`spec.kind = 'drawers'`, Außenmaße, 1–6 Schubladen): Gehäuse mit offener Front – eine eckige Schachtel, aufgestellt (`caseBox`: ihr Boden ist die Rückwand; Gestaltungen werden mit `view` gedreht, damit sie außen aufrecht stehen – getestet). Zwischenböden mit je zwei Zapfen durch Schlitze in den Seiten; jede Schublade eine offene Schachtel mit Blende (füllt die Öffnung, 0,3 mm Spiel) und Griffmulde oben in Blende und Vorderwand; Spiel 0,5 mm seitlich/hinten, 1,5 mm oben (`BOX.drawer`). 3D: oberste Schublade halb offen.
- **Rollladen-Box** (`'roll'`, Außenmaße): Gehäuse wie oben; die Front ist ein Band mit Biegeschnitten quer zur Länge, das in einer Laufnut läuft – je Seite eine aufgeleimte Laufschiene mit Nut (t + 0,6 mm): senkrecht hinter der Front, Bogen (Radius max(15, 2 × engste Biegung)), waagrecht unter der Decke bis kurz vor die Rückwand. Eine Blende oben verdeckt den Bogen (gestaltbar), unten im Band ein Griffloch in 14 mm ohne Schnitte. Öffnet so weit, wie die Nut hinten Platz hat (sonst Warnung). Nur Holz bis 4 mm. 3D: Band entlang der Nut gebogen (`rolled`), 60 % offen. Getestet: keine Überschneidung, zu und ganz offen.
- **Geld-Kuvert** (`spec.kind = 'envelope'`, Vorbild Laserpreneur „Money Envelope“): drei verleimte Lagen – Rückseite, Rahmen um die Tasche, Vorderseite. Maße = Inhalt (Geldschein 153 × 77, Geschenkkarte, Karte A6, Gutschein DL oder eigene), flach eingelegt, 2 mm Luft, Rahmen 8 mm (`BOX.env`). Der Deckel hängt an einem 8 mm Klebestreifen oben und klappt auf einem Biegescharnier (`hingeRows`: Schnittreihen quer, 0,4 × t Abstand, Stege ≥ t, Breite `hingeWidth` ≈ 4,4 × t) über dem oberen Rahmen. Mulde unten in Rückseite und Rahmen zum Anheben; „Magnete“: zwei Löcher Ø 6,2 in Rahmen und Deckel. Gestaltbar: Vorderseite (Ausschnitte nur auf dem Deckel, nicht im Scharnier) und Rückseite. 3D: Deckel 35° offen.
- **Geschenkkarten-Halter** (`'cardholder'`, Vorbild atomm „Sliding Gift Card Holder“): Hülle aus Rückseite, zwei Rahmen (U, rechts offen) und Vorderseite; die Karte liegt auf einer Schublade (1 Lage, 0,4 mm Spiel je Seite, Daumenloch Ø 20 darunter), deren Griffende so breit wie die Hülle ist und mit einer Griffplatte darunter und zwei darüber genau 4 × t dick wird – zu ist es ein Block. Gestaltbar: Vorderseite, Rückseite (Ausschnitte nur über dem Kanal, z. B. ein Fenster), oberste Griffplatte. 3D: Schublade halb herausgezogen. Getestet: die Lagen überschneiden sich nicht.
- Gespeichert wird `shapesmith.box.v1`, in Projektdateien `box: { spec, faces }` mit eingebettetem eigenen Bild und eigener Schrift.
