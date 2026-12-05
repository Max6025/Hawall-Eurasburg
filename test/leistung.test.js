// Auslastung des Geraets: liegt es an der Anzeige oder an Windows?
//
// Anlass 2026-12-05: Nach einem ungefragten Windows-Update ruckelte alles, und von aussen war
// nichts zu erkennen -- jede Auskunft, die einen Prozess startet, lief in ihre Zeitgrenze.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { cpuAnteil, grafikInSoftware, appAnteil, appNachArt } = require('../control/leistung.js');
const { pruefungen } = require('../server/systemstatus.js');

const kern = (user, sys, idle) => ({ times: { user, nice: 0, sys, idle, irq: 0 } });
const zeile = (d) => pruefungen({ konfiguriert: true, ...d }).pruefungen.find(e => e.schluessel === 'auslastung');

test('cpuAnteil: Anteil der Arbeit zwischen zwei Abzuegen, ueber alle Kerne', () => {
  const vorher = [kern(100, 50, 850), kern(100, 50, 850)];
  // Kern 1 arbeitet die ganze Sekunde, Kern 2 gar nicht: zusammen die Haelfte.
  const nachher = [kern(900, 250, 850), kern(100, 50, 1850)];
  assert.strictEqual(cpuAnteil(vorher, nachher), 50);
  assert.strictEqual(cpuAnteil(vorher, vorher), null, 'ohne vergangene Zeit gibt es keinen Anteil');
  assert.strictEqual(cpuAnteil(vorher, [kern(1, 1, 1)]), null);
  assert.strictEqual(cpuAnteil(null, nachher), null);
});

test('grafikInSoftware: nur wenn Chromium das Zusammensetzen nicht der Grafikkarte gibt', () => {
  assert.strictEqual(grafikInSoftware({ gpu_compositing: 'enabled' }), false);
  assert.strictEqual(grafikInSoftware({ gpu_compositing: 'enabled_on' }), false);
  assert.strictEqual(grafikInSoftware({ gpu_compositing: 'disabled_software' }), true);
  assert.strictEqual(grafikInSoftware({ gpu_compositing: 'unavailable_off' }), true);
  assert.strictEqual(grafikInSoftware(null), null);
  assert.strictEqual(grafikInSoftware({}), null);
});

test('appAnteil und appNachArt zaehlen die Prozesse der App zusammen', () => {
  const m = [
    { type: 'Browser', cpu: { percentCPUUsage: 3.2 } },
    { type: 'GPU', cpu: { percentCPUUsage: 20.4 } },
    { type: 'Tab', cpu: { percentCPUUsage: 11 } },
    { type: 'Tab', cpu: { percentCPUUsage: 1.5 } },
    { type: 'Utility' }
  ];
  assert.strictEqual(appAnteil(m), 36);
  assert.deepStrictEqual(appNachArt(m), { Browser: 3.2, GPU: 20.4, Tab: 12.5, Utility: 0 });
  assert.strictEqual(appAnteil(undefined), null);
});

test('Statusseite: Windows beschaeftigt, Anzeige zu teuer, Grafik in Software -- drei Urteile', () => {
  // Ruhig: kein Wort dazu.
  assert.strictEqual(zeile({ auslastung: { cpuGesamt: 35, cpuAnzeige: 28, grafikSoftware: false } }).stufe, 'ok');
  // Voll, aber die Anzeige ist es nicht: Windows.
  const windows = zeile({ auslastung: { cpuGesamt: 97, cpuAnzeige: 22, grafikSoftware: false } });
  assert.strictEqual(windows.stufe, 'hinweis');
  assert.match(windows.erklaerung, /Windows selbst ist beschäftigt: 75 %/);
  // Voll, und es ist die Anzeige.
  const selbst = zeile({ auslastung: { cpuGesamt: 95, cpuAnzeige: 80, grafikSoftware: false } });
  assert.strictEqual(selbst.stufe, 'hinweis');
  assert.match(selbst.erklaerung, /durch die Anzeige selbst/);
  // Software-Grafik schlaegt alles andere.
  const soft = zeile({ auslastung: { cpuGesamt: 40, cpuAnzeige: 30, grafikSoftware: true } });
  assert.strictEqual(soft.stufe, 'fehler');
  assert.match(soft.wert, /Grafik in Software/);
  // Ohne Messung (anderes System, Fehler) gibt es die Zeile nicht -- und keinen Absturz.
  assert.strictEqual(zeile({}), undefined);
  assert.strictEqual(zeile({ auslastung: null }), undefined);
});

test('Die Messung startet keinen Prozess', () => {
  // Genau das war am 5.12. das Problem: Alles, was einen Prozess startet, antwortete nicht.
  // Zeilenenden angleichen: Der Baulauf unter Windows checkt mit CRLF aus, und die Suche nach
  // dem Funktionsende ('\n}\n') liefe sonst ins Leere -- dann stuende die ganze Datei im Ausschnitt.
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8').replace(/\r\n/g, '\n');
  const i = main.indexOf('async function leistungMessen()');
  assert.ok(i > 0);
  const f = main.slice(i, main.indexOf('\n}\n', i));
  assert.ok(f.length < 3000, 'das Funktionsende wurde nicht gefunden');
  assert.doesNotMatch(f, /exec\(|spawn\(|befehlAusfuehren/);
  assert.match(f, /app\.getAppMetrics\(\)/);
  assert.match(f, /os\.cpus\(\)/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server', 'setup-server.js'), 'utf8');
  assert.match(server, /app\.get\('\/api\/status\/leistung'/);
});
