# 端末に3つ続けて問い合わせ、返事が聞いた順(n R c)に届くかを数える
stty raw -echo; out=/tmp/out/replies-$1.txt; : > "$out"
for i in $(seq 300); do
  printf '\033[5n\033[6n\033[c'; buf=
  while IFS= read -rsn1 -t 2 ch; do
    case "$ch" in n|R|c) buf="$buf$ch";; esac
    [ ${#buf} -ge 3 ] && break
  done
  echo "$buf" >> "$out"
done
stty sane
