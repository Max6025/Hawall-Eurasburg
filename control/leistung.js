// Wie ausgelastet ist das Geraet -- und liegt es an der Anzeige oder an Windows?
//
// WARUM
//
// Am 2026-12-05 hat Windows ungefragt ein Update eingespielt. Danach ruckelte alles, und von
// aussen war nichts zu erkennen: SSH nahm die Verbindung an und antwortete minutenlang nicht,
// jede Auskunft, die einen Prozess starten muss, lief in ihre Zeitgrenze. Nur der Webserver
// der App antwortete noch -- er startet nichts, er laeuft schon.
//
// Deshalb misst die App selbst, ohne einen einzigen Prozess zu starten: was der Prozessor
// insgesamt tut (os.cpus), was davon auf die Anzeige entfaellt (app.getAppMetrics) und ob
// Chromium noch mit der Grafikkarte zeichnet. Aus dem Verhaeltnis der ersten beiden folgt die
// eine Antwort, die man braucht: Ist die Anzeige zu teuer, oder ist Windows beschaeftigt?
//
// Reine Rechnung, keine Electron-Aufrufe -- die macht main.js und reicht die Zahlen herein.

'use strict';

/** Auslastung zwischen zwei Abzuegen von os.cpus(), in Prozent des ganzen Geraets. */
function cpuAnteil(vorher, nachher) {
  if (!Array.isArray(vorher) || !Array.isArray(nachher) || !vorher.length
    || vorher.length !== nachher.length) return null;
  let gesamt = 0;
  let leerlauf = 0;
  for (let i = 0; i < vorher.length; i++) {
    const a = vorher[i].times;
    const b = nachher[i].times;
    for (const art of Object.keys(b)) gesamt += b[art] - (a[art] || 0);
    leerlauf += b.idle - a.idle;
  }
  if (gesamt <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((1 - leerlauf / gesamt) * 100)));
}

/**
 * Zeichnet Chromium in Software? Dann rechnet der Prozessor jedes Bild selbst aus -- auf dem
 * Surface Go reicht das fuer keine einzige Animation. Nach einem Windows-Update passiert genau
 * das, wenn der Grafiktreiber getauscht wurde.
 */
function grafikInSoftware(merkmale) {
  if (!merkmale || typeof merkmale !== 'object') return null;
  const z = String(merkmale.gpu_compositing || '');
  if (!z) return null;
  return !z.startsWith('enabled');
}

/** Die Summe ueber die Prozesse der App. percentCPUUsage ist schon ein Anteil am ganzen Geraet. */
function appAnteil(metriken) {
  if (!Array.isArray(metriken)) return null;
  let summe = 0;
  for (const m of metriken) summe += (m && m.cpu && Number(m.cpu.percentCPUUsage)) || 0;
  return Math.max(0, Math.min(100, Math.round(summe)));
}

/** Je Prozessart (Browser, GPU, Tab ...) der Anteil -- fuer die Frage, WAS in der App rechnet. */
function appNachArt(metriken) {
  const arten = {};
  for (const m of (Array.isArray(metriken) ? metriken : [])) {
    const art = String((m && m.type) || 'unbekannt');
    arten[art] = (arten[art] || 0) + ((m.cpu && Number(m.cpu.percentCPUUsage)) || 0);
  }
  Object.keys(arten).forEach(k => { arten[k] = Math.round(arten[k] * 10) / 10; });
  return arten;
}

module.exports = { cpuAnteil, grafikInSoftware, appAnteil, appNachArt };
