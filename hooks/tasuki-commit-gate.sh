#!/bin/bash
# tasuki-commit-gate.sh
# Claude Code PreToolUse Hook: blocks git commit without Tasuki review approval.
#
# Installation:
#   1. Copy this file to ~/.claude/hooks/tasuki-commit-gate.sh
#   2. chmod +x ~/.claude/hooks/tasuki-commit-gate.sh
#   3. Add to ~/.claude/settings.json:
#      {
#        "hooks": {
#          "PreToolUse": [
#            {
#              "matcher": "Bash",
#              "command": "~/.claude/hooks/tasuki-commit-gate.sh"
#            }
#          ]
#        }
#      }

set -euo pipefail

# Read tool input from stdin
INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // ""')

# Only intercept git commit commands
if ! echo "$COMMAND" | grep -qE '(^|[;&|]\s*)git\s+commit'; then
  exit 0
fi

# Get repository info (resolve to absolute path so it works in both normal repos and worktrees)
GIT_COMMON_DIR=$(cd "$(git rev-parse --git-common-dir 2>/dev/null)" && pwd) || exit 0
REPO_NAME=$(basename "$(dirname "$GIT_COMMON_DIR")")
BRANCH_NAME=$(git rev-parse --abbrev-ref HEAD 2>/dev/null) || exit 0

REVIEW_FILE="/tmp/tasuki/${REPO_NAME}/${BRANCH_NAME}/review.json"
# 承認した中身の記録 {"パス": "中身のハッシュ"}。書くのは Tasuki で、この hook は読むだけ
APPROVALS_FILE="$(git rev-parse --absolute-git-dir)/tasuki/approvals.json"

# 理由を Claude Code に届けるため、標準エラーに出す
block() {
  printf '%s\n' "$@" >&2
  exit 2
}

# Rejected -> block
if [ -f "$REVIEW_FILE" ] && [ "$(jq -r '.status // ""' "$REVIEW_FILE")" = "rejected" ]; then
  block "Tasuki: commit blocked - review was rejected." \
    "  Address the review comments and get approval in Tasuki."
fi

cd "$(git rev-parse --show-toplevel)"

worktree_hash() {
  if [ -f "$1" ]; then
    git hash-object -- "$1" 2>/dev/null || echo "unreadable"
  elif [ ! -e "$1" ]; then
    echo "deleted"
  fi
}

# HEAD から変わったファイルを「中身のハッシュ<TAB>パス」で出す。
# この hook は git が動く前に呼ばれ、何がコミットされるかはまだ決まっていない。
# そのため、コミットに入りうるもの (作業ツリーとステージ) を全部調べる。
changed_files() {
  local path meta hash
  # 1. 作業ツリー。.worktrees/ は Tasuki の画面に出ないので除く
  { git diff --no-renames --name-only -z HEAD -- && git ls-files --others --exclude-standard -z; } |
    while IFS= read -r -d '' path; do
      case "$path" in .worktrees/*) continue ;; esac
      hash=$(worktree_hash "$path")
      # サブモジュールなど、中身のハッシュを取れないものは調べない
      if [ -n "$hash" ]; then printf '%s\t%s\n' "$hash" "$path"; fi
    done || return 1
  # 2. ステージの中身が作業ツリーと違うファイル
  git diff --cached --no-renames --raw --no-abbrev -z HEAD -- |
    while IFS= read -r -d '' meta && IFS= read -r -d '' path; do
      # meta は「:前のmode 後のmode 前のハッシュ 後のハッシュ 種類」
      # shellcheck disable=SC2086
      set -- $meta
      case "$2" in 120000 | 160000) continue ;; esac
      hash=$4
      if [ "$5" = "D" ]; then hash="deleted"; fi
      if [ "$hash" != "$(worktree_hash "$path")" ]; then printf '%s\t%s\n' "$hash" "$path"; fi
    done
}

APPROVALS=$(cat "$APPROVALS_FILE" 2>/dev/null || echo '{}')
UNAPPROVED=$(changed_files | jq -Rr --argjson approvals "$APPROVALS" '
  index("\t") as $tab | .[:$tab] as $hash | .[$tab + 1:] as $path
  | select($approvals[$path] != $hash) | $path' | sort -u) ||
  block "Tasuki: commit blocked - could not compare the changes with ${APPROVALS_FILE}."

if [ -n "$UNAPPROVED" ]; then
  block "Tasuki: commit blocked - these files are not approved, or changed after approval:" \
    "$(printf '%s\n' "$UNAPPROVED" | sed 's/^/  /')" \
    "  Open Tasuki to review and approve them." \
    "  If you already did, the staged content may be old: run git add, then commit separately."
fi

# コメントの記録は、これまでどおりコミットのときに消す。承認の記録は残すので、
# 分けてコミットしても、コミットに失敗してやり直しても、承認し直さなくてよい
rm -f "$REVIEW_FILE"
echo "Tasuki: review approved"
