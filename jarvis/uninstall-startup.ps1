# Stops Jarvis from starting at login.
$lnkPath = Join-Path ([Environment]::GetFolderPath("Startup")) "HuddlePilot Jarvis.lnk"
if (Test-Path $lnkPath) { Remove-Item $lnkPath; Write-Host "Removed $lnkPath" } else { Write-Host "Jarvis was not installed for startup." }
