import { runScript } from "./powershell";
import type { Adoption, HookSource } from "./sessions";

/**
 * Parse agent-pid.ps1's one-line answer:
 *   "pid=1234"                  -> { pid: 1234 }
 *   "hidden=app-server pid=12"  -> { pid: 12, hidden: "app-server" }
 *   "daemon pid=12"             -> { daemon: true }: Codex's shared background server ran it; the
 *                                  session's terminal must be found another way (by folder)
 *   "none"                      -> hidden: no codex.exe / agy.exe ran the hook (another app did)
 * Anything else (the script failed) -> {}: show the session anyway, without a pid.
 */
export function parseAgentPid(stdout: string): Adoption {
	const line = stdout.trim().split(/\r?\n/).pop()?.trim() ?? "";
	if (line === "none") return { hidden: "no-agent-process" };
	if (/^daemon(\s|$)/.test(line)) return { daemon: true };
	const pid = Number(/(?:^|\s)pid=(\d+)/.exec(line)?.[1]);
	const hidden = /(?:^|\s)hidden=(\S+)/.exec(line)?.[1];
	const out: Adoption = {};
	if (Number.isInteger(pid) && pid > 0) out.pid = pid;
	if (hidden) out.hidden = hidden;
	return out;
}

/**
 * Find the agent process behind a hook: walk up from the hook's parent process to the first
 * codex.exe / agy.exe (scripts/agent-pid.ps1). Never rejects; a failed lookup adopts nothing,
 * so the session still gets a key (it just can't be pruned by pid).
 */
export async function resolveAgentProcess(source: HookSource, ppid: number): Promise<Adoption> {
	if (process.platform !== "win32" || !Number.isInteger(ppid) || ppid <= 0) return {};
	const r = await runScript("agent-pid.ps1", ["-ProcessId", String(ppid), "-Agent", source], 8000);
	return r.ok ? parseAgentPid(r.detail) : {};
}
