<#
  Agent Deck - report codex.exe / agy.exe terminal sessions as they start and exit.

  Claude Code lists its running sessions in ~/.claude/sessions; Codex and agy (Antigravity CLI)
  don't, and agy fires no hook before the first prompt. So the plugin keeps this one script
  running: every -IntervalMs it looks for codex.exe / agy.exe processes (an in-process lookup,
  a few milliseconds) and prints one JSON line per change:
      {"type":"start","agent":"agy","pid":21752,"cwd":"C:\\work\\site"}
      {"type":"exit","pid":21752}
  The plugin gives each started session a key at once; hook events, when installed, then land on
  that same key (the hook's process chain leads to the same pid).

  Not reported (no key): processes whose arguments mark them hidden (agent-proc.ps1: desktop app
  servers, headless runs, services), processes without a console (the Codex desktop app's own
  window process is also called Codex.exe), and workers whose parent has the same name.

  The working folder is read from the process itself (its PEB), for the key's label; "" when
  Windows refuses.

  Agents in WSL: Codex Here / agy Here (claude-here.ps1 -Agent) start
      wsl.exe [-d <distro>] --cd <linux path> -- env AGENT_DECK_AGENT=<agent> AGENT_DECK_TAB=<id> bash -lic ...
  That wsl.exe lives exactly as long as the session's terminal, so it stands in for the agent:
      {"type":"start","agent":"codex","pid":<wsl.exe pid>,"cwd":"/mnt/c/work","tab":"<id>","wsl":true}

  The script exits when -ParentPid (the plugin) is gone.
  Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less scripts as ANSI.
#>
param(
    [int]$ParentPid = 0,
    [int]$IntervalMs = 2000
)

$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
. "$PSScriptRoot\agent-proc.ps1"

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class AgentDeckProc {
    [StructLayout(LayoutKind.Sequential)]
    private struct PROCESS_BASIC_INFORMATION {
        public IntPtr ExitStatus;
        public IntPtr PebBaseAddress;
        public IntPtr AffinityMask;
        public IntPtr BasePriority;
        public IntPtr UniqueProcessId;
        public IntPtr InheritedFromUniqueProcessId;
    }

    [DllImport("ntdll.dll")] private static extern int NtQueryInformationProcess(IntPtr process, int infoClass, ref PROCESS_BASIC_INFORMATION info, int size, out int returned);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] private static extern bool ReadProcessMemory(IntPtr process, IntPtr address, byte[] buffer, IntPtr size, out IntPtr read);
    [DllImport("kernel32.dll")] private static extern bool FreeConsole();
    [DllImport("kernel32.dll")] private static extern bool AttachConsole(uint pid);

    private static byte[] Read(IntPtr process, long address, int size) {
        byte[] buffer = new byte[size];
        IntPtr read;
        if (!ReadProcessMemory(process, new IntPtr(address), buffer, new IntPtr(size), out read) || read.ToInt64() != size) return null;
        return buffer;
    }

    // Current directory of a 64-bit process: PEB -> ProcessParameters -> CurrentDirectory.DosPath.
    public static string CurrentDirectory(uint pid) {
        if (IntPtr.Size != 8) return "";
        IntPtr h = OpenProcess(0x0410, false, pid); // PROCESS_QUERY_INFORMATION | PROCESS_VM_READ
        if (h == IntPtr.Zero) return "";
        try {
            PROCESS_BASIC_INFORMATION pbi = new PROCESS_BASIC_INFORMATION();
            int returned;
            if (NtQueryInformationProcess(h, 0, ref pbi, Marshal.SizeOf(pbi), out returned) != 0) return "";
            byte[] p = Read(h, pbi.PebBaseAddress.ToInt64() + 0x20, 8);
            if (p == null) return "";
            long parameters = BitConverter.ToInt64(p, 0);
            byte[] us = Read(h, parameters + 0x38, 16); // UNICODE_STRING: Length, MaximumLength, pad, Buffer
            if (us == null) return "";
            int length = BitConverter.ToUInt16(us, 0);
            long buffer = BitConverter.ToInt64(us, 8);
            if (length <= 0 || length > 65534 || buffer == 0) return "";
            byte[] text = Read(h, buffer, length);
            return text == null ? "" : Encoding.Unicode.GetString(text);
        } catch {
            return "";
        } finally {
            CloseHandle(h);
        }
    }

    // True when the process has a console (terminal programs do, GUI apps don't).
    public static bool HasConsole(uint pid) {
        FreeConsole();
        bool ok = AttachConsole(pid);
        FreeConsole();
        return ok;
    }
}
"@

$agents = @("codex", "agy")
$known = @{}     # pid -> $true (reported) / $false (ignored)

function Write-Event($obj) {
    [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
}

# A wsl.exe that runs a tagged agent: @{ agent; tab; cwd } or $null. wsl.exe starts copies of
# itself with the same command line; only the outermost one (the terminal's) counts.
function Get-WslSession([int]$procId) {
    $p = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$procId" -Property CommandLine, ParentProcessId
    if (-not $p) { return $null }
    $c = [string]$p.CommandLine
    if ($c -notmatch '\sAGENT_DECK_AGENT=(codex|agy)\s') { return $null }
    $parent = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$([int]$p.ParentProcessId)" -Property Name
    if ($parent -and ([string]$parent.Name -ieq "wsl.exe")) { return $null }
    $agent = $matches[1]
    $tab = ""
    if ($c -match '\sAGENT_DECK_TAB=([0-9A-Za-z]+)') { $tab = $matches[1] }
    $cwd = ""
    if ($c -match '\s--cd\s+"([^"]*)"') { $cwd = $matches[1] }
    elseif ($c -match '\s--cd\s+(\S+)') { $cwd = $matches[1] }
    return @{ agent = $agent; tab = $tab; cwd = $cwd }
}

function Test-Session([string]$agent, [int]$procId) {
    $p = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$procId" -Property ParentProcessId, CommandLine
    if (-not $p) { return $false }
    if (Get-HiddenReason $agent (Get-AgentArguments ([string]$p.CommandLine))) { return $false }
    $parent = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$([int]$p.ParentProcessId)" -Property Name
    if ($parent -and ([string]$parent.Name -ieq "$agent.exe")) { return $false }
    return [AgentDeckProc]::HasConsole([uint32]$procId)
}

while ($true) {
    if ($ParentPid -gt 0 -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit 0 }

    $seen = @{}
    foreach ($agent in $agents) {
        foreach ($proc in [System.Diagnostics.Process]::GetProcessesByName($agent)) {
            $procId = [int]$proc.Id
            $seen[$procId] = $true
            if ($known.ContainsKey($procId)) { continue }
            $ok = $false
            try { $ok = Test-Session $agent $procId } catch { $ok = $false }
            $known[$procId] = $ok
            if ($ok) {
                $cwd = ""
                try { $cwd = [AgentDeckProc]::CurrentDirectory([uint32]$procId) } catch { }
                Write-Event ([ordered]@{ type = "start"; agent = $agent; pid = $procId; cwd = $cwd })
            }
        }
    }
    foreach ($proc in [System.Diagnostics.Process]::GetProcessesByName("wsl")) {
        $procId = [int]$proc.Id
        $seen[$procId] = $true
        if ($known.ContainsKey($procId)) { continue }
        $w = $null
        try { $w = Get-WslSession $procId } catch { $w = $null }
        $known[$procId] = [bool]$w
        if ($w) {
            Write-Event ([ordered]@{ type = "start"; agent = $w.agent; pid = $procId; cwd = $w.cwd; tab = $w.tab; wsl = $true })
        }
    }
    foreach ($procId in @($known.Keys)) {
        if ($seen.ContainsKey($procId)) { continue }
        if ($known[$procId]) { Write-Event ([ordered]@{ type = "exit"; pid = $procId }) }
        $known.Remove($procId)
    }
    Start-Sleep -Milliseconds $IntervalMs
}
