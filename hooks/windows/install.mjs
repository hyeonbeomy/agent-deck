#!/usr/bin/env node
// Agent Deck - install the hooks for agents running natively on Windows.
//
//   node hooks\windows\install.mjs                      Claude Code hooks (install or update, safe to re-run)
//   node hooks\windows\install.mjs --agents codex,agy   Codex and agy (Antigravity CLI) hooks
//   node hooks\windows\install.mjs --agents all         all three
//   node hooks\windows\install.mjs --keep-title         don't turn off Claude Code's own terminal-title updates
//   node hooks\windows\install.mjs --uninstall [--agents ...]   remove the hooks again
//
// What it does (a timestamped backup is made of every file it changes):
//   claude  copies the hook scripts to %USERPROFILE%\.claude\agent-deck\ and adds hook entries to
//           %USERPROFILE%\.claude\settings.json; sets CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1 so Claude
//           Code doesn't overwrite the "[cc:...]" marker the plugin uses to find each window.
//           The plugin also finds Claude sessions on its own (~/.claude/sessions); the hook adds
//           exact tab focus, tool names and the question/approval split.
//   codex   adds entries to %USERPROFILE%\.codex\hooks.json (CODEX_HOME). Without them Codex
//           sessions don't get a key. Codex asks once, at its next start, to review new hooks.
//   agy     adds an "agent-deck" entry to %USERPROFILE%\.gemini\config\hooks.json. Without it
//           agy sessions don't get a key.
// Hooks of other tools are left untouched; earlier Agent Deck entries are replaced.

import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { agyToolHooksSafe, cmdWrapper, hookCommand, mergeAgyHooks, mergeCodexHooks } from "./agent-hooks-merge.mjs";
import { mergeSettings } from "./settings-merge.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const port = process.env.AGENT_DECK_PORT ?? "39217";
const AGENTS = ["claude", "codex", "agy"];

let mode = "install";
let keepTitle = false;
let agents = ["claude"];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
	const arg = argv[i];
	if (arg === "--uninstall") mode = "uninstall";
	else if (arg === "--keep-title") keepTitle = true;
	else if (arg === "--agents" || arg.startsWith("--agents=")) {
		const list = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
		agents = (list ?? "").toLowerCase() === "all" ? AGENTS : (list ?? "").split(",").map((a) => a.trim().toLowerCase()).filter(Boolean);
		const unknown = agents.filter((a) => !AGENTS.includes(a));
		if (agents.length === 0 || unknown.length > 0) {
			console.error(`--agents takes a comma-separated list of ${AGENTS.join(", ")} (or "all"); got: ${list ?? ""}`);
			process.exit(2);
		}
	} else {
		console.error(`unknown option: ${arg}`);
		process.exit(2);
	}
}

const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const codexDir = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
const agyHooksPath = path.join(os.homedir(), ".gemini", "config", "hooks.json");
/** Every hook script lives here, whichever agent runs it. */
const dest = path.join(claudeDir, "agent-deck");
const slash = (p) => p.replace(/\\/g, "/");
const nodePath = process.execPath;

const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");

/** Parsed JSON file (undefined when missing or empty), backed up before it is changed. */
function readJson(file) {
	if (!fs.existsSync(file) || fs.statSync(file).size === 0) return undefined;
	let data;
	try {
		data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
	} catch (err) {
		console.error(`${file} is not valid JSON (${err.message}); fix it first.`);
		process.exit(1);
	}
	const backup = `${file}.bak.${stamp}`;
	fs.copyFileSync(file, backup);
	console.log(`backup: ${backup}`);
	return data;
}

function writeJson(file, data) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
	console.log(`updated: ${file}`);
}

/** Copy a hook script next to the others and give it a .cmd wrapper that runs it with this node.exe. */
function installScript(script) {
	fs.mkdirSync(dest, { recursive: true });
	fs.copyFileSync(path.join(here, script), path.join(dest, script));
	const wrapper = path.join(dest, script.replace(/\.mjs$/, ".cmd"));
	fs.writeFileSync(wrapper, cmdWrapper(nodePath, script), "utf8");
	return wrapper;
}

function agyVersion() {
	try {
		return execSync("agy --version", { encoding: "utf8", timeout: 20000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();
	} catch {
		return "";
	}
}

const notes = [];

if (agents.includes("claude")) {
	console.log("== Claude Code");
	const settingsPath = path.join(claudeDir, "settings.json");
	const settings = readJson(settingsPath);
	if (mode === "install") {
		fs.mkdirSync(dest, { recursive: true });
		for (const file of ["agent-deck-hook.mjs", "codex-notify.mjs"]) fs.copyFileSync(path.join(here, file), path.join(dest, file));
	}
	const merged = mergeSettings(settings, { mode, nodePath: slash(nodePath), hookPath: slash(path.join(dest, "agent-deck-hook.mjs")), keepTitle });
	writeJson(settingsPath, merged);
	notes.push("Claude Code: restart running sessions (hooks are read at startup).");
}

if (agents.includes("codex")) {
	console.log("== Codex");
	const hooksPath = path.join(codexDir, "hooks.json");
	const command = mode === "install" ? hookCommand(installScript("codex-hook.mjs")) : "";
	writeJson(hooksPath, mergeCodexHooks(readJson(hooksPath), { mode, command }));
	notes.push("Codex: restart running sessions (hooks are read at startup).");
	if (mode === "install") {
		notes.push("Codex: at its next start Codex asks to review the new hooks (or use /hooks); they only run once trusted.");
		notes.push("Codex: a notify line pointing at agent-deck's codex-notify.mjs in config.toml is no longer needed.");
	}
}

if (agents.includes("agy")) {
	console.log("== agy (Antigravity CLI)");
	let toolHooks = true;
	if (mode === "install") {
		const version = agyVersion();
		toolHooks = agyToolHooksSafe(version);
		if (!toolHooks) notes.push(`agy ${version}: tool names left out (PreToolUse); agy before 1.5.30 reads an empty hook answer as "deny". Update agy and re-run.`);
	}
	const command = mode === "install" ? hookCommand(installScript("agy-hook.mjs")) : "";
	writeJson(agyHooksPath, mergeAgyHooks(readJson(agyHooksPath), { mode, command, toolHooks }));
	notes.push("agy: restart running sessions (hooks are read at startup).");
}

if (mode === "uninstall") {
	// Remove the scripts once no agent's hooks use them any more.
	const uses = (file, mark) => fs.existsSync(file) && fs.readFileSync(file, "utf8").includes(mark);
	const inUse =
		uses(path.join(claudeDir, "settings.json"), "agent-deck-hook.mjs") ||
		uses(path.join(codexDir, "hooks.json"), "codex-hook.cmd") ||
		uses(agyHooksPath, "agy-hook.cmd");
	if (!inUse) fs.rmSync(dest, { recursive: true, force: true });
	console.log("Agent Deck hooks removed.");
	for (const n of notes) console.log(`  - ${n}`);
	process.exit(0);
}

console.log(`hook scripts: ${dest}`);
console.log();
try {
	const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
	console.log(res.ok ? `Stream Deck plugin reachable on 127.0.0.1:${port}.` : `Plugin answered HTTP ${res.status} on 127.0.0.1:${port}.`);
} catch {
	console.log(`WARNING: can't reach the plugin on 127.0.0.1:${port}.`);
	console.log("  - Is the Stream Deck app running with the Agent Deck plugin installed?");
}
console.log();
console.log("Next:");
for (const n of notes) console.log(`  - ${n}`);
