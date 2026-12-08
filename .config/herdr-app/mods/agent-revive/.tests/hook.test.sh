#!/bin/sh
# Hook unit tests with stubbed ps/sysctl. Run: sh hook.test.sh <mod dir>
MOD="$1"; HOOK="$MOD/hook.sh"
T=$(cd "$(dirname "$0")" && pwd -P)
W=$(mktemp -d "${TMPDIR:-/tmp}/ar-hook.XXXXXX"); W=$(cd "$W" && pwd -P)
APP="$W/app"; mkdir -p "$APP/mods/agent-revive" "$W/proj" "$W/q'uo\"te\\dir"
: > "$APP/mods/agent-revive/main.js"
export HERDR_APP_HOME="$APP" AGENT_REVIVE_TEST_PATH="$T/stub" AR_PSTAB="$W/ps.tab"
REC="$APP/mods/agent-revive/.state/records"
CID=0b7c1f2e-3a4b-4c5d-8e9f-0123456789ab
OID=ses_e0a3537adffeffckxdwjL8XCzj
pass=0; failn=0
ok() { pass=$((pass+1)); echo "ok - $1"; }
no() { failn=$((failn+1)); echo "not ok - $1"; }
ST="Thu Nov 19 15:22:16 2026"
tab() { # rows after the runner ($$)
  { echo "SELF|$1|SELF|0|$ST|sh -c sh hook.sh"; shift; for r in "$@"; do echo "$r"; done
    echo "300|1|300|0|$ST|/x/herdr-core hold --socket s"; } > "$AR_PSTAB.tpl"; }
tab_self() { { for r in "$@"; do echo "$r"; done; echo "300|1|300|0|$ST|/x/herdr-core hold --socket s"; } > "$AR_PSTAB.tpl"; }
# The hook's parent is this runner; SELF in the table becomes its pid.
hook() { sh -c 'sed "s/SELF/$$/g" "$AR_PSTAB.tpl" > "$AR_PSTAB"; sh ${AR_X:+-x} "$0" "$@"; ' "$HOOK" "$@"; }
payload() { printf '{"session_id":"%s","transcript_path":"%s","cwd":"%s","hook_event_name":"SessionStart","prompt":"x\\n$(rm)"}' "$1" "$2" "$3"; }
run() { # agent payload -> sets out, rc
  rm -rf "$REC"; out=$(printf '%s' "$2" | HC_TERMINAL_ID="${TID-t1}" hook "$1" "$3" "$4"); rc=$?; }
recf() { cat "$REC/t1.json" 2>/dev/null; }
json() { node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(r[process.argv[1]])' "$1" < "$REC/t1.json" 2>/dev/null; }

SHELL_ROW="400|300|400|501|$ST|/bin/zsh -l"
CL="$W/home/.claude/projects/x/$CID.jsonl"

tab 501 "501|400|501|501|$ST|/opt/homebrew/bin/claude --model x" "$SHELL_ROW"
run claude "$(payload $CID "$CL" "$W/proj")"
[ "$rc" = 0 ] && [ -z "$out" ] && [ "$(json agent)" = claude ] && [ "$(json id)" = $CID ] && [ "$(json top_pid)" = 400 ] \
  && [ "$(json top_start)" = "$ST" ] && [ "$(json boot)" = 1795105044 ] && [ "$(json cwd)" = "$W/proj" ] \
  && [ "$(json transcript)" = "$CL" ] && [ "$(json state)" = active ] && ok "claude recorded" || no "claude recorded ($rc) $(recf)"
case "$(recf)" in *prompt*|*"(rm)"*) no "payload prompt leaked";; *) ok "prompt not stored";; esac
[ "$(stat -f %Lp "$REC/t1.json")" = 600 ] && ok "record mode 600" || no "mode"

# idempotent: unchanged record is not rewritten
printf '%s' "$(payload $CID "$CL" "$W/proj")" | HC_TERMINAL_ID=t1 hook claude
i1=$(stat -f %m%i "$REC/t1.json"); sleep 1
printf '%s' "$(payload $CID "$CL" "$W/proj")" | HC_TERMINAL_ID=t1 hook claude
[ "$(stat -f %m%i "$REC/t1.json")" = "$i1" ] && ok "idempotent" || no "idempotent"

expect_skip() { # name
  if [ "$rc" = 0 ] && [ -z "$out" ] && [ ! -e "$REC/t1.json" ]; then ok "skip: $1"; else no "skip: $1 rc=$rc $(recf)"; fi; }

tab 501 "501|400|501|501|$ST|claude -p hi" "$SHELL_ROW"; run claude "$(payload $CID "$CL" "$W/proj")"; expect_skip "claude -p"
tab 501 "501|400|501|501|$ST|claude" "400|300|400|501|$ST|/bin/zsh -c claude"; run claude "$(payload $CID "$CL" "$W/proj")"; expect_skip "scripted shell"
tab 501 "501|400|501|400|$ST|claude" "$SHELL_ROW"; run claude "$(payload $CID "$CL" "$W/proj")"; expect_skip "background job"
tab 501 "501|450|501|501|$ST|claude" "450|460|450|501|$ST|zsh" "460|400|460|501|$ST|/opt/homebrew/bin/codex" "$SHELL_ROW"
run claude "$(payload $CID "$CL" "$W/proj")"; expect_skip "nested in codex"
tab 501 "501|450|501|501|$ST|claude" "450|400|450|501|$ST|bash" "$SHELL_ROW"; run claude "$(payload $CID "$CL" "$W/proj")"; expect_skip "nested shell"
tab 501 "501|400|501|501|$ST|claude daemon run" "$SHELL_ROW"; run claude "$(payload $CID "$CL" "$W/proj")"; expect_skip "claude daemon"
tab 501 "501|400|501|501|$ST|claude" "400|300|400|501|$ST|/opt/homebrew/bin/fish"; run claude "$(payload $CID "$CL" "$W/proj")"; expect_skip "fish top shell"
tab 501 "501|400|501|501|$ST|claude" "$SHELL_ROW"
run claude "$(payload BAD "$CL" "$W/proj")"; expect_skip "bad id"
run claude "$(payload "-$(echo $CID | cut -c2-)" "$CL" "$W/proj")"; expect_skip "leading dash id"
run claude "$(payload $CID "$CL" "$W/proj/../proj")"; expect_skip "non-canonical cwd"
run claude "$(payload $CID "$CL" "$W/nope")"; expect_skip "missing cwd"
run claude "$(payload $CID "$CL" "proj")"; expect_skip "relative cwd"
run claude '{"session_id":"'$CID'","transcript_path":null,"cwd":"'"$W/proj"'"}'; expect_skip "null transcript"
run claude '{"session_id":"'$CID'\n","cwd":"'"$W/proj"'","transcript_path":"/x"}'; expect_skip "newline id"
run claude 'not json'; expect_skip "garbage stdin"
TID="../x"; run claude "$(payload $CID "$CL" "$W/proj")"; expect_skip "bad terminal id"
TID=""; run claude "$(payload $CID "$CL" "$W/proj")"; expect_skip "no terminal id"
TID="vps/t1"; run claude "$(payload $CID "$CL" "$W/proj")"; expect_skip "remote terminal id"; unset TID

# cwd with quote, double quote and backslash: valid JSON, exact value
QD="$W/q'uo\"te\\dir"
QJ=$(node -e 'process.stdout.write(JSON.stringify(process.argv[1]).slice(1,-1))' "$QD")
run claude "{\"session_id\":\"$CID\",\"transcript_path\":\"/t\",\"cwd\":\"$QJ\"}"
[ "$(json cwd)" = "$QD" ] && ok "json escaping of cwd" || no "json escaping $(recf)"

# codex through the npm node wrapper
tab 601 "601|600|600|600|$ST|/opt/homebrew/lib/node_modules/@openai/codex/vendor/codex/codex" "600|400|600|600|$ST|node /opt/homebrew/bin/codex" "$SHELL_ROW"
CX="$W/home/.codex/sessions/2026/11/19/rollout-x-$CID.jsonl"
OLDHOME=$HOME; HOME="$W/home"; run codex "$(payload $CID "$CX" "$W/proj")"; HOME=$OLDHOME
[ "$(json agent)" = codex ] && [ "$(json codex_home)" = "$W/home/.codex" ] && [ -z "$out" ] && ok "codex recorded" || no "codex $(recf)"
tab 601 "601|600|600|600|$ST|codex" "600|400|600|600|$ST|node /opt/homebrew/bin/codex exec do" "$SHELL_ROW"
run codex "$(payload $CID "$CX" "$W/proj")"; expect_skip "codex exec"

# opencode (plugin spawns the hook directly: our parent is the TUI) through headroom
tab_self "SELF|700|700|700|$ST|/Users/u/.opencode/bin/opencode" "700|400|700|700|$ST|/u/python /u/.local/bin/headroom wrap opencode" "$SHELL_ROW"
run opencode "" "$OID" "$W/proj"
[ "$rc" = 0 ] && [ "$(json backend)" = service ] && [ "$(json id)" = $OID ] && ok "opencode via headroom recorded" || no "opencode rc=$rc $(recf)"
tab_self "SELF|400|SELF|SELF|$ST|opencode --standalone" "$SHELL_ROW"
run opencode "" "$OID" "$W/proj"; [ "$rc" = 3 ] && [ ! -e "$REC/t1.json" ] && ok "opencode standalone skipped (3)" || no "standalone rc=$rc"
tab_self "SELF|400|SELF|SELF|$ST|opencode --server=http://x" "$SHELL_ROW"
run opencode "" "$OID" "$W/proj"; [ "$rc" = 3 ] && ok "opencode --server skipped" || no "server rc=$rc"
tab_self "SELF|400|SELF|SELF|$ST|opencode" "$SHELL_ROW"
export OPENCODE_DB=x; run opencode "" "$OID" "$W/proj"; unset OPENCODE_DB; [ "$rc" = 3 ] && ok "OPENCODE_DB skipped" || no "db rc=$rc"
run opencode "" "ses_bad;rm" "$W/proj"; [ "$rc" = 3 ] && ok "opencode bad id" || no "oc bad id rc=$rc"
run opencode "" "$OID" "$W/proj"; [ "$rc" = 0 ] && ok "opencode direct recorded" || no "oc direct rc=$rc"
rm "$APP/mods/agent-revive/main.js"
run opencode "" "$OID" "$W/proj"; [ "$rc" = 3 ] && ok "mod absent: skip" || no "mod absent rc=$rc"
: > "$APP/mods/agent-revive/main.js"
rm -rf "$REC"; mkdir -p "$REC"; chmod 500 "$REC"
out=$(HC_TERMINAL_ID=t1 hook opencode "$OID" "$W/proj"); rc=$?
[ "$rc" = 1 ] && ok "write failure reported (1)" || no "write failure rc=$rc"
chmod 700 "$REC"

[ -n "$AR_KEEP" ] || rm -rf "$W"
echo "pass=$pass fail=$failn"
[ "$failn" = 0 ]
