# Macht windows-updates-aus.ps1 rueckgaengig: Richtlinien weg, Dienste auf den Stand von
# vorher, Aufgaben wieder an. Danach laesst sich Windows wie gewohnt aktualisieren.
#   powershell -NoProfile -ExecutionPolicy Bypass -File windows-updates-an.ps1
$ErrorActionPreference = 'Continue'
$merkdatei = Join-Path $env:ProgramData 'hawall-updates-vorher.json'
$vorgabe = @{ wuauserv = 3; UsoSvc = 2; DoSvc = 2; WaaSMedicSvc = 3 }
$vorher = $vorgabe
if (Test-Path $merkdatei) {
  $gelesen = Get-Content $merkdatei -Raw | ConvertFrom-Json
  $vorher = @{}
  foreach ($d in $vorgabe.Keys) { $vorher[$d] = if ($null -ne $gelesen.$d) { $gelesen.$d } else { $vorgabe[$d] } }
}

Remove-Item 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' -Recurse -Force -ErrorAction SilentlyContinue
Remove-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\WindowsStore' -Name AutoDownload -ErrorAction SilentlyContinue
Remove-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization' -Name DODownloadMode -ErrorAction SilentlyContinue

foreach ($d in $vorher.Keys) {
  try { Set-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Services\$d" -Name Start -Value $vorher[$d] -ErrorAction Stop }
  catch { Write-Output "Dienst $d liess sich nicht freigeben: $($_.Exception.Message)" }
}
foreach ($p in '\Microsoft\Windows\UpdateOrchestrator\', '\Microsoft\Windows\WindowsUpdate\', '\Microsoft\Windows\WaaSMedic\', '\Microsoft\Windows\InstallService\') {
  Get-ScheduledTask -TaskPath $p -ErrorAction SilentlyContinue | ForEach-Object {
    try { $_ | Enable-ScheduledTask -ErrorAction Stop | Out-Null } catch { }
  }
}
Get-ScheduledTask -TaskPath '\Microsoft\Windows\Application Experience\' -ErrorAction SilentlyContinue |
  Where-Object { $_.TaskName -like 'Microsoft Compatibility Appraiser*' -or $_.TaskName -eq 'PcaPatchDbTask' } |
  ForEach-Object { try { $_ | Enable-ScheduledTask -ErrorAction Stop | Out-Null } catch { } }
Start-Service UsoSvc -ErrorAction SilentlyContinue
Write-Output 'Windows-Update ist wieder freigegeben. Einstellungen > Windows Update > Nach Updates suchen.'
