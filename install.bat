@echo off
setlocal enabledelayedexpansion
title HD2VC installer
rem ============================================================================
rem  HD2VC - installs the mod resource-version checker panel into HD2Arsenal.
rem  Works on ANY HD2Arsenal version: it injects into resources\app.asar.
rem  Re-run this after Arsenal updates (the updater restores app.asar).
rem ============================================================================

rem --- locate Arsenal root (parent of this HD2VC folder) ---
set "HD2VC=%~dp0"
set "HD2VC=%HD2VC:~0,-1%"
for %%I in ("%HD2VC%\..") do set "ROOT=%%~fI"
set "ARSENAL=%ROOT%\HD2Arsenal.exe"

echo.
echo  HD2VC root : %HD2VC%
echo  Arsenal    : %ARSENAL%
echo.

if not exist "%ARSENAL%" (
  echo  [X] HD2Arsenal.exe not found next to HD2VC folder.
  echo      Put the HD2VC folder inside your HD2Arsenal install folder and re-run.
  pause & exit /b 1
)
if not exist "%ROOT%\resources\app.asar" if not exist "%ROOT%\resources\app.asar.bak" (
  echo  [X] resources\app.asar not found - is this a real HD2Arsenal install?
  pause & exit /b 1
)

rem --- 1. download standalone tools (RaidingForPants releases) if missing ---
echo  [1/3] Checking modding tools (download if missing)...
if not exist "%HD2VC%\tools" mkdir "%HD2VC%\tools"
call :getexe  "%HD2VC%\tools\repatcher.exe"                       "https://github.com/RaidingForPants/hd2-repatcher/releases/latest/download/update_unit_mods.exe"
call :getzip  "%HD2VC%\tools\particle-modder"  particle_modder.exe "https://github.com/RaidingForPants/hd2-particle-modder/releases/latest/download/"  particle
call :getzip  "%HD2VC%\tools\audio-modder"     audio_modder.exe     "https://github.com/RaidingForPants/hd2-audio-modder/releases/latest/download/"     audio

rem --- 2. inject the panel into Arsenal (uses Arsenal's own Electron as the JS runtime; no Node needed) ---
echo  [2/3] Injecting panel into HD2Arsenal...
set ELECTRON_RUN_AS_NODE=1
set ELECTRON_NO_ASAR=1
"%ARSENAL%" "%HD2VC%\inject\apply_integration.js"
set ELECTRON_RUN_AS_NODE=
set ELECTRON_NO_ASAR=
if errorlevel 1 ( echo  [X] injection failed & pause & exit /b 1 )

rem --- 3. Python deps + upstream sources for the one-click Fix buttons (optional) ---
echo  [3/3] Setting up one-click Fix support (Python)...
where python >nul 2>nul
if %errorlevel%==0 (
  python -m pip install --quiet lz4 >nul 2>nul
  echo      fetching upstream migrator sources (RaidingForPants, fetched not bundled)...
  python "%HD2VC%\inject\fetch_upstream.py"
  echo      Python OK - Fix buttons enabled.
) else (
  echo      Python NOT found. Panel / checks / tool launchers work WITHOUT Python.
  echo      The one-click "Fix" buttons need Python 3 + lz4: install from python.org,
  echo      then re-run this installer ^(it will fetch the migrator sources^).
)

echo.
echo  Done. Launch HD2Arsenal - the HD2VC buttons appear on the bottom bar.
echo  (Re-run this installer after any HD2Arsenal update.)
echo.
pause
exit /b 0

rem ---------------------------------------------------------------------------
:getexe
rem %1 = dest file, %2 = url
if exist %1 ( echo      have %~nx1 & exit /b 0 )
echo      downloading %~nx1 ...
curl -L -s -o %1 %2
if exist %1 ( echo      ok %~nx1 ) else ( echo      [!] failed %~nx1 )
exit /b 0

:getzip
rem %1 = dest dir, %2 = exe inside, %3 = release base url, %4 = label
if exist "%~1\%~2" ( echo      have %~4-modder & exit /b 0 )
echo      downloading %~4-modder ...
set "ZTMP=%TEMP%\hd2vc_%~4.zip"
rem releases name zips like vX.Y.Z.zip or vX.Y.Z.Windows.zip - try the GitHub API for the asset
for /f "usebackq delims=" %%U in (`powershell -NoProfile -Command "$ErrorActionPreference='SilentlyContinue'; $r=Invoke-RestMethod 'https://api.github.com/repos/RaidingForPants/hd2-%~4-modder/releases/latest'; ($r.assets ^| Where-Object { $_.name -match '\.zip$' -and $_.name -notmatch 'MacOS' } ^| Select-Object -First 1).browser_download_url"`) do set "ZURL=%%U"
if not defined ZURL ( echo      [!] no zip asset for %~4 & exit /b 0 )
curl -L -s -o "%ZTMP%" "!ZURL!"
if not exist "%~1" mkdir "%~1"
tar -xf "%ZTMP%" -C "%~1" >nul 2>nul
del "%ZTMP%" >nul 2>nul
if exist "%~1\%~2" ( echo      ok %~4-modder ) else ( echo      [!] extracted but %~2 not found - check %~1 )
set "ZURL="
exit /b 0
