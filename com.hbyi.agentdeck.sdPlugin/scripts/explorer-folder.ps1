<#
  Agent Deck - which folder the user is looking at, for the "<agent> Here" keys.
  Dot-sourced after agent-deck-win.ps1:
      . "$PSScriptRoot\agent-deck-win.ps1"
      . "$PSScriptRoot\explorer-folder.ps1"
      $target = Resolve-TargetFolder $DefaultFolder   # .Folder, .Source

  Folder, first match wins (.Source in brackets):
    1. the foreground window, if it is a File Explorer window: its current folder, or the one
       selected sub-folder when exactly one item is selected and it is a folder. Windows 11 tabs
       share one window handle, so the selected tab is matched through UI Automation. [focused]
    2. the Explorer window under the mouse cursor (same rules)                         [cursor]
    3. the desktop (foreground or under the cursor) -> the Desktop folder              [focused/cursor]
    4. $DefaultFolder                                                                  [default]
    5. the user's home folder                                                          [home]
  Virtual locations (Quick access, This PC, network root) have no filesystem path and are skipped.

  Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less scripts as ANSI.
#>


function Test-Folder([string]$p) {
    if (-not $p) { return $false }
    if ($p.StartsWith("::")) { return $false }
    return (Test-Path -LiteralPath $p -PathType Container)
}

# Name of the selected tab of an Explorer window (Windows 11 tabs), or "".
function Get-ActiveTabName([IntPtr]$hwnd) {
    try {
        Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
        $AE = [System.Windows.Automation.AutomationElement]
        $root = $AE::FromHandle($hwnd)
        $tabCond = New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
        foreach ($t in $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCond)) {
            try {
                $sel = $t.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
                if ($sel.Current.IsSelected) { return [string]$t.Current.Name }
            } catch { }
        }
    } catch { }
    return ""
}

# Folder shown in the Explorer window $hwnd (or its one selected sub-folder), or "".
function Get-ExplorerFolder([IntPtr]$hwnd) {
    $shell = New-Object -ComObject Shell.Application
    $views = @()
    foreach ($w in @($shell.Windows())) {
        try {
            if ([IntPtr]$w.HWND -ne $hwnd) { continue }
            if ($w.FullName -notlike "*\explorer.exe") { continue }
            $doc = $w.Document
            $views += [pscustomobject]@{
                Name     = [string]$w.LocationName
                Path     = [string]$doc.Folder.Self.Path
                Selected = @($doc.SelectedItems())
            }
        } catch { }
    }
    if ($views.Count -eq 0) { return "" }
    $view = $views[0]
    if ($views.Count -gt 1) {
        $tab = Get-ActiveTabName $hwnd
        if ($tab) {
            $m = $views | Where-Object { $_.Name -eq $tab } | Select-Object -First 1
            if ($m) { $view = $m }
        }
    }
    if ($view.Selected.Count -eq 1) {
        $item = $view.Selected[0]
        if ($item.IsFolder -and (Test-Folder ([string]$item.Path))) { return [string]$item.Path }
    }
    if (Test-Folder $view.Path) { return $view.Path }
    return ""
}

function Resolve-FolderFromWindow([IntPtr]$hwnd) {
    if ($hwnd -eq [IntPtr]::Zero) { return "" }
    $cls = [AgentDeckWin]::ClassName($hwnd)
    if ($cls -eq "CabinetWClass") { return Get-ExplorerFolder $hwnd }
    if ($cls -eq "Progman" -or $cls -eq "WorkerW") { return [Environment]::GetFolderPath("Desktop") }
    return ""
}

function Resolve-TargetFolder([string]$DefaultFolder) {
    $source = "focused"
    $fg = [AgentDeckWin]::Foreground()
    $folder = Resolve-FolderFromWindow $fg
    if (-not $folder) {
        $under = [AgentDeckWin]::WindowUnderCursor()
        if ($under -ne $fg) {
            $folder = Resolve-FolderFromWindow $under
            $source = "cursor"
        }
    }
    if (-not $folder -and (Test-Folder $DefaultFolder)) { $folder = $DefaultFolder; $source = "default" }
    if (-not $folder) { $folder = $env:USERPROFILE; $source = "home" }
    if ($folder.Length -gt 3) { $folder = $folder.TrimEnd([char]92) }
    return [pscustomobject]@{ Folder = $folder; Source = $source }
}
