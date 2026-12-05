# Windows-Update auf dem Wandpanel abschalten -- alles, was von selbst laedt, installiert
# oder neu startet.
#
# WARUM: Am 2026-12-05 hat Windows ungefragt ein Update eingespielt und neu gestartet. Das
# Panel ist ein Anzeigegeraet an der Wand; ein Neustart zur falschen Zeit ist dort ein Ausfall.
#
# WAS DAS KOSTET: Es kommen keine Sicherheitskorrekturen fuer Windows mehr, und auch die
# Virensignaturen des Defenders kommen nicht mehr ueber diesen Weg. Wer das Geraet spaeter
# doch aktualisieren will: windows-updates-an.ps1, aktualisieren, dieses Skript wieder.
#
# Mit erhoehten Rechten ausfuehren (die SSH-Sitzung auf dem Panel hat sie):
#   powershell -NoProfile -ExecutionPolicy Bypass -File windows-updates-aus.ps1
$ErrorActionPreference = 'Continue'
$merkdatei = Join-Path $env:ProgramData 'hawall-updates-vorher.json'
$dienste = 'wuauserv', 'UsoSvc', 'DoSvc', 'WaaSMedicSvc'
$aufgabenPfade = '\Microsoft\Windows\UpdateOrchestrator\', '\Microsoft\Windows\WindowsUpdate\', '\Microsoft\Windows\WaaSMedic\', '\Microsoft\Windows\InstallService\'

# Den Stand von vorher merken -- einmal, nicht bei jedem Lauf ueberschreiben.
if (-not (Test-Path $merkdatei)) {
  $vorher = @{}
  foreach ($d in $dienste) {
    $s = Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Services\$d" -ErrorAction SilentlyContinue
    if ($s) { $vorher[$d] = $s.Start }
  }
  $vorher | ConvertTo-Json | Set-Content -Path $merkdatei -Encoding UTF8
}

function Setze($pfad, $name, $wert, $art = 'DWord') {
  if (-not (Test-Path $pfad)) { New-Item -Path $pfad -Force | Out-Null }
  Set-ItemProperty -Path $pfad -Name $name -Value $wert -Type $art
}

# 1. Richtlinien: nichts von selbst laden, nichts von selbst installieren, nie von selbst neu
#    starten, keine Treiber, kein Sprung auf eine neue Windows-Fassung.
$wu = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate'
Setze "$wu\AU" 'NoAutoUpdate' 1
Setze "$wu\AU" 'AUOptions' 2
Setze "$wu\AU" 'NoAutoRebootWithLoggedOnUsers' 1
Setze $wu 'DoNotConnectToWindowsUpdateInternetLocations' 1
Setze $wu 'DisableWindowsUpdateAccess' 1
Setze $wu 'SetDisableUXWUAccess' 1
Setze $wu 'ExcludeWUDriversInQualityUpdate' 1
$fassung = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').DisplayVersion
Setze $wu 'TargetReleaseVersion' 1
Setze $wu 'ProductVersion' 'Windows 11' 'String'
Setze $wu 'TargetReleaseVersionInfo' $fassung 'String'
Setze 'HKLM:\SOFTWARE\Policies\Microsoft\WindowsStore' 'AutoDownload' 2
Setze 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization' 'DODownloadMode' 0

# 2. Dienste anhalten und sperren. Ueber die Registrierung, weil Windows den Starttyp des
#    Reparaturdienstes (WaaSMedicSvc) ueber die Dienstverwaltung nicht aendern laesst.
#
#    WICHTIG: Die Dienstverwaltung liest diese Werte erst beim naechsten Start von Windows.
#    Bis dahin lassen sich die Dienste noch starten -- beim ersten Einsatz am 2026-12-05 hat
#    ein Gegentest mit `sc start` zwei von ihnen prompt wieder angeworfen. Also: nach diesem
#    Skript das Geraet neu starten, und die Sperre mit `sc qc <dienst>` LESEN, nie mit
#    `sc start` ausprobieren.
foreach ($d in $dienste) {
  Stop-Service -Name $d -Force -ErrorAction SilentlyContinue
  try { Set-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Services\$d" -Name Start -Value 4 -ErrorAction Stop }
  catch { Write-Output "Dienst $d liess sich nicht sperren: $($_.Exception.Message)" }
}

# 3. Die geplanten Aufgaben, die Update und Neustart anstossen.
foreach ($p in $aufgabenPfade) {
  Get-ScheduledTask -TaskPath $p -ErrorAction SilentlyContinue | ForEach-Object {
    $name = $_.TaskName   # im catch ist $_ der Fehler, nicht mehr die Aufgabe
    try { $_ | Disable-ScheduledTask -ErrorAction Stop | Out-Null }
    catch { Write-Output "Aufgabe $name liess sich nicht abschalten (von Windows geschuetzt)" }
  }
}

# 3b. Der Kompatibilitaetspruefer (CompatTelRunner.exe). Er bewertet das Geraet fuer das
#     naechste Funktionsupdate und rechnete nach dem Update vom 2026-12-05 dauernd mit --
#     40 % eines Kerns auf einem Geraet, das zwei hat. Ohne Updates gibt es nichts zu bewerten.
Get-ScheduledTask -TaskPath '\Microsoft\Windows\Application Experience\' -ErrorAction SilentlyContinue |
  Where-Object { $_.TaskName -like 'Microsoft Compatibility Appraiser*' -or $_.TaskName -eq 'PcaPatchDbTask' } |
  ForEach-Object {
    $name = $_.TaskName
    try { $_ | Disable-ScheduledTask -ErrorAction Stop | Out-Null }
    catch { Write-Output "Aufgabe $name liess sich nicht abschalten" }
  }
Stop-Process -Name CompatTelRunner -Force -ErrorAction SilentlyContinue

# 4. Bericht: was jetzt gilt.
Write-Output '--- Stand ---'
foreach ($d in $dienste) {
  $s = Get-Service -Name $d -ErrorAction SilentlyContinue
  $start = (Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Services\$d" -ErrorAction SilentlyContinue).Start
  Write-Output ("{0,-14} {1,-8} Starttyp {2} (4 = gesperrt)" -f $d, $s.Status, $start)
}
$an = @(foreach ($p in $aufgabenPfade) { Get-ScheduledTask -TaskPath $p -ErrorAction SilentlyContinue | Where-Object State -ne 'Disabled' })
Write-Output ("Aufgaben noch aktiv: {0} {1}" -f $an.Count, (($an | ForEach-Object TaskName) -join ', '))
Write-Output ("Richtlinie NoAutoUpdate: {0}" -f (Get-ItemProperty "$wu\AU").NoAutoUpdate)
Write-Output 'Jetzt das Geraet neu starten -- erst danach gilt die Sperre der Dienste.'
