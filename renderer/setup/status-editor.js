// Einrichtung der Statusseite.
//
// Bis 1.0.56 gab es hier nichts einzustellen -- die Seite sucht ihre Dienste selbst, und das
// bleibt so. Gewuenscht am 2026-12-06: Bei 38 Diensten will man die unwichtigen weglassen,
// kryptische Namen ersetzen und entscheiden, was in einer Kachel steht.
//
// Die Liste der Dienste kommt aus DERSELBEN Funktion wie auf der Wand
// (DashboardRender.statusMonitore). Eine eigene Suche hier faende irgendwann andere Dienste
// als die Anzeige, und man blendete etwas aus, das dort gar nicht steht.

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const DASHBOARD_ID = params.get('dashboard');

let einst = DashboardRender.statusEinstellungen(null);
let monitore = [];          // alle gefundenen Dienste, mit den Namen aus Home Assistant
const esc = (t) => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

if (!DASHBOARD_ID) {
  document.querySelector('.wizard').innerHTML = '<p class="result err">Kein Dashboard angegeben.</p>';
} else {
  init();
}

async function init() {
  const dashRes = await fetch(`/api/dashboards/${encodeURIComponent(DASHBOARD_ID)}`).then(r => r.json()).catch(() => ({}));
  if (!dashRes.ok) {
    document.querySelector('.wizard').innerHTML = '<p class="result err">Dashboard nicht gefunden.</p>';
    return;
  }
  const dash = dashRes.dashboard;
  $('pageTitle').textContent = `Statusseite einrichten – ${dash.name}`;
  einst = DashboardRender.statusEinstellungen(dash.statusEinstellungen);

  const wahl = $('spalten');
  wahl.innerHTML = '<option value="0">Automatisch – passend zur Anzahl</option>'
    + Array.from({ length: DashboardRender.STATUS_SPALTEN_MAX }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  wahl.value = String(einst.spalten);
  $('antwortzeit').checked = einst.antwortzeit;
  $('verfuegbarkeit').checked = einst.verfuegbarkeit;
  $('sortierung').value = einst.sortierung;
  $('kacheln').value = einst.kacheln;
  $('einrichtenKnopf').checked = einst.einrichtenKnopf;

  // Die Dienste kommen aus Home Assistant. Klappt das nicht, bleiben die uebrigen
  // Einstellungen trotzdem bedienbar -- und was ausgeblendet war, bleibt ausgeblendet.
  try {
    const st = await fetch('/api/ha/states').then(r => r.json());
    if (st.ok) {
      const statesById = Object.fromEntries(st.states.map(s => [s.entity_id, s]));
      // `null` = alle, auch die ausgeblendeten, mit ihren Namen aus Home Assistant.
      monitore = DashboardRender.statusMonitore(statesById, null)
        .sort((a, b) => a.haName.localeCompare(b.haName, 'de'));
    }
  } catch (e) { /* Liste bleibt leer, siehe dienstListe() */ }
  dienstListe();
}

function dienstListe() {
  const el = $('dienste');
  const suche = $('dienstFilter').value.trim().toLowerCase();
  const sichtbar = monitore.filter(m => !einst.ausgeblendet.includes(m.entity_id)).length;
  $('dienstZahl').textContent = monitore.length ? `– ${sichtbar} von ${monitore.length} angezeigt` : '';
  if (!monitore.length) {
    el.innerHTML = '<div class="dienst-leer">Keine überwachten Dienste gefunden – oder Home Assistant '
      + 'ist gerade nicht erreichbar. Die Einstellungen oben lassen sich trotzdem speichern.</div>';
    return;
  }
  const treffer = monitore.filter(m => !suche
    || m.haName.toLowerCase().includes(suche)
    || (einst.namen[m.entity_id] || '').toLowerCase().includes(suche));
  if (!treffer.length) {
    el.innerHTML = '<div class="dienst-leer">Kein Dienst passt zur Suche.</div>';
    return;
  }
  el.innerHTML = treffer.map(m => {
    const an = !einst.ausgeblendet.includes(m.entity_id);
    return `
      <div class="dienst${an ? '' : ' aus'}" data-id="${esc(m.entity_id)}">
        <input type="checkbox" class="dienst-an" ${an ? 'checked' : ''} aria-label="${esc(m.haName)} anzeigen">
        <span class="dienst-punkt ${esc(m.zustand)}" title="${esc(m.zustand)}"></span>
        <span class="dienst-name" title="${esc(m.entity_id)}">${esc(m.haName)}</span>
        <input type="text" class="dienst-eigen" maxlength="60" placeholder="eigener Name" value="${esc(einst.namen[m.entity_id] || '')}">
      </div>`;
  }).join('');
}

// Ein Zuhoerer fuer die ganze Liste: Sie wird bei jeder Suche neu gebaut.
$('dienste').addEventListener('change', (e) => {
  const zeile = e.target.closest('.dienst');
  if (!zeile) return;
  const id = zeile.dataset.id;
  if (e.target.classList.contains('dienst-an')) {
    einst.ausgeblendet = einst.ausgeblendet.filter(x => x !== id);
    if (!e.target.checked) einst.ausgeblendet.push(id);
    zeile.classList.toggle('aus', !e.target.checked);
    dienstZahlNeu();
  }
});
$('dienste').addEventListener('input', (e) => {
  if (!e.target.classList.contains('dienst-eigen')) return;
  const id = e.target.closest('.dienst').dataset.id;
  const text = e.target.value.trim();
  if (text) einst.namen[id] = text; else delete einst.namen[id];
});

function dienstZahlNeu() {
  const sichtbar = monitore.filter(m => !einst.ausgeblendet.includes(m.entity_id)).length;
  $('dienstZahl').textContent = `– ${sichtbar} von ${monitore.length} angezeigt`;
}

$('dienstFilter').addEventListener('input', dienstListe);
$('alleAn').addEventListener('click', () => {
  // Nur die GEFUNDENEN wieder einblenden. Was gerade nicht in Home Assistant steht, bleibt in
  // der Sperrliste -- sonst taucht es beim naechsten Mal ungefragt wieder auf.
  const gefunden = new Set(monitore.map(m => m.entity_id));
  einst.ausgeblendet = einst.ausgeblendet.filter(id => !gefunden.has(id));
  dienstListe();
});
$('alleAus').addEventListener('click', () => {
  einst.ausgeblendet = Array.from(new Set([...einst.ausgeblendet, ...monitore.map(m => m.entity_id)]));
  dienstListe();
});

$('saveBtn').addEventListener('click', async () => {
  const ergebnis = $('result');
  ergebnis.textContent = 'Speichere …';
  ergebnis.className = 'result';
  const neu = DashboardRender.statusEinstellungen({
    ...einst,
    antwortzeit: $('antwortzeit').checked,
    verfuegbarkeit: $('verfuegbarkeit').checked,
    spalten: Number($('spalten').value),
    sortierung: $('sortierung').value,
    kacheln: $('kacheln').value,
    einrichtenKnopf: $('einrichtenKnopf').checked
  });
  try {
    const r = await fetch(`/api/dashboards/${encodeURIComponent(DASHBOARD_ID)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statusEinstellungen: neu })
    });
    const data = await r.json();
    if (!data.ok) throw new Error(data.error || 'unbekannter Fehler');
    einst = neu;
    ergebnis.textContent = 'Gespeichert – die Wand zeigt es in ein paar Sekunden.';
    ergebnis.className = 'result ok';
  } catch (e) {
    ergebnis.textContent = 'Fehler: ' + (e.message || e);
    ergebnis.className = 'result err';
  }
});
