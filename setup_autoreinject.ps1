# One-time setup for HD2VC "stay-installed" mode.
# Registers a Scheduled Task that runs reinject.ps1 (logon + hourly), so the HD2VC panel is
# automatically re-applied after every HD2Arsenal update without any manual step.
#
# PREREQUISITE: this folder (the HD2VC master copy) must live OUTSIDE the HD2Arsenal install
# directory, because Arsenal's updater does `RMDir /r` on its whole install dir. A folder next
# to HD2Arsenal (e.g. ...\Games\HD2VC-src) is fine. The folder must already contain the fetched
# tools/ + upstream sources (run install.bat once first, then move/copy this folder out).
#
#   powershell -ExecutionPolicy Bypass -File setup_autoreinject.ps1

$ErrorActionPreference = 'Stop'
$Master = $PSScriptRoot
$Hook   = Join-Path $Master 'reinject.ps1'
$Task   = 'HD2VC-AutoReinject'

if (-not (Test-Path $Hook)) { Write-Error "reinject.ps1 not found next to this script ($Master)."; exit 1 }

# warn if the master sits inside an Arsenal install (it will be wiped on update)
if (Test-Path (Join-Path (Split-Path $Master) 'HD2Arsenal.exe')) {
  Write-Warning "This folder is INSIDE the HD2Arsenal install dir - it will be deleted on the next Arsenal update."
  Write-Warning "Move this folder somewhere outside (e.g. a sibling folder) and re-run, or the auto-reinject master won't survive."
}

$action    = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Hook`""
$tLogon    = New-ScheduledTaskTrigger -AtLogOn
$tRepeat   = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(1) -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Days 3650)
$settings  = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

try { Unregister-ScheduledTask -TaskName $Task -Confirm:$false -ErrorAction Stop } catch {}
Register-ScheduledTask -TaskName $Task -Action $action -Trigger $tLogon, $tRepeat -Settings $settings -Principal $principal `
  -Description "Re-apply the HD2VC panel into HD2Arsenal after updates (master copy at $Master)." | Out-Null

Write-Host "Registered scheduled task '$Task' -> $Hook"
Write-Host "Running it once now..."
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Hook
Write-Host "Done. Log: $(Join-Path $Master 'state\reinject.log')"
