import { claudeHereArgs, type ClaudeHereSettings } from "./claude-here";
import { runScript, type ScriptResult } from "./powershell";

/** Agents with a "<agent> Here" key next to Claude Here. */
export type HereAgent = "codex" | "agy";

/** Property-inspector settings of the "Codex Here" / "agy Here" keys: Claude Here's, plus arguments. */
export type AgentHereSettings = ClaudeHereSettings & {
	/** Extra command-line arguments for the agent, e.g. "--model <name>". No ';'. */
	args?: string;
};

/** claude-here.ps1 parameters for another agent: the Claude Here ones, -Agent and -AgentArgs. */
export function agentHereArgs(agent: HereAgent, s: AgentHereSettings | undefined): string[] {
	const args = ["-Agent", agent, ...claudeHereArgs(s)];
	const extra = s?.args?.trim();
	if (extra) args.push("-AgentArgs", extra);
	return args;
}

/**
 * Start Codex or agy in WSL in the folder of the focused Explorer window, the way Claude Here
 * starts claude (same folder choice, network drives mounted, new Windows Terminal window). The
 * WSL command carries AGENT_DECK_AGENT / AGENT_DECK_TAB, so the process watcher gives the session
 * a key at once and the agent's WSL hooks land on it.
 */
export function startAgentHere(agent: HereAgent, settings: AgentHereSettings | undefined): Promise<ScriptResult> {
	return runScript("claude-here.ps1", agentHereArgs(agent, settings), 45000);
}

/** Property-inspector settings of the "WSL Here" key: Claude Here's, minus "keep the shell open". */
export type WslHereSettings = Omit<ClaudeHereSettings, "keepShell">;

/** claude-here.ps1 parameters for a plain WSL shell. */
export function wslHereArgs(s: WslHereSettings | undefined): string[] {
	const { defaultFolder, distro, profile, tab } = s ?? {};
	return ["-Agent", "shell", ...claudeHereArgs({ defaultFolder, distro, profile, tab })];
}

/**
 * Open a WSL shell (the distribution's default login shell) in the folder of the focused
 * Explorer window, with the same folder choice and mounts as Claude Here. Nothing is started in
 * it, so it gets no key.
 */
export function startWslHere(settings: WslHereSettings | undefined): Promise<ScriptResult> {
	return runScript("claude-here.ps1", wslHereArgs(settings), 45000);
}
