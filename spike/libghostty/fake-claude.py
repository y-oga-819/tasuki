"""Claude Code の入力欄のまねをする。受け取ったバイト列を、Enter まで記録する。"""
import os, sys, termios, tty

out = sys.argv[1]
fd = sys.stdin.fileno()
old = termios.tcgetattr(fd)
tty.setraw(fd)
os.write(1, b"\x1b[?2004h> ")  # 貼り付けを区別するモード
buf = b""
try:
    while not buf.replace(b"\x1b[201~", b"").endswith(b"\r") and b"\x04" not in buf:
        chunk = os.read(fd, 4096)
        buf += chunk
        with open(out, "a") as f:
            f.write(repr(chunk) + "\n")
        os.write(1, chunk.replace(b"\x1b[200~", b"").replace(b"\x1b[201~", b"").replace(b"\r", b"\r\n[submitted]\r\n"))
    os.read(fd, 1)
finally:
    termios.tcsetattr(fd, termios.TCSADRAIN, old)
