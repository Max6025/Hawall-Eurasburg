const express = require('express');
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');
const austausch = require('./dashboard-austausch');
// Das Render-Modul kennt die Kartenarten. Es laesst sich in Node laden (dafuer wurde es
// seinerzeit vom Fenster geloest) -- so gibt es die Liste nur EINMAL, statt sie hier ein
// zweites Mal zu pflegen und beim naechsten neuen Kartentyp zu vergessen.
const dgram = require('dgram');
const Ankuendigung = require('../renderer/shared/ankuendigung.js');
const { CARD_TYPES, statusEinstellungen } = require('../renderer/shared/dashboard-render.js');
const { HaLive } = require('./ha-live');
const { TorBeobachter } = require('../control/torzeiten');
const { SCHWELLE_MINDESTENS } = require('../renderer/shared/akku.js');
const systemstatus = require('./systemstatus');
const { erzeugeTractive } = require('./tractive');

// Die Adresse der Gesundheitspruefung steht an EINER Stelle: Sie wird von der
// Von der Route selbst und von einem Test gebraucht, und zwei Zeichenketten laufen beim
// naechsten Umbenennen auseinander -- dann haengt die Pruefung ploetzlich hinter dem Code.
const GESUNDHEIT_PFAD = '/api/gesundheit';

// Domains, die keine sinnvollen Wall-Display-Karten sind (Helfer/System-Entitaeten)
// -- werden weder im Editor angeboten noch als Karten dargestellt.
const EXCLUDED_DOMAINS = new Set([
  'automation', 'zone', 'person', 'device_tracker', 'update',
  'persistent_notification', 'sun', 'tag', 'event',
  'group', 'conversation', 'stt', 'tts'
]);

function haFetch(haUrl, token, endpoint, options = {}) {
  const url = `${haUrl.replace(/\/$/, '')}${endpoint}`;
  return fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
}

// HA's Energie-Dashboard-Konfiguration (welche Entitaeten fuer Netz/Solar/Batterie
// hinterlegt sind) ist nur per WebSocket-Kommando abrufbar, es gibt dafuer keine
// REST-Route. Einmaliger Verbindungsaufbau + ein Kommando + Verbindung wieder zu.
function haWebsocketCommand(haUrl, token, message, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const wsUrl = haUrl.replace(/\/$/, '').replace(/^http/, 'ws') + '/api/websocket';
    let ws;
    try {
      ws = new WebSocket(wsUrl);
    } catch (err) {
      return reject(err);
    }
    const timer = setTimeout(() => {
      if (!settled) { settled = true; ws.terminate(); reject(new Error('Zeitüberschreitung bei WebSocket-Verbindung')); }
    }, timeoutMs);

    ws.on('message', (raw) => {
      let data;
      try { data = JSON.parse(raw.toString()); } catch (e) { return; }
      if (data.type === 'auth_required') {
        ws.send(JSON.stringify({ type: 'auth', access_token: token }));
      } else if (data.type === 'auth_invalid') {
        if (!settled) { settled = true; clearTimeout(timer); ws.close(); reject(new Error('Token ungültig (WebSocket-Auth)')); }
      } else if (data.type === 'auth_ok') {
        ws.send(JSON.stringify({ id: 1, ...message }));
      } else if (data.type === 'result' && data.id === 1) {
        if (!settled) {
          settled = true; clearTimeout(timer); ws.close();
          if (data.success) resolve(data.result);
          else reject(new Error((data.error && data.error.message) || 'HA-WebSocket-Fehler'));
        }
      }
    });
    ws.on('error', (err) => {
      if (!settled) { settled = true; clearTimeout(timer); reject(err); }
    });
  });
}

// --- KEIN Zugangsschutz -----------------------------------------------------------------------
//
// Bis 1.0.16 lag diese Oberflaeche hinter einem Zugangscode (Anmeldeseite, Sitzungs-Keks,
// Loopback-Ausnahme fuer das Panel selbst). Auf ausdrueckliche Anweisung vom 2026-09-23 ist er
// entfernt: "weg mit dem Zugangscode das ist ja eh nur ein Bastler Projekt".
//
// WAS DAMIT OFFEN IST -- damit es niemand spaeter fuer ein Versehen haelt: Jeder, der im
// gleichen Netz die Adresse kennt, kann die Dashboards aendern, die Anzeige bedienen und ueber
// den Home-Assistant-Proxy (/api/ha/service) beliebige Dienste schalten. Dazu gehoeren Licht,
// Heizung und das Hoftor. Der Zugang zu Home Assistant selbst bleibt geschuetzt: Das Token
// liegt nur auf dem Geraet und geht aus /api/config nie heraus (dort steht nur `hasToken`).
//
// Wer den Schutz zurueckholen will, baut ihn nicht hier wieder ein, sondern davor: Das Geraet
// haengt in einem Heimnetz, und die richtige Grenze ist das Netz, nicht dieser Express-Prozess.

function startServer({ port, store, onConfigSaved, getLocalIps, updater, controller, getPanelSize,
  sperrenBericht, gestartetAm, melder, sshLesen, geraetNeustarten, bildflussMessen,
  leistungMessen, anzeigeStand }) {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // --- Die Live-Ansicht ---------------------------------------------------------------------
  //
  // Dieselbe Anzeige wie auf der Wand, im Browser eines anderen Geraets -- und bedienbar.
  //
  // Bewusst KEINE Bildschirmuebertragung: Das waere ein Videostrom, der dauernd Rechenzeit
  // kostet, auf einem Surface Go Akku frisst und trotzdem unscharf aussieht. Stattdessen
  // laeuft dieselbe Seite noch einmal -- sie holt ihre Daten ohnehin ueber diesen Server, und
  // ein Tastendruck geht denselben Weg wie auf dem Panel.
  //
  // Sie ist OFFEN wie alles hier, seit der Zugangscode entfernt wurde -- und wer die Anzeige
  // bedienen kann, kann Licht, Tore und die Alarmanlage schalten. Siehe den Block oben.
  //
  // Ohne abschliessenden Schraegstrich, damit `shared/...` in der Seite auf `/shared/...`
  // zeigt. Mit Schraegstrich waere die Grundlage `/live/` und jede Datei ein Fehlschlag.
  app.get('/live', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'renderer', 'dashboard.html'));
  });
  app.get('/live/', (req, res) => res.redirect('/live'));
  // Am Handy: dieselbe Anzeige in einem Rahmen in Panelgroesse, als Ganzes verkleinert.
  // dashboard.html leitet selbst hierher um, sobald ihr Fenster schmal oder flach ist.
  app.get('/live-handy', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'renderer', 'live-handy.html'));
  });

  app.use('/setup', express.static(path.join(__dirname, '..', 'renderer', 'setup')));
  app.use('/shared', express.static(path.join(__dirname, '..', 'renderer', 'shared')));

  /**
   * Unter welcher Adresse dieses Panel von einem anderen Geraet aus zu erreichen ist.
   *
   * Die Liste aus getLocalIps() genuegt dafuer nicht: Auf dem Surface steht ein virtueller
   * Adapter (192.168.56.1) VOR dem WLAN, und ein QR-Code mit dieser Adresse fuehrt nirgendwohin.
   * Gefragt wird deshalb das Betriebssystem selbst: Ein UDP-Sockel, der auf Home Assistant
   * "verbunden" wird, bekommt genau die eigene Adresse zugewiesen, ueber die es dorthin geht --
   * gesendet wird dabei nichts.
   */
  app.get('/api/adresse', (req, res) => {
    const fertig = (ip) => res.json({ ok: !!ip, basis: ip ? `http://${ip}:${port}` : '', ips: getLocalIps(), port });
    let ziel = '';
    try { ziel = new URL(String(store.get('haUrl') || '')).hostname; } catch (e) { /* nicht eingerichtet */ }
    if (!ziel) return fertig('');
    const sockel = dgram.createSocket('udp4');
    let erledigt = false;
    const ende = (ip) => {
      if (erledigt) return;
      erledigt = true;
      try { sockel.close(); } catch (e) { /* schon zu */ }
      fertig(ip);
    };
    sockel.on('error', () => ende(''));
    const warten = setTimeout(() => ende(''), 2000);
    if (warten.unref) warten.unref();
    try {
      sockel.connect(9, ziel, () => {
        let ip = '';
        try { ip = sockel.address().address; } catch (e) { /* dann eben keine */ }
        ende(/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip !== '0.0.0.0' ? ip : '');
      });
    } catch (e) { ende(''); }
  });

  app.get('/api/status', (req, res) => {
    res.json({
      configured: !!(store.get('haUrl') && store.get('token')),
      ips: getLocalIps(),
      port
    });
  });

  app.post('/api/test-connection', async (req, res) => {
    const { haUrl, token } = req.body || {};
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'haUrl und token erforderlich' });
    try {
      const r = await haFetch(haUrl, token, '/api/');
      if (!r.ok) return res.status(200).json({ ok: false, error: `HA antwortete mit Status ${r.status}` });
      res.json({ ok: true });
    } catch (err) {
      res.json({ ok: false, error: String(err.message || err) });
    }
  });

  // Entitaeten-Liste anhand der bereits gespeicherten Zugangsdaten (fuer die
  // separate Entitaeten-Auswahl, die jederzeit NACH der Ersteinrichtung aufgerufen wird).
  // Optionaler ?domain=-Parameter liefert gezielt eine sonst ausgeschlossene Domain
  // (z.B. "sun" fuer die Tag/Nacht-Theme-Auswahl), ohne sie generell freizugeben.
  // Die Arten eines Unterdashboards. Als Liste und nicht als Kette von Vergleichen: Eine
  // vierte Art kommt sonst an jeder Stelle einzeln dazu, und die vergessene Stelle macht
  // stillschweigend ein Kartendashboard daraus.
  const DASHBOARD_ARTEN = ['cards', 'tracker', 'status'];

  app.get('/api/entities', async (req, res) => {
    const haUrl = store.get('haUrl');
    const token = store.get('token');
    const domainFilter = req.query.domain;
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'Erst Verbindung einrichten (Schritt 1)' });
    try {
      const r = await haFetch(haUrl, token, '/api/states');
      if (!r.ok) return res.status(200).json({ ok: false, error: `HA antwortete mit Status ${r.status}` });
      const states = await r.json();
      const entities = states
        .filter(s => {
          const d = s.entity_id.split('.')[0];
          return domainFilter ? d === domainFilter : !EXCLUDED_DOMAINS.has(d);
        })
        .map(s => ({
          entity_id: s.entity_id,
          name: s.attributes.friendly_name || s.entity_id,
          domain: s.entity_id.split('.')[0],
          // Damit die Einstellungsseite zeigen kann, was eine Entitaet GERADE meldet -- wer
          // eine Entitaet auswaehlt, sieht sonst nur eine Kennung und muss raten.
          zustand: s.state,
          // Einheit und Geraeteklasse reisen mit, damit der Editor die RICHTIGE Art Sensor
          // finden kann. Die Energiekarte braucht Leistung (W); ohne diese beiden Felder liess
          // sich das nicht unterscheiden, und der Vorschlag-Knopf trug kWh-Zaehler ein.
          einheit: (s.attributes && s.attributes.unit_of_measurement) || '',
          klasse: (s.attributes && s.attributes.device_class) || ''
        }));
      res.json({ ok: true, entities });
    } catch (err) {
      res.json({ ok: false, error: String(err.message || err) });
    }
  });

  // --- Akkustand des Panels -------------------------------------------------------------------
  //
  // Die Einrichtungsseite laeuft auf einem ANDEREN Geraet: Sie kann den Akku des Panels nicht
  // selbst auslesen -- navigator.getBattery() beantwortet immer nur die Frage nach dem Geraet,
  // auf dem der Browser gerade steht. Die Anzeige meldet ihn deshalb hierher.
  //
  // Bewusst nur im Speicher, nicht im Store: Ein Akkustand von gestern ist keine Information,
  // sondern eine Falle. Nach einem Neustart ist er weg, und die Leiste sagt ehrlich "unbekannt",
  // bis sich das Panel das naechste Mal meldet.
  let geraetAkku = null;
  const akkuHoerer = new Set();

  const akkuStand = () => (geraetAkku
    ? { akku: { prozent: geraetAkku.prozent, laedt: geraetAkku.laedt }, alterSekunden: Math.round((Date.now() - geraetAkku.zeit) / 1000) }
    : { akku: null });

  app.post('/api/geraet/akku', (req, res) => {
    const { prozent, laedt } = req.body || {};
    const p = Number(prozent);
    if (!Number.isFinite(p) || p < 0 || p > 100) {
      return res.status(400).json({ ok: false, error: 'prozent muss zwischen 0 und 100 liegen' });
    }
    const vorher = geraetAkku;
    geraetAkku = { prozent: Math.round(p), laedt: !!laedt, zeit: Date.now() };
    // Nur bei echter Aenderung weitersagen. Die Anzeige meldet sich auch alle fuenf Minuten
    // unveraendert als Lebenszeichen -- daraus ein Ereignis zu machen waere Laerm ohne Inhalt.
    if (!vorher || vorher.prozent !== geraetAkku.prozent || vorher.laedt !== geraetAkku.laedt) {
      const zeile = 'data: ' + JSON.stringify(akkuStand()) + '\n\n';
      for (const h of akkuHoerer) {
        try { h.write(zeile); } catch (e) { akkuHoerer.delete(h); }
      }
    }
    res.json({ ok: true });
  });

  // Der Akkustand als Ereignisstrom: Wer die Einrichtungsseite offen hat, soll ein
  // angestecktes Netzteil sehen, ohne die Seite neu zu laden. Derselbe Weg wie bei den
  // Zustaenden aus Home Assistant (siehe /api/ha/live) -- Server-Sent Events, eine Richtung,
  // und der Browser verbindet sich nach einem Abbruch von selbst wieder.
  app.get('/api/geraet/akku/live', (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();
    res.write('data: ' + JSON.stringify(akkuStand()) + '\n\n');
    akkuHoerer.add(res);
    req.on('close', () => akkuHoerer.delete(res));
  });

  // Das Alter gehoert zur Antwort: Laeuft die Anzeige nicht mehr, steht sonst ein Stand von
  // vor drei Tagen in der Leiste und sieht aus wie die Gegenwart.
  app.get('/api/geraet/akku', (req, res) => {
    res.json(Object.assign({ ok: true }, akkuStand()));
  });

  // --- Befehle an die Anzeige ------------------------------------------------------------------
  //
  // Bisher lief alles in eine Richtung: Die Einrichtungsseite schrieb in die Konfiguration, die
  // Anzeige las sie beim naechsten Start. Fuer "Ton testen" reicht das nicht -- man will ihn
  // JETZT hoeren, auf der Wand, waehrend man danebensteht.
  //
  // Derselbe Weg wie bei den Zustaenden aus Home Assistant: Server-Sent Events, eine Richtung,
  // und die Anzeige verbindet sich nach einem Abbruch von selbst wieder.
  const anzeigeHoerer = new Set();
  let tonErgebnis = null;

  app.get('/api/anzeige/befehle', (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();
    res.write(': verbunden\n\n');
    anzeigeHoerer.add(res);
    req.on('close', () => anzeigeHoerer.delete(res));
  });

  app.post('/api/anzeige/ton-test', (req, res) => {
    // Das Ergebnis von vorhin verwerfen, sonst haelt man die alte Antwort fuer die neue.
    tonErgebnis = null;
    const zeile = 'data: ' + JSON.stringify({ befehl: 'ton' }) + '\n\n';
    for (const h of anzeigeHoerer) {
      try { h.write(zeile); } catch (e) { anzeigeHoerer.delete(h); }
    }
    // Wie viele Anzeigen zuhoeren, ist die halbe Antwort: Kommt kein Ton und hoerte niemand zu,
    // liegt es nicht am Ton.
    res.json({ ok: true, anzeigen: anzeigeHoerer.size });
  });

  // Eine Probe-Ankuendigung: zeigt 20 Sekunden lang, wie eine Stufe auf dieser Wand aussieht
  // und klingt. Sie geht NUR an die Anzeige -- nichts davon landet in Home Assistant, und
  // verschicken laesst sich auf diesem Weg nichts: Den Text legt die Anzeige selbst fest.
  app.post('/api/anzeige/ankuendigung-probe', (req, res) => {
    const stufe = Ankuendigung.STUFEN[req.body && req.body.stufe] ? req.body.stufe : 'info';
    const zeile = 'data: ' + JSON.stringify({ befehl: 'ankuendigung-probe', stufe }) + '\n\n';
    for (const h of anzeigeHoerer) {
      try { h.write(zeile); } catch (e) { anzeigeHoerer.delete(h); }
    }
    res.json({ ok: true, stufe, anzeigen: anzeigeHoerer.size });
  });

  // Die Anzeige auf ein Dashboard schalten oder ihre Dashboard-Auswahl oeffnen (die Liste, die
  // sonst ein Tipp auf die Uhr aufklappt). Geht nur an die Anzeige und aendert nichts an der
  // Einrichtung. Die Kennung wird gegen die gespeicherten Dashboards geprueft -- an die Anzeige
  // geht nur, was es gibt.
  app.post('/api/anzeige/dashboard', (req, res) => {
    const b = req.body || {};
    const bekannt = ['main', ...((store.get('dashboards') || []).map(d => d.id))];
    const auswahl = b.auswahl === true;
    if (!auswahl && !bekannt.includes(b.id)) return res.status(400).json({ ok: false, error: 'Dashboard nicht gefunden' });
    const zeile = 'data: ' + JSON.stringify(auswahl ? { befehl: 'dashboard', auswahl: true } : { befehl: 'dashboard', id: b.id }) + '\n\n';
    for (const h of anzeigeHoerer) {
      try { h.write(zeile); } catch (e) { anzeigeHoerer.delete(h); }
    }
    res.json({ ok: true, anzeigen: anzeigeHoerer.size });
  });

  // Derselbe Weg fuer den Weihnachtston: Der Schlitten fliegt einmal vorbei, mit Schellen.
  app.post('/api/anzeige/anlass-ton', (req, res) => {
    // Welcher Auftritt -- nur die, die einen Klang haben; alles andere wird zur Figur.
    const gewuenscht = String((req.body || {}).auftritt || '');
    const auftritt = ['figur', 'schlitten', 'rudolf'].includes(gewuenscht) ? gewuenscht : 'figur';
    const zeile = 'data: ' + JSON.stringify({ befehl: 'anlass-ton', auftritt }) + '\n\n';
    for (const h of anzeigeHoerer) {
      try { h.write(zeile); } catch (e) { anzeigeHoerer.delete(h); }
    }
    res.json({ ok: true, anzeigen: anzeigeHoerer.size });
  });

  // --- Bildrate nachmessen ---------------------------------------------------------------------
  //
  // "Fluessig" ist eine Zahl, und die laesst sich nur am Geraet lesen. Auf Befehl zaehlt die
  // Anzeige ein paar Sekunden lang ihre Bilder und meldet: wie viele pro Sekunde, die laengste
  // Luecke, wie viele Bilder ausgefallen sind. Derselbe Weg wie beim Ton-Test.
  let bildrateErgebnis = null;
  app.post('/api/anzeige/bildrate', (req, res) => {
    bildrateErgebnis = null;
    const sekunden = Math.max(2, Math.min(30, parseInt((req.body || {}).sekunden, 10) || 8));
    const zeile = 'data: ' + JSON.stringify({ befehl: 'bildrate', sekunden }) + '\n\n';
    for (const h of anzeigeHoerer) {
      try { h.write(zeile); } catch (e) { anzeigeHoerer.delete(h); }
    }
    res.json({ ok: true, anzeigen: anzeigeHoerer.size, sekunden });
  });
  app.post('/api/geraet/bildrate', (req, res) => {
    const b = req.body || {};
    const zahl = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
    // Nur Zahlen und ein Wahrheitswert -- was von der Anzeige kommt, wird nicht ungeprueft
    // durchgereicht.
    bildrateErgebnis = {
      bilderProSekunde: zahl(b.bilderProSekunde), laengsteLueckeMs: zahl(b.laengsteLueckeMs),
      ausgefallen: zahl(b.ausgefallen), sekunden: zahl(b.sekunden), schonerLiegt: !!b.schonerLiegt,
      bewegungen: zahl(b.bewegungen), gemessen: new Date().toISOString()
    };
    res.json({ ok: true });
  });
  app.get('/api/geraet/bildrate', (req, res) => res.json({ ok: true, ergebnis: bildrateErgebnis }));
  // Aus der Ferne pruefen, ob Hinlegen und Aufwecken sauber laufen: Die Anzeige meldet ihren
  // Zustand -- auf Wunsch weckt sie sich vorher selbst, so wie ein Tipp es taete. Anlass: Seit
  // 1.0.43 ruht das Dashboard unter dem Schoner (content-visibility), und ein Dashboard, das
  // nach dem Antippen leer bliebe, saehe man nur, wenn man davorsteht.
  let pruefErgebnis = null;
  app.post('/api/anzeige/zustand-pruefen', (req, res) => {
    pruefErgebnis = null;
    const zeile = 'data: ' + JSON.stringify({ befehl: 'zustand', wecken: !!(req.body || {}).wecken }) + '\n\n';
    for (const h of anzeigeHoerer) {
      try { h.write(zeile); } catch (e) { anzeigeHoerer.delete(h); }
    }
    res.json({ ok: true, anzeigen: anzeigeHoerer.size });
  });
  app.post('/api/geraet/zustand', (req, res) => {
    const b = req.body || {};
    // Nur bekannte Felder, nur einfache Werte.
    const erlaubt = ['schonerLag', 'deckte', 'geweckt', 'schonerLiegt', 'deckt', 'contentVisibility', 'karten',
      'kartenHoehe', 'gaesteVorn', 'gaesteSchoner', 'anlass', 'lichtThema', 'bewegungen', 'stimme', 'stimmeErgebnis',
      'sichtbarkeit', 'panelDunkel'];
    pruefErgebnis = {};
    for (const k of erlaubt) {
      const v = b[k];
      if (['string', 'number', 'boolean'].includes(typeof v)) pruefErgebnis[k] = typeof v === 'string' ? v.slice(0, 60) : v;
    }
    pruefErgebnis.gemeldet = new Date().toISOString();
    res.json({ ok: true });
  });
  app.get('/api/geraet/zustand', (req, res) => res.json({ ok: true, ergebnis: pruefErgebnis }));
  // Die Anzeige meldet, wenn Chromium sie fuer versteckt haelt (und wenn es vorbei ist). Dann
  // steht auf der Wand das letzte Bild, waehrend die App weiterlaeuft -- von aussen sieht man
  // das nicht, deshalb gehoert es ins Protokoll. Nur die zwei bekannten Werte, sonst nichts.
  app.post('/api/geraet/sichtbarkeit', (req, res) => {
    const b = req.body || {};
    const zustand = b.zustand === 'hidden' ? 'hidden' : (b.zustand === 'visible' ? 'visible' : '');
    if (zustand && controller && typeof controller.log === 'function') {
      controller.log(zustand === 'hidden' ? 'warn' : 'info', zustand === 'hidden'
        ? `Die Anzeige haelt sich fuer verdeckt und zeichnet nicht mehr (Schoner ${b.schonerLiegt ? 'liegt' : 'liegt nicht'}).`
        : 'Die Anzeige zeichnet wieder.');
    }
    res.json({ ok: !!zustand });
  });

  // Die genaue Messung: was Chromium in N Sekunden wirklich gezeichnet hat (siehe main.js).
  app.get('/api/debug/bildfluss', async (req, res) => {
    if (typeof bildflussMessen !== 'function') return res.json({ ok: false, error: 'nur auf dem Panel' });
    res.json(await bildflussMessen(req.query.sekunden));
  });

  app.post('/api/geraet/ton-ergebnis', (req, res) => {
    const { zustand, fehler } = req.body || {};
    tonErgebnis = { zustand: String(zustand || ''), fehler: String(fehler || ''), zeit: Date.now() };
    res.json({ ok: true });
  });

  app.get('/api/geraet/ton-ergebnis', (req, res) => {
    if (!tonErgebnis) return res.json({ ok: true, ergebnis: null, anzeigen: anzeigeHoerer.size });
    res.json({
      ok: true,
      ergebnis: { zustand: tonErgebnis.zustand, fehler: tonErgebnis.fehler },
      alterSekunden: Math.round((Date.now() - tonErgebnis.zeit) / 1000),
      anzeigen: anzeigeHoerer.size
    });
  });

  app.get('/api/config', (req, res) => {
    res.json({
      haUrl: store.get('haUrl') || '',
      hasToken: !!store.get('token'),
      title: store.get('title') || 'Wall Display',
      entities: store.get('entities') || [],
      layout: store.get('layout') || [],
      sunEntity: store.get('sunEntity') || '',
      notifyEntity: store.get('notifyEntity') || '',
      notifyTitel: store.get('notifyTitel') || 'Ankündigung',
      // Seit 1.0.59 mehrere Text-Helfer, jeder mit einer Stufe. Wer noch die EINE Entitaet von
      // vorher gespeichert hat, bekommt sie hier als Information heraus -- `liste()` macht
      // beides zu demselben, und Anzeige wie Einstellungsseite lesen nur noch dieses Feld.
      ankuendigungen: Ankuendigung.liste({
        ankuendigungen: store.get('ankuendigungen'),
        notifyEntity: store.get('notifyEntity'), notifyTitel: store.get('notifyTitel')
      }),
      // Wie lange Stoerung und Warnung gross bleiben, bevor sie von selbst in die Leiste
      // wandern -- getrennt. Wer nur die EINE Zahl von frueher hat, bekommt sie fuer beide.
      notifySekundenStoerung: Ankuendigung.vollbildSekunden('stoerung', {
        notifySekundenStoerung: store.get('notifySekundenStoerung'), notifySekunden: store.get('notifySekunden') }),
      notifySekundenWarnung: Ankuendigung.vollbildSekunden('warnung', {
        notifySekundenWarnung: store.get('notifySekundenWarnung'), notifySekunden: store.get('notifySekunden') }),
      notifyTon: store.get('notifyTon') !== false,
      notifyTonNachts: store.get('notifyTonNachts') === true,
      // Nie unter das Mindestmass: Ein alter, tiefer Wert aus der Zeit davor darf nicht
      // stillschweigend weitergelten.
      batteryThreshold: Math.max(SCHWELLE_MINDESTENS, store.get('batteryThreshold') || 20),
      batterySound: store.get('batterySound') !== false,
      batteryVolume: store.get('batteryVolume') !== false,
      nightModeEnabled: store.get('nightModeEnabled') || false,
      nightStart: store.get('nightStart') || '23:00',
      nightEnd: store.get('nightEnd') || '06:30',
      nightModeForceOn: store.get('nightModeForceOn') || false,
      // Ab Werk an: lieber ein erreichbares Geraet als ein sparsames, das nachts schweigt.
      systemWachhalten: store.get('systemWachhalten') !== false,
      // Debug-Ansicht: Das Detailfenster zeigt dann die Rohdaten statt der Auswertung.
      // Ab Werk AUS -- wer davorsteht, will den Verlauf, nicht die Attributliste.
      debugModus: !!store.get('debugModus'),
      // Der Wartungsmelder (Add-on in Home Assistant). Der Zugriffsschluessel geht
      // ausdruecklich NICHT mit heraus -- nur, ob einer gesetzt ist, genauso wie beim
      // HA-Token. Ein Feld, das den Schluessel zurueckgibt, verteilt ihn an jeden, der die
      // Seite oeffnet.
      wartungsmelderUrl: store.get('wartungsmelderUrl') || '',
      wartungsmelderSchluesselGesetzt: !!store.get('wartungsmelderSchluessel'),
      customTheme: store.get('customTheme') || null,
      // Bildschirmschoner: der Ruhezustand dieses Geraets. Das Dashboard ist die Ausnahme,
      // nicht umgekehrt -- siehe renderer/shared/bildschirmschoner.js.
      schonerEnabled: store.get('schonerEnabled') !== false,
      schonerMinuten: store.get('schonerMinuten') === undefined ? 3 : store.get('schonerMinuten'),
      schonerHelligkeit: store.get('schonerHelligkeit') === undefined ? 40 : store.get('schonerHelligkeit'),
      schonerDashboard: store.get('schonerDashboard') || '',
      // Hintergrund des Schoners: 'wolken' (bewegt, ab Werk) oder 'bild' (eigenes Standbild).
      schonerHintergrund: store.get('schonerHintergrund') || 'wolken',
      schonerBildVersion: store.get('photoCardVersion:schoner') || 0,
      // Wie gross das Panel wirklich ist -- der Editor zeichnet seine Arbeitsflaeche danach.
      panelGroesse: (typeof getPanelSize === 'function' ? getPanelSize() : null),
      // Standard AN -- die Bewegung ist der sichtbare Teil des Designs.
      hintergrundBewegung: store.get('hintergrundBewegung') !== false,
      // 0 = gar nicht zurueck. Vorgabe 90 Sekunden: lang genug, um in Ruhe etwas
      // nachzusehen, kurz genug, dass die Wand nicht tagelang auf einem Unterdashboard steht.
      rueckkehrSekunden: store.get('rueckkehrSekunden') === undefined ? 90 : store.get('rueckkehrSekunden'),
      desktopHintergrund: !!store.get('desktopHintergrund'),
      // Das Anlass-Design: 'auto' (ab Werk, Weihnachten vom 25.11. bis 6.1.), 'aus', 'weihnachten'.
      anlassDesign: store.get('anlassDesign') || 'auto',
      // Die Geraeusche dazu (Schellen, Glockenspiel) -- ab Werk an, nur auf dem Dashboard.
      anlassTon: store.get('anlassTon') !== false,
      // Wie laut, in Prozent. Vorgabe 30 -- mit vollem Pegel war es "zu laut".
      anlassLautstaerke: store.get('anlassLautstaerke') === undefined ? 30 : store.get('anlassLautstaerke'),
      // Der Code selbst wird nie zurueckgegeben, nur ob einer gesetzt ist.
      // Token bewusst NICHT an den Dashboard-Client zurueckgeben; HA-Aufrufe laufen ueber /api/ha/*
    });
  });

  // Speichert Verbindung UND/ODER Entitaeten-Auswahl UND/ODER Theme-Einstellung unabhaengig
  // voneinander: jeweils fehlende Felder bleiben unveraendert.
  app.post('/api/config', (req, res) => {
    const {
      haUrl, token, title, entities, layout, sunEntity,
      notifyEntity, batteryThreshold, batterySound, batteryVolume, nightModeEnabled, nightStart, nightEnd, nightModeForceOn,
      notifyTitel, systemWachhalten, ankuendigungen, notifyTon, notifyTonNachts,
      notifySekundenStoerung, notifySekundenWarnung,
      wartungsmelderUrl, wartungsmelderSchluessel,
      debugModus,
      hintergrundBewegung, rueckkehrSekunden, desktopHintergrund, anlassDesign, anlassTon, anlassLautstaerke,
      schonerEnabled, schonerMinuten, schonerHelligkeit, schonerDashboard, schonerHintergrund
    } = req.body || {};
    const finalHaUrl = haUrl || store.get('haUrl');
    const finalToken = token || store.get('token');
    if (!finalHaUrl || !finalToken) return res.status(400).json({ ok: false, error: 'haUrl und token erforderlich' });
    store.set('haUrl', finalHaUrl);
    store.set('token', finalToken);
    // Adresse oder Token koennen sich geaendert haben -- die Live-Verbindung haengt sonst
    // weiter an der alten und meldet nie wieder etwas.
    if (haLive) haLive.neuVerbinden();
    if (title !== undefined) store.set('title', title);
    if (entities !== undefined) store.set('entities', entities);
    if (layout !== undefined) store.set('layout', layout);
    if (sunEntity !== undefined) store.set('sunEntity', sunEntity);
    if (notifyEntity !== undefined) store.set('notifyEntity', notifyEntity);
    if (notifyTitel !== undefined) store.set('notifyTitel', String(notifyTitel || '').slice(0, 40));
    // Durch dieselbe Pruefung wie auf der Wand: Gespeichert wird nur, was sie versteht. Eine
    // LEERE Liste wird als leere Liste gespeichert -- sonst kaeme die alte Einzel-Entitaet
    // ueber die Uebernahme wieder zurueck, nachdem man sie entfernt hat.
    if (ankuendigungen !== undefined) {
      store.set('ankuendigungen', Ankuendigung.liste({ ankuendigungen: Array.isArray(ankuendigungen) ? ankuendigungen : [] }));
    }
    if (notifySekundenStoerung !== undefined) {
      store.set('notifySekundenStoerung', Ankuendigung.vollbildSekunden('stoerung', { notifySekundenStoerung }));
    }
    if (notifySekundenWarnung !== undefined) {
      store.set('notifySekundenWarnung', Ankuendigung.vollbildSekunden('warnung', { notifySekundenWarnung }));
    }
    if (notifyTon !== undefined) store.set('notifyTon', !!notifyTon);
    if (notifyTonNachts !== undefined) store.set('notifyTonNachts', !!notifyTonNachts);
    if (batteryThreshold !== undefined) {
      // Unter zwanzig Prozent bleibt keine Reserve mehr, um in Ruhe zu reagieren -- und ein
      // Feld, das 5 annimmt und dann doch bei 20 warnt, waere schlimmer als eine Grenze.
      const v = Math.max(SCHWELLE_MINDESTENS, Math.min(100, parseInt(batteryThreshold, 10) || SCHWELLE_MINDESTENS));
      store.set('batteryThreshold', v);
    }
    if (batterySound !== undefined) store.set('batterySound', !!batterySound);
    if (batteryVolume !== undefined) store.set('batteryVolume', !!batteryVolume);
    if (nightModeEnabled !== undefined) store.set('nightModeEnabled', nightModeEnabled);
    if (nightStart !== undefined) store.set('nightStart', nightStart);
    if (nightEnd !== undefined) store.set('nightEnd', nightEnd);
    if (nightModeForceOn !== undefined) store.set('nightModeForceOn', nightModeForceOn);
    if (systemWachhalten !== undefined) store.set('systemWachhalten', !!systemWachhalten);
    if (debugModus !== undefined) store.set('debugModus', !!debugModus);
    // Ohne Schraegstrich am Ende, damit die Pfade nicht doppelt zusammengesetzt werden.
    if (wartungsmelderUrl !== undefined) {
      store.set('wartungsmelderUrl', String(wartungsmelderUrl || '').trim().replace(/\/+$/, ''));
    }
    // Nur setzen, wenn das Feld ueberhaupt mitkam: Die Seite schickt es leer nicht mit, sonst
    // loescht jedes Speichern der Einstellungen den Schluessel -- und das faellt erst beim
    // naechsten Update auf.
    if (wartungsmelderSchluessel !== undefined) {
      store.set('wartungsmelderSchluessel', String(wartungsmelderSchluessel || ''));
    }

    if (hintergrundBewegung !== undefined) store.set('hintergrundBewegung', !!hintergrundBewegung);
    if (rueckkehrSekunden !== undefined) {
      store.set('rueckkehrSekunden', Math.max(0, Math.min(3600, parseInt(rueckkehrSekunden, 10) || 0)));
    }
    if (desktopHintergrund !== undefined) store.set('desktopHintergrund', !!desktopHintergrund);
    if (anlassTon !== undefined) store.set('anlassTon', !!anlassTon);
    if (anlassLautstaerke !== undefined) {
      const p = parseInt(anlassLautstaerke, 10);
      store.set('anlassLautstaerke', Number.isFinite(p) ? Math.max(0, Math.min(100, p)) : 30);
    }
    if (anlassDesign !== undefined) {
      store.set('anlassDesign', ['auto', 'aus', 'weihnachten'].includes(anlassDesign) ? anlassDesign : 'auto');
    }

    if (schonerEnabled !== undefined) store.set('schonerEnabled', !!schonerEnabled);
    if (schonerMinuten !== undefined) {
      // Unter einer Minute koennte man das Dashboard nicht mehr lesen, ohne es dauernd
      // anzufassen -- der Schoner laege wieder, bevor man die erste Zahl gefunden hat.
      store.set('schonerMinuten', Math.max(1, Math.min(240, parseInt(schonerMinuten, 10) || 3)));
    }
    if (schonerHelligkeit !== undefined) {
      // Nicht bis null: Ein Bildschirm, der sich nicht mehr ablesen laesst, ist von einem
      // kaputten nicht zu unterscheiden -- und wer davorsteht, sucht den Fehler woanders.
      store.set('schonerHelligkeit', Math.max(5, Math.min(100, parseInt(schonerHelligkeit, 10) || 40)));
    }
    if (schonerDashboard !== undefined) store.set('schonerDashboard', String(schonerDashboard || '').trim());
    if (schonerHintergrund !== undefined) {
      // Nur zwei bekannte Werte. Ein Tippfehler darf nicht zu einer Flaeche fuehren, die
      // weder Wolken noch Bild zeigt -- das saehe auf der Wand aus wie ein Absturz.
      const art = String(schonerHintergrund || '').trim();
      store.set('schonerHintergrund', art === 'bild' ? 'bild' : 'wolken');
    }

    // Mindestlaenge, damit das Feld nicht versehentlich leer bleibt und der Schutz still ausfaellt.

    res.json({ ok: true });
    if (onConfigSaved) onConfigSaved();
    // Sofort neu abrufen, statt bis zu zwei Minuten auf den naechsten Takt zu warten.
    if (controller) controller.refresh().catch(() => {});
  });

  app.post('/api/reset', (req, res) => {
    store.clear();
    res.json({ ok: true });
    if (onConfigSaved) onConfigSaved();
  });

  // --- Panelsteuerung -------------------------------------------------------------------------
  //
  // Frueher hiessen diese Routen /api/calendar/*. Der Kalender ist weg, die Pause ist geblieben:
  // Sie ist der Weg, nachts ans Geraet zu kommen, ohne davorzustehen und zu warten.

  app.get('/api/panel/state', (req, res) => {
    if (!controller) return res.json({ ok: false, error: 'Steuerung nicht aktiv' });
    res.json({ ok: true, state: controller.getState() });
  });

  // Der zweite von drei Wegen in die Pause -- dieser hier ist der, den man vom Handy aus findet.
  app.post('/api/panel/pause', (req, res) => {
    if (!controller) return res.json({ ok: false, error: 'Steuerung nicht aktiv' });
    const pausedUntil = controller.pause(req.body && req.body.minutes);
    res.json({ ok: true, pausedUntil, state: controller.getState() });
  });

  app.post('/api/panel/resume', (req, res) => {
    if (!controller) return res.json({ ok: false, error: 'Steuerung nicht aktiv' });
    controller.resume();
    res.json({ ok: true, state: controller.getState() });
  });

  // --- Wartung: Taskleiste einblenden ---------------------------------------------------------
  //
  // Der erste von drei Wegen zur Taskleiste; die anderen beiden liegen am Geraet (fuenfmal oben
  // links tippen, Strg+Alt+W). Bewusst eine EIGENE Route und nicht an /api/panel/pause
  // angehaengt: Wer vom Handy aus nur pausiert, steht nicht zwangslaeufig davor, und eine
  // Taskleiste auf einem unbeaufsichtigten Wandpanel wartet nur darauf, dass jemand im
  // Vorbeigehen das Startmenue oeffnet.
  //
  // Die Leiste blendet sich nach fuenf Minuten von selbst wieder aus -- wie die Pause.
  app.post('/api/panel/wartung', (req, res) => {
    if (!controller) return res.json({ ok: false, error: 'Steuerung nicht aktiv' });
    const r = controller.wartung(req.body && req.body.minutes);
    res.json({ ok: true, ...r, state: controller.getState() });
  });

  // Den Wartungsmelder pruefen -- auf GENAU dem Weg, den ein Update spaeter nimmt. Eine
  // Pruefung, die eine andere Adresse oder einen anderen Schluessel benutzt, beweist nichts:
  // Sie waere gruen, und beim naechsten Update kaeme die Wartung trotzdem nicht an.
  //
  // Die Antwort des Add-ons wird durchgereicht, samt Klartext-Fehler. "Hat nicht funktioniert"
  // laesst niemanden wissen, ob die Adresse falsch ist, der Schluessel nicht stimmt oder
  // Uptime Kuma die Anmeldung ablehnt.
  app.get('/api/wartungsmelder/pruefen', async (req, res) => {
    if (!melder) return res.json({ ok: false, error: 'Der Melder ist in diesem Programmlauf nicht aktiv.' });
    if (!melder.konfiguriert()) {
      return res.json({ ok: false, error: 'Keine Adresse des Wartungsmelders eingetragen.' });
    }
    const a = await melder.anfragen('GET', '/selbsttest');
    res.json(a.ok ? { ok: true, bericht: a.daten } : { ok: false, error: a.fehler });
  });

  app.post('/api/panel/taskleiste-aus', (req, res) => {
    if (!controller) return res.json({ ok: false, error: 'Steuerung nicht aktiv' });
    controller.taskleisteVerbergen();
    res.json({ ok: true, state: controller.getState() });
  });

  // Proxy fuer das Dashboard: aktuelle Zustaende ausgewaehlter Entitaeten
  app.get('/api/ha/states', async (req, res) => {
    const haUrl = store.get('haUrl');
    const token = store.get('token');
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'nicht konfiguriert' });
    try {
      const r = await haFetch(haUrl, token, '/api/states');
      const states = await r.json();
      res.json({ ok: true, states });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err) });
    }
  });

  // Proxy fuer Service-Aufrufe (z.B. Licht schalten)
  app.post('/api/ha/service', async (req, res) => {
    const haUrl = store.get('haUrl');
    const token = store.get('token');
    const { domain, service, service_data } = req.body || {};
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'nicht konfiguriert' });
    try {
      const r = await haFetch(haUrl, token, `/api/services/${domain}/${service}`, {
        method: 'POST',
        body: JSON.stringify(service_data || {})
      });
      const data = await r.json().catch(() => ({}));
      res.json({ ok: r.ok, data });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err) });
    }
  });

  // Verlaufsdaten fuer die "Verlauf"-Karte (Sparkline der letzten Stunden)
  app.get('/api/ha/history', async (req, res) => {
    const haUrl = store.get('haUrl');
    const token = store.get('token');
    const entity_id = req.query.entity_id;
    const hours = parseInt(req.query.hours, 10) || 24;
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'nicht konfiguriert' });
    if (!entity_id) return res.status(400).json({ ok: false, error: 'entity_id erforderlich' });
    const start = new Date(Date.now() - hours * 3600 * 1000).toISOString();
    try {
      const r = await haFetch(haUrl, token, `/api/history/period/${start}?filter_entity_id=${encodeURIComponent(entity_id)}&minimal_response`);
      if (!r.ok) return res.json({ ok: false, error: `HA antwortete mit Status ${r.status}` });
      const data = await r.json();
      // `text=1` fuer Entitaeten, deren Zustand KEINE Zahl ist -- ein Uptime-Kuma-Monitor
      // meldet "up"/"down"/"pending". Ohne diesen Zweig warf `parseFloat` genau die Punkte
      // weg, aus denen der Balken auf der Statusseite besteht: Alles war NaN, die Reihe leer,
      // und von aussen sah es aus, als haette Home Assistant keinen Verlauf.
      //
      // Derselbe Pfad und dieselbe Antwortform, nur ein anderes Feld: Zwei Routen fuer
      // denselben Abruf liefen beim naechsten Umbau auseinander.
      const alsText = String(req.query.text || '') === '1';
      // Das Feld heisst `zustand` und nicht `z`. Beim ersten Anlauf hiess es `z`, und die
      // Anzeige las `zustand` -- jeder Punkt fiel durch den Filter, der Balken war durchgehend
      // grau, und darunter stand "Für diesen Zeitraum liegt kein Verlauf vor". Nichts war
      // kaputt, die beiden Seiten meinten nur verschiedene Namen. Gemerkt hat es niemand, weil
      // die Probe ihre eigenen Daten erfand: Sie schrieb `zustand` und prüfte damit nicht den
      // Weg, sondern sich selbst. Ein Test geht jetzt den ECHTEN Weg (test/server-verlauf).
      const series = (data[0] || [])
        .map(p => alsText ? { t: p.last_changed, zustand: String(p.state) }
          : { t: p.last_changed, v: parseFloat(p.state) })
        .filter(p => alsText ? !!p.zustand : !isNaN(p.v));
      res.json({ ok: true, series });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err) });
    }
  });

  // Standortverlauf fuer die Tracker-Unterdashboard-Karte (z.B. GPS-Halsband der Katze) --
  // anders als /api/ha/history: braucht volle Attribute (lat/lon/Akku) statt nur Zahlenwerte,
  // und einen frei waehlbaren Start/Ende-Zeitraum statt nur "die letzten X Stunden".
  app.get('/api/ha/tracker-history', async (req, res) => {
    const haUrl = store.get('haUrl');
    const token = store.get('token');
    const entity_id = req.query.entity_id;
    const start = req.query.start;
    const end = req.query.end;
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'nicht konfiguriert' });
    if (!entity_id) return res.status(400).json({ ok: false, error: 'entity_id erforderlich' });
    if (!start || !end) return res.status(400).json({ ok: false, error: 'start und end erforderlich' });
    try {
      const qs = `filter_entity_id=${encodeURIComponent(entity_id)}&end_time=${encodeURIComponent(end)}`;
      const r = await haFetch(haUrl, token, `/api/history/period/${encodeURIComponent(start)}?${qs}`);
      if (!r.ok) return res.json({ ok: false, error: `HA antwortete mit Status ${r.status}` });
      const data = await r.json();
      const raw = data[0] || [];
      const points = raw
        .map(p => ({
          lat: p.attributes && parseFloat(p.attributes.latitude),
          lon: p.attributes && parseFloat(p.attributes.longitude),
          battery: p.attributes && (p.attributes.battery_level ?? p.attributes.battery),
          t: p.last_changed
        }))
        .filter(p => !isNaN(p.lat) && !isNaN(p.lon));
      const lastBattery = [...raw].reverse().map(p => p.attributes && (p.attributes.battery_level ?? p.attributes.battery)).find(b => b !== undefined && b !== null);
      res.json({ ok: true, points, battery: lastBattery ?? null });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err) });
    }
  });

  // Bild-Proxy fuer Kamera-/Bild-Entitaeten (z.B. Regenradar-Karte)
  app.get('/api/ha/media', async (req, res) => {
    const haUrl = store.get('haUrl');
    const token = store.get('token');
    const entity_id = req.query.entity_id;
    if (!haUrl || !token) return res.status(400).end();
    if (!entity_id) return res.status(400).end();
    const domain = entity_id.split('.')[0];
    const endpoint = domain === 'camera'
      ? `/api/camera_proxy/${entity_id}`
      : `/api/image_proxy/${entity_id}`;
    try {
      const r = await haFetch(haUrl, token, endpoint, { headers: {} });
      if (!r.ok) return res.status(502).end();
      res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
      const buf = Buffer.from(await r.arrayBuffer());
      res.send(buf);
    } catch (err) {
      res.status(500).end();
    }
  });

  // Generischer Bild-Proxy fuer beliebige relative HA-Pfade (z.B. "entity_picture"
  // Attribut von media_player-Entitaeten fuers Album-Cover -- anders aufgebaut als der
  // Kamera-Proxy oben, daher eigener, einfacherer Endpunkt).
  app.get('/api/ha/picture', async (req, res) => {
    const haUrl = store.get('haUrl');
    const token = store.get('token');
    const path = req.query.path;
    if (!haUrl || !token) return res.status(400).end();
    if (!path || !path.startsWith('/')) return res.status(400).end();
    try {
      const r = await haFetch(haUrl, token, path, { headers: {} });
      if (!r.ok) return res.status(502).end();
      res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
      const buf = Buffer.from(await r.arrayBuffer());
      res.send(buf);
    } catch (err) {
      res.status(500).end();
    }
  });

  // --- Die Statusseite -------------------------------------------------------------------------
  //
  // Eine Route, ein Bild. Vorher lagen die Auskuenfte auf vier Seiten verstreut (Panelzustand in
  // den Einstellungen, Akku in der Leiste, Version beim Update, Protokoll nur am Geraet), und
  // wer wissen wollte, ob alles laeuft, musste sie selbst zusammenrechnen.
  //
  // Bewertet wird in server/systemstatus.js, nicht hier und nicht in der Seite: Diese Route
  // sammelt nur die Rohwerte ein.

  // Die letzten Warnungen aus dem Protokoll der Panelsteuerung.
  //
  // Nur das Ende der Datei wird gelesen. Sie waechst ueber Monate, und eine Statusseite, die
  // erst ein Megabyte einliest, ist eine Statusseite, die niemand aufmacht. Die erste Zeile des
  // gelesenen Blocks wird verworfen -- sie ist mitten im Satz abgeschnitten.
  const WARN_BLOCK = 64 * 1024;
  const WARN_ZEILEN = 12;
  function letzteWarnungen() {
    const datei = controller && controller.logFile;
    if (!datei) return [];
    try {
      const groesse = fs.statSync(datei).size;
      const von = Math.max(0, groesse - WARN_BLOCK);
      const fd = fs.openSync(datei, 'r');
      const puffer = Buffer.alloc(Math.min(WARN_BLOCK, groesse));
      fs.readSync(fd, puffer, 0, puffer.length, von);
      fs.closeSync(fd);
      const zeilen = puffer.toString('utf8').split(/\r?\n/);
      if (von > 0) zeilen.shift();
      return zeilen
        .filter(z => /\[(warn|error)\]/.test(z))
        .slice(-WARN_ZEILEN)
        .reverse();
    } catch (e) {
      return [];
    }
  }

  // --- Gesundheitspruefung fuer eine Ueberwachung von aussen ---------------------------------
  //
  // Eine Adresse, ein Urteil, und ausdruecklich MAGER: Sie ist die einzige Route, die ohne
  // Ueberwachung von aussen abgerufen wird, also geht hier nur das Noetigste raus -- die Stufe, die
  // Namen der auffaelligen Pruefungen, die Version. Keine IP-Adressen, keine Entitaeten, kein
  // Protokoll, kein Token.
  //
  // WAS "DOWN" HEISST, IST EINE ENTSCHEIDUNG:
  //
  //   fehler    -> 503. Hier geht wirklich etwas nicht.
  //   hinweis   -> 200. Faellt auf, ist aber kein Schaden -- ein fehlendes Unterdashboard darf
  //                niemanden nachts aus dem Bett holen.
  //   unbekannt -> 200. Nicht zu ermitteln ist kein Ausfall. Wer daraus "down" macht, erzeugt
  //                Fehlalarme, und nach dem dritten glaubt niemand mehr der Anzeige (dieselbe
  //                Lehre wie bei der Ueberfaellig-Warnung der Tor-Karte).
  //
  // Das Schluesselwort im Koerper ist fuer die Ueberwachungsart "HTTP(s) - Keyword" da: Sie
  // sucht Text, nicht Struktur. HAWALL-OK und HAWALL-FEHLER stehen deshalb wortwoertlich drin
  // und duerfen nicht umbenannt werden, ohne dass die Ueberwachung nachgezogen wird.
  app.get(GESUNDHEIT_PFAD, (req, res) => {
    let urteil;
    try {
      urteil = systemstatus.pruefungen({
        konfiguriert: !!(store.get('haUrl') && store.get('token')),
        haVerbunden: haLive ? haLive.istVerbunden() : undefined,
        panel: controller ? controller.getState() : null,
        akku: akkuStand().akku || null,
        dashboards: Array.isArray(store.get('dashboards')) ? store.get('dashboards').length : 0,
        hauptKarten: (store.get('layout') || []).length,
        sperren: process.platform === 'win32' && sperrenBericht ? sperrenBericht() : undefined,
        version: updater ? updater.currentVersion : undefined,
        laeuftSeit: gestartetAm,
        warnungen: []
      });
    } catch (e) {
      // Selbst ein Fehler hier muss eine Antwort geben. Eine Ueberwachung, die eine
      // Zeitueberschreitung sieht, weiss nur "irgendwas", nicht "was".
      return res.status(503).type('application/json').send(JSON.stringify({
        status: 'HAWALL-FEHLER', stufe: 'fehler',
        auffaellig: ['Gesundheitspruefung selbst fehlgeschlagen: ' + String(e.message || e)]
      }, null, 1));
    }

    const schlimm = urteil.pruefungen.filter(e => e.stufe === 'fehler');
    const gesund = schlimm.length === 0;
    res.status(gesund ? 200 : 503).type('application/json').send(JSON.stringify({
      status: gesund ? 'HAWALL-OK' : 'HAWALL-FEHLER',
      stufe: urteil.stufe,
      version: updater ? updater.currentVersion : null,
      // Nur Titel, keine Werte: "Schlaf-Fristen" sagt genug, der Wert gehoert auf die
      // Statusseite in der Einrichtungsoberflaeche, nicht fuer eine Ueberwachung von aussen.
      auffaellig: schlimm.map(e => e.titel),
      hinweise: urteil.pruefungen.filter(e => e.stufe === 'hinweis').map(e => e.titel)
    }, null, 1));
  });

  app.get('/api/status/system', async (req, res) => {
    const dashboards = store.get('dashboards');
    // Der SSH-Zustand wird NUR hier gelesen, nicht in /api/gesundheit. Dort fragt eine
    // Ueberwachung jede Minute an, und drei Prozessaufrufe im Minutentakt fuer eine Auskunft,
    // die den Rueckgabecode ohnehin nicht aendert (SSH ist immer nur ein Hinweis), sind Aufwand
    // ohne Ertrag.
    // Beides gleichzeitig: Die Auslastung misst eine Sekunde lang, der SSH-Zustand wartet auf
    // drei Prozessaufrufe. Nacheinander liesse die Seite doppelt so lange auf sich warten --
    // und gerade ein ueberlastetes Geraet, fuer das die Auslastung gedacht ist, antwortet auf
    // Prozessaufrufe erst nach Sekunden.
    const [ssh, auslastung] = await Promise.all([
      sshLesen ? Promise.resolve().then(sshLesen).catch(() => null) : undefined,
      leistungMessen ? Promise.resolve().then(leistungMessen).catch(() => null) : undefined
    ]);
    res.json({
      ok: true,
      ...systemstatus.pruefungen({
        konfiguriert: !!(store.get('haUrl') && store.get('token')),
        haVerbunden: haLive ? haLive.istVerbunden() : undefined,
        panel: controller ? controller.getState() : null,
        akku: akkuStand().akku || null,
        dashboards: Array.isArray(dashboards) ? dashboards.length : 0,
        hauptKarten: (store.get('layout') || []).length,
        sperren: process.platform === 'win32' && sperrenBericht ? sperrenBericht() : undefined,
        ssh,
        auslastung,
        anzeige: anzeigeStand ? anzeigeStand() : undefined,
        version: updater ? updater.currentVersion : undefined,
        laeuftSeit: gestartetAm,
        warnungen: letzteWarnungen()
      }),
      ips: getLocalIps(),
      port,
      panelGroesse: getPanelSize ? getPanelSize() : null
    });
  });

  // Die Auslastung allein, ohne die uebrigen Pruefungen: Die Statusseite fragt dabei den
  // SSH-Dienst ab und braucht auf einem ueberlasteten Geraet zwanzig Sekunden. Diese Auskunft
  // startet keinen Prozess und kommt nach einer.
  app.get('/api/status/leistung', async (req, res) => {
    if (!leistungMessen) return res.status(400).json({ ok: false, error: 'Auf diesem System nicht moeglich' });
    try {
      res.json({ ok: true, ...(await leistungMessen()) });
    } catch (e) {
      res.status(500).json({ ok: false, error: String(e.message || e) });
    }
  });

  /**
   * Das Geraet neu starten.
   *
   * Warum es das ueberhaupt gibt: Nach einem Windows-Update, einem haengenden Dienst oder einer
   * WLAN-Sonderlage ist "einmal neu starten" die Loesung -- und die einzige Alternative war
   * hingehen. Ein Neustart braucht keine erhoehten Rechte; das darf jeder angemeldete Benutzer
   * fuer seine eigene Sitzung.
   *
   * Mit ZWEI Vorkehrungen:
   *   1. `bestaetigt` muss mitkommen. Ein Knopf, den man im Vorbeigehen trifft, waere auf
   *      einer Statusseite die falsche Art von Knopf.
   *   2. Die Ueberwachung wird vorher benachrichtigt, sonst ist der Neustart ein Ausfall.
   *      Beendet wird die Wartung von selbst, sobald der Webserver wieder antwortet.
   */
  app.post('/api/geraet/neustart', async (req, res) => {
    if (!geraetNeustarten) return res.status(400).json({ ok: false, error: 'Auf diesem System nicht moeglich' });
    if (!(req.body && req.body.bestaetigt)) {
      return res.status(400).json({ ok: false, error: 'Nicht bestaetigt' });
    }
    if (melder) {
      // Abgewartet, nicht abgeschickt: Gleich ist das Geraet weg, und eine Anfrage, die noch
      // unterwegs ist, kommt dann nie an -- dieselbe Reihenfolge wie bei updater.install().
      try { await melder.beginnen('neustart', {}); } catch (e) { /* haelt den Neustart nicht auf */ }
    }
    const r = geraetNeustarten();
    res.json({ ok: true, ...r });
  });

  // Update-Steuerung aus dem Webinterface
  app.get('/api/update/status', (req, res) => {
    if (!updater) return res.json({ ok: false, error: 'Updater nicht verfuegbar' });
    res.json({ ok: true, currentVersion: updater.currentVersion, ...updater.getState() });
  });

  // autoInstall=true ist der Ein-Klick-Weg: suchen, laden, installieren ohne weitere Rueckfrage.
  app.post('/api/update/check', (req, res) => {
    if (!updater) return res.status(400).json({ ok: false, error: 'Updater nicht verfuegbar' });
    updater.check(!!(req.body && req.body.autoInstall));
    res.json({ ok: true });
  });

  app.post('/api/update/install', (req, res) => {
    if (!updater) return res.status(400).json({ ok: false, error: 'Updater nicht verfuegbar' });
    const state = updater.getState();
    if (!state.downloaded) return res.status(400).json({ ok: false, error: 'Noch kein Update heruntergeladen' });
    res.json({ ok: true });
    setTimeout(() => updater.install(), 300); // Antwort erst rausschicken, dann App beenden/installieren
  });

  // Kommende Termine einer calendar-Entitaet (z.B. von einer Muellkalender-Integration wie
  // Abfall.io) -- HA's normaler /api/states liefert nur den GERADE laufenden Termin, fuer eine
  // Liste kommender Termine gibt es eine eigene REST-Route mit Zeitfenster.
  app.get('/api/ha/calendar-events', async (req, res) => {
    const haUrl = store.get('haUrl');
    const token = store.get('token');
    const entity_id = req.query.entity_id;
    const days = Math.max(1, Math.min(180, parseInt(req.query.days, 10) || 60));
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'nicht konfiguriert' });
    if (!entity_id) return res.status(400).json({ ok: false, error: 'entity_id erforderlich' });
    try {
      const start = new Date();
      const end = new Date(Date.now() + days * 86400000);
      const qs = `start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
      const r = await haFetch(haUrl, token, `/api/calendars/${entity_id}?${qs}`);
      if (!r.ok) return res.json({ ok: false, error: `HA antwortete mit Status ${r.status}` });
      const events = await r.json();
      const normalized = (Array.isArray(events) ? events : [])
        .map(e => ({
          summary: e.summary || e.message || '',
          start: (e.start && (e.start.dateTime || e.start.date)) || e.start || null,
          // Fuer die Kalender-Karte: wann es endet und ob es ganztaegig ist. Die Muelltermine
          // lesen beides nicht. Bei ganztaegigen Eintraegen ist `end` der Tag DANACH.
          end: (e.end && (e.end.dateTime || e.end.date)) || (typeof e.end === 'string' ? e.end : null),
          allDay: !!(e.start && e.start.date && !e.start.dateTime)
        }))
        .filter(e => e.start)
        .sort((a, b) => new Date(a.start) - new Date(b.start));
      res.json({ ok: true, events: normalized });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err) });
    }
  });

  // Vorhersagedaten fuer die "Wettervorhersage"-Karte. HA hat den Zugriffsweg im
  // Lauf der Zeit geaendert: aeltere Versionen liefern sie als Attribut "forecast"
  // am weather-Entity, neuere nur noch per Service-Aufruf "weather.get_forecasts"
  // mit Response-Daten -- wir versuchen beides, in dieser Reihenfolge.
  app.get('/api/ha/forecast', async (req, res) => {
    const haUrl = store.get('haUrl');
    const token = store.get('token');
    const entity_id = req.query.entity_id;
    const requestedType = req.query.type; // 'daily' | 'hourly' | 'twice_daily' -- optional, sonst Fallback-Reihenfolge
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'nicht konfiguriert' });
    if (!entity_id) return res.status(400).json({ ok: false, error: 'entity_id erforderlich' });
    try {
      // 1) Alter Weg: Attribut "forecast" direkt am weather-Entity (manche Integrationen
      // liefern es noch, obwohl im HA-Core als deprecated markiert). Gilt unabhaengig vom
      // gewuenschten Typ, da dieser Weg keine Typ-Auswahl kennt.
      const stateRes = await haFetch(haUrl, token, `/api/states/${entity_id}`);
      if (stateRes.ok) {
        const state = await stateRes.json();
        const attrForecast = state.attributes && state.attributes.forecast;
        if (Array.isArray(attrForecast) && attrForecast.length) {
          return res.json({ ok: true, forecast: attrForecast });
        }
      }

      // 2) Neuer Weg: Service "weather.get_forecasts" mit Response-Daten. HA packt die
      // Antwort je nach Version leicht unterschiedlich ein -- mehrere Formen probieren.
      // Ohne explizit gewaehlten Typ wird die alte Fallback-Reihenfolge probiert.
      const typesToTry = requestedType ? [requestedType] : ['daily', 'twice_daily', 'hourly'];
      let lastRaw = '';
      let lastStatus = 0;
      for (const type of typesToTry) {
        const svcRes = await haFetch(haUrl, token, `/api/services/weather/get_forecasts?return_response=true`, {
          method: 'POST',
          body: JSON.stringify({ entity_id, type })
        });
        lastStatus = svcRes.status;
        const text = await svcRes.text();
        lastRaw = text;
        if (!svcRes.ok) continue;
        let data = null;
        try { data = JSON.parse(text); } catch (e) { continue; }
        const forecast =
          (data.service_response && data.service_response[entity_id] && data.service_response[entity_id].forecast) ||
          (data.response && data.response[entity_id] && data.response[entity_id].forecast) ||
          (data[entity_id] && data[entity_id].forecast);
        if (Array.isArray(forecast) && forecast.length) {
          return res.json({ ok: true, forecast });
        }
      }
      res.json({
        ok: false,
        error: `Keine Vorhersagedaten gefunden (letzter Service-Status ${lastStatus}: ${lastRaw.slice(0, 200)})`
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err) });
    }
  });

  // --- Debug-Werkzeug fuer die Vorhersage-Karte: eigene URL/Token pro Anfrage (nicht
  // zwingend die gespeicherte Verbindung), zeigt jeden Versuch inkl. Rohantwort. ---
  app.get('/api/debug/weather-entities', async (req, res) => {
    const haUrl = req.query.haUrl || store.get('haUrl');
    const token = req.query.token || store.get('token');
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'haUrl und token erforderlich' });
    try {
      const r = await haFetch(haUrl, token, '/api/states');
      if (!r.ok) return res.json({ ok: false, error: `HA antwortete mit Status ${r.status}` });
      const states = await r.json();
      const entities = states
        .filter(s => s.entity_id.startsWith('weather.'))
        .map(s => ({ entity_id: s.entity_id, name: s.attributes.friendly_name || s.entity_id }));
      res.json({ ok: true, entities });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err) });
    }
  });

  app.get('/api/debug/forecast', async (req, res) => {
    const haUrl = req.query.haUrl || store.get('haUrl');
    const token = req.query.token || store.get('token');
    const entity_id = req.query.entity_id;
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'haUrl und token erforderlich' });
    if (!entity_id) return res.status(400).json({ ok: false, error: 'entity_id erforderlich' });

    const steps = [];
    let finalForecast = null;

    try {
      // Schritt 1: Attribut "forecast" direkt am Entity (alter, evtl. noch aktiver Weg)
      const stateRes = await haFetch(haUrl, token, `/api/states/${entity_id}`);
      const stateText = await stateRes.text();
      let stateJson = null;
      try { stateJson = JSON.parse(stateText); } catch (e) { /* kein JSON */ }
      const attrForecast = stateJson && stateJson.attributes && stateJson.attributes.forecast;
      const attrFound = Array.isArray(attrForecast) && attrForecast.length > 0;
      steps.push({
        step: 'Attribut "forecast" am Entity (GET /api/states/<entity_id>)',
        status: stateRes.status,
        found: attrFound,
        count: attrFound ? attrForecast.length : 0,
        raw: stateText.slice(0, 3000)
      });
      if (attrFound) finalForecast = attrForecast;

      // Schritt 2: Service weather.get_forecasts fuer jeden bekannten Vorhersage-Typ
      for (const type of ['daily', 'twice_daily', 'hourly']) {
        const svcRes = await haFetch(haUrl, token, `/api/services/weather/get_forecasts?return_response=true`, {
          method: 'POST',
          body: JSON.stringify({ entity_id, type })
        });
        const text = await svcRes.text();
        let data = null;
        try { data = JSON.parse(text); } catch (e) { /* kein JSON */ }
        const forecast = data && (
          (data.service_response && data.service_response[entity_id] && data.service_response[entity_id].forecast) ||
          (data.response && data.response[entity_id] && data.response[entity_id].forecast) ||
          (data[entity_id] && data[entity_id].forecast)
        );
        const found = Array.isArray(forecast) && forecast.length > 0;
        steps.push({
          step: `Service weather.get_forecasts (type="${type}")`,
          status: svcRes.status,
          found,
          count: found ? forecast.length : 0,
          raw: text.slice(0, 3000)
        });
        if (!finalForecast && found) finalForecast = forecast;
      }

      res.json({ ok: true, steps, forecast: finalForecast || [] });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err), steps });
    }
  });

  // --- Zusaetzliche, eigenstaendige Dashboards (Unterdashboards) ------------------------
  app.get('/api/dashboards', (req, res) => {
    const list = store.get('dashboards') || [];
    res.json({
      ok: true,
      dashboards: list.map(d => {
        const kurz = { id: d.id, name: d.name, type: d.type || 'cards' };
        // Die Einstellungen einer Statusseite reisen in der Liste mit: Die Anzeige holt die
        // Liste ohnehin alle zehn Sekunden und braucht dann keinen zweiten Abruf, um zu
        // wissen, welche Dienste ausgeblendet sind. Sie sind klein -- ein Layout waere es nicht.
        if (kurz.type === 'status' && d.statusEinstellungen) kurz.statusEinstellungen = statusEinstellungen(d.statusEinstellungen);
        return kurz;
      })
    });
  });

  app.get('/api/dashboards/:id', (req, res) => {
    const list = store.get('dashboards') || [];
    const d = list.find(x => x.id === req.params.id);
    if (!d) return res.status(404).json({ ok: false, error: 'Dashboard nicht gefunden' });
    res.json({ ok: true, dashboard: d });
  });

  // --- Tractive: der Verlauf direkt vom Hersteller --------------------------------------------
  //
  // Home Assistant fuellt nichts nach, was es verpasst hat; der Tractive-Server hat alles.
  // Der Login liegt nur hier auf dem Geraet (wie das HA-Token) und geht nie heraus --
  // /api/tractive/status sagt nur, OB einer da ist. Siehe server/tractive.js.
  const tractive = erzeugeTractive();
  const tractiveLogin = () => ({ email: store.get('tractiveEmail') || '', passwort: store.get('tractivePasswort') || '' });

  app.get('/api/tractive/status', (req, res) => {
    const l = tractiveLogin();
    res.json({ ok: true, eingerichtet: !!(l.email && l.passwort), email: l.email });
  });

  // Anmelden, Tracker holen, und erst bei Erfolg speichern -- ein falsches Passwort soll
  // nicht gespeichert werden.
  app.post('/api/tractive/login', async (req, res) => {
    const { email, passwort } = req.body || {};
    if (!email || !passwort) return res.status(400).json({ ok: false, error: 'E-Mail und Passwort erforderlich' });
    // ZWEI Schritte, und sie werden getrennt gemeldet. Vorher lagen sie in einem `try`: Ging
    // die Anmeldung durch und scheiterte danach die Trackerliste, stand trotzdem "Anmeldung
    // fehlgeschlagen" auf dem Schirm -- und wer sein Passwort kennt, sucht dann an der
    // falschen Stelle. Die Zugangsdaten werden deshalb gespeichert, sobald die ANMELDUNG
    // geklappt hat; die Liste ist der zweite Schritt und darf einzeln danebengehen.
    try {
      await tractive.anmelden(String(email), String(passwort));
    } catch (err) {
      return res.json({ ok: false, error: String(err.message || err) });
    }
    store.set('tractiveEmail', String(email));
    store.set('tractivePasswort', String(passwort));
    try {
      res.json({ ok: true, tracker: await tractive.tracker() });
    } catch (err) {
      res.json({ ok: true, tracker: [], warnung: 'Angemeldet, aber die Trackerliste kam nicht: '
        + String(err.message || err) });
    }
  });

  app.post('/api/tractive/logout', (req, res) => {
    store.delete('tractiveEmail'); store.delete('tractivePasswort');
    tractive.abmelden();
    res.json({ ok: true });
  });

  app.get('/api/tractive/trackers', async (req, res) => {
    const l = tractiveLogin();
    if (!l.email || !l.passwort) return res.json({ ok: false, error: 'Kein Tractive-Login eingerichtet' });
    try {
      await tractive.sicherstellen(l.email, l.passwort);
      res.json({ ok: true, tracker: await tractive.tracker() });
    } catch (err) {
      res.json({ ok: false, error: String(err.message || err) });
    }
  });

  // Dieselbe Form wie /api/ha/tracker-history: { ok, points: [{ lat, lon, t }] }, damit die
  // Karte beide Quellen gleich behandelt.
  app.get('/api/tractive/positions', async (req, res) => {
    const { tracker: trackerId, start, end } = req.query;
    const l = tractiveLogin();
    if (!l.email || !l.passwort) return res.json({ ok: false, error: 'Kein Tractive-Login eingerichtet' });
    if (!trackerId || !start || !end) return res.status(400).json({ ok: false, error: 'tracker, start und end erforderlich' });
    try {
      await tractive.sicherstellen(l.email, l.passwort);
      const punkte = await tractive.verlauf(String(trackerId), start, end);
      res.json({ ok: true, points: punkte });
    } catch (err) {
      res.json({ ok: false, error: String(err.message || err) });
    }
  });

  // Neues Dashboard anlegen. Drei Arten, und nur die ersten beiden werden eingerichtet:
  //   cards   -- das Kartenraster, wie bisher
  //   tracker -- Standort und Verlauf eines device_tracker (z.B. ein GPS-Halsband)
  //   status  -- die Uebersicht der ueberwachten Dienste; sie sucht sie SELBST und hat
  //              deshalb kein Layout und keine Einstellungen (siehe DASHBOARD_ARTEN).
  app.post('/api/dashboards', (req, res) => {
    const { name, type, trackerEntity } = req.body || {};
    const list = store.get('dashboards') || [];
    const id = 'db_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const entry = { id, name: (name || 'Dashboard').trim() || 'Dashboard', type: DASHBOARD_ARTEN.includes(type) ? type : 'cards', layout: [] };
    if (entry.type === 'tracker') entry.trackerEntity = trackerEntity || '';
    list.push(entry);
    store.set('dashboards', list);
    res.json({ ok: true, id });
  });

  // Bestehendes Dashboard speichern (Name, Karten-Layout, und/oder Tracker-Einstellungen)
  app.post('/api/dashboards/:id', (req, res) => {
    const list = store.get('dashboards') || [];
    const idx = list.findIndex(x => x.id === req.params.id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Dashboard nicht gefunden' });
    const { name, layout, trackerEntity, trackerBatteryEntity, trackerTractiveId, trackerIconDataUrl, trackerDefaultZoom, trackerShowZones, trackerAutoCenter } = req.body || {};
    // Durch dieselbe Funktion wie in der Anzeige: Gespeichert wird nur, was sie versteht.
    if (req.body && req.body.statusEinstellungen !== undefined) {
      list[idx].statusEinstellungen = statusEinstellungen(req.body.statusEinstellungen);
    }
    if (name !== undefined) list[idx].name = name;
    if (layout !== undefined) list[idx].layout = layout;
    if (trackerEntity !== undefined) list[idx].trackerEntity = trackerEntity;
    if (trackerBatteryEntity !== undefined) list[idx].trackerBatteryEntity = trackerBatteryEntity;
    if (trackerTractiveId !== undefined) list[idx].trackerTractiveId = trackerTractiveId;
    if (trackerIconDataUrl !== undefined) list[idx].trackerIconDataUrl = trackerIconDataUrl;
    if (trackerDefaultZoom !== undefined) list[idx].trackerDefaultZoom = trackerDefaultZoom;
    if (trackerShowZones !== undefined) list[idx].trackerShowZones = trackerShowZones;
    if (trackerAutoCenter !== undefined) list[idx].trackerAutoCenter = trackerAutoCenter;
    store.set('dashboards', list);
    res.json({ ok: true });
    if (onConfigSaved) onConfigSaved();
  });

  app.post('/api/dashboards/:id/delete', (req, res) => {
    const list = (store.get('dashboards') || []).filter(x => x.id !== req.params.id);
    store.set('dashboards', list);
    res.json({ ok: true });
    if (onConfigSaved) onConfigSaved();
  });

  // --- Zustandsaenderungen sofort weiterreichen -------------------------------------------------
  //
  // Die Anzeige fragt die Zustaende ohnehin regelmaessig ab. Das ist das Netz; hier kommt die
  // Abkuerzung: Aendert jemand etwas in der Home-Assistant-App, weiss das Panel es in
  // Sekundenbruchteilen statt beim naechsten Abruf.
  //
  // Weitergereicht wird ueber Server-Sent Events, nicht ueber einen zweiten WebSocket: Die
  // Anzeige spricht ohnehin nur HTTP mit diesem Server, EventSource verbindet sich nach einem
  // Abbruch von selbst wieder, und es geht nur in eine Richtung -- mehr braucht es nicht.

  const liveHoerer = new Set();

  // Wie lange die Tore zum Oeffnen und Schliessen brauchen -- gemessen beim ersten Durchlauf.
  //
  // Hier und nicht in der Anzeige: Dieser Server haelt die Verbindung zu Home Assistant
  // dauerhaft offen, die Anzeige nicht. Nachts ist das Panel aus, und genau dann faehrt ein
  // Hoftor am ehesten. Eine Messung, die nur zustande kaeme, wenn jemand hinsieht, kaeme nie
  // zustande.
  const torBeobachter = new TorBeobachter({
    laden: () => store.get('torZeiten') || {},
    speichern: (alle) => store.set('torZeiten', alle)
  });

  const haLive = new HaLive({
    getConfig: () => ({ haUrl: store.get('haUrl'), token: store.get('token') }),
    onAenderung: (aenderung) => {
      // Tore: aus den Zustandswechseln die Fahrzeiten lernen.
      try {
        if (torBeobachter.gemeldet(aenderung.entity_id, aenderung.state)) {
          console.log('[Tor] ' + aenderung.entity_id + ': ' + JSON.stringify((store.get('torZeiten') || {})[aenderung.entity_id]));
        }
      } catch (e) { /* eine misslungene Messung darf die Anzeige nicht aufhalten */ }

      const zeile = 'data: ' + JSON.stringify(aenderung) + '\n\n';
      for (const res of liveHoerer) {
        try { res.write(zeile); } catch (e) { liveHoerer.delete(res); }
      }
    },
    onStatus: (verbunden) => {
      // Frisch verbunden: Die Namen aus der Entitaetsregistrierung holen. Sie aendern sich fast
      // nie, deshalb einmal je Verbindung und nicht auf Zuruf.
      if (verbunden) namenHolen();
      const zeile = 'event: status\ndata: ' + JSON.stringify({ verbunden }) + '\n\n';
      for (const res of liveHoerer) {
        try { res.write(zeile); } catch (e) { liveHoerer.delete(res); }
      }
    },
    log: (text) => console.log('[HA-Live] ' + text)
  });
  haLive.start();

  // --- Die kurzen Namen der Entitaeten ----------------------------------------------------------
  //
  // Ueber REST liefert Home Assistant nur `friendly_name` -- und der enthaelt bei den meisten
  // Integrationen den Geraetenamen davor: "Ecowitt Sensor 11DC2 Solar Radiation". Auf einer
  // Karte, die zwei Zentimeter breit ist, steht davon die Haelfte.
  //
  // Den kurzen Namen ("Solar Radiation") kennt nur die Entitaetsregistrierung, und die gibt es
  // ausschliesslich ueber die WebSocket-Verbindung. Die steht ohnehin.
  //
  // Kein Store, nur Speicher: Ein Name von gestern ist kein Schaden, aber auch kein Gewinn --
  // und nach einem Neustart ist die Verbindung binnen Sekunden wieder da.
  let entitaetsNamen = null;

  async function namenHolen() {
    try {
      const liste = await haLive.befehl('config/entity_registry/list');
      if (!Array.isArray(liste)) return;
      const zu = {};
      liste.forEach((e) => {
        if (!e || !e.entity_id) return;
        // `name` ist der selbst vergebene Name, `original_name` der der Integration. Der selbst
        // vergebene gewinnt -- wer eine Entitaet umbenennt, will das auch hier sehen.
        const n = (e.name || e.original_name || '').trim();
        if (n) zu[e.entity_id] = n;
      });
      entitaetsNamen = zu;
      console.log('[HA-Live] ' + Object.keys(zu).length + ' Entitaetsnamen geholt');
    } catch (err) {
      // Ohne Administratorrechte lehnt Home Assistant die Registrierung ab. Kein Beinbruch:
      // Dann bleibt es bei friendly_name, so wie es vorher war.
      entitaetsNamen = null;
      console.log('[HA-Live] Entitaetsnamen nicht verfuegbar: ' + String(err.message || err));
    }
  }

  // --- Das Windows-Hintergrundbild --------------------------------------------------------------
  //
  // Gezeichnet wird es in der Anzeige (dort liegen Farben, Schrift und die Groesse des Panels),
  // gespeichert hier. Zwei Fassungen: die normale und eine mit dem Hinweis, dass gerade ein
  // Update laeuft. Sie werden gebraucht, wenn die App gerade NICHT laeuft -- dann kann sie
  // nichts mehr zeichnen.
  function hintergrundPfad(art) {
    return path.join(bgDir(), art === 'wartung' ? 'desktop-wartung.png' : 'desktop.png');
  }

  app.post('/api/hintergrund', (req, res) => {
    const { normal, wartung } = req.body || {};
    const schreiben = (dataUrl, art) => {
      const m = dataUrl && String(dataUrl).match(/^data:image\/png;base64,(.+)$/);
      if (!m) return false;
      fs.writeFileSync(hintergrundPfad(art), Buffer.from(m[1], 'base64'));
      return true;
    };
    try {
      const a = schreiben(normal, 'normal');
      const b = schreiben(wartung, 'wartung');
      if (!a || !b) return res.status(400).json({ ok: false, error: 'PNG erwartet' });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err) });
    }
  });

  // Die gemessenen Fahrzeiten. Die Anzeige richtet ihre Animation danach aus.
  app.get('/api/tor-zeiten', (req, res) => {
    res.json({ ok: true, zeiten: store.get('torZeiten') || {} });
  });

  app.get('/api/ha/namen', (req, res) => {
    res.json({ ok: true, namen: entitaetsNamen || {} });
  });

  app.get('/api/ha/live', (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      // Ohne das puffert mancher Zwischenspeicher den Strom und nichts kommt an.
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();
    // Sofort sagen, woran man ist -- sonst weiss die Anzeige nicht, ob sie sich auf die
    // Verbindung verlassen kann und wie oft sie selbst abfragen muss.
    res.write('event: status\ndata: ' + JSON.stringify({ verbunden: haLive.istVerbunden() }) + '\n\n');
    liveHoerer.add(res);
    req.on('close', () => liveHoerer.delete(res));
  });

  // --- Dashboards aus- und eingeben ------------------------------------------------------------
  //
  // Eine Datei, die man weitergeben, sichern und in einem Chatfenster bearbeiten kann. Das
  // Format und die Gruende stehen in server/dashboard-austausch.js.

  app.get('/api/dashboards/:id/export', (req, res) => {
    const list = store.get('dashboards') || [];
    const d = list.find(x => x.id === req.params.id);
    if (!d) return res.status(404).json({ ok: false, error: 'Dashboard nicht gefunden' });
    const { datei, hinweise } = austausch.exportieren(d, CARD_TYPES);
    res.json({ ok: true, datei, hinweise });
  });

  // Das Hauptdashboard liegt nicht in der Dashboard-Liste, sondern als 'layout' in der
  // Konfiguration. Fuer den Export ist das ein Sonderfall, sonst waere ausgerechnet das
  // wichtigste Dashboard das einzige, das man nicht mitnehmen kann.
  app.get('/api/dashboard-haupt/export', (req, res) => {
    const d = { name: store.get('title') || 'Hauptdashboard', type: 'cards', layout: store.get('layout') || [] };
    const { datei, hinweise } = austausch.exportieren(d, CARD_TYPES);
    res.json({ ok: true, datei, hinweise });
  });

  // Der Pfad heisst BEWUSST nicht /api/dashboards/import: Darueber steht
  // app.post('/api/dashboards/:id'), Express nimmt die erste passende Route, und "import"
  // waere fuer sie eine Dashboard-Kennung. Genau das ist in 1.10.0 passiert -- jeder Import
  // antwortete "Dashboard nicht gefunden". Ein Pfad, der gar nicht erst kollidieren kann, ist
  // haltbarer als eine bestimmte Reihenfolge, die beim naechsten Einfuegen wieder kippt.
  app.post('/api/dashboard-import', (req, res) => {
    const ergebnis = austausch.importieren(req.body && req.body.datei, CARD_TYPES);
    if (!ergebnis.ok) return res.status(400).json({ ok: false, fehler: ergebnis.fehler, warnungen: ergebnis.warnungen });
    const list = store.get('dashboards') || [];
    const id = 'db_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    list.push(Object.assign({ id }, ergebnis.dashboard));
    store.set('dashboards', list);
    res.json({ ok: true, id, name: ergebnis.dashboard.name, anzahl: ergebnis.dashboard.layout.length, warnungen: ergebnis.warnungen });
    if (onConfigSaved) onConfigSaved();
  });

  // Die Anleitung auch einzeln -- wer ein Dashboard von Grund auf schreiben lassen will,
  // braucht sie, ohne vorher eines exportiert zu haben.
  app.get('/api/dashboard-format', (req, res) => {
    res.json({ ok: true, format: austausch.FORMAT, version: austausch.VERSION, anleitung: austausch.anleitung(CARD_TYPES) });
  });

  // Liest HA's Energie-Dashboard-Konfiguration aus (Netz-/Solar-/Batterie-Entitaeten,
  // wie im "Einstellungen -> Dashboards -> Energie" von HA hinterlegt) und schlaegt
  // daraus passende Live-Leistungssensoren vor. Bewusst best-effort: HA erlaubt hier
  // pro Quelle mehrere Statistik-IDs, wir nehmen jeweils die erste sinnvolle.
  app.get('/api/ha/energy-prefs', async (req, res) => {
    const haUrl = req.query.haUrl || store.get('haUrl');
    const token = req.query.token || store.get('token');
    if (!haUrl || !token) return res.status(400).json({ ok: false, error: 'nicht konfiguriert' });
    try {
      const prefs = await haWebsocketCommand(haUrl, token, { type: 'energy/get_prefs' });
      const sources = prefs.energy_sources || [];
      const gridSource = sources.find(s => s.type === 'grid');
      const solarSources = sources.filter(s => s.type === 'solar');
      const batterySources = sources.filter(s => s.type === 'battery');

      const gridConsumption = gridSource && gridSource.flow_from && gridSource.flow_from[0]
        ? gridSource.flow_from[0].stat_energy_from : '';
      const gridReturn = gridSource && gridSource.flow_to && gridSource.flow_to[0]
        ? gridSource.flow_to[0].stat_energy_to : '';
      const solar = solarSources[0] ? solarSources[0].stat_energy_from : '';
      const batteryIn = batterySources[0] ? batterySources[0].stat_energy_to : '';
      const batteryOut = batterySources[0] ? batterySources[0].stat_energy_from : '';

      res.json({
        ok: true,
        gridConsumption, gridReturn, solar, batteryIn, batteryOut,
        raw: prefs // fuer Debug-Zwecke, falls die Zuordnung nicht passt
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err) });
    }
  });

  function bgDir() { return path.dirname(store.path); }

  // --- Foto-Bereich-Karte: eigenes Bild pro Karte -- Karten-ID (z.B. "photo:1712345678") wird fuer den Dateinamen bereinigt.
  function photoCardFilePath(cardId, ext) {
    const safeId = String(cardId).replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(bgDir(), 'photo-card-' + safeId + ext);
  }

  app.post('/api/photo-card/:cardId/background', (req, res) => {
    const cardId = req.params.cardId;
    const { dataUrl } = req.body || {};
    const match = dataUrl && dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/);
    if (!match) return res.status(400).json({ ok: false, error: 'Ungültiges Bildformat (JPEG, PNG oder WEBP erwartet)' });
    try {
      const oldExt = store.get('photoCardExt:' + cardId);
      if (oldExt) { try { fs.unlinkSync(photoCardFilePath(cardId, oldExt)); } catch (e) { /* gab es evtl. nicht mehr */ } }
      const ext = '.' + (match[1] === 'jpeg' ? 'jpg' : match[1]);
      fs.writeFileSync(photoCardFilePath(cardId, ext), Buffer.from(match[2], 'base64'));
      store.set('photoCardExt:' + cardId, ext);
      store.set('photoCardVersion:' + cardId, Date.now());
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err.message || err) });
    }
  });

  app.get('/api/photo-card/:cardId/background', (req, res) => {
    const cardId = req.params.cardId;
    const ext = store.get('photoCardExt:' + cardId);
    if (!ext) return res.status(404).end();
    const filePath = photoCardFilePath(cardId, ext);
    if (!fs.existsSync(filePath)) return res.status(404).end();
    res.sendFile(filePath);
  });

  app.post('/api/photo-card/:cardId/background/remove', (req, res) => {
    const cardId = req.params.cardId;
    const ext = store.get('photoCardExt:' + cardId);
    if (ext) { try { fs.unlinkSync(photoCardFilePath(cardId, ext)); } catch (e) { /* gab es evtl. nicht mehr */ } }
    store.delete('photoCardExt:' + cardId);
    store.delete('photoCardVersion:' + cardId);
    res.json({ ok: true });
  });

  // --- Design-Import: eine JSON-Datei kann Farben UND Formen/Abstaende auf einen Schlag
  // ersetzen (statt alles einzeln einzustellen). Erwartetes Format siehe design-import.html
  // (Felder fuer dark/light je Farbe, plus cardRadius/cardShadow). Wird nur grob auf Struktur
  // geprueft -- die eigentlichen Werte landen 1:1 als CSS-Variablen im Client.
  const THEME_KEYS = ['bg', 'surface', 'panel2', 'cardBorder', 'text', 'muted'];
  function validTheme(t) {
    if (!t || typeof t !== 'object') return false;
    if (!t.dark || !t.light) return false;
    for (const mode of [t.dark, t.light]) {
      if (typeof mode !== 'object') return false;
      for (const k of THEME_KEYS) if (typeof mode[k] !== 'string') return false;
    }
    // Alles ab hier ist optional (Glas-Effekt + generisches Escape-Hatch fuer komplexere
    // Designs) -- wird nur auf Typ geprueft, wenn ueberhaupt vorhanden.
    const OPTIONAL_STRING_KEYS = ['cardRadius', 'cardShadow', 'cardBlur', 'cardSaturate',
      'cardHighlight', 'cardHighlightSide', 'pageBgImage', 'pageBgGradient', 'extraCss', 'name'];
    for (const k of OPTIONAL_STRING_KEYS) if (t[k] !== undefined && typeof t[k] !== 'string') return false;
    if (typeof t.extraCss === 'string' && t.extraCss.length > 20000) return false; // grobe Notbremse
    return true;
  }

  app.post('/api/theme/import', (req, res) => {
    const theme = req.body;
    if (!validTheme(theme)) {
      return res.status(400).json({ ok: false, error: 'Ungültiges Design-Format – dark/light mit bg, surface, panel2, cardBorder, text, muted (alle als Text) erforderlich.' });
    }
    store.set('customTheme', theme);
    res.json({ ok: true });
  });

  app.post('/api/theme/reset', (req, res) => {
    store.delete('customTheme');
    res.json({ ok: true });
  });

  // Der HTTP-Server haengt am app-Objekt, damit Tests ihn wieder schliessen koennen -- ohne das
  // bleibt der Node-Prozess nach einem Test ewig offen. Fuer die Live-Verbindung gilt dasselbe:
  // Sie versucht sonst im Hintergrund weiter, Home Assistant zu erreichen.
  app.server = app.listen(port, '0.0.0.0', () => {
    console.log(`Setup-Server laeuft auf Port ${port}`);
  });

  app.haLive = haLive;
  return app;
}

module.exports = { GESUNDHEIT_PFAD, startServer };
