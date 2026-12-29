"""本物の Claude Code を、空の HOME と偽の鍵で開き(文は送らない)、横幅を変えたときの出力を記録する。"""
import os, pty, sys, time, json, struct, fcntl, termios, select, signal, base64
out, steps = sys.argv[1], json.loads(sys.argv[2])   # steps: [[wait秒, cols], ...]
rows = 30
env = {"HOME": "/home/user/lab/cc/home", "PATH": os.environ["PATH"], "TERM": "xterm-256color", "COLORTERM": "truecolor", "LANG": "C.UTF-8",
       "ANTHROPIC_API_KEY": "placeholder-key-000", "DISABLE_AUTOUPDATER": "1", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1", "IS_SANDBOX": "1"}
if len(sys.argv) > 3: env.update(json.loads(sys.argv[3]))
def size(fd, c): fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, c, 0, 0))
pid, fd = pty.fork()
if pid == 0:
    size(0, steps[0][1]); os.chdir("/home/user/lab/cc/repo"); os.execvpe("claude", ["claude"], env)
ev = [["resize", steps[0][1], rows]]; t0 = time.time()
def pump(sec):
    end = time.time() + sec
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.02)
        if r:
            try: d = os.read(fd, 65536)
            except OSError: return
            ev.append(["data", base64.b64encode(d).decode(), round(time.time() - t0, 3)])
size(fd, steps[0][1]); pump(steps[0][0])
for w, c in steps[1:]:
    if isinstance(c, str): os.write(fd, c.encode()); ev.append(["type", c])
    else: ev.append(["resize", c, rows]); size(fd, c); os.kill(pid, signal.SIGWINCH)
    pump(w)
os.kill(pid, signal.SIGKILL); json.dump(ev, open(out, "w")); print(len(ev), sum(len(e[1]) for e in ev if e[0] == "data"))
