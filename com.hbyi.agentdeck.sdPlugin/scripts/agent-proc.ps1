<#
  Agent Deck - which codex.exe / agy.exe processes are terminal sessions. Dot-sourced by
  agent-pid.ps1 (hook -> agent process) and agent-watch.ps1 (agent processes appearing/leaving).

  Get-AgentArguments  the arguments of a command line, without the program itself
  Test-CodexDaemon    true for Codex's shared background app-server, which runs the sessions (and
                      hooks) of every Codex terminal: started by the first codex TUI, it outlives it
  Get-HiddenReason    why a codex / agy process must not get a key, or "":
                        app-server  Codex desktop app, VS Code extension, Orca, ... (codex app-server,
                                    exec-server, mcp-server)
                        headless    codex exec / agy -p
                        service     agy acp / agy remote-control

  Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less scripts as ANSI.
#>

function Get-AgentArguments([string]$commandLine) {
    $c = $commandLine.Trim()
    if ($c.StartsWith('"')) {
        $end = $c.IndexOf('"', 1)
        if ($end -lt 0) { return "" }
        return $c.Substring($end + 1)
    }
    $space = $c.IndexOf(' ')
    if ($space -lt 0) { return "" }
    return $c.Substring($space)
}

function Test-CodexDaemon([string]$commandLine) {
    return ($commandLine -match '\\packages\\app-server-daemon\\') -or ($commandLine -match '\s--listen\s+unix:')
}

function Get-HiddenReason([string]$agent, [string]$arguments) {
    $a = " " + $arguments + " "
    if ($agent -eq "codex") {
        if ($a -match '\s(app-server|exec-server|mcp-server)\s') { return "app-server" }
        if ($a -match '\s(exec|e)\s') { return "headless" }
    } else {
        if ($a -match '\s(-p|--print|--prompt)(\s|=)') { return "headless" }
        if ($a -match '\s(acp|remote-control)\s') { return "service" }
    }
    return ""
}
