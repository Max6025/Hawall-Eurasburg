// Die Uhr ist die Tuer: Dashboard-Auswahl ueber der Unterleiste.
//
// Gewuenscht am 2026-12-14. Drei Wechsel-Karten belegten sechs von vierundzwanzig Feldern des
// Hauptdashboards. Aus zwei Runden mit je fuenf Vorschlaegen gewaehlt: "2 Uhr als Tuer" -- ein
// Tipp auf die Uhr in der Unterleiste klappt die Liste aller Dashboards auf.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../renderer/shared/dashboard-render.js');

const lies = (...teile) => fs.readFileSync(path.join(__dirname, '..', ...teile), 'utf8').replace(/\r\n/g, '\n');

// Der Stand der Wand an diesem Tag.
const DASHBOARDS = [
  { id: 'main', name: 'Wall Display' },
  { id: 'db_schoner', name: 'Screensaver', type: 'cards' },
  { id: 'db_nesti', name: 'Nesti', type: 'tracker' },
  { id: 'db_status', name: 'status', type: 'status' },
  { id: 'db_plan', name: 'Schichtplan', type: 'cards' }
];

test('Die Auswahl: Hauptdashboard zuerst, dann die anderen -- ohne das Dashboard des Schoners', () => {
  const e = R.dashboardWahlEintraege(DASHBOARDS, 'main', 'Wall Display', ['db_schoner']);
  assert.deepStrictEqual(e.map(x => x.name), ['Hauptdashboard', 'Nesti', 'status', 'Schichtplan']);
  assert.deepStrictEqual(e.map(x => x.art), ['main', 'tracker', 'status', 'cards']);
  assert.deepStrictEqual(e.map(x => x.aktiv), [true, false, false, false]);
  // Der Schoner-Entwurf ist eine Vorlage, kein Ort -- ausser man steht gerade darauf.
  assert.ok(R.dashboardWahlEintraege(DASHBOARDS, 'db_schoner', 'Wall Display', ['db_schoner']).some(x => x.id === 'db_schoner'));
  // Ohne Angabe bleibt er drin; `undefined` in der Liste (kein Schoner eingerichtet) stoert nicht.
  assert.strictEqual(R.dashboardWahlEintraege(DASHBOARDS, 'main', 'Wall Display').length, 5);
  assert.strictEqual(R.dashboardWahlEintraege(DASHBOARDS, 'main', 'Wall Display', [undefined]).length, 5);
});

test('Wo man ist, ist markiert', () => {
  const e = R.dashboardWahlEintraege(DASHBOARDS, 'db_plan', 'Wall Display', ['db_schoner']);
  assert.deepStrictEqual(e.filter(x => x.aktiv).map(x => x.id), ['db_plan']);
  const html = R.dashboardWahlHtml(e);
  assert.strictEqual((html.match(/class="dw-knopf/g) || []).length, 4);
  assert.match(html, /class="dw-knopf dw-aktiv" data-ziel="db_plan" aria-current="page"/);
  assert.match(html, /data-ziel="main"/);
});

test('Das Hauptdashboard heisst nach seinem Titel -- nur nicht nach dem ab Werk', () => {
  assert.strictEqual(R.dashboardWahlEintraege(DASHBOARDS, 'main', 'Wall Display')[0].name, 'Hauptdashboard');
  assert.strictEqual(R.dashboardWahlEintraege(DASHBOARDS, 'main', '')[0].name, 'Hauptdashboard');
  assert.strictEqual(R.dashboardWahlEintraege(DASHBOARDS, 'main', 'Eurasburg')[0].name, 'Eurasburg');
});

test('Kaputte Eintraege und doppelte Kennungen werfen nichts um; Namen koennen kein HTML einschleusen', () => {
  const e = R.dashboardWahlEintraege([null, { id: '' }, { id: 'db_a' }, { id: 'db_a', name: 'zweimal' }, { name: 'ohne Kennung' },
    { id: 'db_b', name: '<b>Bad</b>', type: 'unbekannt' }], 'main', '');
  // Das Hauptdashboard fehlt in der Liste -- es steht trotzdem vorn: Ohne es gaebe es keinen Weg zurueck.
  assert.deepStrictEqual(e.map(x => [x.id, x.name, x.art]), [['main', 'Hauptdashboard', 'main'], ['db_a', 'Dashboard', 'cards'], ['db_b', '<b>Bad</b>', 'cards']]);
  assert.doesNotMatch(R.dashboardWahlHtml(e), /<b>Bad<\/b>/);
  assert.deepStrictEqual(R.dashboardWahlEintraege(null, null, null).map(x => x.id), ['main']);
});

test('Die Uhr in der Unterleiste oeffnet die Auswahl -- aber nur, wenn es etwas zu waehlen gibt', () => {
  const seite = lies('renderer', 'dashboard.html');
  assert.match(seite, /if \(type === 'clock'\) uhrAlsTuer\(karte\);/);
  const tuer = seite.slice(seite.indexOf('function uhrAlsTuer(karte)'), seite.indexOf('function dashboardWahlOffen()'));
  // Eine Tuer ins selbe Zimmer braucht niemand.
  assert.match(tuer, /if \(ziele\.length < 2\) return;/);
  assert.match(tuer, /karte\.addEventListener\('click', dashboardWahlUmschalten\);/);
  // Der Hinweis: Ohne ihn waere es ein Geheimnis, dass die Uhr etwas kann.
  assert.match(tuer, /hinweis\.className = 'uhr-tuer-hinweis';/);
  assert.match(seite, /<div class="dw-huelle" id="dwHuelle" hidden>/);
});

test('Die Auswahl sitzt ueber der Leiste, schliesst sich von selbst und hinter dem Schoner', () => {
  const seite = lies('renderer', 'dashboard.html');
  const auf = seite.slice(seite.indexOf('function dashboardWahlOeffnen()'), seite.indexOf('function dashboardWahlSchliessen()'));
  // Gemessen an der echten Unterleiste, nicht geschaetzt.
  assert.match(auf, /\$\('unterleiste'\)\.getBoundingClientRect\(\)/);
  assert.match(auf, /dwSchliessUhr = setTimeout\(dashboardWahlSchliessen, 20000\);/);
  // Der Schoner raeumt sie weg -- sonst stuende sie beim Aufwecken noch offen da.
  const schoner = seite.slice(seite.indexOf('function hinterDemSchonerAufraeumen()'), seite.indexOf('function schonerHintergrundAnwenden()'));
  assert.match(schoner, /dashboardWahlSchliessen\(\);/);
  // Tippen: auf ein anderes Dashboard wechselt, daneben oder auf das aktuelle schliesst nur.
  assert.match(seite, /if \(knopf && knopf\.dataset\.ziel !== currentDashboardId\) navigateTo\(knopf\.dataset\.ziel\);/);
});

test('Von aussen: Dashboard schalten oder die Auswahl oeffnen -- nur, was es gibt', () => {
  const server = lies('server', 'setup-server.js');
  const route = server.slice(server.indexOf("app.post('/api/anzeige/dashboard'"), server.indexOf('// Derselbe Weg fuer den Weihnachtston'));
  assert.match(route, /const bekannt = \['main', \.\.\.\(\(store\.get\('dashboards'\) \|\| \[\]\)\.map\(d => d\.id\)\)\];/);
  assert.match(route, /if \(!auswahl && !bekannt\.includes\(b\.id\)\) return res\.status\(400\)/);
  // Es geht nur an die Anzeige -- die Einrichtung bleibt, wie sie ist.
  assert.doesNotMatch(route, /store\.set/);
  const seite = lies('renderer', 'dashboard.html');
  assert.match(seite, /if \(befehl && befehl\.befehl === 'dashboard'\) \{\s+schonerWecken\(\);/);
  assert.match(seite, /else if \(dashboardOrder\.some\(d => d\.id === befehl\.id\)\)/);
});

test('Jede Klasse der Auswahl hat eine Regel, und jede Regel eine Klasse', () => {
  const css = lies('renderer', 'shared', 'dashboard.css');
  const quelle = lies('renderer', 'shared', 'dashboard-render.js') + lies('renderer', 'dashboard.html');
  const imCss = new Set((css.match(/\.(dw-[a-z]+|uhr-tuer(?:-[a-z]+)?)/g) || []).map(k => k.slice(1)));
  const imJs = new Set(quelle.match(/\b(dw-[a-z]+|uhr-tuer(?:-[a-z]+)?)\b/g) || []);
  for (const k of imJs) assert.ok(imCss.has(k), `Klasse ${k} hat keine Regel`);
  for (const k of imCss) assert.ok(imJs.has(k), `Regel .${k} hat keine Klasse`);
  // Gross genug fuer einen Finger.
  assert.match(css, /\.dw-knopf \{[^}]*min-height: 9vh;/);
});
