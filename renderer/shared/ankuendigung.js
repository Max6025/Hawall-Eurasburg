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
// DIE DREI STUFEN
//
//   Information  still. Liegt der Bildschirmschoner, wartet sie -- sie erscheint erst, wenn
//                jemand die Wand das naechste Mal antippt. Dann gross, danach in der Leiste.
//   Wichtig      steht schon im Bildschirmschoner, unten als Zeile. Kein Ton. Gross wird sie
//                beim naechsten Antippen.
//   Stoerung     sofort gross, auch ueber dem Bildschirmschoner, mit Warnton.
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
      // Was passiert, solange der Bildschirmschoner liegt.
      schoner: 'wartet', ton: false,
      kurz: 'Still. Erscheint erst, wenn jemand die Wand antippt.'
    },
    wichtig: {
      rang: 2, name: 'Wichtig',
      schoner: 'leiste', ton: false,
      kurz: 'Steht schon im Bildschirmschoner unten als Zeile. Kein Ton.'
    },
    stoerung: {
      rang: 3, name: 'Störung',
      schoner: 'vollbild', ton: true,
      kurz: 'Sofort bildschirmfüllend, auch über dem Bildschirmschoner, mit Warnton.'
    }
  };
  const REIHENFOLGE = ['info', 'wichtig', 'stoerung'];

  // Je Stufe ein eigenes Zeichen -- an der FORM zu unterscheiden, nicht nur an der Farbe:
  // Kreis mit i, Ausrufezeichen im Kreis, Warndreieck.
  const SVG = (inhalt) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inhalt + '</svg>';
  const ZEICHEN = {
    info: SVG('<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><circle cx="12" cy="7.4" r="1.2" fill="currentColor" stroke="none"/>'),
    wichtig: SVG('<circle cx="12" cy="12" r="9.5"/><path d="M12 6.6v6.4"/><circle cx="12" cy="16.8" r="1.2" fill="currentColor" stroke="none"/>'),
    stoerung: SVG('<path d="M12 3L1.8 20.5h20.4z"/><path d="M12 9.5v5"/><circle cx="12" cy="17.4" r="1.15" fill="currentColor" stroke="none"/>')
  };
  const HOECHSTENS = 12;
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
      const stufe = STUFEN[e.stufe] ? e.stufe : 'info';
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
      const text = textVon(s ? s.state : '');
      if (!text) continue;
      const seit = s && s.last_changed ? Date.parse(s.last_changed) : NaN;
      raus.push({
        entity: e.entity, stufe: e.stufe, rang: STUFEN[e.stufe].rang,
        titel: e.titel || STUFEN[e.stufe].name, text,
        seit: Number.isFinite(seit) ? seit : 0
      });
    }
    raus.sort((a, b) => (b.rang - a.rang) || (b.seit - a.seit) || a.entity.localeCompare(b.entity));
    return raus;
  }

  /**
   * Was jetzt auf der Wand steht.
   *
   *   aktiv         -- Ergebnis von aktive()
   *   gezeigt       -- { entity: text } fuer alles, was schon gross gezeigt (oder weggetippt) wurde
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
    const schoner = !!d.schonerLiegt;

    // Wer noch gross erscheinen muss: alles, dessen Text noch nicht gezeigt wurde. Liegt der
    // Schoner, darf das nur die Stoerung -- alles andere wartet, bis jemand da ist.
    const offen = aktiv.filter(a => gezeigt[a.entity] !== a.text
      && (!schoner || STUFEN[a.stufe].schoner === 'vollbild'));

    let vollbild = null;
    const laufend = d.laeuft ? offen.find(a => a.entity === d.laeuft) : null;
    if (laufend) {
      // Was gross dasteht, bleibt stehen -- ausser etwas DRINGENDERES kommt. Eine Stoerung
      // wartet nicht, bis die Information ausgelesen ist; die Information kommt danach wieder.
      vollbild = (offen[0].rang > laufend.rang) ? offen[0] : laufend;
    } else if (offen.length) {
      vollbild = offen[0];
    }

    // Was ueberhaupt zu sehen sein darf: Im Schoner nichts Stilles.
    const sichtbar = aktiv.filter(a => !schoner || STUFEN[a.stufe].schoner !== 'wartet');
    const leiste = vollbild ? null : (sichtbar[0] || null);
    const gezeigteDavon = vollbild || leiste;
    const weitere = gezeigteDavon ? sichtbar.filter(a => a.entity !== gezeigteDavon.entity).length : 0;
    return { vollbild, leiste, weitere };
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
    // Fuer denselben Wortlaut nur einmal: Wer die Zeile antippt, um nachzulesen, loest keinen
    // zweiten Alarm aus.
    if ((d.getoent || {})[d.ankuendigung.entity] === d.ankuendigung.text) return false;
    // Nachts (Panel aus) nur, wenn es ausdruecklich so eingestellt ist.
    if (d.panelAus && !d.tonNachts) return false;
    return true;
  }

  const api = { STUFEN, REIHENFOLGE, ZEICHEN, HOECHSTENS, liste, aktive, plan, gezeigtAufraeumen, form, tonFaellig };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.AnkuendigungModul = api;
})(typeof window !== 'undefined' ? window : globalThis);
