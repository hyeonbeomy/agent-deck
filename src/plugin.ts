import streamDeck from "@elgato/streamdeck";

import { AgyHere, CodexHere } from "./actions/agent-here";
import { ClaudeApp } from "./actions/claude-app";
import { ClaudeHere } from "./actions/claude-here";
import { WslHere } from "./actions/wsl-here";
import { NextWaiting } from "./actions/next-waiting";
import { SessionSlot } from "./actions/session-slot";
import { SysMonitor } from "./actions/sys-monitor";
import { type AgentHereSettings, startAgentHere, startWslHere, type WslHereSettings } from "./agent-here";
import { AgentWatcher } from "./agent-watch";
import { showClaudeApp } from "./claude-app";
import { type ClaudeHereSettings, startClaudeHere } from "./claude-here";
import { REGISTRY_POLL_MS, SERVER_HOST, SERVER_PORT } from "./config";
import { Deck } from "./deck";
import { HookRouter } from "./hook-router";
import { HookInbox, INBOX_DIR } from "./inbox";
import { isProcessAlive, RegistryWatcher } from "./registry";
import { startServer } from "./server";
import { SessionStore } from "./sessions";

streamDeck.logger.setLevel("info");
const log = streamDeck.logger.createScope("agent-deck");

// SDK 3's default settings events need Stream Deck 7.1; the legacy behavior works from 6.4 up
// (onDidReceiveSettings also fires after our own setSettings, which is harmless here).
streamDeck.settings.useLegacySettingsBehavior = true;

const store = new SessionStore();
const deck = new Deck(store, log);

const slot = new SessionSlot(deck);
const next = new NextWaiting(deck);
deck.attach(slot, next);

streamDeck.actions.registerAction(slot);
streamDeck.actions.registerAction(next);
streamDeck.actions.registerAction(new SysMonitor(log));
streamDeck.actions.registerAction(new ClaudeApp(log));
streamDeck.actions.registerAction(new ClaudeHere(log));
streamDeck.actions.registerAction(new CodexHere(log));
streamDeck.actions.registerAction(new AgyHere(log));
streamDeck.actions.registerAction(new WslHere(log));

/** Launcher keys by the name POST /press uses. */
function press(name: string, settings: unknown): Promise<unknown> | undefined {
	switch (name) {
		case "claudeapp":
			return showClaudeApp();
		case "claudehere":
			return startClaudeHere(settings as ClaudeHereSettings);
		case "codexhere":
		case "agyhere":
			return startAgentHere(name === "codexhere" ? "codex" : "agy", settings as AgentHereSettings);
		case "wslhere":
			return startWslHere(settings as WslHereSettings);
		default:
			return undefined;
	}
}

// Hook events (Claude Code, Codex and agy hook scripts) arrive over HTTP; POST /focus and /press act
// like key presses ...
const router = new HookRouter(store, log);
startServer(store, SERVER_HOST, SERVER_PORT, log, {
	focus: (key) => deck.focusKey(key),
	press,
	router
});
// ... native Claude sessions are also discovered from Claude Code's own session registry ...
new RegistryWatcher(store, log).start();
// ... Codex / agy terminal sessions get a key when their process starts (hooks add the state) ...
new AgentWatcher(store, log).start();
// ... and leave when their process does (they can end without a word) ...
setInterval(() => store.pruneDead(isProcessAlive), REGISTRY_POLL_MS).unref();
// ... and hook events WSL agents could not post (a snap-sandboxed agy) arrive as files.
new HookInbox(INBOX_DIR, (source, p) => (source === "claude" ? store.applyClaude(p) : router.handle(source, p)), log).start();

streamDeck.connect();
