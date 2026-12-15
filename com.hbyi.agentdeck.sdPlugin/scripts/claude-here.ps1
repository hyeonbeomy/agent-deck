<#
  Agent Deck - start Claude Code (or Codex / agy, or just a shell, with -Agent) in WSL, in the
  folder the user is looking at. Used by the Claude Here, Codex Here, agy Here and WSL Here keys.

  Folder, first match wins:
    1. the foreground window, if it is a File Explorer window: its current folder, or the one
       selected sub-folder when exactly one item is selected and it is a folder. Windows 11 tabs
       share one window handle, so the selected tab is matched through UI Automation.
    2. the Explorer window under the mouse cursor (same rules)
    3. the desktop (foreground or under the cursor) -> the Desktop folder
    4. -DefaultFolder
    5. the user's home folder
  Virtual locations (Quick access, This PC, network root) have no filesystem path and are skipped.

  WSL only auto-mounts fixed local drives. When WSL cannot translate the folder (wslpath fails:
  a NAS share, a mapped network drive, Google Drive's virtual drive, ...), the drive or share is
  mounted first, as root and without a password prompt:
      drive  X:\...            ->  mount -t drvfs X: /mnt/x
      share  \\server\share\.. ->  mount -t drvfs \\server\share /mnt/server-share
  The mount lasts until WSL shuts down.

  Then a new Windows Terminal window (or a tab in the last used window with -Tab) runs WSL in
  that folder and starts claude:
           wt.exe -w new new-tab --title "claude: <name>" [-p <profile>]
             wsl.exe [-d <distro>] --cd <linux path> -- bash -lic claude
  -KeepShell leaves the shell open after claude exits. Without wt.exe, wsl.exe is started in a
  plain console window. The terminal gets a fresh logon environment, not the plugin's (see
  Start-Clean), so it looks and behaves like one opened from the Start menu.

  -Agent codex / agy runs that agent instead of claude (-AgentArgs is added to its command line;
  no ';'). The WSL command then starts with
           env AGENT_DECK_AGENT=<agent> AGENT_DECK_TAB=<random id> bash -lic "<agent> <args>"
  The plugin's process watcher (agent-watch.ps1) finds that wsl.exe by those words and gives the
  session a key at once; the agent's hooks inside WSL send AGENT_DECK_TAB back with their events,
  so they land on that key.

  -Agent shell only opens WSL's default login shell in the folder, with no command:
           wsl.exe [-d <distro>] --cd <linux path>
  (title "wsl: <name>"; -AgentArgs, -KeepShell and -Fullscreen do not apply).

  -Fullscreen adds CLAUDE_CODE_NO_FLICKER=1 to that environment. The plugin passes it when the
  user's Claude settings say tui = fullscreen: Claude Code turns the fullscreen interface off by
  itself after two failed starts, and this variable is its documented override (the same as
  typing /tui fullscreen in the session).

  -Command replaces "claude" (default) with another command line to run in the folder, for
  testing the launch path without starting a session. It must not contain ';'.

  -DryRun prints the folder, the mount that would be made and the command, and starts nothing.
  Exit codes: 0 = started, 1 = could not start (folder unreachable in WSL, mount failed).
  Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less scripts as ANSI.
#>
param(
    [string]$DefaultFolder = "",
    [string]$Distro = "",
    [string]$TerminalProfile = "",
    [switch]$Tab,
    [switch]$KeepShell,
    [switch]$Fullscreen,
    [ValidateSet("claude", "codex", "agy", "shell")]
    [string]$Agent = "claude",
    [string]$AgentArgs = "",
    [string]$Command = "",
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
. "$PSScriptRoot\agent-deck-win.ps1"
# Folder choice (focused Explorer window, cursor, desktop, default, home): Resolve-TargetFolder
. "$PSScriptRoot\explorer-folder.ps1"

# ---------- WSL ----------

# Quote one command-line argument the way CommandLineToArgvW expects.
function Quote-Arg([string]$s) {
    if ($s -eq "") { return '""' }
    if ($s -notmatch '[\s"]') { return $s }
    $t = $s -replace '"', '\"'
    if ($t.EndsWith('\')) { $t = $t + '\' }
    return '"' + $t + '"'
}

$wslBase = @()
if ($Distro) { $wslBase = @("-d", $Distro) }

# Run wsl.exe without a window; returns exit code and (UTF-8) output. Arguments are passed as
# they are, so Windows paths and non-ASCII names survive.
function Invoke-Wsl([string[]]$wslArguments) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = "wsl.exe"
    $psi.Arguments = (@($wslBase + $wslArguments) | ForEach-Object { Quote-Arg $_ }) -join " "
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
    $p = [System.Diagnostics.Process]::Start($psi)
    $errTask = $p.StandardError.ReadToEndAsync()
    $out = $p.StandardOutput.ReadToEnd()
    $p.WaitForExit()
    return [pscustomobject]@{ Code = $p.ExitCode; Out = $out.Trim(); Err = ($errTask.Result -replace [string][char]0, "").Trim() }
}

# Where a folder WSL cannot translate would be mounted: source, mount point, linux path.
function Get-MountPlan([string]$path) {
    $sep = [char]92
    if ($path.StartsWith("\\")) {
        $parts = @($path.TrimStart($sep).Split($sep) | Where-Object { $_ })
        if ($parts.Count -lt 2) { return $null }
        $source = "\\" + $parts[0] + "\" + $parts[1]
        $slug = ($parts[0] + "-" + $parts[1]).ToLowerInvariant() -replace "[^a-z0-9._-]", "-"
        if ($slug -notmatch "[a-z0-9]") { $slug = "unc-" + [Math]::Abs($source.ToLowerInvariant().GetHashCode()).ToString("x") }
        $point = "/mnt/" + $slug
        $rest = @($parts | Select-Object -Skip 2)
    } elseif ($path -match "^([A-Za-z]):") {
        $source = $matches[1].ToUpperInvariant() + ":"
        $point = "/mnt/" + $matches[1].ToLowerInvariant()
        $rest = @($path.Substring(2).Split($sep) | Where-Object { $_ })
    } else {
        return $null
    }
    $linux = $point
    if ($rest.Count -gt 0) { $linux = $point + "/" + ($rest -join "/") }
    return [pscustomobject]@{ Source = $source; Point = $point; Linux = $linux }
}

# Mount the plan's source in WSL (as root) unless it is mounted already. Returns "" or a problem.
function Mount-InWsl($plan) {
    $ids = "uid=" + (Invoke-Wsl @("-e", "id", "-u")).Out + ",gid=" + (Invoke-Wsl @("-e", "id", "-g")).Out
    $r = Invoke-Wsl @("-u", "root", "-e", "mkdir", "-p", $plan.Point)
    if ($r.Code -ne 0) { return "could not create $($plan.Point) in WSL: $($r.Err)" }
    if ((Invoke-Wsl @("-u", "root", "-e", "mountpoint", "-q", $plan.Point)).Code -ne 0) {
        $r = Invoke-Wsl @("-u", "root", "-e", "mount", "-t", "drvfs", $plan.Source, $plan.Point, "-o", $ids)
        if ($r.Code -ne 0) { return "mount -t drvfs $($plan.Source) $($plan.Point) failed: $($r.Err)" }
    }
    if ((Invoke-Wsl @("-e", "test", "-d", $plan.Linux)).Code -ne 0) {
        return "$($plan.Linux) is not reachable in WSL after mounting $($plan.Source)"
    }
    return ""
}

# ---------- main ----------

$target = Resolve-TargetFolder $DefaultFolder
$folder = $target.Folder
$source = $target.Source

$note = ""
$translated = Invoke-Wsl @("-e", "wslpath", "-u", $folder)
if ($translated.Code -eq 0 -and $translated.Out) {
    $linux = $translated.Out
} else {
    $plan = Get-MountPlan $folder
    if (-not $plan) {
        [Console]::Error.WriteLine("WSL cannot open $folder and it is neither a drive nor a network share")
        exit 1
    }
    if ($DryRun) {
        $note = " would-mount=$($plan.Source)->$($plan.Point)"
    } else {
        $problem = Mount-InWsl $plan
        if ($problem) {
            [Console]::Error.WriteLine($problem)
            exit 1
        }
        $note = " mounted=$($plan.Source)->$($plan.Point)"
    }
    $linux = $plan.Linux
}

$name = Split-Path -Path $folder -Leaf
if (-not $name) { $name = $folder }
$title = "${Agent}: $name"
if ($Agent -eq "shell") { $title = "wsl: $name" }
# No semicolons: Windows Terminal treats ';' as its own command separator.
if ($AgentArgs.Contains(";")) {
    [Console]::Error.WriteLine("the extra arguments must not contain ';'")
    exit 1
}
$run = $Command
if (-not $run) { $run = ("$Agent " + $AgentArgs).Trim() }
$inner = $run
if ($KeepShell) { $inner = "$run || true && exec bash -i" }

$tag = @()
if ($Agent -eq "codex" -or $Agent -eq "agy") {
    $tabId = ([guid]::NewGuid().ToString("N")).Substring(0, 12)
    $tag = @("env", "AGENT_DECK_AGENT=$Agent", "AGENT_DECK_TAB=$tabId")
    $note += " tab=$tabId"
}
if ($Agent -eq "shell") {
    # No command: wsl.exe starts the user's default shell as a login shell.
    $wslArgs = @($wslBase + @("--cd", $linux)) | ForEach-Object { Quote-Arg $_ }
} else {
    $wslArgs = @($wslBase + @("--cd", $linux, "--") + $tag + @("bash", "-lic", $inner)) | ForEach-Object { Quote-Arg $_ }
}

$extra = @{}
if ($Fullscreen -and $Agent -eq "claude") {
    $extra["CLAUDE_CODE_NO_FLICKER"] = "1"
    $note += " fullscreen=forced"
}

Write-Output "folder=$folder source=$source wsl=$linux$note"
$wt = Get-Command wt.exe -ErrorAction SilentlyContinue
if ($wt) {
    $window = "new"
    if ($Tab) { $window = "0" }
    $wtArgs = @("-w", $window, "new-tab", "--title", (Quote-Arg $title))
    if ($TerminalProfile) { $wtArgs += @("-p", (Quote-Arg $TerminalProfile)) }
    $wtArgs += @("wsl.exe") + $wslArgs
    if ($DryRun) { Write-Output ("wt.exe " + ($wtArgs -join " ")); exit 0 }
    Start-Clean $wt.Source $wtArgs $extra
} else {
    if ($DryRun) { Write-Output ("wsl.exe " + ($wslArgs -join " ")); exit 0 }
    # "start" gives wsl.exe a console window of its own; this script has none to share.
    Start-Clean "cmd.exe" (@("/c", "start", '""', "wsl.exe") + $wslArgs) $extra
}

# Bring the new tab forward (best effort): it carries our title until the agent renames it.
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 150
    if ((Try-Focus $title $true) -eq 0) { break }
}
exit 0
