#!/usr/bin/env bash
# Agent Deck - Codex hook (Codex running inside WSL).
#
# install.sh --agents codex registers this script in ~/.codex/hooks.json for the events the
# plugin shows (session start, prompt, tools, approval, stop, ...). Codex passes the event JSON on
# stdin; this forwards it to the plugin in the background and prints nothing, so Codex's own
# decisions are left alone.
#
# Codex Here starts Codex with AGENT_DECK_TAB set; the plugin uses it to put the events on the
# key it made for that terminal. Codex runs a terminal's sessions in its shared background server,
# though, whose AGENT_DECK_TAB belongs to whichever terminal started it: then "daemon" is sent
# and the plugin matches the session to a terminal by folder.
set -u

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=agent-deck-lib.sh
. "$here/agent-deck-lib.sh"

payload="$(cat)"
[ -n "$payload" ] || exit 0

cwd=$(agent_deck_field "$payload" cwd)
label="${AGENT_DECK_LABEL:-$(basename "${cwd:-$PWD}")}"
daemon=false
agent_deck_codex_daemon && daemon=true

deck=$(printf '{"label":"%s","ts":%s,"wsl":"%s","tab":"%s","daemon":%s}' \
	"$(agent_deck_json_escape "$label")" \
	"$(agent_deck_now_ms)" \
	"$(agent_deck_json_escape "${WSL_DISTRO_NAME:-wsl}")" \
	"$(agent_deck_json_escape "${AGENT_DECK_TAB:-}")" \
	"$daemon")
body=$(agent_deck_with_meta "$payload" "$deck")

if [ "$AGENT_DECK_TRANSPORT" = file ]; then
	# A file is written in a moment; done here, it can't be lost when the agent exits right away.
	agent_deck_drop /codex "$body"
else
	# Double fork with all streams closed: the post outlives this hook and Codex doesn't wait for it.
	(agent_deck_post /codex "$body" </dev/null >/dev/null 2>&1 &)
fi
exit 0
