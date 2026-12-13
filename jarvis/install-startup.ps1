# Makes Jarvis start automatically when you log in to Windows
# (adds a shortcut to your Startup folder; no admin rights needed).
param([switch]$BriefOnStart)
$startup = [Environment]::GetFolderPath("Startup")
$lnkPath = Join-Path $startup "HuddlePilot Jarvis.lnk"
$target = Join-Path $PSScriptRoot "start-jarvis.ps1"
$extra = if ($BriefOnStart) { " -BriefOnStart" } else { "" }
$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($lnkPath)
$lnk.TargetPath = "powershell.exe"
$lnk.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$target`"$extra"
$lnk.WorkingDirectory = Split-Path $PSScriptRoot -Parent
$lnk.Description = "HuddlePilot Jarvis voice assistant"
$lnk.Save()
Write-Host "Installed: $lnkPath"
Write-Host "Jarvis will start at your next login. To start it now: .\jarvis\start-jarvis.ps1"
