// Der Waechter ueber die Anzeige.
//
// Anlass (2026-12-08): "Hat sich das Panel aufgehaengt? Falls ja: beheben, und das darf nie
// wieder passieren." Die Frage liess sich nicht beantworten -- es gab keine Erkennung dafuer, ob
// die Anzeige steht, und keine Abhilfe: Ein abgestuerzter Renderer haette ein schwarzes Fenster
// hinterlassen, ein haengender das letzte Bild, bis jemand die App von Hand neu startet.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const W = require('../control/anzeigewaechter');
const { pruefungen } = require('../server/systemstatus');

const lies = (...teile) => fs.readFileSync(path.join(__dirname, '..', ...teile), 'utf8').replace(/\r\n/g, '\n');
const S = 1000;

/** Laesst die Zeit in Takten laufen. `zeichen(t)` sagt, welches Lebenszeichen zur Zeit t kommt (oder null). */
function lauf(w, von, bis, zeichen, lage) {
  const ergebnisse = [];
  for (let t = von; t <= bis; t += W.TAKT_MS) {
    const z = zeichen ? zeichen(t) : null;
    if (z) w.lebenszeichen(z, t);
    const e = w.pruefen(t, lage || { panelAn: true });
    if (e.tun !== 'nichts') ergebnisse.push({ t, ...e });
  }
  return ergebnisse;
}
const GESUND = () => ({ bild: true, sichtbar: true });

test('Eine gesunde Anzeige wird in Ruhe gelassen -- auch ueber Stunden', () => {
  const w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, 0);
  assert.deepStrictEqual(lauf(w, 0, 6 * 3600 * S, GESUND), []);
  assert.strictEqual(w.stand(6 * 3600 * S).eingriffe, 0);
});

test('Kommt kein Lebenszeichen mehr, wird der Prozess der Anzeige beendet -- nach 45 Sekunden', () => {
  const w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, 0);
  // Zwei Minuten gesund, dann haengt der Hauptstrang der Seite.
  const e = lauf(w, 0, 200 * S, t => (t <= 120 * S ? GESUND() : null));
  assert.strictEqual(e.length >= 1, true);
  assert.deepStrictEqual({ tun: e[0].tun, befund: e[0].befund }, { tun: 'beenden', befund: 'stumm' });
  // Eine haengende Seite nimmt kein Neuladen an -- deshalb nicht 'neuLaden'.
  assert.strictEqual(e[0].t > 120 * S + W.STILLE_MS, true);
  assert.strictEqual(e[0].t <= 120 * S + W.STILLE_MS + W.TAKT_MS, true);
});

test('Lebt die Seite, zeichnet aber nicht, wird erst neu geladen, dann der Prozess beendet', () => {
  const T0 = 500 * 3600 * S;
  const w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, T0);
  // So stand am 2026-11-28 das letzte Bild an der Wand, waehrend die App Toene spielte.
  const e = lauf(w, T0, T0 + 300 * S, () => ({ bild: false, sichtbar: true }));
  assert.deepStrictEqual(e.slice(0, 3).map(x => x.tun), ['neuLaden', 'beenden', 'neuStarten']);
  assert.strictEqual(e.every(x => x.befund === 'ohneBild'), true);
  assert.strictEqual(e[0].t - T0 > W.OHNE_BILD_MS, true);
  // Haelt sich die Seite selbst fuer versteckt, zaehlt ein durchgerutschtes Bild nicht.
  const v = new W.AnzeigeWaechter();
  v.seiteGeladen(true, 0);
  assert.strictEqual(lauf(v, 0, 120 * S, () => ({ bild: true, sichtbar: false }))[0].befund, 'ohneBild');
});

test('Helfen zwei Versuche nicht, startet die App neu -- schnell, aber hoechstens einmal in 30 Minuten', () => {
  // Eine echte Uhrzeit als Anfang: Gegen "nie neu gestartet" (0) ist die Sperre laengst vorbei.
  const T0 = 500 * 3600 * S;
  const w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, T0);
  const e = lauf(w, T0, T0 + 45 * 60 * S, null);
  // Zwei Versuche mit der Seite, dann die App.
  assert.deepStrictEqual(e.slice(0, 3).map(x => x.tun), ['beenden', 'beenden', 'neuStarten']);
  // Vom Beginn des Haengers bis zum Neustart der App vergehen keine zwei Minuten: 45 s bis zum
  // ersten Eingriff, dann je eine Nachfrist. Am 2026-12-08 waren es mit drei vollen Fristen drei.
  assert.strictEqual(e[1].t - e[0].t <= W.NACHFRIST_MS + W.TAKT_MS, true);
  assert.strictEqual(e[2].t - T0 <= W.STILLE_MS + 2 * W.NACHFRIST_MS + 3 * W.TAKT_MS, true);
  assert.strictEqual(e[2].t - T0 < 120 * S, true);
  // In 45 Minuten Dauerausfall: zwei Neustarts, nicht einer je Minute.
  const neustarts = e.filter(x => x.tun === 'neuStarten');
  assert.strictEqual(neustarts.length, 2);
  assert.strictEqual(neustarts[1].t - neustarts[0].t > W.NEUSTART_SPERRE_MS, true);
  // Solange die App nicht neu starten darf, wird die Seite weiter versucht -- aber mit Abstand,
  // nicht im Halbminutentakt: Ein ueberlastetes Geraet macht staendiges Neuladen schlimmer.
  const dazwischen = e.filter(x => x.tun === 'beenden' && x.t > neustarts[0].t && x.t < neustarts[1].t);
  assert.strictEqual(dazwischen.length >= 4, true, 'aufgegeben wird nie');
  assert.strictEqual(dazwischen.length <= 9, true, 'aber auch nicht gehaemmert');
  // Die Sperre ueberlebt den Neustart, wenn main.js den Zeitpunkt mitgibt.
  const nach = new W.AnzeigeWaechter({ letzterNeustart: T0 });
  nach.seiteGeladen(true, T0 + 60 * S);
  assert.strictEqual(lauf(nach, T0 + 60 * S, T0 + 20 * 60 * S, null).some(x => x.tun === 'neuStarten'), false);
  const main = lies('main.js');
  assert.match(main, /new AnzeigeWaechter\(\{ letzterNeustart: store\.get\('anzeigeWaechterNeustart'\) \}\)/);
  assert.match(main, /store\.set\('anzeigeWaechterNeustart', Date\.now\(\)\);\s+app\.relaunch\(\);\s+app\.exit\(0\);/);
});

test('Einzelne Vorfaelle mit Abstand fuehren nie zum Neustart der App', () => {
  const w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, 0);
  // Alle 20 Minuten haengt die Seite einmal und kommt nach dem Eingriff wieder.
  let haengtAb = 20 * 60 * S;
  const e = [];
  for (let t = 0; t <= 4 * 3600 * S; t += W.TAKT_MS) {
    if (t < haengtAb) w.lebenszeichen(GESUND(), t);
    const r = w.pruefen(t, { panelAn: true });
    if (r.tun !== 'nichts') { e.push(r.tun); haengtAb = t + 20 * 60 * S; }
  }
  assert.strictEqual(e.length >= 10, true);
  assert.strictEqual(e.every(x => x === 'beenden'), true);
});

test('Kein Haenger: ausgeschaltetes Panel, eine Luecke im eigenen Takt, andere Seiten, frisch geladen', () => {
  // Nachtsperre: Es wird zu Recht nichts gezeichnet.
  let w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, 0);
  assert.deepStrictEqual(lauf(w, 0, 8 * 3600 * S, () => ({ bild: false, sichtbar: true }), { panelAn: false }), []);
  // ... aber eine Seite, die gar nicht mehr antwortet, haengt auch nachts.
  assert.strictEqual(lauf(w, 8 * 3600 * S + W.TAKT_MS, 8 * 3600 * S + 120 * S, null, { panelAn: false })[0].befund, 'stumm');

  // Das Geraet hat geschlafen: Die Lebenszeichen fehlen aus demselben Grund wie der eigene Takt.
  w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, 0);
  lauf(w, 0, 60 * S, GESUND);
  assert.deepStrictEqual(w.pruefen(60 * S + 3 * 3600 * S, { panelAn: true }), { tun: 'nichts', befund: null });
  // Danach laeuft die Frist neu -- und greift, wenn die Seite wirklich nicht wiederkommt.
  assert.strictEqual(lauf(w, 60 * S + 3 * 3600 * S + W.TAKT_MS, 60 * S + 3 * 3600 * S + 120 * S, null).length >= 1, true);

  // Update-Seite, Warte-Seite: schicken keine Lebenszeichen und werden nicht bewacht.
  w = new W.AnzeigeWaechter();
  w.seiteGeladen(false, 0);
  assert.deepStrictEqual(lauf(w, 0, 3600 * S, null), []);
  assert.strictEqual(w.stand(3600 * S).bewacht, false);

  // Frisch geladen: die volle Frist, auch wenn das erste Zeichen auf sich warten laesst.
  w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, 1000 * S);
  assert.deepStrictEqual(lauf(w, 1000 * S, 1000 * S + W.STILLE_MS - W.TAKT_MS, null), []);
});

test('Nach einem Eingriff: Kommt die Seite wieder, ist Ruhe -- kommt sie nicht, geht es weiter', () => {
  // Sie kommt wieder (main.js meldet "fertig geladen", die Lebenszeichen laufen): kein zweiter Eingriff.
  let w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, 0);
  const erster = lauf(w, 0, 60 * S, null);
  assert.strictEqual(erster.length, 1);
  const t1 = erster[0].t;
  w.seiteGeladen(true, t1 + 4 * S);
  assert.deepStrictEqual(lauf(w, t1 + W.TAKT_MS, t1 + 3600 * S, GESUND), []);
  // Sie kommt nie wieder (kein "fertig geladen"): Der Waechter wartet nicht ewig darauf.
  w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, 0);
  const e = lauf(w, 0, 150 * S, null);
  assert.strictEqual(e.length >= 2, true);
  assert.strictEqual(e[1].t - e[0].t >= W.NACHFRIST_MS, true);
});

test('Ein Absturz des Renderers wird vermerkt und die Seite neu geladen', () => {
  const w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, 0);
  w.abgestuerzt(5000, 'oom');
  const s = w.stand(6000);
  assert.strictEqual(s.eingriffe, 1);
  assert.deepStrictEqual(s.letzterEingriff, { wann: 5000, befund: 'abgestuerzt', tun: 'neuLaden', grund: 'oom' });

  const main = lies('main.js');
  const bewachen = main.slice(main.indexOf('function anzeigeBewachen(fenster)'), main.indexOf('function loadCurrentView()'));
  // Ohne diesen Hoerer bliebe das Fenster nach einem Absturz schwarz.
  assert.match(bewachen, /wc\.on\('render-process-gone'/);
  assert.match(bewachen, /if \(grund === 'clean-exit'\) return;/);
  assert.match(bewachen, /loadCurrentView\(\)/);
  // Direkt beenden -- forcefullyCrashRenderer() allein liess am Geraet ein Fenster ohne Seite zurueck.
  assert.match(bewachen, /process\.kill\(pid\)/);
  assert.match(bewachen, /wc\.forcefullyCrashRenderer\(\)/);
  assert.match(bewachen, /wc\.on\('did-finish-load'/);
  // Waehrend einer Wartung wird kein Bild erwartet -- sonst naehme der Waechter dem, der an
  // Windows arbeitet, das Fenster weg.
  assert.match(bewachen, /zustand\.taskleisteBis > Date\.now\(\)/);
  assert.match(main, /anzeigeBewachen\(mainWindow\);/);
});

test('Die Anzeige schickt ihr Lebenszeichen -- sparsam, und nur auf dem Panel', () => {
  const seite = lies('renderer', 'dashboard.html');
  const block = seite.slice(seite.indexOf('(function lebenszeichenSenden() {'));
  const stueck = block.slice(0, block.indexOf('})();'));
  assert.match(stueck, /if \(!IM_PANEL \|\| !window\.wallApi/);
  assert.match(stueck, /setInterval\(zeichen, 5000\)/);
  // EIN Bild je Zeichen, keine Dauerschleife: requestAnimationFrame ruft sich hier nicht selbst.
  assert.strictEqual((stueck.match(/requestAnimationFrame\(/g) || []).length, 1);
  assert.strictEqual(W.TAKT_MS, 5000);
  const preload = lies('preload.js');
  assert.match(preload, /lebenszeichen: \(d\) => ipcRenderer\.send\('anzeige-lebenszeichen'/);
  assert.match(lies('main.js'), /ipcMain\.on\('anzeige-lebenszeichen'/);
});

test('"Verdeckt" wird nicht mehr bei jedem Neuladen der Seite gemeldet', () => {
  // Bis 1.0.61 stand bei jedem Speichern der Einstellungen "zeichnet nicht mehr" im Protokoll
  // (der Browser meldet beim Entladen kurz "hidden") -- zwoelf Fehlalarme ohne ein einziges
  // "zeichnet wieder".
  const seite = lies('renderer', 'dashboard.html');
  const fn = seite.slice(seite.indexOf('function sichtbarkeitMelden()'), seite.indexOf("document.addEventListener('visibilitychange', sichtbarkeitMelden);"));
  assert.match(fn, /if \(document\.visibilityState === 'hidden'\) sichtbarkeitUhr = setTimeout\(senden, 2000\);/);
  assert.match(fn, /if \(zustand === sichtbarkeitGemeldet\) return;/);
});

test('Die Statusseite sagt, ob die Anzeige laeuft und ob der Waechter eingreifen musste', () => {
  const GUT = {
    konfiguriert: true, haVerbunden: true, dashboards: 1, hauptKarten: 3,
    panel: { panelOn: true, reason: 'dauerbetrieb', nightModeEnabled: true, nightStart: '23:00', nightEnd: '06:30',
      schlafZeitgeber: { ac: 0, dc: 0 }, systemWachhalten: true, systemWachGestellt: true, letzteSchlafluecke: null, taskleisteBis: 0 }
  };
  const finde = (anzeige) => pruefungen({ ...GUT, anzeige }).pruefungen.find(e => e.schluessel === 'anzeige');
  assert.strictEqual(finde({ bewacht: true, letztesZeichenVorMs: 2000, eingriffe: 0, letzterEingriff: null }).stufe, 'ok');
  const still = finde({ bewacht: true, letztesZeichenVorMs: 31000, eingriffe: 0, letzterEingriff: null });
  assert.strictEqual(still.stufe, 'fehler');
  assert.match(still.wert, /kein Lebenszeichen seit 31 s/);
  const geholt = finde({ bewacht: true, letztesZeichenVorMs: 1000, eingriffe: 2, letzterEingriff: { wann: Date.now(), befund: 'stumm', tun: 'beenden' } });
  assert.strictEqual(geholt.stufe, 'hinweis');
  assert.match(geholt.wert, /2-mal zurückgeholt/);
  assert.match(geholt.erklaerung, /reagierte nicht mehr/);
  assert.strictEqual(finde({ bewacht: false, letztesZeichenVorMs: null, eingriffe: 0, letzterEingriff: null }).stufe, 'ok');
  // Ohne Auskunft (anderes Betriebssystem, Test) kein Posten.
  assert.strictEqual(pruefungen(GUT).pruefungen.some(e => e.schluessel === 'anzeige'), false);
  // Und was im Protokoll steht, ist ein Satz, den man ohne den Quelltext versteht.
  assert.match(W.beschreibung({ befund: 'stumm', tun: 'beenden' }), /antwortet nicht mehr -- ihr Prozess wird beendet und neu gestartet\./);
  assert.match(W.beschreibung({ befund: 'ohneBild', tun: 'neuLaden' }), /zeichnet aber kein Bild mehr -- sie wird neu geladen\./);
});
