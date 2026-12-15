import fs from "node:fs";
import os from "node:os";
import path from "node:path";

type Logger = { info(...a: unknown[]): void; warn(...a: unknown[]): void; debug(...a: unknown[]): void };
type Json = Record<string, unknown>;

export type InboxSource = "claude" | "codex" | "agy";
export type InboxHandler = (source: InboxSource, payload: Json) => unknown;

/**
 * Folder where WSL hooks leave events they could not post (hooks/wsl/agent-deck-lib.sh,
 * agent_deck_drop): an agent in a snap sandbox can neither run Windows' curl.exe nor reach
 * Windows' 127.0.0.1, but it can write to /mnt/c.
 */
export const INBOX_DIR = process.env.AGENT_DECK_INBOX || path.join(os.homedir(), ".claude", "agent-deck", "inbox");

/** Events older than this (the plugin was not running) are thrown away, not replayed. */
const MAX_AGE_MS = 10 * 60_000;
const MAX_BYTES = 1 << 20;
const POLL_MS = 2000;

/** "<source>-<ms>-<anything>.json" -> its source and time; undefined for other files. */
export function parseInboxName(name: string): { source: InboxSource; ts: number } | undefined {
	const m = /^(claude|codex|agy)-(\d+)-[\w.-]*\.json$/.exec(name);
	return m ? { source: m[1] as InboxSource, ts: Number(m[2]) } : undefined;
}

/**
 * Reads the inbox: every event file is handled once, oldest first, and deleted. Watches the folder
 * and also looks every 2 s, in case a change notification is missed.
 */
export class HookInbox {
	#busy = false;
	#again = false;

	constructor(
		private readonly dir: string,
		private readonly handle: InboxHandler,
		private readonly log: Logger,
		private readonly now: () => number = Date.now
	) {}

	start(): void {
		try {
			fs.mkdirSync(this.dir, { recursive: true });
			fs.watch(this.dir, () => void this.drain()).on("error", (err) => this.log.warn(`inbox watch: ${String(err)}`));
		} catch (err) {
			this.log.warn(`inbox ${this.dir} unavailable: ${String(err)}`);
		}
		setInterval(() => void this.drain(), POLL_MS).unref();
		void this.drain();
	}

	async drain(): Promise<void> {
		if (this.#busy) {
			this.#again = true;
			return;
		}
		this.#busy = true;
		try {
			do {
				this.#again = false;
				await this.#drainOnce();
			} while (this.#again);
		} finally {
			this.#busy = false;
		}
	}

	async #drainOnce(): Promise<void> {
		let names: string[];
		try {
			names = fs.readdirSync(this.dir);
		} catch {
			return;
		}
		const now = this.now();
		const files: { name: string; source: InboxSource; ts: number }[] = [];
		for (const name of names) {
			const info = parseInboxName(name);
			if (info) files.push({ name, ...info });
			else if (name.endsWith(".tmp")) this.#removeIfOld(name, now);
		}
		files.sort((a, b) => a.ts - b.ts || a.name.localeCompare(b.name));
		for (const f of files) {
			const file = path.join(this.dir, f.name);
			let text: string;
			try {
				if (fs.statSync(file).size > MAX_BYTES) throw new Error("too big");
				text = fs.readFileSync(file, "utf8");
				fs.unlinkSync(file);
			} catch (err) {
				if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
					this.log.warn(`inbox: dropped ${f.name}: ${String(err)}`);
					fs.rmSync(file, { force: true });
				}
				continue;
			}
			if (now - f.ts > MAX_AGE_MS) {
				this.log.debug(`inbox: ${f.name} is too old, ignored`);
				continue;
			}
			try {
				const payload: unknown = JSON.parse(text);
				if (typeof payload === "object" && payload !== null) await this.handle(f.source, payload as Json);
			} catch (err) {
				this.log.warn(`inbox: bad ${f.name}: ${String(err)}`);
			}
		}
	}

	/** Half-written files left by a hook that was killed. */
	#removeIfOld(name: string, now: number): void {
		const file = path.join(this.dir, name);
		try {
			if (now - fs.statSync(file).mtimeMs > MAX_AGE_MS) fs.rmSync(file, { force: true });
		} catch {
			// already gone
		}
	}
}
