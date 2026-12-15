# shellcheck shell=bash
# Agent Deck - helpers shared by the WSL hook scripts. Sourced, not executed.
#
# Settings (environment variables):
#   AGENT_DECK_PORT       port of the Stream Deck plugin on Windows (default 39217)
#   AGENT_DECK_TRANSPORT  auto | linux | win | file   (default auto)
#                         linux = WSL's own curl to 127.0.0.1 (works with WSL "mirrored" networking)
#                         win   = Windows curl.exe through WSL interop (works with the default NAT networking)
#                         file  = only leave the event in AGENT_DECK_INBOX (agents in a snap sandbox,
#                                 which can neither run curl.exe nor reach Windows' 127.0.0.1)
#                         auto  = try linux first, then win, then the inbox
#   AGENT_DECK_INBOX      Linux path of the plugin's inbox folder on Windows
#                         (%USERPROFILE%\.claude\agent-deck\inbox); install.sh writes it to agent-deck.env
#   AGENT_DECK_LABEL      name to show on the key instead of the project folder name

# Defaults written by install.sh (lines like ': "${AGENT_DECK_INBOX:=/mnt/c/...}"'); variables
# already set in the environment win.
_agent_deck_here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
[ -r "$_agent_deck_here/agent-deck.env" ] && . "$_agent_deck_here/agent-deck.env"

AGENT_DECK_PORT="${AGENT_DECK_PORT:-39217}"
AGENT_DECK_TRANSPORT="${AGENT_DECK_TRANSPORT:-auto}"

agent_deck_json_escape() {
	local s=$1
	s=${s//\\/\\\\}
	s=${s//\"/\\\"}
	s=${s//$'\t'/\\t}
	s=${s//$'\n'/\\n}
	s=${s//$'\r'/\\r}
	printf '%s' "$s"
}

agent_deck_now_ms() {
	local t
	t=$(date +%s%3N 2>/dev/null)
	case "$t" in
		*N | '') echo "$(($(date +%s) * 1000))" ;;
		*) echo "$t" ;;
	esac
}

# First top-level string value of a key in a JSON document (good enough for hook payloads,
# whose common fields come first). Usage: agent_deck_field "$json" session_id
agent_deck_field() {
	printf '%s' "$1" | grep -o "\"$2\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" | head -n 1 | sed 's/.*:[[:space:]]*"\(.*\)"$/\1/'
}

# Insert {"deck": {...}} as the first field of a JSON object.
# Usage: agent_deck_with_meta "$json" "$deck_object_json"
agent_deck_with_meta() {
	local json=$1 deck=$2 rest
	rest="${json#"${json%%[![:space:]]*}"}" # trim leading whitespace
	rest="${rest#\{}"
	rest="${rest#"${rest%%[![:space:]]*}"}"
	case "$rest" in
		\}* | '') printf '{"deck":%s}' "$deck" ;;
		*) printf '{"deck":%s,%s' "$deck" "$rest" ;;
	esac
}

agent_deck_win_curl() {
	if [ -x /mnt/c/Windows/System32/curl.exe ]; then
		echo /mnt/c/Windows/System32/curl.exe
	else
		command -v curl.exe 2>/dev/null
	fi
}

# Leave a JSON body in the plugin's inbox folder; the plugin picks it up within a moment.
# Usage: agent_deck_drop /agy "$body"
agent_deck_drop() {
	local dir="${AGENT_DECK_INBOX:-}" name
	[ -n "$dir" ] && [ -d "$dir" ] || return 1
	name="${1#/}-$(agent_deck_now_ms)-$$-${RANDOM:-0}"
	printf '%s' "$2" >"$dir/$name.tmp" && mv -f "$dir/$name.tmp" "$dir/$name.json"
}

# POST a JSON body to the plugin, or leave it in the inbox when that fails.
# Usage: agent_deck_post /claude "$body"
agent_deck_post() {
	local url="http://127.0.0.1:${AGENT_DECK_PORT}$1" body=$2 exe
	if [ "$AGENT_DECK_TRANSPORT" = file ]; then
		agent_deck_drop "$1" "$body"
		return
	fi
	if [ "$AGENT_DECK_TRANSPORT" != win ] && command -v curl >/dev/null 2>&1; then
		printf '%s' "$body" | curl -s -o /dev/null --connect-timeout 1 -m 3 -X POST \
			-H "Content-Type: application/json" --data-binary @- "$url" && return 0
	fi
	if [ "$AGENT_DECK_TRANSPORT" != linux ]; then
		exe=$(agent_deck_win_curl)
		if [ -n "$exe" ]; then
			printf '%s' "$body" | "$exe" -s -o NUL --connect-timeout 2 -m 4 -X POST \
				-H "Content-Type: application/json" --data-binary @- "$url" && return 0
		fi
	fi
	agent_deck_drop "$1" "$body"
}

# Parent process id of a process. Usage: agent_deck_parent_of 1234
agent_deck_parent_of() {
	local s
	s=$(cat "/proc/$1/stat" 2>/dev/null) || return 1
	s=${s##*) } # drop "pid (comm) "; what is left starts with: state ppid ...
	# shellcheck disable=SC2086
	set -- $s
	printf '%s' "$2"
}

# True when the nearest codex process above this hook is Codex's shared background server
# ("codex app-server"): it runs the sessions of every Codex terminal, so its environment
# (AGENT_DECK_TAB) is that of whichever terminal started it, not of this session's.
agent_deck_codex_daemon() {
	local pid=$PPID i
	for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16; do
		[ -r "/proc/$pid/comm" ] || return 1
		if [ "$(cat "/proc/$pid/comm")" = codex ]; then
			tr '\0' ' ' <"/proc/$pid/cmdline" | grep -q -- ' app-server'
			return
		fi
		pid=$(agent_deck_parent_of "$pid") || return 1
		[ "${pid:-0}" -gt 1 ] || return 1
	done
	return 1
}

# GET /health. Prints which transport works. Usage: agent_deck_check
agent_deck_check() {
	local url="http://127.0.0.1:${AGENT_DECK_PORT}/health" exe
	if command -v curl >/dev/null 2>&1 && curl -s --connect-timeout 1 -m 2 "$url" | grep -q ok; then
		echo linux
		return 0
	fi
	exe=$(agent_deck_win_curl)
	if [ -n "$exe" ] && "$exe" -s --connect-timeout 2 -m 3 "$url" | grep -q ok; then
		echo win
		return 0
	fi
	return 1
}
