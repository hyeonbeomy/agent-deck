import http from "node:http";

import type { HookRouter } from "./hook-router";
import type { SessionStore } from "./sessions";

const MAX_BODY = 16 * 1024 * 1024;

type Logger = { info(...a: unknown[]): void; warn(...a: unknown[]): void; debug(...a: unknown[]): void };

export type ServerHooks = {
	/** Focus the terminal of a session (store key); resolves to the focus result. */
	focus?: (key: string) => Promise<unknown>;
	/** Run a launcher key ("claudeapp", "claudehere") as if it was pressed; undefined for an unknown action. */
	press?: (action: string, settings: unknown) => Promise<unknown> | undefined;
	/** Codex hook events and agy hook events; without it, they are applied to the store directly. */
	router?: HookRouter;
};

/** Launcher keys POST /press can run. */
export const PRESS_ACTIONS = ["claudeapp", "claudehere", "codexhere", "agyhere", "wslhere"] as const;

type FocusRequest = { key?: unknown; pid?: unknown; label?: unknown };
type PressRequest = { action?: unknown; settings?: unknown };

/** Store key for a /focus request: by key, else by pid, else by label (first match). */
export function resolveFocusKey(store: SessionStore, body: FocusRequest): string | undefined {
	if (typeof body.key === "string" && store.get(body.key)) return body.key;
	if (typeof body.pid === "number") return store.list().find((s) => s.pid === body.pid)?.key;
	if (typeof body.label === "string") {
		const label = body.label.toLowerCase();
		return store.list().find((s) => s.label.toLowerCase() === label)?.key;
	}
	return undefined;
}

/**
 * Tiny localhost HTTP server the hook scripts post to.
 *   POST /claude  body = Claude Code hook payload (+ optional "deck" object from the WSL hook)
 *   POST /codex   body = Codex hook payload (~/.codex/hooks.json) or legacy Codex notify payload
 *   POST /agy     body = agy (Antigravity CLI) hook payload (~/.gemini/config/hooks.json)
 *   POST /focus   body = {"key": "claude:<id>"} | {"pid": 1234} | {"label": "project"}; focuses
 *                 that session's terminal exactly like a key press and returns the result (debugging)
 *   POST /press   body = {"action": one of PRESS_ACTIONS, "settings": {...}}; runs that launcher
 *                 key like a key press and returns the result (debugging)
 *   GET  /state   current sessions, for debugging
 * The first Codex / agy event of a session is answered once its agent process is known (the hook
 * waits, see HookRouter); every other hook POST is answered right away.
 * POSTs carrying an Origin header come from a web page, not from a hook or curl, and are refused.
 */
export function startServer(store: SessionStore, host: string, port: number, log: Logger, hooks: ServerHooks = {}): http.Server {
	const json = (res: http.ServerResponse, status: number, body: unknown): void => {
		res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
		res.end(JSON.stringify(body, null, 2));
	};

	const server = http.createServer((req, res) => {
		const url = req.url?.split("?")[0] ?? "/";

		if (req.method === "GET" && (url === "/state" || url === "/health")) {
			json(res, 200, url === "/health" ? { ok: true } : store.list());
			return;
		}

		if (req.method !== "POST" || !["/claude", "/codex", "/agy", "/focus", "/press"].includes(url)) {
			res.writeHead(404).end();
			return;
		}
		if (req.headers.origin) {
			req.resume();
			json(res, 403, { error: "requests from web pages are not accepted" });
			return;
		}

		const chunks: Buffer[] = [];
		let size = 0;
		let tooBig = false;
		req.on("data", (c: Buffer) => {
			size += c.length;
			if (size > MAX_BODY) tooBig = true;
			else chunks.push(c);
		});
		req.on("end", () => {
			const text = Buffer.concat(chunks).toString("utf8");
			if (url === "/focus" || url === "/press") {
				void handleCommand(url, text, res);
				return;
			}
			if ((url === "/codex" || url === "/agy") && !tooBig) {
				void handleAgentHook(url, text, res);
				return;
			}
			// /claude: answer right away; the hook doesn't wait for anything.
			res.writeHead(tooBig ? 413 : 204).end();
			if (tooBig) {
				log.debug(`dropped oversized ${url} payload (${size} bytes)`);
				return;
			}
			try {
				const payload = JSON.parse(text);
				if (typeof payload !== "object" || payload === null) return;
				store.applyClaude(payload);
			} catch (err) {
				log.warn(`bad ${url} payload: ${String(err)}`);
			}
		});
		req.on("error", () => res.destroy());
	});

	/** /codex and /agy: apply the event (looking up a new session's process first), then answer. */
	async function handleAgentHook(url: "/codex" | "/agy", text: string, res: http.ServerResponse): Promise<void> {
		try {
			const payload: unknown = JSON.parse(text);
			if (typeof payload === "object" && payload !== null && !Array.isArray(payload)) {
				const p = payload as Record<string, unknown>;
				if (url === "/agy") await (hooks.router ? hooks.router.handle("agy", p) : store.applyAgy(p));
				else await (hooks.router ? hooks.router.handle("codex", p) : store.applyCodex(p));
			}
		} catch (err) {
			log.warn(`bad ${url} payload: ${String(err)}`);
		}
		res.writeHead(204).end();
	}

	/** /focus and /press: parse the body, run the hook, answer with its result. */
	async function handleCommand(url: string, text: string, res: http.ServerResponse): Promise<void> {
		let body: Record<string, unknown>;
		try {
			const parsed: unknown = text ? JSON.parse(text) : {};
			if (typeof parsed !== "object" || parsed === null) throw new Error("body must be a JSON object");
			body = parsed as Record<string, unknown>;
		} catch (err) {
			json(res, 400, { error: String(err) });
			return;
		}
		try {
			if (url === "/focus") {
				if (!hooks.focus) return json(res, 501, { error: "focus is not available" });
				const key = resolveFocusKey(store, body as FocusRequest);
				if (!key) {
					return json(res, 404, {
						error: "no such session",
						sessions: store.list().map((s) => ({ key: s.key, pid: s.pid, label: s.label }))
					});
				}
				return json(res, 200, { key, ...((await hooks.focus(key)) as object) });
			}
			const { action, settings } = body as PressRequest;
			const running = typeof action === "string" ? hooks.press?.(action, settings) : undefined;
			if (!running) return json(res, 404, { error: "no such action", actions: PRESS_ACTIONS });
			return json(res, 200, { action, ...((await running) as object) });
		} catch (err) {
			json(res, 500, { error: String(err) });
		}
	}

	server.on("error", (err: NodeJS.ErrnoException) => {
		if (err.code === "EADDRINUSE") log.warn(`port ${port} is already in use; hooks cannot reach the plugin`);
		else log.warn(`server error: ${err.message}`);
	});
	server.listen(port, host, () => log.info(`listening on http://${host}:${port}`));
	return server;
}
