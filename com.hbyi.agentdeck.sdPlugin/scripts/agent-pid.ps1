<#
  Agent Deck - find the agent process behind a Codex / agy hook.

  The hook script sends its parent process id (the shell or the agent that ran it). This walks up
  the parent chain from there to the first codex.exe / agy.exe and prints one line:
      pid=<id>                    an interactive terminal session
      hidden=<reason> pid=<id>    a session that must not get a key (reasons: agent-proc.ps1)
      daemon pid=<id>             Codex's shared background server ran the hook: the chain says
                                  nothing about which terminal the session belongs to
      none                        no agent process in the chain (another app ran the hook)

  The plugin runs this while the hook is still waiting for its answer, so the short-lived shell
  between the agent and the hook (cmd /c for agy) is still alive and the chain is intact.

  Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less scripts as ANSI.
#>
param(
    [int]$ProcessId = 0,
    [ValidateSet("codex", "agy")]
    [string]$Agent = "codex"
)

$ErrorActionPreference = "Stop"
$exe = "$Agent.exe"

. "$PSScriptRoot\agent-proc.ps1"

# The run of same-named processes nearest the hook. The outermost one is the session's process
# and decides whether it is hidden: the Codex TUI runs "codex.exe app-server" children of its
# own (which may be what runs the hook), while the desktop app's app-server has no codex.exe
# above it (it runs under ChatGPT.exe).
$found = $null
$reason = ""
$id = $ProcessId
for ($depth = 0; $depth -lt 16 -and $id -gt 0; $depth++) {
    $p = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$id" -Property ProcessId, ParentProcessId, Name, CommandLine
    if (-not $p) { break }
    if ([string]$p.Name -ieq $exe) {
        if (-not $found -and $Agent -eq "codex" -and (Test-CodexDaemon ([string]$p.CommandLine))) {
            Write-Output "daemon pid=$([int]$p.ProcessId)"
            exit 0
        }
        $found = $p
        $reason = Get-HiddenReason $Agent (Get-AgentArguments ([string]$p.CommandLine))
    } elseif ($found) {
        break
    }
    $next = [int]$p.ParentProcessId
    if ($next -eq $id) { break }
    $id = $next
}

if (-not $found) {
    Write-Output "none"
    exit 0
}
if ($reason) {
    Write-Output "hidden=$reason pid=$($found.ProcessId)"
} else {
    Write-Output "pid=$($found.ProcessId)"
}
exit 0
