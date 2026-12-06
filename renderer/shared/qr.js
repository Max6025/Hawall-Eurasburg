// QR-Code erzeugen -- ohne fremde Bibliothek.
//
// WARUM SELBST GESCHRIEBEN
//
// Gebraucht wird genau eines: eine Adresse von rund 70 Zeichen als QR-Code auf der Wand, damit
// man mit dem Handy auf die Einrichtungsseite kommt, ohne eine IP-Adresse abzutippen
// (gewuenscht am 2026-12-06). Dafuer eine Bibliothek aus dem Netz nachzuladen hiesse, dass die
// Wand ohne Internet keinen Code zeigt -- und ausgerechnet dann will man an die Einrichtung.
//
// WAS ES KANN
//
// Byte-Modus, Fehlerkorrektur M (15 %), Versionen 1 bis 10 -- das sind bis zu 213 Bytes, eine
// Adresse braucht ein Drittel davon. Mehr kann es absichtlich nicht; wer mehr hineinschreibt,
// bekommt `null` statt eines Codes, den kein Handy liest.
//
// Der Aufbau folgt ISO/IEC 18004; die Reihenfolge der Schritte ist die uebliche: Bitfolge,
// Reed-Solomon je Block, Verschraenken, Funktionsmuster, Daten im Zickzack, beste Maske.
// `test/qr.test.js` haelt Stichproben gegen bekannte Codes fest.

(function (global) {
  'use strict';

  // Je Version (Index = Version): [Fehlerkorrektur-Bytes je Block, Bloecke Gruppe 1,
  // Datenbytes je Block Gruppe 1, Bloecke Gruppe 2 (je ein Datenbyte mehr)]. Stufe M.
  const BLOECKE = [null,
    [10, 1, 16, 0], [16, 1, 28, 0], [26, 1, 44, 0], [18, 2, 32, 0], [24, 2, 43, 0],
    [16, 4, 27, 0], [18, 4, 31, 0], [22, 2, 38, 2], [22, 3, 36, 2], [26, 4, 43, 1]];
  // Mittelpunkte der Ausrichtungsmuster.
  const AUSRICHTUNG = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const MAX_VERSION = 10;

  function datenBytes(version) {
    const [, n1, d1, n2] = BLOECKE[version];
    return n1 * d1 + n2 * (d1 + 1);
  }
  // Wie viele Zeichen (Bytes) in eine Version passen: 4 Bit Modus, 8 oder 16 Bit Laenge.
  function fassung(version) {
    return Math.floor((datenBytes(version) * 8 - 4 - (version < 10 ? 8 : 16)) / 8);
  }

  // --- Rechnen im Koerper GF(256), Polynom 0x11D -------------------------------------------
  function mal(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xFF;
  }
  function rsTeiler(grad) {
    const r = new Array(grad).fill(0);
    r[grad - 1] = 1;
    let wurzel = 1;
    for (let i = 0; i < grad; i++) {
      for (let j = 0; j < grad; j++) {
        r[j] = mal(r[j], wurzel);
        if (j + 1 < grad) r[j] ^= r[j + 1];
      }
      wurzel = mal(wurzel, 2);
    }
    return r;
  }
  function rsRest(daten, teiler) {
    const r = new Array(teiler.length).fill(0);
    for (const b of daten) {
      const f = b ^ r.shift();
      r.push(0);
      for (let i = 0; i < r.length; i++) r[i] ^= mal(teiler[i], f);
    }
    return r;
  }

  /** Text als UTF-8-Bytes -- ohne TextEncoder, damit es auch im Test ohne Browser gleich laeuft. */
  function utf8(text) {
    const raus = [];
    for (const zeichen of String(text)) {
      const c = zeichen.codePointAt(0);
      if (c < 0x80) raus.push(c);
      else if (c < 0x800) raus.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) raus.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else raus.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return raus;
  }

  /** Die fertigen Codewoerter: Daten mit Fuellung, dazu die Fehlerkorrektur, verschraenkt. */
  function codewoerter(bytes, version) {
    const bits = [];
    const dazu = (wert, anzahl) => { for (let i = anzahl - 1; i >= 0; i--) bits.push((wert >>> i) & 1); };
    dazu(4, 4);                                   // Modus: Bytes
    dazu(bytes.length, version < 10 ? 8 : 16);
    for (const b of bytes) dazu(b, 8);
    const platz = datenBytes(version) * 8;
    dazu(0, Math.min(4, platz - bits.length));    // Abschluss
    while (bits.length % 8) bits.push(0);
    for (let f = 0xEC; bits.length < platz; f ^= 0xEC ^ 0x11) dazu(f, 8);

    const daten = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      daten.push(b);
    }

    const [ec, n1, d1, n2] = BLOECKE[version];
    const teiler = rsTeiler(ec);
    const bloecke = [];
    let pos = 0;
    for (let i = 0; i < n1 + n2; i++) {
      const laenge = d1 + (i < n1 ? 0 : 1);
      const d = daten.slice(pos, pos + laenge);
      pos += laenge;
      bloecke.push({ d, e: rsRest(d, teiler) });
    }
    const raus = [];
    for (let i = 0; i <= d1; i++) for (const b of bloecke) if (i < b.d.length) raus.push(b.d[i]);
    for (let i = 0; i < ec; i++) for (const b of bloecke) raus.push(b.e[i]);
    return raus;
  }

  const MASKEN = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x, y) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
    (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
  ];

  /** Strafpunkte einer fertigen Matrix -- je weniger, desto leichter liest ein Handy sie. */
  function strafe(m) {
    const n = m.length;
    let punkte = 0;
    const reihe = (hole) => {
      // Regel 1: fuenf und mehr gleiche Felder hintereinander.
      let lauf = 1;
      for (let i = 1; i <= n; i++) {
        if (i < n && hole(i) === hole(i - 1)) { lauf++; continue; }
        if (lauf >= 5) punkte += 3 + (lauf - 5);
        lauf = 1;
      }
      // Regel 3: was wie ein Suchmuster aussieht (1011101 mit vier hellen daneben).
      for (let i = 0; i + 11 <= n; i++) {
        const muster = (folge) => folge.every((v, k) => hole(i + k) === !!v);
        if (muster([1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0]) || muster([0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1])) punkte += 40;
      }
    };
    for (let y = 0; y < n; y++) reihe((x) => m[y][x]);
    for (let x = 0; x < n; x++) reihe((y) => m[y][x]);
    // Regel 2: Vierecke aus vier gleichen Feldern.
    for (let y = 0; y + 1 < n; y++) {
      for (let x = 0; x + 1 < n; x++) {
        const v = m[y][x];
        if (v === m[y][x + 1] && v === m[y + 1][x] && v === m[y + 1][x + 1]) punkte += 3;
      }
    }
    // Regel 4: Abweichung von der Haelfte dunkler Felder.
    let dunkel = 0;
    for (const zeile of m) for (const v of zeile) if (v) dunkel++;
    punkte += Math.floor(Math.abs(dunkel * 20 - n * n * 10) / (n * n)) * 10;
    return punkte;
  }

  /**
   * Der Code als Matrix aus true (dunkel) und false. `null`, wenn der Text nicht hineinpasst.
   */
  function matrix(text) {
    const bytes = utf8(text);
    let version = 1;
    while (version <= MAX_VERSION && bytes.length > fassung(version)) version++;
    if (version > MAX_VERSION || !bytes.length) return null;

    const n = 17 + 4 * version;
    const m = Array.from({ length: n }, () => new Array(n).fill(false));
    const fest = Array.from({ length: n }, () => new Array(n).fill(false));   // Funktionsmuster
    const setze = (x, y, dunkel) => { m[y][x] = !!dunkel; fest[y][x] = true; };

    // Taktlinien
    for (let i = 0; i < n; i++) { setze(6, i, i % 2 === 0); setze(i, 6, i % 2 === 0); }
    // Suchmuster mit hellem Rand
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const x = cx + dx, y = cy + dy;
          if (x < 0 || y < 0 || x >= n || y >= n) continue;
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          setze(x, y, d !== 2 && d !== 4);
        }
      }
    }
    // Ausrichtungsmuster -- nicht dort, wo ein Suchmuster liegt.
    const mitten = AUSRICHTUNG[version];
    for (const cy of mitten) {
      for (const cx of mitten) {
        const ecke = (cx === 6 && cy === 6) || (cx === 6 && cy === mitten[mitten.length - 1])
          || (cx === mitten[mitten.length - 1] && cy === 6);
        if (ecke) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) setze(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
    // Formatangabe: hier nur den Platz belegen, der Inhalt haengt an der Maske (unten).
    const format = (maske) => {
      let rest = maske;                              // Stufe M hat die Bits 00
      for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
      const bits = ((maske << 10) | rest) ^ 0x5412;
      const bit = (i) => ((bits >>> i) & 1) === 1;
      for (let i = 0; i <= 5; i++) setze(8, i, bit(i));
      setze(8, 7, bit(6)); setze(8, 8, bit(7)); setze(7, 8, bit(8));
      for (let i = 9; i < 15; i++) setze(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) setze(n - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) setze(8, n - 15 + i, bit(i));
      setze(8, n - 8, true);                         // das eine immer dunkle Feld
    };
    format(0);
    // Versionsangabe ab Version 7.
    if (version >= 7) {
      let rest = version;
      for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1F25);
      const bits = (version << 12) | rest;
      for (let i = 0; i < 18; i++) {
        const dunkel = ((bits >>> i) & 1) === 1;
        const a = n - 11 + (i % 3), b = Math.floor(i / 3);
        setze(a, b, dunkel); setze(b, a, dunkel);
      }
    }

    // Daten im Zickzack von unten rechts, je zwei Spalten, die Taktspalte wird uebersprungen.
    const woerter = codewoerter(bytes, version);
    let i = 0;
    for (let rechts = n - 1; rechts >= 1; rechts -= 2) {
      if (rechts === 6) rechts = 5;
      for (let v = 0; v < n; v++) {
        for (let j = 0; j < 2; j++) {
          const x = rechts - j;
          const aufwaerts = ((rechts + 1) & 2) === 0;
          const y = aufwaerts ? n - 1 - v : v;
          if (fest[y][x]) continue;
          if (i < woerter.length * 8) m[y][x] = ((woerter[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }

    // Die Maske mit den wenigsten Strafpunkten gewinnt.
    let beste = null;
    for (let maske = 0; maske < 8; maske++) {
      const versuch = m.map(zeile => zeile.slice());
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) if (!fest[y][x] && MASKEN[maske](x, y)) versuch[y][x] = !versuch[y][x];
      }
      // Die Formatangabe gehoert zur Maske -- sie wird in die Kopie geschrieben.
      const halten = m.map(zeile => zeile.slice());
      format(maske);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (fest[y][x]) versuch[y][x] = m[y][x];
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (fest[y][x]) m[y][x] = halten[y][x];
      const punkte = strafe(versuch);
      if (!beste || punkte < beste.punkte) beste = { punkte, matrix: versuch };
    }
    return beste.matrix;
  }

  /**
   * Der Code als SVG. Mit dem vorgeschriebenen hellen Rand von vier Feldern -- ohne ihn finden
   * manche Handys die Ecken nicht, vor allem auf einem bunten Hintergrund.
   */
  function svg(text, opts) {
    const m = matrix(text);
    if (!m) return '';
    const o = opts || {};
    const rand = o.rand === undefined ? 4 : o.rand;
    const n = m.length + rand * 2;
    let pfad = '';
    for (let y = 0; y < m.length; y++) {
      for (let x = 0; x < m.length; x++) {
        if (!m[y][x]) continue;
        let ende = x;
        while (ende + 1 < m.length && m[y][ende + 1]) ende++;
        pfad += `M${x + rand},${y + rand}h${ende - x + 1}v1h-${ende - x + 1}z`;
        x = ende;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR-Code">`
      + `<rect width="${n}" height="${n}" fill="${o.hell || '#fff'}"/><path d="${pfad}" fill="${o.dunkel || '#000'}"/></svg>`;
  }

  const api = { matrix, svg, fassung, MAX_VERSION };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.QrModul = api;
})(typeof window !== 'undefined' ? window : globalThis);
