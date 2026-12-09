'use strict';

/**
 * Der Waechter ueber die Anzeige: merkt, wenn das Dashboard haengt, und holt es zurueck.
 *
 * WARUM ES IHN GIBT
 *
 * Am 2026-12-08 kam die Frage "hat sich das Panel aufgehaengt?" -- und sie liess sich nicht
 * beantworten. Der Hauptprozess lief, der Setup-Server antwortete, Windows meldete keinen
 * Absturz. Nur: Ob die ANZEIGE (der Renderer) zwischendurch gestanden hatte, stand nirgends.
 * Bis 1.0.61 gab es dafuer keine Erkennung und keine Abhilfe -- ein abgestuerzter Renderer
 * haette ein schwarzes Fenster hinterlassen, ein haengender das letzte Bild, beides bis jemand
 * die App von Hand neu startet. An einer Wand, vor der niemand mit Tastatur sitzt, heisst das:
 * fuer immer.
 *
 * WIE ER ES MERKT
 *
 * Das Dashboard schickt alle fuenf Sekunden ein Lebenszeichen (preload: wallApi.lebenszeichen)
 * und sagt dazu, ob seit dem letzten Zeichen ein Bild gezeichnet wurde (EIN
 * requestAnimationFrame je Zeichen -- keine Dauerschleife, die das schwache Geraet belastet).
 * Daraus zwei Befunde:
 *
 *   stumm     -- seit STILLE_MS kein Lebenszeichen: Der Hauptstrang der Seite haengt (Endlos-
 *                schleife, Speicher) oder der Prozess ist weg.
 *   ohneBild  -- Lebenszeichen kommen, aber seit OHNE_BILD_MS kein Bild: Die Seite lebt, aber
 *                Chromium zeichnet sie nicht (Fenster fuer verdeckt gehalten, Grafikprozess
 *                haengt). Genau so stand am 2026-11-28 das letzte Bild an der Wand, waehrend die
 *                App Toene spielte.
 *
 * WAS ER TUT
 *
 *   stumm     -> die ganze App neu starten. Das dauert am Geraet eine Sekunde und ist der EINZIGE
 *                Weg, der am 2026-12-08 nachweislich geholfen hat: Im Geraetetest (Renderer per
 *                NtSuspendProcess angehalten) liess sowohl `forcefullyCrashRenderer()` (1.0.62)
 *                als auch das direkte Beenden des Prozesses (1.0.63) ein Fenster OHNE Prozess und
 *                ohne Seite zurueck -- das Neuladen danach blieb haengen, vier von vier Malen.
 *                Nicht wieder "erst die Seite versuchen" einbauen, ohne es am Geraet zu belegen.
 *   ohneBild  -> erst die Seite neu laden (sie lebt ja und nimmt das an), dann die App.
 *   Absturz   -> main.js laedt die Seite neu; meldet sie sich nicht binnen NACHFRIST_MS, gilt sie
 *                als stumm.
 *
 *   Gegen Dauerschleifen: hoechstens SCHNELLE_NEUSTARTS App-Neustarts in NEUSTART_FENSTER_MS,
 *   danach nur noch einer je NEUSTART_RUHE_MS. Ein Geraet, bei dem etwas grundsaetzlich nicht
 *   stimmt, soll nicht im Minutentakt neu starten -- sonst ist auch die Weboberflaeche nie lange
 *   genug da, um nachzusehen. Die Zeitpunkte ueberleben den Neustart im Speicher (main.js).
 *
 * WAS ER NICHT FUER EINEN HAENGER HAELT
 *
 *   - Ein ausgeschaltetes Panel (Nachtsperre): Dann wird zu Recht nichts gezeichnet.
 *   - Eine Luecke im EIGENEN Takt: Hat das Geraet geschlafen oder stand der Hauptprozess, fehlen
 *     die Lebenszeichen aus demselben Grund -- die Uhr faengt neu an.
 *   - Andere Seiten als das Dashboard (Update laeuft, Warten auf die Einrichtung): Die schicken
 *     keine Lebenszeichen und werden nicht bewacht.
 *   - Die Zeit direkt nach dem Laden: Jede frisch geladene Seite bekommt die volle Frist.
 *
 * Reine Entscheidung: Dieses Modul fasst kein Fenster an. main.js fragt im Takt `pruefen()` und
 * fuehrt aus, was herauskommt -- deshalb laesst sich jeder Fall ohne Electron pruefen.
 */

const TAKT_MS = 5000;                 // so oft kommt ein Lebenszeichen, so oft wird geprueft
const STILLE_MS = 45000;              // so lange ohne Lebenszeichen: die Seite haengt
const OHNE_BILD_MS = 90000;           // so lange Lebenszeichen ohne Bild: es wird nicht gezeichnet
const LUECKE_MS = 20000;              // groessere Luecke im eigenen Takt: das Geraet stand
const NACHFRIST_MS = 25000;           // so schnell muss sich die Seite nach einem Eingriff melden
const SCHNELLE_NEUSTARTS = 3;         // so viele App-Neustarts ohne Wartezeit ...
const NEUSTART_FENSTER_MS = 30 * 60000;   // ... in diesem Zeitraum,
const NEUSTART_RUHE_MS = 10 * 60000;      // danach nur noch einer je so lange

class AnzeigeWaechter {
  /**
   * @param {object} o
   * @param {number[]} [o.neustarts]  wann die App zuletzt vom Waechter neu gestartet wurde
   *                                  (ueberlebt den Neustart nur, weil main.js es speichert)
   */
  constructor(o) {
    const opt = o || {};
    this.scharf = false;
    this.letztesZeichen = 0;
    this.letztesBild = 0;
    this.letztePruefung = 0;
    this.neustarts = (Array.isArray(opt.neustarts) ? opt.neustarts : []).map(Number).filter(Number.isFinite).slice(-10);
    this.neuGeladen = false;          // ohneBild: die Seite wurde schon einmal neu geladen
    this.eingriffe = 0;               // seit dem Start der App
    this.letzterEingriff = null;      // { wann, befund, tun }
  }

  /** Eine Seite ist fertig geladen. Bewacht wird nur das Dashboard. */
  seiteGeladen(istDashboard, jetzt) {
    this.scharf = !!istDashboard;
    this.frist(jetzt);
  }

  /** Die volle Frist beginnt neu -- nach dem Laden, nach einem Eingriff, nach einer Luecke. */
  frist(jetzt) {
    this.letztesZeichen = jetzt;
    this.letztesBild = jetzt;
    this.letztePruefung = jetzt;
  }

  /**
   * Ein Lebenszeichen der Seite. `bild`: seit dem letzten Zeichen wurde gezeichnet.
   * `sichtbar`: Die Seite haelt sich selbst fuer sichtbar -- tut sie das nicht, zeichnet
   * Chromium nicht, auch wenn ein letztes Bild noch durchgerutscht ist.
   */
  lebenszeichen(d, jetzt) {
    this.letztesZeichen = jetzt;
    if (d && d.bild === true && d.sichtbar !== false) { this.letztesBild = jetzt; this.neuGeladen = false; }
  }

  /**
   * Im Takt gerufen. `lage.panelAn === false`: Der Bildschirm ist aus, es muss nichts gezeichnet
   * werden.
   *
   * Zurueck: { tun, befund }
   *   tun     'nichts' | 'neuLaden' | 'neuStarten'
   *   befund  'stumm' | 'ohneBild' | null
   */
  pruefen(jetzt, lage) {
    const NICHTS = { tun: 'nichts', befund: null };
    if (!this.scharf) { this.letztePruefung = jetzt; return NICHTS; }
    // Der eigene Takt hatte eine Luecke: Das Geraet hat geschlafen oder der Hauptprozess stand.
    // Die Lebenszeichen fehlen dann aus demselben Grund und beweisen nichts.
    if (this.letztePruefung && jetzt - this.letztePruefung > LUECKE_MS) { this.frist(jetzt); return NICHTS; }
    this.letztePruefung = jetzt;
    if (lage && lage.panelAn === false) this.letztesBild = jetzt;

    let befund = null;
    if (jetzt - this.letztesZeichen > STILLE_MS) befund = 'stumm';
    else if (jetzt - this.letztesBild > OHNE_BILD_MS) befund = 'ohneBild';
    if (!befund) return NICHTS;

    let tun;
    if (befund === 'ohneBild' && !this.neuGeladen) {
      // Die Seite lebt: Ein Neuladen nimmt sie an, und oft genuegt es.
      tun = 'neuLaden';
      this.neuGeladen = true;
    } else {
      if (!this.neustartErlaubt(jetzt)) return NICHTS;
      tun = 'neuStarten';
      this.neustarts = this.neustarts.concat(jetzt).slice(-10);
    }
    this.eingriffe += 1;
    this.letzterEingriff = { wann: jetzt, befund, tun };
    // Nach dem Eingriff eine kurze Nachfrist: Kommt die Seite nicht wieder, geht es nach
    // NACHFRIST_MS weiter, statt auf ein "fertig geladen" zu warten, das nie eintrifft. (Kommt
    // sie, setzt seiteGeladen() die volle Frist.)
    this.nachfrist(jetzt);
    return { tun, befund };
  }

  nachfrist(jetzt) {
    this.letztesZeichen = jetzt - (STILLE_MS - NACHFRIST_MS);
    this.letztesBild = jetzt - (OHNE_BILD_MS - NACHFRIST_MS);
    this.letztePruefung = jetzt;
  }

  /** Die Bremse gegen Dauerschleifen: ein paar schnelle Neustarts, danach mit Abstand. */
  neustartErlaubt(jetzt) {
    const juengste = this.neustarts.filter(t => jetzt - t < NEUSTART_FENSTER_MS && t <= jetzt);
    if (juengste.length < SCHNELLE_NEUSTARTS) return true;
    return jetzt - Math.max(...juengste) >= NEUSTART_RUHE_MS;
  }

  /** Der Renderer ist von selbst gestorben (main.js: render-process-gone). */
  abgestuerzt(jetzt, grund) {
    this.eingriffe += 1;
    this.letzterEingriff = { wann: jetzt, befund: 'abgestuerzt', tun: 'neuLaden', grund: String(grund || '').slice(0, 40) };
    // Meldet sich die neu geladene Seite nicht bald, ist sie stumm -- dann startet die App neu.
    this.nachfrist(jetzt);
  }

  /** Fuer die Statusseite. */
  stand(jetzt) {
    return {
      bewacht: this.scharf,
      letztesZeichenVorMs: this.scharf && this.letztesZeichen ? Math.max(0, jetzt - this.letztesZeichen) : null,
      eingriffe: this.eingriffe,
      letzterEingriff: this.letzterEingriff,
      // Der letzte App-Neustart durch den Waechter -- aus dem Speicher, denn `eingriffe` faengt
      // mit jedem Neustart bei null an, und gerade der Neustart ist der Eingriff bei einer
      // stummen Anzeige. Ohne das stuende nach jedem behobenen Haenger "kein Haenger" da.
      letzterNeustart: this.neustarts.length ? Math.max(...this.neustarts) : null
    };
  }
}

/** Was im Protokoll steht -- an EINER Stelle, damit Protokoll und Statusseite dasselbe sagen. */
function beschreibung(e) {
  const befund = {
    stumm: 'Die Anzeige antwortet nicht mehr',
    ohneBild: 'Die Anzeige lebt, zeichnet aber kein Bild mehr',
    abgestuerzt: 'Der Prozess der Anzeige ist abgestuerzt'
  }[e.befund] || 'Die Anzeige haengt';
  const tun = {
    neuLaden: 'sie wird neu geladen',
    neuStarten: 'die App startet neu'
  }[e.tun] || '';
  return befund + (tun ? ' -- ' + tun + '.' : '.');
}

module.exports = { AnzeigeWaechter, beschreibung, TAKT_MS, STILLE_MS, OHNE_BILD_MS, LUECKE_MS, NACHFRIST_MS,
  SCHNELLE_NEUSTARTS, NEUSTART_FENSTER_MS, NEUSTART_RUHE_MS };
