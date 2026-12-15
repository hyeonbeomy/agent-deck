#!/usr/bin/env node
// Agent Deck - agy (Antigravity CLI) hook for agy running natively on Windows.
//
// install.mjs --agents agy registers this script (through agy-hook.cmd, which runs it with
// node.exe) as the "agent-deck" entry of %USERPROFILE%\.gemini\config\hooks.json for
// SessionStart, PreInvocation, PreToolUse and Stop.
//
// Each run forwards the event to the plugin on 127.0.0.1:39217 (AGENT_DECK_PORT) together with
// this script's parent process id: for a session it hasn't seen yet, the plugin walks up from
// there to agy.exe before answering (window focus, exit detection, headless runs get no key).
//
// agy parses a hook's output strictly and runs hooks synchronously, so the answer is "{}" -
// no decision, no injected steps; tool permissions keep working as configured (agy 1.5.30 or
// later; earlier versions read "{}" from a PreToolUse hook as a denial, see install.mjs).
//
// Environment:
//   AGENT_DECK_PORT   plugin port (default 39217)
//   AGENT_DECK_LABEL  name to show on the key instead of the project folder name

import path from "node:path";

const port = process.env.AGENT_DECK_PORT ?? "39217";

process.stdout.write("{}\n");

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);

let payload;
try {
	payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
} catch {
	process.exit(0);
}
if (typeof payload !== "object" || payload === null || typeof payload.hookEventName !== "string") process.exit(0);

// Hooks run in the folder of hooks.json, so the project comes from the payload, not process.cwd().
const workspaces = Array.isArray(payload.workspacePaths) ? payload.workspacePaths : [];
const cwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : typeof workspaces[0] === "string" ? workspaces[0] : "";
const label = process.env.AGENT_DECK_LABEL || (cwd && (path.win32.basename(cwd) || path.posix.basename(cwd))) || undefined;

try {
	await fetch(`http://127.0.0.1:${port}/agy`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ ...payload, deck: { label, ts: Date.now(), ppid: process.ppid } }),
		// The first event of a session waits about a second while the plugin finds agy.exe.
		signal: AbortSignal.timeout(10000)
	});
} catch {
	// Plugin not running: nothing to do.
}
