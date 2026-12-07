// Ankuendigungen in Stufen.
//
// Gewuenscht am 2026-12-07: verschiedene Arten von Ankuendigungen (Information, Wichtig,
// Stoerung), jeder Textsensor laesst sich einer zuordnen, und jede hat ihr eigenes Aussehen und
// ihren eigenen Ablauf -- still und erst beim Antippen, schon im Bildschirmschoner als Zeile,
// oder sofort gross mit Warnton. Beim Verschwinden eine Bewegung, kein Schnitt.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const A = require('../renderer/shared/ankuendigung.js');
const D = require('../renderer/shared/dashboard-render.js');

const lies = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
const ohneKommentare = (js) => js.replace(/\/\/.*$/gm, '');

const EINTRAEGE = [
  { entity: 'input_text.info', stufe: 'info', titel: '' },
  { entity: 'input_text.wichtig', stufe: 'wichtig', titel: 'Haushalt' },
  { entity: 'input_text.stoerung', stufe: 'stoerung', titel: '' }
];
const zustaende = (texte) => Object.fromEntries(Object.entries(texte).map(([k, v]) =>
  ['input_text.' + k, { entity_id: 'input_text.' + k, state: v, last_changed: '2026-12-07T10:00:00Z' }]));
const aktiv = (texte) => A.aktive(EINTRAEGE, zustaende(texte), D.ankuendigungsText);

// --- Zuordnung ---------------------------------------------------------------------------------

test('Es gibt genau drei Stufen, in aufsteigender Dringlichkeit', () => {
  assert.deepStrictEqual(A.REIHENFOLGE, ['info', 'wichtig', 'stoerung']);
  assert.deepStrictEqual(A.REIHENFOLGE.map(k => A.STUFEN[k].rang), [1, 2, 3]);
  // Was jede im Bildschirmschoner tut -- das IST der Unterschied zwischen ihnen.
  assert.deepStrictEqual(A.REIHENFOLGE.map(k => A.STUFEN[k].schoner), ['wartet', 'leiste', 'vollbild']);
  // Nur die hoechste hat einen Ton.
  assert.deepStrictEqual(A.REIHENFOLGE.map(k => A.STUFEN[k].ton), [false, false, true]);
  // Und jede hat ein eigenes Zeichen: An der Form zu unterscheiden, nicht nur an der Farbe.
  const zeichen = A.REIHENFOLGE.map(k => A.ZEICHEN[k]);
  assert.strictEqual(new Set(zeichen).size, 3);
  zeichen.forEach(z => assert.match(z, /^<svg /));
});

test('Die eine Entitaet von frueher wird als Information uebernommen', () => {
  assert.deepStrictEqual(A.liste({ notifyEntity: 'input_text.wand', notifyTitel: 'Ankündigung' }),
    [{ entity: 'input_text.wand', stufe: 'info', titel: '' }],
    'die alte Vorgabe-Ueberschrift sagt nichts ueber die Stufe und weicht ihrem Namen');
  assert.deepStrictEqual(A.liste({ notifyEntity: 'input_text.wand', notifyTitel: 'Familie' }),
    [{ entity: 'input_text.wand', stufe: 'info', titel: 'Familie' }]);
  assert.deepStrictEqual(A.liste({}), []);
  assert.deepStrictEqual(A.liste(null), []);
  // Eine gespeicherte LEERE Liste bleibt leer -- sonst kaeme die alte Entitaet zurueck,
  // nachdem man sie entfernt hat.
  assert.deepStrictEqual(A.liste({ ankuendigungen: [], notifyEntity: 'input_text.wand' }), []);
});

test('Die Zuordnung laesst nur durch, was die Wand versteht', () => {
  const l = A.liste({ ankuendigungen: [
    { entity: 'input_text.a', stufe: 'stoerung', titel: '  Alarm  ' },
    { entity: 'input_text.a', stufe: 'info' },                 // doppelt: zweimal auf der Wand
    { entity: 'keine kennung', stufe: 'info' },
    { entity: 'input_text.b', stufe: 'gibt-es-nicht', titel: 'x'.repeat(80) },
    null, 'text'
  ] });
  assert.deepStrictEqual(l, [
    { entity: 'input_text.a', stufe: 'stoerung', titel: 'Alarm' },
    { entity: 'input_text.b', stufe: 'info', titel: 'x'.repeat(40) }
  ]);
  const viele = Array.from({ length: 30 }, (_, i) => ({ entity: 'input_text.n' + i, stufe: 'info' }));
  assert.strictEqual(A.liste({ ankuendigungen: viele }).length, A.HOECHSTENS);
});

test('Aktiv ist, was Text traegt -- die dringendste zuerst, sonst die juengste', () => {
  const a = aktiv({ info: 'Paket', wichtig: 'Waschmaschine', stoerung: 'Tor offen' });
  assert.deepStrictEqual(a.map(x => x.stufe), ['stoerung', 'wichtig', 'info']);
  assert.deepStrictEqual(a.map(x => x.titel), ['Störung', 'Haushalt', 'Information'],
    'ohne eigene Ueberschrift steht dort der Name der Stufe');
  // "Leer" ist mehr als leer -- dieselbe Pruefung wie bisher.
  assert.deepStrictEqual(aktiv({ info: 'unknow', wichtig: '-', stoerung: 'unavailable' }), []);
  // Zwei gleich dringende: die juengere vorn.
  const zwei = A.aktive(
    [{ entity: 'input_text.a', stufe: 'wichtig', titel: '' }, { entity: 'input_text.b', stufe: 'wichtig', titel: '' }],
    { 'input_text.a': { state: 'alt', last_changed: '2026-12-07T08:00:00Z' },
      'input_text.b': { state: 'neu', last_changed: '2026-12-07T09:00:00Z' } }, D.ankuendigungsText);
  assert.deepStrictEqual(zwei.map(x => x.text), ['neu', 'alt']);
});

// --- Der Ablauf --------------------------------------------------------------------------------

test('Information: still, und erst wenn jemand die Wand antippt', () => {
  const a = aktiv({ info: 'Paket vor der Tür' });
  // Liegt der Schoner, ist NICHTS zu sehen -- weder gross noch als Zeile.
  assert.deepStrictEqual(A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: true }),
    { vollbild: null, leiste: null, weitere: 0 });
  // Angetippt: gross.
  const wach = A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: false });
  assert.strictEqual(wach.vollbild.entity, 'input_text.info');
  assert.strictEqual(wach.leiste, null, 'es ist EIN Kasten -- nie gross und Zeile zugleich');
  // Gelesen: Zeile.
  const gelesen = A.plan({ aktiv: a, gezeigt: { 'input_text.info': 'Paket vor der Tür' }, schonerLiegt: false });
  assert.strictEqual(gelesen.vollbild, null);
  assert.strictEqual(gelesen.leiste.entity, 'input_text.info');
});

test('Wichtig: steht schon im Bildschirmschoner als Zeile, gross erst beim Antippen', () => {
  const a = aktiv({ wichtig: 'Waschmaschine fertig' });
  const imSchoner = A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: true });
  assert.strictEqual(imSchoner.vollbild, null, 'gross wird im Schoner nur die Stoerung');
  assert.strictEqual(imSchoner.leiste.entity, 'input_text.wichtig');
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: false }).vollbild.entity, 'input_text.wichtig');
});

test('Stoerung: sofort gross, auch ueber dem Bildschirmschoner', () => {
  const a = aktiv({ stoerung: 'Wasser im Keller' });
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: true }).vollbild.entity, 'input_text.stoerung');
  // Gelesen, Schoner liegt: Sie bleibt als Zeile stehen.
  const p = A.plan({ aktiv: a, gezeigt: { 'input_text.stoerung': 'Wasser im Keller' }, schonerLiegt: true });
  assert.strictEqual(p.vollbild, null);
  assert.strictEqual(p.leiste.entity, 'input_text.stoerung');
});

test('Eine Stoerung verdraengt, was gerade gross dasteht -- und das kommt danach wieder', () => {
  const erst = aktiv({ info: 'Paket' });
  assert.strictEqual(A.plan({ aktiv: erst, gezeigt: {}, schonerLiegt: false }).vollbild.entity, 'input_text.info');
  const dann = aktiv({ info: 'Paket', stoerung: 'Tor offen' });
  const p = A.plan({ aktiv: dann, gezeigt: {}, schonerLiegt: false, laeuft: 'input_text.info' });
  assert.strictEqual(p.vollbild.entity, 'input_text.stoerung');
  assert.strictEqual(p.weitere, 1);
  // Die Stoerung ist gelesen: Die Information war noch nicht dran und kommt jetzt.
  const danach = A.plan({ aktiv: dann, gezeigt: { 'input_text.stoerung': 'Tor offen' }, schonerLiegt: false });
  assert.strictEqual(danach.vollbild.entity, 'input_text.info');
  // Umgekehrt verdraengt eine Information NICHTS: Was gross dasteht, bleibt stehen.
  const bleibt = A.plan({ aktiv: aktiv({ info: 'Paket', wichtig: 'Waschmaschine' }),
    gezeigt: {}, schonerLiegt: false, laeuft: 'input_text.info' });
  assert.strictEqual(bleibt.vollbild.entity, 'input_text.wichtig', 'die wichtigere geht vor');
  const gleich = A.plan({ aktiv: aktiv({ info: 'Paket', wichtig: 'Waschmaschine' }),
    gezeigt: {}, schonerLiegt: false, laeuft: 'input_text.wichtig' });
  assert.strictEqual(gleich.vollbild.entity, 'input_text.wichtig');
});

test('In der Zeile steht die dringendste, dazu wie viele es sonst noch gibt', () => {
  const a = aktiv({ info: 'Paket', wichtig: 'Waschmaschine', stoerung: 'Tor offen' });
  const alleGelesen = Object.fromEntries(a.map(x => [x.entity, x.text]));
  const wach = A.plan({ aktiv: a, gezeigt: alleGelesen, schonerLiegt: false });
  assert.strictEqual(wach.leiste.entity, 'input_text.stoerung');
  assert.strictEqual(wach.weitere, 2);
  // Im Schoner zaehlt die stille Information nicht mit -- sie ist dort nicht zu sehen.
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: alleGelesen, schonerLiegt: true }).weitere, 1);
});

test('Ein geaenderter Text erscheint wieder gross, ein verschwundener wird vergessen', () => {
  const a = aktiv({ info: 'Paket Nummer zwei' });
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: { 'input_text.info': 'Paket' }, schonerLiegt: false }).vollbild.entity,
    'input_text.info');
  // Der Sensor ist leer geworden: Der gemerkte Wortlaut faellt weg -- sonst erschiene derselbe
  // Satz beim naechsten Mal nicht mehr gross.
  assert.deepStrictEqual(A.gezeigtAufraeumen({ 'input_text.info': 'Paket', 'input_text.wichtig': 'x' }, a),
    { 'input_text.info': 'Paket' });
  assert.deepStrictEqual(A.gezeigtAufraeumen({ 'input_text.info': 'Paket' }, []), {});
});

test('Der Warnton: nur bei der Stoerung, einmal je Wortlaut, nachts nur auf Wunsch', () => {
  const s = aktiv({ stoerung: 'Tor offen' })[0];
  const w = aktiv({ wichtig: 'Waschmaschine' })[0];
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: {} }), true);
  assert.strictEqual(A.tonFaellig({ ankuendigung: w, getoent: {} }), false);
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: {}, tonAn: false }), false);
  // Wer die Zeile antippt, um nachzulesen, loest keinen zweiten Alarm aus.
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: { 'input_text.stoerung': 'Tor offen' } }), false);
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: { 'input_text.stoerung': 'etwas anderes' } }), true);
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: {}, panelAus: true }), false);
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: {}, panelAus: true, tonNachts: true }), true);
  assert.strictEqual(A.tonFaellig(null), false);
});

test('Ein kurzer Satz steht mittig, Absaetze und Listen linksbuendig', () => {
  assert.strictEqual(A.form('Paket vor der Tür'), 'kurz');
  assert.strictEqual(A.form('Zeile eins\nZeile zwei'), 'kurz');
  assert.strictEqual(A.form('- Punkt eins\n- Punkt zwei'), 'lang');
  assert.strictEqual(A.form('# Überschrift\n\nText'), 'lang');
  assert.strictEqual(A.form('a\nb\nc\nd'), 'lang');
  assert.strictEqual(A.form('x'.repeat(161)), 'lang');
  assert.strictEqual(A.form(''), 'kurz');
});

// --- Die Verbindung zur Wand ---------------------------------------------------------------------

test('Die Anzeige entscheidet nichts selbst -- sie fragt das Modul', () => {
  const seite = lies('renderer', 'dashboard.html');
  assert.match(seite, /<script src="shared\/ankuendigung\.js"><\/script>/);
  const i = seite.indexOf('function applyNotify()');
  const f = seite.slice(i, seite.indexOf('\n}\n', i));
  assert.match(f, /AnkuendigungModul\.liste\(config\)/);
  assert.match(f, /AnkuendigungModul\.aktive\(eintraege, zustaende, DashboardRender\.ankuendigungsText\)/);
  assert.match(f, /AnkuendigungModul\.plan\(/);
  assert.match(f, /schonerLiegt: notifySchonerLiegt\(\)/);
  // Legt sich der Schoner hin oder steht er auf, wird neu gerechnet -- sonst bliebe eine
  // Information ueber ihm stehen, und was gewartet hat, kaeme nie.
  const pruefen = seite.slice(seite.indexOf('function schonerPruefen()'), seite.indexOf('function schonerHintergrundAnwenden'));
  assert.match(pruefen, /applyNotify\(\);/);
  const wecken = seite.slice(seite.indexOf('function schonerWecken()'), seite.indexOf('// --- Live-Verbindung zu Home Assistant'));
  assert.match(wecken, /applyNotify\(\);/);
  // Eine Ankuendigung geht bei liegendem Schoner durch den vollen Abruf, nicht nur durch das
  // Nachziehen der Schonerkarten.
  assert.match(seite, /if \(notifyEntitaeten\(\)\.includes\(aenderung\.entity_id\)\)/);
  // Und ALLE zugeordneten Sensoren stehen im Filter der Live-Verbindung.
  assert.ok((seite.match(/notifyEntitaeten\(\)\.forEach\(id => letzteAnzeigeEntitaeten\.add\(id\)\)/g) || []).length >= 2);
  assert.doesNotMatch(ohneKommentare(seite), /config\.notifyEntity\b/, 'die alte Einzel-Entitaet wird nirgends mehr direkt gelesen');
});

test('Der Abgang ist eine Bewegung, und die Huelle wartet auf ihr Ende', () => {
  const seite = lies('renderer', 'dashboard.html');
  const css = lies('renderer', 'shared', 'dashboard.css');
  const ms = Number(/const NOTIFY_ABGANG_MS = (\d+);/.exec(seite)[1]);
  const sek = Number(/\.notify-overlay\.geht \.notify-box \{[^}]*animation: notify-geht ([\d.]+)s/.exec(css)[1]);
  assert.ok(ms >= sek * 1000, 'die Huelle verschwindet, bevor die Bewegung fertig ist -- das waere wieder ein Schnitt');
  assert.ok(ms <= sek * 1000 + 200, 'der Kasten stuende nach seiner Bewegung noch unsichtbar im Weg');
  assert.match(css, /@keyframes notify-geht \{/);
  assert.match(css, /@keyframes notify-geht-leiste \{/);
  const abgang = seite.slice(seite.indexOf('function notifyAbgang()'), seite.indexOf('/** Bringt den Kasten'));
  assert.match(abgang, /classList\.add\('geht'\)/);
  assert.match(abgang, /setTimeout\(\(\) => \{\s*o\.classList\.remove\('show', 'vollbild', 'leiste', 'geht'\);\s*\}, NOTIFY_ABGANG_MS\)/);
  // Kein Ton beim Verschwinden.
  assert.doesNotMatch(abgang, /TonSpielen/);
  // Nur transform und opacity -- alles andere rechnet der Hauptstrang.
  for (const name of ['notify-geht', 'notify-geht-leiste', 'notify-kommt', 'notify-kommt-leiste', 'notify-ring']) {
    const k = new RegExp('@keyframes ' + name + ' \\{([^@]*?)\\}\\s*\\n').exec(css);
    assert.ok(k, name + ' fehlt');
    const eigenschaften = [...k[1].matchAll(/([a-z-]+):/g)].map(m => m[1]);
    assert.deepStrictEqual([...new Set(eigenschaften)].sort(), ['opacity', 'transform'], name);
  }
});

test('Jede Stufe hat ihr Aussehen -- im Alltag, im hellen Design und zu Weihnachten', () => {
  const css = lies('renderer', 'shared', 'dashboard.css');
  const anlass = lies('renderer', 'shared', 'anlass.css');
  for (const stufe of ['wichtig', 'stoerung']) {
    assert.match(css, new RegExp(`\\.notify-overlay\\[data-stufe="${stufe}"\\] \\{[^}]*--kachel-akzent:`));
    assert.match(css, new RegExp(`body\\.light-theme \\.notify-overlay\\[data-stufe="${stufe}"\\] \\{ --kachel-akzent:`));
    assert.match(anlass, new RegExp(`body\\.anlass-weihnachten \\.notify-overlay\\[data-stufe="${stufe}"\\] \\{ --nf1:`));
  }
  // Zu Weihnachten ist der Kasten deckend: Glas mit heller Schrift waere in der Zeile vor dem
  // Taghimmel nicht zu lesen.
  const i = anlass.indexOf('body.anlass-weihnachten .notify-box {');
  const kasten = anlass.slice(i, anlass.indexOf('}', i));
  assert.match(kasten, /background: linear-gradient\(158deg, var\(--nf1\) 0%, var\(--nf2\) 100%\)/);
  assert.match(kasten, /backdrop-filter: none/);
  // Die Ankuendigung liegt weiter ueber dem Bildschirmschoner -- ob sie dort zu sehen ist,
  // entscheidet seit 1.0.59 die Stufe, nicht die Stapelhoehe.
  assert.match(css, /\.notify-overlay \{\s*position: fixed; inset: 0; z-index: 9998;/);
});

test('Im Vollbild wird der Text eingepasst -- gemessen an einer Kopie in Endgroesse', () => {
  const seite = lies('renderer', 'dashboard.html');
  const i = seite.indexOf('function notifyEinpassen()');
  const f = seite.slice(i, seite.indexOf('\n}\n', i));
  assert.match(f, /cloneNode\(true\)/);
  assert.match(f, /huelle\.className = 'notify-overlay show vollbild notify-mess'/);
  assert.match(f, /t\.scrollHeight <= t\.clientHeight \+ 1/);
  assert.match(f, /huelle\.remove\(\)/, 'die Kopie darf nicht stehen bleiben');
  // Kopie und Kasten muessen dieselbe Groesse meinen -- zwei Zahlenpaare, die auseinanderlaufen
  // koennten.
  const geo = seite.slice(seite.indexOf('function notifyGeometrie('), seite.indexOf('function notifyEinpassen()'));
  for (const zahl of ['B * 0.04', 'B * 0.92', 'H * 0.06', 'H * 0.88']) {
    assert.ok(geo.includes(zahl) && f.includes(zahl), zahl + ' steht nicht an beiden Stellen');
  }
  const css = lies('renderer', 'shared', 'dashboard.css');
  assert.match(css, /\.notify-mess \{ visibility: hidden !important;/);
  assert.match(css, /justify-content: safe center/, 'mittig gesetzt waere der Anfang eines zu langen Textes unerreichbar');
});

test('Einstellungen und Server benutzen dieselbe Pruefung wie die Wand', () => {
  const server = lies('server', 'setup-server.js');
  assert.match(server, /const Ankuendigung = require\('\.\.\/renderer\/shared\/ankuendigung\.js'\)/);
  assert.match(server, /ankuendigungen: Ankuendigung\.liste\(\{/);
  assert.match(server, /store\.set\('ankuendigungen', Ankuendigung\.liste\(/);
  const js = lies('renderer', 'setup', 'theme.js');
  assert.match(js, /AnkuendigungModul\.liste\(\{ ankuendigungen: roh \}\)/);
  assert.match(js, /DashboardRender\.ankuendigungsText\(h\.zustand\)/, 'die Vorschau muss dieselbe "leer"-Pruefung benutzen');
  assert.match(js, /ankuendigungen: ankuendigungenLesen\(\)/);
  const html = lies('renderer', 'setup', 'theme.html');
  assert.match(html, /<script src="\/shared\/ankuendigung\.js"><\/script>/);
  for (const id of ['notifyStufen', 'notifyListe', 'notifyDazu', 'notifySekunden', 'notifyTon', 'notifyTonNachts']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
});

test('Ueber die Wand laesst sich keine Ankuendigung verschicken', () => {
  // Ausdruecklich so gewuenscht: Ankuendigungen kommen ausschliesslich aus Home Assistant.
  // Die Probe von der Einstellungsseite nimmt nur die STUFE an -- den Text legt die Anzeige
  // selbst fest, und nichts davon geht an Home Assistant.
  const server = lies('server', 'setup-server.js');
  const i = server.indexOf("app.post('/api/anzeige/ankuendigung-probe'");
  assert.ok(i > 0);
  const f = server.slice(i, server.indexOf('\n  });', i));
  assert.match(f, /JSON\.stringify\(\{ befehl: 'ankuendigung-probe', stufe \}\)/);
  assert.doesNotMatch(f, /req\.body\.text|haFetch|input_text/);
  const seite = lies('renderer', 'dashboard.html');
  const probe = seite.slice(seite.indexOf('function notifyProbeZeigen('), seite.indexOf('// --- Geräte-Akkuwarnung'));
  assert.doesNotMatch(probe, /fetch\(|callService/);
  assert.match(probe, /20000/, 'die Probe geht von selbst wieder');
});
