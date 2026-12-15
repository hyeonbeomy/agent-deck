import assert from "node:assert/strict";
import { test } from "node:test";

import {
	AGY_HOOK_NAME,
	agyToolHooksSafe,
	CODEX_EVENTS,
	cmdWrapper,
	hookCommand,
	mergeAgyHooks,
	mergeCodexHooks
} from "../hooks/windows/agent-hooks-merge.mjs";
import { agentHereArgs, wslHereArgs } from "../src/agent-here";
import { renderAgentHere, renderClaudeHere, renderWslHere } from "../src/render";

/* ---------- Codex Here / agy Here ---------- */

test("agentHereArgs names the agent and passes trimmed settings", () => {
	assert.deepEqual(agentHereArgs("codex", undefined), ["-Agent", "codex"]);
	assert.deepEqual(agentHereArgs("agy", { defaultFolder: "  ", args: " " }), ["-Agent", "agy"]);
	assert.deepEqual(
		agentHereArgs("agy", { defaultFolder: " C:/work ", distro: "Ubuntu", profile: "Ubuntu", tab: true, keepShell: true, args: " --mode plan " }),
		["-Agent", "agy", "-DefaultFolder", "C:/work", "-Distro", "Ubuntu", "-TerminalProfile", "Ubuntu", "-Tab", "-KeepShell", "-AgentArgs", "--mode plan"]
	);
});

test("wslHereArgs opens a plain shell and drops what only applies to an agent", () => {
	assert.deepEqual(wslHereArgs(undefined), ["-Agent", "shell"]);
	const settings = { defaultFolder: " C:/work ", distro: "Ubuntu", profile: "", tab: true, keepShell: true, args: "--x" };
	assert.deepEqual(wslHereArgs(settings), ["-Agent", "shell", "-DefaultFolder", "C:/work", "-Distro", "Ubuntu", "-Tab"]);
});

function svgOf(uri: string): string {
	const comma = uri.indexOf(",");
	return Buffer.from(uri.slice(comma + 1), "base64").toString("utf8");
}

test("renderAgentHere draws a key per agent, in the agent's colours", () => {
	const codex = svgOf(renderAgentHere("codex"));
	const agy = svgOf(renderAgentHere("agy"));
	assert.ok(codex.includes("CODEX HERE") && codex.includes("#a5b4fc"));
	assert.ok(agy.includes("AGY HERE") && agy.includes("#67e8f9"));
	assert.ok(svgOf(renderClaudeHere()).includes("CLAUDE HERE"));
	assert.ok(codex.includes("WSL · TERMINAL") && agy.includes("WSL · TERMINAL"), "all three launch through WSL");
	const wsl = svgOf(renderWslHere());
	assert.ok(wsl.includes("WSL HERE") && wsl.includes("#86efac") && wsl.includes("TERMINAL"));
});

/* ---------- hooks.json merging ---------- */

const CODEX_CMD = "C:\\Users\\me\\.claude\\agent-deck\\codex-hook.cmd";
const AGY_CMD = "C:\\Users\\me\\.claude\\agent-deck\\agy-hook.cmd";

test("hookCommand quotes only paths with spaces", () => {
	assert.equal(hookCommand(CODEX_CMD), CODEX_CMD);
	assert.equal(hookCommand("C:\\Users\\John Doe\\x.cmd"), '"C:\\Users\\John Doe\\x.cmd"');
});

test("mergeCodexHooks adds one entry per event and keeps other tools' hooks", () => {
	const other = { hooks: { Stop: [{ hooks: [{ type: "command", command: "C:/other/stop.cmd" }] }] } };
	const out = mergeCodexHooks(other, { mode: "install", command: CODEX_CMD });
	for (const event of CODEX_EVENTS) {
		const ours = out.hooks[event].flatMap((g: { hooks: { command: string }[] }) => g.hooks).filter((h: { command: string }) => h.command === CODEX_CMD);
		assert.equal(ours.length, 1, event);
	}
	assert.equal(out.hooks.Stop.length, 2);
	assert.equal(out.hooks.Stop[0].hooks[0].command, "C:/other/stop.cmd");
	assert.equal(other.hooks.Stop.length, 1, "input is not modified");
});

test("mergeCodexHooks is idempotent and uninstall restores the original", () => {
	const other = { hooks: { Stop: [{ hooks: [{ type: "command", command: "C:/other/stop.cmd" }] }] } };
	const once = mergeCodexHooks(other, { mode: "install", command: CODEX_CMD });
	const twice = mergeCodexHooks(once, { mode: "install", command: CODEX_CMD });
	assert.deepEqual(twice, once);
	assert.deepEqual(mergeCodexHooks(twice, { mode: "uninstall", command: "" }), other);
	assert.deepEqual(mergeCodexHooks(mergeCodexHooks(undefined, { mode: "install", command: CODEX_CMD }), { mode: "uninstall", command: "" }), {});
});

test("mergeAgyHooks writes a named entry in agy's format and leaves other named hooks", () => {
	const other = { "lint-checker": { PostToolUse: [{ matcher: "run_command", hooks: [{ command: "./lint.sh" }] }] } };
	const out = mergeAgyHooks(other, { mode: "install", command: AGY_CMD });
	assert.deepEqual(out["lint-checker"], other["lint-checker"]);
	const ours = out[AGY_HOOK_NAME];
	assert.equal(ours.SessionStart[0].command, AGY_CMD);
	assert.equal(ours.PreInvocation[0].command, AGY_CMD);
	assert.equal(ours.Stop[0].command, AGY_CMD);
	assert.equal(ours.PreToolUse[0].matcher, "*");
	assert.equal(ours.PreToolUse[0].hooks[0].command, AGY_CMD);
	assert.equal(mergeAgyHooks(out, { mode: "install", command: AGY_CMD, toolHooks: false })[AGY_HOOK_NAME].PreToolUse, undefined);
	assert.deepEqual(mergeAgyHooks(out, { mode: "uninstall", command: "" }), other);
});

test("agyToolHooksSafe: PreToolUse only from agy 1.5.30 on", () => {
	assert.equal(agyToolHooksSafe("1.5.31"), true);
	assert.equal(agyToolHooksSafe("1.5.30"), true);
	assert.equal(agyToolHooksSafe("1.5.29"), false);
	assert.equal(agyToolHooksSafe("1.4.99"), false);
	assert.equal(agyToolHooksSafe("2.0.0"), true);
	assert.equal(agyToolHooksSafe(""), true);
});

test("cmdWrapper runs the script next to it with a fixed node.exe", () => {
	assert.equal(cmdWrapper("C:/Program Files/nodejs/node.exe", "agy-hook.mjs"), '@echo off\r\n"C:\\Program Files\\nodejs\\node.exe" "%~dp0agy-hook.mjs"\r\n');
});
