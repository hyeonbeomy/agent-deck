import { action, type KeyDownEvent, SingletonAction, type WillAppearEvent } from "@elgato/streamdeck";

import { startWslHere, type WslHereSettings } from "../agent-here";
import { renderWslHere } from "../render";

type Logger = { info(...a: unknown[]): void; warn(...a: unknown[]): void; debug(...a: unknown[]): void };

/**
 * Opens a WSL shell in the folder of the focused Explorer window: a new Windows Terminal window
 * runs WSL's default shell in that folder, with nothing started in it. Same folder fallbacks and
 * network-drive mounts as Claude Here.
 */
@action({ UUID: "com.hbyi.agentdeck.wslhere" })
export class WslHere extends SingletonAction<WslHereSettings> {
	constructor(private readonly log: Logger) {
		super();
	}

	override async onWillAppear(ev: WillAppearEvent<WslHereSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		try {
			await ev.action.setImage(renderWslHere());
		} catch (err) {
			this.log.warn(`setImage failed: ${String(err)}`);
		}
	}

	override async onKeyDown(ev: KeyDownEvent<WslHereSettings>): Promise<void> {
		const r = await startWslHere(ev.payload.settings);
		if (r.ok) {
			this.log.info(`wsl shell opened: ${r.detail || "ok"} (${r.ms} ms)`);
			await ev.action.showOk();
		} else {
			this.log.warn(`could not open a wsl shell here: exit ${r.code ?? "-"} after ${r.ms} ms ${r.detail}`.trim());
			await ev.action.showAlert();
		}
	}
}
