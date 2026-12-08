# Haelt den Prozess der Anzeige (Renderer) an -- zum NACHSTELLEN eines Haengers am Geraet.
#
# Der Waechter (control/anzeigewaechter.js) muss das nach rund 45 Sekunden bemerken, den Prozess
# beenden und das Dashboard neu laden. Dieses Skript wartet und sagt, ob das geschehen ist.
# Aufruf auf dem Panel:  powershell -NoProfile -ExecutionPolicy Bypass -File anzeige-anhalten.ps1
#
# Es gibt dafuer bewusst KEINE Route im Setup-Server: Ein Befehl "Wand einfrieren", den jedes
# Geraet im Netz schicken kann, waere ein Geschenk an den Falschen.
$ErrorActionPreference = 'Stop'
Add-Type -Namespace Hawall -Name Kern -MemberDefinition @'
[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(System.IntPtr h);
[DllImport("kernel32.dll")] public static extern System.IntPtr OpenProcess(int zugriff, bool erben, int pid);
[DllImport("kernel32.dll")] public static extern bool CloseHandle(System.IntPtr h);
'@
$r = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'Hawall Eurasburg.exe' -and $_.CommandLine -match '--type=renderer' } | Select-Object -First 1
if (-not $r) { 'Kein Renderer gefunden.'; exit 1 }
$alt = $r.ProcessId
$h = [Hawall.Kern]::OpenProcess(0x0800, $false, $alt)   # PROCESS_SUSPEND_RESUME
if ($h -eq [IntPtr]::Zero) { 'Der Prozess liess sich nicht oeffnen.'; exit 1 }
$e = [Hawall.Kern]::NtSuspendProcess($h)
[void][Hawall.Kern]::CloseHandle($h)
"{0} Renderer {1} angehalten (Ergebnis {2}). Warte auf den Waechter ..." -f (Get-Date).ToString('HH:mm:ss'), $alt, $e
$start = Get-Date
$ende = $start.AddSeconds(150)
$altWeg = $false
while ((Get-Date) -lt $ende) {
  Start-Sleep -Seconds 3
  $sek = [int]((Get-Date) - $start).TotalSeconds
  $haupt = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'Hawall Eurasburg.exe' -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
  $neu = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'Hawall Eurasburg.exe' -and $_.CommandLine -match '--type=renderer' -and $_.ProcessId -ne $alt } | Select-Object -First 1
  if (-not $altWeg -and -not (Get-Process -Id $alt -ErrorAction SilentlyContinue)) { $altWeg = $true; "nach {0,3} s: der angehaltene Prozess ist beendet" -f $sek }
  if ($neu) {
    "nach {0,3} s: ein neuer Renderer laeuft ({1}); Hauptprozess gestartet {2}" -f $sek, $neu.ProcessId, $haupt.CreationDate.ToString('HH:mm:ss')
    exit 0
  }
}
"Nach 150 Sekunden laeuft kein neuer Renderer -- der Waechter hat es NICHT behoben."
exit 2
