# 使い方: ui.sh <実行ファイル> <表示番号> <名前> [classic]
D=$2; N=$3; Xvfb :$D -screen 0 1300x800x24 >/dev/null 2>&1 & XP=$!; sleep 1
export DISPLAY=:$D HOME=/tmp/spk/home-$N SPIKE_LOG=/tmp/spk/$N.log ANTHROPIC_API_KEY=placeholder-key-000 ANTHROPIC_BASE_URL=http://127.0.0.1:8787 NO_PROXY=127.0.0.1 no_proxy=127.0.0.1 DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 IS_SANDBOX=1 SHELL=/bin/bash LIBGL_ALWAYS_SOFTWARE=1 LANG=C.UTF-8
[ "$4" = classic ] && export CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1
rm -rf $HOME; mkdir -p $HOME /tmp/spk/repo-$N; git init -q /tmp/spk/repo-$N; echo 'PS1="$ "' > $HOME/.profile
cat > $HOME/.claude.json <<J
{"hasCompletedOnboarding":true,"theme":"dark","numStartups":5,"customApiKeyResponses":{"approved":["placeholder-key-000"],"rejected":[]},"projects":{"/tmp/spk/repo-$N":{"hasTrustDialogAccepted":true,"hasCompletedProjectOnboarding":true}}}
J
rm -f $SPIKE_LOG; cd /tmp/spk/repo-$N; dbus-run-session -- $1 >/dev/null 2>&1 & P=$!
sleep 8; xdotool mousemove 893 67 click 1; sleep 3; xdotool mousemove 1000 400 click 1; sleep .5; xdotool type --delay 40 claude; xdotool key Return; sleep 4; xdotool key Down; sleep .3; xdotool key Return; sleep 4; xdotool type --delay 40 hi; sleep .3; xdotool key Return; sleep 5
dr(){ xdotool mousemove $1 400 mousedown 1; for x in $(seq $1 $3 $2); do xdotool mousemove $x 400; sleep 0.016; done; xdotool mousemove $2 400; xdotool mouseup 1; }
dr 782 990 8; sleep 3.5; import -window root /tmp/spk/$N-1.png
xdotool mousemove 1150 400; for i in $(seq 9); do xdotool click 4; sleep .15; done; sleep 1; import -window root /tmp/spk/$N-2.png
echo "$N 通知=$(grep -c resize /tmp/spk/$N.log)"; pkill -P $P; kill $P $XP 2>/dev/null
