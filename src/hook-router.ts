import { resolveAgentProcess } from "./agent-pid";
import { AGENT_WATCH_MS } from "./config";
import { type Adoption, hookCwd, type HookSource, hookSessionId, type SessionStore } from "./sessions";

type Logger = { info(...a: unknown[]): void; warn(...a: unknown[]): void; debug(...a: unknown[]): void };
type Json = Record<string, unknown>;
export type Resolver = (source: HookSource, ppid: number) => Promise<Adoption>;

/** How long a session run by Codex's background server waits for the watcher to report its terminal. */
const FOLDER_MATCH_WAIT_MS = AGENT_WATCH_MS + 1000;
const FOLDER_MATCH_STEP_MS = 250;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Feeds Codex and agy hook events into the store. The first event of a session waits until the
 * agent process behind it is known (pid for window focus and exit detection, or "hidden" for
 * desktop-app and headless sessions), so a key never shows up for a session that should have none.
 * The hook script waits for the HTTP answer, which keeps the hook's parent shell alive meanwhile.
 *
 * Codex terminals run their sessions in a shared background server (codex app-server daemon), so
 * the process chain of a Codex hook leads there, not to a terminal. Such sessions are matched to
 * the terminal key the process watcher made, by folder.
 *
 * Hooks from WSL (deck.wsl) carry no Windows process: Codex Here / agy Here tag the terminal
 * (deck.tab), and the session goes on that terminal's key; Codex's background server again goes by
 * folder. Without a match (an agent started by hand in a WSL shell) the session keeps a key of its own.
 */
export class HookRouter {
	readonly #pending = new Map<string, Promise<void>>();

	constructor(
		private readonly store: SessionStore,
		private readonly log: Logger,
		private readonly resolve: Resolver = resolveAgentProcess,
		private readonly matchWaitMs = FOLDER_MATCH_WAIT_MS
	) {}

	async handle(source: HookSource, payload: Json): Promise<boolean> {
		const id = hookSessionId(source, payload);
		const deck = typeof payload.deck === "object" && payload.deck !== null ? (payload.deck as Json) : {};
		const ppid = Number(deck.ppid);
		if (id && this.store.needsAdoption(source, id)) {
			if (deck.wsl) await this.#once(`${source}:${id}`, () => this.#adoptWsl(source, id, deck, hookCwd(payload)));
			else if (ppid > 0) await this.#adopt(source, id, ppid, hookCwd(payload));
		}
		return source === "agy" ? this.store.applyAgy(payload) : this.store.applyCodex(payload);
	}

	/** One lookup per new session, shared by events that arrive while it runs. */
	#adopt(source: HookSource, id: string, ppid: number, cwd: string | undefined): Promise<void> {
		const key = `${source}:${id}`;
		let running = this.#pending.get(key);
		if (!running) {
			running = this.resolve(source, ppid)
				.then(async (a) => {
					if (a.daemon) {
						await this.#adoptByFolder(source, id, cwd);
						return;
					}
					this.store.adopt(source, id, a);
					if (a.hidden) this.log.info(`${key} gets no key (${a.hidden}${a.pid ? `, pid ${a.pid}` : ""})`);
					else this.log.info(`${key} runs in pid ${a.pid ?? "?"}`);
				})
				.catch((err) => this.log.warn(`could not look up the process of ${key}: ${String(err)}`))
				.finally(() => this.#pending.delete(key));
			this.#pending.set(key, running);
		}
		return running;
	}

	async #adoptByFolder(source: HookSource, id: string, cwd: string | undefined): Promise<void> {
		const key = `${source}:${id}`;
		if (await this.#retry(() => this.store.adoptByFolder(source, id, cwd))) {
			this.log.info(`${key} runs in the background server; terminal by folder: ${this.store.sessionKey(source, id)}`);
			return;
		}
		this.store.adopt(source, id, { hidden: "no-terminal" });
		this.log.info(`${key} gets no key (no codex terminal in ${cwd ?? "?"})`);
	}

	/** A session from WSL: onto its tagged terminal, else (background server) by folder, else its own key. */
	async #adoptWsl(source: HookSource, id: string, deck: Json, cwd: string | undefined): Promise<void> {
		const key = `${source}:${id}`;
		const tab = typeof deck.tab === "string" && deck.tab ? deck.tab : undefined;
		let found = false;
		if (deck.daemon === true) found = await this.#retry(() => this.store.adoptByFolder(source, id, cwd, true));
		else if (tab) found = await this.#retry(() => this.store.adoptByTab(source, id, tab));
		if (found) this.log.info(`${key} (WSL) -> ${this.store.sessionKey(source, id)}`);
		else this.log.info(`${key} (WSL) has no tagged terminal; it gets a key of its own`);
	}

	/** Try until true or until the watcher had time to report a terminal that just started. */
	async #retry(attempt: () => boolean): Promise<boolean> {
		for (let waited = 0; ; waited += FOLDER_MATCH_STEP_MS) {
			if (attempt()) return true;
			if (waited >= this.matchWaitMs) return false;
			await sleep(FOLDER_MATCH_STEP_MS);
		}
	}

	/** Run a session's adoption once, shared by events that arrive while it runs. */
	#once(key: string, run: () => Promise<void>): Promise<void> {
		let running = this.#pending.get(key);
		if (!running) {
			running = run()
				.catch((err) => this.log.warn(`could not place ${key}: ${String(err)}`))
				.finally(() => this.#pending.delete(key));
			this.#pending.set(key, running);
		}
		return running;
	}
}
