import { type ChildProcess, spawn } from "node:child_process";
import readline from "node:readline";

import { AGENT_WATCH_MS } from "./config";
import { powershellArgs, scriptPath } from "./powershell";
import type { HookSource, SessionStore } from "./sessions";

type Logger = { info(...a: unknown[]): void; warn(...a: unknown[]): void; debug(...a: unknown[]): void };

/**
 * A terminal session that started or exited. For an agent in WSL (started by Codex Here / agy
 * Here), pid is the Windows wsl.exe hosting it, cwd a Linux path and tab the terminal's id.
 */
export type WatchEvent =
	| { type: "start"; agent: HookSource; pid: number; cwd?: string; tab?: string; wsl?: boolean }
	| { type: "exit"; pid: number };

/** One line of agent-watch.ps1's output, or undefined for anything else. */
export function parseWatchLine(line: string): WatchEvent | undefined {
	let d: unknown;
	try {
		d = JSON.parse(line);
	} catch {
		return undefined;
	}
	if (typeof d !== "object" || d === null) return undefined;
	const e = d as Record<string, unknown>;
	const pid = e.pid;
	if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return undefined;
	if (e.type === "exit") return { type: "exit", pid };
	if (e.type === "start" && (e.agent === "codex" || e.agent === "agy")) {
		const ev: WatchEvent = { type: "start", agent: e.agent, pid };
		if (typeof e.cwd === "string" && e.cwd) ev.cwd = e.cwd;
		if (typeof e.tab === "string" && e.tab) ev.tab = e.tab;
		if (e.wsl === true) ev.wsl = true;
		return ev;
	}
	return undefined;
}

const RESTART_AFTER_MS = 10_000;

/**
 * Keeps scripts/agent-watch.ps1 running and turns its reports into keys: a Codex or agy terminal
 * session gets a key as soon as its process starts, before any hook event (agy sends none until
 * the first prompt), and loses it when the process exits. The script exits on its own once the
 * plugin is gone; if it dies while the plugin runs, it is started again.
 */
export class AgentWatcher {
	#child?: ChildProcess;
	#stopped = false;

	constructor(
		private readonly store: SessionStore,
		private readonly log: Logger,
		private readonly intervalMs = AGENT_WATCH_MS
	) {}

	start(): void {
		if (process.platform !== "win32" || this.#child) return;
		this.#stopped = false;
		const args = powershellArgs(scriptPath("agent-watch.ps1"), ["-ParentPid", String(process.pid), "-IntervalMs", String(this.intervalMs)]);
		const child = spawn("powershell.exe", args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
		this.#child = child;
		readline.createInterface({ input: child.stdout }).on("line", (line) => {
			const ev = parseWatchLine(line);
			if (ev) this.apply(ev);
		});
		let stderr = "";
		child.stderr.on("data", (c: Buffer) => {
			if (stderr.length < 2000) stderr += c.toString("utf8");
		});
		child.on("error", (err) => this.log.warn(`agent watcher could not start: ${String(err)}`));
		child.on("exit", (code) => {
			this.#child = undefined;
			if (this.#stopped) return;
			this.log.warn(`agent watcher exited (code ${code ?? "-"}) ${stderr.trim().slice(0, 300)}; restarting in ${RESTART_AFTER_MS / 1000} s`);
			setTimeout(() => this.start(), RESTART_AFTER_MS).unref();
		});
		this.log.info("watching for codex / agy processes");
	}

	stop(): void {
		this.#stopped = true;
		this.#child?.kill();
		this.#child = undefined;
	}

	apply(ev: WatchEvent): void {
		if (ev.type === "start") {
			this.log.info(`${ev.agent} started${ev.wsl ? " in WSL" : ""}: pid ${ev.pid} in ${ev.cwd ?? "?"}`);
			this.store.processStarted(ev.agent, ev.pid, ev.cwd, { tab: ev.tab, wsl: ev.wsl });
		} else {
			this.store.processExited(ev.pid);
		}
	}
}
