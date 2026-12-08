#!/bin/sh
# agent-revive recorder: remember which conversation this Herdr terminal runs,
# so the agent-revive mod can resume it after herdr-core replaces the lost
# program with a shell (reboot, core crash).
#
#   hook.sh claude|codex        hook payload JSON on stdin (session_id, transcript_path, cwd)
#   hook.sh opencode <id> <dir> from the OpenCode TUI plugin
#
# Writes <herdr-app>/mods/agent-revive/.state/records/<HC_TERMINAL_ID>.json.
# Records only an interactive, foreground agent run directly (or through
# `headroom wrap`) from the terminal's own interactive POSIX shell. Anything
# else (scripts, print/exec modes, nested agents, Claude background daemon,
# standalone/explicit OpenCode servers) is skipped.
#
# Prints nothing (Claude/Codex add hook stdout to the conversation).
# claude/codex: always exit 0. opencode: 0 recorded, 3 skipped, 1 failed.

PATH="${AGENT_REVIVE_TEST_PATH:+$AGENT_REVIVE_TEST_PATH:}/usr/bin:/bin:/usr/sbin:/sbin"
LC_ALL=C
export PATH LC_ALL
umask 077

agent="$1"
fin() { if [ "$agent" = opencode ]; then exit "$1"; fi; exit 0; }
skip() { fin 3; }
fail() { fin 1; }

case "$agent" in claude|codex|opencode) ;; *) exit 0 ;; esac

term="$HC_TERMINAL_ID"
case "$term" in ''|*[!A-Za-z0-9_-]*) skip ;; esac
[ "${#term}" -le 32 ] || skip

printable() { case "$1" in ''|*[![:print:]]*) return 1 ;; esac; return 0; }

transcript=""
case "$agent" in
  claude|codex)
    input=$(cat 2>/dev/null)
    # plutil appends one newline; a trailing "x" keeps any others, which then
    # fail validation instead of being silently stripped.
    nl='
'
    get() { printf '%s' "$input" | plutil -extract "$1" raw -o - - 2>/dev/null && printf x; }
    id=$(get session_id) || skip; id=${id%x}; id=${id%"$nl"}
    cwd=$(get cwd) || skip; cwd=${cwd%x}; cwd=${cwd%"$nl"}
    transcript=$(get transcript_path) || skip; transcript=${transcript%x}; transcript=${transcript%"$nl"}
    ;;
  opencode)
    id="$2"; cwd="$3"
    [ -z "$OPENCODE_DB" ] || skip
    ;;
esac

printable "$id" && printable "$cwd" || skip
case "$agent" in
  claude) printf '%s' "$id" | grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' || skip ;;
  codex) printf '%s' "$id" | grep -Eq '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' || skip ;;
  opencode) printf '%s' "$id" | grep -Eq '^ses_[0-9A-Za-z]{20,40}$' || skip ;;
esac
case "$agent" in claude|codex) printable "$transcript" || skip
  case "$transcript" in /*) ;; *) skip ;; esac ;; esac
case "$cwd" in /*) ;; *) skip ;; esac
# Exact, canonical, existing folder.
[ "$(cd "$cwd" 2>/dev/null && pwd -P)" = "$cwd" ] || skip

# classify <command line>: claude | codex | opencode | wrapper | shell | other
classify() {
  set -f; set -- $1; set +f
  a0=${1##*/}; a1=${2##*/}
  case "$a0" in
    claude) echo claude; return ;;
    codex|codex-*) echo codex; return ;;
    opencode|.opencode) echo opencode; return ;;
    node|bun) case "$a1" in codex) echo codex; return ;; claude) echo claude; return ;; opencode) echo opencode; return ;; esac ;;
    headroom) [ "$2" = wrap ] && { echo wrapper; return; } ;;
    python*) [ "$a1" = headroom ] && [ "$3" = wrap ] && { echo wrapper; return; } ;;
  esac
  case "${a0#-}" in zsh|bash|sh|dash|ksh) echo shell; return ;; esac
  echo other
}
# Non-interactive modes of each agent.
modeok() {
  set -f; set -- $1; set +f
  shift
  for t in "$@"; do
    case "$agent:$t" in
      claude:-p|claude:--print) return 1 ;;
      codex:exec|codex:e|codex:review|codex:mcp|codex:mcp-server|codex:app-server|codex:proto|codex:cloud) return 1 ;;
      opencode:run|opencode:serve|opencode:acp|opencode:mini|opencode:api|opencode:web|opencode:--standalone|opencode:--server|opencode:--server=*) return 1 ;;
    esac
  done
  return 0
}
interactive_shell() {
  set -f; set -- $1; set +f
  shift
  for t in "$@"; do case "$t" in -l|--login|-i) ;; *) return 1 ;; esac; done
  return 0
}

p=$PPID; agentpid=""; last=""; top=""; n=0
while [ "$n" -lt 64 ]; do
  n=$((n + 1))
  case "$p" in ''|*[!0-9]*) skip ;; esac
  [ "$p" -gt 1 ] || skip
  pp=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
  cmd=$(ps -o command= -p "$p" 2>/dev/null)
  [ -n "$pp" ] && [ -n "$cmd" ] || skip
  case "$cmd" in *"claude daemon"*|*bg-pty-host*|*bg-spare*) skip ;; esac
  pcmd=$(ps -o command= -p "$pp" 2>/dev/null)
  class=$(classify "$cmd")
  case "$pcmd" in
    *herdr-core*)
      # p is the terminal's top-level program: the shell Herdr started.
      [ -n "$agentpid" ] && [ "$class" = shell ] && interactive_shell "$cmd" || skip
      top=$p
      break ;;
  esac
  if [ -z "$agentpid" ]; then
    case "$class" in
      "$agent") modeok "$cmd" || skip; agentpid=$p; last=agent ;;
      claude|codex|opencode|wrapper) skip ;;
      *) ;; # hook runner below the agent (sh -c ...)
    esac
  else
    case "$class" in
      "$agent") [ "$last" = agent ] || skip; modeok "$cmd" || skip; agentpid=$p ;;
      wrapper) last=wrapper ;;
      *) skip ;; # nested agent, nested shell or unknown intermediate
    esac
  fi
  p=$pp
done
[ -n "$top" ] || skip

# The agent must be the terminal's foreground job.
set -f; set -- $(ps -o pgid=,tpgid= -p "$agentpid" 2>/dev/null); set +f
[ -n "$1" ] && [ "$1" = "$2" ] && [ "$2" -gt 0 ] 2>/dev/null || skip

top_start=$(ps -o lstart= -p "$top" 2>/dev/null | tr -s ' ' | sed 's/^ //; s/ $//')
boot=$(sysctl -n kern.boottime 2>/dev/null | sed -n 's/^{ sec = \([0-9][0-9]*\),.*/\1/p')
[ -n "$top_start" ] && [ -n "$boot" ] || fail

codex_home=""
[ "$agent" = codex ] && codex_home="${CODEX_HOME:-$HOME/.codex}"
printable "$codex_home" || [ -z "$codex_home" ] || skip

esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
extra=""
case "$agent" in
  claude) extra=",\"transcript\":\"$(esc "$transcript")\"" ;;
  codex) extra=",\"transcript\":\"$(esc "$transcript")\",\"codex_home\":\"$(esc "$codex_home")\"" ;;
  opencode) extra=",\"backend\":\"service\"" ;;
esac
record=$(printf '{"v":1,"state":"active","agent":"%s","id":"%s","terminal":"%s","cwd":"%s","top_pid":"%s","top_start":"%s","boot":"%s"%s}' \
  "$agent" "$id" "$term" "$(esc "$cwd")" "$top" "$(esc "$top_start")" "$boot" "$extra")

app="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
mod="$app/mods/agent-revive"
[ -f "$mod/main.js" ] || skip
dir="$mod/.state/records"
file="$dir/$term.json"
[ "$(cat "$file" 2>/dev/null)" = "$record" ] && fin 0
mkdir -p "$dir" 2>/dev/null || fail
tmp=$(mktemp "$dir/.tmp.XXXXXX" 2>/dev/null) || fail
if printf '%s' "$record" > "$tmp" && mv -f "$tmp" "$file"; then fin 0; fi
rm -f "$tmp" 2>/dev/null
fail
