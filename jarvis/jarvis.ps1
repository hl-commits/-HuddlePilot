# HuddlePilot voice assistant ("Pilot") - push-to-talk companion for Windows.
#
# Press Ctrl + Alt + P from any window -> beep -> speak your request, e.g.
#     "brief me"                              (last working day + today)
#     "what's pending"
#     "finalize API documentation is done"   (ticks the task in HuddlePilot)
#     "what meetings do I have tomorrow"
#     "schedule a meeting with Priya tomorrow at 3"
#     "undo"
# Pressing the shortcut while Pilot is talking stops it and starts listening.
# The microphone is only used after you press the shortcut.
#
# Uses the speech recognizer and voices built into Windows (offline, no keys).
# Every few minutes it also checks git commits / saved files for finished work.

param(
    [string]$ApiBase = "http://localhost:3000",
    [string]$Hotkey = "Ctrl+Alt+P",
    [int]$AutoCheckMinutes = 10,
    [double]$CommandConfidence = 0.10,
    [int]$ListenSeconds = 8,
    [switch]$BriefOnStart,
    [switch]$TextMode   # type instead of speaking (for testing without a mic)
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# Only one Pilot at a time
$createdNew = $false
$script:mutex = New-Object System.Threading.Mutex($true, "Local\HuddlePilotVoiceAssistant", [ref]$createdNew)
if (-not $createdNew) { Write-Host "Pilot is already running (see the tray icon)."; exit 0 }

$LogFile = Join-Path $PSScriptRoot "..\data\jarvis.log"
New-Item -ItemType Directory -Force -Path (Split-Path $LogFile) | Out-Null
function Write-Log([string]$msg) {
    $line = "{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
    Write-Host $line
}

# ---------------------------------------------------------------- global hotkey
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
public class PilotHotkey : NativeWindow, IDisposable {
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hWnd, int id, uint mods, uint vk);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hWnd, int id);
    public int Presses;
    public bool Registered;
    public PilotHotkey(uint mods, uint vk) {
        CreateHandle(new CreateParams());
        Registered = RegisterHotKey(Handle, 1, mods | 0x4000 /* MOD_NOREPEAT */, vk);
    }
    protected override void WndProc(ref Message m) {
        if (m.Msg == 0x0312 /* WM_HOTKEY */) Presses++;
        base.WndProc(ref m);
    }
    public void Dispose() { UnregisterHotKey(Handle, 1); DestroyHandle(); }
}
"@

function New-PilotHotkey([string]$spec) {
    $mods = 0; $vk = 0
    foreach ($part in ($spec -split '\+')) {
        switch ($part.Trim().ToLower()) {
            "alt"     { $mods = $mods -bor 1 }
            "ctrl"    { $mods = $mods -bor 2 }
            "control" { $mods = $mods -bor 2 }
            "shift"   { $mods = $mods -bor 4 }
            "win"     { $mods = $mods -bor 8 }
            default   { $vk = [int][System.Windows.Forms.Keys]::Parse([System.Windows.Forms.Keys], $part.Trim(), $true) }
        }
    }
    return New-Object PilotHotkey([uint32]$mods, [uint32]$vk)
}

$pilotKey = New-PilotHotkey $Hotkey
$script:seenPresses = 0
function Test-HotkeyPressed {
    [System.Windows.Forms.Application]::DoEvents()
    if ($pilotKey.Presses -gt $script:seenPresses) { $script:seenPresses = $pilotKey.Presses; return $true }
    return $false
}
$spokenHotkey = ($Hotkey -replace 'Ctrl', 'Control' -replace '\+', ' ')

# ---------------------------------------------------------------- voice out
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SetOutputToDefaultAudioDevice()
$synth.Rate = 0
try { $synth.SelectVoice("Microsoft Zira Desktop") } catch {}
$script:interrupted = $false

# Speaks text; pressing the hotkey while speaking stops it and asks to listen.
function Say([string]$text) {
    if (-not $text) { return }
    Write-Log "PILOT: $text"
    $prompt = $synth.SpeakAsync($text)
    while (-not $prompt.IsCompleted) {
        if (Test-HotkeyPressed) { $synth.SpeakAsyncCancelAll(); $script:interrupted = $true; break }
        Start-Sleep -Milliseconds 50
    }
}

# ---------------------------------------------------------------- API
function Invoke-Jarvis([string]$path, $body = $null, [string]$method = "POST") {
    $uri = "$ApiBase$path"
    if ($method -eq "GET") { return Invoke-RestMethod -Uri $uri -Method Get -TimeoutSec 60 }
    $json = if ($body) { $body | ConvertTo-Json -Depth 8 -Compress } else { "{}" }
    return Invoke-RestMethod -Uri $uri -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($json)) -ContentType "application/json; charset=utf-8" -TimeoutSec 60
}

function Wait-ForServer {
    for ($i = 0; $i -lt 90; $i++) {
        try { Invoke-Jarvis "/api/jarvis/briefing" -method GET | Out-Null; return $true } catch { Start-Sleep -Seconds 2 }
    }
    return $false
}

# ---------------------------------------------------------------- voice in
$culture = New-Object System.Globalization.CultureInfo("en-US")
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($culture)
if (-not $TextMode) { $engine.SetInputToDefaultAudioDevice() }
$engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds($ListenSeconds)
$engine.BabbleTimeout = [TimeSpan]::FromSeconds(0)
$engine.EndSilenceTimeout = [TimeSpan]::FromSeconds(0.8)

function New-ChoicesGrammar([string]$name, [string[]]$phrases) {
    $gb = New-Object System.Speech.Recognition.GrammarBuilder
    $gb.Culture = $culture
    $gb.Append((New-Object System.Speech.Recognition.Choices([string[]]$phrases)))
    $g = New-Object System.Speech.Recognition.Grammar($gb)
    $g.Name = $name
    return $g
}

# Pilot only listens for these phrases (plus "<task> is done"), so it always picks the
# closest command instead of guessing free-form words.
$fixedGrammar = New-ChoicesGrammar "fixed" @(
    "brief me", "briefing", "my briefing", "give me my briefing", "brief", "good morning", "start my day",
    "what's my day", "what is my day", "what did i miss", "what's scheduled today",
    "what's pending", "what is pending", "pending", "pending tasks", "my tasks", "read my tasks", "what's left",
    "what meetings do i have today", "meetings today", "today's meetings",
    "what meetings do i have tomorrow", "meetings tomorrow", "tomorrow's meetings",
    "what's my plan for the week", "what's left this week", "weekly report", "prepare my weekly report",
    "sync my tasks to calendar",
    "undo", "undo that", "that's not done", "goodbye", "thank you", "stop"
)
$yesNoGrammar = New-ChoicesGrammar "yesno" @("yes", "yes please", "yeah", "correct", "do it", "no", "nope", "no thanks", "cancel")
$dictation = New-Object System.Speech.Recognition.DictationGrammar
$dictation.Name = "dictation"
$engine.LoadGrammar($fixedGrammar)
$engine.LoadGrammar($yesNoGrammar)
$engine.LoadGrammar($dictation)
$script:taskGrammar = $null

function Update-TaskGrammar {
    try { $b = Invoke-Jarvis "/api/jarvis/briefing" -method GET } catch { Write-Log "Could not load tasks: $_"; return }
    if ($script:taskGrammar) { $engine.UnloadGrammar($script:taskGrammar); $script:taskGrammar = $null }
    $phrases = New-Object System.Collections.Generic.List[string]
    foreach ($t in @($b.openTasks)) {
        $s = [string]$t.spoken
        if (-not $s) { continue }
        foreach ($p in @("$s is done", "$s done", "$s is complete", "$s is finished", "i finished $s", "i completed $s",
                         "i have finished $s", "i'm done with $s", "mark $s as done", "mark $s done", "tick $s")) {
            $phrases.Add($p)
        }
    }
    if ($phrases.Count -gt 0) {
        $script:taskGrammar = New-ChoicesGrammar "tasks" $phrases.ToArray()
        $engine.LoadGrammar($script:taskGrammar)
    }
    Write-Log ("Ready for {0} open task(s)." -f @($b.openTasks).Count)
}

function Set-Mode([string]$mode) {
    # request: any command, task phrase or free dictation;  confirm: yes / no only
    $fixedGrammar.Enabled = ($mode -eq "request")
    if ($script:taskGrammar) { $script:taskGrammar.Enabled = ($mode -eq "request") }
    $dictation.Enabled    = ($mode -eq "mictest")   # free speech only for the mic test
    $yesNoGrammar.Enabled = ($mode -eq "confirm")
}

# Returns @{ Text; Grammar; Confidence } or $null if nothing was understood
function Get-Utterance([int]$seconds) {
    if ($TextMode) {
        $t = Read-Host "You"
        if (-not $t) { return $null }
        return @{ Text = $t.ToLower(); Grammar = "typed"; Confidence = 1.0 }
    }
    try { $r = $engine.Recognize([TimeSpan]::FromSeconds($seconds)) } catch { Write-Log "Recognizer error: $_"; return $null }
    if (-not $r) { return $null }
    return @{ Text = $r.Text.ToLower(); Grammar = $r.Grammar.Name; Confidence = $r.Confidence }
}

function Send-ListeningBeep { try { [System.Media.SystemSounds]::Asterisk.Play(); Start-Sleep -Milliseconds 250 } catch {} }

function Get-YesNo {
    Set-Mode "confirm"
    Send-ListeningBeep
    $ans = Get-Utterance 8
    $decision = if ($ans -and $ans.Text -match '^(yes|yeah|correct|do it)') { "yes" } else { "no" }
    Write-Log "YOU (yes/no): $(if ($ans) { $ans.Text } else { '<silence>' }) -> $decision"
    return $decision
}

# ---------------------------------------------------------------- behaviour
function Send-JarvisCommand([string]$text) {
    try { $res = Invoke-Jarvis "/api/jarvis/command" @{ text = $text } }
    catch { Say "Sorry, I could not reach HuddlePilot."; Write-Log "Command failed: $_"; return }
    Say $res.speech
    if ($res.action -eq "confirm" -and -not $script:interrupted) {
        $decision = Get-YesNo
        $res2 = Invoke-Jarvis "/api/jarvis/command" @{ confirm = $res.confirm; decision = $decision }
        Say $res2.speech
        if ($res2.tasksChanged) { Update-TaskGrammar }
    }
    if ($res.tasksChanged) { Update-TaskGrammar }
}

function Invoke-Briefing {
    try { $b = Invoke-Jarvis "/api/jarvis/briefing" -method GET; Say $b.speech }
    catch { Say "Sorry, I could not load your briefing."; Write-Log "Briefing failed: $_" }
}

# One push-to-talk turn: beep, listen once, answer.
function Start-Listening {
    $script:interrupted = $false
    Set-Mode "request"
    Send-ListeningBeep
    $tray.Text = "Pilot - listening..."
    $u = Get-Utterance $ListenSeconds
    $tray.Text = "Pilot - press $Hotkey to talk"
    if (-not $u) { Write-Log "(heard nothing)"; Say "Sorry, I didn't catch that. Press $spokenHotkey and say, for example, brief me."; return }
    Write-Log "YOU: $($u.Text)  [$($u.Grammar) $([math]::Round($u.Confidence,2))]"
    if ($u.Confidence -lt $CommandConfidence) { Say "Sorry, I'm not sure. Did you say $($u.Text)? Please press $spokenHotkey and try again."; return }
    Send-JarvisCommand $u.Text
}

function Invoke-AutoCheck {
    try { $r = Invoke-Jarvis "/api/jarvis/auto-check" @{ lookbackHours = 72 } } catch { Write-Log "Auto-check failed: $_"; return }
    if ($r.speech) { Say $r.speech; Update-TaskGrammar }
    foreach ($s in @($r.suggestions)) {
        if (-not $s) { continue }
        Say ("I noticed {0}. Is ""{1}"" done? Say yes or no after the beep." -f $s.evidence, $s.title)
        $decision = Get-YesNo
        $res = Invoke-Jarvis "/api/jarvis/command" @{ confirm = @{ kind = "complete"; taskId = $s.taskId; title = $s.title }; decision = $decision }
        Say $res.speech
        if ($res.tasksChanged) { Update-TaskGrammar }
    }
}

function Test-Microphone {
    Say "Microphone test. After the beep, say any sentence."
    $script:interrupted = $false
    Set-Mode "mictest"
    Send-ListeningBeep
    $u = Get-Utterance 7
    if ($u) { Write-Log "MIC TEST heard: $($u.Text) [$([math]::Round($u.Confidence,2))]"; Say "I heard: $($u.Text)." }
    else { Write-Log "MIC TEST heard nothing"; Say "I did not hear anything. Please check that your microphone is switched on and not muted." }
}

# ---------------------------------------------------------------- tray icon
$script:trayRequest = $null
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = [System.Drawing.SystemIcons]::Information
$tray.Text = "Pilot - press $Hotkey to talk"
$menu = New-Object System.Windows.Forms.ContextMenuStrip
[void]$menu.Items.Add("Talk to Pilot ($Hotkey)", $null, { $script:trayRequest = "talk" })
[void]$menu.Items.Add("Brief me now", $null, { $script:trayRequest = "brief" })
[void]$menu.Items.Add("Test microphone", $null, { $script:trayRequest = "mictest" })
[void]$menu.Items.Add("Open HuddlePilot", $null, { Start-Process $ApiBase })
[void]$menu.Items.Add("Open log", $null, { Start-Process notepad.exe $LogFile })
[void]$menu.Items.Add("-")
[void]$menu.Items.Add("Exit Pilot", $null, { $script:trayRequest = "exit" })
$tray.ContextMenuStrip = $menu
$tray.add_DoubleClick({ $script:trayRequest = "talk" })
$tray.Visible = $true

function Stop-Pilot {
    Write-Log "Pilot stopped."
    $tray.Visible = $false
    $tray.Dispose()
    $pilotKey.Dispose()
    $script:mutex.ReleaseMutex()
    exit 0
}

# ---------------------------------------------------------------- main
Write-Log "Pilot starting (API $ApiBase, shortcut $Hotkey)."
if (-not $pilotKey.Registered) {
    Write-Log "Could not register $Hotkey - another app is already using it. Start Pilot with -Hotkey to choose another."
    $tray.ShowBalloonTip(8000, "Pilot", "$Hotkey is already used by another app. Use the tray icon to talk.", [System.Windows.Forms.ToolTipIcon]::Warning)
}
if (-not (Wait-ForServer)) { Write-Log "HuddlePilot server is not reachable at $ApiBase."; Say "I could not reach HuddlePilot."; Stop-Pilot }
Update-TaskGrammar

if ($BriefOnStart) { Invoke-Briefing } else { Say "Pilot is ready. Press $spokenHotkey, then speak." }
$tray.ShowBalloonTip(5000, "Pilot is ready", "Press $Hotkey from any window, wait for the beep, then speak.", [System.Windows.Forms.ToolTipIcon]::Info)
Invoke-AutoCheck
$nextAutoCheck = (Get-Date).AddMinutes($AutoCheckMinutes)
$nextGrammarRefresh = (Get-Date).AddMinutes(2)

while ($true) {
    try {
        if ($TextMode) { $script:interrupted = $false; $u = Get-Utterance 0; if ($u) { Send-JarvisCommand $u.Text }; continue }

        $talk = (Test-HotkeyPressed) -or $script:interrupted
        if ($script:trayRequest -eq "exit") { Stop-Pilot }
        if ($script:trayRequest -eq "talk") { $script:trayRequest = $null; $talk = $true }
        if ($script:trayRequest -eq "brief") { $script:trayRequest = $null; Invoke-Briefing; continue }
        if ($script:trayRequest -eq "mictest") { $script:trayRequest = $null; Test-Microphone; continue }

        if ($talk) { Start-Listening; continue }

        if ((Get-Date) -ge $nextAutoCheck) { Invoke-AutoCheck; $nextAutoCheck = (Get-Date).AddMinutes($AutoCheckMinutes) }
        if ((Get-Date) -ge $nextGrammarRefresh) { Update-TaskGrammar; $nextGrammarRefresh = (Get-Date).AddMinutes(2) }
        Start-Sleep -Milliseconds 100
    } catch {
        Write-Log "Error: $_"
        Start-Sleep -Seconds 2
    }
}
