#!/bin/bash
# tasuki-commit-gate.sh
# Claude Code の PreToolUse Hook。承認の検査を飛ばす git commit を止める。
# 承認の検査は、git がコミットを作る直前に tasuki-git-hooks/ の pre-commit が行う。
# 入れ方は README の「コミットゲート」にある。

set -euo pipefail

# 標準入力から、Claude Code が実行しようとしているコマンドを読む
COMMAND=$(jq -r '.tool_input.command // ""')

# 理由を Claude Code に届けるため、標準エラーに出す
block() {
  printf '%s\n' "$@" >&2
  exit 2
}

matches() { grep -qE -e "$1" <<<"$COMMAND"; }

COMMIT='(^|[^[:alnum:]_])git[[:space:]]+([^;&|]*[[:space:]])?commit'
matches "$COMMIT([^[:alnum:]_-]|\$)" || exit 0

# -n は --no-verify の短い形。-an のように、値を取らない文字とまとめて書ける
if matches '--no-verify|core\.hooksPath' ||
  matches "$COMMIT([[:space:]][^;&|]*)?[[:space:]]-[aeiopqsvz]*n"; then
  block "Tasuki: commit blocked - do not skip the approval check (--no-verify, -n, core.hooksPath)." \
    "  Commit without it. If these words are only in the commit message, reword the message."
fi

# 設定が足りないと検査が動かず、承認していない変更も通ってしまう
HOOKS_DIR=$(git config --type=path core.hooksPath || true)
if ! [ -x "$HOOKS_DIR/tasuki-hook" ]; then
  block "Tasuki: commit blocked - the approval check is not set up." \
    "  Ask the user to follow the commit gate setup in the Tasuki README (settings.json \"env\")."
fi
