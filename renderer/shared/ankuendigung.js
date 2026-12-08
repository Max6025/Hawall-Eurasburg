// Ankuendigungen: Stufen, Zuordnung der Textsensoren und die Entscheidung, was wann wo steht.
//
// WARUM STUFEN
//
// Bis 1.0.58 gab es EINE Textentitaet und EINEN Ablauf: Steht dort Text, fuellt er den
// Bildschirm -- auch ueber dem Bildschirmschoner -- und wandert dann in die untere Leiste.
// Fuer "Paket liegt vor der Tuer" ist das zu viel und fuer "Wasser im Keller" zu wenig.
// Gewuenscht am 2026-12-07: verschiedene Arten, jede mit eigenem Aussehen und eigenem Ablauf,
// und jeder Textsensor laesst sich einer Art zuordnen.
//
// DIE DREI STUFEN (so beschrieben am 2026-12-08, nachdem die erste Fassung danebenlag)
//
//   Stoerung     Sobald sie kommt: bildschirmfuellend, mit Warnton -- auf dem Dashboard UND ueber
//                dem Bildschirmschoner. Nach einer einstellbaren Zahl Sekunden wandert sie von
//                selbst in die Leiste unten und bleibt dort, bis der Sensor leer ist.
//   Warnung      Liegt der Bildschirmschoner, steht sie dort NUR unten als Zeile, ohne Ton.
//                Sobald jemand aufweckt, kommt sie gross -- und geht nach ihrer eigenen Zahl
//                Sekunden in die Leiste.
//   Information  Nie gross. Nur die Zeile unten -- auf dem Dashboard wie im Bildschirmschoner --,
//                dauerhaft, bis der Sensor leer ist.
//
// Die Sekunden von Stoerung und Warnung sind getrennt einstellbar (vollbildSekunden()).
//
// VORRANG: Es ist EIN Kasten, und in ihm steht immer die dringendste. Kommt zu einer
// Information eine Warnung, ueberdeckt die Warnung sie; eine Stoerung ueberdeckt beide. Ist der
// Sensor der dringenderen leer, steht die darunter wieder da.
//
// DER VERAENDERLICHE TEIL (seit 1.0.61): Was im Text zwischen [° und °] steht, darf sich aendern,
// OHNE dass daraus eine neue Meldung wird -- "Abholung in [°3°] Tagen" und spaeter
// "Abholung in [°2°] Tagen" sind DIESELBE Meldung: kein neues Vollbild, kein neuer Ton, nur die
// Zahl auf der Wand aendert sich. Die Klammern selbst werden nicht angezeigt. Siehe kennung().
//
// Die Ankuendigungen kommen AUSSCHLIESSLICH aus Home Assistant (Textsensoren). Die Wand
// schreibt keine -- sie zeigt nur.
//
// REINE FUNKTIONEN
//
// Hier steht keine Zeile, die den Bildschirm anfasst. Was erscheint, haengt an vier Dingen
// (welche Texte stehen in den Sensoren, welche wurden schon gross gezeigt, liegt der Schoner,
// was steht gerade gross da), und `plan()` rechnet daraus das Ergebnis. Deshalb laesst sich
// pruefen, dass eine Information den Schoner nicht stoert und eine Stoerung eine Information
// verdraengt -- ohne Wand und ohne Home Assistant.

(function (global) {
  'use strict';

  const STUFEN = {
    info: {
      rang: 1, name: 'Information',
      // gross: erscheint sie von selbst bildschirmfuellend? schoner: was passiert, solange der
      // Bildschirmschoner liegt ('nichts' | 'leiste' | 'vollbild').
      gross: false, schoner: 'leiste', ton: false,
      kurz: 'Nur die Zeile unten, nie bildschirmfüllend, ohne Ton – auch im Bildschirmschoner. Bleibt, bis der Text-Helfer leer ist.'
    },
    warnung: {
      rang: 2, name: 'Warnung',
      gross: true, schoner: 'leiste', ton: false,
      kurz: 'Im Bildschirmschoner nur unten als Zeile, ohne Ton. Beim Aufwecken einige Sekunden bildschirmfüllend, dann Zeile.'
    },
    stoerung: {
      rang: 3, name: 'Störung',
      gross: true, schoner: 'vollbild', ton: true,
      kurz: 'Sofort bildschirmfüllend mit Warnton, auch über dem Bildschirmschoner. Nach einigen Sekunden Zeile.'
    }
  };
  // Die mittlere Stufe hiess in 1.0.59 "wichtig". Wer sie so gespeichert hat, behaelt sie.
  const ALTE_NAMEN = { wichtig: 'warnung' };
  const REIHENFOLGE = ['info', 'warnung', 'stoerung'];

  // Je Stufe ein eigenes Zeichen -- an der FORM zu unterscheiden, nicht nur an der Farbe:
  // Kreis mit i, Ausrufezeichen im Kreis, Warndreieck.
  const SVG = (inhalt) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inhalt + '</svg>';
  const ZEICHEN = {
    info: SVG('<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><circle cx="12" cy="7.4" r="1.2" fill="currentColor" stroke="none"/>'),
    warnung: SVG('<circle cx="12" cy="12" r="9.5"/><path d="M12 6.6v6.4"/><circle cx="12" cy="16.8" r="1.2" fill="currentColor" stroke="none"/>'),
    stoerung: SVG('<path d="M12 3L1.8 20.5h20.4z"/><path d="M12 9.5v5"/><circle cx="12" cy="17.4" r="1.15" fill="currentColor" stroke="none"/>')
  };
  const HOECHSTENS = 12;

  // Der veraenderliche Teil: [°3°]. Auch das hochgestellte o (º) zaehlt -- auf einer
  // Handytastatur liegt es neben dem Gradzeichen und sieht genauso aus.
  const VERAENDERLICH = /\[[°º]([^\]\n]*?)[°º]\]/g;

  /** Der Text, wie er auf der Wand steht: der veraenderliche Teil ohne seine Klammern. */
  function anzeigeText(text) {
    return String(text == null ? '' : text).replace(VERAENDERLICH, '$1');
  }

  /**
   * Woran eine Meldung wiedererkannt wird: der Text, in dem jeder veraenderliche Teil durch
   * eine leere Klammer ersetzt ist. Zwei Texte mit derselben Kennung sind dieselbe Meldung.
   */
  function kennung(text) {
    return String(text == null ? '' : text).replace(VERAENDERLICH, '[°°]');
  }
  const KENNUNG = /^[a-z_]+\.[a-z0-9_]+$/;

  /**
   * Die Zuordnung "Textsensor -> Stufe" aus den Einstellungen, vollstaendig und geprueft.
   *
   * Uebernimmt die EINE Entitaet von vor 1.0.59 (`notifyEntity`) als Information: Das ist der
   * Ablauf, den sie bisher hatte, nur dass sie den Bildschirmschoner nicht mehr durchbricht.
   */
  function liste(config) {
    const c = config || {};
    const roh = Array.isArray(c.ankuendigungen) ? c.ankuendigungen
      : (c.notifyEntity ? [{ entity: c.notifyEntity, stufe: 'info', titel: c.notifyTitel }] : []);
    const raus = [];
    const gesehen = new Set();
    for (const e of roh) {
      if (!e || typeof e !== 'object') continue;
      const entity = String(e.entity || '').trim();
      // Jede Entitaet nur einmal: Zweimal zugeordnet waere sie zweimal auf der Wand.
      if (!KENNUNG.test(entity) || gesehen.has(entity)) continue;
      gesehen.add(entity);
      const gemeint = ALTE_NAMEN[e.stufe] || e.stufe;
      const stufe = STUFEN[gemeint] ? gemeint : 'info';
      const titel = String(e.titel == null ? '' : e.titel).trim().slice(0, 40);
      // Die alte Vorgabe-Ueberschrift "Ankuendigung" sagt nichts ueber die Stufe -- sie weicht
      // dem Namen der Stufe. Wer etwas Eigenes eingetragen hat, behaelt es.
      raus.push({ entity, stufe, titel: /^ank(ü|ue)ndigung$/i.test(titel) ? '' : titel });
      if (raus.length >= HOECHSTENS) break;
    }
    return raus;
  }

  /**
   * Welche Ankuendigungen gerade Text tragen -- die dringendste zuerst, bei gleicher Stufe die
   * juengste.
   *
   * `textVon` entscheidet, was als "nichts anzuzeigen" gilt (DashboardRender.ankuendigungsText):
   * `unknown`, `-`, `keine` und der Tippfehler `unknow` sind kein Text.
   */
  function aktive(eintraege, statesById, textVon) {
    const raus = [];
    for (const e of (eintraege || [])) {
      const s = (statesById || {})[e.entity];
      const roh = textVon(s ? s.state : '');
      if (!roh) continue;
      const text = anzeigeText(roh);
      const seit = s && s.last_changed ? Date.parse(s.last_changed) : NaN;
      raus.push({
        entity: e.entity, stufe: e.stufe, rang: STUFEN[e.stufe].rang,
        titel: e.titel || STUFEN[e.stufe].name, text, kennung: kennung(roh),
        seit: Number.isFinite(seit) ? seit : 0
      });
    }
    return ordnen(raus);
  }

  function ordnen(aktiv) {
    return aktiv.sort((a, b) => (b.rang - a.rang) || (b.seit - a.seit) || a.entity.localeCompare(b.entity));
  }

  /** Die Kennung einer aktiven Ankuendigung (ohne veraenderlichen Teil ist das ihr Text). */
  function kennungVon(a) {
    return a.kennung != null ? a.kennung : a.text;
  }

  /**
   * "Seit wann" bleibt stehen, wenn sich nur der veraenderliche Teil aendert: Home Assistant
   * meldet dann zwar eine neue Aenderungszeit, aber es ist dieselbe Meldung -- sie soll weder
   * "seit eben" behaupten noch sich in der Reihenfolge vordraengeln.
   *
   * `merk` ist { entity: { kennung, seit } } vom letzten Durchlauf. Zurueck: die Liste mit den
   * gemerkten Zeiten (neu geordnet) und der Merkzettel fuer das naechste Mal.
   */
  function seitBehalten(aktiv, merk) {
    const neu = {};
    const raus = (aktiv || []).map(a => {
      const m = (merk || {})[a.entity];
      const seit = (m && m.kennung === kennungVon(a) && m.seit > 0) ? m.seit : a.seit;
      neu[a.entity] = { kennung: kennungVon(a), seit };
      return Object.assign({}, a, { seit });
    });
    return { aktiv: ordnen(raus), merk: neu };
  }

  /**
   * Was jetzt auf der Wand steht.
   *
   *   aktiv         -- Ergebnis von aktive()
   *   gezeigt       -- { entity: text } fuer alles, was schon gross gezeigt (oder weggetippt) wurde
   *   verlangt      -- { entity: true } fuer alles, was jemand durch Antippen der Zeile gross
   *                    sehen will -- der einzige Weg, auf dem auch eine Information gross wird
   *   schonerLiegt  -- liegt der Bildschirmschoner?
   *   laeuft        -- die Entitaet, die gerade gross dasteht (oder null)
   *
   * Zurueck: { vollbild, leiste, weitere }
   *   vollbild  -- die Ankuendigung, die jetzt den Bildschirm fuellt, oder null
   *   leiste    -- die, die unten als Zeile steht, oder null (nie beides zugleich: es ist EIN Kasten)
   *   weitere   -- wie viele sichtbare es ausser der gezeigten noch gibt
   */
  function plan(d) {
    const aktiv = d.aktiv || [];
    const gezeigt = d.gezeigt || {};
    const verlangt = d.verlangt || {};
    const schoner = !!d.schonerLiegt;

    // Wer noch gross erscheinen muss. Von selbst nur Stufen, die ueberhaupt gross werden
    // (Stoerung, Warnung), und nur mit einem Text, der noch nicht gross dastand. Liegt der
    // Schoner, darf das allein die Stoerung -- die Warnung wartet dort als Zeile, bis jemand
    // aufweckt.
    const offen = aktiv.filter(a => verlangt[a.entity] || (
      STUFEN[a.stufe].gross && gezeigt[a.entity] !== kennungVon(a)
      && (!schoner || STUFEN[a.stufe].schoner === 'vollbild')));

    let vollbild = null;
    const laufend = d.laeuft ? offen.find(a => a.entity === d.laeuft) : null;
    if (laufend) {
      // Was gross dasteht, bleibt stehen -- ausser etwas DRINGENDERES kommt. Eine Stoerung
      // wartet nicht, bis die Warnung ausgelesen ist; die Warnung kommt danach wieder.
      vollbild = (offen[0].rang > laufend.rang) ? offen[0] : laufend;
    } else if (offen.length) {
      vollbild = offen[0];
    }

    // Was ueberhaupt zu sehen sein darf (keine Stufe ist derzeit im Schoner unsichtbar).
    const sichtbar = aktiv.filter(a => !schoner || STUFEN[a.stufe].schoner !== 'nichts');
    const leiste = vollbild ? null : (sichtbar[0] || null);
    const gezeigteDavon = vollbild || leiste;
    const weitere = gezeigteDavon ? sichtbar.filter(a => a.entity !== gezeigteDavon.entity).length : 0;
    return { vollbild, leiste, weitere };
  }

  /**
   * Wie lange eine Stufe gross bleibt, bevor sie von selbst in die Leiste wandert -- fuer
   * Stoerung und Warnung getrennt einstellbar. Mindestens drei Sekunden: Kuerzer liest das
   * niemand, und "0 = bleibt fuer immer gross" gibt es nicht mehr -- eine Ankuendigung, die den
   * Bildschirm nie wieder freigibt, war nicht gewuenscht.
   *
   * Wer vor 1.0.60 EINE Zahl eingestellt hatte (`notifySekunden`), behaelt sie fuer beide.
   */
  const SEKUNDEN_VORGABE = { stoerung: 30, warnung: 15 };
  function vollbildSekunden(stufe, config) {
    const c = config || {};
    const feld = stufe === 'stoerung' ? c.notifySekundenStoerung : c.notifySekundenWarnung;
    const alt = Number(c.notifySekunden);
    const vorgabe = alt > 0 ? alt : SEKUNDEN_VORGABE[stufe === 'stoerung' ? 'stoerung' : 'warnung'];
    const n = Math.round(Number(feld));
    return Math.max(3, Math.min(600, Number.isFinite(n) && n > 0 ? n : vorgabe));
  }

  /**
   * `gezeigt` aufraeumen: Was keinen Text mehr traegt, wird vergessen -- sonst erschiene
   * derselbe Wortlaut beim naechsten Mal nicht mehr gross ("Paket liegt vor der Tuer" gibt es
   * oefter als einmal).
   */
  function gezeigtAufraeumen(gezeigt, aktiv) {
    const da = new Set((aktiv || []).map(a => a.entity));
    const raus = {};
    for (const [entity, text] of Object.entries(gezeigt || {})) if (da.has(entity)) raus[entity] = text;
    return raus;
  }

  /**
   * Jemand hat die Wand aufgeweckt: Eine Warnung, die im Bildschirmschoner nur als Zeile stand,
   * soll jetzt gross erscheinen -- und zwar bei JEDEM Aufwecken, solange sie gilt ("sobald man
   * aufweckt, kommt die Warnung aufs Pop-up"). Dafuer wird vergessen, dass sie schon einmal
   * gross dastand. Die Stoerung bleibt gemerkt: Sie kam schon im Schoner gross und mit Ton.
   */
  function nachAufwecken(gezeigt, eintraege) {
    const raus = Object.assign({}, gezeigt || {});
    for (const e of (eintraege || [])) {
      const st = STUFEN[e.stufe];
      if (st && st.gross && st.schoner === 'leiste') delete raus[e.entity];
    }
    return raus;
  }

  /**
   * Wie der Text im Vollbild gesetzt wird: 'kurz' = mittig und so gross wie moeglich (ein Satz
   * als Plakat), 'lang' = linksbuendig (Absaetze, Listen, Ueberschriften liest man nicht mittig).
   */
  function form(text) {
    const t = String(text || '');
    const zeilen = t.split(/\r?\n/).filter(z => z.trim());
    if (zeilen.length > 3 || t.length > 160) return 'lang';
    if (zeilen.some(z => /^\s*([-*+]\s|\d+[.)]\s|#{1,6}\s)/.test(z))) return 'lang';
    return 'kurz';
  }

  /** Ob der Warnton jetzt gespielt wird -- eine Frage, damit sie an EINER Stelle beantwortet wird. */
  function tonFaellig(d) {
    if (!d || !d.ankuendigung || !STUFEN[d.ankuendigung.stufe].ton) return false;
    if (d.tonAn === false) return false;
    // Fuer dieselbe Meldung nur einmal: Wer die Zeile antippt, um nachzulesen, loest keinen
    // zweiten Alarm aus -- und ein Zaehler im veraenderlichen Teil auch nicht.
    if ((d.getoent || {})[d.ankuendigung.entity] === kennungVon(d.ankuendigung)) return false;
    // Nachts (Panel aus) nur, wenn es ausdruecklich so eingestellt ist.
    if (d.panelAus && !d.tonNachts) return false;
    return true;
  }

  const api = { STUFEN, REIHENFOLGE, ZEICHEN, HOECHSTENS, SEKUNDEN_VORGABE, liste, aktive, plan, vollbildSekunden,
    gezeigtAufraeumen, nachAufwecken, form, tonFaellig, anzeigeText, kennung, kennungVon, seitBehalten };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.AnkuendigungModul = api;
})(typeof window !== 'undefined' ? window : globalThis);
