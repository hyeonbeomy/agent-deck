import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { HookInbox, parseInboxName } from "../src/inbox";

const silent = { info() {}, warn() {}, debug() {} };

test("parseInboxName reads the source and time of event files only", () => {
	assert.deepEqual(parseInboxName("agy-1797311407407-123-4567.json"), { source: "agy", ts: 1797311407407 });
	assert.deepEqual(parseInboxName("codex-5-1-2.json"), { source: "codex", ts: 5 });
	assert.equal(parseInboxName("agy-1797311407407-123-4567.tmp"), undefined);
	assert.equal(parseInboxName("other-1-2.json"), undefined);
});

test("the inbox hands over events oldest first, deletes them and skips stale or broken ones", async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-deck-inbox-"));
	try {
		const now = 1_000_000_000;
		fs.writeFileSync(path.join(dir, `agy-${now - 1000}-1-1.json`), '{"hookEventName":"Stop"}');
		fs.writeFileSync(path.join(dir, `agy-${now - 2000}-1-1.json`), '{"hookEventName":"PreInvocation"}');
		fs.writeFileSync(path.join(dir, `codex-${now - 3600_000}-1-1.json`), '{"hook_event_name":"old"}');
		fs.writeFileSync(path.join(dir, `claude-${now - 500}-1-1.json`), "{not json");
		fs.writeFileSync(path.join(dir, "notes.txt"), "left alone");
		const seen: string[] = [];
		const inbox = new HookInbox(dir, (source, p) => seen.push(`${source}:${String(p.hookEventName ?? p.hook_event_name)}`), silent, () => now);
		await inbox.drain();
		assert.deepEqual(seen, ["agy:PreInvocation", "agy:Stop"]);
		assert.deepEqual(fs.readdirSync(dir), ["notes.txt"]);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
