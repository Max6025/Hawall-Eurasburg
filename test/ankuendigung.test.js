// Ankuendigungen in Stufen.
//
// So beschrieben am 2026-12-08 (die erste Fassung vom Vortag lag daneben):
//   Stoerung     sofort bildschirmfuellend mit Ton, auf dem Dashboard UND ueber dem Schoner;
//                nach x Sekunden von selbst in die Leiste, dort bis der Sensor leer ist.
//   Warnung      im Schoner nur die Zeile unten, ohne Ton; beim Aufwecken bildschirmfuellend,
//                nach ihren eigenen x Sekunden in die Leiste.
//   Information  nie bildschirmfuellend, nur die Zeile.
// Die Sekunden von Stoerung und Warnung sind getrennt einstellbar. Beim Verschwinden eine
// Bewegung, kein Schnitt.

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
  { entity: 'input_text.warnung', stufe: 'warnung', titel: 'Haushalt' },
  { entity: 'input_text.stoerung', stufe: 'stoerung', titel: '' }
];
const zustaende = (texte) => Object.fromEntries(Object.entries(texte).map(([k, v]) =>
  ['input_text.' + k, { entity_id: 'input_text.' + k, state: v, last_changed: '2026-12-07T10:00:00Z' }]));
const aktiv = (texte) => A.aktive(EINTRAEGE, zustaende(texte), D.ankuendigungsText);

// --- Zuordnung ---------------------------------------------------------------------------------

test('Es gibt genau drei Stufen, in aufsteigender Dringlichkeit', () => {
  assert.deepStrictEqual(A.REIHENFOLGE, ['info', 'warnung', 'stoerung']);
  assert.deepStrictEqual(A.REIHENFOLGE.map(k => A.STUFEN[k].name), ['Information', 'Warnung', 'Störung']);
  assert.deepStrictEqual(A.REIHENFOLGE.map(k => A.STUFEN[k].rang), [1, 2, 3]);
  // Wird sie von selbst bildschirmfuellend? Die Information nie.
  assert.deepStrictEqual(A.REIHENFOLGE.map(k => A.STUFEN[k].gross), [false, true, true]);
  // Was jede im Bildschirmschoner tut.
  assert.deepStrictEqual(A.REIHENFOLGE.map(k => A.STUFEN[k].schoner), ['leiste', 'leiste', 'vollbild']);
  // Nur die Stoerung hat einen Ton.
  assert.deepStrictEqual(A.REIHENFOLGE.map(k => A.STUFEN[k].ton), [false, false, true]);
  // Und jede hat ein eigenes Zeichen: An der Form zu unterscheiden, nicht nur an der Farbe.
  const zeichen = A.REIHENFOLGE.map(k => A.ZEICHEN[k]);
  assert.strictEqual(new Set(zeichen).size, 3);
  zeichen.forEach(z => assert.match(z, /^<svg /));
  // Die mittlere Stufe hiess in 1.0.59 "wichtig" -- wer sie so gespeichert hat, behaelt sie.
  assert.deepStrictEqual(A.liste({ ankuendigungen: [{ entity: 'input_text.a', stufe: 'wichtig' }] }),
    [{ entity: 'input_text.a', stufe: 'warnung', titel: '' }]);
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
  const a = aktiv({ info: 'Paket', warnung: 'Waschmaschine', stoerung: 'Tor offen' });
  assert.deepStrictEqual(a.map(x => x.stufe), ['stoerung', 'warnung', 'info']);
  assert.deepStrictEqual(a.map(x => x.titel), ['Störung', 'Haushalt', 'Information'],
    'ohne eigene Ueberschrift steht dort der Name der Stufe');
  // "Leer" ist mehr als leer -- dieselbe Pruefung wie bisher.
  assert.deepStrictEqual(aktiv({ info: 'unknow', warnung: '-', stoerung: 'unavailable' }), []);
  // Zwei gleich dringende: die juengere vorn.
  const zwei = A.aktive(
    [{ entity: 'input_text.a', stufe: 'warnung', titel: '' }, { entity: 'input_text.b', stufe: 'warnung', titel: '' }],
    { 'input_text.a': { state: 'alt', last_changed: '2026-12-07T08:00:00Z' },
      'input_text.b': { state: 'neu', last_changed: '2026-12-07T09:00:00Z' } }, D.ankuendigungsText);
  assert.deepStrictEqual(zwei.map(x => x.text), ['neu', 'alt']);
});

// --- Der Ablauf --------------------------------------------------------------------------------

test('Information: nie bildschirmfuellend, nur die Zeile -- auf dem Dashboard wie im Schoner', () => {
  const a = aktiv({ info: 'Paket vor der Tür' });
  // Auf dem Dashboard: von Anfang an die Zeile, kein Vollbild.
  const wach = A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: false });
  assert.strictEqual(wach.vollbild, null);
  assert.strictEqual(wach.leiste.entity, 'input_text.info');
  // Liegt der Schoner: dasselbe ("nur unten in die Leiste, dauerhaft").
  const imSchoner = A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: true });
  assert.strictEqual(imSchoner.vollbild, null);
  assert.strictEqual(imSchoner.leiste.entity, 'input_text.info');
  // Auch das Aufwecken macht sie nicht gross.
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: A.nachAufwecken({}, EINTRAEGE), schonerLiegt: false }).vollbild, null);
  // Gross wird sie nur, wenn jemand die Zeile antippt, um den ganzen Text zu lesen.
  const verlangt = A.plan({ aktiv: a, gezeigt: {}, verlangt: { 'input_text.info': true }, schonerLiegt: false });
  assert.strictEqual(verlangt.vollbild.entity, 'input_text.info');
});

test('Warnung: im Schoner nur die Zeile, beim Aufwecken bildschirmfuellend, danach Zeile', () => {
  const a = aktiv({ warnung: 'Waschmaschine fertig' });
  const imSchoner = A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: true });
  assert.strictEqual(imSchoner.vollbild, null, 'bildschirmfuellend wird im Schoner nur die Stoerung');
  assert.strictEqual(imSchoner.leiste.entity, 'input_text.warnung');
  // Aufgeweckt: gross.
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: false }).vollbild.entity, 'input_text.warnung');
  // Ihre Zeit ist um: Zeile.
  const danach = A.plan({ aktiv: a, gezeigt: { 'input_text.warnung': 'Waschmaschine fertig' }, schonerLiegt: false });
  assert.strictEqual(danach.vollbild, null);
  assert.strictEqual(danach.leiste.entity, 'input_text.warnung');
});

test('Eine Warnung kommt bei JEDEM Aufwecken wieder gross, eine Stoerung nicht', () => {
  const gezeigt = { 'input_text.warnung': 'Waschmaschine fertig', 'input_text.stoerung': 'Tor offen', 'input_text.info': 'x' };
  const nach = A.nachAufwecken(gezeigt, EINTRAEGE);
  assert.deepStrictEqual(nach, { 'input_text.stoerung': 'Tor offen', 'input_text.info': 'x' });
  assert.notStrictEqual(nach, gezeigt, 'das Original bleibt unangetastet');
  // Damit steht die Warnung nach dem Aufwecken wieder gross da -- die Stoerung bleibt Zeile.
  const a = aktiv({ warnung: 'Waschmaschine fertig', stoerung: 'Tor offen' });
  const p = A.plan({ aktiv: a, gezeigt: nach, schonerLiegt: false });
  assert.strictEqual(p.vollbild.entity, 'input_text.warnung');
  const seite = lies('renderer', 'dashboard.html');
  const wecken = seite.slice(seite.indexOf('function schonerWecken()'), seite.indexOf('// --- Live-Verbindung zu Home Assistant'));
  assert.match(wecken, /AnkuendigungModul\.nachAufwecken\(notifyStand\.gezeigt,/);
});

test('Stoerung: sofort bildschirmfuellend, auf dem Dashboard und ueber dem Schoner; danach Zeile', () => {
  const a = aktiv({ stoerung: 'Wasser im Keller' });
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: true }).vollbild.entity, 'input_text.stoerung');
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: false }).vollbild.entity, 'input_text.stoerung');
  // Ihre Zeit ist um: Sie bleibt als Zeile stehen -- auch im Schoner --, bis der Sensor leer ist.
  for (const schonerLiegt of [true, false]) {
    const p = A.plan({ aktiv: a, gezeigt: { 'input_text.stoerung': 'Wasser im Keller' }, schonerLiegt });
    assert.strictEqual(p.vollbild, null);
    assert.strictEqual(p.leiste.entity, 'input_text.stoerung');
  }
  // Sensor leer: nichts mehr -- die Anzeige faehrt den Kasten dann weg.
  assert.deepStrictEqual(A.plan({ aktiv: [], gezeigt: {}, schonerLiegt: false }), { vollbild: null, leiste: null, weitere: 0 });
});

test('Die Sekunden von Stoerung und Warnung sind getrennt -- und enden immer von selbst', () => {
  assert.strictEqual(A.vollbildSekunden('stoerung', { notifySekundenStoerung: 45, notifySekundenWarnung: 10 }), 45);
  assert.strictEqual(A.vollbildSekunden('warnung', { notifySekundenStoerung: 45, notifySekundenWarnung: 10 }), 10);
  // Ohne Einstellung die Vorgaben; wer frueher EINE Zahl hatte, behaelt sie fuer beide.
  assert.strictEqual(A.vollbildSekunden('stoerung', {}), A.SEKUNDEN_VORGABE.stoerung);
  assert.strictEqual(A.vollbildSekunden('warnung', {}), A.SEKUNDEN_VORGABE.warnung);
  assert.strictEqual(A.vollbildSekunden('stoerung', { notifySekunden: 20 }), 20);
  assert.strictEqual(A.vollbildSekunden('warnung', { notifySekunden: 20 }), 20);
  // Nie null und nie endlos: Eine Ankuendigung, die den Bildschirm nicht mehr freigibt, war
  // nicht gewuenscht ("beendet automatisch das Vollbild nach x Sekunden").
  assert.strictEqual(A.vollbildSekunden('stoerung', { notifySekundenStoerung: 0, notifySekunden: 0 }), A.SEKUNDEN_VORGABE.stoerung);
  assert.strictEqual(A.vollbildSekunden('warnung', { notifySekundenWarnung: 1 }), 3);
  assert.strictEqual(A.vollbildSekunden('warnung', { notifySekundenWarnung: 99999 }), 600);
  assert.strictEqual(A.vollbildSekunden('warnung', { notifySekundenWarnung: 'abc' }), A.SEKUNDEN_VORGABE.warnung);
  // Die Anzeige stellt ihre Uhr danach -- ohne Sonderfall fuer null.
  const seite = lies('renderer', 'dashboard.html');
  assert.match(seite, /notifyUhr = setTimeout\(notifyGelesen, AnkuendigungModul\.vollbildSekunden\(a\.stufe, config\) \* 1000\)/);
  assert.doesNotMatch(ohneKommentare(seite), /config\.notifySekunden\b/);
});

test('Eine Stoerung verdraengt, was gerade gross dasteht -- und das kommt danach wieder', () => {
  const dann = aktiv({ warnung: 'Waschmaschine', stoerung: 'Tor offen' });
  const p = A.plan({ aktiv: dann, gezeigt: {}, schonerLiegt: false, laeuft: 'input_text.warnung' });
  assert.strictEqual(p.vollbild.entity, 'input_text.stoerung');
  assert.strictEqual(p.weitere, 1);
  // Die Stoerung ist durch: Die Warnung war noch nicht dran und kommt jetzt.
  const danach = A.plan({ aktiv: dann, gezeigt: { 'input_text.stoerung': 'Tor offen' }, schonerLiegt: false });
  assert.strictEqual(danach.vollbild.entity, 'input_text.warnung');
  // Was gross dasteht und gleich dringend oder dringender ist, bleibt stehen.
  const bleibt = A.plan({ aktiv: dann, gezeigt: {}, schonerLiegt: false, laeuft: 'input_text.stoerung' });
  assert.strictEqual(bleibt.vollbild.entity, 'input_text.stoerung');
});

test('In der Zeile steht die dringendste, dazu wie viele es sonst noch gibt', () => {
  const a = aktiv({ info: 'Paket', warnung: 'Waschmaschine', stoerung: 'Tor offen' });
  const alleDurch = Object.fromEntries(a.map(x => [x.entity, x.text]));
  const wach = A.plan({ aktiv: a, gezeigt: alleDurch, schonerLiegt: false });
  assert.strictEqual(wach.leiste.entity, 'input_text.stoerung');
  assert.strictEqual(wach.weitere, 2);
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: alleDurch, schonerLiegt: true }).weitere, 2);
});

test('Ein geaenderter Text erscheint wieder gross, ein verschwundener wird vergessen', () => {
  const a = aktiv({ warnung: 'Trockner fertig' });
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: { 'input_text.warnung': 'Waschmaschine fertig' }, schonerLiegt: false }).vollbild.entity,
    'input_text.warnung');
  // Der Sensor ist leer geworden: Der gemerkte Wortlaut faellt weg -- sonst erschiene derselbe
  // Satz beim naechsten Mal nicht mehr gross.
  assert.deepStrictEqual(A.gezeigtAufraeumen({ 'input_text.warnung': 'Trockner fertig', 'input_text.info': 'x' }, a),
    { 'input_text.warnung': 'Trockner fertig' });
  assert.deepStrictEqual(A.gezeigtAufraeumen({ 'input_text.info': 'Paket' }, []), {});
});

test('Der Warnton: nur bei der Stoerung, einmal je Wortlaut, nachts nur auf Wunsch', () => {
  const s = aktiv({ stoerung: 'Tor offen' })[0];
  const w = aktiv({ warnung: 'Waschmaschine' })[0];
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: {} }), true);
  assert.strictEqual(A.tonFaellig({ ankuendigung: w, getoent: {} }), false, 'die Warnung ist ohne Ton');
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: {}, tonAn: false }), false);
  // Wer die Zeile antippt, um nachzulesen, loest keinen zweiten Alarm aus.
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: { 'input_text.stoerung': 'Tor offen' } }), false);
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: { 'input_text.stoerung': 'etwas anderes' } }), true);
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: {}, panelAus: true }), false);
  assert.strictEqual(A.tonFaellig({ ankuendigung: s, getoent: {}, panelAus: true, tonNachts: true }), true);
  assert.strictEqual(A.tonFaellig(null), false);
});

test('Vorrang: Die Warnung ueberdeckt die Information, die Stoerung beide -- und danach zurueck', () => {
  const durch = (a) => Object.fromEntries(a.map(x => [x.entity, x.kennung]));
  // Nur die Information: Sie steht in der Zeile.
  let a = aktiv({ info: 'Paket' });
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: false }).leiste.entity, 'input_text.info');
  // Eine Warnung kommt dazu: gross, dann in der Zeile -- die Information ist ueberdeckt.
  a = aktiv({ info: 'Paket', warnung: 'Waschmaschine' });
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: false }).vollbild.entity, 'input_text.warnung');
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: durch(a), schonerLiegt: false }).leiste.entity, 'input_text.warnung');
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: true }).leiste.entity, 'input_text.warnung');
  // Die Stoerung ueberdeckt beide.
  a = aktiv({ info: 'Paket', warnung: 'Waschmaschine', stoerung: 'Tor offen' });
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: durch(a), schonerLiegt: false }).leiste.entity, 'input_text.stoerung');
  // Stoerung leer: wieder die Warnung. Warnung leer: wieder die Information.
  a = aktiv({ info: 'Paket', warnung: 'Waschmaschine' });
  assert.strictEqual(A.plan({ aktiv: a, gezeigt: durch(a), schonerLiegt: false }).leiste.entity, 'input_text.warnung');
  a = aktiv({ info: 'Paket' });
  const zurueck = A.plan({ aktiv: a, gezeigt: {}, schonerLiegt: false });
  assert.strictEqual(zurueck.vollbild, null);
  assert.strictEqual(zurueck.leiste.entity, 'input_text.info');
});

// --- Der veraenderliche Teil [°...°] ------------------------------------------------------------
//
// Gewuenscht am 2026-12-08: Steht etwas in [°3°] und kommt derselbe Text mit [°2°], ist das
// KEINE neue Meldung -- nur der Text aendert sich. Angezeigt wird der Inhalt, nicht die Klammer.

test('Angezeigt wird der Inhalt der Klammer, nicht die Klammer', () => {
  assert.strictEqual(A.anzeigeText('Abholung in [°3°] Tagen'), 'Abholung in 3 Tagen');
  assert.strictEqual(A.anzeigeText('[°12:30°] Uhr – noch [°5°] Minuten'), '12:30 Uhr – noch 5 Minuten');
  assert.strictEqual(A.anzeigeText('Leer: [°°].'), 'Leer: .');
  // Das hochgestellte o der Handytastatur zaehlt wie das Gradzeichen.
  assert.strictEqual(A.anzeigeText('noch [º3º] Tage'), 'noch 3 Tage');
  // Ohne Klammer bleibt alles, wie es ist -- auch ein einzelnes Gradzeichen.
  assert.strictEqual(A.anzeigeText('Draußen sind -3 °C [Keller]'), 'Draußen sind -3 °C [Keller]');
  const a = aktiv({ warnung: 'Abholung in [°3°] Tagen' })[0];
  assert.strictEqual(a.text, 'Abholung in 3 Tagen');
  assert.strictEqual(a.kennung, 'Abholung in [°°] Tagen');
});

test('Aendert sich nur der Teil in der Klammer, ist es dieselbe Meldung', () => {
  assert.strictEqual(A.kennung('Abholung in [°3°] Tagen'), A.kennung('Abholung in [°2°] Tagen'));
  assert.notStrictEqual(A.kennung('Abholung in [°3°] Tagen'), A.kennung('Lieferung in [°3°] Tagen'));
  // Ohne Klammer ist eine andere Zahl ein anderer Text -- und damit eine neue Meldung.
  assert.notStrictEqual(A.kennung('Abholung in 3 Tagen'), A.kennung('Abholung in 2 Tagen'));

  // Die Warnung stand schon gross da; jetzt zaehlt die Zahl herunter: kein neues Vollbild.
  const drei = aktiv({ warnung: 'Abholung in [°3°] Tagen' });
  const gezeigt = { 'input_text.warnung': drei[0].kennung };
  const zwei = aktiv({ warnung: 'Abholung in [°2°] Tagen' });
  const p = A.plan({ aktiv: zwei, gezeigt, schonerLiegt: false });
  assert.strictEqual(p.vollbild, null);
  assert.strictEqual(p.leiste.text, 'Abholung in 2 Tagen');
  // Aendert sich der Rest, kommt sie wieder gross.
  const anders = aktiv({ warnung: 'Lieferung in [°2°] Tagen' });
  assert.strictEqual(A.plan({ aktiv: anders, gezeigt, schonerLiegt: false }).vollbild.entity, 'input_text.warnung');

  // Und kein zweiter Warnton bei der Stoerung.
  const s3 = aktiv({ stoerung: 'Tor offen seit [°20°] Minuten' })[0];
  const s2 = aktiv({ stoerung: 'Tor offen seit [°25°] Minuten' })[0];
  assert.strictEqual(A.tonFaellig({ ankuendigung: s2, getoent: { 'input_text.stoerung': A.kennungVon(s3) } }), false);
  assert.strictEqual(A.tonFaellig({ ankuendigung: s2, getoent: {} }), true);
});

test('"Seit wann" bleibt stehen, wenn nur der veraenderliche Teil wechselt', () => {
  const eintraege = [{ entity: 'input_text.a', stufe: 'warnung', titel: '' }, { entity: 'input_text.b', stufe: 'warnung', titel: '' }];
  const text = (x) => String(x || '').trim();
  const frueh = '2026-12-08T08:00:00Z', mittel = '2026-12-08T09:00:00Z', spaet = '2026-12-08T10:00:00Z';
  let r = A.seitBehalten(A.aktive(eintraege, {
    'input_text.a': { state: 'Abholung in [°3°] Tagen', last_changed: frueh },
    'input_text.b': { state: 'Trockner fertig', last_changed: mittel }
  }, text), {});
  assert.deepStrictEqual(r.aktiv.map(a => a.entity), ['input_text.b', 'input_text.a']);
  // Der Zaehler laeuft: Home Assistant meldet eine neue Zeit -- die Meldung behaelt ihre alte
  // und draengelt sich nicht vor.
  r = A.seitBehalten(A.aktive(eintraege, {
    'input_text.a': { state: 'Abholung in [°2°] Tagen', last_changed: spaet },
    'input_text.b': { state: 'Trockner fertig', last_changed: mittel }
  }, text), r.merk);
  assert.deepStrictEqual(r.aktiv.map(a => a.entity), ['input_text.b', 'input_text.a']);
  assert.strictEqual(r.aktiv[1].seit, Date.parse(frueh));
  assert.strictEqual(r.aktiv[1].text, 'Abholung in 2 Tagen');
  // Ein anderer Text ist eine neue Meldung mit neuer Zeit.
  r = A.seitBehalten(A.aktive(eintraege, {
    'input_text.a': { state: 'Lieferung in [°2°] Tagen', last_changed: spaet },
    'input_text.b': { state: 'Trockner fertig', last_changed: mittel }
  }, text), r.merk);
  assert.deepStrictEqual(r.aktiv.map(a => a.entity), ['input_text.a', 'input_text.b']);
  // Was leer geworden ist, steht nicht mehr auf dem Merkzettel.
  r = A.seitBehalten([], r.merk);
  assert.deepStrictEqual(r.merk, {});
});

test('Die Anzeige tauscht bei derselben Meldung nur den Text -- ohne neue Frist und ohne Ton', () => {
  const seite = lies('renderer', 'dashboard.html');
  const zeigen = seite.slice(seite.indexOf('function notifyZeigen(p)'), seite.indexOf('function notifyGelesen()'));
  assert.match(zeigen, /const neueMeldung = !vorher \|\| vorher\.entity !== a\.entity \|\| vorher\.kennung !== kennung;/);
  assert.match(zeigen, /if \(neuerModus \|\| neueMeldung\) notifyVollbild\(a, true\);/);
  assert.match(zeigen, /else if \(neuerInhalt\) notifyVollbild\(a, false\);/);
  // Gemerkt wird die Kennung, nicht der Wortlaut -- sonst waere [°2°] nach [°3°] "noch nicht gezeigt".
  assert.match(seite, /notifyStand\.gezeigt\[z\.entity\] = z\.kennung;/);
  assert.match(seite, /notifyStand\.getoent\[a\.entity\] = AnkuendigungModul\.kennungVon\(a\);/);
  assert.match(seite, /AnkuendigungModul\.seitBehalten\(frisch, notifyStand\.seit\)/);
  // Und die Einstellungsseite erklaert es.
  assert.match(lies('renderer', 'setup', 'theme.html'), /Veränderlicher Teil/);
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
  for (const stufe of ['warnung', 'stoerung']) {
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
  assert.match(js, /notifySekundenStoerung: zahl\('notifySekundenStoerung', 30\)/);
  assert.match(js, /notifySekundenWarnung: zahl\('notifySekundenWarnung', 15\)/);
  assert.match(server, /store\.set\('notifySekundenStoerung', Ankuendigung\.vollbildSekunden\('stoerung'/);
  assert.match(server, /store\.set\('notifySekundenWarnung', Ankuendigung\.vollbildSekunden\('warnung'/);
  const html = lies('renderer', 'setup', 'theme.html');
  assert.match(html, /<script src="\/shared\/ankuendigung\.js"><\/script>/);
  for (const id of ['notifyStufen', 'notifyListe', 'notifyDazu', 'notifySekundenStoerung', 'notifySekundenWarnung', 'notifyTon', 'notifyTonNachts']) {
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
