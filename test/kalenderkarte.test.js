// Die Kalender-Karte.
//
// Gewuenscht am 2026-12-12: "meinen Schichtplan, dass man sich das angucken kann -- und wenn ich
// Schicht habe oder frei habe, steht es dort auch. Dafuer moechte ich eine Karte."
// Die erste Fassung (1.0.67) las den Sensor `sensor.kalender_schichtplan`. Gewollt war DER
// KALENDER aus Home Assistant -- Arbeit und Privat sind dort getrennte Kalender
// (`calendar.kalender_arbeit`, `calendar.kalender_persoenlich`). Die Karte nimmt jeden Kalender.
//
// Die Beispiele sind dem echten Stand vom selben Abend nachgebildet, in der Form, die
// /api/ha/calendar-events liefert.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../renderer/shared/dashboard-render.js');

const lies = (...teile) => fs.readFileSync(path.join(__dirname, '..', ...teile), 'utf8').replace(/\r\n/g, '\n');

const Z = (summary, start, end) => ({ summary, start: start + ':00+01:00', end: end + ':00+01:00', allDay: false });
const G = (summary, start, end) => ({ summary, start, end, allDay: true });
const ARBEIT = [
  Z('Anfahrt: Nachtdienst', '2026-12-12T20:30', '2026-12-12T21:20'),
  Z('Nachtdienst', '2026-12-12T21:20', '2026-12-13T06:00'),
  G('Frei', '2026-12-13', '2026-12-19'),                       // Ende = der Tag DANACH
  Z('Heimweg: Nachtdienst', '2026-12-13T06:00', '2026-12-13T06:50'),
  Z('Anfahrt: Spätdienst', '2026-12-19T12:30', '2026-12-19T13:20'),
  Z('Spätdienst', '2026-12-19T13:20', '2026-12-19T22:00'),
  Z('Heimweg: Spätdienst', '2026-12-19T22:00', '2026-12-19T22:50'),
  Z('Anfahrt: Nachtschicht 12 h', '2026-12-20T16:50', '2026-12-20T17:40'),
  Z('Nachtschicht 12 h', '2026-12-20T17:40', '2026-12-21T06:00'),
  Z('Heimweg: Nachtschicht 12 h', '2026-12-21T06:00', '2026-12-21T06:50')
];
const PRIVAT = [
  G('Mein Geburtstag', '2026-12-16', '2026-12-17'),
  Z('Zahnarzt', '2026-12-18T15:00', '2026-12-18T16:00')
];
const T_ARBEIT = R.kalenderTermine(ARBEIT);
const T_PRIVAT = R.kalenderTermine(PRIVAT);
const lage = (zeit, termine = T_ARBEIT) => R.kalenderLage(termine, new Date(zeit + ':00+01:00'), zeit.slice(0, 10));
const zeile = (l) => [l.stand, l.titel, l.zeit];

test('Die Kalender-Karte steht im Katalog und nimmt Kalender-Entitaeten', () => {
  assert.ok(R.CARD_TYPES.kalender, 'fehlt im Katalog');
  assert.strictEqual(R.CARD_TYPES.kalender.label, 'Kalender');
  assert.deepStrictEqual(R.domainsForType('kalender'), ['calendar']);
  assert.ok(R.DETAIL_TYPEN.includes('kalender'));
  assert.ok(R.ICONS.kalender);
  // Ein Kalender ist weiterhin zuerst ein Muellkalender -- wer schon einen auf der Wand hat,
  // dem darf sich nichts aendern. Waehlen laesst sich beides.
  assert.strictEqual(R.defaultCardType('calendar.awido_online', { state: 'off', attributes: {} }), 'waste');
  assert.deepStrictEqual(R.allowedCardTypes('calendar.kalender_arbeit', { state: 'off', attributes: {} }), ['waste', 'kalender']);
  assert.ok(R.typesForEntity('calendar.kalender_arbeit').includes('kalender'));
  // Den Kartentyp der ersten Fassung gibt es nicht mehr.
  assert.strictEqual(R.CARD_TYPES.schichtplan, undefined);
});

test('Der Abruf liefert Ende und "ganztaegig" -- ohne das waere kein Dienst je zu Ende', () => {
  const server = lies('server', 'setup-server.js');
  const route = server.slice(server.indexOf("app.get('/api/ha/calendar-events'"), server.indexOf('// Vorhersagedaten fuer die'));
  assert.match(route, /end: \(e\.end && \(e\.end\.dateTime \|\| e\.end\.date\)\)/);
  assert.match(route, /allDay: !!\(e\.start && e\.start\.date && !e\.start\.dateTime\)/);
  // Die Muelltermine lesen weiter nur summary und start.
  assert.match(route, /summary: e\.summary \|\| e\.message \|\| ''/);
});

test('Termine: zeitlich und ganztaegig, geordnet, die Uhrzeit aus dem Text', () => {
  const nacht = T_ARBEIT.find(e => e.titel === 'Nachtdienst');
  assert.deepStrictEqual([nacht.tag, nacht.uhr, nacht.endeUhr, nacht.ganztags], ['2026-12-12', '21:20', '06:00', false]);
  // Nicht umgerechnet: Der Testlauf auf GitHub steht in UTC, die Wand in Bayern.
  assert.strictEqual(nacht.ms, Date.parse('2026-12-12T20:20:00Z'));
  // Ganztaegig: Das Ende ist der Tag danach -- "frei bis 18.", nicht bis 19.
  const frei = T_ARBEIT.find(e => e.titel === 'Frei');
  assert.deepStrictEqual([frei.tag, frei.letzterTag, frei.ganztags], ['2026-12-13', '2026-12-18', true]);
  // Am selben Tag steht der ganztaegige Eintrag vor dem zeitlichen.
  assert.deepStrictEqual(T_ARBEIT.filter(e => e.tag === '2026-12-13').map(e => e.titel), ['Frei', 'Heimweg: Nachtdienst']);
  // Kaputtes und Unvollstaendiges wirft nichts um -- auch die alte Form ohne Ende (Muelltermine).
  assert.deepStrictEqual(R.kalenderTermine(null), []);
  assert.deepStrictEqual(R.kalenderTermine([{ summary: 'x' }, { summary: 'y', start: 'bald' }, null]), []);
  const ohneEnde = R.kalenderTermine([{ summary: 'Restabfall', start: '2026-12-16' }, { summary: '', start: '2026-12-17T10:00:00+01:00' }]);
  assert.deepStrictEqual(ohneEnde.map(e => [e.titel, e.letzterTag]), [['Restabfall', '2026-12-16'], ['Termin', '2026-12-17']]);
});

test('Welche Schicht es ist, steht im Titel -- alles andere ist ein Termin', () => {
  assert.strictEqual(R.kalenderArt('Nachtdienst'), 'nacht');
  assert.strictEqual(R.kalenderArt('Nachtschicht 12 h'), 'nacht');
  assert.strictEqual(R.kalenderArt('Spätdienst'), 'spaet');
  assert.strictEqual(R.kalenderArt('Frühschicht'), 'frueh');
  assert.strictEqual(R.kalenderArt('Frei'), 'frei');
  assert.strictEqual(R.kalenderArt('Urlaub'), 'frei');
  assert.strictEqual(R.kalenderArt('Zahnarzt'), 'termin');
  // "Freibad" und "Nachtisch" sind keine Schichten.
  assert.strictEqual(R.kalenderArt('Freibad mit Tom'), 'termin');
  assert.strictEqual(R.kalenderArt('Nachtisch besorgen'), 'termin');
  assert.strictEqual(R.kalenderNebensache('Anfahrt: Nachtdienst'), true);
  assert.strictEqual(R.kalenderNebensache('Heimweg: Spätdienst'), true);
  assert.strictEqual(R.kalenderNebensache('Nachtdienst'), false);
});

test('Heute steht ein Dienst an: gross der DIENST, nicht der Weg dorthin', () => {
  // 18:40: Als Naechstes kaeme "Anfahrt 20:30" -- lesen will man "Nachtdienst 21:20".
  const l = lage('2026-12-12T18:40');
  assert.deepStrictEqual(zeile(l), ['Heute', 'Nachtdienst', '21:20 – 06:00 Uhr']);
  assert.deepStrictEqual([l.zustand, l.art], ['heute', 'nacht']);
});

test('Jetzt: was gerade laeuft -- auch der Weg, und auch nach Mitternacht', () => {
  assert.deepStrictEqual(zeile(lage('2026-12-12T20:45')), ['Jetzt', 'Anfahrt: Nachtdienst', 'bis 21:20 Uhr']);
  assert.deepStrictEqual(zeile(lage('2026-12-12T22:00')), ['Jetzt', 'Nachtdienst', 'bis 06:00 Uhr']);
  // 03:00 am 13.: Der 13. ist "Frei" -- die Nachtschicht vom 12. laeuft aber noch.
  assert.deepStrictEqual(zeile(lage('2026-12-13T03:00')), ['Jetzt', 'Nachtdienst', 'bis 06:00 Uhr']);
  assert.deepStrictEqual(zeile(lage('2026-12-13T06:20')), ['Jetzt', 'Heimweg: Nachtdienst', 'bis 06:50 Uhr']);
});

test('Frei: bis wann, und was danach kommt', () => {
  const l = lage('2026-12-13T09:00');
  assert.deepStrictEqual(zeile(l), ['Heute', 'Frei', 'bis Fr, 18.12.']);
  assert.strictEqual(l.dann, 'Dann Sa, 19.12. Spätdienst ab 13:20 Uhr');
  assert.deepStrictEqual([l.zustand, l.art], ['ganz', 'frei']);
  // Der letzte freie Tag: Der Dienst ist "morgen".
  const letzter = lage('2026-12-18T12:00');
  assert.deepStrictEqual([letzter.zeit, letzter.dann], ['ganztägig', 'Dann morgen Spätdienst ab 13:20 Uhr']);
});

test('Nach dem Dienst und an leeren Tagen: der naechste Tag, an dem etwas steht', () => {
  assert.deepStrictEqual(zeile(lage('2026-12-19T23:00')), ['Morgen', 'Nachtschicht 12 h', '17:40 – 06:00 Uhr']);
  // Der private Kalender: Tage ohne Eintrag, dann ein ganztaegiger.
  assert.deepStrictEqual(zeile(lage('2026-12-12T18:40', T_PRIVAT)), ['Mi, 16.12.', 'Mein Geburtstag', 'ganztägig']);
  assert.deepStrictEqual(zeile(lage('2026-12-16T10:00', T_PRIVAT)), ['Heute', 'Mein Geburtstag', 'ganztägig']);
  assert.deepStrictEqual(zeile(lage('2026-12-18T09:00', T_PRIVAT)), ['Heute', 'Zahnarzt', '15:00 – 16:00 Uhr']);
  // Nichts mehr, und ein leerer Kalender.
  assert.deepStrictEqual(zeile(lage('2026-12-30T10:00', T_PRIVAT)), ['Keine Termine', '', '']);
  assert.strictEqual(R.kalenderLage([], new Date()).zustand, 'leer');
});

test('Der Schluessel wechselt genau an den Uebergaengen -- daran haengt das Neuzeichnen', () => {
  // Um 21:20 beginnt der Dienst: Die Karte muss neu, auch wenn Home Assistant nichts meldet.
  const k = (zeit) => lage(zeit).schluessel;
  assert.strictEqual(k('2026-12-12T18:40'), k('2026-12-12T20:29'));
  assert.notStrictEqual(k('2026-12-12T20:29'), k('2026-12-12T20:30'));
  assert.notStrictEqual(k('2026-12-12T21:19'), k('2026-12-12T21:20'));
  assert.strictEqual(k('2026-12-12T21:20'), k('2026-12-13T05:59'));
  assert.notStrictEqual(k('2026-12-13T05:59'), k('2026-12-13T06:00'));
  // Um Mitternacht ist "heute" ein anderer Tag.
  assert.notStrictEqual(k('2026-12-14T23:59'), k('2026-12-15T00:01'));
  assert.strictEqual(typeof R.kalenderSchluessel(ARBEIT, new Date('2026-12-15T12:00:00+01:00')), 'string');

  const seite = lies('renderer', 'dashboard.html');
  assert.match(seite, /\.join\('\|'\) \+ kalenderSignatur\(layout\);/);
  assert.match(seite, /type === 'kalender' \? kalenderKartenSchluessel\(entry\.entity_id, new Date\(\)\) : null,/);
  // Die Termine werden geholt, zehn Minuten gemerkt und an Karte und Detailfenster gereicht.
  assert.match(seite, /if \(type === 'kalender'\) \{\s+const kr = await ensureKalenderEvents\(entry\.entity_id\);/);
  assert.match(seite, /kalender: zusatz\.kalender, diagramm,/);
  assert.match(seite, /kalenderCache = \{\}; aufbauErzwingen = true; refresh\(\);\s+\}, 10 \* 60000\);/);
  assert.match(seite, /type !== 'energy' && type !== 'kalender'/);
});

test('Die Leiste: lueckenlos ab heute; die Nachtschicht zaehlt zu dem Tag, an dem sie beginnt', () => {
  const v = R.kalenderVorschau(T_ARBEIT, null, 14, '2026-12-12');
  assert.strictEqual(v.length, 14);
  assert.deepStrictEqual(v.slice(0, 10).map(t => t.art),
    ['nacht', 'frei', 'frei', 'frei', 'frei', 'frei', 'frei', 'spaet', 'nacht', 'leer']);
  // Der 13.: Nachtschicht bis 06:00 und Heimweg bis 06:50 -- und trotzdem "frei". Der 21.: nur
  // der Heimweg -- leer, kein "Nachtdienst".
  assert.strictEqual(v[1].art, 'frei');
  assert.strictEqual(v[9].tag, '2026-12-21');
  assert.deepStrictEqual(v.slice(0, 2).map(t => t.kurz), ['N', '']);
  assert.deepStrictEqual([v[0].heute, v[0].wochentag, v[0].zahl, v[0].wochenende, v[0].ab], [true, 'Sa', 12, true, '21:20']);
  assert.strictEqual(v[7].ab, '13:20', 'die Uhrzeit des Dienstes, nicht der Anfahrt');
  // Ein gewoehnlicher Termin bekommt den Punkt.
  const p = R.kalenderVorschau(T_PRIVAT, null, 7, '2026-12-12');
  assert.deepStrictEqual(p.map(t => t.art), ['leer', 'leer', 'leer', 'leer', 'termin', 'leer', 'termin']);
  assert.strictEqual(p[4].kurz, '•');
});

test('Die Karte: das grosse Wort, was genau, und vierzehn Tage', () => {
  // buildCard() braucht ein `document` und laeuft hier nicht -- geprueft wird der Zweig im
  // Quelltext. Wie er aussieht, zeigt .scratch/karten-design/schicht-probe.html.
  const js = lies('renderer', 'shared', 'dashboard-render.js');
  const zweig = js.slice(js.indexOf("} else if (type === 'kalender') {"), js.indexOf("} else if (type === 'photo') {"));
  assert.match(zweig, /const termine = kalenderTermine\(opts\.kalender\);/);
  assert.match(zweig, /<div class="sp-stand">\$\{esc\(lage\.stand\)\}<\/div>/);
  assert.match(zweig, /<div class="value sp-titel">\$\{esc\(lage\.titel\)\}<\/div>/);
  assert.match(zweig, /kalenderVorschau\(termine, jetzt, 14\)/);
  assert.match(zweig, /card\.dataset\.spArt = lage\.art;/);
  // Der Name ist ein DIREKTES Kind der Karte -- daran haengt sein Schild im Weihnachtsdesign
  // (`.card > .name` in anlass.css). Eine Huelle um den Text haette es abgeschaltet.
  assert.doesNotMatch(zweig, /<div class="sp-(innen|text)"/);
  assert.match(lies('renderer', 'shared', 'anlass.css'), /> \.name \{/);
  // Kein Abruf oder leerer Kalender: ein Satz statt einer leeren Karte.
  assert.match(zweig, /opts\.kalenderError \|\| 'In diesem Kalender stehen keine Termine\.'/);
});

test('Das Detailfenster: Monatsraster in den Farben der Schichten und die naechsten Termine', () => {
  const html = R.detailInhalt('calendar.kalender_arbeit', 'kalender', { state: 'off', attributes: { friendly_name: 'Kalender Arbeit' } },
    { settings: {}, jetzt: new Date(2026, 11, 12, 18, 40), kalender: ARBEIT });
  assert.match(html, /Dezember 2026/);
  assert.doesNotMatch(html, /Januar 2027/, 'Monate ohne Termin bleiben weg');
  assert.match(html, /sp-zelle sp-a-nacht dk-heute/);
  assert.match(html, /sp-zelle sp-a-frei"/);
  // Die Legende nennt nur, was vorkommt.
  const legende = html.slice(html.indexOf('dk-legende'), html.indexOf('sp-liste'));
  assert.match(legende, /Spätdienst/);
  assert.match(legende, /Frei/);
  assert.doesNotMatch(legende, /Frühdienst/);
  // Die Liste: ohne die Wege, der mehrtaegige freie Block als EINE Zeile.
  const liste = html.slice(html.indexOf('sp-liste'));
  assert.doesNotMatch(liste, /Anfahrt|Heimweg/);
  assert.strictEqual((liste.match(/class="sp-zeile /g) || []).length, 4);
  assert.match(liste, /bis Fr, 18\.12\./);
  // Ohne Termine: ein Satz.
  assert.match(R.detailInhalt('calendar.x', 'kalender', { state: 'off', attributes: {} }, { settings: {}, kalender: [] }),
    /In diesem Kalender stehen keine Termine/);
});

test('Jede Klasse der Karte hat eine Regel, und jede Regel eine Klasse', () => {
  const css = lies('renderer', 'shared', 'dashboard.css');
  const js = lies('renderer', 'shared', 'dashboard-render.js');
  const imJs = new Set(js.match(/\bsp-[a-z]+(?:-[a-z]+)?/g) || []);
  const imCss = new Set((css.match(/\.sp-[a-z]+(?:-[a-z]+)?/g) || []).map(k => k.slice(1)));
  // Im JS zusammengesetzt: sp-a-<art>. Jede Art hat ihre Farbe, im JS wie im CSS dieselbe.
  for (const art of ['frueh', 'spaet', 'nacht', 'frei', 'termin']) {
    assert.match(css, new RegExp('\\.sp-a-' + art + '\\s*\\{ --sp: ' + R.TERMIN_ARTEN[art].farbe + '; \\}'), art);
  }
  for (const k of imJs) {
    if (k === 'sp-a' || k.startsWith('sp-a-')) continue;
    assert.ok(imCss.has(k), `Klasse ${k} steht im JS, hat aber keine Regel`);
  }
  for (const k of imCss) {
    if (k.startsWith('sp-a-')) continue;
    assert.ok(imJs.has(k), `Regel .${k} hat keine Klasse im JS`);
  }
  assert.doesNotMatch(css, /type-schichtplan/);
  // Im Weihnachtsdesign traegt das grosse Wort nicht die Schichtfarbe (Violett auf Gruen).
  assert.match(lies('renderer', 'shared', 'anlass.css'), /body\.anlass-weihnachten \.card\.type-kalender \.sp-stand,/);
});

test('Editor und Probe-Seiten kennen die Karte', () => {
  const editor = lies('renderer', 'setup', 'editor.js');
  assert.match(editor, /if \(type === 'kalender'\) \{ const kr = await ensureKalenderEvents\(entry\.entity_id\);/);
  assert.match(editor, /\n      kalender,\n      kalenderError,\n/);
  assert.match(lies('.scratch', 'karten-design', 'vorschau.html'), /'kalender',\s+Z\('off'/);
  assert.match(lies('.scratch', 'karten-design', 'schicht-probe.html'), /DashboardRender\.buildCard\('calendar\.probe_'/);
});
