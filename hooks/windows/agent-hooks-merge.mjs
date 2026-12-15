// Agent Deck - add or remove the Agent Deck entries in Codex's and agy's hooks.json.
// Pure functions (no I/O) so install.mjs stays small and this logic can be unit-tested.

/** Codex hook entries whose command mentions this file belong to Agent Deck. */
export const CODEX_HOOK_MARK = "codex-hook.cmd";

/**
 * Codex events the plugin listens to (%USERPROFILE%\.codex\hooks.json). Codex runs hooks before
 * it goes on, so tool events cost one short node.exe run per tool call.
 */
export const CODEX_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PermissionRequest", "PostToolUse", "Stop", "Interrupt", "SessionEnd"];

/** Name of Agent Deck's entry in agy's hooks.json (agy keys hooks by name). */
export const AGY_HOOK_NAME = "agent-deck";

/**
 * agy events the plugin listens to (%USERPROFILE%\.gemini\config\hooks.json). agy runs hooks
 * synchronously, so only what the key needs: session start, turn/model start, tool start, stop.
 */
export const AGY_FLAT_EVENTS = ["SessionStart", "PreInvocation", "Stop"];
export const AGY_TOOL_EVENTS = ["PreToolUse"];

/** Seconds Codex / agy wait for one hook run (the first event of a session takes about a second). */
export const HOOK_TIMEOUT = 15;

/**
 * hooks.json "command" for a script path. Both agents run it through a shell (agy: cmd /c), so
 * the path is quoted only when it has to be: a lone quoted path still runs under cmd /c.
 */
export function hookCommand(cmdPath) {
	return /\s/.test(cmdPath) ? `"${cmdPath}"` : cmdPath;
}

function isMarked(hook, mark) {
	return typeof hook === "object" && hook !== null && typeof hook.command === "string" && hook.command.includes(mark);
}

/** A copy of Codex's `hooks` without Agent Deck entries; groups and events left empty are dropped. */
export function stripCodexHooks(hooks) {
	const out = {};
	for (const [event, groups] of Object.entries(hooks ?? {})) {
		if (!Array.isArray(groups)) {
			out[event] = groups;
			continue;
		}
		const kept = [];
		for (const group of groups) {
			if (typeof group !== "object" || group === null || !Array.isArray(group.hooks)) {
				kept.push(group);
				continue;
			}
			const remaining = group.hooks.filter((h) => !isMarked(h, CODEX_HOOK_MARK));
			if (remaining.length > 0) kept.push({ ...group, hooks: remaining });
		}
		if (kept.length > 0) out[event] = kept;
	}
	return out;
}

/**
 * Codex's hooks.json with Agent Deck installed or removed; other tools' hooks are kept.
 * @param data  parsed hooks.json (may be undefined)
 * @param opts  { mode: "install" | "uninstall", command }
 */
export function mergeCodexHooks(data, { mode, command }) {
	const out = structuredClone(data ?? {});
	const hooks = stripCodexHooks(out.hooks);
	if (mode === "install") {
		for (const event of CODEX_EVENTS) {
			(hooks[event] ??= []).push({ hooks: [{ type: "command", command, timeout: HOOK_TIMEOUT }] });
		}
	}
	if (Object.keys(hooks).length > 0) out.hooks = hooks;
	else delete out.hooks;
	return out;
}

/**
 * agy's hooks.json with Agent Deck's named entry installed or removed; other named hooks are kept.
 * @param data  parsed hooks.json (may be undefined)
 * @param opts  { mode: "install" | "uninstall", command, toolHooks } - toolHooks false leaves out
 *              PreToolUse (agy before 1.5.30 read an empty answer from it as "deny")
 */
export function mergeAgyHooks(data, { mode, command, toolHooks = true }) {
	const out = structuredClone(data ?? {});
	delete out[AGY_HOOK_NAME];
	if (mode === "install") {
		const handler = () => ({ type: "command", command, timeout: HOOK_TIMEOUT });
		const entry = {};
		for (const event of AGY_FLAT_EVENTS) entry[event] = [handler()];
		if (toolHooks) for (const event of AGY_TOOL_EVENTS) entry[event] = [{ matcher: "*", hooks: [handler()] }];
		out[AGY_HOOK_NAME] = entry;
	}
	return out;
}

/** "1.5.31" -> true when at least 1.5.30; unknown versions count as recent. */
export function agyToolHooksSafe(version) {
	const m = /(\d+)\.(\d+)\.(\d+)/.exec(version ?? "");
	if (!m) return true;
	const [major, minor, patch] = m.slice(1).map(Number);
	return major > 1 || (major === 1 && (minor > 5 || (minor === 5 && patch >= 30)));
}

/** Wrapper that runs a hook script with a fixed node.exe (no reliance on PATH inside the agent). */
export function cmdWrapper(nodePath, scriptName) {
	return `@echo off\r\n"${nodePath.replace(/\//g, "\\")}" "%~dp0${scriptName}"\r\n`;
}
