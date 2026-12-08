const $ = id => document.getElementById(id);

async function load() {
  const [configRes, sunEntitiesRes, textEntitiesRes] = await Promise.all([
    fetch('/api/config').then(r => r.json()),
    fetch('/api/entities?domain=sun').then(r => r.json()),
    fetch('/api/entities?domain=input_text').then(r => r.json())
  ]);
  const sunSelect = $('sunEntity');
  if (sunEntitiesRes.ok) {
    sunEntitiesRes.entities.forEach(e => {
      const opt = document.createElement('option');
      opt.value = e.entity_id;
      opt.textContent = e.name;
      if (e.entity_id === configRes.sunEntity) opt.selected = true;
      sunSelect.appendChild(opt);
    });
  }
  ankuendigungenEinrichten(configRes, textEntitiesRes.ok ? textEntitiesRes.entities : []);
  $('notifySekundenStoerung').value = configRes.notifySekundenStoerung || 30;
  $('notifySekundenWarnung').value = configRes.notifySekundenWarnung || 15;
  $('notifyTon').checked = configRes.notifyTon !== false;
  $('notifyTonNachts').checked = !!configRes.notifyTonNachts;
  $('batteryThreshold').value = configRes.batteryThreshold || 20;
  $('batterySound').checked = configRes.batterySound !== false;
  $('batteryVolume').checked = configRes.batteryVolume !== false;
  $('nightEnabled').checked = !!configRes.nightModeEnabled;
  $('nightStart').value = configRes.nightStart || '23:00';
  $('nightEnd').value = configRes.nightEnd || '06:30';
  $('nightForceOn').checked = !!configRes.nightModeForceOn;
  $('systemWachhalten').checked = configRes.systemWachhalten !== false;
  $('debugModus').checked = !!configRes.debugModus;
  // Diese drei wurden gespeichert, aber nie GELADEN: Die Seite zeigte immer die Vorgabe, und
  // jedes Speichern -- auch wegen einer ganz anderen Einstellung -- setzte sie darauf zurueck.
  $('hintergrundBewegung').checked = configRes.hintergrundBewegung !== false;
  $('desktopHintergrund').checked = !!configRes.desktopHintergrund;
  if (configRes.rueckkehrSekunden !== undefined) $('rueckkehrSekunden').value = configRes.rueckkehrSekunden;
  $('anlassDesign').value = configRes.anlassDesign || 'auto';
  $('anlassTon').checked = configRes.anlassTon !== false;
  $('anlassLautstaerke').value = configRes.anlassLautstaerke === undefined ? 30 : configRes.anlassLautstaerke;
  $('anlassLautstaerkeWert').textContent = $('anlassLautstaerke').value + ' %';
  $('anlassLautstaerke').addEventListener('input', () => { $('anlassLautstaerkeWert').textContent = $('anlassLautstaerke').value + ' %'; });

  // Der Zugriffsschluessel kommt ausdruecklich NICHT zurueck (siehe /api/config) -- das Feld
  // bleibt leer und heisst "unveraendert". Ohne diesen Hinweis sieht es aus, als waere keiner
  // gesetzt, und beim naechsten Speichern traegt jemand ihn erneut ein.
  $('wartungsmelderUrl').value = configRes.wartungsmelderUrl || '';
  $('wartungsmelderSchluesselStand').textContent = configRes.wartungsmelderSchluesselGesetzt
    ? 'Ein Schlüssel ist gesetzt. Das Feld leer lassen behält ihn.'
    : 'Kein Schlüssel gesetzt. Ohne Schlüssel kann jeder im Netz beim Add-on Wartungen anlegen.';

  // Bildschirmschoner
  $('schonerEnabled').checked = configRes.schonerEnabled !== false;
  $('schonerMinuten').value = configRes.schonerMinuten === undefined ? 3 : configRes.schonerMinuten;
  $('schonerHelligkeit').value = configRes.schonerHelligkeit === undefined ? 40 : configRes.schonerHelligkeit;
  const art = configRes.schonerHintergrund === 'bild' ? 'bild' : 'wolken';
  const radio = document.querySelector(`input[name="schonerHintergrund"][value="${art}"]`);
  if (radio) radio.checked = true;
  schonerBildAnzeigen(configRes.schonerBildVersion || 0);
  hintergrundBereichAnzeigen();
  schonerDashboardsLaden(configRes.schonerDashboard || '');


}

// Verkleinert ein gewaehltes Bild im Browser, bevor es hochgeladen wird -- ein Handyfoto mit
// zwoelf Megapixeln hat auf einem Wandpanel nichts verloren und blaeht die Konfiguration auf.
function bildVerkleinern(datei, maxKante) {
  return new Promise((fertig, fehler) => {
    const leser = new FileReader();
    leser.onerror = () => fehler(new Error('Datei nicht lesbar'));
    leser.onload = () => {
      const bild = new Image();
      bild.onerror = () => fehler(new Error('Kein gültiges Bild'));
      bild.onload = () => {
        const faktor = Math.min(1, maxKante / Math.max(bild.width, bild.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bild.width * faktor);
        c.height = Math.round(bild.height * faktor);
        c.getContext('2d').drawImage(bild, 0, 0, c.width, c.height);
        fertig(c.toDataURL('image/jpeg', 0.85));
      };
      bild.src = leser.result;
    };
    leser.readAsDataURL(datei);
  });
}


// --- Das eigene Hintergrundbild des Schoners ---------------------------------------------------
//
// Es liegt auf dem GERAET, nicht in Home Assistant -- ueber dieselbe Route wie die Bilder der
// Foto-Karten, unter der Kennung "schoner". Es reist deshalb bei einem Dashboard-Export nicht
// mit; das ist gewollt, ein Export darf nichts enthalten, was nicht mitreist.

function hintergrundBereichAnzeigen() {
  const gewaehlt = document.querySelector('input[name="schonerHintergrund"]:checked');
  const bild = gewaehlt && gewaehlt.value === 'bild';
  $('schonerBildBereich').style.display = bild ? '' : 'none';
}

function schonerBildAnzeigen(version) {
  const bild = $('schonerBildVorschau');
  const weg = $('schonerBildWeg');
  if (version) {
    bild.src = `/api/photo-card/schoner/background?v=${version}`;
    bild.style.display = 'block';
    weg.style.display = 'inline-block';
  } else {
    bild.removeAttribute('src');
    bild.style.display = 'none';
    weg.style.display = 'none';
  }
}

document.querySelectorAll('input[name="schonerHintergrund"]').forEach(el =>
  el.addEventListener('change', hintergrundBereichAnzeigen));

$('schonerBildDatei').addEventListener('change', async () => {
  const datei = $('schonerBildDatei').files[0];
  if (!datei) return;
  const ergebnis = $('saveAllResult');
  ergebnis.className = 'result';
  ergebnis.textContent = 'Bild wird hochgeladen …';
  try {
    // Auf 1920 statt 1600: Dies ist eine vollflaechige Wand, kein Kartenausschnitt.
    const dataUrl = await bildVerkleinern(datei, 1920);
    const r = await fetch('/api/photo-card/schoner/background', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl })
    });
    const data = await r.json();
    if (!data.ok) throw new Error(data.error || 'Fehler beim Hochladen');
    schonerBildAnzeigen(Date.now());
    ergebnis.className = 'result ok';
    ergebnis.textContent = 'Bild hochgeladen. Nicht vergessen: unten speichern, damit es auch benutzt wird.';
  } catch (e) {
    ergebnis.className = 'result err';
    ergebnis.textContent = 'Fehler: ' + e.message;
  }
  $('schonerBildDatei').value = '';
});

$('schonerBildWeg').addEventListener('click', async () => {
  await fetch('/api/photo-card/schoner/background/remove', { method: 'POST' });
  schonerBildAnzeigen(0);
  $('saveAllResult').className = 'result';
  $('saveAllResult').textContent = 'Bild entfernt. Ohne Bild zeigt der Schoner wieder die Farbwolken.';
});

// --- Speichern -------------------------------------------------------------------------------
//
// Vorher hatte jeder der neun Abschnitte einen eigenen Speicherknopf. Wer zwei Bereiche
// anfasste und nur einen Knopf traf, verlor die andere Haelfte -- ohne dass irgendetwas
// darauf hinwies. Jetzt sammelt ein Knopf die ganze Seite ein und schickt sie in EINER
// Anfrage; entweder wird alles gespeichert oder nichts.

function alleFelder() {
  const zahl = (id, ersatz) => {
    const v = parseInt($(id).value, 10);
    return Number.isFinite(v) ? v : ersatz;
  };
  const felder = {
    hintergrundBewegung: $('hintergrundBewegung').checked,
    desktopHintergrund: $('desktopHintergrund').checked,
    anlassDesign: $('anlassDesign').value,
    anlassTon: $('anlassTon').checked,
    anlassLautstaerke: zahl('anlassLautstaerke', 30),
    rueckkehrSekunden: zahl('rueckkehrSekunden', 90),
    sunEntity: $('sunEntity').value,
    ankuendigungen: ankuendigungenLesen(),
    notifySekundenStoerung: zahl('notifySekundenStoerung', 30),
    notifySekundenWarnung: zahl('notifySekundenWarnung', 15),
    notifyTon: $('notifyTon').checked,
    notifyTonNachts: $('notifyTonNachts').checked,
    batteryThreshold: zahl('batteryThreshold', 20),
    batterySound: $('batterySound').checked,
    batteryVolume: $('batteryVolume').checked,

    nightModeEnabled: $('nightEnabled').checked,
    nightStart: $('nightStart').value || '23:00',
    nightEnd: $('nightEnd').value || '06:30',
    nightModeForceOn: $('nightForceOn').checked,
    systemWachhalten: $('systemWachhalten').checked,
    debugModus: $('debugModus').checked,
    wartungsmelderUrl: $('wartungsmelderUrl').value.trim(),

    schonerEnabled: $('schonerEnabled').checked,
    schonerMinuten: zahl('schonerMinuten', 3),
    schonerHelligkeit: zahl('schonerHelligkeit', 40),
    schonerDashboard: $('schonerDashboard').value,
    schonerHintergrund: (document.querySelector('input[name="schonerHintergrund"]:checked') || {}).value || 'wolken'
  };

  // Dasselbe beim Zugriffsschluessel des Wartungsmelders, aus demselben Grund: Ein leeres Feld
  // heisst "unveraendert". Wuerde es mitgeschickt, loeschte jedes Speichern der Seite den
  // Schluessel -- und aufgefallen waere das erst beim naechsten Update, wenn die Wartung
  // nicht ankommt.
  const wmSchluessel = $('wartungsmelderSchluessel').value;
  if (wmSchluessel) felder.wartungsmelderSchluessel = wmSchluessel;

  return felder;
}

async function speichereAlles() {
  const el = $('saveAllResult');
  const knopf = $('saveAllBtn');
  el.className = 'result';
  el.textContent = 'Speichere...';
  knopf.disabled = true;
  try {
    const r = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(alleFelder())
    });
    const data = await r.json();
    if (data.ok) {
      el.className = 'result ok';
      el.textContent = 'Gespeichert.';
    } else {
      el.className = 'result err';
      el.textContent = 'Fehler: ' + data.error;
    }
  } catch (e) {
    el.className = 'result err';
    el.textContent = 'Fehler: ' + (e.message || e);
  }
  knopf.disabled = false;
}

$('saveAllBtn').addEventListener('click', speichereAlles);

// Strg+S ist an dieser Stelle keine Spielerei: Die Seite ist lang, der Knopf steht unten,
// und wer oben beim Bildschirmschoner tippt, sieht ihn nicht.
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    speichereAlles();
  }
});

load();

// --- Warnton auf der Wand ausprobieren --------------------------------------------------------
//
// Der Ton kommt aus dem Panel, nicht aus diesem Browser. Bleibt es still, gibt es genau drei
// Gruende, und man kann sie von hier aus nicht auseinanderhalten -- deshalb sagt die Antwort,
// welcher es war: Es hoerte keine Anzeige zu, die Tonausgabe ist blockiert (dann steht der
// Tonkontext auf "suspended"), oder alles lief und das Geraet selbst ist stumm.
const tonTestBtn = document.getElementById('tonTestBtn');
if (tonTestBtn) {
  tonTestBtn.addEventListener('click', async () => {
    const ziel = document.getElementById('tonTestResult');
    tonTestBtn.disabled = true;
    ziel.className = 'result';
    ziel.textContent = 'Wird abgespielt \u2026';
    try {
      const start = await fetch('/api/anzeige/ton-test', { method: 'POST' }).then(r => r.json());
      if (!start.anzeigen) {
        ziel.className = 'result err';
        ziel.textContent = 'Keine Anzeige verbunden. L\u00e4uft das Wall Display gerade? '
          + 'Ist das Panel abgeschaltet, h\u00f6rt dort niemand zu \u2013 dann kommt auch kein Ton.';
        return;
      }
      // Kurz warten: Die Anzeige spielt und meldet danach zurueck.
      await new Promise(r => setTimeout(r, 1600));
      const d = await fetch('/api/geraet/ton-ergebnis').then(r => r.json());
      const e = d.ergebnis;
      if (!e || d.alterSekunden > 20) {
        ziel.className = 'result err';
        ziel.textContent = 'Die Anzeige hat nicht geantwortet. M\u00f6glicherweise l\u00e4uft dort noch eine '
          + '\u00e4ltere Version \u2013 dann hilft ein Update.';
      } else if (e.zustand === 'running') {
        ziel.className = 'result ok';
        ziel.textContent = 'Der Ton wurde abgespielt. H\u00f6rst du nichts, ist das Ger\u00e4t selbst stumm '
          + 'geschaltet oder die Lautst\u00e4rke steht auf null \u2013 das l\u00e4sst sich nur am Panel \u00e4ndern.';
      } else if (e.zustand === 'suspended') {
        ziel.className = 'result err';
        ziel.textContent = 'Die Tonausgabe ist blockiert (Tonkontext angehalten). Einmal das Panel '
          + 'ber\u00fchren und es erneut versuchen.';
      } else {
        ziel.className = 'result err';
        ziel.textContent = 'Ton nicht m\u00f6glich: ' + (e.fehler || e.zustand);
      }
    } catch (err) {
      ziel.className = 'result err';
      ziel.textContent = 'Fehler: ' + err.message;
    } finally {
      tonTestBtn.disabled = false;
    }
  });
}

// --- Die Unterdashboards fuer den Bildschirmschoner --------------------------------------------
//
// Der Schoner zeigt die Karten eines Unterdashboards. Ein zweiter Karten-Editor waere derselbe
// Editor noch einmal -- und der zweite waere der, den niemand pflegt.
async function schonerDashboardsLaden(gewaehlt) {
  const feld = document.getElementById('schonerDashboard');
  if (!feld) return;
  let liste = [];
  try {
    const d = await fetch('/api/dashboards').then(r => r.json());
    liste = (d && d.ok && d.dashboards) ? d.dashboards : [];
  } catch (e) { /* dann bleibt nur "nichts anzeigen" */ }
  feld.innerHTML = '<option value="">\u2013 nichts anzeigen \u2013</option>'
    + liste.map(x => '<option value="' + x.id + '">' + x.name + '</option>').join('');
  feld.value = gewaehlt || '';
  if (!liste.length) {
    feld.insertAdjacentHTML('beforeend',
      '<option value="" disabled>\u2013 noch kein Unterdashboard angelegt \u2013</option>');
  }
}


// --- Den Wartungsmelder ausprobieren ----------------------------------------------------------
//
// Geprueft wird vom PANEL aus, nicht von diesem Browser: Das Panel ist es, das spaeter meldet,
// und es steht woanders im Netz. Eine Pruefung von hier waere gruen, und beim naechsten Update
// kaeme die Wartung trotzdem nicht an.
//
// Das Add-on beantwortet den Selbsttest mit dem, was einzeln funktioniert hat -- Anmeldung,
// Wartungen lesen, Monitore lesen, Statusseiten lesen. "Hat nicht geklappt" laesst niemanden
// wissen, ob die Adresse falsch ist, der Schluessel nicht stimmt oder Uptime Kuma die
// Anmeldung ablehnt.
const wmPruefen = document.getElementById('wartungsmelderPruefen');
if (wmPruefen) {
  wmPruefen.addEventListener('click', async () => {
    const ziel = document.getElementById('wartungsmelderErgebnis');
    ziel.hidden = false;
    ziel.textContent = 'Wird gepr\u00fcft \u2026';
    wmPruefen.disabled = true;
    try {
      // Erst speichern: Wer die Adresse gerade eingetippt hat, will SIE pruefen und nicht die
      // vom letzten Mal. Ohne das prueft der Knopf etwas anderes, als auf dem Schirm steht.
      await speichereAlles();
      const d = await fetch('/api/wartungsmelder/pruefen').then(r => r.json());
      if (!d.ok) {
        ziel.textContent = 'Fehler: ' + (d.error || 'unbekannt');
        return;
      }
      const b = d.bericht || {};
      const zeilen = Object.entries(b.pruefungen || b).map(([k, v]) => `${k}: ${
        v === true ? 'ok' : (typeof v === 'object' ? JSON.stringify(v) : String(v))
      }`);
      ziel.textContent = zeilen.length ? zeilen.join('\n') : JSON.stringify(b, null, 1);
    } catch (e) {
      ziel.textContent = 'Fehler: ' + (e.message || e);
    } finally {
      wmPruefen.disabled = false;
    }
  });
}

// --- Weihnachtston ausprobieren -------------------------------------------------------------------
//
// Zwei Knoepfe, weil es zwei Fragen sind: "Wie klingt das?" beantwortet der Browser, in dem man
// gerade sitzt -- dieselbe Rechnung wie auf der Wand (AnlassModul.tonSpielen). "Kommt es auf
// der Wand an?" beantwortet nur die Wand; dort fliegt dazu der Schlitten einmal vorbei.
(function () {
  const ergebnis = (text, gut) => { $('anlassTonErgebnis').textContent = text; $('anlassTonErgebnis').className = 'result ' + (gut ? 'ok' : 'err'); };
  let kontext = null;
  let wandProbe = 'schlitten'; // der erste Druck zeigt den Weihnachtsmann
  $('anlassTonHier').addEventListener('click', () => {
    // Dieselben Aufnahmen wie auf der Wand: erst der Weihnachtsmann, dann der Schlitten.
    const spielen = (name) => new Promise((fertig) => {
      const a = new Audio('/shared/toene/' + name + '.mp3');
      a.volume = Math.max(0.05, Math.min(1, (parseInt($('anlassLautstaerke').value, 10) || 30) / 100));
      a.addEventListener('ended', () => fertig(true), { once: true });
      a.addEventListener('error', () => fertig(false), { once: true });
      const z = a.play(); if (z && z.catch) z.catch(() => fertig(false));
    });
    ergebnis('Erst der Weihnachtsmann, dann der Schlitten mit Geläut und Getrappel …', true);
    spielen('hohoho-1').then((ok1) => {
      // Der Schlitten: Geläut und Getrappel zugleich, und "Hüa, Rudolf!" kurz vor dem Knall.
      setTimeout(() => spielen('schlitten-2'), 800);
      return Promise.all([spielen('glocken'), spielen('rentier')]).then((ok) => {
        const gut = ok1 && ok.every(Boolean);
        ergebnis(gut ? 'So klingt es auf der Wand – dort wählt er nach Auftritt und Tag.'
          : 'Eine Aufnahme ließ sich hier nicht abspielen.', gut);
      });
    });
  });
  $('anlassTonWand').addEventListener('click', async () => {
    try {
      // Abwechselnd der Weihnachtsmann und der Schlitten -- so hoert man beides.
      wandProbe = wandProbe === 'figur' ? 'schlitten' : 'figur';
      const r = await fetch('/api/anzeige/anlass-ton', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auftritt: wandProbe })
      }).then(x => x.json());
      if (!r.ok) return ergebnis('Fehler: ' + (r.error || 'unbekannt'), false);
      ergebnis(r.anzeigen > 0
        ? (wandProbe === 'figur'
          ? 'Abgeschickt – auf der Wand taucht jetzt der Weihnachtsmann auf und sagt seinen Spruch. Noch einmal drücken für den Schlitten.'
          : 'Abgeschickt – auf der Wand fliegt jetzt der Schlitten vorbei, mit Geläut und Getrappel. Noch einmal drücken für den Weihnachtsmann.')
        : 'Es hört gerade keine Anzeige zu – läuft das Wall Display?', r.anzeigen > 0);
    } catch (e) {
      ergebnis('Nicht erreichbar: ' + String(e && e.message || e), false);
    }
  });
})();

// --- Ankuendigungen: Text-Helfer den Stufen zuordnen ---------------------------------------
//
// Seit 1.0.59 mehrere Text-Helfer, jeder mit einer Stufe (Stoerung, Warnung, Information).
// Die Stufen und ihre Beschreibung kommen aus shared/ankuendigung.js -- derselben Datei, nach
// der die Wand entscheidet. Eine zweite Aufzaehlung hier wuerde irgendwann etwas anderes
// versprechen, als dort passiert.
const STUFEN_FARBE = { info: '#7fb2ff', warnung: '#f6c85a', stoerung: '#ff7a66' };
let ankuendigungsHelfer = [];      // alle input_text aus Home Assistant: { entity_id, name, zustand }

function ankuendigungenEinrichten(config, helfer) {
  ankuendigungsHelfer = helfer || [];
  const A = window.AnkuendigungModul;
  const stufen = document.getElementById('notifyStufen');
  const liste = document.getElementById('notifyListe');
  if (!A || !stufen || !liste) return;

  // Die drei Stufen erklaeren -- und jede laesst sich auf der Wand ausprobieren.
  stufen.innerHTML = A.REIHENFOLGE.slice().reverse().map(k => `
    <div class="stufe" style="--sf:${STUFEN_FARBE[k]}">
      ${A.ZEICHEN[k]}
      <div class="stufe-text"><b>${A.STUFEN[k].name}</b><span>${A.STUFEN[k].kurz}</span></div>
      <button type="button" class="stufe-probe" data-stufe="${k}">Auf der Wand ausprobieren</button>
    </div>`).join('') + '<div class="result" id="notifyProbeErgebnis"></div>';
  stufen.querySelectorAll('.stufe-probe').forEach(b => b.addEventListener('click', async () => {
    const ziel = document.getElementById('notifyProbeErgebnis');
    ziel.className = 'result';
    ziel.textContent = 'Wird gezeigt …';
    try {
      const r = await fetch('/api/anzeige/ankuendigung-probe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stufe: b.dataset.stufe })
      }).then(x => x.json());
      if (!r.anzeigen) {
        ziel.className = 'result err';
        ziel.textContent = 'Keine Anzeige verbunden. Läuft das Wall Display gerade?';
      } else {
        ziel.className = 'result ok';
        ziel.textContent = b.dataset.stufe === 'info'
          ? 'Läuft 20 Sekunden lang als Zeile unten. Liegt der Bildschirmschoner, ist eine Information nicht zu sehen – erst nach dem Antippen der Wand.'
          : 'Läuft 20 Sekunden lang auf der Wand – eine Probe, sie landet nicht in Home Assistant.';
      }
    } catch (e) {
      ziel.className = 'result err';
      ziel.textContent = 'Fehler: ' + (e.message || e);
    }
  }));

  liste.innerHTML = '';
  const zugeordnet = A.liste(config);
  zugeordnet.forEach(e => liste.appendChild(ankuendigungsZeile(e)));
  ankuendigungenLeerHinweis();
  document.getElementById('notifyDazu').addEventListener('click', () => {
    // Die naechste noch nicht zugeordnete Entitaet vorschlagen -- eine Zeile, die mit der
    // schon vergebenen beginnt, sieht aus wie ein Fehler.
    const belegt = new Set(ankuendigungenLesen().map(x => x.entity));
    const frei = ankuendigungsHelfer.find(h => !belegt.has(h.entity_id));
    liste.appendChild(ankuendigungsZeile({ entity: frei ? frei.entity_id : '', stufe: 'info', titel: '' }));
    ankuendigungenLeerHinweis();
  });
}

function ankuendigungenLeerHinweis() {
  const liste = document.getElementById('notifyListe');
  const alt = liste.querySelector('.notify-leer');
  if (alt) alt.remove();
  if (!liste.querySelector('.notify-zeile')) {
    const p = document.createElement('div');
    p.className = 'notify-leer';
    p.textContent = ankuendigungsHelfer.length
      ? 'Noch kein Text-Helfer zugeordnet – auf der Wand erscheint nie eine Ankündigung.'
      : 'Home Assistant meldet keinen Text-Helfer (input_text). Dort unter Einstellungen → Geräte & Dienste → Helfer einen „Text“ anlegen.';
    liste.appendChild(p);
  }
}

function ankuendigungsZeile(e) {
  const A = window.AnkuendigungModul;
  const esc = (t) => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const zeile = document.createElement('div');
  zeile.className = 'notify-zeile';
  // Eine zugeordnete Entitaet, die Home Assistant gerade nicht meldet, bleibt in der Auswahl
  // stehen -- sonst verschwindet sie beim naechsten Speichern stillschweigend aus der Liste.
  const kennt = ankuendigungsHelfer.some(h => h.entity_id === e.entity);
  const optionen = ankuendigungsHelfer.map(h =>
    `<option value="${esc(h.entity_id)}"${h.entity_id === e.entity ? ' selected' : ''}>${esc(h.name)} — ${esc(h.entity_id)}</option>`).join('')
    + (e.entity && !kennt ? `<option value="${esc(e.entity)}" selected>${esc(e.entity)} (gerade nicht gemeldet)</option>` : '');
  zeile.innerHTML = `
    <div class="notify-felder">
      <select class="nz-entity" aria-label="Text-Helfer"><option value="">– Text-Helfer wählen –</option>${optionen}</select>
      <select class="nz-stufe" aria-label="Stufe">${A.REIHENFOLGE.map(k =>
        `<option value="${k}"${k === e.stufe ? ' selected' : ''}>${A.STUFEN[k].name}</option>`).join('')}</select>
      <input type="text" class="nz-titel" maxlength="40" placeholder="Überschrift (freiwillig)" value="${esc(e.titel || '')}">
      <button type="button" class="nz-weg" aria-label="Zuordnung entfernen">×</button>
    </div>
    <div class="nz-stand"></div>`;
  const stand = () => {
    const id = zeile.querySelector('.nz-entity').value;
    const stufe = zeile.querySelector('.nz-stufe').value;
    zeile.style.setProperty('--sf', STUFEN_FARBE[stufe]);
    const el = zeile.querySelector('.nz-stand');
    const h = ankuendigungsHelfer.find(x => x.entity_id === id);
    el.classList.remove('an');
    if (!id) { el.textContent = 'Kein Text-Helfer gewählt – diese Zeile wird nicht gespeichert.'; return; }
    if (!h) { el.textContent = 'Diese Entität meldet Home Assistant gerade nicht.'; return; }
    // Dieselbe Funktion wie auf der Wand entscheidet, was als leer gilt -- sonst sagt diese
    // Seite etwas anderes voraus, als dort passiert.
    const zeigt = window.DashboardRender ? DashboardRender.ankuendigungsText(h.zustand) : String(h.zustand || '').trim();
    el.innerHTML = `Steht gerade drin: <code>${h.zustand === '' ? '(leer)' : esc(h.zustand)}</code> – `
      + (zeigt ? '<strong>wird angezeigt</strong>.' : 'gilt als leer, es erscheint nichts.');
    el.classList.toggle('an', !!zeigt);
  };
  zeile.querySelector('.nz-entity').addEventListener('change', stand);
  zeile.querySelector('.nz-stufe').addEventListener('change', stand);
  zeile.querySelector('.nz-weg').addEventListener('click', () => { zeile.remove(); ankuendigungenLeerHinweis(); });
  stand();
  return zeile;
}

/** Was in den Zeilen steht -- geprueft durch dieselbe Funktion wie auf der Wand und im Server. */
function ankuendigungenLesen() {
  const roh = [...document.querySelectorAll('#notifyListe .notify-zeile')].map(z => ({
    entity: z.querySelector('.nz-entity').value,
    stufe: z.querySelector('.nz-stufe').value,
    titel: z.querySelector('.nz-titel').value
  }));
  return window.AnkuendigungModul ? AnkuendigungModul.liste({ ankuendigungen: roh }) : roh;
}

