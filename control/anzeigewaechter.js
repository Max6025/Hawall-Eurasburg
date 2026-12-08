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
 * WAS ER TUT -- in Stufen, damit ein Irrtum billig bleibt:
 *
 *   1. ohneBild: Seite neu laden. stumm: Renderer beenden (eine haengende Seite nimmt kein
 *      Neuladen an) -- main.js laedt danach neu.
 *   2. Nach einem Eingriff muss sich die Seite binnen NACHFRIST_MS melden. Hilft es
 *      VERSUCHE-mal innerhalb von FENSTER_MS nicht: die ganze App neu starten. Das erneuert auch
 *      den Grafikprozess, dauert am Geraet eine Sekunde und hat am 2026-12-08 als Einziges
 *      geholfen, als der Renderer angehalten war.
 *   3. Hoechstens ein App-Neustart je NEUSTART_SPERRE_MS -- sonst startet ein Geraet, bei dem
 *      etwas grundsaetzlich nicht stimmt, in Dauerschleife neu, und dann ist auch die
 *      Weboberflaeche nie lange genug da, um nachzusehen. Solange die Sperre gilt, wird die
 *      Seite nur noch alle RUHE_MS angefasst: Ist das Geraet ueberlastet (2026-12-05: 327
 *      PowerShell-Prozesse), macht staendiges Neuladen es schlimmer.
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
const FENSTER_MS = 10 * 60000;        // in diesem Zeitraum zaehlen die Versuche zusammen
const VERSUCHE = 2;                   // so viele Versuche mit der Seite, dann die ganze App
const NACHFRIST_MS = 25000;           // so schnell muss sich die Seite nach einem Eingriff melden
const NEUSTART_SPERRE_MS = 30 * 60000;
const RUHE_MS = 5 * 60000;            // Abstand der Versuche, solange der App-Neustart gesperrt ist

class AnzeigeWaechter {
  /**
   * @param {object} o
   * @param {number} [o.letzterNeustart]  wann die App zuletzt vom Waechter neu gestartet wurde
   *                                      (ueberlebt den Neustart nur, wenn main.js es speichert)
   */
  constructor(o) {
    const opt = o || {};
    this.scharf = false;
    this.letztesZeichen = 0;
    this.letztesBild = 0;
    this.letztePruefung = 0;
    this.letzterNeustart = Number(opt.letzterNeustart) || 0;
    this.versuche = [];               // Zeitpunkte der Eingriffe im laufenden Fenster
    this.eingriffe = 0;               // seit dem Start der App
    this.letzterEingriff = null;      // { wann, befund, tun }
    // Merker fuer main.js: Den Renderer hat der Waechter gerade selbst beendet -- das folgende
    // "Prozess ist weg" ist dann kein zweiter Vorfall.
    this.selbstBeendet = false;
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
    if (d && d.bild === true && d.sichtbar !== false) this.letztesBild = jetzt;
  }

  /**
   * Im Takt gerufen. `lage.panelAn === false`: Der Bildschirm ist aus, es muss nichts gezeichnet
   * werden.
   *
   * Zurueck: { tun, befund }
   *   tun     'nichts' | 'neuLaden' | 'beenden' | 'neuStarten'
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

    this.versuche = this.versuche.filter(t => jetzt - t < FENSTER_MS);
    let tun;
    if (this.versuche.length >= VERSUCHE && jetzt - this.letzterNeustart > NEUSTART_SPERRE_MS) {
      tun = 'neuStarten';
      this.letzterNeustart = jetzt;
      this.versuche = [];
    } else if (this.versuche.length >= VERSUCHE && jetzt - this.versuche[this.versuche.length - 1] < RUHE_MS) {
      // Die Seite kommt nicht, und die App darf noch nicht wieder neu starten: abwarten statt
      // im Halbminutentakt neu zu laden.
      return NICHTS;
    } else {
      // Beim ersten Mal ohne Bild genuegt oft ein Neuladen. Bleibt es dabei, oder antwortet die
      // Seite gar nicht, wird der Renderer beendet -- eine haengende Seite laedt nicht neu.
      tun = (befund === 'ohneBild' && this.versuche.length === 0) ? 'neuLaden' : 'beenden';
      this.versuche.push(jetzt);
    }
    this.eingriffe += 1;
    this.letzterEingriff = { wann: jetzt, befund, tun };
    // Nach dem Eingriff eine kurze Nachfrist: Die Seite braucht ein paar Sekunden, um wieder zu
    // kommen. Kommt sie nicht, greift der Waechter nach NACHFRIST_MS erneut ein, statt auf ein
    // "fertig geladen" zu warten, das nie eintrifft. (Kommt sie, setzt seiteGeladen() die volle
    // Frist.)
    this.letztesZeichen = jetzt - (STILLE_MS - NACHFRIST_MS);
    this.letztesBild = jetzt - (OHNE_BILD_MS - NACHFRIST_MS);
    return { tun, befund };
  }

  /** Der Renderer ist von selbst gestorben (main.js: render-process-gone). */
  abgestuerzt(jetzt, grund) {
    this.eingriffe += 1;
    this.letzterEingriff = { wann: jetzt, befund: 'abgestuerzt', tun: 'neuLaden', grund: String(grund || '').slice(0, 40) };
    this.frist(jetzt);
  }

  /** Fuer die Statusseite. */
  stand(jetzt) {
    return {
      bewacht: this.scharf,
      letztesZeichenVorMs: this.scharf && this.letztesZeichen ? Math.max(0, jetzt - this.letztesZeichen) : null,
      eingriffe: this.eingriffe,
      letzterEingriff: this.letzterEingriff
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
    beenden: 'ihr Prozess wird beendet und neu gestartet',
    neuStarten: 'die Versuche mit der Seite haben nicht geholfen, die App startet neu'
  }[e.tun] || '';
  return befund + (tun ? ' -- ' + tun + '.' : '.');
}

module.exports = { AnzeigeWaechter, beschreibung, TAKT_MS, STILLE_MS, OHNE_BILD_MS, LUECKE_MS, FENSTER_MS, VERSUCHE, NACHFRIST_MS, NEUSTART_SPERRE_MS, RUHE_MS };
