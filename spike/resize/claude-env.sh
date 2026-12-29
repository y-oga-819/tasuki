# 空の設定と、偽の鍵。文は送らないので、API は使わない
export CLAUDE_CONFIG_DIR="$RUNNER_TEMP/claude-conf" SPIKE_REPO="$RUNNER_TEMP/repo" ANTHROPIC_API_KEY=placeholder-key-000 DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 LANG=ja_JP.UTF-8
mkdir -p "$CLAUDE_CONFIG_DIR"; git init -q "$SPIKE_REPO"; SPIKE_REPO=$(cd "$SPIKE_REPO" && pwd -P)
cat > "$CLAUDE_CONFIG_DIR/.claude.json" <<J
{"hasCompletedOnboarding":true,"theme":"dark","numStartups":5,"customApiKeyResponses":{"approved":["placeholder-key-000"],"rejected":[]},"projects":{"$SPIKE_REPO":{"hasTrustDialogAccepted":true,"hasCompletedProjectOnboarding":true}}}
J
