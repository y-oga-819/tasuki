"""記録から、端末と PTY の幅が最後に食い違った回数と、順番が入れ替わった回数を数える。"""
import re, sys, collections
last = None; bad = collections.Counter(); n = collections.Counter(); ex = {}; seq = []; w = []; inv = collections.Counter()
for l in open(sys.argv[1]):
    l = l.strip()
    if m := re.match(r"resize (\d+)", l): last = int(m[1]); seq.append(last)
    elif m := re.match(r"write (\d+)", l): w.append(int(m[1]))
    elif m := re.match(r"end (\S+) (\d+) term=(\d+)", l):
        k, t = m[1], int(m[3]); n[k] += 1
        d = 1 if seq and seq[-1] > seq[0] else -1
        inv[k] += sum((b - a) * d < 0 for a, b in zip(seq, seq[1:]))
        if last != t: bad[k] += 1; ex.setdefault(k, []).append(f"端末{t}/PTY{last}")
        seq = []
    else: print(l)
for k in n: print(f"{k}: ドラッグ{n[k]}回, 幅が食い違ったまま終わった={bad[k]}回, 途中の入れ替わり={inv[k]}回", *ex.get(k, [])[:6])
print(f"文字: {len(w)}個, 順番が前後した所={sum(b < a for a, b in zip(w, w[1:]))}")
