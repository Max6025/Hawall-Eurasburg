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

const T0 = 500 * 3600 * S;   // eine echte Uhrzeit als Anfang, nicht 0

test('Eine gesunde Anzeige wird in Ruhe gelassen -- auch ueber Stunden', () => {
  const w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, T0);
  assert.deepStrictEqual(lauf(w, T0, T0 + 6 * 3600 * S, GESUND), []);
  assert.strictEqual(w.stand(T0 + 6 * 3600 * S).eingriffe, 0);
});

test('Kommt kein Lebenszeichen mehr, startet die App neu -- nach 45 Sekunden', () => {
  const w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, T0);
  // Zwei Minuten gesund, dann haengt die Seite.
  const e = lauf(w, T0, T0 + 175 * S, t => (t <= T0 + 120 * S ? GESUND() : null));
  assert.strictEqual(e.length, 1);
  // Der App-Neustart ist der Weg, der am Geraet nachweislich hilft (2026-12-08): Renderer
  // beenden und Seite neu laden liess vier von vier Malen ein Fenster ohne Seite zurueck.
  assert.deepStrictEqual({ tun: e[0].tun, befund: e[0].befund }, { tun: 'neuStarten', befund: 'stumm' });
  assert.strictEqual(e[0].t > T0 + 120 * S + W.STILLE_MS, true);
  assert.strictEqual(e[0].t <= T0 + 120 * S + W.STILLE_MS + W.TAKT_MS, true);
  const main = lies('main.js');
  assert.match(main, /new AnzeigeWaechter\(\{ neustarts: store\.get\('anzeigeWaechterNeustarts'\) \}\)/);
  assert.match(main, /store\.set\('anzeigeWaechterNeustarts', anzeigeWaechter\.neustarts\);[\s\S]{0,300}app\.relaunch\(\);\s+app\.exit\(0\);/);
});

test('Lebt die Seite, zeichnet aber nicht, wird erst neu geladen, dann startet die App neu', () => {
  const w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, T0);
  // So stand am 2026-11-28 das letzte Bild an der Wand, waehrend die App Toene spielte.
  const e = lauf(w, T0, T0 + 150 * S, () => ({ bild: false, sichtbar: true }));
  assert.deepStrictEqual(e.slice(0, 2).map(x => x.tun), ['neuLaden', 'neuStarten']);
  assert.strictEqual(e.every(x => x.befund === 'ohneBild'), true);
  assert.strictEqual(e[0].t - T0 > W.OHNE_BILD_MS, true);
  assert.strictEqual(e[1].t - e[0].t <= W.NACHFRIST_MS + W.TAKT_MS, true);
  // Haelt sich die Seite selbst fuer versteckt, zaehlt ein durchgerutschtes Bild nicht.
  const v = new W.AnzeigeWaechter();
  v.seiteGeladen(true, T0);
  assert.strictEqual(lauf(v, T0, T0 + 120 * S, () => ({ bild: true, sichtbar: false }))[0].befund, 'ohneBild');
  // Hat das Neuladen geholfen, zaehlt der naechste Vorfall wieder von vorn.
  const g = new W.AnzeigeWaechter();
  g.seiteGeladen(true, T0);
  const erster = lauf(g, T0, T0 + 100 * S, () => ({ bild: false, sichtbar: true }));
  assert.deepStrictEqual(erster.map(x => x.tun), ['neuLaden']);
  g.seiteGeladen(true, erster[0].t + 3 * S);
  lauf(g, erster[0].t + W.TAKT_MS, erster[0].t + 600 * S, GESUND);
  const zweiter = lauf(g, erster[0].t + 605 * S, erster[0].t + 720 * S, () => ({ bild: false, sichtbar: true }));
  assert.deepStrictEqual(zweiter.map(x => x.tun), ['neuLaden']);
});

test('Gegen Dauerschleifen: drei schnelle Neustarts, danach nur noch alle zehn Minuten', () => {
  // Die App startet jedes Mal neu -- der Waechter faengt also frisch an und kennt nur, was
  // main.js gespeichert hat. Genau das wird hier nachgestellt.
  let gespeichert = [];
  const zeiten = [];
  let t = T0;
  const ende = T0 + 60 * 60 * S;
  while (t < ende) {
    const w = new W.AnzeigeWaechter({ neustarts: gespeichert });
    w.seiteGeladen(true, t);
    let neu = null;
    for (; t < ende && !neu; t += W.TAKT_MS) {
      const e = w.pruefen(t, { panelAn: true });   // die Seite meldet sich nie
      if (e.tun === 'neuStarten') neu = t;
    }
    if (neu) { zeiten.push(neu); gespeichert = w.neustarts; t = neu + 2 * S; }
  }
  // Die ersten drei im Abstand der Frist, also binnen gut zwei Minuten ...
  assert.strictEqual(zeiten[2] - T0 < 170 * S, true);
  // ... danach mit Abstand: Der vierte wartet zehn Minuten, und in einer Stunde Dauerausfall
  // sind es insgesamt keine zehn -- in jeder halben Stunde hoechstens die drei schnellen und
  // zwei mit Abstand.
  assert.strictEqual(zeiten[3] - zeiten[2] >= W.NEUSTART_RUHE_MS, true);
  assert.strictEqual(zeiten.length >= 6 && zeiten.length <= 9, true, 'Neustarts: ' + zeiten.length);
  for (const z of zeiten) {
    assert.strictEqual(zeiten.filter(x => x >= z && x < z + W.NEUSTART_FENSTER_MS).length <= 5, true);
  }
  // Unsinn im Speicher bringt ihn nicht aus dem Tritt.
  assert.deepStrictEqual(new W.AnzeigeWaechter({ neustarts: 'kaputt' }).neustarts, []);
  assert.deepStrictEqual(new W.AnzeigeWaechter({ neustarts: [1, 'x', undefined, 2] }).neustarts, [1, 2]);
});

test('Einzelne Vorfaelle mit Abstand werden jedes Mal sofort behoben', () => {
  // Alle 40 Minuten haengt die Seite einmal: Jeder Vorfall bekommt seinen Neustart ohne Wartezeit.
  let gespeichert = [];
  for (let i = 0; i < 6; i++) {
    const start = T0 + i * 40 * 60 * S;
    const w = new W.AnzeigeWaechter({ neustarts: gespeichert });
    w.seiteGeladen(true, start);
    const e = lauf(w, start, start + 60 * S, null);
    assert.deepStrictEqual(e.map(x => x.tun), ['neuStarten'], 'Vorfall ' + i);
    gespeichert = w.neustarts;
  }
});

test('Kein Haenger: ausgeschaltetes Panel, eine Luecke im eigenen Takt, andere Seiten, frisch geladen', () => {
  // Nachtsperre: Es wird zu Recht nichts gezeichnet.
  let w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, T0);
  assert.deepStrictEqual(lauf(w, T0, T0 + 8 * 3600 * S, () => ({ bild: false, sichtbar: true }), { panelAn: false }), []);
  // ... aber eine Seite, die gar nicht mehr antwortet, haengt auch nachts.
  assert.strictEqual(lauf(w, T0 + 8 * 3600 * S + W.TAKT_MS, T0 + 8 * 3600 * S + 120 * S, null, { panelAn: false })[0].befund, 'stumm');

  // Das Geraet hat geschlafen: Die Lebenszeichen fehlen aus demselben Grund wie der eigene Takt.
  w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, T0);
  lauf(w, T0, T0 + 60 * S, GESUND);
  assert.deepStrictEqual(w.pruefen(T0 + 60 * S + 3 * 3600 * S, { panelAn: true }), { tun: 'nichts', befund: null });
  // Danach laeuft die Frist neu -- und greift, wenn die Seite wirklich nicht wiederkommt.
  assert.strictEqual(lauf(w, T0 + 60 * S + 3 * 3600 * S + W.TAKT_MS, T0 + 60 * S + 3 * 3600 * S + 120 * S, null).length >= 1, true);

  // Update-Seite, Warte-Seite: schicken keine Lebenszeichen und werden nicht bewacht.
  w = new W.AnzeigeWaechter();
  w.seiteGeladen(false, T0);
  assert.deepStrictEqual(lauf(w, T0, T0 + 3600 * S, null), []);
  assert.strictEqual(w.stand(T0 + 3600 * S).bewacht, false);

  // Frisch geladen: die volle Frist, auch wenn das erste Zeichen auf sich warten laesst.
  w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, T0);
  assert.deepStrictEqual(lauf(w, T0, T0 + W.STILLE_MS - W.TAKT_MS, null), []);
});

test('Ein Absturz des Renderers: Seite neu laden -- und meldet sie sich nicht, die App', () => {
  const w = new W.AnzeigeWaechter();
  w.seiteGeladen(true, T0);
  w.abgestuerzt(T0 + 5000, 'oom');
  const s = w.stand(T0 + 6000);
  assert.strictEqual(s.eingriffe, 1);
  assert.deepStrictEqual(s.letzterEingriff, { wann: T0 + 5000, befund: 'abgestuerzt', tun: 'neuLaden', grund: 'oom' });
  // Die neu geladene Seite bleibt stumm: nach der kurzen Nachfrist startet die App neu.
  const e = lauf(w, T0 + 5000 + W.TAKT_MS, T0 + 5000 + 60 * S, null);
  assert.strictEqual(e[0].tun, 'neuStarten');
  assert.strictEqual(e[0].t - (T0 + 5000) <= W.NACHFRIST_MS + W.TAKT_MS, true);
  // Kommt sie wieder, ist Ruhe.
  const v = new W.AnzeigeWaechter();
  v.seiteGeladen(true, T0);
  v.abgestuerzt(T0 + 5000, 'crashed');
  v.seiteGeladen(true, T0 + 8000);
  assert.deepStrictEqual(lauf(v, T0 + 10000, T0 + 3600 * S, GESUND), []);

  const main = lies('main.js');
  const bewachen = main.slice(main.indexOf('function anzeigeBewachen(fenster)'), main.indexOf('function loadCurrentView()'));
  // Ohne diesen Hoerer bliebe das Fenster nach einem Absturz schwarz.
  assert.match(bewachen, /wc\.on\('render-process-gone'/);
  assert.match(bewachen, /if \(grund === 'clean-exit'\) return;/);
  assert.match(bewachen, /loadCurrentView\(\)/);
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
  // Nach einem App-Neustart durch den Waechter sind die Zaehler null -- der Haenger steht
  // trotzdem da, einen Tag lang. (Am 2026-12-09 stand nach dem bestandenen Geraetetest
  // "kein Haenger seit dem Start" auf der Seite.)
  const neuGestartet = finde({ bewacht: true, letztesZeichenVorMs: 1000, eingriffe: 0, letzterEingriff: null, letzterNeustart: Date.now() - 3600 * 1000 });
  assert.strictEqual(neuGestartet.stufe, 'hinweis');
  assert.match(neuGestartet.wert, /hing zuletzt am /);
  assert.strictEqual(finde({ bewacht: true, letztesZeichenVorMs: 1000, eingriffe: 0, letzterEingriff: null, letzterNeustart: Date.now() - 30 * 3600 * 1000 }).stufe, 'ok');
  const w = new W.AnzeigeWaechter({ neustarts: [1000, 5000, 3000] });
  assert.strictEqual(w.stand(9000).letzterNeustart, 5000);
  assert.strictEqual(new W.AnzeigeWaechter().stand(9000).letzterNeustart, null);
  // Ohne Auskunft (anderes Betriebssystem, Test) kein Posten.
  assert.strictEqual(pruefungen(GUT).pruefungen.some(e => e.schluessel === 'anzeige'), false);
  // Und was im Protokoll steht, ist ein Satz, den man ohne den Quelltext versteht.
  assert.match(W.beschreibung({ befund: 'stumm', tun: 'neuStarten' }), /antwortet nicht mehr -- die App startet neu\./);
  assert.match(W.beschreibung({ befund: 'ohneBild', tun: 'neuLaden' }), /zeichnet aber kein Bild mehr -- sie wird neu geladen\./);
});
