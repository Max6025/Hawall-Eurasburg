const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('wallApi', {
  reloadView: () => ipcRenderer.invoke('reload-view'),
  // Das Lebenszeichen der Anzeige an den Waechter im Hauptprozess (control/anzeigewaechter.js).
  // `send`, nicht `invoke`: Es wartet niemand auf eine Antwort, und ein haengender Hauptprozess
  // soll die Seite nicht mit offenen Versprechen fuellen.
  lebenszeichen: (d) => ipcRenderer.send('anzeige-lebenszeichen', {
    bild: !!(d && d.bild), sichtbar: !(d && d.sichtbar === false)
  }),
  setBrightness: (percent) => ipcRenderer.invoke('set-brightness', percent),
  // Nur ANHEBEN, nie senken -- siehe control/lautstaerke.js. Der Warnton nuetzt nichts, wenn
  // das Geraet stumm an der Wand haengt.
  systemLautstaerkeAnheben: (prozent) => ipcRenderer.invoke('system-lautstaerke-anheben', prozent),
  // Windows-Hintergrund setzen -- sichtbar nur waehrend eines Updates, wenn die App weg ist.
  desktopHintergrundSetzen: (art) => ipcRenderer.invoke('desktop-hintergrund-setzen', art),
  // Panelsteuerung: Zustand abfragen, Zustandswechsel abonnieren, Wartung ausloesen.
  getControlState: () => ipcRenderer.invoke('get-control-state'),
  // Der Wartungs-Ausstieg: pausiert den Waechter UND blendet die Taskleiste ein. Beides
  // zusammen, weil eine Taskleiste auf einem Panel, das sich in fuenf Sekunden abschaltet,
  // nichts nuetzt -- siehe controller.wartung().
  wartungAnfordern: (minutes) => ipcRenderer.invoke('wartung-anfordern', minutes),
  onControlState: (callback) => {
    const handler = (event, state) => callback(state);
    ipcRenderer.on('control-state', handler);
    return () => ipcRenderer.removeListener('control-state', handler);
  }
});
