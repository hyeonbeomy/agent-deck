#!/usr/bin/env bash
# Agent Deck - install the agent hooks inside WSL.
#
#   ./install.sh                             Claude Code hooks: install or update (safe to re-run)
#   ./install.sh --agents codex,agy          Codex and agy hooks (any of claude,codex,agy, or all)
#   ./install.sh --keep-title                don't turn off Claude Code's own terminal-title updates
#   ./install.sh --uninstall [--agents ...]  remove them again
#
# What it does:
#   - copies the hook scripts to ~/.claude/agent-deck/
#   - claude: adds hook entries to ~/.claude/settings.json and sets
#     CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1 so Claude Code doesn't overwrite the "[cc:...]" marker
#     the plugin uses to find each session's window
#   - codex:  adds hook entries to ~/.codex/hooks.json ($CODEX_HOME if set)
#   - agy:    adds an "agent-deck" entry to agy's ~/.gemini/config/hooks.json. A snap-packaged agy
#             has a home of its own and can't run Windows programs, so its copy of the scripts goes
#             into that home and leaves events in the plugin's inbox folder instead of posting them
#   - writes the Windows inbox folder (%USERPROFILE%\.claude\agent-deck\inbox) to agent-deck.env
# A timestamped backup of every file it edits is made first.
set -euo pipefail

src="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dest="$HOME/.claude/agent-deck"
settings="$HOME/.claude/settings.json"
codex_hooks="${CODEX_HOME:-$HOME/.codex}/hooks.json"
mode=install
keep_title=0
agents=claude

while [ $# -gt 0 ]; do
	case "$1" in
		--uninstall) mode=uninstall ;;
		--keep-title) keep_title=1 ;;
		--agents)
			shift
			agents="${1:-}"
			;;
		--agents=*) agents="${1#--agents=}" ;;
		*)
			echo "unknown option: $1" >&2
			exit 2
			;;
	esac
	shift
done
[ "$agents" = all ] && agents=claude,codex,agy
for a in ${agents//,/ }; do
	case "$a" in
		claude | codex | agy) ;;
		*)
			echo "unknown agent: $a (use claude, codex, agy or all)" >&2
			exit 2
			;;
	esac
done
has() { case ",$agents," in *",$1,"*) return 0 ;; esac; return 1; }

command -v python3 >/dev/null 2>&1 || {
	echo "python3 is needed to edit the hook settings (sudo apt install python3)" >&2
	exit 1
}

backup() {
	if [ -s "$1" ]; then
		local b
		b="$1.bak.$(date +%Y%m%d-%H%M%S)"
		cp "$1" "$b"
		echo "backup: $b"
	fi
}

# The plugin's inbox on Windows, as a Linux path (empty without WSL interop).
inbox=""
win_profile=$(cd /mnt/c 2>/dev/null && cmd.exe /c "echo %USERPROFILE%" 2>/dev/null | tr -d '\r' | tail -n 1 || true)
if [ -n "$win_profile" ] && [ "$win_profile" != "%USERPROFILE%" ]; then
	inbox="$(wslpath -u "$win_profile" 2>/dev/null || true)"
	[ -n "$inbox" ] && inbox="$inbox/.claude/agent-deck/inbox"
fi

# Copy the scripts into a folder. Usage: copy_scripts <dir> [file]  (file: inbox-only transport)
copy_scripts() {
	mkdir -p "$1"
	install -m 755 "$src/agent-deck-hook.sh" "$src/codex-notify.sh" "$src/codex-hook.sh" "$src/agy-hook.sh" "$1/"
	install -m 644 "$src/agent-deck-lib.sh" "$1/"
	# Scripts may arrive with Windows line endings if they were copied through Explorer.
	sed -i 's/\r$//' "$1"/*.sh
	{
		echo "# Written by Agent Deck's install.sh. Defaults only: the environment wins."
		[ -n "$inbox" ] && printf ': "${AGENT_DECK_INBOX:=%s}"\n' "$inbox"
		[ "${2:-}" = file ] && echo ': "${AGENT_DECK_TRANSPORT:=file}"'
		true
	} >"$1/agent-deck.env"
}

# Edit one hooks file. Usage: merge <claude|codex|agy> <file> <command> <install|uninstall> [opt]
#   opt: claude -> keep_title (1/0); agy -> tool hooks (1/0)
merge() {
	mkdir -p "$(dirname "$2")"
	backup "$2"
	python3 - "$@" <<'PY'
import json, os, sys

kind, path, command, mode = sys.argv[1:5]
opt = sys.argv[5] == "1" if len(sys.argv) > 5 else False
TIMEOUT = 15

data = {}
if os.path.exists(path) and os.path.getsize(path) > 0:
    with open(path, encoding="utf-8") as f:
        data = json.load(f)

def strip(hooks, mark):
    """Drop entries whose command mentions mark; keep everything else untouched."""
    for event in list(hooks):
        if not isinstance(hooks[event], list):
            continue
        groups = []
        for group in hooks[event]:
            if not isinstance(group, dict) or not isinstance(group.get("hooks"), list):
                groups.append(group)
                continue
            group = dict(group)
            group["hooks"] = [h for h in group["hooks"] if mark not in str(h.get("command", ""))]
            if group["hooks"]:
                groups.append(group)
        if groups:
            hooks[event] = groups
        else:
            del hooks[event]

if kind == "claude":
    hooks = data.setdefault("hooks", {})
    strip(hooks, "agent-deck-hook.sh")
    env = data.setdefault("env", {})
    if mode == "install":
        # These run in the foreground (fast: they only print the terminal-title JSON).
        for event in ["SessionStart", "UserPromptSubmit", "Stop"]:
            hooks.setdefault(event, []).append({"hooks": [{"type": "command", "command": command, "timeout": 5}]})
        # These only report state, so they run in the background.
        for event in ["PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest",
                      "Notification", "StopFailure", "SessionEnd"]:
            hooks.setdefault(event, []).append({"hooks": [{"type": "command", "command": command, "async": True}]})
        if not opt:
            env["CLAUDE_CODE_DISABLE_TERMINAL_TITLE"] = "1"
    elif env.get("CLAUDE_CODE_DISABLE_TERMINAL_TITLE") == "1":
        del env["CLAUDE_CODE_DISABLE_TERMINAL_TITLE"]
    if not env:
        data.pop("env", None)
    if not hooks:
        data.pop("hooks", None)
elif kind == "codex":
    hooks = data.setdefault("hooks", {})
    strip(hooks, "codex-hook.sh")
    if mode == "install":
        for event in ["SessionStart", "UserPromptSubmit", "PreToolUse", "PermissionRequest",
                      "PostToolUse", "Stop", "Interrupt", "SessionEnd"]:
            hooks.setdefault(event, []).append({"hooks": [{"type": "command", "command": command, "timeout": TIMEOUT}]})
    if not hooks:
        data.pop("hooks", None)
else:  # agy: one named entry
    data.pop("agent-deck", None)
    if mode == "install":
        handler = lambda: {"type": "command", "command": command, "timeout": TIMEOUT}
        entry = {event: [handler()] for event in ["SessionStart", "PreInvocation", "Stop"]}
        if opt:  # agy before 1.5.30 read an empty PreToolUse answer as "deny"
            entry["PreToolUse"] = [{"matcher": "*", "hooks": [handler()]}]
        data["agent-deck"] = entry

with open(path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")
PY
}

# Where agy keeps its settings, and where its copy of the scripts goes.
agy_bin=$(command -v agy 2>/dev/null || true)
# /snap/bin is only on PATH in login shells.
[ -z "$agy_bin" ] && [ -x /snap/bin/agy ] && agy_bin=/snap/bin/agy
agy_home="$HOME"
agy_scripts="$dest"
agy_snap=""
if [ -n "$agy_bin" ] && [ "$(readlink -f "$agy_bin")" = /usr/bin/snap ]; then
	agy_snap=$(readlink "$agy_bin")
	agy_snap=${agy_snap##*/}
	h=$(snap run --shell "$agy_snap" -c 'printf %s "$HOME"' 2>/dev/null || true)
	agy_home="${h:-$HOME/snap/${agy_snap%%.*}/common}"
	agy_scripts="$agy_home/.gemini/agent-deck"
fi
agy_hooks="$agy_home/.gemini/config/hooks.json"

if [ "$mode" = install ]; then
	copy_scripts "$dest"
	[ -n "$inbox" ] && mkdir -p "$inbox"
fi

if has claude; then
	mkdir -p "$HOME/.claude"
	merge claude "$settings" "$dest/agent-deck-hook.sh" "$mode" "$keep_title"
	echo "claude: $settings"
fi

if has codex; then
	merge codex "$codex_hooks" "$dest/codex-hook.sh" "$mode"
	echo "codex:  $codex_hooks"
fi

if has agy; then
	if [ "$mode" = install ]; then
		[ -n "$agy_bin" ] || echo "note: agy is not on PATH; installing its hooks anyway"
		tool=1
		v=$("${agy_bin:-agy}" --version 2>/dev/null | grep -o '[0-9]\+\.[0-9]\+\.[0-9]\+' | head -n 1 || true)
		if [ -n "$v" ]; then
			IFS=. read -r ma mi pa <<<"$v"
			if [ "$ma" -lt 1 ] || { [ "$ma" -eq 1 ] && { [ "$mi" -lt 5 ] || { [ "$mi" -eq 5 ] && [ "$pa" -lt 30 ]; }; }; }; then
				tool=0
				echo "note: agy $v is older than 1.5.30; tool names are left out (update agy for them)"
			fi
		fi
		if [ -n "$agy_snap" ]; then copy_scripts "$agy_scripts" file; fi
		merge agy "$agy_hooks" "$agy_scripts/agy-hook.sh" install "$tool"
	else
		[ -f "$agy_hooks" ] && merge agy "$agy_hooks" "$agy_scripts/agy-hook.sh" uninstall
		[ -n "$agy_snap" ] && rm -rf "$agy_scripts"
	fi
	echo "agy:    $agy_hooks${agy_snap:+ (snap $agy_snap)}"
fi

if [ "$mode" = uninstall ]; then
	# The shared scripts go once no agent's settings use them any more.
	if ! grep -qs "$dest/" "$settings" "$codex_hooks" "$agy_hooks"; then
		rm -rf "$dest"
	fi
	echo "Agent Deck hooks removed ($agents). Restart running sessions."
	exit 0
fi

echo "scripts: $dest${inbox:+ (inbox: $inbox)}"
echo

# shellcheck source=agent-deck-lib.sh
. "$dest/agent-deck-lib.sh"
if transport=$(agent_deck_check); then
	echo "Stream Deck plugin reachable (transport: $transport)."
	if [ "$transport" = win ]; then
		echo "  tip: add 'export AGENT_DECK_TRANSPORT=win' to ~/.bashrc to skip the WSL-curl attempt."
	fi
else
	echo "WARNING: can't reach the plugin on 127.0.0.1:${AGENT_DECK_PORT}."
	echo "  - Is the Stream Deck app running with the Agent Deck plugin installed?"
	echo "  - Is WSL interop on? (/mnt/c/Windows/System32/curl.exe should be runnable)"
	[ -n "$inbox" ] && echo "  Events are left in the inbox folder meanwhile."
fi

echo
echo "Next:"
has claude && echo "  - Restart any Claude Code sessions that are already running."
has codex && echo "  - Codex asks once, at its next start, to review the new hooks: trust them (or open /hooks)."
has agy && echo "  - Restart running agy sessions."
true
