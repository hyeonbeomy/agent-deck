#!/usr/bin/env bash
# Agent Deck - agy (Antigravity CLI) hook (agy running inside WSL).
#
# install.sh --agents agy registers this script in agy's hooks.json (~/.gemini/config/hooks.json,
# or the snap's home for a snap-packaged agy) for session start, turn start, tool start and stop.
# agy waits for hooks, so this answers "{}" (no decision) first and forwards the event in the
# background. Agy Here starts agy with AGENT_DECK_TAB set, which tells the plugin which key it is.
set -u

printf '{}\n'

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=agent-deck-lib.sh
. "$here/agent-deck-lib.sh"

payload="$(cat)"
[ -n "$payload" ] || exit 0

cwd=$(agent_deck_field "$payload" cwd)
label="${AGENT_DECK_LABEL:-$(basename "${cwd:-$PWD}")}"

deck=$(printf '{"label":"%s","ts":%s,"wsl":"%s","tab":"%s"}' \
	"$(agent_deck_json_escape "$label")" \
	"$(agent_deck_now_ms)" \
	"$(agent_deck_json_escape "${WSL_DISTRO_NAME:-wsl}")" \
	"$(agent_deck_json_escape "${AGENT_DECK_TAB:-}")")
body=$(agent_deck_with_meta "$payload" "$deck")

if [ "$AGENT_DECK_TRANSPORT" = file ]; then
	# A file is written in a moment; done here, it can't be lost when the agent exits right away.
	agent_deck_drop /agy "$body"
else
	# Double fork with all streams closed: the post outlives this hook and agy doesn't wait for it.
	(agent_deck_post /agy "$body" </dev/null >/dev/null 2>&1 &)
fi
exit 0
