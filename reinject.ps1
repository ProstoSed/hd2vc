# HD2VC auto-reinject hook.
# Master copy of HD2VC lives OUTSIDE the Arsenal install dir (survives Arsenal's
# RMDir /r $INSTDIR wipe on update). This script mirrors the master into the install
# dir and re-applies the app.asar injection whenever it is missing (i.e. after an update).
# Registered as a Scheduled Task (logon + hourly). Idempotent + cheap when nothing to do.

$ErrorActionPreference = 'Stop'
$Master  = $PSScriptRoot                       # this script's folder (master copy)

# --- locate the HD2Arsenal install root (no hardcoded path) ---
function Find-ArsenalRoot {
  # 1. registry uninstall entry (electron-builder NSIS writes one)
  $hives = @(
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
  )
  foreach ($h in $hives) {
    foreach ($k in (Get-ItemProperty $h -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'HD2Arsenal' })) {
      $cand = $null
      if ($k.InstallLocation) { $cand = $k.InstallLocation.Trim('"') }
      elseif ($k.DisplayIcon) { $cand = Split-Path ($k.DisplayIcon.Trim('"').Split(',')[0]) }
      elseif ($k.UninstallString) { $cand = Split-Path ($k.UninstallString.Trim('"')) }
      if ($cand -and (Test-Path (Join-Path $cand 'HD2Arsenal.exe'))) { return $cand }
    }
  }
  # 2. fallback: sibling folder next to the master copy
  $sib = Join-Path (Split-Path $Master) 'HD2Arsenal'
  if (Test-Path (Join-Path $sib 'HD2Arsenal.exe')) { return $sib }
  return $null
}

$Arsenal = Find-ArsenalRoot
$Exe     = if ($Arsenal) { Join-Path $Arsenal 'HD2Arsenal.exe' } else { $null }
$Res     = Join-Path $Arsenal 'resources'
$Dest    = Join-Path $Arsenal 'HD2VC'          # working copy inside install dir
$LogDir  = Join-Path $Master 'state'
$Log     = Join-Path $LogDir 'reinject.log'

if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Force $LogDir | Out-Null }
function Note($m) { ("{0}  {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) | Tee-Object -FilePath $Log -Append }

try {
  if (-not $Exe -or -not (Test-Path $Exe)) { Note "HD2Arsenal install not found (registry + sibling probe failed) - skip."; return }
  Note "Arsenal root: $Arsenal"

  # injected? both the extracted app/ folder and the original-asar backup must exist
  $injected = (Test-Path (Join-Path $Res 'app.asar.bak')) -and (Test-Path (Join-Path $Res 'app'))
  $haveCopy = Test-Path (Join-Path $Dest 'inject\apply_integration.js')

  if ($injected -and $haveCopy) { Note "OK (already injected, copy present) - nothing to do."; return }

  Note "reinject needed (injected=$injected copy=$haveCopy)."

  # don't touch app.asar while Arsenal is running (it is memory-mapped / locked)
  if (Get-Process HD2Arsenal -ErrorAction SilentlyContinue) {
    Note "Arsenal is RUNNING - deferring reinject until it closes."
    return
  }

  # 1. mirror master -> install\HD2VC (exclude vcs + runtime state)
  Note "mirroring master -> $Dest"
  & robocopy $Master $Dest /MIR /XD ".git" "state" /XF "reinject.ps1" /NFL /NDL /NJH /NJS /R:1 /W:1 | Out-Null
  if ($LASTEXITCODE -ge 8) { Note "robocopy FAILED (exit $LASTEXITCODE)"; return }

  # 2. re-apply injection using Arsenal's own Electron as the Node runtime (no Node needed)
  Note "applying injection via Arsenal Electron"
  $env:ELECTRON_RUN_AS_NODE = '1'; $env:ELECTRON_NO_ASAR = '1'
  $apply = Join-Path $Dest 'inject\apply_integration.js'
  $out = & $Exe $apply 2>&1 | Out-String
  $env:ELECTRON_RUN_AS_NODE = $null; $env:ELECTRON_NO_ASAR = $null
  $out.TrimEnd().Split("`n") | ForEach-Object { Note ("  " + $_.Trim()) }

  if ((Test-Path (Join-Path $Res 'app.asar.bak')) -and (Test-Path (Join-Path $Res 'app'))) {
    Note "DONE - injection restored."
  } else {
    Note "WARN - injection markers missing after apply; check output above."
  }
}
catch { Note ("ERROR: " + $_.Exception.Message) }
