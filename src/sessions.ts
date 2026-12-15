import { EventEmitter } from "node:events";

import { DONE_TO_SLEEP_MS, STALE_AFTER_MS } from "./config";
import type { RegistryEntry } from "./registry";

export type Source = "claude" | "codex" | "agy";
/** Agents whose sessions come only from their hooks (no registry): Codex and agy (Antigravity CLI). */
export type HookSource = Exclude<Source, "claude">;
export type State = "ready" | "working" | "attention" | "done" | "error";
/** permission = tool approval, question = AskUserQuestion, input = registry only says "waiting". */
export type AttentionKind = "permission" | "question" | "input";

export interface Session {
	/** `${source}:${id}` */
	key: string;
	source: Source;
	id: string;
	/** Project name shown on the key (folder name of the project by default). */
	label: string;
	/** Unique marker the hook writes into the terminal title, used to find the window. */
	token?: string;
	cwd?: string;
	/**
	 * Process id of the agent (from the session registry or the process watcher); used to find its
	 * terminal window. For an agent in WSL: the Windows wsl.exe that hosts its terminal.
	 */
	pid?: number;
	/** The agent runs in WSL (its cwd is a Linux path). */
	wsl?: boolean;
	state: State;
	attentionKind?: AttentionKind;
	/** Extra info: tool name, error type, ... */
	detail?: string;
	/** True once the user jumped to a finished session, so the key can calm down. */
	seen: boolean;
	startedAt: number;
	stateSince: number;
	lastEventAt: number;
	/** Ordering timestamp from the hook; events older than this are stale and ignored. */
	lastHookTs: number;
	/** Last registry status applied, so a poll that reads the same thing again changes nothing. */
	registryStatus?: string;
	registryStatusAt?: number;
}

/** Extra fields the hook scripts add next to the agent's own payload. */
interface DeckMeta {
	token?: string;
	label?: string;
	ts?: number;
	/** Parent process id of the hook script; the plugin walks up from it to the agent process. */
	ppid?: number;
	/** WSL hooks: the distribution the agent runs in. */
	wsl?: string;
	/** WSL hooks: AGENT_DECK_TAB, the id Codex Here / agy Here gave the terminal. */
	tab?: string;
	/** WSL Codex hook: run by Codex's shared background server (tab is then not this session's). */
	daemon?: boolean;
}

type Json = Record<string, unknown>;

/** What the plugin learned about the process behind a hook session (see agent-pid.ts). */
export interface Adoption {
	/** The agent process (codex.exe / agy.exe) that runs the session. */
	pid?: number;
	/** Set when the session must not get a key: hosted by a desktop app, headless, ... */
	hidden?: string;
	/**
	 * Codex's shared background server ran the hook. It hosts the sessions of every Codex terminal,
	 * so the terminal is found by the session's folder instead (adoptByFolder).
	 */
	daemon?: boolean;
}

const QUESTION_TOOLS = new Set(["AskUserQuestion", "request_user_input"]);
const QUESTION_NOTIFICATIONS = new Set(["elicitation_dialog", "elicitation_url_dialog", "agent_needs_input"]);
const TOMBSTONE_MS = 10 * 60 * 1000;

/** A key the process watcher made for a running terminal (its lifetime is the process's). */
function isTerminal(s: Session): boolean {
	return s.pid !== undefined && s.id === `pid-${s.pid}`;
}

export function baseName(p: string | undefined): string {
	if (!p) return "";
	const parts = p.replace(/[\\/]+$/, "").split(/[\\/]/);
	return parts[parts.length - 1] || p;
}

function str(v: unknown): string | undefined {
	return typeof v === "string" && v.length > 0 ? v : undefined;
}

function metaOf(payload: Json): DeckMeta {
	return (typeof payload.deck === "object" && payload.deck !== null ? payload.deck : {}) as DeckMeta;
}

/** Session id of a Codex hook or notify payload, or of an agy hook payload. */
export function hookSessionId(source: HookSource, payload: Json): string | undefined {
	// Subagents (swarm workers, run_workflow agents) report under the conversation that started them.
	if (source === "agy") return str(payload.rootConversationId) ?? str(payload.conversationId);
	return str(payload.session_id) ?? str(payload["thread-id"]) ?? str(payload.thread_id);
}

/** Two Windows folder paths name the same folder (case, separators, trailing slash, \\?\ prefix). */
export function sameFolder(a: string | undefined, b: string | undefined): boolean {
	const norm = (p: string) =>
		p
			.replace(/^\\\\\?\\/, "")
			.replace(/\//g, "\\")
			.replace(/\\+$/, "")
			.toLowerCase();
	return !!a && !!b && norm(a) === norm(b);
}

/** Working directory a Codex / agy payload reports: its cwd, else (agy) its first workspace. */
export function hookCwd(payload: Json): string | undefined {
	const cwd = str(payload.cwd);
	if (cwd) return cwd;
	const ws = Array.isArray(payload.workspacePaths) ? payload.workspacePaths : [];
	return str(ws[0]);
}

interface UpsertInfo {
	label?: string;
	/** Used only when the session is new; never overrides a label the hook chose. */
	labelIfNew?: string;
	token?: string;
	cwd?: string;
	pid?: number;
	wsl?: boolean;
	startedAt?: number;
}

/**
 * Holds the live state of every known agent session and turns hook events / registry polls into
 * state changes. Emits "change" after every mutation.
 */
export class SessionStore extends EventEmitter {
	readonly #sessions = new Map<string, Session>();
	readonly #ended = new Map<string, number>();
	/** Hook sessions that never get a key (desktop-app hosted, headless), with when they were last heard. */
	readonly #hidden = new Map<string, number>();
	/** Session key -> key of the session already shown for the same agent process (/new, /resume, subagents). */
	readonly #alias = new Map<string, string>();
	/** Terminal id (AGENT_DECK_TAB) -> key of the terminal's session, for agents in WSL. */
	readonly #tabs = new Map<string, string>();

	constructor(private readonly now: () => number = Date.now) {
		super();
	}

	/** Sessions ordered by when they first appeared (stable key positions). */
	list(): Session[] {
		return [...this.#sessions.values()].sort((a, b) => a.startedAt - b.startedAt || a.key.localeCompare(b.key));
	}

	get(key: string): Session | undefined {
		return this.#sessions.get(key);
	}

	/** Sessions that want the user, most urgent first: approvals/questions, then unseen finished turns, oldest first. */
	waiting(): Session[] {
		const rank = (s: Session) => (s.state === "attention" ? 0 : s.state === "error" ? 1 : 2);
		return this.list()
			.filter((s) => s.state === "attention" || s.state === "error" || (s.state === "done" && !s.seen))
			.sort((a, b) => rank(a) - rank(b) || a.stateSince - b.stateSince);
	}

	markSeen(key: string): void {
		const s = this.#sessions.get(key);
		if (s && (s.state === "done" || s.state === "error") && !s.seen) {
			s.seen = true;
			this.emit("change");
		}
	}

	remove(key: string): void {
		if (this.#sessions.delete(key)) {
			this.#ended.set(key, this.now());
			this.emit("change");
		}
	}

	/** Drop sessions that have been silent for a long time (closed terminals never send SessionEnd). */
	prune(): void {
		const now = this.now();
		let changed = false;
		for (const [key, s] of this.#sessions) {
			// A watched terminal lasts as long as its process, however quiet it is.
			if (isTerminal(s)) continue;
			if (now - s.lastEventAt > STALE_AFTER_MS) {
				this.#sessions.delete(key);
				changed = true;
			}
		}
		for (const [key, t] of this.#ended) {
			if (now - t > TOMBSTONE_MS) this.#ended.delete(key);
		}
		for (const [key, t] of this.#hidden) {
			if (now - t > STALE_AFTER_MS) this.#hidden.delete(key);
		}
		for (const [key, target] of this.#alias) {
			if (!this.#sessions.has(target) && !this.#ended.has(target)) this.#alias.delete(key);
		}
		for (const [tab, key] of this.#tabs) {
			if (!this.#sessions.has(key)) this.#tabs.delete(tab);
		}
		if (changed) this.emit("change");
	}

	/** Store key a hook session's events go to: its own, or the session it was folded into. */
	sessionKey(source: HookSource, id: string): string {
		const own = `${source}:${id}`;
		return this.#alias.get(own) ?? own;
	}

	/**
	 * True for a hook session seen for the first time: the plugin should look up its agent process
	 * (adopt) before applying the event, so it gets a pid, or is hidden, from its very first key.
	 */
	needsAdoption(source: HookSource, id: string): boolean {
		const key = this.sessionKey(source, id);
		return !this.#sessions.has(key) && !this.#ended.has(key) && !this.#hidden.has(key);
	}

	/**
	 * Record what the plugin found out about a new hook session's process. Hidden sessions never get
	 * a key. A session whose agent process already has a key (a new conversation in the same
	 * terminal, a subagent) is folded into that key, so one terminal is always one key.
	 */
	adopt(source: HookSource, id: string, a: Adoption): void {
		const key = `${source}:${id}`;
		if (a.hidden) {
			this.#hidden.set(key, this.now());
			return;
		}
		if (a.pid === undefined) return;
		const owner = this.list().find((s) => s.source === source && s.pid === a.pid && s.key !== key);
		if (owner) {
			this.#alias.set(key, owner.key);
			return;
		}
		this.#upsert(key, source, id, { pid: a.pid });
	}

	/**
	 * Fold a hook session run by Codex's background server into the key of the Codex terminal it
	 * belongs to, found by folder: a terminal in the session's folder that no session claimed yet
	 * (the oldest first: sessions start in the order their terminals do), else the newest terminal
	 * in that folder (a new conversation there, /new or /resume), else the only unclaimed terminal
	 * (codex started with --cd). False when no terminal fits (yet: the watcher may not have seen a
	 * terminal that just started).
	 */
	adoptByFolder(source: HookSource, id: string, cwd: string | undefined, wsl = false): boolean {
		const key = `${source}:${id}`;
		const terminals = this.list().filter((s) => s.source === source && isTerminal(s) && !!s.wsl === wsl);
		const claimed = new Set(this.#alias.values());
		const unclaimed = terminals.filter((s) => !claimed.has(s.key));
		const here = cwd ? terminals.filter((s) => sameFolder(s.cwd, cwd)) : [];
		const target =
			here.find((s) => !claimed.has(s.key)) ?? here[here.length - 1] ?? (unclaimed.length === 1 ? unclaimed[0] : undefined);
		if (!target) return false;
		this.#alias.set(key, target.key);
		return true;
	}

	/**
	 * A Codex / agy terminal process appeared (agent-watch.ps1): give it a key right away, before
	 * any hook event. Hook sessions of the same process are folded into this key on adoption.
	 */
	processStarted(source: HookSource, pid: number, cwd?: string, opts: { tab?: string; wsl?: boolean } = {}): void {
		if (this.list().some((s) => s.source === source && s.pid === pid)) return;
		const id = `pid-${pid}`;
		const key = `${source}:${id}`;
		// A process is new by definition, even if an earlier one had the same pid.
		this.#ended.delete(key);
		this.#upsert(key, source, id, { labelIfNew: baseName(cwd) || source, cwd, pid, wsl: opts.wsl });
		if (opts.tab) this.#tabs.set(opts.tab, key);
		this.emit("change");
	}

	/**
	 * Fold a hook session from WSL into the key of the terminal Codex Here / agy Here started for it
	 * (the hook sends the terminal's AGENT_DECK_TAB). False when the watcher has not reported that
	 * terminal (yet).
	 */
	adoptByTab(source: HookSource, id: string, tab: string): boolean {
		const target = this.#sessions.get(this.#tabs.get(tab) ?? "");
		if (!target || target.source !== source) return false;
		this.#alias.set(`${source}:${id}`, target.key);
		return true;
	}

	/** A Codex / agy terminal process exited: its key goes. */
	processExited(pid: number): void {
		const now = this.now();
		let changed = false;
		for (const [key, s] of this.#sessions) {
			if (s.source === "claude" || s.pid !== pid) continue;
			this.#sessions.delete(key);
			this.#ended.set(key, now);
			changed = true;
		}
		if (changed) this.emit("change");
	}

	/** Hook sessions whose agent process has exited lose their key (Codex/agy may never say goodbye). */
	pruneDead(alive: (pid: number) => boolean): void {
		const now = this.now();
		let changed = false;
		for (const [key, s] of this.#sessions) {
			if (s.source === "claude" || s.pid === undefined || alive(s.pid)) continue;
			this.#sessions.delete(key);
			this.#ended.set(key, now);
			changed = true;
		}
		if (changed) this.emit("change");
	}

	/** Key of an event for a hidden session, refreshing its timestamp; undefined when not hidden. */
	#hiddenKey(key: string): string | undefined {
		if (!this.#hidden.has(key)) return undefined;
		this.#hidden.set(key, this.now());
		return key;
	}

	/** A finished turn nobody looked at for a long time stops asking for attention. */
	autoSleep(): void {
		const now = this.now();
		let changed = false;
		for (const s of this.#sessions.values()) {
			if (s.state === "done" && !s.seen && now - s.stateSince > DONE_TO_SLEEP_MS) {
				s.seen = true;
				changed = true;
			}
		}
		if (changed) this.emit("change");
	}

	/** Apply one Claude Code hook payload. Returns true if anything changed. */
	applyClaude(payload: Json): boolean {
		const event = str(payload.hook_event_name);
		const sessionId = str(payload.session_id);
		if (!event || !sessionId) return false;

		const meta = (typeof payload.deck === "object" && payload.deck !== null ? payload.deck : {}) as DeckMeta;
		const key = `claude:${sessionId}`;
		const ts = Number(meta.ts) || this.now();

		if (event === "SessionEnd") {
			this.remove(key);
			return true;
		}
		// Background (async) hooks can arrive after SessionEnd; don't resurrect the session.
		if (this.#ended.has(key)) return false;

		const s = this.#upsert(key, "claude", sessionId, {
			label: str(meta.label) ?? baseName(str(payload.cwd)),
			token: str(meta.token),
			cwd: str(payload.cwd)
		});

		// Async hooks may arrive out of order. Only the newest event decides the state.
		if (ts < s.lastHookTs) return false;
		s.lastHookTs = ts;

		const tool = str(payload.tool_name);
		switch (event) {
			case "SessionStart":
				this.#setState(s, "ready");
				break;
			case "UserPromptSubmit":
				this.#setState(s, "working");
				break;
			case "PreToolUse":
				if (tool && QUESTION_TOOLS.has(tool)) this.#setState(s, "attention", { kind: "question", detail: tool });
				else this.#setState(s, "working", { detail: tool });
				break;
			case "PostToolUse":
			case "PostToolUseFailure":
			case "PostToolBatch":
				this.#setState(s, "working", { detail: s.state === "working" ? s.detail : undefined });
				break;
			case "PermissionRequest":
				this.#setState(s, "attention", { kind: "permission", detail: tool });
				break;
			case "Notification": {
				const type = str(payload.notification_type) ?? "";
				if (type === "permission_prompt") this.#setState(s, "attention", { kind: "permission", detail: s.detail });
				else if (QUESTION_NOTIFICATIONS.has(type)) this.#setState(s, "attention", { kind: "question" });
				else if ((type === "idle_prompt" || type === "agent_completed") && s.state === "working") this.#setState(s, "done");
				break;
			}
			case "Stop":
				this.#setState(s, "done");
				break;
			case "StopFailure":
				this.#setState(s, "error", { detail: str(payload.error_type) ?? str(payload.error) });
				break;
			default:
				break;
		}
		this.emit("change");
		return true;
	}

	/**
	 * Apply one Codex payload: a hook event (~/.codex/hooks.json, has hook_event_name) or a
	 * legacy `notify` payload (only says a turn ended). Returns true if anything changed.
	 */
	applyCodex(payload: Json): boolean {
		if (str(payload.hook_event_name)) return this.#applyCodexHook(payload);

		const type = str(payload.type);
		if (!type) return false;
		const meta = metaOf(payload);
		const cwd = str(payload.cwd);
		const id = hookSessionId("codex", payload) ?? cwd ?? "default";
		const key = this.sessionKey("codex", id);
		if (this.#hiddenKey(key) || this.#ended.has(key)) return false;

		const s = this.#upsert(key, "codex", id, { label: str(meta.label) ?? baseName(cwd), cwd });
		if (type.includes("approval")) this.#setState(s, "attention", { kind: "permission" });
		else if (type === "agent-turn-complete") this.#setState(s, "done");
		else return false;
		this.emit("change");
		return true;
	}

	/** Codex hook events carry Claude-style fields (session_id, cwd, tool_name, ...). */
	#applyCodexHook(payload: Json): boolean {
		const event = str(payload.hook_event_name);
		const id = hookSessionId("codex", payload);
		if (!event || !id) return false;
		const key = this.sessionKey("codex", id);
		if (this.#hiddenKey(key)) return false;
		if (event === "SessionEnd") {
			// A subagent or an earlier conversation folded into this key ending is not the terminal closing.
			if (key !== `codex:${id}`) return false;
			this.remove(key);
			return true;
		}
		if (this.#ended.has(key)) return false;

		const meta = metaOf(payload);
		const cwd = str(payload.cwd);
		const s = this.#upsert(key, "codex", id, { label: str(meta.label) ?? baseName(cwd), cwd });
		const ts = Number(meta.ts) || this.now();
		if (ts < s.lastHookTs) return false;
		s.lastHookTs = ts;

		const tool = str(payload.tool_name);
		// Subagents report their own turns; only the main agent's Stop ends the turn on the key.
		const subagent = str(payload.agent_id) !== undefined;
		switch (event) {
			case "SessionStart":
				if (!subagent) this.#setState(s, "ready");
				break;
			case "UserPromptSubmit":
				this.#setState(s, "working");
				break;
			case "PreToolUse":
				if (tool && QUESTION_TOOLS.has(tool)) this.#setState(s, "attention", { kind: "question", detail: tool });
				else this.#setState(s, "working", { detail: tool });
				break;
			case "PermissionRequest":
				this.#setState(s, "attention", { kind: "permission", detail: tool });
				break;
			case "PostToolUse":
				this.#setState(s, "working", { detail: s.state === "working" ? s.detail : undefined });
				break;
			case "Stop":
				if (!subagent) this.#setState(s, "done");
				break;
			case "Interrupt":
				if (!subagent) this.#setState(s, "ready");
				break;
			default:
				break;
		}
		this.emit("change");
		return true;
	}

	/**
	 * Apply one agy (Antigravity CLI) hook payload from ~/.gemini/config/hooks.json. Its keys are
	 * camelCase: conversationId, hookEventName, toolCall.name, terminationReason, ...
	 * agy has no approval hook, so a pending approval shows as working.
	 */
	applyAgy(payload: Json): boolean {
		const event = str(payload.hookEventName);
		const id = hookSessionId("agy", payload);
		if (!event || !id) return false;
		const key = this.sessionKey("agy", id);
		if (this.#hiddenKey(key) || this.#ended.has(key)) return false;

		const meta = metaOf(payload);
		const cwd = hookCwd(payload);
		const s = this.#upsert(key, "agy", id, { label: str(meta.label) ?? baseName(cwd), cwd });
		const ts = Number(meta.ts) || this.now();
		if (ts < s.lastHookTs) return false;
		s.lastHookTs = ts;

		const call = typeof payload.toolCall === "object" && payload.toolCall !== null ? (payload.toolCall as Json) : {};
		const tool = str(call.name);
		// A subagent's start and stop are not the conversation's; its tool calls still mean work.
		const root = str(payload.rootConversationId);
		const subagent = root !== undefined && root !== str(payload.conversationId);
		if (subagent && (event === "SessionStart" || event === "Stop")) {
			this.emit("change");
			return true;
		}
		switch (event) {
			case "SessionStart":
				this.#setState(s, "ready");
				break;
			case "PreInvocation":
				// invocationNum 0 starts a turn; later calls follow tool results within the same turn.
				this.#setState(s, "working", { detail: payload.invocationNum === 0 || s.state !== "working" ? undefined : s.detail });
				break;
			case "PreToolUse":
				if (tool && QUESTION_TOOLS.has(tool)) this.#setState(s, "attention", { kind: "question", detail: tool });
				else this.#setState(s, "working", { detail: tool });
				break;
			case "PostToolUse":
			case "PostInvocation":
				this.#setState(s, "working", { detail: s.state === "working" ? s.detail : undefined });
				break;
			case "Stop": {
				const reason = str(payload.terminationReason) ?? "";
				if (reason === "ERROR") this.#setState(s, "error", { detail: str(payload.error)?.slice(0, 40) });
				else if (reason === "USER_CANCELED") this.#setState(s, "ready");
				// Paused for background subagents or tasks: the turn isn't over yet.
				else if (payload.fullyIdle === false) this.#setState(s, "working", { detail: s.detail });
				else this.#setState(s, "done");
				break;
			}
			default:
				break;
		}
		this.emit("change");
		return true;
	}

	/**
	 * Reconcile with the live entries of ~/.claude/sessions. Sessions found there get their pid;
	 * their coarse status (busy / waiting / idle) is applied unless a newer hook event already
	 * said something more precise. Sessions that vanished from the registry are removed.
	 */
	syncRegistry(entries: RegistryEntry[]): void {
		const present = new Set<string>();
		let changed = false;

		for (const e of entries) {
			const key = `claude:${e.sessionId}`;
			if (this.#ended.has(key)) continue;
			present.add(key);

			const isNew = !this.#sessions.has(key);
			const s = this.#upsert(key, "claude", e.sessionId, {
				labelIfNew: baseName(e.cwd) || e.name,
				cwd: e.cwd,
				pid: e.pid,
				startedAt: e.startedAt
			});
			if (isNew) changed = true;

			if (s.registryStatus === e.status && s.registryStatusAt === e.statusUpdatedAt) continue;
			s.registryStatus = e.status;
			s.registryStatusAt = e.statusUpdatedAt;
			if (e.statusUpdatedAt < s.lastHookTs) continue;

			switch (e.status) {
				case "busy":
					this.#setState(s, "working", { detail: s.state === "working" ? s.detail : undefined });
					changed = true;
					break;
				case "waiting":
					if (s.state === "attention") this.#setState(s, "attention", { kind: s.attentionKind, detail: s.detail });
					else this.#setState(s, "attention", { kind: "input" });
					changed = true;
					break;
				case "idle":
					if (s.state === "working" || s.state === "attention") {
						this.#setState(s, "done");
						changed = true;
					}
					break;
				default:
					break;
			}
		}

		const now = this.now();
		for (const [key, s] of this.#sessions) {
			// Codex / agy sessions have pids too, but they are not in Claude's registry.
			if (s.source === "claude" && s.pid !== undefined && !present.has(key)) {
				this.#sessions.delete(key);
				this.#ended.set(key, now);
				changed = true;
			}
		}
		if (changed) this.emit("change");
	}

	#upsert(key: string, source: Source, id: string, info: UpsertInfo): Session {
		const now = this.now();
		let s = this.#sessions.get(key);
		if (!s) {
			s = {
				key,
				source,
				id,
				label: info.label || info.labelIfNew || id.slice(0, 8),
				token: info.token,
				cwd: info.cwd,
				pid: info.pid,
				wsl: info.wsl || undefined,
				state: "ready",
				seen: false,
				startedAt: info.startedAt || now,
				stateSince: now,
				lastEventAt: now,
				lastHookTs: 0
			};
			this.#sessions.set(key, s);
		} else {
			if (info.label) s.label = info.label;
			if (info.token) s.token = info.token;
			if (info.cwd) s.cwd = info.cwd;
			if (info.pid) s.pid = info.pid;
			s.lastEventAt = now;
		}
		return s;
	}

	#setState(s: Session, state: State, opts: { kind?: AttentionKind; detail?: string } = {}): void {
		if (s.state !== state) s.stateSince = this.now();
		s.state = state;
		s.attentionKind = state === "attention" ? opts.kind : undefined;
		s.detail = opts.detail;
		// Every new state is fresh news until the user jumps to the session.
		s.seen = false;
	}
}
