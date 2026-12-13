# Starts the HuddlePilot server (if it isn't already running) and then Pilot, hidden.
# This is what runs at Windows login once install-startup.ps1 has been run.
param([string]$ApiBase = "http://localhost:3000", [string]$Hotkey = "Ctrl+Alt+P", [switch]$BriefOnStart)

$repo = Split-Path $PSScriptRoot -Parent
$log = Join-Path $repo "data\server.log"
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null

$up = $false
try { Invoke-RestMethod "$ApiBase/api/jarvis/briefing" -TimeoutSec 5 | Out-Null; $up = $true } catch {}
if (-not $up) {
    Start-Process -FilePath "cmd.exe" -ArgumentList "/c npm run dev > `"$log`" 2>&1" -WorkingDirectory $repo -WindowStyle Hidden
}

# Run Pilot hidden in the background (tray icon only) and return immediately.
$psArgs = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot 'jarvis.ps1')`" -ApiBase $ApiBase -Hotkey $Hotkey"
if ($BriefOnStart) { $psArgs += " -BriefOnStart" }
Start-Process -FilePath "powershell.exe" -ArgumentList $psArgs -WindowStyle Hidden
Write-Host "Pilot is starting in the background. Look for its icon in the system tray, then press Ctrl+Alt+P and speak."
