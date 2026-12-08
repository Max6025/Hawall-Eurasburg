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
$ende = (Get-Date).AddSeconds(100)
while ((Get-Date) -lt $ende) {
  Start-Sleep -Seconds 5
  $neu = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'Hawall Eurasburg.exe' -and $_.CommandLine -match '--type=renderer' } | Select-Object -First 1
  $lebtAlt = [bool](Get-Process -Id $alt -ErrorAction SilentlyContinue)
  if ($neu -and $neu.ProcessId -ne $alt -and -not $lebtAlt) {
    "{0} Der alte Prozess ist weg, ein neuer Renderer laeuft ({1}). Der Waechter hat eingegriffen." -f (Get-Date).ToString('HH:mm:ss'), $neu.ProcessId
    exit 0
  }
}
"{0} Nach 100 Sekunden haengt der alte Prozess immer noch -- der Waechter hat NICHT eingegriffen." -f (Get-Date).ToString('HH:mm:ss')
exit 2
