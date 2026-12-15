import { action, type KeyDownEvent, SingletonAction, type WillAppearEvent } from "@elgato/streamdeck";

import { type AgentHereSettings, type HereAgent, startAgentHere } from "../agent-here";
import { renderAgentHere } from "../render";

type Logger = { info(...a: unknown[]): void; warn(...a: unknown[]): void; debug(...a: unknown[]): void };

/**
 * Starts an agent in WSL in the folder of the focused Explorer window: a new Windows Terminal
 * window runs WSL in that folder and launches the agent (claude-here.ps1 -Agent). Same folder
 * fallbacks and network-drive mounts as Claude Here: the Explorer window under the cursor, the
 * desktop, the configured default folder, then the user's home.
 */
abstract class AgentHere extends SingletonAction<AgentHereSettings> {
	protected abstract readonly agent: HereAgent;

	constructor(private readonly log: Logger) {
		super();
	}

	override async onWillAppear(ev: WillAppearEvent<AgentHereSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		try {
			await ev.action.setImage(renderAgentHere(this.agent));
		} catch (err) {
			this.log.warn(`setImage failed: ${String(err)}`);
		}
	}

	override async onKeyDown(ev: KeyDownEvent<AgentHereSettings>): Promise<void> {
		const r = await startAgentHere(this.agent, ev.payload.settings);
		if (r.ok) {
			this.log.info(`${this.agent} started: ${r.detail || "ok"} (${r.ms} ms)`);
			await ev.action.showOk();
		} else {
			this.log.warn(`could not start ${this.agent} here: exit ${r.code ?? "-"} after ${r.ms} ms ${r.detail}`.trim());
			await ev.action.showAlert();
		}
	}
}

@action({ UUID: "com.hbyi.agentdeck.codexhere" })
export class CodexHere extends AgentHere {
	protected readonly agent = "codex";
}

@action({ UUID: "com.hbyi.agentdeck.agyhere" })
export class AgyHere extends AgentHere {
	protected readonly agent = "agy";
}
