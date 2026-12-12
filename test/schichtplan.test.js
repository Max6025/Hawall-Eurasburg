// Die Schichtplan-Karte.
//
// Gewuenscht am 2026-12-12: "meinen Schichtplan, dass man sich das angucken kann -- und wenn ich
// Schicht habe oder frei habe, steht es dort auch. Dafuer moechte ich eine Karte."
//
// Die Daten kommen aus der HA-Wecker-Integration (Geraet "Kalender"): sensor.kalender_schichtplan
// traegt im Attribut `tage` eine Liste. Die Beispiele hier sind dem echten Stand vom selben Tag
// nachgebildet -- samt seiner Eigenheiten (freie Tage heissen "Arbeit", Nachtschichten reichen
// in den naechsten Tag, Arbeitstage ohne Schichtart).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../renderer/shared/dashboard-render.js');

const lies = (...teile) => fs.readFileSync(path.join(__dirname, '..', ...teile), 'utf8').replace(/\r\n/g, '\n');

const T = (tag, schicht, titel, beginn, ende, mehr = {}) => ({
  tag, schicht, titel, arbeitstag: !!beginn, feiertag: null,
  beginn: beginn ? beginn + ':00+01:00' : null, ende: ende ? ende + ':00+01:00' : null, gemeldet: false, ...mehr
});
const ROH = [
  T('2026-12-10', 'spaet', 'Spätdienst', '2026-12-10T13:25', '2026-12-10T21:55'),
  T('2026-12-11', 'nacht', 'Nachtdienst', '2026-12-11T21:35', '2026-12-12T05:35'),
  T('2026-12-12', 'nacht', 'Nachtdienst', '2026-12-12T21:20', '2026-12-13T06:00'),
  T('2026-12-13', 'frei', 'Arbeit'), T('2026-12-14', 'frei', 'Arbeit'), T('2026-12-15', 'frei', 'Arbeit'),
  T('2026-12-16', 'frei', 'Arbeit'), T('2026-12-17', 'frei', 'Arbeit'), T('2026-12-18', 'frei', 'Arbeit'),
  T('2026-12-19', 'spaet', 'Spätdienst', '2026-12-19T13:20', '2026-12-19T22:00'),
  T('2026-12-20', 'nacht12', 'Nachtschicht 12 h', '2026-12-20T17:40', '2026-12-21T06:00'),
  T('2026-12-23', null, 'Arbeit', '2026-12-23T05:40', '2026-12-23T15:30'),
  T('2026-12-24', 'frei', 'Arbeit'),
  T('2026-12-25', 'frei', 'Arbeit', null, null, { feiertag: '1. Weihnachtsfeiertag' }),
  T('2026-12-26', null, 'Arbeit'),                        // nichts eingetragen, kein Arbeitstag
  T('2026-12-28', null, 'Arbeit', null, null, { arbeitstag: true })   // Arbeitstag ohne Uhrzeit
];
const ATTRS = { friendly_name: 'Kalender Schichtplan', tage: ROH };
const TAGE = R.schichtplanTage(ATTRS);
const lage = (zeit) => R.schichtplanLage(TAGE, new Date(zeit + ':00+01:00'), zeit.slice(0, 10));
const nach = Object.fromEntries(TAGE.map(e => [e.tag, e]));

test('Der Sensor mit dem Plan bekommt die Schichtplan-Karte -- und keine Ringkarte mit "67"', () => {
  const zustand = { state: '67', attributes: ATTRS };
  assert.strictEqual(R.defaultCardType('sensor.kalender_schichtplan', zustand), 'schichtplan');
  assert.deepStrictEqual(R.allowedCardTypes('sensor.kalender_schichtplan', zustand), ['schichtplan', 'sensor']);
  assert.ok(R.CARD_TYPES.schichtplan, 'fehlt im Katalog');
  assert.deepStrictEqual(R.domainsForType('schichtplan'), ['sensor']);
  assert.ok(R.DETAIL_TYPEN.includes('schichtplan'));
  assert.ok(R.ICONS.schichtplan);
  // Ein gewoehnlicher Sensor ist keiner -- auch nicht mit einem Attribut, das zufaellig so heisst.
  assert.strictEqual(R.istSchichtplan({ unit_of_measurement: '°C' }), false);
  assert.strictEqual(R.istSchichtplan({ tage: [] }), false);
  assert.strictEqual(R.istSchichtplan({ tage: ['Mo', 'Di'] }), false);
  assert.strictEqual(R.istSchichtplan({ tage: 7 }), false);
  assert.notStrictEqual(R.defaultCardType('sensor.temp', { state: '21', attributes: { unit_of_measurement: '°C' } }), 'schichtplan');
});

test('Die Schichtart: was eingetragen ist -- und nichts, was der Plan nicht sagt', () => {
  assert.strictEqual(R.schichtplanArt(nach['2026-12-10']), 'spaet');
  assert.strictEqual(R.schichtplanArt(nach['2026-12-12']), 'nacht');
  assert.strictEqual(R.schichtplanArt(nach['2026-12-20']), 'nacht', 'nacht12 ist eine Nachtschicht');
  assert.strictEqual(R.schichtplanArt(nach['2026-12-13']), 'frei');
  // Arbeit ohne Schichtart bleibt Arbeit: Aus 05:40 auf "Fruehdienst" zu schliessen behauptete
  // etwas, das nicht im Plan steht (die erste Fassung tat das und faerbte den Januar gelb).
  assert.strictEqual(R.schichtplanArt(nach['2026-12-23']), 'arbeit');
  assert.strictEqual(R.schichtplanArt(nach['2026-12-28']), 'arbeit');
  // Nichts eingetragen ist NICHT dasselbe wie ausdruecklich frei.
  assert.strictEqual(R.schichtplanArt(nach['2026-12-26']), 'leer');
  assert.strictEqual(R.schichtplanArt({ schicht: 'frueh' }), 'frueh');
  assert.strictEqual(R.schichtplanArt({ schicht: 'Urlaub' }), 'frei');
});

test('Freie Tage heissen in den Daten "Arbeit" -- auf der Karte steht "Frei"', () => {
  assert.strictEqual(nach['2026-12-13'].titel, 'Arbeit');
  assert.strictEqual(R.schichtplanTitel(nach['2026-12-13']), 'Frei');
  assert.strictEqual(R.schichtplanTitel(nach['2026-12-20']), 'Nachtschicht 12 h');
  assert.strictEqual(R.schichtplanTitel(nach['2026-12-23']), 'Arbeit');
  assert.strictEqual(R.schichtplanTitel({ schicht: 'urlaub', titel: 'Urlaub' }), 'Urlaub');
});

test('Heute steht ein Dienst an: was und wann', () => {
  const l = lage('2026-12-12T18:10');
  assert.deepStrictEqual([l.zustand, l.stand, l.titel, l.zeit], ['spaeter', 'Heute', 'Nachtdienst', '21:20 – 06:00 Uhr']);
  assert.strictEqual(l.art, 'nacht');
});

test('Im Dienst -- auch nach Mitternacht, wenn "heute" laengst ein freier Tag ist', () => {
  const abends = lage('2026-12-12T22:00');
  assert.deepStrictEqual([abends.zustand, abends.stand, abends.titel, abends.zeit], ['dienst', 'Im Dienst', 'Nachtdienst', 'bis 06:00 Uhr']);
  // 03:00 am 13.12.: Der Eintrag fuer den 13. sagt "frei" -- die Nachtschicht vom 12. laeuft aber.
  const nachts = lage('2026-12-13T03:00');
  assert.deepStrictEqual([nachts.zustand, nachts.stand, nachts.zeit], ['dienst', 'Im Dienst', 'bis 06:00 Uhr']);
  // Genau am Ende ist Schluss.
  assert.strictEqual(lage('2026-12-13T06:00').zustand, 'frei');
});

test('Frei: bis wann, und was danach kommt', () => {
  const l = lage('2026-12-13T09:00');
  assert.deepStrictEqual([l.zustand, l.stand, l.titel, l.zeit],
    ['frei', 'Frei', 'bis Fr, 18.12.', 'Dann Sa, 19.12. Spätdienst ab 13:20 Uhr']);
  // Der letzte freie Tag: "heute", und der Dienst ist "morgen".
  const letzter = lage('2026-12-18T12:00');
  assert.deepStrictEqual([letzter.titel, letzter.zeit], ['heute', 'Dann morgen Spätdienst ab 13:20 Uhr']);
  // Am Feiertag steht sein Name da.
  assert.strictEqual(lage('2026-12-25T10:00').titel, '1. Weihnachtsfeiertag');
  // Ein Tag ohne Eintrag gilt gross als frei -- "Kein Eintrag" am Wochenende wuerde nur verwirren.
  assert.strictEqual(lage('2026-12-26T10:00').stand, 'Frei');
});

test('Nach dem Dienst: Feierabend, und wann es weitergeht', () => {
  const l = lage('2026-12-19T23:00');
  assert.deepStrictEqual([l.zustand, l.stand, l.titel, l.zeit],
    ['vorbei', 'Feierabend', 'seit 22:00 Uhr', 'Morgen Nachtschicht 12 h ab 17:40 Uhr']);
});

test('Arbeitstag ohne Uhrzeit, und gar kein Plan', () => {
  const l = lage('2026-12-28T08:00');
  assert.deepStrictEqual([l.stand, l.titel], ['Arbeitstag', 'ohne Uhrzeit im Plan']);
  const ohne = R.schichtplanLage([], new Date());
  assert.deepStrictEqual([ohne.zustand, ohne.stand], ['ohne', 'Kein Plan']);
  assert.deepStrictEqual(R.schichtplanTage({ friendly_name: 'x' }), []);
  // Kaputte Zeitangaben machen aus einem Dienst keinen Absturz.
  const kaputt = R.schichtplanTage({ tage: [{ tag: '2026-12-12', schicht: 'nacht', titel: 'Nacht', arbeitstag: true, beginn: 'gestern', ende: null }] });
  assert.strictEqual(kaputt[0].beginn, null);
  assert.strictEqual(R.schichtplanLage(kaputt, new Date('2026-12-12T12:00:00+01:00'), '2026-12-12').stand, 'Frei');
});

test('Die Uhrzeiten stehen so da, wie sie im Plan stehen -- unabhaengig von der Zeitzone des Geraets', () => {
  // Gelesen aus dem Text der Zeitangabe, nicht umgerechnet. Der Testlauf auf GitHub steht in UTC.
  assert.strictEqual(nach['2026-12-12'].beginn.uhr, '21:20');
  assert.strictEqual(nach['2026-12-12'].ende.uhr, '06:00');
  assert.strictEqual(nach['2026-12-12'].beginn.ms, Date.parse('2026-12-12T20:20:00Z'));
});

test('Der Schluessel wechselt genau an den Uebergaengen -- daran haengt das Neuzeichnen', () => {
  // Um 21:20 beginnt der Dienst: In Home Assistant aendert sich nichts, auf der Karte alles.
  const k = (zeit) => lage(zeit).schluessel;
  assert.strictEqual(k('2026-12-12T18:10'), k('2026-12-12T21:19'));
  assert.notStrictEqual(k('2026-12-12T21:19'), k('2026-12-12T21:20'));
  assert.strictEqual(k('2026-12-12T21:20'), k('2026-12-12T23:59'));
  assert.notStrictEqual(k('2026-12-13T05:59'), k('2026-12-13T06:00'));
  // Und um Mitternacht: "bis Fr" bleibt, aber "heute" ist ein anderer Tag.
  assert.notStrictEqual(k('2026-12-14T23:59'), k('2026-12-15T00:01'));
  assert.strictEqual(typeof R.schichtplanSchluessel({ state: '16', attributes: ATTRS }, new Date('2026-12-15T12:00:00+01:00')), 'string');
  assert.strictEqual(R.schichtplanSchluessel(null, new Date()), 'ohne');

  const seite = lies('renderer', 'dashboard.html');
  assert.match(seite, /\.join\('\|'\) \+ schichtplanSignatur\(layout\);/);
  assert.match(seite, /type === 'schichtplan' \? DashboardRender\.schichtplanSchluessel\(s, new Date\(\)\) : null,/);
  // Kein Verlauf fuer das Detailfenster: Der Zustand ist nur die Zahl der Tage.
  assert.match(seite, /type !== 'energy' && type !== 'schichtplan'/);
});

test('Die Leiste: lueckenlos ab heute, auch ueber Tage ohne Eintrag', () => {
  const v = R.schichtplanVorschau(TAGE, new Date('2026-12-19T12:00:00+01:00'), 14, '2026-12-19');
  assert.strictEqual(v.length, 14);
  assert.deepStrictEqual(v.slice(0, 5).map(t => t.tag), ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']);
  assert.deepStrictEqual(v.slice(0, 5).map(t => t.art), ['spaet', 'nacht', 'leer', 'leer', 'arbeit']);
  assert.deepStrictEqual(v.slice(0, 5).map(t => t.kurz), ['S', 'N', '', '', 'A']);
  assert.deepStrictEqual([v[0].heute, v[1].heute], [true, false]);
  assert.deepStrictEqual([v[0].wochentag, v[0].zahl, v[0].wochenende, v[0].ab], ['Sa', 19, true, '13:20']);
  assert.strictEqual(v[6].feiertag, '1. Weihnachtsfeiertag');
  // Ueber den Monatswechsel.
  assert.strictEqual(v[13].tag, '2027-01-01');
});

test('Die Karte: das grosse Wort, was genau, und vierzehn Tage', () => {
  // buildCard() braucht ein `document` und laeuft hier nicht -- geprueft wird der Zweig im
  // Quelltext. Wie er aussieht, zeigt .scratch/karten-design/schicht-probe.html.
  const js = lies('renderer', 'shared', 'dashboard-render.js');
  const zweig = js.slice(js.indexOf("} else if (type === 'schichtplan') {"), js.indexOf("} else if (type === 'photo') {"));
  assert.match(zweig, /const lage = schichtplanLage\(tage, jetzt\);/);
  assert.match(zweig, /<div class="sp-stand">\$\{esc\(lage\.stand\)\}<\/div>/);
  assert.match(zweig, /<div class="value sp-titel">\$\{esc\(lage\.titel\)\}<\/div>/);
  assert.match(zweig, /schichtplanVorschau\(tage, jetzt, 14\)/);
  assert.match(zweig, /card\.dataset\.spZustand = lage\.zustand;/);
  // Die Farbe der Schicht wird der Kartenakzent.
  assert.match(zweig, /card\.style\.setProperty\('--kachel-akzent', SCHICHT_ARTEN\[lage\.art\]\.farbe\)/);
  // Der Name ist ein DIREKTES Kind der Karte -- daran haengt sein Schild im Weihnachtsdesign
  // (`.card > .name` in anlass.css). Eine Huelle um den Text haette es abgeschaltet.
  assert.doesNotMatch(zweig, /<div class="sp-(innen|text)"/);
  assert.match(lies('renderer', 'shared', 'anlass.css'), /> \.name \{/);
  // Ohne Plan: ein Satz statt einer leeren Karte.
  assert.match(zweig, /In dieser Entität steht kein Schichtplan\./);
});

test('Das Detailfenster: Monatsraster in den Farben der Schichten, heute markiert', () => {
  const html = R.detailInhalt('sensor.kalender_schichtplan', 'schichtplan', { state: '16', attributes: ATTRS },
    { settings: {}, jetzt: new Date(2026, 11, 12, 18, 10) });
  assert.match(html, /Dezember 2026/);
  assert.doesNotMatch(html, /Februar 2027/, 'Monate ohne Eintrag bleiben weg');
  assert.match(html, /sp-zelle sp-a-nacht dk-heute/);
  assert.match(html, /sp-zelle sp-a-frei sp-feiertag/);
  assert.match(html, /<strong>Heute<\/strong>\s*Nachtdienst · 21:20 – 06:00 Uhr/);
  // Die Legende nennt nur, was vorkommt.
  const legende = html.slice(html.indexOf('dk-legende'));
  assert.match(legende, /Spätdienst/);
  assert.match(legende, /Arbeit/);
  assert.doesNotMatch(legende, /Frühdienst/);
});

test('Jede Klasse der Karte hat eine Regel, und jede Regel eine Klasse', () => {
  const css = lies('renderer', 'shared', 'dashboard.css');
  const js = lies('renderer', 'shared', 'dashboard-render.js');
  const imJs = new Set((js.match(/\bsp-[a-z]+(?:-[a-z]+)?/g) || []).filter(k => !/^sp-a$/.test(k)));
  const imCss = new Set((css.match(/\.sp-[a-z]+(?:-[a-z]+)?/g) || []).map(k => k.slice(1)));
  // Im JS zusammengesetzt: sp-a-<art>. Die Arten selbst muessen alle eine Farbe haben.
  for (const art of ['frueh', 'spaet', 'nacht', 'arbeit', 'frei']) {
    assert.match(css, new RegExp('\\.sp-a-' + art + '\\s*\\{ --sp: #[0-9a-f]{6}; \\}'), art);
    assert.match(css, new RegExp('#' + R.SCHICHT_ARTEN[art].farbe.slice(1)), 'Farbe von ' + art + ' steht auch im CSS');
  }
  for (const k of imJs) {
    if (k === 'sp-a' || k.startsWith('sp-a-')) continue;
    assert.ok(imCss.has(k), `Klasse ${k} steht im JS, hat aber keine Regel`);
  }
  for (const k of imCss) {
    if (k.startsWith('sp-a-')) continue;
    assert.ok(imJs.has(k), `Regel .${k} hat keine Klasse im JS`);
  }
  // Im Weihnachtsdesign traegt das grosse Wort nicht die Schichtfarbe (Violett auf Gruen).
  assert.match(lies('renderer', 'shared', 'anlass.css'), /body\.anlass-weihnachten \.card\.type-schichtplan \.sp-stand,/);
});

test('Im Editor steht der Plan-Sensor oben in der Auswahl, und die Probe-Seiten kennen die Karte', () => {
  const editor = lies('renderer', 'setup', 'editor.js');
  assert.match(editor, /if \(pickerType === 'schichtplan'\) \{/);
  assert.match(lies('.scratch', 'karten-design', 'vorschau.html'), /'schichtplan', Z\('14'/);
  assert.ok(fs.existsSync(path.join(__dirname, '..', '.scratch', 'karten-design', 'schicht-probe.html')));
});
