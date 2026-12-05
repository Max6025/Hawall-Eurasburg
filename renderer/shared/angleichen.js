// Eine Karte auf den neuen Stand bringen, OHNE sie auszutauschen.
//
// WARUM
//
// Der Bildschirmschoner hat bei jeder Aenderung eines Sensors die ganze Flaeche geleert und
// alle Karten neu angehaengt -- eine nach der anderen, weil zwischen zwei Karten auf Verlauf
// und Vorhersage gewartet wird. Auf der Wand sah man das: Die Karten verschwanden und kamen
// der Reihe nach wieder, alle paar Sekunden. Gemeldet am 2026-12-05: "laedt alle Cards neu,
// mach es so, dass man es nicht sieht, kein Neuladen, nix".
//
// Eine neue Karte fuer einen neuen Wert ist auch dann zu sehen, wenn man sie in einem Stueck
// tauscht: Jede Bewegung in ihr (Symbol, Schnee, Verlauf) faengt von vorn an. Deshalb wird die
// neue Karte nur als VORLAGE gebaut, nie eingehaengt, und die bestehende wird Knoten fuer
// Knoten an sie angeglichen. Was gleich ist, wird nicht angefasst; aendert sich die
// Temperatur, aendert sich genau der eine Textknoten.
//
// WAS DAS NICHT KANN
//
// Ereignisbehandler wandern nicht mit: Die stehende Karte behaelt ihre alten. Auf dem Schoner
// ist das richtig -- dort haben die Karten keine (er faengt jeden Tipp ab). Auf dem Dashboard
// duerfte man es so NICHT machen, ohne die Rueckrufe neu anzuschliessen.

(function (global) {
  'use strict';

  // Was seinen Inhalt nicht im Markup traegt, laesst sich nicht angleichen -- es wird getauscht.
  const NUR_TAUSCHEN = { CANVAS: 1, VIDEO: 1, AUDIO: 1, IFRAME: 1, SCRIPT: 1 };

  function attributeAngleichen(alt, neu) {
    const neue = neu.attributes;
    for (let i = 0; i < neue.length; i++) {
      const a = neue[i];
      if (alt.getAttribute(a.name) === a.value) continue;
      if (a.namespaceURI) alt.setAttributeNS(a.namespaceURI, a.name, a.value);
      else alt.setAttribute(a.name, a.value);
    }
    // Rueckwaerts, weil die Liste beim Entfernen nachrutscht.
    const alte = alt.attributes;
    for (let i = alte.length - 1; i >= 0; i--) {
      const name = alte[i].name;
      if (!neu.hasAttribute(name)) alt.removeAttribute(name);
    }
    // Bei Feldern zaehlt, was angezeigt wird -- und das steht nach der ersten Aenderung nicht
    // mehr im Attribut.
    if ('value' in neu && alt.value !== neu.value && alt.nodeName !== 'OPTION') alt.value = neu.value;
    if ('checked' in neu && alt.checked !== neu.checked) alt.checked = neu.checked;
    if ('selected' in neu && alt.selected !== neu.selected) alt.selected = neu.selected;
  }

  /**
   * Gleicht `alt` (haengt im Dokument) an `neu` (Vorlage, haengt nirgends) an.
   * Gibt den Knoten zurueck, der danach im Dokument haengt: `alt`, oder `neu`, wenn getauscht
   * werden musste.
   */
  function angleichen(alt, neu) {
    if (alt === neu) return alt;
    if (alt.nodeType !== neu.nodeType || alt.nodeName !== neu.nodeName || NUR_TAUSCHEN[alt.nodeName]) {
      alt.replaceWith(neu);
      return neu;
    }
    // Text und Kommentar
    if (alt.nodeType !== 1) {
      if (alt.data !== neu.data) alt.data = neu.data;
      return alt;
    }

    attributeAngleichen(alt, neu);

    // Kinder paarweise. Die Vorlage wird dabei ausgeraeumt -- was getauscht oder angehaengt
    // wird, wandert aus ihr heraus --, deshalb eine feste Liste und kein Laufen ueber
    // childNodes.
    const alte = Array.prototype.slice.call(alt.childNodes);
    const neue = Array.prototype.slice.call(neu.childNodes);
    const gemeinsam = Math.min(alte.length, neue.length);
    for (let i = 0; i < gemeinsam; i++) angleichen(alte[i], neue[i]);
    for (let i = gemeinsam; i < neue.length; i++) alt.appendChild(neue[i]);
    for (let i = alte.length - 1; i >= gemeinsam; i--) alt.removeChild(alte[i]);
    return alt;
  }

  /**
   * Bringt die Kinder von `flaeche` auf die Liste `soll` (Eintraege: { schluessel, vorlage }).
   *
   * `vorlage` ist die frisch gebaute Karte oder null, wenn sich an dieser Karte nichts
   * geaendert hat -- dann bleibt die stehende unberuehrt. `stehend` ist die Zuordnung
   * schluessel -> Knoten vom letzten Mal; zurueck kommt die neue.
   *
   * Alles in einem Zug und ohne Warten: Der Browser zeichnet erst danach.
   */
  function listeAngleichen(flaeche, soll, stehend) {
    const danach = new Map();
    let davor = null;   // der Knoten, hinter den der naechste gehoert
    for (const eintrag of soll) {
      let knoten = stehend && stehend.get(eintrag.schluessel);
      if (knoten && knoten.parentNode !== flaeche) knoten = null;   // inzwischen weggeraeumt
      if (knoten && eintrag.vorlage) knoten = angleichen(knoten, eintrag.vorlage);
      else if (!knoten) knoten = eintrag.vorlage;
      if (!knoten) continue;   // weder stehend noch gebaut: nichts zu zeigen

      const platz = davor ? davor.nextSibling : flaeche.firstChild;
      if (platz !== knoten) flaeche.insertBefore(knoten, platz);
      danach.set(eintrag.schluessel, knoten);
      davor = knoten;
    }
    // Was jetzt noch hinter dem letzten steht, gehoert nicht mehr dazu.
    let rest = davor ? davor.nextSibling : flaeche.firstChild;
    while (rest) {
      const naechster = rest.nextSibling;
      flaeche.removeChild(rest);
      rest = naechster;
    }
    return danach;
  }

  const api = { angleichen, listeAngleichen };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.AngleichenModul = api;
})(typeof window !== 'undefined' ? window : globalThis);
