import assert from "node:assert/strict";
import { test } from "node:test";

import { parseAgentPid } from "../src/agent-pid";
import { parseWatchLine } from "../src/agent-watch";
import { HookRouter } from "../src/hook-router";
import type { Adoption, HookSource } from "../src/sessions";
import { sameFolder, SessionStore } from "../src/sessions";

const silent = { info() {}, warn() {}, debug() {} };

function codex(store: SessionStore, event: string, ts: number, extra: Record<string, unknown> = {}): boolean {
	return store.applyCodex({ hook_event_name: event, session_id: "c1", cwd: "C:\\work\\proj", deck: { ts }, ...extra });
}

function agy(store: SessionStore, event: string, ts: number, extra: Record<string, unknown> = {}): boolean {
	return store.applyAgy({ hookEventName: event, conversationId: "a1", cwd: "C:\\work\\site", deck: { ts }, ...extra });
}

/* ---------- Codex hooks ---------- */

test("codex hook: SessionStart makes a sleeping key labelled by the folder", () => {
	const store = new SessionStore(() => 1000);
	assert.equal(codex(store, "SessionStart", 1), true);
	const s = store.get("codex:c1");
	assert.equal(s?.source, "codex");
	assert.equal(s?.state, "ready");
	assert.equal(s?.label, "proj");
});

test("codex hook: prompt -> working, tool -> working with tool name, approval -> attention, stop -> done", () => {
	const store = new SessionStore(() => 1000);
	codex(store, "UserPromptSubmit", 1);
	assert.equal(store.get("codex:c1")?.state, "working");
	codex(store, "PreToolUse", 2, { tool_name: "shell" });
	assert.equal(store.get("codex:c1")?.detail, "shell");
	codex(store, "PermissionRequest", 3, { tool_name: "shell" });
	assert.equal(store.get("codex:c1")?.state, "attention");
	assert.equal(store.get("codex:c1")?.attentionKind, "permission");
	codex(store, "PostToolUse", 4, { tool_name: "shell" });
	assert.equal(store.get("codex:c1")?.state, "working");
	codex(store, "Stop", 5);
	assert.equal(store.get("codex:c1")?.state, "done");
	assert.equal(store.get("codex:c1")?.seen, false);
});

test("codex hook: request_user_input is a question; Interrupt puts the key to sleep", () => {
	const store = new SessionStore(() => 1000);
	codex(store, "PreToolUse", 1, { tool_name: "request_user_input" });
	assert.equal(store.get("codex:c1")?.attentionKind, "question");
	codex(store, "Interrupt", 2);
	assert.equal(store.get("codex:c1")?.state, "ready");
});

test("codex hook: a subagent's Stop does not end the main turn", () => {
	const store = new SessionStore(() => 1000);
	codex(store, "UserPromptSubmit", 1);
	codex(store, "Stop", 2, { agent_id: "sub-1" });
	assert.equal(store.get("codex:c1")?.state, "working");
});

test("codex hook: SessionEnd removes the key and late events don't bring it back", () => {
	const store = new SessionStore(() => 1000);
	codex(store, "UserPromptSubmit", 1);
	codex(store, "SessionEnd", 2);
	assert.equal(store.get("codex:c1"), undefined);
	assert.equal(codex(store, "PostToolUse", 3), false);
	assert.equal(store.get("codex:c1"), undefined);
});

test("codex: legacy notify payloads still mark a turn done", () => {
	const store = new SessionStore(() => 1000);
	store.applyCodex({ type: "agent-turn-complete", "thread-id": "t9", cwd: "C:\\work\\old" });
	assert.equal(store.get("codex:t9")?.state, "done");
	assert.equal(store.get("codex:t9")?.label, "old");
});

/* ---------- agy hooks ---------- */

test("agy hook: SessionStart -> ready, PreInvocation -> working, PreToolUse -> tool name", () => {
	const store = new SessionStore(() => 1000);
	agy(store, "SessionStart", 1);
	assert.equal(store.get("agy:a1")?.state, "ready");
	assert.equal(store.get("agy:a1")?.label, "site");
	agy(store, "PreInvocation", 2, { invocationNum: 0 });
	assert.equal(store.get("agy:a1")?.state, "working");
	agy(store, "PreToolUse", 3, { toolCall: { id: "t", name: "run_command", args: {} } });
	assert.equal(store.get("agy:a1")?.detail, "run_command");
	agy(store, "PreInvocation", 4, { invocationNum: 1 });
	assert.equal(store.get("agy:a1")?.detail, "run_command", "a follow-up model call keeps the last tool");
	agy(store, "PreInvocation", 5, { invocationNum: 0 });
	assert.equal(store.get("agy:a1")?.detail, undefined, "a new turn starts clean");
});

test("agy hook: label falls back to the first workspace when cwd is missing", () => {
	const store = new SessionStore(() => 1000);
	store.applyAgy({ hookEventName: "SessionStart", conversationId: "a2", workspacePaths: ["C:\\repos\\deck"], deck: { ts: 1 } });
	assert.equal(store.get("agy:a2")?.label, "deck");
});

test("agy hook: Stop reasons map to done, error, ready; a stop waiting on background work stays working", () => {
	const store = new SessionStore(() => 1000);
	agy(store, "PreInvocation", 1, { invocationNum: 0 });
	agy(store, "Stop", 2, { terminationReason: "NO_TOOL_CALL", fullyIdle: false });
	assert.equal(store.get("agy:a1")?.state, "working");
	agy(store, "Stop", 3, { terminationReason: "NO_TOOL_CALL", fullyIdle: true });
	assert.equal(store.get("agy:a1")?.state, "done");
	agy(store, "Stop", 4, { terminationReason: "ERROR", error: "quota exceeded" });
	assert.equal(store.get("agy:a1")?.state, "error");
	assert.equal(store.get("agy:a1")?.detail, "quota exceeded");
	agy(store, "Stop", 5, { terminationReason: "USER_CANCELED" });
	assert.equal(store.get("agy:a1")?.state, "ready");
});

test("agy hook: subagents report under their root conversation and don't end its turn", () => {
	const store = new SessionStore(() => 1000);
	agy(store, "PreInvocation", 1, { invocationNum: 0, rootConversationId: "a1" });
	const sub = { conversationId: "sub-7", rootConversationId: "a1" };
	agy(store, "PreToolUse", 2, { ...sub, toolCall: { name: "view_file" } });
	assert.equal(store.get("agy:a1")?.detail, "view_file");
	agy(store, "Stop", 3, { ...sub, terminationReason: "NO_TOOL_CALL", fullyIdle: true });
	assert.equal(store.get("agy:a1")?.state, "working");
	assert.equal(store.get("agy:sub-7"), undefined);
	assert.equal(store.list().length, 1);
});

test("agy hook: events older than the last one are ignored", () => {
	const store = new SessionStore(() => 1000);
	agy(store, "Stop", 10, { terminationReason: "NO_TOOL_CALL", fullyIdle: true });
	agy(store, "PreInvocation", 9, { invocationNum: 0 });
	assert.equal(store.get("agy:a1")?.state, "done");
});

/* ---------- adoption: pid, hidden, one key per process ---------- */

test("adopt: a hidden session never gets a key", () => {
	const store = new SessionStore(() => 1000);
	assert.equal(store.needsAdoption("codex", "c1"), true);
	store.adopt("codex", "c1", { hidden: "app-server", pid: 77 });
	assert.equal(store.needsAdoption("codex", "c1"), false);
	assert.equal(codex(store, "UserPromptSubmit", 1), false);
	assert.equal(store.list().length, 0);
});

test("adopt: the pid is set from the first event on, and a dead process removes the key", () => {
	const store = new SessionStore(() => 1000);
	store.adopt("agy", "a1", { pid: 501 });
	agy(store, "SessionStart", 1);
	assert.equal(store.get("agy:a1")?.pid, 501);
	let alive = true;
	store.pruneDead(() => alive);
	assert.ok(store.get("agy:a1"));
	alive = false;
	store.pruneDead(() => alive);
	assert.equal(store.get("agy:a1"), undefined);
	assert.equal(agy(store, "PreInvocation", 2, { invocationNum: 0 }), false, "no resurrection after exit");
});

test("adopt: a second conversation in the same process folds into the first key", () => {
	const store = new SessionStore(() => 1000);
	store.adopt("codex", "c1", { pid: 900 });
	codex(store, "SessionStart", 1);
	store.adopt("codex", "c2", { pid: 900 });
	assert.equal(store.sessionKey("codex", "c2"), "codex:c1");
	store.applyCodex({ hook_event_name: "UserPromptSubmit", session_id: "c2", cwd: "C:\\work\\proj", deck: { ts: 2 } });
	assert.equal(store.list().length, 1);
	assert.equal(store.get("codex:c1")?.state, "working");
	// The folded conversation ending is not the terminal closing.
	store.applyCodex({ hook_event_name: "SessionEnd", session_id: "c2", deck: { ts: 3 } });
	assert.ok(store.get("codex:c1"));
});

test("registry sync leaves Codex and agy sessions alone", () => {
	const store = new SessionStore(() => 1000);
	store.adopt("codex", "c1", { pid: 900 });
	codex(store, "SessionStart", 1);
	store.syncRegistry([]);
	assert.ok(store.get("codex:c1"));
});

/* ---------- agent-pid.ps1 output ---------- */

test("parseAgentPid reads the helper's one-line answer", () => {
	assert.deepEqual(parseAgentPid("pid=1234\r\n"), { pid: 1234 });
	assert.deepEqual(parseAgentPid("hidden=app-server pid=29364"), { pid: 29364, hidden: "app-server" });
	assert.deepEqual(parseAgentPid("none"), { hidden: "no-agent-process" });
	assert.deepEqual(parseAgentPid("something went wrong"), {});
	assert.deepEqual(parseAgentPid(""), {});
});

/* ---------- router ---------- */

test("router: looks up a new session's process once, before its first event is applied", async () => {
	const store = new SessionStore(() => 1000);
	const calls: [HookSource, number][] = [];
	let release!: () => void;
	const gate = new Promise<void>((r) => (release = r));
	const router = new HookRouter(store, silent, async (source, ppid): Promise<Adoption> => {
		calls.push([source, ppid]);
		await gate;
		return { pid: 4321 };
	});
	const first = router.handle("agy", { hookEventName: "SessionStart", conversationId: "a1", cwd: "C:\\w\\x", deck: { ts: 1, ppid: 55 } });
	const second = router.handle("agy", { hookEventName: "PreInvocation", invocationNum: 0, conversationId: "a1", cwd: "C:\\w\\x", deck: { ts: 2, ppid: 55 } });
	assert.equal(store.list().length, 0, "nothing shown while the lookup runs");
	release();
	await Promise.all([first, second]);
	assert.deepEqual(calls, [["agy", 55]]);
	assert.equal(store.get("agy:a1")?.pid, 4321);
	assert.equal(store.get("agy:a1")?.state, "working");
	await router.handle("agy", { hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", fullyIdle: true, conversationId: "a1", deck: { ts: 3, ppid: 56 } });
	assert.equal(calls.length, 1, "known sessions are not looked up again");
});

test("router: desktop-app sessions are dropped, failed lookups still show the key", async () => {
	const store = new SessionStore(() => 1000);
	const hidden = new HookRouter(store, silent, async () => ({ hidden: "app-server", pid: 1 }));
	await hidden.handle("codex", { hook_event_name: "UserPromptSubmit", session_id: "desk", deck: { ts: 1, ppid: 9 } });
	assert.equal(store.get("codex:desk"), undefined);

	const failing = new HookRouter(store, silent, async () => ({}));
	await failing.handle("codex", { hook_event_name: "UserPromptSubmit", session_id: "term", cwd: "C:\\a\\b", deck: { ts: 1, ppid: 9 } });
	assert.equal(store.get("codex:term")?.state, "working");
	assert.equal(store.get("codex:term")?.pid, undefined);
});

/* ---------- process watcher ---------- */

test("parseWatchLine reads agent-watch.ps1's JSON lines", () => {
	assert.deepEqual(parseWatchLine('{"type":"start","agent":"agy","pid":21752,"cwd":"C:\\\\work\\\\site\\\\"}'), {
		type: "start",
		agent: "agy",
		pid: 21752,
		cwd: "C:\\work\\site\\"
	});
	assert.deepEqual(parseWatchLine('{"type":"exit","pid":21752}'), { type: "exit", pid: 21752 });
	assert.equal(parseWatchLine('{"type":"start","agent":"claude","pid":1}'), undefined);
	assert.equal(parseWatchLine('{"type":"start","agent":"agy","pid":-1}'), undefined);
	assert.equal(parseWatchLine("WARNING: something"), undefined);
});

test("a started agy process gets a sleeping key at once; its hook events land on that key", async () => {
	const store = new SessionStore(() => 1000);
	store.processStarted("agy", 21752, "C:\\Users\\me\\Documents\\");
	const s = store.get("agy:pid-21752");
	assert.equal(s?.label, "Documents");
	assert.equal(s?.state, "ready");
	assert.equal(s?.pid, 21752);
	store.processStarted("agy", 21752, "C:\\elsewhere");
	assert.equal(store.list().length, 1, "reported twice, still one key");

	const router = new HookRouter(store, silent, async () => ({ pid: 21752 }));
	await router.handle("agy", { hookEventName: "SessionStart", conversationId: "conv-1", cwd: "C:\\Users\\me\\Documents", deck: { ts: 1, ppid: 9 } });
	await router.handle("agy", { hookEventName: "PreInvocation", invocationNum: 0, conversationId: "conv-1", deck: { ts: 2, ppid: 9 } });
	assert.equal(store.list().length, 1);
	assert.equal(store.get("agy:pid-21752")?.state, "working");

	store.processExited(21752);
	assert.equal(store.list().length, 0);
	assert.equal(store.applyAgy({ hookEventName: "Stop", conversationId: "conv-1", terminationReason: "NO_TOOL_CALL", deck: { ts: 3 } }), false);
});

test("a hook session created before the watcher noticed the process is not doubled", () => {
	const store = new SessionStore(() => 1000);
	store.adopt("codex", "c1", { pid: 700 });
	codex(store, "UserPromptSubmit", 1);
	store.processStarted("codex", 700, "C:\\work\\proj");
	assert.equal(store.list().length, 1);
	assert.equal(store.get("codex:c1")?.state, "working");
});

test("processExited leaves Claude sessions alone", () => {
	const store = new SessionStore(() => 1000);
	store.syncRegistry([{ pid: 55, sessionId: "cl", status: "busy", statusUpdatedAt: 1, startedAt: 1 }]);
	store.processExited(55);
	assert.ok(store.get("claude:cl"));
});

/* ---------- Codex background server (sessions of every terminal run in one daemon) ---------- */

test("parseAgentPid: daemon", () => {
	assert.deepEqual(parseAgentPid("daemon pid=57176\r\n"), { daemon: true });
});

test("sameFolder ignores case, slashes, trailing separators and the \\\\?\\ prefix", () => {
	assert.ok(sameFolder("C:\\Users\\me\\Documents\\", "c:/users/me/documents"));
	assert.ok(sameFolder("\\\\?\\C:\\work\\proj", "C:\\work\\proj"));
	assert.ok(!sameFolder("C:\\work\\proj", "C:\\work\\proj2"));
	assert.ok(!sameFolder(undefined, "C:\\work"));
});

function codexEvent(id: string, event: string, ts: number, cwd = "C:\\work\\proj") {
	return { hook_event_name: event, session_id: id, cwd, deck: { ts, ppid: 77 } };
}

test("daemon-run Codex sessions land on the terminal in their folder, one terminal each", async () => {
	let t = 1000;
	const store = new SessionStore(() => t);
	store.processStarted("codex", 100, "C:\\work\\proj\\");
	t = 2000;
	store.processStarted("codex", 200, "C:\\work\\proj");
	t = 3000;
	store.processStarted("codex", 300, "C:\\work\\other");
	const router = new HookRouter(store, silent, async () => ({ daemon: true }), 0);

	await router.handle("codex", codexEvent("s1", "SessionStart", 1));
	await router.handle("codex", codexEvent("s2", "SessionStart", 2));
	await router.handle("codex", codexEvent("s3", "SessionStart", 3, "C:\\work\\other"));
	assert.equal(store.sessionKey("codex", "s1"), "codex:pid-100", "oldest unclaimed terminal first");
	assert.equal(store.sessionKey("codex", "s2"), "codex:pid-200");
	assert.equal(store.sessionKey("codex", "s3"), "codex:pid-300");
	assert.equal(store.list().length, 3);

	await router.handle("codex", codexEvent("s2", "UserPromptSubmit", 4));
	assert.equal(store.get("codex:pid-200")?.state, "working");
	assert.equal(store.get("codex:pid-100")?.state, "ready");

	// /new in a terminal of that folder: no unclaimed terminal left, the newest one there takes it.
	await router.handle("codex", codexEvent("s4", "UserPromptSubmit", 5));
	assert.equal(store.sessionKey("codex", "s4"), "codex:pid-200");
	assert.equal(store.list().length, 3);
});

test("daemon-run Codex session started with --cd elsewhere: the only unclaimed terminal takes it", async () => {
	const store = new SessionStore(() => 1000);
	store.processStarted("codex", 100, "C:\\Users\\me");
	const router = new HookRouter(store, silent, async () => ({ daemon: true }), 0);
	await router.handle("codex", codexEvent("s1", "SessionStart", 1, "D:\\repo"));
	assert.equal(store.sessionKey("codex", "s1"), "codex:pid-100");
});

test("daemon-run Codex session waits for the watcher to report its terminal", async () => {
	const store = new SessionStore(() => 1000);
	const router = new HookRouter(store, silent, async () => ({ daemon: true }), 2000);
	setTimeout(() => store.processStarted("codex", 100, "C:\\work\\proj"), 300);
	await router.handle("codex", codexEvent("s1", "UserPromptSubmit", 1));
	assert.equal(store.sessionKey("codex", "s1"), "codex:pid-100");
	assert.equal(store.get("codex:pid-100")?.state, "working");
});

test("daemon-run Codex session without any terminal gets no key", async () => {
	const store = new SessionStore(() => 1000);
	const router = new HookRouter(store, silent, async () => ({ daemon: true }), 0);
	await router.handle("codex", codexEvent("s1", "UserPromptSubmit", 1));
	assert.equal(store.list().length, 0);
	await router.handle("codex", codexEvent("s1", "Stop", 2));
	assert.equal(store.list().length, 0);
});

/* ---------- agents in WSL (Codex Here / agy Here tag the terminal's wsl.exe) ---------- */

test("parseWatchLine reads a tagged wsl.exe session", () => {
	assert.deepEqual(parseWatchLine('{"type":"start","agent":"codex","pid":4242,"cwd":"/mnt/c/work","tab":"0edda7c989b8","wsl":true}'), {
		type: "start",
		agent: "codex",
		pid: 4242,
		cwd: "/mnt/c/work",
		tab: "0edda7c989b8",
		wsl: true
	});
});

function wslEvent(source: "codex" | "agy", id: string, event: string, ts: number, deck: Record<string, unknown>, cwd = "/mnt/c/work") {
	return source === "codex"
		? { hook_event_name: event, session_id: id, cwd, deck: { ts, wsl: "Ubuntu", ...deck } }
		: { hookEventName: event, conversationId: id, cwd, deck: { ts, wsl: "Ubuntu", ...deck } };
}

test("a WSL agy hook lands on the key of the terminal agy Here tagged", async () => {
	const store = new SessionStore(() => 1000);
	store.processStarted("agy", 4242, "/mnt/c/work", { tab: "t1", wsl: true });
	assert.equal(store.get("agy:pid-4242")?.label, "work");
	assert.equal(store.get("agy:pid-4242")?.wsl, true);
	const router = new HookRouter(store, silent, async () => assert.fail("no Windows process lookup for WSL hooks"), 0);
	await router.handle("agy", wslEvent("agy", "conv", "PreInvocation", 1, { tab: "t1" }));
	assert.equal(store.list().length, 1);
	assert.equal(store.get("agy:pid-4242")?.state, "working");
	await router.handle("agy", wslEvent("agy", "conv", "Stop", 2, { tab: "t1" }));
	assert.equal(store.get("agy:pid-4242")?.state, "done");
	store.processExited(4242);
	assert.equal(store.list().length, 0);
});

test("a WSL hook waits for the watcher to report its tagged terminal", async () => {
	const store = new SessionStore(() => 1000);
	const router = new HookRouter(store, silent, async () => ({}), 2000);
	setTimeout(() => store.processStarted("codex", 4242, "/mnt/c/work", { tab: "t1", wsl: true }), 300);
	await router.handle("codex", wslEvent("codex", "s1", "SessionStart", 1, { tab: "t1", daemon: false }));
	assert.equal(store.sessionKey("codex", "s1"), "codex:pid-4242");
});

test("a WSL Codex hook from the background server goes by folder, among WSL terminals only", async () => {
	const store = new SessionStore(() => 1000);
	store.processStarted("codex", 100, "C:\\work", {});
	store.processStarted("codex", 200, "/mnt/c/a", { tab: "ta", wsl: true });
	store.processStarted("codex", 300, "/mnt/c/b", { tab: "tb", wsl: true });
	const router = new HookRouter(store, silent, async () => ({}), 0);
	// The daemon's AGENT_DECK_TAB is the first terminal's ("ta"); the folder says "b".
	await router.handle("codex", wslEvent("codex", "s1", "UserPromptSubmit", 1, { tab: "ta", daemon: true }, "/mnt/c/b"));
	assert.equal(store.sessionKey("codex", "s1"), "codex:pid-300");
	assert.equal(store.get("codex:pid-300")?.state, "working");
});

test("an agent started by hand in a WSL shell (no tag) keeps a key of its own", async () => {
	const store = new SessionStore(() => 1000);
	store.processStarted("agy", 4242, "/mnt/c/work", { tab: "t1", wsl: true });
	const router = new HookRouter(store, silent, async () => ({}), 0);
	await router.handle("agy", wslEvent("agy", "conv", "PreInvocation", 1, {}, "/home/me/proj"));
	assert.equal(store.get("agy:conv")?.label, "proj");
	assert.equal(store.list().length, 2);
});

test("a quiet watched terminal is not dropped as stale; hook-only sessions still are", () => {
	let t = 1000;
	const store = new SessionStore(() => t);
	store.processStarted("agy", 4242, "/mnt/c/work", { tab: "t1", wsl: true });
	agy(store, "SessionStart", 1);
	t += 13 * 3600_000;
	store.prune();
	assert.ok(store.get("agy:pid-4242"), "terminal key stays while its process runs");
	assert.equal(store.get("agy:a1"), undefined);
});
