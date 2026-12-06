// QR-Code zur Einrichtung.
//
// Gewuenscht am 2026-12-06: ein Knopf unten auf der Statusseite, der gross einen QR-Code
// zeigt -- gescannt landet man auf der Einrichtungsseite. Der Code wird ohne fremde Bibliothek
// erzeugt (renderer/shared/qr.js); beim Bauen wurde er mit zwei unabhaengigen Lesern (zbar,
// OpenCV) an 25 Texten ueber alle zehn Versionen zurueckgelesen. Diese Tests halten fest, was
// sich ohne Leser pruefen laesst.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Q = require('../renderer/shared/qr.js');
const R = require('../renderer/shared/dashboard-render.js');

const lies = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
const bild = (text) => Q.matrix(text).map(z => z.map(v => (v ? '#' : '.')).join(''));

test('Ein bekannter Code kommt Feld fuer Feld gleich heraus', () => {
  // Derselbe Text mit `qrencode -l M -8` erzeugt -- eine zweite, fremde Umsetzung der Norm.
  // Stimmt hier ein Feld nicht, ist Reed-Solomon, die Maske oder die Formatangabe kaputt.
  assert.deepStrictEqual(bild('Hallo Welt'), [
    '#######.....#.#######', '#.....#....##.#.....#', '#.###.#.#.##..#.###.#', '#.###.#.#...#.#.###.#',
    '#.###.#.#.###.#.###.#', '#.....#.##..#.#.....#', '#######.#.#.#.#######', '........#.###........',
    '#.#####.....#.#####..', '####........##.##.#.#', '.#...##.####.#...###.', '..###...#....#..###..',
    '##...##..#.#..#.....#', '........#..####..#...', '#######.....#.....##.', '#.....#.#.####.#.##.#',
    '#.###.#.#.#.####....#', '#.###.#.###.##.###...', '#.###.#.#..#...#..#..', '#.....#..##.....###..',
    '#######.####....#..#.']);
});

test('Die Groesse folgt der Laenge -- und was nicht passt, gibt keinen Code', () => {
  const kante = (n) => Q.matrix('x'.repeat(n)).length;
  // Die Grenzen der Versionen 1 bis 10 bei Stufe M im Byte-Modus.
  assert.deepStrictEqual([14, 15, 26, 27, 42, 43, 62, 63, 84, 85, 106, 107, 122, 123, 152, 153, 180, 181, 213].map(kante),
    [21, 25, 25, 29, 29, 33, 33, 37, 37, 41, 41, 45, 45, 49, 49, 53, 53, 57, 57]);
  // Lieber kein Code als einer, den kein Handy liest.
  assert.strictEqual(Q.matrix('x'.repeat(214)), null);
  assert.strictEqual(Q.matrix(''), null);
  assert.strictEqual(Q.svg('x'.repeat(214)), '');
  // Umlaute zaehlen als zwei Bytes: 7 ä sind 14 Bytes und passen gerade noch in Version 1.
  assert.strictEqual(Q.matrix('ä'.repeat(7)).length, 21);
  assert.strictEqual(Q.matrix('ä'.repeat(8)).length, 25);
});

test('Suchmuster, Taktlinien und das eine immer dunkle Feld stehen, wo die Norm sie will', () => {
  for (const text of ['A', 'http://192.168.1.174:8788/setup/status-editor.html?dashboard=db_mws0ch6fexwx']) {
    const m = Q.matrix(text);
    const n = m.length;
    const such = ['#######', '#.....#', '#.###.#', '#.###.#', '#.###.#', '#.....#', '#######'];
    for (const [ox, oy] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
      const da = Array.from({ length: 7 }, (_, y) => m[oy + y].slice(ox, ox + 7).map(v => (v ? '#' : '.')).join(''));
      assert.deepStrictEqual(da, such, `Suchmuster bei ${ox},${oy}`);
    }
    for (let i = 8; i < n - 8; i++) {
      assert.strictEqual(m[6][i], i % 2 === 0, 'waagerechte Taktlinie');
      assert.strictEqual(m[i][6], i % 2 === 0, 'senkrechte Taktlinie');
    }
    assert.strictEqual(m[n - 8][8], true);
  }
});

test('Das Bild hat den hellen Rand von vier Feldern und feste Farben', () => {
  const svg = Q.svg('Hallo Welt');
  assert.match(svg, /viewBox="0 0 29 29"/, '21 Felder plus vier Rand auf jeder Seite');
  assert.match(svg, /<rect width="29" height="29" fill="#fff"\/>/);
  assert.match(svg, /fill="#000"/);
  assert.match(svg, /shape-rendering="crispEdges"/, 'ohne das verschmieren die Kanten beim Vergroessern');
});

test('Der Code kommt ohne fremde Bibliothek und ohne Netz aus', () => {
  const quelle = lies('renderer', 'shared', 'qr.js').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(quelle, /require\(|import |fetch\(|https?:\/\//);
  assert.match(lies('renderer', 'dashboard.html'), /<script src="shared\/qr\.js"><\/script>/);
});

test('Der Knopf steht unten auf der Statusseite -- und laesst sich abschalten', () => {
  const z = {};
  const setze = (id, state, attrs) => { z[id] = { entity_id: id, state, attributes: attrs || {} }; };
  setze('sensor.router_status', 'up', { friendly_name: 'Router Status' });
  setze('sensor.router_antwortzeit', '12', { unit_of_measurement: 'ms' });
  const mit = R.statusAnsicht(z, { einrichten: true });
  assert.match(mit, /<div class="st-fuss">\s*<button type="button" class="st-einrichten" data-act="einrichten">/);
  // Unten heisst: nach den Kacheln, als Letztes in der Seite.
  assert.ok(mit.indexOf('st-fuss') > mit.indexOf('st-raster'));
  assert.doesNotMatch(R.statusAnsicht(z, {}), /st-einrichten/, 'ohne Auftrag vom Aufrufer kein Knopf (Probe, Tests)');
  assert.doesNotMatch(R.statusAnsicht(z, { einrichten: true, einstellungen: { einrichtenKnopf: false } }), /st-einrichten/);
  assert.strictEqual(R.statusEinstellungen(null).einrichtenKnopf, true);
  assert.strictEqual(R.statusEinstellungen({ einrichtenKnopf: false }).einrichtenKnopf, false);
  // Die Einrichtungsseite kennt den Schalter.
  assert.match(lies('renderer', 'setup', 'status-editor.html'), /id="einrichtenKnopf"/);
  assert.match(lies('renderer', 'setup', 'status-editor.js'), /einrichtenKnopf: \$\('einrichtenKnopf'\)\.checked/);
});

test('Die Adresse im Code ist die, unter der das Panel wirklich zu erreichen ist', () => {
  const pfad = '/setup/status-editor.html?dashboard=db_1';
  // Was der Server ermittelt hat, gilt.
  assert.strictEqual(R.einrichtungsAdresse({ basis: 'http://192.168.1.174:8788', ips: ['192.168.56.1'], port: 8788, pfad }),
    'http://192.168.1.174:8788' + pfad);
  // Ohne das: die Adresse im Netz von Home Assistant -- NICHT die erste. Auf dem Surface steht
  // ein virtueller Adapter vorn, und ein Code dorthin fuehrt ins Leere.
  assert.strictEqual(R.einrichtungsAdresse({ ips: ['192.168.56.1', '192.168.1.174'], port: 8788,
    haUrl: 'http://192.168.1.155:8123', pfad }), 'http://192.168.1.174:8788' + pfad);
  assert.strictEqual(R.einrichtungsAdresse({ ips: [], port: 8788, pfad }), '');
  assert.strictEqual(R.einrichtungsAdresse({ basis: 'javascript:alert(1)', ips: [], port: 8788 }), '');
  // Der Server fragt das Betriebssystem, statt zu raten.
  const server = lies('server', 'setup-server.js');
  const i = server.indexOf("app.get('/api/adresse'");
  assert.ok(i > 0);
  const f = server.slice(i, server.indexOf("app.get('/api/status'", i));
  assert.match(f, /dgram\.createSocket\('udp4'\)/);
  assert.match(f, /sockel\.connect\(9, ziel/);
  assert.match(f, /sockel\.address\(\)\.address/);
});

test('Das Fenster ist weiss mit schwarzem Code -- in jedem Design', () => {
  const css = lies('renderer', 'shared', 'dashboard.css');
  const i = css.indexOf('.qr-fenster {');
  const fenster = css.slice(i, css.indexOf('}', i));
  assert.match(fenster, /background: #ffffff; color: #14161c;/);
  assert.doesNotMatch(fenster, /var\(--/, 'eine Designfarbe hier, und der Code ist im Festdesign rot auf gruen');
  // Kein Anlass-Design faerbt es um.
  assert.doesNotMatch(lies('renderer', 'shared', 'anlass.css'), /\.qr-(fenster|code)/);
  // Es schliesst sich von selbst und liegt unter dem Bildschirmschoner.
  const seite = lies('renderer', 'dashboard.html');
  assert.match(seite, /qrUhr = setTimeout\(einrichtenFensterSchliessen, QR_OFFEN_MS\)/);
  assert.match(css, /\.qr-huelle \{\s*position: fixed; inset: 0; z-index: 9985;/);
});
