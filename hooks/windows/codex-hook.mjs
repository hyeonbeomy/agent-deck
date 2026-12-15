#!/usr/bin/env node
// Agent Deck - Codex hook for Codex running natively on Windows.
//
// install.mjs --agents codex registers this script (through codex-hook.cmd, which runs it with
// node.exe) in %USERPROFILE%\.codex\hooks.json for SessionStart, UserPromptSubmit, PreToolUse,
// PermissionRequest, PostToolUse, Stop, Interrupt and SessionEnd. Codex asks once, at its next
// start, to review the new hooks; they run only after that.
//
// Each run forwards the event to the plugin on 127.0.0.1:39217 (AGENT_DECK_PORT) together with
// this script's parent process id: for a session it hasn't seen yet, the plugin walks up from
// there to codex.exe before answering (window focus, exit detection, and telling terminal
// sessions from the Codex desktop app's). The script prints nothing, so it never changes what
// Codex decides.
//
// Environment:
//   AGENT_DECK_PORT   plugin port (default 39217)
//   AGENT_DECK_LABEL  name to show on the key instead of the project folder name

import path from "node:path";

const port = process.env.AGENT_DECK_PORT ?? "39217";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);

let payload;
try {
	payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
} catch {
	process.exit(0);
}
if (typeof payload !== "object" || payload === null || typeof payload.hook_event_name !== "string") process.exit(0);

const cwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : "";
const label = process.env.AGENT_DECK_LABEL || (cwd && (path.win32.basename(cwd) || path.posix.basename(cwd))) || undefined;

try {
	await fetch(`http://127.0.0.1:${port}/codex`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ ...payload, deck: { label, ts: Date.now(), ppid: process.ppid } }),
		// The first event of a session waits about a second while the plugin finds codex.exe.
		signal: AbortSignal.timeout(10000)
	});
} catch {
	// Plugin not running: nothing to do.
}
