"""Safely generate REAL load on this machine so you can watch the dashboard react.

  python scripts/stress.py cpu --seconds 90
  python scripts/stress.py mem --mb 1500 --seconds 90
  python scripts/stress.py db  --connections 60 --seconds 90

`db` opens many real TCP connections to a local dummy server on port 55432 (included in DB_PORTS),
so the collector's "database connections" metric genuinely rises. Ctrl+C stops everything.
"""
import argparse
import multiprocessing as mp
import socket
import threading
import time


def burn(stop_at):
    while time.time() < stop_at:
        sum(i * i for i in range(20000))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["cpu", "mem", "db"])
    ap.add_argument("--seconds", type=int, default=90)
    ap.add_argument("--mb", type=int, default=1000)
    ap.add_argument("--connections", type=int, default=60)
    a = ap.parse_args()
    end = time.time() + a.seconds
    if a.mode == "cpu":
        procs = [mp.Process(target=burn, args=(end,)) for _ in range(mp.cpu_count())]
        [p.start() for p in procs]; [p.join() for p in procs]
    elif a.mode == "mem":
        chunks = []
        step = 25
        for _ in range(a.mb // step):          # grow gradually, like a real leak
            chunks.append(bytearray(step * 1024 * 1024))
            time.sleep(max(a.seconds / (a.mb // step), 0.05))
        print(f"holding {a.mb} MB"); time.sleep(max(0, end - time.time()))
    else:
        srv = socket.socket(); srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        srv.bind(("127.0.0.1", 55432)); srv.listen(512)
        held = []
        threading.Thread(target=lambda: [held.append(srv.accept()) for _ in range(a.connections)], daemon=True).start()
        conns = []
        for i in range(a.connections):          # open gradually so there is a trend to detect
            conns.append(socket.create_connection(("127.0.0.1", 55432)))
            time.sleep(a.seconds / a.connections / 2)
        print(f"{len(conns)} connections open"); time.sleep(max(0, end - time.time()))


if __name__ == "__main__":
    main()
