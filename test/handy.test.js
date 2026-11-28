// Die Einrichtung am Handy.
//
// Gewuenscht am 2026-11-28: Die Seite, die das Panel ausliefert, soll am Handy genauso
// benutzbar sein wie am Schreibtisch -- einschliesslich des Karten-Editors, "solche Sachen
// nicht wegfallen lassen". Diese Tests halten fest, was dafuer gebaut wurde und was dabei NICHT
// passieren darf: dass der Schreibtisch sich aendert.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const WURZEL = path.join(__dirname, '..');
const lies = (...teile) => fs.readFileSync(path.join(WURZEL, ...teile), 'utf8');
const SETUP = path.join(WURZEL, 'renderer', 'setup');

test('Jede Einrichtungsseite sagt dem Handy, dass sie in seiner Breite gesetzt werden will', () => {
  // design-import.html fehlte die Angabe. Ein Handy setzt die Seite dann 980 px breit und
  // verkleinert sie -- man sah links oben ein Viertel und musste seitwaerts schieben.
  const seiten = fs.readdirSync(SETUP).filter(f => f.endsWith('.html'));
  assert.ok(seiten.length >= 9, 'Seiten nicht gefunden');
  for (const seite of seiten) {
    assert.match(lies('renderer', 'setup', seite), /<meta name="viewport" content="width=device-width/,
      `${seite} hat keine viewport-Angabe`);
  }
  assert.match(lies('renderer', 'live-handy.html'), /<meta name="viewport" content="width=device-width/);
});

test('Die Navigation klappt am Handy hinter EINEN Knopf -- und nur dort', () => {
  const css = lies('renderer', 'shared', 'nav.css');
  const js = lies('renderer', 'shared', 'nav.js');
  // Der Knopf kommt aus dem Skript und traegt den Namen der aktuellen Seite.
  assert.match(js, /className = 'hawall-nav-menue'/);
  assert.match(js, /aktiv \? aktiv\.textContent : 'Menü'/);
  assert.match(js, /classList\.add\('mit-menue'\)/);
  // Ausserhalb der Abfrage ist er unsichtbar: Am Schreibtisch bleibt die Leiste, wie sie war.
  assert.match(css, /\.hawall-nav-menue \{ display: none; \}/);
  const i = css.indexOf('@media (max-width: 760px), (max-height: 520px)');
  assert.ok(i > 0, 'die Abfrage fuer schmal ODER flach fehlt');
  const amHandy = css.slice(i);
  // Alles haengt an `mit-menue`: Laedt nav.js nicht, bleiben die Reiter sichtbar stehen.
  assert.match(amHandy, /\.hawall-nav\.mit-menue \.hawall-nav-links \{[^}]*display: none/);
  assert.match(amHandy, /\.hawall-nav\.mit-menue\.offen \.hawall-nav-links \{ display: flex; \}/);
  assert.doesNotMatch(amHandy, /\n  \.hawall-nav-links \{[^}]*display: none/,
    'ohne das Skript waeren die Reiter weg und die Seite eine Sackgasse');
});

test('Felder zoomen am Handy nicht: 16 px Schrift und daumengrosse Knoepfe', () => {
  const css = lies('renderer', 'setup', 'style.css');
  const i = css.indexOf('@media (max-width: 760px)');
  assert.ok(i > 0);
  const amHandy = css.slice(i);
  assert.match(amHandy, /font-size: 16px; min-height: 46px;/);
  assert.match(amHandy, /button \{ min-height: 46px;/);
  assert.match(amHandy, /\.row2 \{ flex-direction: column;/);
  // Vor der Abfrage steht nichts Neues, was den Schreibtisch aendert -- ausser dem E-Mail-Feld,
  // das bisher ungestaltet (weiss) war.
  assert.match(css.slice(0, i), /input\[type="email"\], select \{/);
});

test('Der Editor hat am Handy alles, was er am Schreibtisch hat', () => {
  const html = lies('renderer', 'setup', 'editor.html');
  const js = lies('renderer', 'setup', 'editor.js');
  assert.match(html, /<link rel="stylesheet" href="editor-handy\.css">/);
  // Was auf der Karte liegt (Griff, Groessenecke, Zahnrad, Kopieren, Kreuz, Typ), gibt es in
  // der Leiste noch einmal: verschieben, Breite/Hoehe, Einstellungen, Kopieren, Entfernen, Typ.
  for (const id of ['hlNeu', 'hlZu', 'hlEinstellen', 'hlKopie', 'hlWeg', 'hlTyp', 'hlBreite', 'hlHoehe']) {
    assert.match(html, new RegExp(`id="${id}"`), `${id} fehlt in der Leiste`);
    assert.match(js, new RegExp(`\\$\\('${id}'\\)`), `${id} ist nicht angeschlossen`);
  }
  assert.strictEqual((html.match(/data-zug="/g) || []).length, 4, 'vier Richtungen');
  assert.strictEqual((html.match(/data-mass="/g) || []).length, 4, 'Breite und Hoehe, je kleiner und groesser');
  assert.match(js, /openSettings\(gewaehlt\)/);
  assert.match(js, /duplicateCard\(gewaehlt\)/);
  assert.match(js, /changeType\(gewaehlt, /);
  assert.match(js, /removeEntity\(e\.entity_id\)/);
});

test('Am Handy wird die Arbeitsflaeche gross gesetzt und verkleinert, nicht klein gesetzt', () => {
  const js = lies('renderer', 'setup', 'editor.js');
  const css = lies('renderer', 'setup', 'editor-handy.css');
  const i = js.indexOf('function arbeitsflaecheAnpassen()');
  const f = js.slice(i, js.indexOf('\n}\n', i));
  // Die Hoehe der Flaeche ist 100vh -- nur dann stimmen die vh-Angaben der Karten.
  assert.match(f, /const lHoehe = vh100;/);
  assert.match(f, /rahmen\.style\.transform = 'scale\(' \+ massstab \+ '\)'/);
  assert.match(f, /--karten-rand/);
  // Zurueck am Schreibtisch bleibt nichts davon stehen.
  assert.match(f, /rahmen\.style\.transform = '';/);
  assert.match(f, /removeProperty\('--karten-rand'\)/);
  // 100vh wird gemessen, nicht aus innerHeight geraten (Adressleiste am Handy).
  assert.match(js, /height:100vh/);
  // Der Halter ist ohne `html.handy` unsichtbar.
  assert.match(css, /^#panelHalter \{ display: contents; \}/m);
  assert.match(css, /^\.handy-leiste, \.hilfe-handy \{ display: none; \}/m);
  // Ausser diesen beiden Zeilen gilt in der Datei nichts ohne `html.handy`.
  const regeln = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map(r => r.split('{')[0].trim())
    .filter(sel => sel && !sel.startsWith('@media'));
  const frei = regeln.filter(sel => !sel.includes('html.handy'));
  assert.deepStrictEqual(frei, ['#panelHalter', '.handy-leiste, .hilfe-handy'],
    'eine Regel ohne html.handy aendert den Editor am Schreibtisch');
});

test('Beim Ziehen wird die Zeilenhoehe gemessen -- nicht aus grid-auto-rows gelesen', () => {
  // Im Editor steht dort `1fr`; parseFloat machte daraus 1, eine Zeile war 1 px hoch, und die
  // Karte sprang senkrecht schon nach einem Fingerbreit um mehrere Zeilen.
  const js = lies('renderer', 'setup', 'editor.js');
  assert.doesNotMatch(js, /parseFloat\(cs\.gridAutoRows\)/);
  const i = js.indexOf('function rasterMasse()');
  assert.ok(i > 0);
  const f = js.slice(i, js.indexOf('\n}\n', i));
  assert.match(f, /rect\.height - rowGap \* \(MAX_ROWS - 1\)\) \/ MAX_ROWS/);
  // Der Massstab der verkleinerten Flaeche geht in die Abstaende ein.
  assert.match(f, /rect\.width \/ grid\.offsetWidth/);
  // Ein abgebrochener Finger laesst die Karte nicht im Zug haengen.
  assert.ok((js.match(/addEventListener\('pointercancel', onUp\)/g) || []).length >= 2);
});

test('Zwei Aufbauten laufen nacheinander -- sonst steht jede Karte doppelt da', () => {
  const js = lies('renderer', 'setup', 'editor.js');
  assert.match(js, /renderKette = renderKette\.catch\(\(\) => \{\}\)\.then\(renderJetzt\)/);
  // Und nicht mitten in einem Zug.
  assert.match(js, /if \(ziehtGerade\) return;/);
});

test('Die Dialoge des Editors rechnen mit --evh; ohne die Variable bleibt es bei vh', () => {
  const css = lies('renderer', 'shared', 'dashboard.css');
  const handy = lies('renderer', 'setup', 'editor-handy.css');
  assert.match(handy, /html\.handy \{ --evh: 11px;/);
  // Der Rueckfall ist IMMER 1vh -- auf der Wand und am Schreibtisch aendert sich nichts.
  const alle = css.match(/var\(--evh[^)]*\)/g) || [];
  assert.ok(alle.length > 40, 'die Dialoge sind nicht umgestellt');
  assert.ok(alle.every(v => v === 'var(--evh, 1vh)'), 'ein Rueckfall ist nicht 1vh');
  // max-height bleibt echtes vh: eine Grenze am Fenster, keine Schriftgroesse.
  assert.doesNotMatch(css, /max-height:[^;]*--evh/);
  // Der seitliche Kartenrand: ohne Variable 1.2vw wie bisher.
  assert.match(css, /padding: 1\.4vh var\(--karten-rand, 1\.2vw\);/);
});

test('Die Live-Ansicht leitet am Handy in den Rahmen um -- nie auf dem Panel', () => {
  const seite = lies('renderer', 'dashboard.html');
  const kopf = seite.slice(0, seite.indexOf('</head>'));
  assert.match(kopf, /location\.protocol === 'file:' \|\| window\.top !== window\) return;/,
    'auf dem Panel oder im Rahmen darf nicht umgeleitet werden');
  assert.match(kopf, /location\.replace\('\/live-handy' \+ location\.search\)/);
  const server = lies('server', 'setup-server.js');
  assert.match(server, /app\.get\('\/live-handy'/);
  const rahmen = lies('renderer', 'live-handy.html');
  assert.match(rahmen, /anzeige\.src = '\/live' \+ location\.search/);
  assert.match(rahmen, /panelGroesse/);
});

test('Am Schreibtisch misst die Flaeche den Kasten UM den Halter', () => {
  // Der Halter ist dort `display: contents` und hat clientWidth 0. Beim Einbau wurde zuerst
  // der Halter gemessen -- die Arbeitsflaeche war am Schreibtisch nur noch 300 px breit.
  const js = lies('renderer', 'setup', 'editor.js');
  assert.match(js, /const aussen = \(halter \|\| rahmen\)\.parentElement;/);
  assert.doesNotMatch(js, /rahmen\.parentElement \? rahmen\.parentElement\.clientWidth/);
});
