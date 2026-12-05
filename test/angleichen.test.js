// Karten angleichen statt austauschen.
//
// Gemeldet am 2026-12-05: Der Bildschirmschoner "laedt alle Cards neu" -- bei jeder Aenderung
// eines Sensors verschwanden alle Karten und kamen der Reihe nach wieder. Diese Tests halten
// fest, dass eine Aktualisierung nur noch anfasst, was sich geaendert hat.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { angleichen, listeAngleichen } = require('../renderer/shared/angleichen.js');

// --- Ein Dokument im Kleinen ---------------------------------------------------------------
// Nur, was angleichen.js benutzt. `aenderungen` zaehlt jeden Eingriff -- daran laesst sich
// pruefen, dass an Gleichem wirklich NICHTS gemacht wird.
let aenderungen = [];
class Knoten {
  constructor() { this.parentNode = null; this.childNodes = []; }
  get firstChild() { return this.childNodes[0] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const k = this.parentNode.childNodes;
    return k[k.indexOf(this) + 1] || null;
  }
  loesen() {
    if (!this.parentNode) return;
    const k = this.parentNode.childNodes;
    k.splice(k.indexOf(this), 1);
    this.parentNode = null;
  }
  replaceWith(neu) {
    const eltern = this.parentNode;
    const i = eltern.childNodes.indexOf(this);
    neu.loesen();
    eltern.childNodes[i] = neu;
    neu.parentNode = eltern;
    this.parentNode = null;
    aenderungen.push('tausch');
  }
}
class Text extends Knoten {
  constructor(t) { super(); this.nodeType = 3; this.nodeName = '#text'; this._d = t; }
  get data() { return this._d; }
  set data(v) { this._d = v; aenderungen.push('text'); }
}
class Element extends Knoten {
  constructor(name, attrs = {}, kinder = []) {
    super();
    this.nodeType = 1; this.nodeName = name.toUpperCase();
    this.attributes = Object.entries(attrs).map(([n, value]) => ({ name: n, value: String(value) }));
    kinder.forEach(k => { this.childNodes.push(k); k.parentNode = this; });
  }
  getAttribute(n) { const a = this.attributes.find(x => x.name === n); return a ? a.value : null; }
  hasAttribute(n) { return this.attributes.some(x => x.name === n); }
  setAttribute(n, v) {
    const a = this.attributes.find(x => x.name === n);
    if (a) a.value = String(v); else this.attributes.push({ name: n, value: String(v) });
    aenderungen.push('attr:' + n);
  }
  removeAttribute(n) {
    this.attributes = this.attributes.filter(x => x.name !== n);
    aenderungen.push('weg:' + n);
  }
  appendChild(k) { k.loesen(); this.childNodes.push(k); k.parentNode = this; aenderungen.push('dazu'); return k; }
  removeChild(k) { k.loesen(); aenderungen.push('raus'); return k; }
  insertBefore(k, vor) {
    k.loesen();
    const i = vor ? this.childNodes.indexOf(vor) : this.childNodes.length;
    this.childNodes.splice(i, 0, k);
    k.parentNode = this;
    aenderungen.push('einsetzen');
    return k;
  }
  get text() { return this.childNodes.map(k => k.nodeType === 3 ? k.data : k.text).join(''); }
}
const el = (name, attrs, ...kinder) => new Element(name, attrs, kinder.map(k => typeof k === 'string' ? new Text(k) : k));
const karte = (wert, klasse = 'card type-temperature') =>
  el('div', { class: klasse },
    el('span', { class: 'icon' }, el('svg', { viewBox: '0 0 24 24' }, el('path', { d: 'M1 2' }))),
    el('div', { class: 'value' }, wert),
    el('div', { class: 'name' }, 'Außentemperatur'));

test('Gleiches bleibt unberuehrt -- kein einziger Eingriff', () => {
  const alt = karte('-2.4 °C');
  const flaeche = el('div', {}, alt);
  aenderungen = [];
  const danach = angleichen(alt, karte('-2.4 °C'));
  assert.strictEqual(danach, alt);
  assert.deepStrictEqual(aenderungen, []);
  assert.strictEqual(flaeche.childNodes[0], alt);
});

test('Ein neuer Wert aendert genau den einen Textknoten -- die Karte bleibt dieselbe', () => {
  const alt = karte('-2.4 °C');
  el('div', {}, alt);
  const symbol = alt.childNodes[0];
  const zahl = alt.childNodes[1].childNodes[0];
  aenderungen = [];
  const danach = angleichen(alt, karte('-2.6 °C'));
  assert.strictEqual(danach, alt, 'die Karte wurde getauscht statt angeglichen');
  assert.deepStrictEqual(aenderungen, ['text']);
  assert.strictEqual(alt.childNodes[0], symbol, 'das Symbol ist ein neuer Knoten -- seine Bewegung finge von vorn an');
  assert.strictEqual(alt.childNodes[1].childNodes[0], zahl);
  assert.strictEqual(zahl.data, '-2.6 °C');
});

test('Attribute: geaenderte werden gesetzt, entfallene entfernt, gleiche nicht angefasst', () => {
  const alt = el('div', { class: 'card aktiv', style: '--wert: 40%', 'data-alt': '1' });
  el('div', {}, alt);
  aenderungen = [];
  angleichen(alt, el('div', { class: 'card aktiv', style: '--wert: 55%', title: 'neu' }));
  assert.deepStrictEqual(aenderungen.sort(), ['attr:style', 'attr:title', 'weg:data-alt']);
  assert.strictEqual(alt.getAttribute('style'), '--wert: 55%');
  assert.strictEqual(alt.getAttribute('class'), 'card aktiv');
});

test('Mehr oder weniger Zeilen: die vorhandenen bleiben, der Rest kommt dazu oder geht', () => {
  const liste = (...z) => el('div', { class: 'waste-list' }, ...z.map(t => el('div', {}, t)));
  const alt = liste('Restabfall', 'Papier');
  el('div', {}, alt);
  const erste = alt.childNodes[0];
  angleichen(alt, liste('Restabfall', 'Papier', 'Verpackung'));
  assert.strictEqual(alt.childNodes.length, 3);
  assert.strictEqual(alt.childNodes[0], erste);
  assert.strictEqual(alt.text, 'RestabfallPapierVerpackung');
  angleichen(alt, liste('Papier'));
  assert.strictEqual(alt.childNodes.length, 1);
  assert.strictEqual(alt.childNodes[0], erste);
  assert.strictEqual(alt.text, 'Papier');
});

test('Anderes Element an derselben Stelle wird getauscht -- und nur dieses', () => {
  const alt = el('div', { class: 'card' }, el('span', {}, 'a'), el('div', { class: 'badge' }, 'Aus'));
  el('div', {}, alt);
  const bleibt = alt.childNodes[0];
  const danach = angleichen(alt, el('div', { class: 'card' }, el('span', {}, 'a'), el('button', {}, 'An')));
  assert.strictEqual(danach, alt);
  assert.strictEqual(alt.childNodes[0], bleibt);
  assert.strictEqual(alt.childNodes[1].nodeName, 'BUTTON');
  // Was seinen Inhalt nicht im Markup traegt, wird immer getauscht.
  const mitBild = el('div', {}, el('canvas', { width: 10 }));
  el('div', {}, mitBild);
  const altesBild = mitBild.childNodes[0];
  angleichen(mitBild, el('div', {}, el('canvas', { width: 10 })));
  assert.notStrictEqual(mitBild.childNodes[0], altesBild);
});

test('Die Flaeche wird nie geleert: unveraenderte Karten bleiben stehen, wie sie sind', () => {
  const flaeche = el('div', { class: 'bs-karten' });
  let stehend = listeAngleichen(flaeche, [
    { schluessel: 'temp', vorlage: karte('21.4 °C') },
    { schluessel: 'wind', vorlage: karte('14 km/h', 'card type-wind') },
    { schluessel: 'uhr', vorlage: karte('23:12', 'card type-clock') }
  ], new Map());
  const [temp, wind, uhr] = flaeche.childNodes;
  assert.strictEqual(flaeche.childNodes.length, 3);

  // Nur der Wind aendert sich.
  aenderungen = [];
  stehend = listeAngleichen(flaeche, [
    { schluessel: 'temp', vorlage: null },
    { schluessel: 'wind', vorlage: karte('17 km/h', 'card type-wind') },
    { schluessel: 'uhr', vorlage: null }
  ], stehend);
  assert.deepStrictEqual(aenderungen, ['text'], 'es wurde mehr angefasst als die eine Zahl');
  assert.deepStrictEqual(flaeche.childNodes, [temp, wind, uhr], 'eine Karte ist ein neuer Knoten');
  assert.strictEqual(wind.text, '17 km/hAußentemperatur');
  assert.strictEqual(stehend.get('wind'), wind);
});

test('Neue Karte kommt an ihren Platz, entfallene geht -- die uebrigen ruehren sich nicht', () => {
  const flaeche = el('div', {});
  let stehend = listeAngleichen(flaeche, [
    { schluessel: 'a', vorlage: karte('1') },
    { schluessel: 'b', vorlage: karte('2') },
    { schluessel: 'c', vorlage: karte('3') }
  ], new Map());
  const [a, , c] = flaeche.childNodes;
  stehend = listeAngleichen(flaeche, [
    { schluessel: 'a', vorlage: null },
    { schluessel: 'neu', vorlage: karte('9') },
    { schluessel: 'c', vorlage: null }
  ], stehend);
  assert.strictEqual(flaeche.childNodes.length, 3);
  assert.strictEqual(flaeche.childNodes[0], a);
  assert.strictEqual(flaeche.childNodes[1].text, '9Außentemperatur');
  assert.strictEqual(flaeche.childNodes[2], c);
  assert.ok(!stehend.has('b'));
  // Ein Hinweis, der vorher allein auf der Flaeche stand ("kein Dashboard gewaehlt"), ist weg.
  const leer = el('div', {}, el('div', { class: 'bs-leer' }, 'leer'));
  listeAngleichen(leer, [{ schluessel: 'a', vorlage: karte('1') }], new Map());
  assert.strictEqual(leer.childNodes.length, 1);
  assert.strictEqual(leer.childNodes[0].getAttribute('class'), 'card type-temperature');
});

test('Der Schoner baut erst alles und setzt dann in einem Zug ein', () => {
  const seite = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'dashboard.html'), 'utf8');
  assert.match(seite, /<script src="shared\/angleichen\.js"><\/script>/);
  const i = seite.indexOf('async function schonerKartenBauen()');
  const f = seite.slice(i, seite.indexOf('/** Aufwecken:', i));
  // Das Leeren vor der Schleife war der Fehler: danach wurde zwischen zwei Karten gewartet.
  const schleife = f.slice(f.indexOf('const lauf = ++schonerLauf;'));
  assert.ok(schleife.length > 500);
  assert.doesNotMatch(schleife.replace(/\/\/.*$/gm, ''), /innerHTML = ''/);
  assert.doesNotMatch(schleife.replace(/\/\/.*$/gm, ''), /flaeche\.appendChild/);
  // Nach dem letzten Warten kommt nur noch das Einsetzen.
  const ende = schleife.slice(schleife.indexOf('if (lauf !== schonerLauf) return;'));
  assert.doesNotMatch(ende, /await /);
  assert.match(ende, /AngleichenModul\.listeAngleichen\(flaeche, soll, schonerKartenKnoten\)/);
  // Angleichen laesst die alten Ereignisbehandler stehen. Das ist nur richtig, solange die
  // Karten des Schoners keine haben.
  assert.doesNotMatch(schleife.replace(/\/\/.*$/gm, ''), /callbacks:/);
});
