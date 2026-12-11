# ONDAGAMI – Spielkonzept & Technische Spezifikation

**Kurzbeschreibung:**  
*Ondagami* (span. *Onda* = Welle + jap. *Origami/Kami* = Papier) ist eine moderne, freundliche und meditative Smartphone-Neuinterpretation des 1980er-Jahre-Klassikers *STIX* (inspiriert von *Qix*/*Stix*). Statt hektischer Retro-Arcade-Action stehen achtsame Bewegung, lebendig changierende Lichtwellen, weiche Aquarell-Flächen und harmonische pentatonische Klänge im Mittelpunkt.

---

## 1. Vision, Ästhetik & Naturstimmungen

### 1.1 Die „Onda“ (lebendige Lichtwellen)
* **Erscheinungsbild:** Anstelle starrer, eckiger Strahlen schweben im offenen Raum lebendige, farbig changierende Wellen – inspiriert von Polarlichtern und Seidenbändern im Wasser.
* **Rendering:** Mehrere (4–5) weich überlagerte, organisch schwingende Bézier- bzw. Spline-Kurven mit sanften Farbverläufen, leichtem Glow und variierender Transparenz.
* **Atem-Rhythmus:** Die Wellen folgen einem ruhigen, kaum bewussten Atem-Rhythmus (ca. 4–5 Sekunden sanftes Ausdehnen und Zusammenziehen in Leuchtkraft und Amplitude).

### 1.2 Aquarell- und Shoji-Papier-Flächen
* Abgetrennte Bereiche füllen sich nicht hart und einfarbig, sondern blühen weich wie Aquarellfarbe im Wasser oder zartes japanisches Shoji-/Origami-Papier auf (sanfte Einblend- und Ausbreitungsanimation über ca. 350 ms).
* **Visuelle Belohnung für Achtsamkeit:**
  * *Langsames, bedachtes Zeichnen (Standard):* Erzeugt besonders leuchtende, farbreiche und dezent strukturierte Flächen.
  * *Schnelles Ziehen (Ausweich-Option):* Erzeugt schlichtere, etwas transparentere Flächen.
* Bis zum Rundenende entsteht so ein harmonisches, abstraktes Kunstwerk.

### 1.3 Vier wechselnde Naturstimmungen (Themes)
Jede neue Runde wechselt fließend in die nächste beruhigende Farbwelt:
1. **Morgentau:** Salbei, warmes Creme, sanftes Gold, tiefes Moosgrün
2. **Abendhimmel:** Pfirsich, warmes Terrakotta, sanftes Lavendel, tiefes Pflaume
3. **Tiefsee:** Petrol, Türkis, Perlmutt, ruhiges Nachtblau
4. **Nachtgarten:** Indigo, sanftes Silber, warmes Bernstein, Schieferblau

### 1.4 Rundenabschluss
* Sobald mindestens **75 %** der offenen Fläche umschlossen sind, blendet das HUD für ca. 1,8 Sekunden vollständig aus, damit das entstandene Kunstwerk ungestört betrachtet werden kann.
* Die eingeschlossene Welle öffnet sich weich wie eine Lichtblüte, gefolgt von einer ruhigen Überblendung in die nächste Naturstimmung.

---

## 2. Smartphone-First-Layout & Darstellung

* **Höchste Priorität Smartphone (Hochformat):**
  * Vollbild (`100dvh`), kein Scrollen, kein Browser-Zoom (`touch-action: none`, `user-select: none`, `viewport-fit=cover`).
  * Berücksichtigung von `env(safe-area-inset-*)` für Notch und Home-Bar.
  * Scharfe Darstellung auf Retina-/OLED-Displays mittels `window.devicePixelRatio`.
* **Tablet & PC:**
  * Die Smartphone-Darstellung bleibt verbindlich. Auf größeren Bildschirmen wird exakt dieselbe Hochformat-Ansicht zentriert in einem ruhigen, leicht abgerundeten vertikalen Rahmen (`max-width: 430px`, Höhe bis `94dvh` / max. `900px`, Seitenverhältnis ca. 9:19,5) vor einem dezenten, zur aktuellen Farbwelt passenden Hintergrund dargestellt – niemals ins Querformat gestreckt.
* **Passepartout-Rahmen:**
  * Rund um das eigentliche Spielfeld liegt ein ruhiger, farblich abgestimmter Außenrahmen (ca. 16–20 px Abstand zum Displayrand). Dieser rahmt das Kunstwerk edel ein und verhindert zuverlässig Konflikte mit iOS-/Android-Systemgesten an den Bildschirmkanten.

---

## 3. Steuerung: Unsichtbarer Floating Joystick (Touch überall)

Es gibt **kein** separates Trackpad und **keine** sichtbaren Steuerungsknöpfe auf dem Spielfeld.

* **Touch überall (Pointer Events):**
  * Berührt der Spieler irgendwo das Display (auf dem PC identisch per Maus-Drag; zusätzlich Pfeiltasten/WASD zum Testen), entsteht an der Berührungsstelle ein hauchzarter, halbtransparenter Lichtring als temporärer Ankerpunkt.
  * Beim Loslassen blendet der Ring weich aus und der Marker hält ruhig an.
* **Präzise Richtungsführung:**
  * Ziehen vom Ankerpunkt weg bewegt den leuchtenden Marker sauber eingerastet in die 4 Hauptrichtungen (oben, unten, links, rechts) – bzw. 8 Richtungen im optionalen Origami-Modus.
  * Kleine Deadzone gegen leichtes Fingerzittern.
* **Tempo über Zugweite:**
  * *Kurzer, sanfter Zug:* Langsames, achtsames Zeichnen (Standard – 20 Punkte pro 1 % Fläche, leuchtende Aquarell-Flächen).
  * *Weiterer Zug vom Ankerpunkt weg:* Sanft erhöhtes Tempo zum schnellen Ausweichen (2 Punkte pro 1 % Fläche, schlichtere Flächen).
* **Drei Schutzmechanismen:**
  1. **Kanten-Einrasten:** Befindet sich der Marker am sicheren Rand, erfordert das Abbiegen ins offene Feld einen klar erkennbaren Zugimpuls, sodass leichtes Verrutschen nicht versehentlich eine Linie startet.
  2. **Rückwärts-Schutz:** Ein versehentliches Ziehen direkt zurück (180°) auf die eigene, noch offene Linie wird ignoriert.
  3. **Sanfte Ecken:** Flüssiges Einrasten bei schnellen Richtungswechseln ohne Haken.

---

## 4. Spielmechanik & Deterministische Engine

### 4.1 2D-Grid & Fehlerfreier Flood-Fill
* Internes 2D-Grid als `Uint8Array` (z. B. `120 × 180` Zellen) mit klaren Zellzuständen:
  * `0`: Offen (unerobert)
  * `1`: Sicherer Rand (Kontur)
  * `2`: Aktive, noch offene Linie
  * `3`: Langsam gefüllte Fläche (Aquarell intensiv)
  * `4`: Schnell gefüllte Fläche (Aquarell leicht)
* **Iterative Breitensuche (BFS):** Beim Schließen einer Linie an einer sicheren Kante startet eine iterative BFS (mit expliziter Queue, niemals rekursiv) ausgehend von der aktuellen Position der Welle(n). Alle nicht erreichbaren offenen Zellen werden zuverlässig als eroberte Fläche markiert und die neuen inneren Konturen als sicherer Rand aktualisiert.

### 4.2 Freundliche Gegenspieler & Effekte
* **Glühwürmchen (statt Quarks):** Zwei kleine, warm leuchtende Lichtperlen wandern gleichmäßig und gut berechenbar gegenläufig entlang der inneren Konturen der noch offenen Arena.
* **Verblassender Faden (statt Alarm-Zünder):** Bleibt der Marker beim Zeichnen im offenen Feld länger als ca. 0,6 Sekunden stehen, beginnt die gezogene Linie von hinten her gemächlich zu verblassen und sich in feine Lichtpartikel aufzulösen. Erreicht das Verblassen den Marker, löst sich die Linie weich auf und der Marker gleitet ruhig an den Ausgangspunkt am Rand zurück.
* **Sanfte Berührung (statt Explosion):** Berührt die Lichtwelle die unfertige Linie oder kreuzt eine Lichtperle den Marker, verpufft die Linie weich in schwebende Partikel. Der Marker kehrt an einen sicheren Randpunkt zurück und erhält für 2 Sekunden eine schimmernde Schutz-Aura (verhindert sofortige Zweitkollisionen).

### 4.3 Spielmodi & Optionen
* **Zen-Modus (Standard):** Kein Zeitlimit, kein Game Over – unbegrenztes Fließen, Gestalten und Entdecken neuer Stimmungen.
* **Fluss-Modus (optional):** Sanfte Herausforderung mit 4 Lichtfunken (Versuchen), Punktesystem (Slow 20 Pkt./%, Fast 2 Pkt./%, Abschlussbonus +100 Pkt. je % über 75 %) und lokalem Highscore (`localStorage`), ebenfalls ohne panischen Timer.
* **Origami-Geometrie (optional):** Schalter zwischen klassischem 90°-Zeichnen und 45°-Diagonalen für kristalline, gefaltete Flächen.

---

## 5. Prozedurale pentatonische Klangwelt (Web Audio API)

Umgesetzt in einem eigenen Modul (`/src/game/ambientAudio.ts`), komplett ohne externe Audiodateien:
* **Pentatonische Skala:** Alle Töne basieren auf einer harmonischen pentatonischen Tonleiter (z. B. C-Dur-/D-Dur-Pentatonik), sodass jede Aktion wohlklingend harmoniert.
* **Fläche schließen:** Weicher Klangschalen-, Harfen- oder Marimba-Ton mit sanftem Nachhall. Große Flächen lösen tiefe, tragende Töne aus; kleine Flächen perlen hell und hoch.
* **Linie ziehen:** Sehr leiser, warmer, atmender Wind-/Pad-Klang, der beim Anhalten sanft ausblendet.
* **Linie löst sich auf:** Weicher, gedämpfter Wassertropfen-Klang.
* **Mobile-Audio-Entriegelung:** Sauberes Entsperren des `AudioContext` (`resume()`) beim allerersten Tippen auf den Startbildschirm.

---

## 6. Minimalistisches UI & Startbildschirm

* **Startbildschirm:** Schwebt sanft über einer bereits lebendig wabernden Hintergrundwelle. Zeigt den Titel **ONDAGAMI**, den zarten Untertitel *Welle · Papier · Ruhe*, einen ruhigen Impuls *„Tippen zum Starten“* (entsperrt Audio) und ein dezentes Einstellungs-Icon.
* **Minimalistisches HUD:** Eine einzige feine Zeile oberhalb des Spielfelds:
  * Links: Schlanker Fortschrittsbalken mit 75-%-Markierung und Prozentzahl.
  * Mitte: Name der aktuellen Naturstimmung.
  * Rechts: Zwei dezente Icons (Ton ein/aus, Einstellungen).
  * Im *Fluss-Modus* zusätzlich dezent Punkte und 4 kleine Lichtpunkte als Versuche.
* **Einstellungs-Drawer:** Halbtransparentes Overlay von unten mit Auswahl für Modus (*Zen* / *Fluss*), Linienführung (*Klassisch 90°* / *Origami 45°*) und direkter Wahl der Farbwelt. Automatische Pause bei App-/Tab-Wechsel (`visibilitychange`).

---

## 7. Technische Architektur

* **Stack:** React, TypeScript, HTML5 2D Canvas, Web Audio API. Keine externen Bild- oder Audiodateien, keine unnötigen Zusatzbibliotheken.
* **Strikte Trennung von Engine und UI:**
  * `/src/game/engine.ts` – Game-Loop (`requestAnimationFrame` mit Delta-Time), Zustandsverwaltung, Kollisionen.
  * `/src/game/grid.ts` – `Uint8Array`-Grid, Kontur-Erkennung, iterativer BFS-Flood-Fill.
  * `/src/game/renderer.ts` – Canvas-Rendering (changierende Onda-Wellen, Aquarell-Flächen, Partikel, Glühwürmchen, Floating-Joystick-Ring).
  * `/src/game/input.ts` – Pointer-Events, unsichtbarer Floating Joystick, Deadzone, Kanten-Einrasten, Tastatur-Fallback.
  * `/src/game/themes.ts` – Definition der vier Naturstimmungen.
  * `/src/game/ambientAudio.ts` – Prozedurale pentatonische Web-Audio-Synthese.
  * React-Komponenten kümmern sich ausschließlich um das Smartphone-Hochformat-Layout, das Canvas-Mounting, den Startbildschirm, das minimalistische HUD und den Einstellungs-Drawer.