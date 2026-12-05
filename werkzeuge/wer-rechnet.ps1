$t0 = Get-Date
$a = @{}; Get-Process | ForEach-Object { $a[$_.Id] = $_.CPU }
Start-Sleep -Seconds 15
$r = Get-Process | ForEach-Object { [pscustomobject]@{ Name = $_.ProcessName; Id = $_.Id; S = [math]::Round(($_.CPU - $a[$_.Id]), 1) } } | Where-Object { $_.S -gt 0.3 } | Sort-Object S -Descending | Select-Object -First 10
$r | ForEach-Object { '{0,6} s  {1} ({2})' -f $_.S, $_.Name, $_.Id }
'Prozesse: ' + (Get-Process).Count + ', powershell: ' + @(Get-Process powershell -ErrorAction SilentlyContinue).Count
'Start dieses Skripts bis zur ersten Zeile: ' + [math]::Round(($t0 - (Get-Process -Id $PID).StartTime).TotalSeconds, 1) + ' s'
