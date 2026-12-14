# HA Wall Eurasburg

Wandpanel für Home Assistant unter Windows im **Dauerbetrieb**. Electron 31, Vanilla JS, kein
Bundler, kein TypeScript.

Vorlage ist [Italien Wall Display](https://github.com/Max6025/Italien-Hawall) — ein Fork mit
voller Historie, `upstream` zeigt dorthin. Dies ist bewusst ein eigenes Projekt, siehe
[ADR 0001](docs/adr/0001-eigenes-projekt-statt-schalter.md).

**Der eine Satz, der alles andere erklärt:** Dort steuert ein Kalender die Anzeige, weil nur
zeitweise jemand im Haus ist. Hier wohnt jemand. Der Normalzustand ist „Panel an", die einzige
Ausnahme ist die Nacht — und was auf dem angeschalteten Panel zu sehen ist, entscheidet der
Bildschirmschoner, nicht die Steuerung.

## Vor dem Loslegen lesen

- [CONTEXT.md](CONTEXT.md) — das Glossar. **Panel** ist das Gerät, **Wall Display** die Anzeige;
  **Panel aus** ist echtes Abschalten. Ganz unten steht, welche Begriffe aus der Vorlage hier
  ersatzlos entfallen sind — die Liste ist da, damit niemand sie versehentlich wieder einführt.
- [docs/adr/](docs/adr/) — fünf Entscheidungen, die im Code wie Versehen aussehen und keine sind.

## Architektur

Die Steuerung liegt im **Hauptprozess** unter `control/`, nicht im Renderer. Der Wächter muss
auch laufen, wenn gerade kein Dashboard geladen ist.

| Datei | Aufgabe |
|---|---|
| `control/panel.js` | Win32 über einen dauerhaft offenen PowerShell-Prozess: Panel per `SC_MONITORPOWER` schalten, System wach halten, Taskleiste verstecken |
| `control/controller.js` | Zustandsautomat; die Rangfolge steht vollständig in `decide()`, die Taskleiste in `taskleisteSoll()` |
| `control/energie.js` | Die Schlaf-Fristen des Energieschemas auf „nie" setzen — **das** hält das Gerät nachts erreichbar |
| `server/systemstatus.js` | Das Urteil der Statusseite: reine Funktion, rein die Rohwerte, raus die Liste mit Stufen |
| `renderer/setup/status.html` | Die Statusseite — zeigt nur an, bewertet nicht |
| `renderer/dashboard.html` (Blende) | Der Übergang zwischen „Panel an" und „Panel aus", zwei Wege hinein |
| `control/wartungsmelder.js` | Der Überwachung sagen, dass gerade gearbeitet wird — und dass es vorbei ist |
| `control/kiosksperren.js` | Welche Windows-Einstellungen im Weg sind, und welche davon noch zu setzen sind |
| `control/vordergrund.js` | Startmenü und Benachrichtigungscenter wieder wegdrücken — die Entscheidung, nicht das Fenster |
| `control/wintasten.js` | Die Windows-Tastenkombinationen schlucken, solange die Taskleiste versteckt ist |
| `control/sshdienst.js` | Den Zustand des OpenSSH-Dienstes lesen — sprachunabhängig, ohne erhöhte Rechte |
| `control/lautstaerke.js` | Systemlautstärke anheben (nur während einer Akkuwarnung, nie senken) |
| `control/hintergrund.js` | Windows-Hintergrundbild setzen — sichtbar nur, während die App nicht läuft |
| `control/torzeiten.js` | Misst beim ersten Durchlauf, wie lange ein Tor auf- und zufährt |
| `renderer/shared/akku.js` | Wie dringend die Akkuwarnung ist: Stufe, Abstand, Lautstärke, Stummschalten |
| `renderer/shared/mdi-pfade.js` | **Erzeugt.** Alle Material-Design-Symbole; wird nur bei Bedarf nachgeladen |
| `renderer/shared/schriften/` | Mitgelieferte Schriften samt Lizenz — Herkunft in `HERKUNFT.md` |
| `server/setup-server.js` | Express auf Port 8788, HA-Proxy — **ohne jeden Zugangsschutz** |
| `server/dashboard-austausch.js` | Dashboards als Datei aus- und eingeben; Prüfung beim Import |
| `server/ha-live.js` | Dauerverbindung zu HA; meldet jede Zustandsänderung weiter |
| `renderer/dashboard.html` | Anzeige; empfängt den Steuerungszustand per IPC, entscheidet nichts selbst. Läuft auch als **Live-Ansicht** unter `/live` im Browser |
| `renderer/shared/bildschirmschoner.js` | Der Ruhezustand: `sollSchonen()` ist reine Entscheidung ohne DOM und ohne Netz, der Rest ist Anzeige |
| `renderer/shared/buehne.js` | Die driftenden Farbwolken — ein Partikelsystem, ohne jede Entscheidung |
| `renderer/shared/anlass.js`, `anlass.css` | Das Weihnachtsdesign: wann es gilt, Adventskranz, Countdown-Schild, Nikolaus oder Weihnachtsmann — und Girlande, Winterszene, Schnee, bunte Karten |
| `renderer/shared/markdown.js` | Der kleine Markdown-Satz für eingetippte Texte |
| `renderer/shared/dashboard-render.js` | Kartenkatalog und Rendering; enthält auch das eingebaute Design `DEFAULT_THEME` |
| `renderer/dashboard.html` (Ansichten) | Drei Dashboard-Typen: Karten, Tracker, Status — umgeschaltet in `ansichtUmschalten()` |

Die Rangfolge in `decide()` ist die einzige Stelle, an der entschieden wird, ob das Panel an
sein soll. Sie ist kurz, und das soll sie bleiben:

```
1. Karenzzeit nach dem Start  -> Panel an   (Rettungsanker nach einem Windows-Update)
2. Pause aktiv                -> Panel an   (jemand steht davor und will bedienen)
3. Nachtsperre aktiv          -> Panel aus  (die EINZIGE Regel, die abschaltet)
4. sonst                      -> Panel an
```

Neue Sonderfälle gehören dorthin und nirgendwo sonst. Was auf dem *angeschalteten* Panel zu
sehen ist, gehört dagegen ausdrücklich **nicht** hierher — das ist Sache des Bildschirmschoners
(siehe [ADR 0003](docs/adr/0003-schoner-ist-der-ruhezustand.md)).

## Fallstricke

- **Die Uhr ist die Tür zu den anderen Dashboards (seit 1.0.70, gewünscht am 2026-12-14).** Drei
  Wechsel-Karten belegten sechs von vierundzwanzig Feldern des Hauptdashboards. Max wählte aus
  zwei Runden mit je fünf Skizzen „2 Uhr als Tür“: Ein Tipp auf die Uhr in der Unterleiste klappt
  direkt darüber die Liste der Dashboards auf (`uhrAlsTuer()`, `dashboardWahlOeffnen()` in
  `dashboard.html`; Einträge und Knöpfe als reine Funktionen `dashboardWahlEintraege()`,
  `dashboardWahlHtml()` in `dashboard-render.js`; Tests `test/dashboardwahl.test.js`).
  1. **Nur wo eine Uhr in der Unterleiste liegt** — bei Max allein das Hauptdashboard. Auf den
     Unterdashboards bleibt der Zurück-Knopf der Weg; von dort geht es über das Hauptdashboard
     weiter. Den Zurück-Knopf nicht entfernen.
  2. **Das Dashboard des Bildschirmschoners steht nicht zur Wahl** (`config.schonerDashboard`):
     Es ist eine Vorlage, kein Ort. Die Tür gibt es nur, wenn danach mindestens zwei Ziele
     bleiben.
  3. **Ein Hinweis rechts in der Leiste** („Dashboards“ mit vier Kacheln) — ohne ihn wäre es ein
     Geheimnis, dass die Uhr etwas kann. Die Auswahl schließt sich nach 20 s von selbst, bei
     einem Tipp daneben und hinter dem Bildschirmschoner.
  4. **Mittig über `left`/`right` und `margin: 0 auto`**, nicht über `left: 50%` + `translate`:
     Sonst steht nur die halbe Bildschirmbreite zur Verfügung, und vier Knöpfe brechen um.
  5. **Von außen:** `POST /api/anzeige/dashboard` mit `{"id": "…"}` schaltet die Wand auf ein
     Dashboard, `{"auswahl": true}` öffnet die Auswahl. Damit lässt sich am Gerät prüfen, ohne
     davorzustehen (danach `hawallfoto`), und Home Assistant könnte die Wand umschalten.
  6. **Bei Vorschlägen für Max:** Skizzen auf SEINEM Dashboard zeichnen (echte Karten, echte
     Farben), nicht graue Kästen — auf die erste, abstrakte Runde kam nur „.-.“.
- **Kalender-Karte (seit 1.0.68, gewünscht am 2026-12-12 für den Schichtplan).** Kartentyp
  `kalender` für jede Kalender-Entität aus Home Assistant — bei Max `calendar.kalender_arbeit`
  und `calendar.kalender_persoenlich` (HA Wecker, Gerät „Kalender“; Arbeit und Privat sind dort
  getrennt). Oben das große Wort (WANN: „Jetzt“, „Heute“, „Morgen“, „Sa, 19.12.“), darunter was
  und bis wann, unten die nächsten vierzehn Tage; Antippen zeigt Monatsraster und Terminliste.
  Logik als reine Funktionen in `dashboard-render.js` (`kalenderTermine()`, `kalenderLage()`,
  `kalenderVorschau()`, `detailKalender()`), Tests in `test/kalenderkarte.test.js`.
  **1.0.67 lag daneben:** Die Karte hieß „Schichtplan“ und las `sensor.kalender_schichtplan`.
  Max: „Nein, er soll den Kalender nehmen.“ Der Sensor-Kartentyp ist wieder weg — nicht
  zurückbauen. Bei einem Wunsch nach Daten aus HA zuerst klären, WELCHE Entität gemeint ist.
  1. **Die Termine** kommen über `/api/ha/calendar-events` (`summary`, `start`, seit 1.0.68 auch
     `end` und `allDay`; die Mülltermine lesen nur die ersten zwei). Ganztägig heißt
     `start`/`end` als Datum, und **`end` ist der Tag danach**. Eigener Speicher
     `kalenderCache` (10 min, 45 Tage) neben dem der Mülltermine (6 h).
  2. **Was man den Daten nicht ansieht:** Eine Nachtschicht zählt zu dem Tag, an dem sie
     beginnt („Jetzt“ ergibt sich nur aus Beginn und Ende, nicht aus dem heutigen Datum). Der
     Arbeitskalender trägt zu jedem Dienst zwei Wege („Anfahrt: …“, „Heimweg: …“,
     `kalenderNebensache()`): Sie stehen groß da, solange sie LAUFEN, aber sie verdrängen nie
     den Dienst aus der großen Zeile und zählen nicht für die Farbe eines Tages — sonst wäre der
     freie Tag nach der Nachtschicht ein „Nachtdienst“ (so sah die erste Probe aus). Welche
     Schicht es ist, steht nur im Titel (`kalenderArt()`); alles andere ist ein „Termin“.
  3. **Die Karte ändert sich mit der UHR.** Um 21:20 beginnt der Dienst, und Home Assistant
     muss dazu nichts melden. `kalenderLage().schluessel` wechselt genau an den Übergängen und
     geht in `zustandsSignatur()` (Dashboard) und in die Signatur der Schonerkarten ein. Wer
     eine weitere Karte baut, die von der Uhrzeit abhängt, braucht dasselbe.
  4. **Uhrzeiten aus dem TEXT der Zeitangabe** („…T21:20:00+01:00“ → 21:20), nicht umgerechnet:
     Der Testlauf auf GitHub steht in UTC.
  5. **Gestaltung:** Die Karte ist der Container — ihre eigene Form kann sie per
     Container-Abfrage NICHT ändern, nur ihre Kinder. Deshalb liegt die Leiste auf flachen,
     breiten Karten absolut rechts, statt in einer Hülle neben dem Text. Eine Hülle ginge auch
     nicht: `.card > .name` (Weihnachtsschild) verlangt den Namen als direktes Kind. Alle Maße
     der Leiste hängen an `--sp-h` (Höhe eines Tages), nie an der Breite. Textzeilen mit
     `overflow: hidden` brauchen `flex-shrink: 0`, sonst schiebt das Flex-Layout zwei Zeilen
     ineinander. Die Klassen heißen `sp-…` (von „Schichtplan“), nicht `kal-…`.
  6. **Ansehen:** `.scratch/karten-design/schicht-probe.html` (echte Termine beider Kalender,
     alle Größen und Zeitpunkte, `?weihnachten`, `?hell`, `?detail`) über
     `python3 -m http.server` aus dem Projektordner. **Der einfache Server lässt den Browser
     alte CSS- und JS-Dateien behalten** — nach einer Änderung mit
     `fetch(href, { cache: 'reload' })` nachladen, sonst sieht man die alte Regel und sucht den
     Fehler in der neuen.
  7. **Auf der Wand** (seit 2026-12-12): Max' eigenes Dashboard „Schichtplan“
     (`db_mxkp336v5gin`, von ihm angelegt samt Wechsel-Karte auf dem Hauptdashboard) trägt
     „Kalender Arbeit“ 4×4 und „Kalender Persönlich“ 4×2. Für so große Karten sind die Tage
     höher (`min-height: 420px`), und Frei/Termin sind deckend gefärbt — durchscheinendes Grün
     wurde auf der roten Weihnachtskarte zu Grau. Ansehen ohne Wand: die Nur-Lese-Vorschau
     aus `.scratch/handy/` starten, `/live` öffnen, dann `navigateTo('db_…')` in der Konsole.
     **Wer einen Kartentyp entfernt, sieht vorher in den gespeicherten Layouts nach** (Haupt-
     und Unterdashboards): Max hatte die Sensor-Karte aus 1.0.67 schon aufgehängt, als 1.0.68
     sie strich.
  8. **Offen:** Die Karte zeigt EINEN Kalender. Arbeit und Privat zusammen in einer Karte gibt
     es nicht; zwei Karten nebeneinander gehen.
- **Die Anzeige wird bewacht (seit 1.0.62) — und „hat es gehangen?“ steht jetzt irgendwo.**
  Am 2026-12-08 abends fragte Max, ob sich das Panel aufgehängt hat. Zwanzig Sekunden später
  lief alles (60 Bilder/s, Uhr aktuell, HA verbunden, kein Absturz, App seit dem Update
  durchgelaufen) — aber ob die ANZEIGE zwischendurch gestanden hatte, ließ sich nicht sagen: Der
  Hauptprozess und der Setup-Server laufen weiter, wenn der Renderer hängt, und es gab weder
  Erkennung noch Abhilfe (kein `render-process-gone`-Hörer: ein Absturz hätte ein schwarzes
  Fenster bis zum Neustart von Hand hinterlassen).
  1. **`control/anzeigewaechter.js`** entscheidet (reine Funktion, `pruefen()`), `main.js`
     (`anzeigeBewachen()`) führt aus. Das Dashboard schickt alle 5 s ein Lebenszeichen
     (`wallApi.lebenszeichen`) samt „seitdem wurde ein Bild gezeichnet“. **45 s stumm → die App
     startet neu** (`app.relaunch()`, am Gerät eine Sekunde). 90 s Lebenszeichen ohne Bild → Seite
     neu laden, dann App-Neustart. Absturz des Renderers → Seite neu laden; meldet sie sich nicht
     binnen 25 s, App-Neustart. Bremse: drei Neustarts ohne Wartezeit je 30 min, danach einer je
     10 min (`anzeigeWaechterNeustarts` im Speicher).
     **Nicht wieder „erst den Renderer beenden und die Seite neu laden“ einbauen:** Im Gerätetest
     (Renderer per `NtSuspendProcess` angehalten) blieb danach vier von vier Malen ein Fenster
     OHNE Prozess und ohne Seite zurück — mit `forcefullyCrashRenderer()` (1.0.62) wie mit
     `process.kill(pid)` (1.0.63); das Neuladen hing, Chromium meldete 34 s später „reagiert
     nicht“. Geholfen hat jedes Mal nur der App-Neustart. Und: Eine Sperre „ein Neustart je
     30 min“ (1.0.62/63) ließ die Wand im zweiten Test minutenlang tot — der erste Test hatte
     den einen Neustart verbraucht.
  2. **Kein Hänger ist:** ausgeschaltetes Panel und laufende Wartung (kein Bild erwartet), eine
     Lücke im eigenen Takt (Gerät schlief), andere Seiten als das Dashboard, die Frist nach dem
     Laden. Wer hier etwas ändert: Ein Wächter, der die Wand grundlos neu lädt, ist schlimmer als
     keiner.
  3. **EIN `requestAnimationFrame` je Lebenszeichen, keine Dauerschleife** — die weckte den
     Hauptstrang in jedem Bild.
  4. **Gerätetest bestanden (1.0.65, 2026-12-09 09:00):** Renderer angehalten, 45 s später lief
     die App neu und die Wand war da. Über Nacht (Panel 23:00–06:30 aus) kein Fehlalarm. Die
     Statusseite zeigt den letzten Wächter-Neustart einen Tag lang („hing zuletzt am …“) — die
     Zähler im Prozess stehen nach dem Neustart ja wieder auf null.
     **Nachsehen:** Statusseite, Posten „Anzeige“ (`/api/status/system`, Schlüssel `anzeige`),
     und `panelsteuerung.log` („Die Anzeige antwortet seit 45 Sekunden nicht mehr …“).
     **Nachstellen am Gerät** ohne eigene Route: den Renderer-Prozess per SSH anhalten
     (`werkzeuge/anzeige-anhalten.ps1`, `NtSuspendProcess`) — nach rund 50 s muss die Wand von
     selbst wieder da sein (neuer Hauptprozess). Der Fall „lebt, zeichnet aber nicht“ ist nur als Logik getestet.
  5. **Falsche Fährten von diesem Abend**, damit sie niemand noch einmal verfolgt:
     - „Die Anzeige hält sich für verdeckt und zeichnet nicht mehr“ stand bis 1.0.61 bei JEDEM
       Neuladen der Seite im Protokoll (Einstellungen gespeichert, Update) — der Browser meldet
       beim Entladen kurz `hidden`. Zwölf Einträge, nie ein „zeichnet wieder“. Seit 1.0.62 wird
       `hidden` erst nach 2 s gemeldet.
     - `LiveKernelEvent 1a8/1b8` alle vier Stunden im Anwendungsprotokoll sind KEINE neuen
       Grafikhänger: Windows meldet immer wieder dieselben alten Abbilder vom 2026-11-24.
     - „Das Fenster wurde nach vorne zurückgeholt“ löst mein eigenes Bildschirmfoto
       (`hawallfoto`) aus.
     - Ereignis 37 (Prozessor von der Firmware begrenzt) kommt täglich und ist der Normalzustand
       dieses Geräts; gemessen 60–80 % der Höchstfrequenz.
- **Ankündigungen haben drei STUFEN, und jede tut etwas anderes (seit 1.0.59, Ablauf seit
  1.0.60).** Gewünscht am 2026-12-07: verschiedene Arten, jeder Textsensor einer zugeordnet, je
  Art eigenes Aussehen und eigener Ablauf, Bewegung beim Verschwinden, der große Bildschirm
  ausgenutzt — und **ausschließlich aus Home Assistant**, nie über die Wand verschickt.
  | Stufe | auf dem Dashboard | im Bildschirmschoner | Ton |
  |---|---|---|---|
  | Störung | sofort groß, nach x Sekunden von selbst Zeile | genauso — groß über dem Schoner, volle Helligkeit | einmal beim Erscheinen |
  | Warnung | groß (auch bei **jedem** Aufwecken), nach eigenen x Sekunden Zeile | nur die Zeile | nein |
  | Information | nur die Zeile, nie groß | nur die Zeile | nein |

  Die Zeile bleibt, bis der Textsensor leer ist; dann fährt sie weg. **Die erste Fassung (1.0.59)
  lag daneben** („so habe ich es mir nicht vorgestellt“): Dort wartete die Information im
  Schoner und erschien nach dem Antippen groß, die mittlere Stufe hieß „Wichtig“, und es gab EINE
  Sekundenzahl mit „0 = bleibt groß“. Nicht dorthin zurück. Die Sekunden sind je Stufe eigene
  Einstellungen (`notifySekundenStoerung`, `notifySekundenWarnung`, 3–600, nie endlos —
  `vollbildSekunden()`); die alte EINE Zahl gilt für beide, bis jemand sie ändert. Eine
  gespeicherte Stufe `wichtig` wird als `warnung` gelesen.

  Was daran hängt:
  1. **Die Entscheidung ist eine reine Funktion** (`renderer/shared/ankuendigung.js`, `plan()`):
     rein die aktiven Texte, was schon groß gezeigt wurde (`gezeigt`), ob der Schoner liegt und
     was gerade groß dasteht — raus `{ vollbild, leiste, weitere }`. `dashboard.html` zeigt nur.
     `applyNotify()` läuft bei jedem Abruf **und** beim Hinlegen und Aufwecken des Schoners.
     Dass die Warnung bei jedem Aufwecken wieder groß kommt, macht `nachAufwecken()` in
     `schonerWecken()`: Es vergisst, dass sie schon groß dastand. Eine Stufe mit `gross: false`
     (Information) erscheint von selbst nie groß.
  2. **Es ist EIN Kasten.** Mehrere Ankündigungen erscheinen nacheinander groß (die dringendste
     zuerst), in der Zeile steht die dringendste mit „+2“. Eine Störung verdrängt, was gerade
     groß dasteht; das Verdrängte kommt danach wieder. Antippen im Vollbild heißt „gelesen“,
     Antippen der Zeile zeigt alles noch einmal (`verlangt`) — **ohne zweiten Ton** (`getoent`).
     Das ist der einzige Weg, auf dem eine Information groß wird.
  3. **Der Text wird eingepasst** (`notifyEinpassen()`): gemessen an einer unsichtbaren KOPIE in
     Endgröße, weil der echte Kasten in dem Moment noch aus der Leiste herauswächst. Die vier
     Zahlen der Vollbild-Lage stehen deshalb in `notifyGeometrie()` und dort — ein Test
     vergleicht sie. Kurzer Satz mittig (`form() === 'kurz'`), Absätze und Listen linksbündig.
     Ein `input_text` fasst in Home Assistant höchstens 255 Zeichen.
  4. **Der Abgang ist eine Bewegung** (`.geht`, 0,65 s), und die Hülle wird erst danach
     ausgeblendet (`NOTIFY_ABGANG_MS`). Beide Zahlen gehören zusammen (Test). Kein Ton.
  5. **Der Warnton ist kein neuer Klang**, sondern das dringende Motiv der Akkuwarnung
     (`ankuendigungsTonSpielen()` → `motivSpielen()`). Nachts (Panel aus) nur mit
     `notifyTonNachts`. **Ich kann ihn nicht hören** — geprüft ist nur, dass er ausgelöst wird.
  6. **Eine Ankündigung geht bei liegendem Schoner durch den vollen Abruf** (`refresh()`), nicht
     nur durch das Nachziehen der Schonerkarten — sonst käme eine Störung erst mit dem nächsten
     Abruftakt.
  7. **Zuordnung:** `config.ankuendigungen` = `[{ entity, stufe, titel }]`, geprüft von
     `AnkuendigungModul.liste()` in Anzeige, Server und Einstellungsseite. Die EINE Entität von
     früher (`notifyEntity`) wird als Information übernommen; eine gespeicherte LEERE Liste
     bleibt leer (sonst käme die alte Entität nach dem Entfernen zurück).
  8a. **Der veränderliche Teil `[°…°]` (seit 1.0.61, gewünscht am 2026-12-08).** Was zwischen
     `[°` und `°]` steht, darf sich ändern, ohne dass daraus eine neue Meldung wird:
     „Abholung in [°3°] Tagen“ → „[°2°]“ tauscht nur den Text — kein neues Vollbild, keine neue
     Frist, kein Ton, und „seit wann“ bleibt stehen (`seitBehalten()`). Angezeigt wird der
     Inhalt, nicht die Klammer. Deshalb merken sich `gezeigt` und `getoent` die **Kennung**
     (`kennung()`: Klammerinhalt geleert), nie den Wortlaut — wer dort wieder `a.text`
     vergleicht, macht aus jedem Zählerschritt eine neue Meldung mit Ton. Die Anzeige
     unterscheidet `neuerInhalt` (Text tauschen) von `neueMeldung` (neu auftreten).
  8. **Zu Weihnachten ist der Kasten deckend** (Blau, Gold, Rot mit Zuckergussrand) — Glas mit
     heller Schrift wäre in der Zeile vor dem Taghimmel nicht zu lesen.

  Ausprobieren: Einstellungen → Ankündigungen → „Auf der Wand ausprobieren“ je Stufe
  (`POST /api/anzeige/ankuendigung-probe`, 20 s, nimmt nur die Stufe an und geht nicht an Home
  Assistant). In der Vorschau: `notifyProbeZeigen('stoerung')` in der Konsole von `/live`.
  **Den Schoner gibt es in `/live` nicht** (`schoner === null`). Zum Nachstellen einen Ersatz
  einsetzen (`istSichtbar/zeigen/verbergen`, alles andere als leere Funktion per `Proxy`),
  hinlegen mit `letzteBedienung = 0; schonerPruefen()` und aufwecken mit `schonerWecken()` —
  nicht nur ein Kennzeichen umlegen: `schonerPruefen()` läuft im Sekundentakt und räumt es
  wieder ab. Und `config` wird zwischendurch neu geladen; eigene Probewerte (kurze Sekunden,
  Ton aus) vor jedem Schritt neu setzen, sonst misst man die 20 s des Panels.

- **Die Statusseite zeigt auf Knopfdruck einen QR-Code zur Einrichtung (seit 1.0.58).**
  Gewünscht am 2026-12-06. Knopf unten rechts (`.st-einrichten`, abschaltbar über
  `einrichtenKnopf`), Fenster `#qrHuelle`, Code aus `renderer/shared/qr.js` — selbst
  geschrieben, ohne Bibliothek und ohne Netz (Byte-Modus, Stufe M, Versionen 1–10 = 213 Bytes).
  Beim Bauen mit zbar UND OpenCV an 25 Texten über alle Versionen zurückgelesen; „Hallo Welt“
  ist Feld für Feld gleich mit `qrencode -l M -8`. Wer an qr.js etwas ändert, liest wieder
  zurück (`zbarimg`), der Testlauf allein kann keinen Code lesen. Was man wissen muss:
  - *Die Adresse kommt von `GET /api/adresse`*, nicht aus `getLocalIps()`: Dort steht auf dem
    Surface `192.168.56.1` (virtueller Adapter) VOR dem WLAN. Der Server „verbindet“ einen
    UDP-Sockel auf Home Assistant und liest die eigene Adresse ab — gesendet wird nichts.
  - *Das Fenster ist immer weiß mit schwarzem Code*, feste Farben statt Variablen; kein
    Anlass-Design darf es umfärben.
  - *Per Bluetooth geht das nicht* (auch gewünscht): Ein Handy öffnet keine Adresse, weil ein
    gekoppeltes Gerät sie ihm schickt — Windows kann nur eine Datei anbieten, die man annehmen
    und antippen muss, ein iPhone nimmt sie gar nicht. Der gangbare „Knopf drücken, Seite geht
    am Handy auf“-Weg wäre eine Benachrichtigung über die Home-Assistant-App.

- **Die Statusseite hat seit 1.0.57 Einstellungen — und ein eigenes Aussehen im Festdesign.**
  Gemeldet am 2026-12-06: „Die Statusseite mit dem aktuellen Design kann man fast nicht
  erkennen. Plus mir fehlen Einstellungen.“ Drei Ursachen, drei Stellen:
  - *Festdesign:* Die Seite hatte von Weihnachten nur den Hintergrund geerbt; ihre Flächen
    blieben Glas (`--panel2`) mit heller Schrift, bei Tag vor hellblauem Himmel. Jede neue
    VOLLFLÄCHE (Status, Tracker) braucht im Anlass-CSS eigene deckende Regeln — die Karten
    bekommen ihre über `.card`, eine Ansicht ohne `.card` bekommt nichts. Jetzt in
    `anlass.css`: helle „Anhänger“ mit dunkler Schrift, Kopf farbig, Ausgefallenes ganz rot.
  - *Schrift:* Der Name war `19cqmin`, einzeilig — bei 38 Diensten 8 px und „H…“. Jetzt zwei
    Zeilen bei `31cqmin`. Und `padding: 0 4cqmin` auf `.st-kachel` waren 34 px je Seite:
    **Auf dem Element, das selbst `container-type` trägt, zählen cq-Einheiten gegen den
    nächsten Behälter darüber, also meist gegen das Fenster.** Abstände dort in `vh`.
  - *Einstellungen:* `statusEinstellungen` am Dashboard (ausgeblendete Dienste als SPERRliste,
    eigene Namen, Antwortzeit/Verfügbarkeit, Spalten, Reihenfolge, nur Störungen als Kacheln).
    `DashboardRender.statusEinstellungen()` ist die EINE Prüfung für Anzeige, Server, Export
    und die Einrichtungsseite `setup/status-editor.html`. Sie reisen in `GET /api/dashboards`
    mit (die Anzeige holt nur die Liste). `statusMonitore(z, null)` heißt „alle, mit HA-Namen“
    — so fragt die Einrichtung. Die Sammel-Entität nennt Störungen beim HA-Namen; deshalb
    trägt jeder Monitor `haName` neben `name`, sonst stünde ein ausgeblendeter Dienst weiter
    als Störung da.

- **Windows-Update ist auf dem Panel abgeschaltet (seit 2026-12-05, auf Wunsch).** Gesetzt mit
  `werkzeuge/windows-updates-aus.ps1` (liegt auch im Benutzerordner des Panels): Richtlinien
  unter `HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate` (kein automatisches Laden,
  kein Neustart, keine Treiber, Fassung 25H2 festgehalten) und die Dienste `wuauserv`, `UsoSvc`,
  `DoSvc`, `WaaSMedicSvc` auf Starttyp 4. Nach dem Neustart gelesen: alle vier gestoppt und
  gesperrt. Zwölf geplante Aufgaben (UpdateOrchestrator, WaaSMedic) sind von Windows geschützt
  und weiter aktiv — sie finden nur keinen Dienst mehr vor. **Nicht beobachtet ist, ob Windows
  die Sperre über Tage selbst zurückdreht**; nachsehen mit `sc qc wuauserv` (lesen, nie
  `sc start` — das hat beim Einrichten zwei Dienste wieder angeworfen). Folge: keine
  Sicherheitskorrekturen und keine Defender-Signaturen mehr. Zurück: `windows-updates-an.ps1`.

- **Nach einem Windows-Update startet PowerShell quälend langsam, bis die .NET-Vorübersetzung
  nachgeholt ist.** Gemessen am 2026-12-05: 11,8 s vom Prozessstart bis zur ersten Skriptzeile
  (sonst unter einer), ein einzelner Aufruf kostet rund 15 s Rechenzeit. Windows holt die
  Vorübersetzung (ngen) nur im Leerlauf nach — und ein Panel mit bewegtem Schoner ist nie im
  Leerlauf. Von Hand: `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\ngen.exe
  executeQueuedItems` (und dasselbe unter `Framework\`). Messen mit `wer.ps1` (Quelle: `werkzeuge/wer-rechnet.ps1`) im Benutzerordner
  des Panels: 15 s Rechenzeit je Prozess und die eigene Startdauer. Dazu lief
  `CompatTelRunner.exe` (Kompatibilitätsprüfer für Funktionsupdates) mit 40 % eines Kerns —
  seine Aufgaben sind mit `windows-updates-aus.ps1` abgeschaltet.

- **Die Helligkeit wurde alle 10 Sekunden über ein eigenes PowerShell gestellt (behoben in
  1.0.56) — das war der Dauerverbraucher hinter „seit dem Update hängt alles“.**
  `setInterval(loadConfig, 10000)` in `dashboard.html` ruft jedes Mal `helligkeitAnpassen()`,
  und `set-brightness` in `main.js` startete dafür je Aufruf `powershell … WmiSetBrightness`:
  360 Starts pro Stunde, seit es die Funktion gibt. Solange ein Start eine Sekunde kostet,
  merkt man es nicht; nach dem Windows-Update kostete jeder rund 15 s Rechenzeit (gemessen an
  einer einfachen Abfrage) — die Anzeige allein hielt das Gerät bei 100 %, auch nach 1.0.55
  und einem Neustart. Aufgefallen ist es so: `tasklist /v` zeigte seit dem Start kaum Leerlauf,
  aber die laufenden Prozesse erklärten nur die Hälfte der Rechenzeit — der Rest war schon
  wieder beendet. Jetzt stellt `Panel.setHelligkeit()` nur bei einer Änderung (und alle zehn
  Minuten) und schreibt eine Zeile in den Dauerprozess. **Regel wie unten: Was im Takt läuft,
  startet keinen Prozess.**

- **Der Rückfallweg der Panel-Steuerung hat das Gerät erdrückt: 327 PowerShell-Prozesse (behoben
  in 1.0.55).** Das war die Ursache von „seit dem Windows-Update hängt alles“ am 2026-12-05,
  nicht Windows selbst. Kette: Nach dem Update kam PowerShell beim App-Start nicht in zehn
  Sekunden hoch → `control/panel.js` schaltete dauerhaft auf Einzelaufrufe → `setTaskleiste(false)`
  und `setPower(false)` schalten bei JEDEM Takt nach (alle 5 s), im Rückfall ist das je ein
  neuer `powershell.exe` mit `Add-Type` → auf dem beschäftigten Gerät brauchte jeder länger als
  5 s → nach zehn Minuten liefen 327 (17 GB angefordert bei 8 GB), rAF 9 Bilder/s, SSH ohne
  Begrüßung. Ein Windows-Neustart half nicht (danach wieder langsamer Start, wieder Rückfall);
  erst der Neustart der APP bei ruhigem Gerät. Erkennbar war es an der Statuszeile „Gerät
  wachhalten: eingeschaltet, greift aber nicht“ (= kein Dauerprozess) und an `tasklist`.
  Jetzt: je Art höchstens EIN Einzelaufruf (der jüngste andere Wunsch wartet), derselbe Befehl
  höchstens einmal pro Minute, Zeitgrenze 30 s, Bereitschaft 30 s statt 10, und der Dauerweg
  wird nach 2/4/8/15 Minuten wieder versucht. **Regel: Nichts, was im Takt läuft, darf einen
  Prozess starten, ohne zu wissen, ob der vorige fertig ist.** `exec(..., { timeout })` beendet
  unter Windows nur die `cmd.exe` davor, nicht das PowerShell dahinter.

- **Der Schoner tauscht keine Karten mehr aus — er gleicht sie an (seit 1.0.54).** Gemeldet am
  2026-12-05: „Aktualisierungen im Screensaver lädt alle Cards neu … kein Neuladen, nix“.
  `schonerKartenBauen()` leerte bei JEDER Änderung eines Sensors die Fläche und hängte die
  Karten in einer Schleife wieder an, die zwischen zwei Karten auf Verlauf und Vorhersage
  wartete — man sah sie der Reihe nach wiederkommen. Jetzt: je Karte ein eigener Stand
  (`schonerKartenStaende`), gebaut wird nur die geänderte Karte und nur als Vorlage, die nie
  eingehängt wird; `AngleichenModul.listeAngleichen()` (`renderer/shared/angleichen.js`) gleicht
  die stehende Karte Knoten für Knoten an. Im Browser gemessen: Temperatur geändert → elf
  dieselben Knoten, zwei Eingriffe (ein Textknoten, ein `style`). Was man wissen muss:
  - *Alles Warten steht VOR dem Einsetzen*, das Einsetzen selbst ist ein Zug ohne `await`
    (`test/angleichen.test.js` prüft das). Wer zwischen zwei Karten wieder wartet, hat den
    Fehler zurück.
  - *Angleichen lässt die Ereignisbehandler der stehenden Karte stehen.* Auf dem Schoner ist
    das richtig, weil die Karten dort ohne `callbacks` gebaut werden. **Das Dashboard baut
    weiter komplett neu** (`render()`, `grid.innerHTML = ''`) — dort hängen Rückrufe an den
    Karten, und Angleichen ließe sie auf dem alten Zustand. Wer das Dashboard umstellen will,
    muss die Rückrufe neu anschließen oder delegieren.
  - *Karten, die an fremden Entitäten hängen* (Energiefluss, Schnellkacheln), nehmen deren
    Zustände in ihren Stand auf — sonst blieben sie stehen, weil sich „ihre“ Entität nie ändert.

- **Ruckelt alles, zuerst `GET /api/status/leistung` (seit 1.0.54).** Am 2026-12-05 hat Windows
  ungefragt ein Update eingespielt; danach lief nichts mehr flüssig (rAF 9–11 Bilder/s auf dem
  Schoner), SSH nahm die Verbindung an und schickte minutenlang keine Begrüßung, `bildfluss`
  und alles, was einen Prozess startet, lief in die Zeitgrenze. Nur der Webserver der App
  antwortete. Die Auskunft misst deshalb IN der App und startet nichts (`control/leistung.js`):
  Prozessor gesamt, Anteil der Anzeige, je Prozessart, und ob Chromium noch mit der Grafikkarte
  zeichnet (`gpu_compositing`). Dieselben Zahlen stehen als Zeile „Auslastung“ auf der
  Statusseite. Hoher Prozessor bei kleinem Anteil der Anzeige = Windows ist beschäftigt
  (Update-Nacharbeit, Virenscan); „Grafik in Software“ = Treiber getauscht.

- **Die Einrichtung läuft am Handy — und der Editor hat dort einen eigenen Modus (seit 1.0.53).**
  Gewünscht am 2026-11-28: „für den Desktop so wie immer, aber halt auch fürs Handy … solche
  Sachen nicht wegfallen lassen“. Alles Handy-Spezifische steht hinter einer Abfrage
  (`max-width: 760px`, in `nav.css` und im Editor zusätzlich „flach“ für ein quer gehaltenes
  Handy) bzw. hinter `html.handy` — wer dort etwas ändert, ändert den Schreibtisch nicht, und
  umgekehrt. Was man wissen muss:
  - *Die Arbeitsfläche wird am Handy groß gesetzt und verkleinert, nicht klein gesetzt.* Die
    Karten rechnen in `vh`; in einem 250 px hohen Kasten stünde Schrift für ein 800 px hohes
    Fenster. `arbeitsflaecheAnpassen()` gibt der Fläche die Höhe von 100vh (gemessen, nicht
    `innerHeight` — Adressleiste) und schrumpft sie per `transform`. `--karten-rand` rechnet den
    einzigen `vw`-Wert der Karte auf die Fläche um, `--massstab` hält Rahmen und Größenecke der
    gewählten Karte auf dem Bildschirm gleich groß.
  - *Die Bedienung liegt in der Leiste unten (`#handyLeiste`), nicht auf der Karte.* Antippen
    wählt, dann Pfeile, Breite/Höhe, Typ, Einstellungen, Kopieren, Entfernen. Jede neue
    Kartenaktion am Schreibtisch braucht dort ihr Gegenstück (`test/handy.test.js` zählt nach).
    Nur die gewählte Karte hat `touch-action: none` — sonst kommt man mit dem Daumen auf der
    Fläche nicht mehr nach unten.
  - *`#panelHalter` ist am Schreibtisch `display: contents` und hat `clientWidth` 0.* Beim
    Einbau wurde er zuerst gemessen, die Fläche war am Schreibtisch 300 px breit. Gemessen wird
    der Kasten UM den Halter.
  - *Die Dialoge des Editors rechnen mit `--evh` statt `vh`* (Rückfall `1vh`, also überall sonst
    unverändert); am Handy sind das feste 11 px. Neue Inline-Stile in `editor.js` deshalb als
    `calc(n * var(--evh, 1vh))` schreiben, nicht als `n vh` — quer ist 1vh am Handy 3,6 px.
  - *Die Zeilenhöhe beim Ziehen wird gemessen (`rasterMasse()`).* Vorher kam sie aus
    `grid-auto-rows`, dort steht im Editor `1fr`, `parseFloat` machte 1 daraus — senkrecht sprang
    die Karte nach einem Fingerbreit um mehrere Zeilen. Das galt auch am Schreibtisch.
  - *`render()` läuft als Kette.* Zwei gleichzeitige Aufbauten hängten jede Karte doppelt an;
    am Handy genügen dafür zwei schnelle Tipps auf einen Pfeil.
  - *Die Live-Ansicht leitet am Handy auf `/live-handy` um* (Skript im Kopf von
    `dashboard.html`, nie bei `file://`, nie im Rahmen): dieselbe Seite in einem iframe in
    Panelgröße, als Ganzes verkleinert. Im iframe stimmen `vh` UND `vw` — deshalb dort der
    Rahmen und im Editor nur die Umrechnung.
  - *Ausprobieren ohne Gerät:* `node .scratch/handy/vorschau.js` liefert die Seiten aus dem
    Projekt und holt `/api/…` lesend vom Panel (Schreiben wird abgewiesen);
    `editor.html?handy` erzwingt den Modus, weil sich „mit dem Finger bedient“ am Rechner nicht
    nachstellen lässt. **Am echten Handy ist das nicht geprüft** — nur im Browser bei 390 × 800
    und 800 × 360.

- **„Wach" heißt nicht „zu sehen": Chromium zeichnet nicht, wenn es das Fenster für verdeckt
  hält.** Gemeldet am 2026-11-28: angetippt, die Helligkeit ging hoch, aber auf der Wand blieb das
  Bild des Bildschirmschoners stehen, nichts reagierte sichtbar — und dazu kamen die Geräusche
  des Dashboards. Die App war wach (Zeitgeber, Eingaben und Ton laufen weiter), nur gezeichnet
  wurde nicht mehr; im Protokoll stand zur selben Minute, dass das Fenster den Vordergrund
  verloren hatte. Nachgestellt mit einem deckenden Fenster darüber: `requestAnimationFrame`
  liefert kein einziges Bild, Befehle kommen weiter an. **Was** das Fenster an dem Abend
  verdeckt hat, ist nicht geklärt — Aufwecken per Fernbefehl und per echtem Klick lief danach
  jedes Mal sauber. Drei Dinge stehen seitdem dagegen (`test/zeichnet-immer.test.js`):
  1. `disable-features=CalculateNativeWinOcclusion` und `backgroundThrottling: false` in
     `main.js`. Ein Kiosk-Fenster hat kein anderes Fenster, hinter dem es zu Recht ruhen dürfte.
  2. **Der Preis:** Dieselbe Erkennung ließ die Anzeige bei abgeschaltetem Panel ruhen. Das
     macht die Seite jetzt selbst — `body.panel-dunkel`, gesetzt, sobald die Blende zu und
     durchgelaufen ist, weggenommen beim ersten Öffnen.
  3. **Die Fernprüfung fragt, ob etwas zu SEHEN ist** (`sichtbarkeit` in
     `/api/geraet/zustand`), und ein Wechsel auf „versteckt" landet im Protokoll. Vorher meldete
     sie „alles in Ordnung", während auf der Wand das letzte Bild stand — sie fragte nur die
     Logik. Ein echtes Foto des Bildschirms macht `werkzeuge/bildschirmfoto.ps1`; über SSH
     allein geht das nicht (andere Sitzung), es braucht eine geplante Aufgabe mit `/it`
     (auf dem Panel angelegt als `hawallfoto`, schreibt `foto.png` in den Benutzerordner).
- **Panel einschalten braucht ECHTE Eingabe.** `SC_MONITORPOWER` mit `-1` allein hält nicht, und
  `SetCursorPos` hilft nicht: Es verschiebt den Zeiger, zählt für Windows aber nicht als
  Benutzereingabe und setzt den Leerlaufzähler nicht zurück. Am Gerät sah das so aus: Panel geht
  an, zeigt zwei Sekunden den Sperrbildschirm, wird wieder dunkel — ein Tastendruck dagegen ließ
  es an. `panel.js` speist die Eingabe deshalb über `mouse_event` ein und bekräftigt das
  Einschalten jede Minute erneut. Beim **Ausschalten** darf keine Eingabe erzeugt werden, sonst
  weckt der Abschaltbefehl den Bildschirm sofort wieder.
- **Rundruf nur mit Zeitgrenze.** `HWND_BROADCAST` stellt die Nachricht *jedem* Fenster einzeln
  zu, und `SendMessage` wartet dabei auf jede einzelne Antwort. Ein Fenster, das gerade nicht
  pumpt, haelt den Aufruf unbegrenzt fest. Gemessen am 2026-09-10 auf dem Entwicklungsrechner:
  `SendMessage` kam nach 25 Sekunden nicht zurueck, `SendMessageTimeout` mit `SMTO_ABORTIFHUNG`
  nach 55 Millisekunden. Auf dem Geraet friert das den dauerhaft offenen PowerShell-Prozess in
  diesem einen Aufruf ein; jeder weitere Ein- und Ausschaltbefehl reiht sich dahinter ein und
  wird nie ausgefuehrt -- von aussen nicht von 1.0.0 zu unterscheiden. `panel.js` verwendet
  deshalb ausschliesslich `SendMessageTimeout`, und `test/panel.test.js` misst die Dauer, statt
  nur den Text zu pruefen.

- **Kein Here-String im PowerShell-Vorspann.** Über die Standardeingabe erkennt PowerShell das
  Ende von `@'...'@` nicht: Es puffert alles Folgende als Text, führt nie etwas aus und beendet
  sich am Dateiende mit Code 0 — ohne Ausgabe, ohne Fehlermeldung. Das Panel wird dann nie
  abgeschaltet, und man sieht nur ein Display, das anbleibt. Genau das ist in 1.0.0 passiert.
  Alle Deklarationen in `panel.js` stehen deshalb einzeilig, der Prozess meldet seine
  Bereitschaft zurück, und bleibt die Meldung aus, fällt die App auf Einzelaufrufe zurück.
  `test/panel.test.js` prüft das gegen einen echten PowerShell-Prozess.
- **Die Einrichtungsoberfläche hat KEINEN Zugangsschutz — und das ist eine Entscheidung, kein
  Versehen.** Bis 1.0.16 lag sie hinter einem Zugangscode (Anmeldeseite, Sitzungs-Keks,
  Loopback-Ausnahme für das Panel selbst). Auf ausdrückliche Anweisung vom 2026-09-23 ist er
  entfernt: *„weg mit dem Zugangscode das ist ja eh nur ein Bastler Projekt."*
  **Was damit offen ist**, damit es niemand später für ein Übersehen hält: Jeder im selben Netz
  kann Dashboards ändern, die Anzeige bedienen und über `/api/ha/service` beliebige
  Home-Assistant-Dienste schalten — Licht, Heizung, **Hoftor**.
  **Was trotzdem nicht herausgeht:** das Home-Assistant-Token. `/api/config` liefert nur
  `hasToken`, und `test/server-offen.test.js` prüft die ganze Antwort gegen den Klartext des
  Tokens. Das ist der einzige Wert hier, mit dem jemand auch außerhalb des Netzes etwas anfangen
  könnte.
  Wer den Schutz zurückholen will, baut ihn **nicht** hier wieder ein, sondern davor — die
  richtige Grenze ist das Netz, nicht dieser Express-Prozess. Und halbe Reste sind schlimmer als
  beides: Eine Anmeldeseite ohne Prüfung dahinter sieht aus wie Schutz und ist keiner. Ein Test
  hält deshalb fest, dass nichts liegen geblieben ist.
- **Electrons `prevent-app-suspension` hält ein Modern-Standby-Gerät NICHT wach.** Gemessen am
  2026-09-22 auf dem Surface Go: In derselben Sekunde, in der das Panel abgeschaltet wurde,
  begann Connected Standby (Kernel-Power 506) — Setup-Server weg, SSH weg, zurück erst durch
  eine Berührung, zwei Minuten später (507). `powercfg /requests` sagte, warum:

  ```
  SYSTEM:    Keine.
  AWAYMODE:  <die App>
  ```

  Away Mode stammt aus der Zeit des klassischen S3-Schlafs und wirkt auf einem
  Modern-Standby-Gerät nicht; gebraucht wird eine **SYSTEM**-Anforderung. Electron bietet dafür
  keinen Weg — sein `prevent-display-sleep` würde zusätzlich den Bildschirm wach halten, also
  genau das Gegenteil. Deshalb setzt `control/panel.js` `ES_CONTINUOUS | ES_SYSTEM_REQUIRED`
  selbst, über den ohnehin offenen PowerShell-Prozess, **ohne** `ES_DISPLAY_REQUIRED`. Drei
  Dinge hängen daran: Die Zahl steht **dezimal** im Vorspann (PowerShell liest `0x80000001` als
  negativen Int32, und der Aufruf schlägt dann ohne Fehlermeldung fehl); die Anforderung hängt
  am **Thread** des PowerShell-Prozesses und wird deshalb regelmäßig bekräftigt; und es gibt
  **keinen Rückfall** auf einen Einzelaufruf — ein eigener Prozess wäre sofort wieder weg, und
  mit ihm die Anforderung. Wachgehalten wird ab Werk **ohne Ausnahme, auch im Akkubetrieb**, und die Einstellung
  `systemWachhalten` schaltet es ab.
  Das ist eine ausdrückliche Entscheidung und kein Versehen: Ein Wandpanel, dessen
  Weboberfläche nachts nicht antwortet, ist von einem kaputten nicht zu unterscheiden — und wer
  dann nachsehen will, muss hingehen. Der Preis steht im Protokoll (`akkuWarnen()` meldet den
  Wechsel, nicht jeden Takt): Am Akku entlädt sich das Gerät deutlich schneller. Abschaltbar ist es trotzdem, denn die richtige Antwort hängt am Gerät: Das Surface beherrscht
  „Standby mit verbundenem Netzwerk" — **am Netz** bleibt die Weboberfläche also auch im Schlaf
  erreichbar, und dann ist Schlafenlassen das Sparsamere. **Am Akku** wirft Windows das WLAN in
  einen tieferen Sparzustand, und nur Wachhalten hilft. Gemessen am 2026-09-23 auf dem Surface
  Go: auf Akku war der Setup-Server im Standby zwei Minuten lang tot.
  Eine Randnotiz, die Zeit spart: Die Vorlage hat dafür **keine Lösung**, auch wenn es dort so
  aussieht. `.scratch/aufwecken-und-echtes-ausschalten/spec.md` dort trägt den Status
  „erfasst, nicht entschieden, nicht gebaut". Prüfen lässt sich das Ganze nur am
  Gerät, mit `powercfg /requests` — unter **SYSTEM** muss die App stehen, nicht „Keine".
- **Eine Funktion, die niemand aufruft, ist dasselbe wie eine, die es nicht gibt.** In 1.0.4
  steckte `setSystemWach()` vollständig in `panel.js` — der Aufruf im Controller fehlte, weil
  ein abgebrochenes Bearbeitungsskript `controller.js` und `main.js` nie geschrieben hatte.
  Alle Tests waren grün, denn jeder prüfte nur seine eigene Hälfte; am Gerät zeigte
  `powercfg /requests` weiterhin „SYSTEM: Keine". Wo zwei Dateien zusammenspielen müssen,
  gehört ein Test auf die **Verbindung** dazu, nicht nur auf die Teile — `test/controller.test.js`
  prüft deshalb, dass jeder Takt `setSystemWach()` ruft, und liest `main.js` daraufhin, ob der
  Akkuzustand überhaupt hereingereicht wird.
- **Das Gerät schläft ein, weil der Bildschirm ausgeht — und die Lösung ist eine Zeile
  `powercfg`.** Der Weg dorthin hat zwei falsche Erklärungen und zwei Releases gekostet; beide
  stehen unten, damit sie niemand noch einmal geht.

  **Was gemessen wurde (2026-09-23, Surface Go, Windows 11 25H2 Build 26200):** Sobald die
  Nachtsperre das Panel abschaltete, war der Setup-Server **in derselben Sekunde** weg. Das
  Windows-Protokoll zeigt Kernel-Power **506** (Standby-Beginn) auf die Sekunde genau zu den
  Zeitpunkten, an denen `panelsteuerung.log` „Panel wird ausgeschaltet" schreibt — 07:09:56 und
  07:24:56. Das Abschalten des Bildschirms machte das Gerät leerlaufend, und die **Schlaffrist
  des Energieschemas** griff sofort.

  **Die Lösung:** `powercfg /change standby-timeout-ac|dc 0`, dazu `hibernate-timeout` und
  `monitor-timeout` (`control/energie.js`). Danach lag das Panel fünf Minuten dunkel, davon vier
  Minuten **ohne ein einziges Netzwerkpaket von außen** — danach antworteten Webserver *und*
  SSH, und im Windows-Protokoll steht für diesen Zeitraum **kein** Standby-Ereignis. Das Gerät
  hat nicht „überlebt", es ist gar nicht schlafen gegangen.

  Drei Punkte, die daran hängen:
  1. **Kein Merker, bei jedem Start neu setzen.** Ein Windows-Update oder ein Zurücksetzen des
     Schemas stellt die Fristen wieder her, und ein Merker würde genau dann lügen. Sechs Aufrufe
     beim Start kosten nichts. Nach einer erkannten Taktlücke wird zusätzlich nachgezogen.
  2. **Keine erhöhten Rechte nötig** — nachgemessen, nicht angenommen: Eine geplante Aufgabe mit
     `/rl limited` setzte den Wert von `0x12c` (fünf Minuten) auf `0x0`. Damit entfällt jeder
     UAC-Dialog.
  3. **Nachlesen statt dem Rückgabewert glauben.** `powercfg` kommt auch dann ohne Fehler
     zurück, wenn nichts steht; `setzen()` liest die Fristen danach zurück. Und die Auswertung
     liest **keine übersetzten Beschriftungen**, sondern die letzten beiden Hexwerte in fester
     Reihenfolge.

  **Sackgasse 1: `ES_SYSTEM_REQUIRED` (`panel.js`, `setSystemWach`).** Die Anforderung wird
  gestellt, `powercfg /requests` zeigt sie unter SYSTEM — und das Gerät schlief trotzdem. Sie
  verhindert den expliziten und den leerlaufbedingten Schlaf, aber nicht den Übergang, den das
  Abschalten des Bildschirms auslöst. Der Aufruf bleibt drin (er kostet nichts und deckt den
  Leerlauf-Fall), als *Erklärung* für die Erreichbarkeit ist er falsch. Nebenbei widerlegt:
  Electrons `prevent-app-suspension` landet auf diesem Build als **AUSFÜHRUNG**-Anforderung
  (`PowerRequestExecutionRequired`), nicht als Away Mode.

  **Sackgasse 2: `PlatformAoAcOverride = 0`, um Modern Standby abzuschalten.** Auf diesem Gerät
  **wirkungslos**, und zwar messbar: Wert gesetzt, Gerät neu gestartet, `powercfg /a` meldete
  Modern Standby unverändert als verfügbar. Microsoft hat die Wirkung in den neueren
  Windows-11-Builds entfernt. Dazu kennt die Firmware des Surface Go **kein S3** (`powercfg /a`:
  „Die Systemfirmware unterstützt diesen Standbystatus nicht") — ein anderer Schlafzustand wäre
  also ohnehin nicht dagewesen. Das hat 1.0.8 und 1.0.9 gekostet, samt eines UAC-Dialogs, der
  nichts bewirkt hätte. **Nicht wieder einbauen**; ein Test prüft, dass das Modul und der
  NSIS-Einschub draußen bleiben.
- **Ein stilles „false" ist kein Fehlerbericht.** `setSystemWach()` gab bei fehlendem Dauerprozess
  nur `false` zurück: kein Protokolleintrag, und die Einrichtungsseite meldete weiter „Das Gerät
  wird wachgehalten", weil sie den **Wunsch** anzeigte statt der Tatsache. Ein Haken, der nichts
  tut, ist schlimmer als ein Haken, der aus ist — man verlässt sich darauf. Jetzt trennt der
  Zustand `systemWach` (gewünscht) von `systemWachGestellt` (wirklich angefordert), und das
  Scheitern wird beim Wechsel protokolliert.
- **Der eigene Takt ist der einzige Zeuge für den eigenen Schlaf.** Während Connected Standby
  läuft nichts — kein Takt, kein Server —, und hinterher läuft alles wieder: Von außen ist das
  nicht von einem Absturz und nicht von einem WLAN-Problem zu unterscheiden, und am Gerät findet
  man keine Spur. `schlaflueckeMessen()` meldet deshalb jede Taktlücke über 20 Sekunden ins
  Protokoll und in den Zustand. `powercfg /requests` wäre genauer, **verlangt aber erhöhte
  Rechte** und fällt damit aus — die App läuft unelevert.
- **Eine einzige unmögliche Sperre hielt alle anderen auf.** Die Windows-Sperren hatten EINEN
  Merker für alle zusammen: Schlug eine fehl, wurde er nicht gesetzt — und dann lief auch der
  **Explorer-Neustart** nicht, der `DisableNotificationCenter` und `NoWinKeys` erst wirksam
  macht. Am Gerät sah das so aus: `AllowEdgeSwipe=0` stand in der Registry, die Wischgeste vom
  rechten Rand öffnete das Benachrichtigungscenter weiter, und im Protokoll stand eine Zeile
  über eine ganz andere Sperre.

  Schuld war genau eine, und sie ist **unmöglich**: `TaskbarDa` (Widget-Knopf) lässt sich auf
  **Windows 11 25H2 Build 26200 nicht schreiben**. Gemessen am 2026-09-23 auf dem Surface Go:
  `Get-Acl` gibt dem Konto am Schlüssel `Explorer\Advanced` **FullControl**, ein anderer Wert
  darin ließ sich anlegen und wieder löschen — nur dieser eine antwortet mit „Es wurde versucht,
  einen nicht autorisierten Vorgang auszuführen". Windows schützt ihn einzeln. Er ist deshalb
  **draußen** und nicht „wird nochmal versucht": Ein Panel, dessen Taskleiste ohnehin versteckt
  ist, hat keinen Widget-Knopf zu verstecken.

  Seitdem wird **jede Sperre einzeln gemerkt** (`control/kiosksperren.js`), und „nicht möglich"
  ist ausdrücklich **kein offener Posten** — weder für den nächsten Start noch auf der
  Statusseite. Eine Warnung, die bei jedem Start wiederkommt, liest nach dem dritten Mal
  niemand mehr, und dann geht die echte darin unter.
- **Nichts aus einem `Policies`-Zweig. Zweimal gemessen, zweimal geglaubt, einmal trotzdem
  wieder eingebaut.** `HKCU\Software\Policies` und
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Policies` geben dem Benutzerkonto nur
  **`ReadKey`**; Vollzugriff haben allein SYSTEM und die Gruppe Administratoren — und die App
  läuft unelevert. In 1.0.16 standen dort trotzdem `DisableNotificationCenter` und `NoWinKeys`,
  und am Gerät stand zweimal „Zugriff verweigert" im Protokoll.

  **Der Grund, warum die Messung das Gegenteil sagte, ist die eigentliche Lehre:** Geprüft wurde
  über SSH — und **OpenSSH gibt einem Administratorkonto ein volles Token ohne UAC-Filterung**
  (`IsInRole(Administrator)` ist dort `True`). Die Sperre ließ sich in der SSH-Sitzung setzen und
  scheiterte in der App. Wer etwas an der Registry prüft, das die App später setzen soll, prüft
  es **unelevert** — sonst prüft er ein anderes Programm.
  `istPolicyPfad()` gibt es deshalb als Funktion und nicht als Kommentar: Ein Test hält die Liste
  frei davon, und ein Kommentar hat es beim zweiten Mal nicht verhindert.
- **Die Windows-Taste allein lässt sich nicht per Registry abfangen.** `NoWinKeys` nimmt nur den
  **Kombinationen** die Wirkung (Win+A, Win+C, Win+X); die nackte Windows-Taste öffnet weiter
  das Startmenü, und ein globales Tastenkürzel darauf lässt Windows nicht zu. Windows' eigene
  Antwort wäre „Zugewiesener Zugriff" — Administratorrechte und ein Gerät, das auf ein einziges
  Programm festgelegt ist. Beides geht hier nicht.
  Was bleibt: Startmenü und Benachrichtigungscenter sind **Ausklappfenster** und schließen sich
  von selbst, sobald sie den Fokus verlieren. `control/vordergrund.js` holt ihn zurück. Drei
  Dinge hängen daran:
  1. **Nur bei versteckter Taskleiste.** Läuft eine Wartung, ist die Leiste absichtlich da, und
     wer davor steht, will an Windows — ihm den Fokus zu nehmen wäre das Gegenteil von Hilfe.
     Dieselbe Regel gilt für `control/wintasten.js`, das die **Kombinationen** (Win+M, Win+D,
     Win+A, Win+E …) über `globalShortcut` schluckt: Windows vergibt eine Tastenkombination an
     den Prozess, der sie zuerst anfordert, und das braucht keine Rechte. Zwei Vorteile gegenüber
     der Registry, die schwerer wiegen als der Umstand: Es **bleibt nichts liegen**, wenn die App
     abstürzt (eine Registry-Sperre hinterließe ein Gerät, auf dem Win+E nicht mehr geht und
     niemand weiß, warum), und es braucht **keinen Explorer-Neustart**. `Super+M` und `Super+D`
     stehen in der Liste an erster Stelle: Sie legen den nackten Desktop frei.
     **Zehn von sechzehn gibt Windows nicht her** — am 2026-09-23 auf Build 26200 gemessen, und
     zwar ausgerechnet Win+A und Win+N für das Benachrichtigungscenter. Durchgekommen sind
     Win+M, Win+D, Win+E, Win+R, Win+S und Win+Q. Die reservierten sind in der Liste
     **gekennzeichnet**, damit die Protokollzeile dafür eine *Auskunft* ist und keine Warnung:
     Vorher stand dort eine Warnzeile mit zehn Namen, das liest sich wie ein Fehlschlag und ist
     der Normalfall — und eine Warnung, die immer kommt, bringt einem bei, das Protokoll zu
     überfliegen. Angefordert werden sie trotzdem alle: Auf einem anderen Build kann es anders
     sein, und eine Liste, die aufgibt, bevor sie es versucht hat, ist eine Vermutung.
     Was **unerwartet** scheitert, ist weiterhin eine Warnung.
  2. **Eine Bremse.** Auf dem Sperrbildschirm lässt sich das Fenster nicht nach vorne holen;
     ohne Bremse rennt der Rückholer endlos gegen Windows an. Nach einer Häufung gibt er eine
     halbe Minute Ruhe und schreibt **eine** Zeile, nicht eine pro Versuch.
  3. **Entschieden wird im Modul, gehandelt in `main.js`.** Das Modul kennt kein Electron und
     keinen Zeitgeber — nur so ist die Bremse prüfbar, ohne eine halbe Minute zu warten.
  4. **Der erste Erfolg steht im Protokoll, die folgenden nicht.** Ohne diese eine Zeile gibt es
     keinen Beleg, dass der Rückholer jemals etwas tut — er arbeitet lautlos, und „lautlos" ist
     von „gar nicht" nicht zu unterscheiden. Genau daran ist `setSystemWach()` schon einmal
     unbemerkt vorbeigelaufen. Eine Zeile pro Vorgang wäre Lärm: Beim Bedienen von Windows
     passiert es dauernd.
- **Die Taskleiste wird versteckt, nicht zugedeckt.** Der Kiosk-Modus legt sich nur *über* sie;
  auf einem Touch-Gerät holt eine Wischgeste vom unteren Rand sie darüber, und ein
  Explorer-Neustart oder eine Anmeldung bringt sie ohnehin zurück. `AllowEdgeSwipe=0` nimmt der
  Geste die Wirkung, aber nur ihr. Deshalb versteckt `panel.js` das **Fenster** der Leiste
  (`ShowWindow(SW_HIDE)` auf `Shell_TrayWnd`, dazu jede `Shell_SecondaryTrayWnd`), und der
  Wächter schaltet bei **jedem Takt** nach — dieselbe Nachschalt-Logik, mit der das Panel
  nachts dunkel bleibt. Drei Dinge hängen daran:
  1. **Sichtbar heißt raus aus dem Kiosk-Modus**, und zwar *mit* dem Vollbild: `setKiosk(false)`
     allein lässt das Fenster im Vollbild, und die Leiste bliebe zugedeckt — von außen sieht das
     aus, als hätte das Einblenden nicht funktioniert. Das Fenster zieht sich danach auf
     `workArea` zusammen, also auf den Bildschirm ohne den Streifen der Leiste.
  2. **Der Kiosk-Modus wird nur beim Wechsel angefasst.** Alle fünf Sekunden neu gesetzt,
     flackert das Fenster und zieht den Fokus an sich; anders als die Leiste bringt Windows es
     nicht von selbst durcheinander.
  3. **Nichts davon steht in der Registry.** Es gibt keinen gespeicherten Zustand, der ein Gerät
     unbrauchbar zurücklassen könnte: Ein Neustart legt eine frische, sichtbare Leiste an. Das
     ist der Rettungsanker, wenn die App abstürzt, während die Leiste versteckt ist —
     `Strg+Alt+Q` gibt sie ausdrücklich zurück, `dispose()` bewusst **nicht** (beim Update ist
     der nackte Desktop gewollt).
- **Die `appId` bleibt `de.max.augsburgwalldisplay` — sie ist kein Name, sie ist eine
  Identität.** Beim Umbenennen des Projekts am 2026-09-23 (aus „Augsburg Wall Display" wurde
  „HA Wall Eurasburg") wurde alles Sichtbare geändert: `name`, `productName`, Repo, Titel,
  Markenfläche, Dateiname des Installers. Die `appId` **nicht**, und das ist Absicht:
  electron-builder führt daran den Deinstallations-Eintrag und den Update-Pfad. Wer sie ändert,
  bekommt beim nächsten Update **keinen** Fehler, sondern eine **zweite** Installation neben der
  alten — und die alte startet weiter mit, streitet um Port 8788 und schaltet am Panel mit.
  Dasselbe gilt für `productName` mit einer zweiten Falle: Daraus leitet Electron
  `app.getPath('userData')` ab, also `%APPDATA%\<productName>`. Dort liegen Zugangsdaten,
  Dashboards und Bilder. Eine Umbenennung ohne **Mitnehmen dieses Ordners** startet die App wie
  frisch installiert: keine Home-Assistant-Verbindung, keine Dashboards, und am Panel sieht es
  aus wie ein Totalverlust.
- **Die Blende hat ZWEI Wege hinein, und der zweite ist der wichtigere.** Sie macht den
  Übergang zwischen „Panel an" und „Panel aus" — ohne sie schaltet die Nachtsperre die
  Hintergrundbeleuchtung mitten im Bild ab, und beim Aufwachen steht das volle Dashboard von
  einem Bild auf das andere da. Auf einer Wand fällt der **Sprung** auf, nicht das Abschalten.
  1. **Der Zustand der Steuerung.** `abschiedEinlegen()` lässt das Panel beim Kippen noch 2,5 s
     an und meldet `abschied`; die Anzeige blendet in dieser Zeit aus. Das verschiebt nur den
     *Zeitpunkt* — an `decide()` ändert es nichts, und das muss so bleiben.
  2. **Eine Berührung.** Die weckt die Beleuchtung **sofort** (echte Eingabe, siehe `panel.js`),
     aber die Steuerung erfährt das erst beim nächsten Takt — bis zu **fünf Sekunden** später.
     Wer nur auf den Zustand hört, zeigt dem, der gerade angefasst hat, fünf Sekunden Schwarz —
     also *schlimmer* als ohne Blende. Deshalb blendet der `pointerdown`/`keydown`-Handler
     selbst auf. Wer zuerst merkt, gewinnt.

  Zwei Dinge sind leicht zu übersehen: Die Blende braucht `pointer-events: none`, sonst
  verschluckt sie den ersten Tipp — genau den, der aufwecken soll. Und die **Dauer** kommt aus
  dem Zustand (`abschiedMs`), nicht aus dem CSS: eine zweite Zahl dort läuft beim nächsten
  Ändern auseinander, dieselbe Lehre wie bei `TOR_TAKT` und `HVAC_ANIMATIONEN`. Ansehen ohne
  Gerät: `.scratch/uebergaenge/blende-probe.html`.
- **Eine Wartung, die niemand schließt, verdeckt genau den Ausfall, den sie ankündigen
  sollte.** Vor einem Update meldet die App eine Wartung an das Add-on
  [Wartungsmelder](https://github.com/Max6025/Hawall-Addons) (Uptime Kuma hat dafür keine
  REST-API, und die Zugangsdaten sollen den HA-Host nicht verlassen). Ohne das ist jedes Update
  für die Überwachung ein Ausfall: Die App beendet sich, der Installer läuft, das Gerät startet
  neu — Statusseite rot, Alarm, jedes Mal. Vier Dinge hängen daran:
  1. **Strategie `single`, nicht `manual`.** Eine manuelle Wartung bleibt offen, bis jemand sie
     schließt. Bleibt das Gerät nach einem misslungenen Update aus, sagt die Statusseite
     freundlich „in Wartung" — und niemand sieht nach. Mit einem Fenster läuft sie aus, und der
     Alarm kommt verspätet statt nie. Geschlossen wird trotzdem ausdrücklich; das Fenster ist
     das Fangnetz, nicht der Weg.
  2. **Erst merken, dann melden.** Der Schlüssel wird vor dem Melden in den Speicher gelegt und
     erst nach dem Beenden entfernt — genau dazwischen liegt `updater.install()`, und was danach
     geschrieben würde, wird nie geschrieben.
  3. **Das Ende erkennt der eigene Webserver, nicht die App.** „Die App läuft" wäre ein Urteil
     über sich selbst; `gesundAbwarten()` fragt deshalb `/api/gesundheit` — genau das, was die
     Überwachung von draußen sieht. Und beharrlich (`abschliessenWiederholt`), weil Home
     Assistant länger bootet als das Panel.
  4. **Gemeldet wird in `controller.wartung()`**, nicht bei den Aufrufern. Es gibt drei Wege
     dorthin, und einer davon (der Knopf auf der Einstellungsseite) läuft über den Server und
     ginge an `main.js` vorbei. Drei Meldestellen wären drei Stellen, an denen eine vergessen
     wird — gemerkt hätte man es erst, wenn eine Wartung vor Ort Alarm auslöst.

  Ohne eingetragene Adresse ist der Melder **still**: kein Fehler, keine Verzögerung beim
  Update. Die Überwachung ist eine Zugabe, und ein Panel muss ohne sie genauso laufen.
- **Die Beschreibung einer Wartung steht auf einer Statusseite, die andere lesen.** Der erste
  Entwurf lautete „Jemand steht am Gerät: Die Taskleiste ist freigegeben und die Anzeige
  pausiert für 5 Minuten. Begonnen 23.09., 14:12." — und hatte damit drei Fehler in einem Satz:
  1. **Innenjargon.** „Taskleiste freigegeben" beschreibt die Innereien dieser Anwendung. Wer
     auf eine Statusseite schaut, will wissen, was für **ihn** nicht geht.
  2. **Die Uhrzeit doppelt.** Uptime Kuma zeigt das Zeitfenster als eigenes Feld direkt
     darunter an. Dieselbe Angabe zweimal, und die zweite stimmt nicht mehr, sobald sich etwas
     verschiebt.
  3. **Der Merker sichtbar als Maschinenkram.** Er *muss* in der Beschreibung stehen — eine
     Wartung in Uptime Kuma hat kein weiteres Textfeld —, also ist er jetzt ein Satz:
     „Automatisch eingetragen und automatisch entfernt (`<schlüssel>`)." Das sagt dem Leser
     sogar etwas. Die alte Klammer-Schreibweise wird weiter **gelesen**, sonst bleiben
     Wartungen von vorher für immer stehen.

  Tests prüfen die Beschreibung auf Uhrzeiten, auf Innenjargon und darauf, dass das Wort
  „erreichbar" vorkommt — ohne das beantwortet sie die einzige Frage nicht, die jemand hat.
- **Eine Wartung ohne zugeordnete Monitore unterdrückt keinen einzigen Alarm.** Sie ist dann
  angelegt, in der Liste sichtbar — und wirkungslos; dasselbe gilt für eine fehlende
  Statusseiten-Zuordnung. Das Add-on macht nach dem Anlegen deshalb immer beide Zuordnungen,
  und sein `GET /selbsttest` prüft ausdrücklich, ob die eingetragenen Monitornamen in Uptime
  Kuma überhaupt **existieren**. Das ist der Fehler, der sonst unentdeckt bleibt, weil alles
  gelingt. Der Knopf „Verbindung prüfen" auf der Einstellungsseite geht dafür **vom Panel aus**
  und über dieselbe Adresse und denselben Schlüssel wie später das Update — eine Prüfung aus
  dem Browser des Einrichtenden wäre grün und bewiese nichts.
- **`$('x')` liefert `null`, und der Zugriff darauf bricht den GANZEN Seitenaufbau ab.** Ein
  Tippfehler in einer ID genügt, und die Einstellungsseite lässt sich nicht mehr bedienen —
  ohne dass etwas nach einem Fehler aussieht. `test/setup-seiten.test.js` vergleicht deshalb
  jede gerufene ID mit der Seite, und zwar für **alle** Seitenpaare, die es findet: Eine von
  Hand gepflegte Liste ließe ausgerechnet die neue Seite ungeprüft. IDs, die das Skript selbst
  erzeugt (der Editor baut seine Einstellungsfelder vollständig in JS), zählen mit — ein Test,
  dem man nicht glaubt, wird abgeschaltet statt gelesen.
- **`sc.exe` übersetzt die Beschriftungen, aber nicht die Werte.** Auf deutschem Windows 11
  25H2 steht dort `STATE : 4  RUNNING` und `START_TYPE : 2   AUTO_START` — die englischen Marken
  bleiben, und für einen fehlenden Dienst kommt Rückgabecode **1060**. `control/sshdienst.js`
  liest deshalb die **Zahlen** und den **Code**, nie einen übersetzten Text. Das ist derselbe
  Fallstrick, der `modernstandby.js` zwei Releases gekostet hat: Dort wurde auf „nicht
  vorhanden" geprüft, das Gerät sagte „nicht gefunden", und die Antwort war `null` statt `false`.
  Ein Test verfremdet die englischen Wörter absichtlich und erwartet dieselbe Antwort — sonst
  beweist er nicht, dass es wirklich an den Zahlen hängt.
- **Der SSH-Dienst ist auf der Statusseite nie ein FEHLER, auch wenn er ganz fehlt.** Das Panel
  funktioniert ohne SSH vollständig: Anzeige, Weboberfläche, Home Assistant. Ein 503 würde die
  Überwachung nachts Alarm schlagen lassen für etwas, das niemandem auffällt — nach dem dritten
  Fehlalarm glaubt niemand mehr der Anzeige. Auffallen soll es trotzdem, denn SSH ist der Weg,
  auf dem man ohne Hingehen an das Gerät kommt; sonst merkt man den Ausfall genau dann, wenn man
  ihn braucht.
  **Reparieren kann die App ihn nicht** — einen Dienst zu starten braucht erhöhte Rechte. Was
  sie kann, ist **lesen**, und das reicht: `werkzeuge/ssh-dienst-reparieren.ps1` setzt in
  Abschnitt **H** die Wiederherstellung (`sc failure` plus `sc failureflag 1`), damit ein Absturz
  sich selbst heilt. Am 2026-09-23 gemessen: `sc qfailure sshd` meldete `RESET_PERIOD 0` und
  **keine Aktionen** — der Dienst lief, stand auf Automatisch, und wäre er abgestürzt, hätte ihn
  niemand neu gestartet. Ohne `failureflag 1` greift die Wiederherstellung außerdem nur bei
  einem **Absturz**, nicht wenn sich der Dienst mit einem Fehlercode beendet — der häufigere
  Fall, etwa bei kaputter `sshd_config`.
  Abschnitt H läuft **immer**, auch bei laufendem Dienst. Die Schritte 1–7 werden übersprungen,
  sobald sshd läuft („Nur anfassen, was nicht läuft") — und dort stand bisher der Starttyp. Wer
  nur einen laufenden Dienst hatte, bekam die Absicherung deshalb nie; dasselbe frühe Aussteigen
  hat schon die erste Fassung dieses Skripts unbrauchbar gemacht.
- **`/api/gesundheit` ist für eine Überwachung von außen gedacht — und gibt deshalb fast nichts her.**
  Sie ist für eine Überwachung von außen gedacht (Uptime Kuma), und die kann sich nicht
  anmelden. Hängt sie hinter dem Code, meldet die Überwachung ab dem Tag, an dem einer gesetzt
  wird, dauerhaft „down" — aus dem falschen Grund. Drei Dinge hängen daran:
  1. **Der Pfad steht genau einmal als Zeichenkette** im Quelltext. Zwei Kopien laufen beim
     nächsten Umbenennen auseinander, und das fällt erst der Überwachung auf — Wochen später.
  2. **Jedes Feld ist eine Preisgabe.** Raus gehen Stufe, Version und die *Titel* der
     auffälligen Prüfungen — keine Adressen, keine Entitäten, kein Protokoll, kein Token. Ein
     Test prüft die Antwort gegen eine feste Feldliste und gegen konkrete Fremdwerte.
  3. **Nur `fehler` ist 503.** `hinweis` und `unbekannt` liefern 200: Ein fehlendes
     Unterdashboard darf niemanden nachts aus dem Bett holen, und nach dem dritten Fehlalarm
     glaubt niemand mehr der Anzeige — dieselbe Lehre wie bei der Überfällig-Warnung der
     Tor-Karte.

  Das Schlüsselwort `HAWALL-OK` steht **wortwörtlich** im Körper, weil die Überwachungsart
  „HTTP(s) - Keyword" Text sucht und nicht Struktur. Wer es umbenennt, muss die Überwachung
  nachziehen.
- **Die Signatur kannte die fremden Entitäten einer Karte nicht — und die Live-Verbindung hat
  das verdeckt.** `letzteAnzeigeEntitaeten` (der Live-Filter) sammelte auch `gridEntity`,
  `solarEntity` und Co. ein; `zustandsSignatur()` las dagegen nur `entity_id` je Layout-Eintrag.
  Folge: Eine Änderung am Netzbezug kam über die Live-Verbindung an und löste einen Neuaufbau aus
  (die setzt `aufbauErzwingen`) — über den **Abruf-Takt** dagegen nicht. Fällt die Live-Verbindung
  aus, wird die Energiekarte erst neu gezeichnet, wenn zufällig irgendeine *andere* Karte etwas
  meldet. Beide Seiten kommen jetzt aus **einer** Funktion, `kartenEntitaeten()`; ein Test
  vergleicht sie gegen die Entitäts-Felder, die der Editor schreibt.
  Und die Lehre aus der Fehlersuche dazu: Am Gerät gemessen meldeten die drei Energie-Sensoren in
  **15 Sekunden keine einzige** Änderung (143 Live-Meldungen von anderen Entitäten kamen durch),
  und `sensor.netzbezug` wechselte im Abstand von **120 Sekunden**. Wer hier „die Karte ist
  langsam" hört, misst zuerst, wie oft die Quelle überhaupt etwas sagt.
- **Die Energiekarte ist ein NABENSTERN, und die Nabe ist keine Zierde.** Seit 1.0.27 steht in
  der Mitte ein Ring mit einem Blatt und einer Prozentzahl, darum herum Haus oben, Netz rechts,
  Solar unten, Wallbox links, Batterie auf der Diagonale links unten. Vorlage war die Ansicht
  einer Wallbox-App, die der Nutzer ausdrücklich so haben wollte. Was daran Entscheidung ist und
  nicht Geschmack:
  1. **Die Prozentzahl ist der Eigenanteil** (`edEigenanteil()`): wie viel von dem, was
     verbraucht wird, **nicht** aus dem Netz kommt. Sie rechnet auf den **gesamten** Verbrauch,
     Haus *und* Auto — deshalb reicht die Karte `verbrauchW` neben `hausW` herein. Wer sie aus
     dem Hausrest rechnete, bekäme ausgerechnet beim Laden einen Wert, der gut aussieht und
     falsch ist. Drei Fälle, die leicht untergehen: Haus 0 W ergibt **keinen** Anteil (`null`,
     nicht 0 % — 0 % behauptet „alles gekauft", und gekauft wurde gar nichts), mehr Netzbezug als
     Verbrauch wird auf 0 begrenzt (kommt vor, sobald die Batterie lädt), und ohne Netzsensor ist
     er unbekannt, nicht 100 %.
  2. **Die Wallbox hängt an der NABE, nicht mehr unter dem Haus** — und damit muss ihr Strom aus
     dem Hauswert **heraus** (`hausRestW`). Sonst zählt die Grafik ihn zweimal, und die Summe der
     abgehenden Leitungen ist größer als die der zufließenden: „Haus 7,9 kW" neben „Auto 7,4 kW"
     bei 8 kW Solar. `Math.max(0, …)` ist dabei kein Schönheitsmittel — die beiden Zähler messen
     an verschiedenen Stellen und nicht in derselben Sekunde.
  3. **Gerade Leitungen mit einem Richtungsdreieck**, keine wandernden Punkte. Eine leuchtende
     Leitung zwischen Netz und Nabe kann Bezug **oder** Einspeisung heißen, und das ist der
     Unterschied zwischen Geld ausgeben und Geld verdienen; die Punkte sagten das nur über ihre
     Laufrichtung, und die sieht man im Vorbeigehen nicht. Die Bewegung läuft über die
     **Deckkraft** des Dreiecks (Grafikeinheit, kein JavaScript), die **Dauer** hängt an der
     Leistung, und bei `prefers-reduced-motion` steht es still.
  4. **Eine Zahl steht nur an einem Knoten, an dem etwas fließt.** Der graue Ring sagt schon,
     dass hier gerade nichts passiert; „0 W" an fünf Knoten gleichzeitig ist Zahlensalat. Der
     Wert trägt die **Farbe seines Knotens** — bei fünf Knoten der Unterschied zwischen Lesen
     und Suchen.
  5. **Höchstens ZWEI Zeilen unter einem Knoten**, und die Richtung hängt mit im Namen
     („Netz · Bezug"). Als dritte Zeile stand sie zuerst auf derselben Grundlinie wie der Name —
     gedruckt las man „BEEZTUZG", und ein Test hätte das nie bemerkt, denn beide Texte waren da.
     Mit drei Zeilen reicht der Wallbox-Knoten außerdem in den Batteriering hinein, und zwar nur
     bei dem, der beides hat.
  6. **Die Batterie sitzt weiter außen als die anderen** (Faktor 1,35, 130°). Auf derselben Bahn
     lag ihr Ring genau in dem Streifen, in dem der Wallbox-Wert steht. In der Probe gesehen,
     nicht ausgerechnet.
  7. **Die Höhe wird gerechnet** (`edAusschnitt()`), nicht gesetzt. Vorher standen dort zwei
     feste Zahlen: Wer keinen Solarsensor hatte, bekam unten ein leeres Drittel geschenkt — und
     weil die Zeichnung auf die Höhe eingepasst wird, wurde alles andere dafür kleiner.
  8. **0 W ist ein Wert, kein fehlender Knoten.** Eine Wallbox, die gerade nicht lädt, bleibt zu
     sehen; `Number(null)` ist 0, also entscheidet `!== undefined` (dieselbe Falle wie in
     `akkuStufe()`).

  Ansehen: `.scratch/energiekarte/probe.html` — `?gross` zeigt zwei statt vier Spalten (die
  Beschriftungen sind das erste, was bei kleinen Karten unlesbar wird), `?suche=batterie` nur die
  passenden Fälle. Die Probe lädt das **echte** Modul und das **echte** CSS: Bis 1.0.21 lagen
  dort Kopien, und eine Probe, die eine Kopie ansieht, beweist nichts über das, was ausgeliefert
  wird. Seitlich hat der Ausschnitt Luft (`-ED_RAND … ED_B+ED_RAND`) — „Netz · Einspeisung" lief
  vorher von x=−16 bis 144 bei einem viewBox von 0 bis 400 und wurde links abgeschnitten.
- **Der Hausverbrauch wird gerechnet — außer man trägt einen Sensor ein.** Die Vorgabe bleibt die
  Rechnung (Solar + Netzbezug − Einspeisung ± Batterie): Nur so summieren sich die Leitungen auf
  den Knoten in der Mitte, und zwei Wahrheiten nebeneinander sind sich nie einig. Wer aber einen
  Hausverbrauchs-Sensor **hat**, ist damit besser bedient: Die Rechnung kennt nur die
  eingetragenen Zähler, ein Strang ohne Zähler fehlt ihr. Deshalb gewinnt eine ausdrückliche
  Angabe. Der Sensor geht durch dieselbe Einheiten-Prüfung wie die anderen vier — ein kWh-Zähler
  dort wäre derselbe Fehler an einer neuen Stelle.
- **Die Energiekarte zeigt LEISTUNG (W), nicht ENERGIE (kWh) — und hat das jahrelang nicht
  gesagt.** Der Vorschlag-Knopf im Editor las `energy/get_prefs` von Home Assistant aus und trug
  ein, was dort steht: die kWh-**Zähler** (`stat_energy_from`). Ein Zählerstand von 1234 kWh
  erschien dann als „1,23 kW" — eine Zahl, die aussieht wie eine Leistung, sich langsam bewegt
  und nichts bedeutet. Im Kleingedruckten stand „ggf. Leistungssensor statt Statistik-ID
  nachtragen", und genau das geht unter: Der Knopf hat gefüllt, es sah fertig aus.
  1. **Die Karte prüft die Einheit** und schreibt einen Satz statt einer Zahl, die lügt — mit
     Kennung und Einheit des Sensors.
  2. **Der Vorschlag-Knopf sucht Leistungssensoren** (`/api/entities` liefert dafür `einheit`
     und `klasse` mit) und lässt leer, was er nicht findet. Ein leeres Feld ist ein sichtbares
     „fehlt noch", ein falsch gefülltes eine stille Lüge.
  3. **Die Batterie wird NICHT geraten.** Am Gerät durchprobiert: `battery.?power` trifft einen
     Handy-Akku, `akkuleistung` den Speicher des *zweiten* Hauses — beide Anlagen hängen in
     derselben HA-Instanz. Aus einem Sensornamen lässt sich nicht ableiten, in welchem Haus er
     steht, und ein falscher Batterieknoten geht auch in die Hausverbrauchs-Rechnung ein.
- **Eine Klasse ohne CSS-Regel ist genauso tot wie eine Regel ohne Klasse.** Beim Umbenennen der
  Diagramm-Konstanten traf das Suchmuster auch Zeichenketten: Aus dem SVG-Kommando `M` am Anfang
  eines Pfads wurde `ED_M` (der Browser verwirft so einen Pfad **stillschweigend** —
  `getTotalLength()` gab 0, und die Karte zeigte Knoten ohne eine einzige Leitung), und aus
  `class="ed-symbol"` wurde `class="ed-edSymbol"` (Element da, Gestaltung weg). Beides ohne
  Fehlermeldung. `test/energiediagramm.test.js` vergleicht deshalb die Klassen im JS mit den
  Regeln im CSS **in beide Richtungen** und prüft jeden Pfadstring gegen `^M…`.
- **Was in `.scratch/karten-design/vorschau.html` fehlt, wird nicht angesehen.** Die Energiekarte
  stand dort nicht — und ist deshalb jahrelang ungeprüft ausgeliefert worden. Wer einen
  Kartentyp ändert, trägt ihn dort ein, samt der Optionen, die er braucht.
- **Auf dem Sperrbildschirm greift kein einziger Fluchtweg.** Die Tipp-Geste erreicht das
  Dashboard nicht (der Sperrbildschirm liegt davor), globale Tastenkuerzel laesst Windows dort
  nicht durch, und der Schalter in der Weboberflaeche braucht einen Server, der beim Aufwachen
  noch nicht antwortet. Wer aufweckt, hat sonst fuenf Sekunden bis zum naechsten Abschalten.
  Deshalb pausiert `powerMonitor`s `resume` und `unlock-screen` die Steuerung automatisch zwei
  Minuten. Diese Automatik nicht entfernen -- ohne sie sperrt das Geraet den Nutzer aus.
- **Beruehrung eines dunklen Panels feuert kein powerMonitor-Ereignis.** Weder `resume` noch
  `unlock-screen` -- es gab ja weder Standby noch Entsperrung. Der Controller schaut deshalb
  zusaetzlich auf `powerMonitor.getSystemIdleTime()`, hereingereicht als `idleSeconds`. Nur
  gepruft, wenn ohnehin abgeschaltet wuerde: Das Einschalten wackelt mit dem Mauszeiger
  (`panel.js`), und das wuerde sich sonst selbst als Benutzereingabe zurueckmelden.
- **Nachts wird WIRKLICH abgeschaltet, und deshalb weckt nur der Leerlaufzähler.** Das
  Nachtschwarz der Vorlage (ein Overlay über einem weiter leuchtenden Panel) gibt es hier
  nicht mehr; Begründung und Folgen stehen vollständig in
  [ADR 0002](docs/adr/0002-nachts-wirklich-aus.md). Die eine Zeile, die man dabei übersieht:
  Die Leerlauf-Prüfung in `tick()` läuft **nur, wenn ohnehin abgeschaltet würde**. Ohne diese
  Bedingung meldet sich das Mauszeiger-Wackeln aus `panel.js` als Benutzereingabe zurück, und
  die Steuerung hält sich selbst am Leben.

- **Der Bildschirmschoner ist der RUHEZUSTAND, nicht die Ausnahme.** Das ist die Umkehrung
  gegenüber der Vorlage und die häufigste Fehlerquelle beim Lesen dieses Projekts — die
  vollständige Begründung steht in
  [ADR 0003](docs/adr/0003-schoner-ist-der-ruhezustand.md). Vier Punkte sind nicht verhandelbar:
  1. **`sollSchonen()` antwortet mit JA, solange keine Bedienung bekannt ist**, und
     `letzteBedienung` startet bei `0`, nicht bei `Date.now()`. Das sieht aus wie ein
     vergessener Sonderfall und ist der Kern der Sache.
  2. **Er schaltet NICHTS am Panel.** Darüber entscheidet allein `decide()`.
  3. **Die Helligkeit läuft über `helligkeitAnpassen()`**, das den *gesamten* Zustand liest,
     nicht das letzte Ereignis. Nach dem Wegfall von Nachtschwarz und Abwesenheit ist der Schoner
     dort im Moment der einzige Grund zu dimmen — wer einen zweiten hinzufügt, rechnet ihn
     dort aus und nicht am Schoner vorbei.
  4. **Bedienung wird auf `pointerdown` und `keydown` gemessen, NIE auf `mousemove`.**
  Er läuft **nur auf dem Panel** (`IM_PANEL`): In der Live-Ansicht würde er dem, der von
  unterwegs nachsieht, genau das verdecken, wofür er die Seite geöffnet hat.

- **Der Schoner räumt beim Hinlegen auf — hinter sich, wo es niemand sieht.** Wer abends auf
  dem Unterdashboard „Heizung" nachgesehen hat, fand morgens das Unterdashboard „Heizung" vor
  und musste erst auf „zurück" tippen. Auf einem Tracker-Dashboard zweimal, weil dort noch die
  Verlaufslinie der letzten Woche lag und die Karte auf die ganze Woche gezoomt war.
  `hinterDemSchonerAufraeumen()` nimmt den Verlauf weg und wechselt aufs Hauptdashboard.
  Vier Dinge hängen daran:
  1. **ERST `schoner.zeigen()`, DANN aufräumen.** Umgekehrt sieht man den Wechsel: einen
     Augenblick das Hauptdashboard, dann den Schoner. Er liegt auf `z-index: 9990` und deckt
     alles ab — hinter ihm ist der Wechsel unsichtbar, davor nicht.
  2. **`navigateTo()` darf `letzteBedienung` nicht anfassen.** Sonst verbirgt sich der Schoner
     im selben Augenblick wieder, in dem er sich hinlegt — das Panel hätte sich selbst geweckt,
     jede Nacht. Es setzt nur `letzteBedienungAufUnterdashboard`, und das ist eine andere Uhr.
  3. **Unabhängig von `rueckkehrSekunden`.** Die Einstellung beantwortet eine andere Frage: Wie
     lange darf ein Unterdashboard stehen bleiben, *während* jemand davorsteht? Wer dort 0
     einträgt, will nicht weggeschaltet werden, solange er hinsieht — beim liegenden Schoner
     sieht per Definition niemand hin. `rueckkehrPruefen()` steigt beim liegenden Schoner
     weiterhin aus; zwei Stellen, die gleichzeitig zurückwechseln, wären ein Wettlauf.
  4. **`trackerVerlaufAus()` legt keine Landkarte an.** Von außen gerufen hätte
     `ensureTrackerMap()` sonst eine Leaflet-Karte in einem unsichtbaren Container erzeugt, nur
     um nichts daraus zu entfernen — bei jedem Hinlegen, auf einem Gerät, das nie ein
     Tracker-Dashboard gesehen hat.

  Nebenbei: In `rueckkehrPruefen()` stand seit Anfang an der Kommentar „liegt der Schoner, ist
  die Rückkehr sein Job" — und diesen Job hat nie jemand gemacht. Ein Ausstieg, der auf eine
  Zusage verweist, die niemand einlöst, ist derselbe Fall wie eine Funktion, die niemand aufruft.
- **Die Karten des Schoners werden bei JEDER Prüfung nachgezogen, nicht nur beim Hinlegen.**
  In `schonerPruefen()` stand zuerst ein früher Ausstieg, sobald sich die Sichtbarkeit nicht
  änderte. Die Karten entstanden dadurch genau einmal — beim Start, als noch kein einziger
  Zustand abgerufen war. Auf der Wand stand daraufhin dauerhaft die Entitäts-ID statt des
  Namens und ein Strich statt des Wertes, und zwar ohne dass irgendetwas nach einem Fehler
  aussah. Teuer ist das Nachziehen nicht: `schonerKartenBauen()` vergleicht eine Signatur über
  Zustände und Attribute und baut nur bei echter Änderung neu. Ohne Zustände baut es
  **gar nichts** — eine Fläche voller Striche ist schlechter als die alten Karten.
- **`buildCard()` braucht auf dem Schoner dieselben Optionen wie auf dem Dashboard.** Fehlt
  `namen`, steht dort die Entitäts-ID statt des kurzen Namens aus der Entitätsregistrierung;
  fehlt `settings`, ist jede im Editor gesetzte Einstellung wirkungslos — eingestellt, ohne
  Wirkung, ohne Fehler. Dasselbe gilt für `apiBase`, `statesById`, `akzent` (Sensorfarben) und
  `torZeiten`. Wer `render()` um eine Option ergänzt, ergänzt `schonerKartenBauen()` mit.
- **Die Sensoren des Schoners stehen auf einem ANDEREN Dashboard.** `letzteAnzeigeEntitaeten`
  filtert die Live-Verbindung nach dem gerade angezeigten Layout — die Entitäten des Schoners
  fielen damit heraus, und ausgerechnet die Fläche, die am längsten zu sehen ist, zeigte Werte,
  die sich stundenlang nicht rührten. `schonerLayout` gehört deshalb mit in die Menge, und eine
  Live-Meldung baut bei liegendem Schoner **ihn** neu statt des verdeckten Dashboards.
- **Die Unterleiste teilte sich auf einem Tracker-Dashboard die Höhe mit der Landkarte — und
  stand oben.** `.unterleiste` hat `flex: 1`, die Tracker-Ansicht auch, und im DOM stand die
  Leiste **vor** der Karte. Auf dem Gerät sah das so aus: eine bildschirmhohe Uhr über einer
  halb so großen Landkarte. Gemessen mit `.scratch/tracker/probe.html`: Streifen **421 px oben**,
  Karte 385 px darunter. Jetzt steht die Leiste im DOM **nach** der Tracker-Ansicht und bekommt
  über `body.tracker-an` eine feste, schmale Höhe — 94 px unten, Karte 644 px.
  Zwei Dinge hängen daran: `render()` läuft auf einem Tracker-Dashboard **nicht**, die Leiste
  trägt also noch die Karte des vorher gezeigten Dashboards (deshalb die Regel für `:empty` —
  sonst reserviert eine leere Leiste 11vh für nichts). Und die Probe misst nur richtig, wenn
  das **Browserfenster** 1280×854 ist: `vh` rechnet auf den Viewport, nicht auf einen Kasten
  darin — der erste Anlauf zeigte 21 px Knopfhöhe statt 44.
- **Die Zeitraum-Knöpfe des Trackers waren 23 px hoch.** Mit `1.2vh` Schrift und `0.6vh`
  Polsterung sind das auf dem Panel keine drei Millimeter — mit dem Finger trifft man das nicht,
  und danebengetippt heißt dort „anderer Zeitraum geladen". Jetzt 44 px und eine Mindesthöhe,
  die einer Fingerkuppe entspricht. Dazu **„Verlauf aus"**: Eine Sieben-Tage-Linie verdeckt
  genau die Auskunft, um die es geht — wo das Tier *jetzt* ist —, und der Kartenausschnitt bleibt
  auf der ganzen Woche stehen. Der Knopf erscheint erst, wenn wirklich eine Linie liegt, und
  ein zweites Tippen auf den aktiven Zeitraum tut dasselbe.
  Dabei aufgefallen: `trackerActiveRangeBtn` war **beides** — „schon verdrahtet"-Merker und
  aktiver Zeitraum. Wer den Verlauf ausschaltet, hat keinen aktiven mehr, und beim nächsten
  Aufruf wären alle Knöpfe ein zweites Mal verdrahtet worden: ein Tippen, zwei Abrufe.
- **Die Kartenfläche des Schoners hat dasselbe Raster wie der Editor: 4 Spalten, 6 Zeilen.**
  Die erste Fassung hatte 6×6 (vom Abschiedsschirm der Vorlage übernommen); am Gerät nahmen die
  Karten dann nur zwei Drittel der Breite ein. Die Karten kommen aus
  einem Unterdashboard und bringen von dort **beides** mit: Größe *und* Platz
  (`grid-column: 4 / span 3`). Mit weniger Spalten zeigt das ins Leere — der Browser hängt
  stillschweigend weitere Spalten an, und was dahinter liegt, steht außerhalb des Bildschirms.
  Am 2026-09-14 sah das auf der Wand der Vorlage so aus: eine riesige Karte und daneben der
  Streifen einer zweiten. Die Lösung ist **nicht**, den Platz wegzuwerfen — dann sieht der
  Schoner anders aus als das, was im Editor angeordnet wurde, und die Regel wird unerklärbar.
  `schonerSpanne()` schneidet nur noch als Fangnetz und **schiebt herein statt zu beschneiden**:
  Eine Karte, die schmaler gemacht wird, verliert ihren Inhalt; eine, die ein Feld weiter links
  liegt, nicht. Die Zahlen stehen in `SCHONER_SPALTEN`/`SCHONER_ZEILEN` **und** in
  `dashboard.css`; ein Test vergleicht beide, weil ein Auseinanderlaufen keinen Fehler ergibt,
  sondern genau diesen Rand.

- **Der dritte Dashboard-Typ „Status" richtet sich NICHT ein — er sucht sich die Dienste
  selbst.** Das ist die Entscheidung dahinter und keine Faulheit: Eine Übersicht, die man von
  Hand nachpflegen muss, zeigt genau den Dienst nicht, den man gestern dazugehängt hat — und
  das fällt an dem Tag auf, an dem er ausfällt. Sieben Punkte hängen daran:
  1. **Erkannt wird am ZUSTAND, nicht am Namen** (`statusMonitore()`). `up`/`down`/`pending`/
     `maintenance` sind Rohwerte und bleiben englisch, auch auf einem deutschen Home Assistant;
     übersetzt wird erst in der Oberfläche. Die *Kennung* dagegen wird aus dem übersetzten
     Namen gebildet (`_antwortzeit` gegen `_response_time`) und ist damit sprachabhängig.
     Dieselbe Lehre wie bei `sc.exe`: die Werte lesen, nie die Beschriftungen. Antwortzeit und
     Verfügbarkeit kommen aus der **Einheit** (`ms`, `%`), aus demselben Grund.
  2. **Geschwister werden über den PRÄFIX gesucht**, nicht über „eine Kennung, die genau ein
     Wort länger ist". `_verfugbarkeit_30_tage` sind drei Wörter, `_response_time` zwei — der
     erste Anlauf prüfte auf gleiche Länge und fand auf einem englischen Home Assistant keinen
     einzigen Nachbarn, warf also jeden Monitor weg. Ein Test stellt beide Sprachen nach.
  3. **Eine Gruppe ist eine Überschrift, kein Dienst.** Meldet ein Geschwister den Rohwert
     `group`, fällt der Eintrag raus: Als Kachel wäre er eine Zeile, die immer grün ist und
     nichts überwacht — und er verfälscht „x von y erreichbar" in beide Richtungen.
  4. **Die Sammel-Entität wird an ihrer FORM erkannt** (`statusSammler()`), nicht an ihrer
     Kennung: ein Sensor mit den Attributen `alle`, `kuma`, `integrationen`, `hardware`. Wer
     sie umbenennt, verliert sie deshalb nicht. Sie ist mehr wert als die Monitore allein — eine
     hängende Integration und ein Gerät, das sich nicht meldet, stehen in Uptime Kuma nirgends.
     Fehlt sie, zählen die Monitore selbst; **„in Wartung" ist dabei keine Störung**, sonst
     schlägt die Seite Alarm, wenn jemand angekündigt daran arbeitet.
  5. **Das Raster wird gerechnet** (`statusRaster()`), nicht an `auto-fill` abgegeben. Das füllt
     die Breite und schiebt den Rest nach unten aus dem Bild — auf einer Wand sieht niemand,
     dass es unterhalb der Kante weitergeht. Spalten und Zeilen kommen aus der Anzahl und dem
     **gemessenen** Seitenverhältnis der Fläche; eine feste Spaltenzahl wäre bei 6 Diensten eine
     leere Wand und bei 60 ein Gitter aus Streifen.
  6. **Hier darf Farbe Fläche sein** — die eine Ausnahme von [ADR 0004](docs/adr/0004-farbe-als-akzent-statt-als-kachelfarbe.md).
     Auf einer Karte konkurriert eine eingefärbte Fläche mit dem Wert darauf; hier **ist** die
     Farbe die Aussage. In der Probe nachgestellt (`?weit`, alles auf ein Fünftel): Ein Balken
     von sieben Pixeln ist dort anderthalb Pixel breit und damit nicht vorhanden, die getönte
     Fläche bleibt. Grün ist schwächer getönt als Rot — „alles in Ordnung" soll ruhig aussehen.
  7. **Nichts gefunden ist NICHT „alles in Ordnung".** Ein grüner Haken über einer leeren Fläche
     ist die gefährlichste Anzeige von allen: Er sagt „geprüft", und geprüft wurde nichts. Genau
     so sähe ein kaputter Erkennungsweg aus, deshalb steht dort ein eigener Text.

  Die Seite meldet ihre Entitäten über `statusEntitaeten()` an den Live-Filter — dieselbe Rolle
  wie `kartenEntitaeten()` bei den Karten. Ohne das trägt `letzteAnzeigeEntitaeten` noch das
  vorher gezeigte Dashboard, und ausgerechnet die Meldung „ein Dienst ist ausgefallen" fällt
  durch. Antwortzeit und Verfügbarkeit stehen bewusst **nicht** drin: Die ändern sich bei jedem
  Ping, und die Seite würde sich dauernd neu bauen, um eine Zahl zu drehen, die niemand von der
  Wand abliest.

  Umgeschaltet wird in **`ansichtUmschalten()`** — an einer Stelle, und dort werden alle drei
  Ansichten angefasst. Mit zwei Typen reichte ein if/else; mit dreien müsste sonst jeder Zweig
  an die beiden *anderen* denken, und der, der es vergisst, legt zwei Ansichten übereinander.
  Ansehen: `.scratch/statusseite/probe.html` — `?fall=viele` (60 Dienste), `?fall=leer`,
  `?hell`, `?weit`. Die Probe **misst nach**, ob es wirklich auf einen Bildschirm passt
  (`scrollHeight` gegen `clientHeight`), statt es zu behaupten.
- **Hinter einer Statuskachel steckt ein Balken — und jedes Feld ist ein ZEITABSCHNITT, keine
  Prüfung.** Angetippt zeigt eine Kachel, wie es dem Dienst in den letzten 24 Stunden ergangen
  ist: der Balken, Antwortzeit und Verfügbarkeit, die Kurve der Antwortzeit und die letzten
  Wechsel. Vorbild war die Statusseite von Uptime Kuma. Der eine Unterschied dazu ist der
  wichtigste Satz hier: **Dort ist jedes Feld eine einzelne Prüfung.** Die Reihe gibt es bei uns
  nicht — Home Assistant speichert nur die *Änderungen* eines Zustands, nicht jeden Ping.
  `statusBalken()` teilt deshalb die Zeit in gleich lange Abschnitte und färbt jeden nach dem
  **schlechtesten** Zustand darin. Das steht auch so dran („Letzte 24 Stunden", nicht „letzte 20
  Prüfungen"): Ein Balken, der etwas anderes zählt, als seine Beschriftung sagt, ist schlimmer
  als keiner. Der Tausch lohnt sich — ein Ausfall von drei Minuten färbt sein Feld, egal wie oft
  dazwischen geprüft wurde; zwischen zwei Prüfungen wäre er verschwunden. Fünf Punkte:
  1. **Nichts bekannt ist NICHT „erreichbar".** Ein graues Feld, und bei durchgehend grauem
     Balken ein Satz dazu. Ein grünes Feld für einen Zeitraum, aus dem kein Verlauf vorliegt,
     wäre eine Behauptung über etwas, das niemand gemessen hat.
  2. **Der Zustandsverlauf geht über DIESELBE Route** wie der Zahlenverlauf, nur mit `text=1`.
     `parseFloat('up')` ist NaN — ohne diesen Zweig kam die Reihe leer zurück, und von außen war
     das nicht davon zu unterscheiden, dass Home Assistant keinen Verlauf hat. Zwei Routen für
     denselben Abruf liefen beim nächsten Umbau auseinander.
  3. **Es ist DASSELBE Fenster wie bei den Kartendetails** (`detailLaeuft.art === 'status'`).
     Damit gibt es die 30-Sekunden-Uhr, Escape, Tippen daneben und das Zumachen durch den
     Bildschirmschoner umsonst. Ein zweites Fenster wäre ein zweiter Satz Fluchtwege, und einer
     davon würde vergessen.
  4. **Die Kurve baut `detailVerlaufSvg()`** — dieselbe mit Zeitachse und Tippstrich. Sie hier
     nachzubauen wäre eine zweite Wahrheit. Sie ist nur **niedriger** (19vh statt 26vh): Dort ist
     sie der Inhalt, hier steht sie zwischen Balken, Kennzahlen und Ereignissen. Mit 26vh ragten
     die letzten Zeilen unter die feste Fensterhöhe — in der Probe nachgemessen
     (`scrollHeight` gegen `clientHeight`), nicht geschätzt. Aus demselben Grund höchstens
     **vier** Ereignisse.
  5. **Die Ereignisliste zeigt nur Wechsel.** Home Assistant meldet denselben Zustand auch dann
     noch einmal, wenn sich nur ein Attribut gerührt hat — bei einem Monitor die Antwortzeit,
     also ständig. Zweihundert Zeilen „Erreichbar" beantworten keine Frage.

  Beide Abrufe nehmen **denselben** Zeitraum (`STATUS_DETAIL_STUNDEN`): Ein Balken über 24
  Stunden neben einer Kurve über sechs wäre ein Fenster, das zwei Zeiträume nebeneinanderstellt,
  ohne es zu sagen. Die Probe (`.scratch/statusseite/probe.html`) hat das Fenster mit, samt
  einem erfundenen Ausfall von drei Minuten vor drei Stunden — dem Fall, an dem man sieht, ob
  ein Feld ihn trägt oder verschluckt.
- **„Keine Daten" zu melden, obwohl welche dastehen, ist der schlechtere Fehler.** Der Balken
  hinter einer Statuskachel war auf dem Gerät durchgehend grau, darunter stand „Für diesen
  Zeitraum liegt kein Verlauf vor". Zwei Dinge steckten dahinter, und das zweite ist die
  eigentliche Lehre:
  1. **Der Server schickte das Feld als `z`, die Anzeige las `zustand`.** Jeder Punkt fiel durch
     den Filter. Nichts war kaputt — beide Seiten meinten nur verschiedene Namen. Die Modultests
     sahen es nicht (jede Hälfte war für sich in Ordnung), und die **Probe sah es auch nicht,
     weil sie ihre Daten erfand** und dabei `zustand` schrieb: Sie prüfte damit nicht den Weg,
     sondern sich selbst. `test/server-verlauf.test.js` geht ihn jetzt ganz — was der Server
     liefert, geht dort direkt in `statusBalken()`, und ein umbenanntes Feld macht den Balken
     grau, worauf der Test anschlägt.
  2. **Der jetzige Zustand kommt immer dazu**, mit `last_changed` als Zeitpunkt. Liegt der
     Verlauf vor, ändert das nichts — sein letzter Punkt sagt dasselbe. Fehlt er (der Recorder
     hebt ihn nicht auf, hat gerade aufgeräumt, Home Assistant antwortet nicht), wäre die Seite
     sonst voller „unbekannt", obwohl die Entität weiß, was gerade ist und seit wann.
     Zwei Bedingungen, beide in der Probe durchgefallen, bevor sie dastanden: `last_changed` muss
     **bekannt** sein (sonst wäre die Annahme „gilt schon den ganzen Zeitraum", und ein Balken,
     der aus nichts durchgehend grün wird, ist genau die Anzeige, vor der die graue Fläche
     schützen soll), und es muss **neuer** sein als der letzte Punkt des Verlaufs — fällt es auf
     denselben Zeitpunkt wie ein Wechsel, verdrängt es ihn, und ein Ausfall von drei Minuten
     verschwand spurlos. Der Rettungsanker ist für einen *fehlenden* Verlauf da, nicht zum
     Nachbessern eines vorhandenen.
- **Eine Kurve ohne Werteachse ist eine Form.** `detailWerteachse()` setzt den höchsten und den
  tiefsten Wert an den linken Rand der Zeichnung. Im Fenster hinter einer Statuskachel stand die
  Größenordnung sonst **nirgends**: Dort gibt es keine Tiefst-/Mittel-/Höchstwerte darunter wie
  bei einer Messkarte, nur den aktuellen Wert. Zwei Zahlen, nicht fünf — eine volle Skala mit
  Hilfslinien kostet Höhe, die auf einem Wandpanel die Kurve selbst braucht, und der Tippstrich
  beantwortet den Rest genauer. Dabei bekam die Zeichnung einen eigenen Kasten (`.dt-plot`), der
  die Höhe **einmal** trägt: Vorher stand sie am SVG, und Tippstrich und Werteachse mussten sie
  nachbauen — dieselbe Falle wie bei `TOR_TAKT`.
- **Tractive soll selbst sagen, warum es ablehnt.** Die Meldung lautete pauschal „E-Mail oder
  Passwort falsch", und zurück kam: *„sagt angeblich, das Passwort sei nicht korrekt, obwohl es
  korrekt ist."* Damit war die Fehlersuche zu Ende, denn die Meldung behauptete etwas, das sie
  nicht wissen kann. Jetzt steht dort Tractives eigener Text samt Code (`8001, SECURITY`) und
  der HTTP-Status. Dazu zwei Hinweise, die den häufigsten Fall abdecken: ein **Leerzeichen am
  Rand** des Passworts wird benannt (abgeschnitten wird es nicht — es könnte dazugehören), und
  wer sich bei Tractive mit **Apple oder Google** anmeldet, hat dort gar kein Passwort.
  Und die Anmeldung ist von der Trackerliste **getrennt**: Vorher lagen beide in einem `try`,
  und scheiterte die Liste, stand „Anmeldung fehlgeschlagen" auf dem Schirm — wer sein Passwort
  kennt, sucht dann an der falschen Stelle. Die Zugangsdaten werden gespeichert, sobald die
  Anmeldung durch ist; die Liste darf einzeln danebengehen.
- **Karten brauchen mehr als ihren Zustand, und das steht an einer Stelle.** `kartenZusatz()`
  in `dashboard.html` holt Verlauf, Vorhersage, Mülltermine und Energiequellen. Zwei Flächen
  bauen Karten — das Dashboard und der Bildschirmschoner —, und die zweite Fläche holte in
  der Vorlage anfangs nur den Verlauf: Eine Müllkarte zeigte dort immer „Keine Termine
  gefunden", obwohl im Unterdashboard alles richtig eingestellt war. Wer einen Kartentyp mit eigenen Daten
  ergänzt, ergänzt ihn dort — zwei Kopien dieser Liste laufen beim nächsten Typ wieder
  auseinander.
- **Die Mülltermine-Karte beantwortet „wann, und welche Tonne" — in DIESER Reihenfolge.**
  Bis 1.0.24 war es umgekehrt, und das war falsch: Gemeldet als *„man erkennt nicht auf Anhieb,
  an welchem Tag das jetzt ist, steht relativ klein in der Ecke"*. Gemessen in
  `.scratch/detailfenster/probe.html` bei echter Kartengröße (1229×120): Tag **10 px**,
  Tonnennamen **22 px**, Bildunterschrift **10 px** — der Tag war genau so groß wie die
  kleinste Schrift auf der Karte, und er saß als Chip in der Ecke.
  Der Grund für den Umschwung: Tonnennamen sind **lang** („Restabfall · Papierabfall ·
  Verpackungstonne") und deshalb von weitem ohnehin erkennbar; ein Datum ist **kurz** und
  verschwindet. Jetzt ist der Tag die größte Schrift (23cqmin), die Tonne die zweite (14cqmin),
  und den Chip gibt es nicht mehr — dieselbe Auskunft zweimal ist Rauschen.
  **Dabei gefunden:** `.waste-art` setzte `13cqmin` und wirkte **nie**. `.card .value` hat zwei
  Klassen und gewinnt mit `23cqmin`; die Tonnennamen rendern deshalb seit immer mit 22 px statt
  mit den vorgesehenen 12. Eine Regel, die nie greift, ist dasselbe wie keine — dieselbe Lehre
  wie bei `gauge.baseColor`. Die Größe steht jetzt unter `.card.type-waste .value.waste-art`.
  **Seit 1.0.52 steht der Tag NEBEN dem Symbol**, nicht mehr in einer eigenen Zeile darunter.
  Gemeldet mit Foto: *„beim Kalender ist die Schrift abgeschnitten"* — im Weihnachtsdesign
  (niedrigere Zeilen, größere Schrift) lief die Tonnenzeile unter den Namen. Der Wunsch dazu:
  *„Mittwoch 02.12. neben den Mülleimer in die Höhe und den Rest weiter oben. Die Schriftart
  kleiner zu machen, ist nicht so meine."* Fünf Stockwerke auf zwei Rasterzeilen waren eines zu
  viel, und die Symbolzeile war halb leer. Gilt in beiden Designs — es ist dasselbe Markup.
  Was **davon unberührt bleibt** (und der Weg dorthin, zur Einordnung): Ganz früher war der
  **Kartenname** die größte Schrift — aus zwei Metern las man „Mülltermine" und sonst nichts.
  Seitdem gilt dieselbe Anatomie wie bei jeder anderen Karte, nur die Rangfolge von Tag und
  Tonne hat sich mit 1.0.25 gedreht. Drei Punkte hängen weiterhin daran:
  1. **Gruppiert wird nach TAGEN** (`wasteTage()`), nicht nach Einträgen. In Crespina fahren
     dienstags zwei Tonnen zusammen — als Einzelzeilen frisst das die halbe Karte und sieht
     aus wie ein Fehler. Die Einstellung „wie viele" zählt seitdem Tage.
  2. **Die Farbe der nächsten Tonne wird der Kartenakzent.** Eine Tonne erkennt man an ihrer
     Farbe, lange bevor man den Namen liest; ein Punkt von zwölf Pixeln leistet das nicht.
     Gesetzt wird `--kachel-akzent` — nicht `background`, siehe [ADR 0004](docs/adr/0004-farbe-als-akzent-statt-als-kachelfarbe.md).
  3. **Heute und morgen färben ein** (`wasteBald()`) — seit 1.0.25 die Tagzeile statt des
     Chips. Bis übermorgen ist es eine Information, heute ist es eine Aufgabe.
  Und: `new Date('2026-09-14')` ist **UTC**-Mitternacht. Westlich von Greenwich ist das der
  13. September, und die Tonne stünde einen Tag zu früh auf der Karte — derselbe Fallstrick wie
  bei Ganztages-Einträgen aus einem Kalender. `wasteDatum()` liest ein reines
  Datum deshalb als **lokale** Mitternacht; ein Zeitpunkt mit Uhrzeit bringt seine Zone selbst mit.
- **Die Zahl sagt WAS, das Zeichen sagt WO.** Zwei Temperaturkarten sahen gleich aus, und
  der Unterschied zwischen innen und außen stand nur in der Bildunterschrift — der kleinsten
  Schrift auf der Karte. Beim Luftdruck liegen die Werte innen und außen sogar fast gleich.
  `ortErmitteln()` gibt Temperatur-, Luftdruck-, Feuchte- und Sensorkarten (`ORT_TYPEN`)
  einen Ort, und der wird an der **Form** erkennbar gemacht, nie an der Farbe: Haus oder Sonne
  oben links, ein Chip „INNEN" (Ring) bzw. „AUSSEN" (gefüllt), und dieselbe Silhouette groß
  und blass hinter dem Wert. Die Silhouette ist das, was aus fünf Metern trägt. Farbe
  scheidet aus, weil die Temperaturkarte ihren Akzent schon nach dem Wert färbt — „blau"
  hieße dann kalt *oder* draußen. Geraten wird ab Werk aus Name und Kennung, „außen" vor
  „innen" („Aussenwand Wohnzimmer" misst draußen); eine Einstellung gewinnt immer, auch
  „Keine Angabe".
  **Einstellen** lässt sich der Ort zusätzlich bei **Wind, Regen und Ringkarte**
  (`ORT_TYPEN_WAHL`) — **geraten** dort ausdrücklich nicht. Der Unterschied ist die ganze
  Entscheidung: Diese drei gibt es nur draußen, ein selbsttätiges „AUSSEN" wäre Rauschen und eine
  Änderung, um die niemand gebeten hat. Auf dem **Bildschirmschoner** ordnet die Silhouette
  dagegen die Fläche — man sieht aus fünf Metern, welche Karte nach draußen gehört, ohne eine
  Zahl zu lesen. Weil eine Schoner-Karte ein eigener Layout-Eintrag ist, gilt die Einstellung
  auch nur dort; es braucht keinen Sonderfall im Code.
  Der Chip der **Ringkarte** liegt in der Ecke und nicht in `.gauge-content`: Dort stehen Titel
  und Wert übereinander in der Mitte, und er schob sich auf den Titel — in der Probe
  nachgemessen, die Rechtecke überlappten.
  Das Außen-Zeichen ist eine **Sonne**, keine Tanne mehr: Ein Baum ist erst über den Umweg
  *Baum → Natur → draußen* ein Ortszeichen, und als blasse Silhouette trägt ein Kreis mit
  Strahlen weiter als eine schmale Baumspitze, weil er in jede Richtung Fläche hat.
  Prüfen mit `.scratch/karten-design/ort-probe.html?weit` — die Frage ist
  nicht, ob es gut aussieht, sondern ob man es aus der Entfernung erkennt. `?ohne` zeigt
  zum Vergleich, wie es vorher war.
- **Das Kartensymbol darf groß und blass in den Hintergrund** (`symbolHintergrund`), dieselbe
  Fläche, die sonst das Ortszeichen benutzt. Anlass war die Wasseruhr: Drei Karten mit Litern
  und Kubikmetern sehen aus wie drei beliebige Zahlen — mit einem Tropfen dahinter erkennt man
  aus der Entfernung an der **Form**, worum es geht, bevor man die Zahl liest. Vier Punkte:
  1. **Der ORT gewinnt.** Er sagt *wo* gemessen wird, das Symbol nur *was*; beides übereinander
     wären zwei blasse Zeichnungen an derselben Stelle — aus fünf Metern ein Fleck.
  2. **Gezeichnet wird DASSELBE Symbol wie oben links**, gemerkt in `benutztesSymbol`. Jeder
     Kartenzweig reicht seinen eigenen Standard herein; die Reihenfolge „eigene Wahl >
     HA-Symbol > Typ > Domäne“ am Ende noch einmal nachzubauen hieße, sie ein zweites Mal zu
     schreiben — und beim nächsten Kartentyp liefe sie auseinander.
  3. **Angeboten nur bei `SYMBOL_HG_TYPEN`** (dieselbe Liste wie der Ort). Auf einer Lampen-
     oder Tor-Karte liegen unter dem Wert Bedienelemente, und die Zeichnung läge darunter
     durch. Die Liste steht im Renderer, nicht im Editor: Zwei Listen wären eine Einstellung,
     die angeboten wird und nichts tut.
  4. **Ab Werk aus**, anders als beim Ort. Eingeschaltet würde sie jede bestehende Messkarte
     stillschweigend ändern — und neue Standardwerte ändern bestehende Anzeigen.

  Das eingebaute Zeichen ist ein **Strich**, das aus Home Assistant eine **Fläche**: Ein Strich
  von zwei Einheiten im 24er-Raster wird auf Kartenhöhe gezogen zum Balken, deshalb dünner im
  CSS. Beide Fälle stehen in `.scratch/karten-design/vorschau.html` (`wasser.*`), samt dem
  Konflikt mit dem Ort.
- **Karten-Einstellungen leben an genau zwei Stellen.** `settingsFieldsForType()` in
  `editor.js` entscheidet, welche Felder ein Typ bekommt; `buildCard()` in
  `dashboard-render.js` liest sie. Wer eine Einstellung nur an einer der beiden Stellen
  anlegt, bekommt keinen Fehler, sondern ein Feld ohne Wirkung — in der Vorlage war
  `gauge.baseColor` so über Monate tot. Die vollständige Bestandsaufnahme steht in
  `.scratch/karten-einstellungen/spec.md`, samt der Punkte, die bewusst **nicht** gebaut
  wurden und warum.
- **Neue Standardwerte ändern bestehende Anzeigen.** Die Nachkommastellen sind deshalb
  standardmäßig leer und lassen den Wert unverändert. Wer hier später auf „zwei Stellen ab
  Werk" umstellt, ändert stillschweigend jede Karte, die seit Jahren so hängt.

- **`el.hidden` allein blendet hier nichts aus.** Der Browser bringt `[hidden] { display: none }`
  nur im Benutzeragenten-Stylesheet mit, und das verliert gegen **jede** Regel in
  `dashboard.css` — schon gegen eine Klassenregel mit `display: flex`. Genau so stand der
  Zurück-Knopf auf dem Hauptdashboard und die Termin-Anzeige als leerer Glaskasten oben
  rechts, obwohl beide auf `hidden` standen. Deshalb steht ganz oben in `dashboard.css` ein
  `[hidden] { display: none !important; }`. Wer diese Zeile entfernt, bricht jede
  Sichtbarkeitssteuerung, die über `hidden` läuft — und zwar lautlos.
- **Das Symbol einer Klima-Karte muss zeigen, was die Anlage TUT.** Vorher trug sie immer
  dasselbe Symbol — auch ausgeschaltet stand dort ein Kühlsymbol, und aus dem Vorbeigehen las
  man das Gegenteil der Wahrheit. Die Bewegung ist dabei keine Spielerei: Sie unterscheidet
  „läuft gerade" (`hvac_action`) von „ist eingestellt" (`state`). Steht die Flamme still,
  heizt die Anlage nicht — das steht sonst nirgends auf der Karte.
- **`.as-text` trägt Markdown-Regeln, keine Farbannahmen.** Die Klasse kam vom Ankunftsschirm
  der Vorlage, der einen fest dunklen Hintergrund hatte; heute benutzt sie nur noch die
  Ankündigungsbox, und die ist themenabhängig. Eine pauschale Hell-Regel auf `.as-text` machte
  die Fettschrift dort dunkel auf dunkel. Farbregeln dafür immer auf den Container scoped
  (`.notify-box .as-text …`), nie auf `.as-text` allein.
- **Der Neuaufbau läuft nur bei echter Änderung** (`zustandsSignatur()` über die Entitäten
  *dieses* Dashboards, Zustand **und** Attribute — eine Klimaanlage ändert beim Verstellen der
  Zieltemperatur nur ein Attribut). Erst dadurch sind fünf Sekunden Abfragetakt bezahlbar.
  **Folge:** Alles, was sich ohne Zustandsänderung ändert — abgelaufene Zwischenspeicher für
  Verlauf, Vorhersage, Mülltermine — muss selbst `aufbauErzwingen = true` setzen, sonst holt
  niemand die frischen Daten ab und die Diagramme frieren lautlos ein.
- **Geschaltetes wird sofort angezeigt** (`zustandVorwegnehmen()`), nicht erst wenn Home
  Assistant den neuen Zustand meldet — bei einer Klimaanlage dauert das mehrere Sekunden, und
  bis dahin drückt man ein zweites Mal. Der vorweggenommene Wert ist eine **Annahme**; der
  nächste Abruf überschreibt ihn. Falsch liegt er nur, wenn der Befehl gar nicht ankam — und
  das meldet der Knopf ohnehin mit einem Kreuz.
- **Beide Themes prüfen, nicht nur das dunkle.** Das Dunkle war entworfen, das Helle nur
  abgeleitet — und es fiel an jeder Stelle auseinander, an der eine Farbe **fest auf Weiß**
  stand: weißer Glanz auf weißem Glas, ein Akzent, der Weiß war, ein schwarzer Schlagschatten
  als Schmutzfleck. Vor allem aber blieb der **Seitenhintergrund dunkel** (`pageBgGradient`
  gilt für beide), während der Text auf Dunkel umgestellt wurde. Deshalb gibt es jetzt
  `pageBgGradientLight` und `cardShadowLight`. Alles, was über `color-mix(… var(--text) …)`
  gerechnet ist, kippt von allein mit und braucht keine Sonderregel — feste `rgba(255,255,255,…)`
  brauchen immer eine. Ansehen mit `.scratch/karten-design/vorschau.html?hell`.
- **Die Ankündigung hat zwei Lagen und einen Weg dazwischen** (seit 1.0.59 außerdem drei
  Stufen — siehe ganz oben in dieser Liste). Vollbild (auffällig,
  Hintergrund abgedunkelt, Dashboard gesperrt) und Leiste (eine Zeile unten, Dashboard wieder
  bedienbar, die Karte dort weicht). Die Lage der Box wird in **Pixeln aus der echten
  Geometrie** gesetzt — gemessen an der Karte in der Unterleiste, nicht an der Leiste selbst,
  sonst landet sie breiter als das, was sie ersetzt. Nach einer Fenstergrößenänderung muss
  `notifyGeometrie()` neu laufen, sonst steht sie an der alten Stelle.
- **Sichtbarkeit gehört an den Container, nicht an die Einzelteile.** Die Ankündigungs-Box
  bestand aus einem SVG-Rahmen und einem Text, die beide per Animation mit `forwards`
  eingeblendet wurden. Das Ausblenden nahm nur den dunklen Hintergrund weg — Rahmen und Text
  standen weiter auf der Wand, obwohl die Entität längst leer war. Wer eine Überlagerung
  ausblendet, schaltet `opacity` **und** `visibility` am Container; Teile, die sich selbst
  eingeblendet haben, blenden sich nicht von selbst wieder aus.
- **Wer etwas über allem anzeigt, muss die Stapelhöhen kennen.** Der Bildschirmschoner liegt
  auf `z-index: 9990`, die Ankündigungs-Box auf 9998 — sie KANN also über ihm stehen. Ob sie
  es tut, entscheidet seit 1.0.59 die Stufe (`plan()`), nicht die Stapelhöhe. In der Vorlage lag die Box auf 80 und war damit während
  jedes Termins vollständig zugedeckt: Sie funktionierte, nur sah sie niemand. Das ist hier
  besonders leicht zu wiederholen, weil der Schoner die meiste Zeit liegt.
- **„Leer" ist mehr als leer.** Home Assistant liefert `unknown`/`unavailable`, Menschen
  schreiben `-`, `keine` — und vertippen sich: Auf dem Gerät stand `unknow` ohne das letzte
  `n`. Mit einer Prüfung nur auf `unknown` hätte dieses Wort bildschirmfüllend an der Wand
  gestanden. `ankuendigungsText()` sammelt diese Fälle an einer Stelle; die Einstellungsseite
  benutzt **dieselbe** Funktion für ihre Vorschau, sonst sagt sie etwas anderes voraus, als
  später passiert.
- **`entity_id` ist der Schlüssel eines Layout-Eintrags.** Wer ihn ändert (Entität einer
  bestehenden Karte tauschen), muss es **nach** allen anderen Schreibzugriffen tun — bis dahin
  wird der Eintrag über die alte Kennung gefunden — und vorher prüfen, dass die neue Kennung
  nicht schon vergeben ist. Zwei Einträge mit derselben `entity_id` sind stiller Datenverlust:
  Jede Suche findet nur noch den ersten.
- **In `openSettings()` gilt eine Reihenfolge:** Erst wird `html` zusammengebaut, dann
  `$('settingsBody').innerHTML = html`, und **erst danach** darf Code die neuen Elemente
  anfassen. Steht ein `$('…')` davor, liefert es `null`, der Fehler bricht den ganzen Aufbau
  ab — und die Einstellungen lassen sich **gar nicht mehr öffnen**, nicht nur die eine Gruppe.
  In der Vorlage war eine ganze Karte deshalb zwei Versionen lang unerreichbar.
- **`editor.html` lädt `setup/style.css` NICHT.** Es bindet nur `nav.css` und `dashboard.css`
  ein und bringt seine Regeln in einem eigenen `<style>`-Block mit. Wer dort etwas gestalten
  will und es in `style.css` schreibt, bekommt keinen Fehler — die Regel wirkt einfach nicht.
  Genau so ist eine Editor-Änderung zweimal ins Leere gelaufen. Gegenprobe im Browser:
  `[...document.styleSheets].map(s => s.href)`.
- **Editor-Änderungen nie ohne Hinsehen ausliefern.** Der Editor braucht eine laufende
  HA-Verbindung und ließ sich deshalb schlecht prüfen — mit dem Ergebnis, dass er zweimal
  hintereinander unbrauchbar ausgeliefert wurde. `.scratch/karten-design/editor-probe.js`
  stellt die nötigen API-Aufrufe mit Beispieldaten nach: `node` starten, dann
  `http://localhost:9930/setup/editor.html`.
- **Im Auswahldialog gibt es zwei Wege, und einer davon füllt sein Raster selbst.** „Nach
  Kartentyp" wird in `showTypeStep()` **aufgebaut** — `wegZeigen('typ')` darf deshalb nicht nur
  die Sichtbarkeit umschalten, sonst steht dort ein leerer Tab. Genau so war er nach dem Umbau
  auf zwei Wege: Alle dreißig Kartentypen waren weg, und zu sehen war nichts, was nach einem
  Fehler aussah.
- **Nach dem Anlegen öffnen sich die Einstellungen.** Wer eine Karte anlegt, hat sie noch nicht
  so, wie er sie haben will — und das Zahnrad auf einer 1×1-Kachel ist ein kleines Ziel. Das
  übernimmt jetzt `kartenEintragAnlegen()` für alle Karten; die Sonderfälle (Energie, Foto,
  Kacheln) hatten es vorher einzeln getan und würden es sonst doppelt tun.
- **Der Editor läuft auf einem anderen Gerät als das Panel.** Ohne die Panelgröße
  (`panelGroesse` aus `/api/config`, gefüllt von `getPanelSize` in `main.js`) zieht man Karten
  auf einem breiten Notebook zurecht und sieht erst auf der Wand, dass es nicht passt. Und es
  braucht **immer einen Weg an jede Karte heran**, der nicht über die Arbeitsfläche führt: Eine
  Karte kann hinter einer anderen liegen oder so groß gezogen sein, dass man ihre Knöpfe nicht
  trifft — dann ließ sie sich nicht einmal mehr löschen. Dafür ist die Kartenliste da.
- **Eine Verbesserung, die man erst einschalten muss, ist für die meisten keine.** Drei
  Releases in Folge bestanden fast nur aus Einstellungen — Symbole, Beschriftungen, untere
  Leiste, Testmodus —, und die Rückmeldung lautete folgerichtig „hat sich nichts geändert".
  Wer die Einstellungen nie öffnet, braucht die Hilfe am dringendsten. Deshalb: sinnvolle
  Vorgabe ab Werk, Einstellung nur zum Abweichen. `symbolErraten()` rät ein Knopfsymbol aus
  Beschriftung und Entitäts-ID, statt auf eine Auswahl zu warten.
- **Eine CSS-Animation fängt in einem neu gebauten Element bei null an.** Die Karte wird bei
  jeder Änderung neu gebaut, und seit der Live-Verbindung passiert das oft und unregelmäßig —
  die Schneeflocke der Klima-Karte sprang dadurch mitten in der Drehung zurück. `hvacPhasenStil()`
  hängt die Bewegung deshalb an die **Uhr** statt an das Alter des Elements: ein negativer
  `animation-delay` aus der aktuellen Uhrzeit. Das trägt, weil `T − (T mod Zyklus)` immer ein
  Vielfaches des Zyklus ist — die Phase hängt danach nur noch von der Uhrzeit ab. Bei
  `alternate` zählt der **doppelte** Zyklus. Die Dauern stehen in `dashboard.css` **und** in
  `HVAC_ANIMATIONEN`; wer eine nur an einer Stelle ändert, bekommt keinen Fehler, sondern genau
  den Sprung zurück, den das hier verhindern soll.
- **Der Akkustand des Panels lässt sich von der Einrichtungsseite aus nicht lesen.**
  `navigator.getBattery()` beantwortet immer nur die Frage nach dem Gerät, auf dem der Browser
  gerade läuft — auf der Einrichtungsseite wäre das das Notebook, auf dem eingerichtet wird,
  also genau das falsche Gerät. Die Anzeige meldet ihn deshalb an `/api/geraet/akku`, und die
  Navigationsleiste liest ihn von dort. Zwei Dinge daran sind leicht zu übersehen: Der Wert
  liegt **nur im Speicher** (ein Akkustand von gestern ist keine Information, sondern eine
  Falle), und die Anzeige schickt **alle fünf Minuten ein Lebenszeichen**, auch wenn sich
  nichts geändert hat. Ohne das verschwände die Leiste ausgerechnet bei einem voll geladenen
  Gerät: Die Battery-API meldet sich nur bei Änderungen, und die Leiste blendet alles aus, was
  älter als eine Viertelstunde ist. Eine **Änderung** geht zusätzlich sofort über
  `/api/geraet/akku/live` (Server-Sent Events) raus — das Lebenszeichen dagegen nicht, sonst
  wäre es Lärm ohne Inhalt.
- **Ton braucht in Chromium eine Freigabe, die an einer Wand niemand erteilt.** Ohne
  `--autoplay-policy=no-user-gesture-required` (gesetzt in `main.js`) bleibt der Tonkontext
  angehalten, bis jemand die Seite anfasst — und ein angehaltener Kontext gibt **lautlos**
  nichts von sich. Der Akku-Warnton wäre genau dann still, wenn er gebraucht wird.
  Der Ton selbst ist **gerechnet, nicht abgespielt**: Eine Tondatei müsste mitgebaut,
  mitgeliefert und mit dem Installer aktuell gehalten werden — für drei Töne. Er läuft in
  **Schleife mit Pause** (45 s, unter 10 % alle 20 s): Ein einzelner Ton geht unter, wenn man
  im Nebenraum ist; ein Dauerton treibt einen aus dem Zimmer, und nach zehn Minuten zieht
  jemand den Stecker — aus dem Gerät, nicht aus dem Ladekabel.
- **Eine Warnung, die immer gleich klingt, endet immer gleich.** Entweder sie ist leise genug,
  dass man sie nach dem dritten Mal überhört — dann ist das Gerät irgendwann leer. Oder sie ist
  laut genug, dass man sie nicht überhören kann — dann schaltet sie jemand am zweiten Tag
  dauerhaft ab, und das Gerät ist irgendwann leer. Deshalb hat die Akkuwarnung **Stufen**
  (`renderer/shared/akku.js`): leise und selten am Anfang, mit der Zeit häufiger und lauter,
  ab 15 % mit anderem Motiv und blinkend. Und deshalb lässt sie sich **dreimal** für drei
  Minuten wegdrücken, danach nicht mehr — wer gerade telefoniert, soll das können; wer die
  Warnung aussitzen will, nicht. Das Kontingent gilt **je Stufe**: Wer es bei zwanzig Prozent
  aufgebraucht hat, bekommt bei vierzehn ein neues, weil das eine andere Lage ist (gemeldet
  wurde das vorher als „ab 15 % geht das Stummschalten nicht mehr"). Ausgesessen wird sie
  trotzdem nicht — auf der kritischen Stufe dauert eine Stummschaltung nur noch eine Minute. Die Schwelle ist nach unten auf **20 %** begrenzt: Darunter
  bleibt bei einem Panel, das nebenbei lädt und sich entlädt, keine Reserve zum Reagieren.
- **`Number(null)` ist 0, nicht `NaN`.** In `akkuStufe()` hätte ein fehlender Akkustand damit
  dieselbe Wirkung wie ein leerer Akku gehabt: sofort die kritische Stufe, volle Lautstärke,
  blinkende Warnung. Erst aussortieren, dann rechnen — dasselbe gilt überall dort, wo ein
  fehlender Wert etwas anderes bedeutet als null.
- **Die App hebt die Systemlautstärke an.** Ein Warnton nützt nichts, wenn das Panel stumm an
  der Wand hängt — und genau so hängt es dort normalerweise. Am Gerät gemessen: Tonkontext lief,
  Ton wurde abgespielt, zu hören war nichts. `control/lautstaerke.js` hebt sie deshalb an, aber
  **nur** während einer Akkuwarnung, **nur** nach oben und **nur**, wenn die Einstellung es
  erlaubt. Zwei Fallen stecken darin: Das PowerShell-Skript muss als **Datei** abgelegt werden
  (als `-EncodedCommand` bricht Windows mit „Die Befehlszeile ist zu lang" ab — Base64 von
  UTF-16 bläht es auf das Vierfache), und die COM-Schnittstelle `IAudioEndpointVolume` braucht
  **alle** Methoden in der richtigen Reihenfolge. Wer eine auslässt, ruft die nächste auf; ein
  erster Anlauf hatte zwei Platzhalter zu wenig und bekam „Der Wert liegt außerhalb des
  erwarteten Bereichs" zu lesen.
- **Ein stummes Panel ist von einem funktionierenden nicht zu unterscheiden.** Die Anzeige
  steht, der Code lief durch, und trotzdem hört man nichts — weil der Tonkontext angehalten
  ist, weil das Gerät stumm geschaltet wurde, oder weil gar keine Anzeige läuft. Deshalb meldet
  `akkuTonSpielen()` den Zustand des Tonkontexts an `/api/geraet/ton-ergebnis` zurück, und der
  Knopf „Warnton auf der Wand abspielen" nennt genau diese drei Fälle beim Namen. Der Befehl
  dorthin läuft über `/api/anzeige/befehle` — der erste Weg in diesem Projekt, der von der
  Einrichtungsseite **zur** Anzeige führt statt umgekehrt.
- **Die alte Akkuwarnung hing in der Kopfzeile — und die ist seit dem Redesign
  `display: none`.** Sie funktionierte, berechnete den richtigen Schwellwert und wurde nie von
  irgendjemandem gesehen. Wer eine Warnung in ein vorhandenes Element hängt, muss nachsehen,
  ob dieses Element überhaupt sichtbar ist.
- **Der einzige Moment, in dem das Gerät wie ein Computer aussieht, ist das Update.** Die App
  beendet sich, der Installer läuft still durch, die App startet neu — und weil die Taskleiste
  ausgeblendet ist, schaut man in diesen Sekunden auf den nackten Windows-Desktop. Deshalb legt
  die App dort dieselben **Farbwolken** ab wie hinter dem Dashboard, während des Updates mit dem
  Hinweis „System wird gewartet". Drei Dinge daran sind leicht zu übersehen:
  1. Gezeichnet wird im **Renderer** (dort liegen Farben, Schrift und Panelgröße), gesetzt vom
     **Hauptprozess** — denn gesetzt werden muss es in dem Moment, in dem der Renderer
     verschwindet (`updater.install()`).
  2. **Beide** Fassungen entstehen im Voraus. Die Wartungsfassung erst zu zeichnen, wenn das
     Update beginnt, wäre zu spät.
  3. Es ist eine **Einstellung, ab Werk aus**: Es ändert eine Windows-Einstellung des Benutzers.
     Auf einem Wandpanel sieht den Desktop niemand; auf einem normalen Rechner wäre es ein
     Übergriff.
- **Die Farbwolken stehen als Daten, nicht als CSS-Zeichenkette.** `HINTERGRUND_WOLKEN` speist
  sowohl `pageBgGradient` (über `wolkenCss`) als auch das gemalte Bild (über `wolkenMalen`) —
  eine CSS-Zeichenkette lässt sich nicht malen. Zwei getrennte Definitionen wären zwei
  Hintergründe, die einander ähnlich sehen sollen und es nach der ersten Änderung nicht mehr
  tun. `createRadialGradient` kann außerdem nur Kreise: Die Fläche wird für jede Wolke kurz
  gestaucht, sonst sind die Wolken rund statt oval.
- **Dieselbe Seite läuft an zwei Orten: auf der Wand und unter `/live` im Browser.**
  Unterschieden wird über `IM_PANEL` (`location.protocol === 'file:'`). Das ist keine
  Kosmetik — alles, was das **Gerät** betrifft, darf nur auf dem Panel passieren:
  Helligkeit stellen, den Akku melden (sonst stünde der Akku des Notebooks in der Leiste),
  das Hintergrundbild ablegen, den Warnton abspielen, nachts schwarz werden. Wer künftig
  etwas einbaut, das den Rechner anfasst, muss `IM_PANEL` prüfen — sonst tut es die
  Live-Ansicht mit.
  Bewusst **keine Bildschirmübertragung**: Ein Videostrom kostet dauernd Rechenzeit, frisst
  auf einem Surface Go Akku und sieht trotzdem unscharf aus. Die Seite holt ihre Daten
  ohnehin über diesen Server; ein Tastendruck geht denselben Weg wie auf dem Panel.
  Die Route heißt `/live` **ohne** abschließenden Schrägstrich: Mit `/live/` wäre die
  Grundlage für `shared/…` das Verzeichnis `/live/`, und jede Datei liefe ins Leere.
- **Kein Mauszeiger auf der Anzeige.** `body.wandanzeige` blendet ihn überall aus. Er taucht
  sonst von allein auf, weil das Aufwecken mit dem Mauszeiger wackeln muss (`panel.js`), und
  bleibt dann mitten auf der Wand stehen. Bewusst an die Body-Klasse gebunden: Der
  Karten-Editor lädt dieselbe CSS-Datei, wird aber mit der Maus bedient.
- **Der Verlauf reicht an drei Stellen unterschiedlich weit zurück — `verlaufStunden()`.**
  1. **Hinter einer Wertkarte: eine Stunde.** Die Fläche dort ist kein Diagramm, sie zeigt
     „geht gerade rauf oder runter" — und dafür sind 24 Stunden zu grob: Der Tagesgang plattet
     die letzte Stunde zu einer waagerechten Linie. Bis 1.0.25 standen dort 24 h, weil
     `ensureHistory()` das als Vorgabe hat und `graphHours` im Editor **nur** bei der
     Verlaufskarte angeboten wird.
  2. **Verlaufskarte und Ringkarte: 24 Stunden.** Die Verlaufskarte *ist* das Diagramm. Und die
     Ringkarte rechnet ihren Wertebereich aus dem beobachteten Verlauf (`gaugeRange`) — mit
     einer Stunde wäre der Bereich so eng, dass die Nadel bei jedem Rauschen von links nach
     rechts schlägt. Das ist der Grund, warum hier nicht einfach „alles auf 1" steht.
  3. **Im Detailfenster: mindestens 24 Stunden.** Dort ist der Verlauf der Inhalt.

  Eine ausdrückliche Einstellung gewinnt immer. Die Funktion liegt in `dashboard-render.js` und
  nicht in `dashboard.html`: Nur so lässt sich die Entscheidung testen, statt sie im Quelltext
  zu greppen — und zwei Stellen holen den Verlauf (Raster und Unterleiste), eine davon mit einer
  eigenen Zahl wäre ein Unterschied, den niemand sieht, bis er vor der Wand steht.
  Dazu: Das Detailfenster nennt beim Zeitraum die **Dauer**, nicht zwei Uhrzeiten. Bei 24
  Stunden stand dort „13:13 – 13:04" — ohne Datum liest sich das wie neun Minuten rückwärts,
  und genau so wurde es gemeldet.
- **Unter dem Verlauf steht eine ZEITACHSE, und ein Tipp darauf setzt ein Lineal.** Eine Kurve
  ohne Achse ist eine Verzierung: Sie sagt „geht rauf“, nicht „seit wann“. Angetippt erscheinen
  ein gestrichelter Strich, ein Punkt auf der Kurve und ein Kasten mit Wert und Uhrzeit. Sechs
  Dinge hängen daran:
  1. **Die Kurve wird über die ZEIT aufgetragen, nicht über die laufende Nummer**
     (`verlaufZeitlich()`). Die Punkte aus Home Assistant sind ereignisgetrieben: Ein Sensor, der
     sich nachts nicht rührt und morgens im Minutentakt meldet, liefert völlig ungleiche
     Abstände. Über die Nummer aufgetragen ist die Nacht ein Streifen von drei Pixeln — ohne
     Achse darunter sieht das nur etwas eckig aus, **mit** Achse ist es eine Lüge. Ohne
     brauchbare Zeitstempel gibt es deshalb **keine** Achse; eine, die die laufende Nummer als
     Uhrzeit ausgibt, ist schlimmer als keine.
  2. **`t` kommt als ISO-Zeichenkette**, nicht als Zahl. `"a" − "b"` ist `NaN`, und NaN läuft
     hier lautlos durch bis in die Anzeige: Auf dem Gerät stand „letzte NaN Min.“ im Zeitraum,
     während der Test grün war — er hatte Zahlen eingesetzt. `detailMs()` nimmt beides, und die
     Tests benutzen jetzt echte ISO-Zeichenketten.
  3. **Alles Interaktive liegt als HTML ÜBER dem SVG**, nicht darin. Das Diagramm hat
     `preserveAspectRatio="none"` und wird ungleich gedehnt: Ein Kreis darin wäre ein Ei, die
     Uhrzeiten wären in die Breite gezogen, und die Stärke des senkrechten Strichs hinge an der
     Fensterbreite.
  4. **Die Punkte reisen als `data-punkte` mit** — `[x in Promille, Wert, Zeit in ms, y in
     Promille]`. Der Fensterinhalt wird bei **jedem** Abruf neu gebaut (alle fünf Sekunden);
     läge die Reihe nur im Speicher, wäre der Strich mitten im Hinsehen weg. Die **Lage** steht
     mit drin und wird nicht drüben nachgerechnet: Die Anzeige müsste dafür Kleinst-, Größtwert
     und die Ränder des Ausschnitts kennen — vier Zahlen, die hier stehen und dort noch einmal.
  5. **Wo der Strich steht, lebt außerhalb des Inhalts** (`detailStrichAnteil`) und wird nach
     jedem Neubau wieder gezeichnet. Das Schließen nimmt ihn weg, sonst steht er beim nächsten
     Öffnen einer ganz anderen Karte noch da.
  6. **Gezeichnet wird im Render-Modul** (`verlaufStrichZeichnen()`), nicht in der Anzeige: Zwei
     Flächen zeigen dieses Diagramm, die Wand und `.scratch/detailfenster/probe.html` — und eine
     Probe mit eigener Rechnung prüft ihre eigene Rechnung. Die Probe kennt jetzt auch `?hell`.

  Getroffen wird der **nächste** Punkt, nicht der links davon (`verlaufTreffer()`): Wer knapp
  rechts neben einer Spitze tippt, meint die Spitze, und auf einem Berührungsbildschirm ist
  „knapp daneben“ der Normalfall. Gewischt wird auch — die Spitze trifft man selten beim ersten
  Tippen. Und im Kasten stehen **höchstens zwei Nachkommastellen, deutsch**: `zahlFormatieren()`
  reicht ohne eingestellte Stellen den Rohwert durch, und das ist hier eine Zahl aus einer
  Rechnung — im Fenster stand „484.802 W/m²“, mit englischem Punkt und drei Stellen, die
  niemanden interessieren.
- **Das Detailfenster hat ZWEI Gesichter, und der Schalter heißt „Debug-Ansicht".**
  Einstellungen → Panel, ab Werk **aus**. Aus zeigt das Fenster die **Auswertung**: Verlauf über
  24 Stunden, Tiefst-, Mittel- und Höchstwert, wann zuletzt aktualisiert wurde. An zeigt es
  zusätzlich die **Rohdaten** — Entität, roher Zustand, Einheit, Geräteklasse, Attribute.
  Debug **nimmt nichts weg, es legt etwas dazu**; die Entitäts-Kennung im Kopf erscheint nur
  dort, denn sie ist eine Auskunft für die Fehlersuche und kein Untertitel.
  Zwei Karten weichen ab, und beide aus einem Grund:
  1. **Die Energiekarte ist in beiden Lagen gleich.** Dort *sind* die Sensoren die Auskunft, und
     das Diagramm ist ohnehin die Auswertung. Eine Weiche wäre hier eine Verschlechterung in
     der einen Richtung.
  2. **Die Mülltermine zeigen ohne Debug einen KALENDER.** Ihr Rohzustand ist `off` — groß
     angezeigt sagt das niemandem etwas, und genau so sah es vorher aus. Das Monatsraster
     beantwortet dagegen die Frage, mit der man das Fenster öffnet: *wann* ist die nächste
     Abfuhr, liegt sie vor oder nach dem Urlaub, hatte ich diesen Monat schon Papier. Eine
     Liste beantwortet nur „was kommt als nächstes", und das steht schon auf der Karte.
     Die Woche fängt am **Montag** an, heute trägt einen **Ring** (Farben sind hier für die
     Tonnen vergeben), und die Legende nennt nur Tonnen, die im Zeitraum wirklich vorkommen —
     eine Legende mit Einträgen, die nirgends auftauchen, lässt einen suchen.
- **Das Detailfenster öffnet NUR auf Karten, die beim Tippen nichts tun.** `DETAIL_TYPEN` in
  `dashboard-render.js` zählt sie auf — Energie, Verlauf, Ring, Temperatur, Feuchte, Luftdruck,
  Wind, Regen, Sensor, Vorhersage, Mülltermine, Radar, Flügeltor. Bei einer Lampe, einem Tor,
  einem Rollladen ist das Tippen die **Bedienung**; ein Fenster davor macht aus einem Schalter
  ein Ratespiel — man tippt, es geht nichts an, und stattdessen erscheint etwas zum Lesen.
  Die **Uhr** ist ausdrücklich nicht dabei (eine Uhr in Groß sagt dasselbe wie die Uhr in Klein),
  das **Foto** auch nicht (das *ist* schon die große Ansicht). Im **Editor** hängt der Zuhörer
  nie: Dort ist ein Tippen das Auswählen der Karte.
  Vier Dinge hängen daran:
  1. **Es schließt sich selbst**, nach 30 s ohne Eingabe. Auf einem Wandpanel räumt niemand auf:
     Wer im Vorbeigehen eine Karte antippt, lässt das Fenster offen stehen, und morgen steht
     dort noch ein Verlauf von gestern. Die Uhr wird von **jeder** Eingabe zurückgestellt, nicht
     nur von einer im Fenster — wer daneben tippt, ist noch da. Deshalb `capture: true`: Ein
     `stopPropagation` einer Karte würde die Eingabe sonst verschlucken.
  2. **Es bleibt lebendig.** Der Inhalt wird bei jedem Abruf neu gebaut. Ein Fenster, das 30 s
     eine stehende Zahl zeigt, ist bei einem Energiefluss-Diagramm schlechter als die Karte
     darunter.
  3. **Mehr als ein Weg hinaus**: Knopf (51 px, nachgemessen), Tippen daneben, Escape — und der
     Schoner schließt es ohnehin, denn es liegt auf `z-index: 9980` **unter** ihm (9990) und wäre
     beim Aufwachen sonst noch offen, mit Zahlen von gestern.
  4. **Das Diagramm der Energieansicht baut `buildCard()`**, nicht das Fenster. Es hier
     nachzubauen wäre eine zweite Wahrheit — samt Einheiten-Prüfung, Hausrechnung und Wallbox —,
     und die beiden wären sich beim nächsten Umbau nicht mehr einig.

  **Was „detaillierter" heißt**, ist die eigentliche Entscheidung: nicht dasselbe in Groß. Eine
  Karte zeigt einen Wert; das Fenster zeigt, **woher** er kommt und **wie** er sich verhält —
  die Zahl groß, der Verlauf mit Fläche statt als Hintergrund, Tiefst-, Mittel- und Höchstwert,
  wann sich zuletzt etwas geändert hat, die Attribute, und bei der Energiekarte jede Quelle
  samt Entitäts-Kennung. Letzteres ist die Auskunft, die auf der Karte fehlt: Bei der
  Fehlersuche („warum steht da 1,23 kW") hilft nur sie.
  Angesehen in `.scratch/detailfenster/probe.html` — die Probe klickt auch **echte Karten** an
  und protokolliert, was passiert: Temperatur und Sensor öffnen, die Lampe schaltet. Und sie
  misst erst nach `document.fonts.ready` plus zwei Bildern; der erste Anlauf meldete „Fenster
  2×2 px", weil die Einblend-Animation noch lief.
- **Eine Karte, die etwas TUT, muss anders aussehen als eine, die etwas anzeigt.** Die
  Wechsel-Karte trug ein Fadenkreuz-Symbol und ein Wort, mittig, ohne Akzent — zwischen zwanzig
  Messwerten sah sie aus wie der einundzwanzigste, und gemeldet wurde sie als „versteht man
  nicht". Jetzt: ein Pfeil, der in eine Fläche **hineingeht**, derselbe Aufbau wie bei jeder
  anderen Karte, ein fester Akzent, ein Pfeil am rechten Rand und die Bildunterschrift
  „Dashboard wechseln". Das Symbol allein reicht nicht, und der Text allein auch nicht.
- **Englische Sensornamen werden übersetzt — mit Fachbegriffen, nicht Wort für Wort.**
  Wetterstationen liefern ihre Namen auf Englisch und bei jedem Gerät derselben Familie
  wortgleich. `sensornameDeutsch()` in `dashboard-render.js` setzt eine Tabelle davor. Die
  Vorgabe war „richtiges Deutsch, kein Google-Translater-Deutsch", und das ist keine
  Geschmacksfrage, sondern prüfbar: „Solar Radiation" ist die **Globalstrahlung** (nicht
  „Sonnenstrahlung"), „Rain Rate" die **Regenintensität** (nicht „Regenrate"), „Current" die
  **Stromstärke** (nicht „Strom"). `test/sensornamen.test.js` hält genau die Fälle fest, in
  denen sich Fachbegriff und naheliegende Variante unterscheiden — sonst rutscht beim nächsten
  Ergänzen der Tabelle die naheliegende hinein.
  Drei Regeln, die daran hängen:
  1. **Nur der ganze Name wird ersetzt, nie ein Teil.** Eine Teil-Ersetzung macht aus „Garage
     Door Sensor" ein „Garage Tür Sensor" — halb übersetzt sieht aus wie ein Fehler, englisch
     sieht aus wie eine Sprache. Was nicht in der Tabelle steht, bleibt unangetastet; ein
     fehlender Eintrag ist eine Zeile Arbeit.
  2. **Der eigene Name gewinnt.** Wer eine Karte selbst benannt hat, bekommt seinen Text
     unübersetzt — und das ist auch der Notausgang, wenn eine Übersetzung im Einzelfall nicht
     passt. Deshalb braucht es keinen Schalter dafür: Ein Schalter würde sechzig gute
     Übersetzungen abschalten, weil eine nicht gefällt.
  3. **Der Editor übersetzt mit.** Sonst sucht man „Globalstrahlung" in einer Liste, in der
     „Solar Radiation" steht, und findet die Karte nicht, die man gerade gebaut hat. Auch der
     Platzhalter im Namensfeld zeigt den übersetzten Namen — er soll das vorschlagen, was ohne
     eigene Angabe auf der Karte **steht**.

  Modellkürzel davor werden abgestreift („WH90 Capacitor Voltage" → „Kondensatorspannung"),
  aber nur echte Kürzel (`WH90`, `WS2900`, `GW2000A`) — „Keller Capacitor Voltage" bleibt, sonst
  wäre es wieder eine Teil-Ersetzung.
- **`friendly_name` ist nicht der Name, den Home Assistant anzeigt.** Er trägt bei den meisten
  Integrationen den Gerätenamen davor: „Ecowitt Sensor 11DC2 Solar Radiation" statt
  „Solar Radiation". Auf einer zwei Zentimeter breiten Karte steht davon die Hälfte. Den kurzen
  Namen kennt nur die **Entitätsregistrierung**, und die gibt es ausschließlich über die
  WebSocket-Verbindung (`haLive.befehl('config/entity_registry/list')`, gecacht im Server unter
  `/api/ha/namen`). Ohne Administratorrechte lehnt Home Assistant sie ab — dann bleibt es bei
  `friendly_name`, so wie vorher. Reihenfolge überall: eigener Name > Registrierungsname >
  `friendly_name` > Kennung.
- **`attributes.icon` steht nur dort, wo jemand ein Symbol AUSDRÜCKLICH gesetzt hat.** Alles
  andere leitet die Oberfläche von Home Assistant aus der **Geräteklasse** ab — und zwar bei
  sich im Browser; über die Zustands-Schnittstelle kommt es nie mit. Am Gerät sah das so aus:
  Der Wasserzähler zeigt in Home Assistant einen Tropfen, auf der Karte stand das allgemeine
  Sensorzeichen. Nichts war kaputt; das Attribut gab es schlicht nicht, und wir haben nur dort
  nachgesehen. `haSymbolName()` nimmt deshalb beide Quellen, `GERAETEKLASSE_SYMBOL` ist die
  Tabelle dazu. Ein Test prüft **jeden** Namen darin gegen `mdi-pfade.js`: Ein Tippfehler gibt
  keinen Fehler, sondern fällt still auf genau das Zeichen zurück, das die Tabelle beheben soll.
- **Der Editor hat die Symbole NIE geladen.** `mdi-pfade.js` wird bei Bedarf nachgeholt — in
  `renderer/dashboard.html` seit jeher, im Editor nicht. Eine Sensorkarte zeigte dort deshalb
  immer das allgemeine Zeichen und auf der Wand das aus Home Assistant. Eine Vorschau, die
  etwas anderes zeigt als das Ergebnis, ist schlimmer als keine — genau dafür gibt es sie.
  Geladen wird **vor** der ersten Karte: Nachgeladen nützt dem schon gezeichneten Bild nichts.
- **Symbole aus Home Assistant kommen nur als NAME** („mdi:weather-sunny"), nie als Zeichnung.
  Die Zeichnungen liegen in der **erzeugten** Datei `renderer/shared/mdi-pfade.js` (7447
  Symbole, 2,6 MB, erzeugt von `.scratch/karten-design/mdi-erzeugen.js` aus der
  Entwicklungsabhängigkeit `@mdi/js`). Sie wird **nicht beim Start** geladen: Die meisten
  Dashboards brauchen sie nie. Nur die **Sensorkarte** greift auf das HA-Symbol zurück — sie
  ist der Sammelfall, und was dort landet, hat kein eigens entworfenes Symbol. Bei einer
  Klimakarte wäre es umgekehrt falsch: Dort sagt die Bewegung des eigenen Symbols etwas, das
  ein fremdes nicht sagen kann.
- **Die Sensorkarte ist der Sammelfall — und sah deshalb immer gleich aus.** Drei nebeneinander
  waren nur an der Bildunterschrift zu unterscheiden. `sensorAkzente()` verteilt Farben aus
  einer Palette, die in den **Lücken** zwischen den festen Kartenakzenten liegt (kein Blau,
  kein Rot, kein Orange — sonst sieht eine Sensorkarte aus wie eine Klimakarte). Die Farbe wird
  aus der Kennung gewürfelt, damit eine Karte ihre Farbe behält, wenn daneben eine dazukommt;
  ist sie schon vergeben, wird die nächste freie genommen. Für das helle Design gibt es eine
  **zweite Palette in JS** — nicht im CSS, weil der Akzent direkt am Element gesetzt wird und
  eine CSS-Regel dagegen nicht ankäme.
- **Dialoge sind deckend, Karten nicht.** `--surface` ist eine Glasfarbe mit sieben Prozent
  Deckkraft. Auf einer Karte ist das genau richtig; in einem Dialog stand das Dashboard durch
  den Text hindurch, und man las zwei Oberflächen übereinander. `.modal` und `.picker` legen
  deshalb `--bg` darunter.
- **Die Torzeiten werden im SERVER gemessen, nicht in der Anzeige.** Der Server hält die
  WebSocket-Verbindung dauerhaft offen; die Anzeige nicht — nachts ist das Panel aus, und genau
  dann fährt ein Hoftor am ehesten. Eine Messung, die nur zustande käme, wenn jemand hinsieht,
  käme nie zustande. Zwei Fallen stecken darin: Ein Zustand, der **unverändert** noch einmal
  gemeldet wird (Home Assistant meldet auch bei reinen Attributänderungen, bei einem fahrenden
  Tor ständig), darf die Uhr **nicht** zurücksetzen — sonst misst man den Abstand zwischen zwei
  Positionsmeldungen statt die Fahrt. Und unplausible Werte werden verworfen: Ein Tor, das laut
  Messung vier Stunden braucht, hat das nicht — da ist eine Meldung verloren gegangen, und der
  Wert würde die Animation für immer unbrauchbar machen.
- **Mit Messung zeigt die Toranimation die echte Stellung, nicht „irgendwas bewegt sich".**
  Dauer = gemessene Fahrzeit, Startversatz = `last_changed` aus Home Assistant, einmalig mit
  `forwards`. Dauert die Fahrt **länger** als gemessen (ein Drittel Toleranz, mindestens drei
  Sekunden), wird die Karte rot und behält ihren Zustand — eine Karte, die hier einfach
  weiterläuft, behauptet, alles sei in Ordnung. Die rote Farbe wird **direkt am Element**
  gesetzt: Ein Akzent aus einer CSS-Klasse käme gegen das Inline-`--kachel-akzent` nicht an.
- **Dauer-Auf ist kein Fehler.** Viele Torsteuerungen kennen einen Zustand „bleibt offen" — für
  den Umzugswagen, die Gartenparty, den Paketboten. Dass das Tor dann nicht zufährt, ist
  gewollt, und die Überfällig-Warnung wäre dort ein Fehlalarm. Nach dem dritten Fehlalarm
  glaubt niemand der Warnung mehr, auch wenn wirklich etwas klemmt. Welche Entität das meldet,
  weiß nur der Nutzer (`settings.torDaueraufEntity`); sie steht **nicht** auf einer eigenen
  Karte und muss deshalb ausdrücklich in `letzteAnzeigeEntitaeten` — sonst käme ihr Umschalten
  erst beim nächsten Abruf an. Ein **unerreichbarer** Melder (`unavailable`) gilt als AUS: Sonst
  genügte eine kaputte Entität, um die Warnung für immer stillzulegen.
- **Die Flügeltor-Karte schaltet NICHT.** Ein Tor, das aufgeht, weil jemand im Vorbeigehen die
  Wand berührt hat, ist genau das, was auf einem Wandpanel nicht passieren darf. Sie zeigt nur,
  was das Tor gerade tut; zum Öffnen gibt es die Tor-Karte mit ihren Knöpfen. Und
  **„unbekannt" ist nicht „geschlossen"**: Eine Karte, die „Geschlossen" behauptet, während das
  Tor offen steht, ist schlimmer als eine, die zugibt, dass sie es nicht weiß — deshalb stehen
  die Flügel dort halb offen und blass. Die Dauer der Bewegung steht in `TOR_TAKT` **und** in
  `dashboard.css`; ein Test vergleicht beide, weil ein Auseinanderlaufen keinen Fehler ergibt,
  sondern einen Sprung beim Neuaufbau.
- **Ein Knopf muss erkennbar sein, nicht lesbar.** Aus fünf Metern liest niemand „Tor" und
  „Garage" auseinander — ein Tor und eine Garage schon. Deshalb trägt jeder Tor-Knopf ein
  wählbares Symbol, groß, mit dem Text als Bestätigung darunter. Ein Symbol, das man suchen
  muss, ersetzt keinen Text.
- **Nach einer Schaltaktion meldet der Knopf, ob der Befehl ankam** — Haken oder Kreuz,
  gezeichnet statt eingeblendet, weil eine Bewegung am Rand des Blickfelds auffällt und ein
  Farbwechsel nicht. Das sagt **ausdrücklich nur**, dass Home Assistant den Befehl angenommen
  hat, nicht dass das Tor aufgegangen ist; das weiß die App nicht, und so zu tun als ob wäre
  schlimmer als nichts zu sagen. `callService()` liefert dafür true/false — wer das ändert,
  nimmt jedem Knopf die Rückmeldung.
- **Eine neue Karte darf nie auf einer bestehenden landen.** `findFreeSpot()` gab bei vollem
  Raster früher „die letzte Zeile als Notlösung" zurück — die neue Karte lag dann halb unter
  einer anderen, und man musste erst merken, dass da zwei sind. Jetzt liefert es `null`, und
  jeder Aufrufer muss das behandeln. Vorher wird noch mit kleineren Maßen gesucht, damit eine
  große Vorgabegröße nicht daran scheitert, dass nur ein Feld frei ist.
- **Das Tracker-Symbol darf eine SVG sein — und die geht NICHT durch das Canvas.**
  `resizeImageFile()` zeichnet auf ein Canvas und gibt ein PNG zurück. Für eine SVG wäre das
  zweimal falsch: Sie wäre auf 120 Pixel **rasterisiert** (und das Symbol steht auf einer
  Landkarte, die man bis Zoomstufe 19 aufzieht), und eine SVG ohne `width`/`height` rendert auf
  einem Canvas in manchen Browsern als **0×0** — dann kommt ein leeres Bild heraus, ohne
  Fehlermeldung. `svgLesen()` speichert sie deshalb unverändert als Data-URL.
  Vier Dinge hängen daran:
  1. **Erkannt wird an Medientyp UND Endung.** Nicht jedes System meldet für `.svg` den Typ
     `image/svg+xml` — unter Windows hängt das an der Registry. Wer nur den Typ prüft, schickt
     die Datei durch das Canvas.
  2. **Geprüft wird vor dem Speichern**: ein `<svg>`-Element muss da sein, und `viewBox` oder
     `width` — ohne beides hat die Datei kein Seitenverhältnis und steht im Marker verzerrt.
     Abgelehnt wird mit einem Satz, nicht stillschweigend.
  3. **64 kB Obergrenze.** Das Symbol liegt als Data-URL in `config.json`, und die wird bei
     jedem Start gelesen.
  4. **Die Data-URL landet nur in einem `<img>`** (Vorschau und Leaflets `L.icon`). Dort führt
     der Browser keine Skripte aus einer SVG aus; als `innerHTML` eingebettet wäre es etwas
     anderes. Ein Test hält fest, dass sie nirgends dorthin gerät.
- **Eine Schrift, die der Browser nicht findet, fällt stillschweigend zurück.** Die Uhr-Karte
  kann auf eine mitgelieferte Handschrift umgestellt werden (`clockFont: 'marker'`). Stimmt der
  Pfad im `@font-face` nicht, nimmt der Browser einfach die nächste Schrift aus der Liste: Die
  Uhr sieht aus wie vorher, es gibt keine Meldung, und man sucht den Fehler in der Einstellung.
  `test/uhrschrift.test.js` prüft deshalb die ganze Kette — Editor schreibt, `buildCard` setzt
  die Klasse, das CSS hat eine Regel, **und die Datei existiert wirklich**. Gegengeprüft: Ein
  falscher Dateiname lässt genau diesen Test fehlschlagen.
  Vier Entscheidungen dazu:
  1. **Mitgeliefert, nicht nachgeladen.** Eine Uhr, die erst dann richtig aussieht, wenn Google
     antwortet, ist eine Uhr mit Netzabhängigkeit — und beim Start sieht man den Wechsel.
  2. **`font-display: block`, nicht `swap`.** Bei `swap` erscheint die Uhr erst in Segoe UI und
     springt dann um. Auf einer Wand sieht man genau diesen Sprung, jeden Morgen. Lieber einen
     Augenblick nichts; die Datei liegt lokal.
  3. **Die Größenkorrektur steht im CSS, nicht am Element.** Permanent Marker hat andere
     Metriken als Segoe UI: Gleiche Punktgröße heißt nicht gleiche Höhe, und bei `font-weight:
     200` würde die Handschrift einfach ignoriert und sähe aus wie ein Zufall. Ein
     `font-family` am Element würde die Korrektur umgehen.
  4. **Die Lizenz reist mit.** Apache 2.0 erlaubt das Mitliefern und verlangt das. Ein Test
     prüft, dass neben jeder Schriftdatei eine Lizenz und `HERKUNFT.md` liegen — bei einem
     Wandpanel beschwert sich sonst nie jemand.
- **Eine Uhr gehört nicht an den Neuaufbau, sondern an die Sekunde.** Karten werden nur neu
  gebaut, wenn sich ein Zustand geändert hat (`zustandsSignatur`) — für eine Uhr heißt das: Sie
  springt weiter, wenn irgendwo im Haus eine Lampe schaltet, und bleibt sonst stehen. Seit der
  Live-Verbindung sah das aus wie „aktualisiert alle fünf Sekunden", weil so oft zufällig eine
  fremde Änderung kam. `uhrenKartenAktualisieren()` läuft deshalb im Sekundentakt über alle
  `.card.type-clock` — das schreibt zwei Texte und baut nichts neu. Dasselbe gilt für alles
  andere, was sich **ohne** Zustandsänderung ändert.
- **Im Streifen unten zählt jeder Millimeter Zeichenhöhe.** Die Karte dort ist nur ein paar
  Zentimeter hoch, und `cqmin` rechnet auf der **Inhaltsbox** — was an Polsterung steht, fehlt
  der Schrift doppelt. Die Uhr war deshalb 17 px groß, obwohl 49 px hineinpassen: Die normale
  Kartenpolsterung (1,4 vh oben und unten) fraß die Hälfte der Höhe. Wer hier etwas ändert,
  misst am besten mit `.scratch/karten-design/unterleiste-probe.html` bei 1280×854 nach —
  das ist die echte Panelgröße.
- **Das Raster hat feste sechs Zeilen, kein `flex: 1`.** Nur so ist der Streifen darunter
  (`.unterleiste`) vorhersagbar groß: Was das Raster übrig lässt, bekommt er. Mit `flex: 1`
  nähme das Raster die ganze Höhe und der Streifen wäre mal da, mal nicht. Die Karte dort
  trägt `unterleiste: true` im Layout — sie hat **kein** x/y, und jede Rasterlogik
  (Kollisionsprüfung, freier Platz, Rendern) muss sie deshalb ausfiltern, sonst gilt sie als
  Hindernis bei 0,0.
- **Der Weg zurück darf nie verschwinden.** Der Zurück-Knopf in der Kopfzeile ist seit dem
  Redesign ausgeblendet (`.statusbar { display: none }`), und die Reiter-Leiste am unteren Rand
  ist entfallen. Übrig bleibt `#zurueckKnopf` — er ist die **einzige** Rückkehr von einem
  Unterdashboard. Wer ihn entfernt, sperrt den Nutzer dort ein.
- **Der Bedien-Schutz darf einen Dashboardwechsel nicht aufhalten.** `render()` verschiebt den
  Neuaufbau, solange jemand bedient — aber das Antippen der Wechsel-Karte zählt selbst als
  Bedienung. Ohne `aufbauErzwingen` in `navigateTo()` tippt man, es passiert nichts, und nach
  zwölf Sekunden wechselt es von allein. Gemeldet wurde das als „bleibt auf dem
  Hauptdashboard". Wer künftig etwas einbaut, das die Ansicht als Ganzes wechselt, muss
  denselben Weg nehmen.
- **Die Setup-Oberfläche läuft im UNSICHEREN Kontext.** Sie wird über `http://<ip>:8788`
  aufgerufen, nicht über HTTPS. Alles, was der Browser nur im sicheren Kontext freigibt, ist
  dort schlicht nicht da: `navigator.clipboard` ist `undefined`, und der Zugriff darauf wirft.
  Nachgemessen über die LAN-Adresse: `isSecureContext = false`. Auf dem Gerät selbst
  (localhost) funktioniert es — **deshalb versteckt sich so ein Fehler beim Entwickeln und
  zeigt sich erst beim Benutzen.** Wer hier eine Browser-Schnittstelle einsetzt, prüft sie
  über die LAN-Adresse, nicht über localhost; `.scratch/karten-design/zwischenablage-probe.html`
  macht genau das. Für die Zwischenablage gilt zusätzlich: `execCommand('copy')` braucht eine
  frische Benutzergeste, ein `await` davor kann sie verfallen lassen. Verlass ist auf keinen
  von beiden — es braucht immer einen Weg, der ohne auskommt (Text zum Selbstmarkieren, Datei
  zum Herunterladen).
- **Neue Routen nicht unter einen `:id`-Pfad legen.** Express nimmt die erste passende Route.
  `/api/dashboards/import` wurde von `app.post('/api/dashboards/:id')` verschluckt — `import`
  war für sie eine Dashboard-Kennung, und jeder Import antwortete „Dashboard nicht gefunden".
  Deshalb heißen die Austausch-Routen `/api/dashboard-import`, `/api/dashboard-format`,
  `/api/dashboard-haupt/export`: Pfade, die gar nicht erst kollidieren können, sind haltbarer
  als eine Reihenfolge, die beim nächsten Einfügen wieder kippt. Gefunden wurde das **auf dem
  Gerät**, nicht im Test — die Modultests prüften das Modul, und das Modul war in Ordnung; der
  Fehler lag im Weg dorthin. `test/server-austausch.test.js` geht diesen Weg jetzt.
- **Ein Export darf nichts enthalten, was nicht mitreist.** Foto-Karten speichern nur eine
  Versionsnummer, das Bild liegt auf dem Gerät. Wer solche Felder mitexportiert, erzeugt
  woanders Karten mit kaputten Bildverweisen — lautlos. `dashboard-austausch.js` entfernt sie
  und **gibt zurück, was es entfernt hat**; diese Liste gehört dem Nutzer angezeigt, nicht
  verschluckt. Beim Import gilt dasselbe in die andere Richtung.
- **Die Austauschdatei trägt ihre Anleitung in sich.** Sie ist allein unterwegs — in einem
  Chatfenster, in einer Mail, auf einem Stick; was dort nicht drinsteht, ist nicht da. Die
  Liste der Kartenarten kommt aus `CARD_TYPES` und nicht aus einer zweiten Aufzählung, und ein
  Test prüft, dass die Anleitung **genau** die Arten nennt, die der Import akzeptiert. Eine
  Anleitung, die etwas vorschlägt, das beim Einspielen abgelehnt wird, ist schlimmer als keine.

- **Push und Abruf sind kein Entweder-oder.** `ha-live.js` hält eine WebSocket-Verbindung zu
  Home Assistant offen, damit eine Änderung aus der HA-App in Sekundenbruchteilen auf der Wand
  steht. Der regelmäßige Abruf bleibt trotzdem — er läuft nur seltener, solange die Verbindung
  steht, und geht von allein wieder auf den kurzen Takt, wenn sie abbricht. Wer den Abruf
  „weil es jetzt ja Push gibt" entfernt, baut einen Fehler ein, der sich erst zeigt, wenn die
  Verbindung einmal stillschweigend hängt. Begründung vollständig in
  [ADR 0005](docs/adr/0005-zustaende-schieben-und-trotzdem-abrufen.md).
- **Ein Zeitgeber in einem Modul, das Tests laden, muss `unref()`.** `HaLive` hält drei davon
  (Rückfall, Wiederholung, Ping). Ohne `unref()` beendet sich `node --test` nicht mehr: Der
  Lauf ist fertig, alle Tests grün, und der Prozess hängt bis zum Zeitlimit. Von außen sieht
  das aus wie ein hängender Test, nicht wie ein Zeitgeber. Zusätzlich hängt die Instanz als
  `app.haLive` am Express-Objekt — genauso wie `app.server` —, damit ein Test sie stoppen kann.
- **Ein selbst geschalteter Wert muss stehen bleiben, bis HA ihn bestätigt.** Sonst springt die
  Anzeige: 23 Grad gedrückt, 23 angezeigt, nächste Meldung bringt die alten 22, die Zahl hüpft
  zurück. `erwarteteWerte` in `dashboard.html` hält ihn bis zu zwanzig Sekunden fest. Zahlen
  werden dabei nur **ungefähr** verglichen — Home Assistant rechnet Helligkeit von Prozent in
  0–255 und zurück, ein exakter Vergleich wäre nie erfüllt und die Erwartung liefe immer ins
  Zeitlimit. Nach Ablauf hat Home Assistant das letzte Wort: Ein Befehl, der nie ankam, darf
  nicht dauerhaft als Wahrheit an der Wand stehen.

## Design

**Farbe ist Akzent, nicht Fläche.** Eine Karte bekommt Farbe ausschließlich über
`--kachel-akzent`; daraus speisen sich Symbol, Regler und der Aktiv-Schein. Wer statt dessen
`background` auf einer Karte setzt, stanzt sich durch die Glasfläche und bricht den ganzen
Entwurf — genau das war bis 1.7.0 der Fall, siehe
[ADR 0004](docs/adr/0004-farbe-als-akzent-statt-als-kachelfarbe.md).

**Die Karte ist der Regler.** Lampen und Ventilatoren mit Stufen haben keinen eigenen
Schiebregler mehr: Wischen auf der Kachel setzt den Wert, Tippen schaltet um. Die Grenze
zwischen beidem liegt bei zehn Pixeln — darunter zittert nur der Finger, und ein Zittern darf
nicht die Helligkeit verstellen. Während des Wischens wird **nur die Anzeige** nachgeführt; ein
Dienstaufruf pro Bild würde Home Assistant fluten und die Lampe flackern lassen.

**Ein Aufbau für alle Karten:** Symbolzeile (Symbol links, Zustand rechts), Wert, Name als
Bildunterschrift, Bedienelemente. Linksbündig, ausnahmslos. Abweichungen fallen einzeln nicht
auf und in der Summe sofort.

Die Akkuwarnung hat ihre eigene Probe: `.scratch/karten-design/akku-probe.html` zeigt alle
Stufen nebeneinander — mit ihren echten Werten aus `akku.js`, damit die Probe nicht behauptet,
was die Anzeige nicht tut. `?hell` zeigt sie im hellen Design.

Ein Design nicht ohne Hinsehen ändern: `.scratch/karten-design/vorschau.html` lädt dieselbe
CSS-Datei und dasselbe Render-Modul mit erfundenen Zuständen und lässt sich im Browser öffnen —
ohne Home Assistant, ohne Electron, ohne Gerät. **Beide Themes prüfen.** Weiße Auflagen
(`rgba(255,255,255,…)`) sind auf hellem Glas unsichtbar; themenabhängige Flächen gehören als
`color-mix(in srgb, var(--text) …%, transparent)` geschrieben.

Das eingebaute Design `DEFAULT_THEME` in `dashboard-render.js` ist ab Werk aktiv; ein
importiertes Design gewinnt. Der Seitenhintergrund ist dort bewusst ein **Standbild** aus
denselben Farbwolken, die der Bildschirmschoner bewegt zeigt: Hinter Zahlen und Diagrammen
konkurriert eine laufende Animation mit dem Inhalt, und ein Dashboard schaut man tagelang an.
Auf dem Schoner ist es umgekehrt richtig — dort ist die Bewegung das Einzige, was es zu sehen
gibt.

Die Bühne (`renderer/shared/buehne.js`) ist ein **Partikelsystem**: feste Formenzahl, jede mit
eigener Lebensdauer, und der Zufall läuft **nur bei der Geburt einer Form**, alle zehn bis
zwanzig Sekunden. Dazwischen bewegt der Browser auf der Grafikeinheit, nicht JavaScript. Wer
das ändert und pro Bild rechnet, kostet das Gerät die Bildrate — auf einem Surface Go ist das
kein theoretischer Einwand. Aus demselben Grund hält `stoppen()` die Formen an, sobald der
Schoner nicht liegt oder ein Standbild darüber liegt.

**Weihnachten ist ein EIGENES Aussehen, keine Schicht** (`renderer/shared/anlass.js` und
`anlass.css`, seit 1.0.41). Gewünscht war: *„über Weihnachten, bzw. ab jetzt, ein
Weihnachtsdesign. Mit Schnee, mit einem Weihnachtsmann oder Nikolaus. Verspielt."* Die erste
Fassung (1.0.39) legte nur Schnee, eine Lichterkette und Schneehauben über dieselben Glaskarten —
und die Rückmeldung dazu ist die Messlatte für alles hier: *„Das ist mir alles zu einfach und zu
minimal gehalten. Du hast da einfach das bestehende Design genommen und ein paar Wolken dran
gemacht. Ich möchte wirklich was mit viel Farben und wirklich Weihnachten."* Und danach:
*„Schriftart, Schriftfarbe, gesamtes Layout kannst du auch ein anderes hernehmen."* Wer hier
etwas ändert, misst es daran: **Zurückhaltung ist bei einem Anlass-Design der Fehler.**

Was es ist:
1. **Die Karten sind bunt** — sechs Festfarben reihum (Rot, Tannengrün, Gold, Blau, Beere,
   Petrol), jede mit eigenem Muster, weißem Zuckergussrand, gestickter Naht und Schneehaube.
   Hier **ist** Farbe Fläche: die zweite ausdrückliche Ausnahme von
   [ADR 0004](docs/adr/0004-farbe-als-akzent-statt-als-kachelfarbe.md) neben der Statusseite.
   Fotos, Radar und Media Player bleiben, wie sie sind. Die **Energiekarte bleibt nachtblau**
   (ihre Knotenfarben sind Auskunft und auf Rot oder Gold nicht zu lesen), und ein **Tor, das
   klemmt**, bekommt eine dunkle Karte, auf der sein Rot leuchtet.
2. **Eigener Kartenaufbau:** das Symbol in einer weißen Scheibe in der Kartenfarbe, der Wert in
   der Weihnachtsschrift, der Name als Geschenkanhänger (weiße Pille). Alles per CSS —
   `buildCard()` bleibt unangetastet, und ohne Anlass ist alles wie vorher.
3. **Eigene Schrift:** Mountains of Christmas, fett, mitgeliefert (`schriften/HERKUNFT.md`).
   **Aber ohne ihre Ziffern** (`unicode-range`): Die Schrift hat Mediävalziffern, ihre Null ist
   ein kleines „o", und auf der Karte stand „1oo.5 L" und „15:oo". Die Ziffern kommen aus der
   mitgelieferten Handschrift — auf einer Anzeige, die man wegen ihrer Zahlen ansieht, ist das
   nicht verhandelbar.
4. **Kein helles Design.** Die Karten tragen immer weiße Schrift; mit `light-theme` käme dunkle
   Schrift auf Rot. `applyTheme()` setzt zu Weihnachten statt dessen `anlass-tag`, und das
   schaltet nur den Himmel hinter den Karten.
5. **Der Rahmen:** oben eine Tannengirlande in acht Bögen mit Lichtern, roten Schleifen und
   pendelnden Anhängern (Kugeln, Stern, Glocke, Zuckerstange). Unten auf dem **Schoner** eine
   Winterszene: geschmückter Baum, Geschenke, Holzschild, Adventskranz, Häuschen mit rauchendem
   Kamin, Schneemann — und rechts schaut ab und zu jemand hinter dem Schneehügel hervor. Auf dem
   **Dashboard** ist dafür kein Platz (unten steht der Streifen mit der Uhr); dort tauchen Figur
   und Kranz abwechselnd auf. Die Karten rücken für den Rahmen zusammen — die Abstände stehen
   in `anlass.css` und nur dort.
6. **Vier Dinge darin sind Auskunft, nicht Dekoration**, und dafür gibt es Tests: Das
   **Holzschild** zählt die Kalendertage bis Heiligabend (am 23. um 23 Uhr „Noch 1 Tag", nicht
   0) und wechselt danach den Text. Der **Adventskranz** zeigt, der wievielte Advent ist — so
   viele Kerzen brennen (der vierte Advent ist der letzte Sonntag vor dem ersten Weihnachtstag,
   2023 war das der 24.). Am 5. und 6. Dezember kommt der **Nikolaus** mit Mitra und Stab, sonst
   der Weihnachtsmann; das ist bei uns nicht dasselbe.

Was daran Technik ist:
- **Ab Werk an**, vom 25. November bis zum 6. Januar (`anlassDesign: 'auto'`). Abschalten und
  „immer" stehen bei den Design-Einstellungen.
- **Der Zufall läuft nur beim Aufbau**, dieselbe Regel wie bei der Bühne. Jede Flocke und jeder
  Anhänger bekommt einmal Ort, Größe und Takt als CSS-Variable; bewegt wird ausschließlich über
  `transform` und `opacity`. Lichter und Anhänger sind deshalb HTML und kein SVG — in einem SVG
  müsste der Browser für jedes Funkeln die ganze Girlande neu zeichnen.
- **Es schneit nie hinter einer deckenden Fläche.** Zwei Schichten, eine über dem Dashboard und
  eine im Schoner; alles Bewegte trägt `.anlass-bewegt`, und zwei CSS-Regeln halten jeweils die
  Schicht an, die gerade nicht zu sehen ist. Die Schicht über dem Dashboard steht dafür im DOM
  **nach** dem Schoner (Geschwister-Regel) — ein Test hält die Reihenfolge fest.
- **Gebaut wird nur bei geänderter Signatur** (`anlassZustand().signatur`: Anlass, Advent,
  Figur, Schildtext — also einmal am Tag). `anlassAnwenden()` läuft bei jedem Config-Abruf mit
  und tut fast immer nichts. Der Schoner baut sein Inneres beim Erzeugen neu (`innerHTML`) —
  deshalb wird danach einmal erzwungen, sonst fehlt die Schicht dort.
- **Ein eigenes Stylesheet** (`anlass.css`), das nur `dashboard.html` lädt: Der Editor lädt
  `dashboard.css` und bleibt damit, wie er ist.
- **Ohne „Hintergrund langsam bewegen" bleibt, was stillsteht**: bunte Karten, Girlande, Szene.
  Schnee, Schlitten und die Gäste gibt es nur bewegt.

**Flüssig heißt: nur die Grafikeinheit bewegt** (seit 1.0.42 — und das gilt für JEDE neue
Animation hier, nicht nur für Weihnachten). Die Vorgabe: *„Animationen müssen flüssig laufen,
ohne Ruckeln, ohne Hängen, ohne langsam zu werden. Auch wenn man den Bildschirm antippt."*
1.0.41 hat das nicht geleistet, und die Messung auf dem Surface Go sagt, warum: **198 % eines
Kerns und 46 % der Grafikeinheit**, dauerhaft. Schuld waren Bewegungen **innerhalb von
SVG-Zeichnungen** (Baumlichter, Winken, Flammen, Rauch, die Strahlen der Sonne) samt
Schlagschatten darauf: Die rechnet der Browser auf dem Hauptstrang und zeichnet für jedes Bild
die ganze Zeichnung neu. Fünf Regeln, jede mit Test:
1. **Bewegt wird nur HTML, nie eine Form in einem SVG.** Jede Zeichnung ist ein Kasten
   (`.anlass-bild`, `.ort-bild`): das stehende SVG, daneben die bewegten Teile als eigene
   Elemente, in Prozent daraufgelegt. Das gilt auch für die **Ortszeichen** der Karten.
2. **Nur `transform` und `opacity`.** Alles andere (Farbe, Größe, Schatten) rechnet der
   Hauptstrang.
3. **Kein Filter auf etwas Bewegtem** — ein Schlagschatten nur am stehenden SVG.
4. **Was verdeckt ist, wird nicht gezeichnet**: Die Schicht unter dem liegenden Schoner ist
   `visibility: hidden`, nicht nur angehalten. Und die großen weichgezeichneten Flächen des
   Alltags (`.lebendig`, die Bühne) sind zu Weihnachten aus — unter deckend bunten Karten sieht
   man sie nicht (`buehneSperren()`).
5. **WENIGE Ebenen** (seit 1.0.43). Regel 1–4 allein reichten nicht: Mit 1.0.42 lag der
   Hauptstrang bei 2,5 % — aber der **Compositor-Faden** bei 45 % eines Kerns und der
   Grafikprozess bei 64 %, weil rund zweihundert Ebenen in jedem Bild einzeln fortgeschrieben
   und gezeichnet werden wollen. Deshalb: Schnee ist **drei Lagen** (ein Bild voller Flocken,
   gekachelt, das um seine Höhe läuft) statt 48 Flocken; die 32 Lichter atmen in **vier
   Gruppen**; Baumlichter ebenso; das kleine Ortssymbol **steht still**, bewegt wird nur die
   Silhouette. Ein Test begrenzt die Schicht auf fünfzig bewegte Ebenen.
6. **Keine Deckkraft auf einem Kasten, in dem sich etwas bewegt** — die Grafikeinheit müsste
   ihn in jedem Bild erst gesondert zeichnen und dann abblenden. Die Blässe der Ortssilhouette
   sitzt deshalb an den Blättern (`--ort-deck`).
7. **Liegt der Schoner, ruht das Dashboard** (`body.schoner-deckt`, `content-visibility:
   hidden`). Was dort animiert — die Pfeile der Energiekarte etwa —, lief unsichtbar weiter:
   ohne jede sichtbare Bewegung 20 % Renderer und 30 % Grafikprozess, mit ruhendem Dashboard
   3 % und 1 %. Gesetzt wird erst nach der Blende, weggenommen **vor** `schoner.verbergen()`.
8. **Eine GROSSE bewegte Ebene in einer Karte mit runden Ecken ist teuer, kleine sind es
   nicht.** In 1.0.43 fiel der Schnee um den Schneemann der Außen-Karten als eine Lage, doppelt
   so hoch wie die Silhouette. Sie muss an den runden Ecken der Karte abgeschnitten werden, und
   das kostet nach Fläche: Die Bildrate fiel von 60 auf 38. Ohne diese eine Lage: 59,8. Jetzt
   fallen dort drei kleine Flocken — wie der Rauch des Hauses, der fast nichts kostet.
9. **`requestAnimationFrame` zählt die falschen Bilder.** Es zählt die des Hauptstrangs; die
   Animationen laufen aber auf dem Compositor. Gemessen am selben Stand: 24 Bilder pro Sekunde
   laut `requestAnimationFrame`, **59,3 laut Chromium selbst** (`Display::DrawAndSwap`). Die
   Wahrheit steht in `GET /api/debug/bildfluss` (zeichnet mit `contentTracing` auf und zählt die
   Ereignisse); `/api/anzeige/bildrate` bleibt als grobe Auskunft über den Hauptstrang.

Der Stand nach alledem, auf dem Surface Go im Bildschirmschoner gemessen (1.0.46):
**59,3–59,7 gezeichnete Bilder pro Sekunde**, Hauptstrang 3 %, Compositor 26 %, Grafikprozess
49 % eines Kerns. Zum Vergleich: 1.0.41 lag bei 198 %, das Alltagsdesign (Bühne mit
Weichzeichner, Glaskarten mit `backdrop-filter`) liegt bei rund 170 % — das Weihnachtsdesign ist
jetzt deutlich sparsamer als der Alltag. Ob Hinlegen und Aufwecken sauber laufen, meldet
`POST /api/anzeige/zustand-pruefen` (mit `{"wecken":true}` tut die Anzeige vorher, was ein Tipp
täte).

10. **Nachmessen statt behaupten**: `werkzeuge/last-messen.ps1` auf dem Panel (per SSH) nennt
   CPU, Speicher und GPU der App. Welcher **Faden** rechnet, ist die eigentliche Auskunft
   (`CrRendererMain` = Hauptstrang, `Compositor`, `CrGpuMain`) — und einzelne Verdächtige lassen
   sich ohne neue Version prüfen: `/api/theme/import` nimmt einen CSS-Zusatz (`extraCss`), der
   nach zehn Sekunden auf der Wand gilt; danach `/api/theme/reset`. Im Browser sagt
   `document.getAnimations()`, ob ein Ziel ein `SVGElement` ist.

**Die Auftritte kommen gewürfelt** (`Auftritte` in `anlass.js`). Gewünscht: *„dass ab und zu, in
unregelmäßigen Zeitabschnitten, der Weihnachtsmann da so rumfliegt"* und *„vielleicht noch ein
paar mehr Animationen"*. Ein Zeitgeber würfelt, **wann** der nächste Auftritt ist, **welcher**
(Schlitten, Weihnachtsmann/Nikolaus, Rudolf vom Rand, Sternschnuppe, Geschenk am Fallschirm, auf
dem Dashboard auch der Adventskranz) und dazu Höhe, Seite und Tempo — nie derselbe zweimal
hintereinander. JavaScript **löst nur aus** (eine Klasse), die Bewegung bleibt eine einmalige
CSS-Animation. Der Zeitgeber läuft nur in der Schicht, die zu sehen ist
(`anlassGaesteAnpassen()` nach jedem Hinlegen und Aufstehen). Auf dem Dashboard kommt der erste
Auftritt nach wenigen Sekunden: Wer das Panel antippt, steht eine Minute davor, dann liegt der
Schoner wieder.

**Der Weihnachtsmann hat eine Stimme, und sie gehört zum Augenblick** (`spruchWaehlen()`,
`anlassTonSpielen()`). Die erste Fassung der Geräusche (1.0.42) war ein Glockenspiel, das beim
*Losfahren* der Figur klang — anderthalb Sekunden, bevor von ihr etwas zu sehen war. Die
Rückmeldung: *„Ich möchte nicht, dass die Vorwarnung kommt … sondern wenn der Weihnachtsmann von
unten kommt und winkt, dann kommt ho ho ho."* Ein Ton, der etwas ankündigt, ist ein Signalton;
gewünscht war, dass die Figur **selbst** etwas von sich gibt. Vier Punkte:
1. **Der Ton kommt, wenn zu sehen ist, was ihn macht** (`tonNach` je Auftritt): beim
   Weihnachtsmann, wenn er oben ist und winkt. Legt sich der Schoner vorher hin, entfällt er.
2. **Dreizehn aufgenommene Sprüche** (ElevenLabs, vom Nutzer erzeugt, `shared/toene/`). Welcher
   fällt, hängt am Auftritt **und am Tag**: am 5./6. Dezember „Der Nikolaus ist da", an einem
   Adventssonntag genau dieser Advent, an Heiligabend und im Januar das Passende, sonst
   „Ho, ho, ho". „Frohe Weihnachten" erst ab dem 20. Dezember — Ende November wäre es ein
   Versehen. Nie derselbe zweimal hintereinander.
3. **Notbehelfe in dieser Reihenfolge**: fehlt die Datei, spricht die Sprachausgabe von Windows
   („Microsoft Stefan"; die Stimmen müssen beim Aufbau vorgeladen werden, der erste Aufruf von
   `getVoices()` ist leer), dann das Glockenspiel. Zwei Aufnahmen haben schon Glocken — dazu
   kommen keine gerechneten Schellen.
4. **Nur auf dem Dashboard**, abschaltbar (`anlassTon`); im Bildschirmschoner bleibt die Wand
   still — die Schicht dort hat gar keinen Ton-Rückruf. Was zuletzt zu hören war, meldet
   `POST /api/anzeige/zustand-pruefen` (`stimmeErgebnis`, etwa „gespielt: hohoho-1").

5. **Auch die Geräusche sind Aufnahmen** (`EFFEKTE`, `klangFuer()`): Schlittengeläut, ein
   Hufgetrappel mit Peitschenknall bei 2,1 s und Rudolfs Halsband. Der Schlitten hat drei
   Fassungen — nur Geläut und Getrappel; dazu „Hüa, Rudolf!", so gelegt, dass der Ruf kurz vor
   dem Knall endet; oder „Und los geht's!", bei dem der Knall erst nach dem Satz kommt. Die
   gerechneten Töne (`tonSpielen()`) sind nur noch Notbehelf, wenn eine Datei fehlt. Legt sich
   der Schoner hin, hört auch auf, was gerade noch klingt (`anlassKlangStoppen()`).

Drei Rückmeldungen nach dem ersten Abend mit Ton (1.0.51), und jede ist eine Regel geworden:
- **„Lautstärke ist zu laut."** Die Aufnahmen liefen mit vollem Pegel. Jetzt geht alles durch
  einen Regler (`anlassLautstaerke`, ab Werk **30 %**), auch die Notbehelfe.
- **„Es kommen immer die gleichen, gefühlt."** Jeder Auftritt wurde einzeln gewürfelt, und auf
  dem Dashboard sieht man je Aufwecken nur ein, zwei — mit den Gewichten fast immer Schlitten
  oder Weihnachtsmann. **Zufall ohne Gedächtnis fühlt sich bei wenigen Ziehungen nicht wie
  Abwechslung an.** Jetzt wird **reihum aus einem Beutel** gezogen (`ausBeutel()`): alle hinein,
  gemischt, einer nach dem anderen; erst wenn er leer ist, neu gemischt, und nie zwei gleiche
  hintereinander. Das gilt für Auftritte, Sprüche und die Fassungen des Schlittens, und der
  Beutel überlebt Hinlegen und Aufwecken.
- **„Ein paar Sekunden bevor er wieder in den Screensaver geht, darf kein Einspieler kommen."**
  Ein Auftritt beginnt nur, wenn er samt Ton fertig wird und danach noch sechs Sekunden Ruhe
  bleiben (`passtNoch`, `schonerRest()`); sonst kommt er zurück in den Beutel und ist beim
  nächsten Aufwecken der erste.

**Ich kann nichts davon hören.** Geprüft sind Format, Dauer, Pegel und dass die Wiedergabe auf
dem Panel bis zum Ende läuft — nicht, wie es klingt, und nicht, ob der Ruf wirklich auf den
Knall trifft; die Zeiten stammen aus dem Pegelverlauf der Dateien.

**Die Ortszeichen haben eine Festfassung**: Auf dem Hausdach liegt Schnee (und im Fenster
brennt Licht), statt der drehenden Sonne steht ein Schneemann im Schneefall. Beide Fassungen
stehen immer im Markup; `anlass.css` schaltet um. So muss keine Karte neu gebaut werden, und
`buildCard()` weiß nichts vom Anlass.

Ansehen: `.scratch/karten-design/weihnacht-probe.html` zeigt den Schoner (die Fläche, die fast
immer zu sehen ist), `?dashboard` das Dashboard, `?tag`, `?datum=2026-12-06`, `?schnell`,
`?steh`, `?still`, `?aus`. **Alle** Kartentypen im Weihnachtskleid zeigt
`.scratch/karten-design/vorschau.html?weihnachten` (mit `&nur=climate` usw.) — dort ist die
Energiekarte aufgefallen.

Dabei gefunden: Die Design-Seite hat `hintergrundBewegung`, `desktopHintergrund` und
`rueckkehrSekunden` gespeichert, aber **nie geladen**. Sie zeigte immer die Vorgabe, und jedes
Speichern — auch wegen einer ganz anderen Einstellung — setzte alle drei darauf zurück.

Ansehen ohne Gerät: `.scratch/karten-design/schoner-probe.html` baut den Schoner von Hand auf
und legt ihn nach fünf Sekunden statt nach Minuten hin. `?hell` zeigt das helle Design, `?bild`
das Standbild statt der Wolken.

## Tests

```bash
npm test
```

820 Tests über Zustandslogik, Bildschirmschoner, Innen/Außen-Erkennung, Zugangsschutz, Kartenaufbau, Akkumeldung,
Dashboard-Austausch, die Live-Verbindung und den PowerShell-Vorspann. Electron wird dafür
nicht gebraucht; sechs Tests werden außerhalb von Windows übersprungen.

Neue Regeln in `decide()` gehören durch einen Test abgedeckt — dort steckt die Logik. Aber die
Lehre aus 1.0.0 ist eine andere: Der einzige Fehler, der es bis aufs Gerät geschafft hat, lag in
dem Pfad, den **kein** Test betreten hat. Wo die App den Rechner anfasst — PowerShell, Registry,
Netzwerkgrenzen — reicht Logikprüfung nicht; dort muss ein Test den echten Weg gehen.

## Veröffentlichen

**Fertige Arbeit wird gepusht, und eine Änderung am Panel wird auch gebaut — ohne Rückfrage.**
Das ist eine ausdrückliche Anweisung vom 2026-09-23: *„wenn du es hast frag nicht ob du es
pushen sollst sondern pusche es da ich jetzt weg bin wenn ich wieder komm drücke ich im panel au
updaten und fertig."* Er steht meistens nicht am Rechner; eine Rückfrage kostet ihn eine ganze
Runde, in der nichts passiert.

Also: nach jedem **abgeschlossenen Punkt** committen und pushen — bei mehreren Aufträgen einzeln,
nicht gesammelt —, dann `package.json` hochzählen und die Marke `X.Y.Z` pushen. **Nur die Marke
löst den Release-Lauf aus**, der Commit allein tut nichts. Danach den Lauf bis zum Ende verfolgen
und melden, ob Installer und `latest.yml` wirklich abholbar sind; ein Release, das nur „grün"
gemeldet wird, hat schon einmal nicht funktioniert (1.0.9).

Was das **nicht** heißt: Halbfertiges veröffentlichen. Der Testlauf muss durch sein — und zwar
der ganze, nicht nur die neue Datei. Der Windows-Läufer führt die sechs Tests aus, die hier
übersprungen werden, und genau dort ist 1.0.15 im ersten Anlauf gescheitert.

Scheitert der Lauf, **bevor** ein Release entstanden ist, wird die Marke auf den korrigierten
Stand umgesetzt statt die Version zu verbrennen: Gesehen hat sie niemand, und eine Lücke in der
Zählung müsste man später erklären. Ist ein Release schon draußen, gilt die Nummer als vergeben.

## Agent skills

### Issue tracker

Issues und Specs liegen als lokale Markdown-Dateien unter `.scratch/<feature-slug>/`.
Siehe `docs/agents/issue-tracker.md`.

### Triage labels

Die fünf kanonischen Rollen, unverändert: `needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, `wontfix`. Siehe `docs/agents/triage-labels.md`.

### Domain docs

Single-context: ein `CONTEXT.md` und `docs/adr/` im Wurzelverzeichnis. Siehe `docs/agents/domain.md`.
