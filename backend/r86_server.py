"""R9.0 offline CPU service. Bind only to loopback."""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import json
import logging
import os
import secrets
import sys
import threading
import time
import traceback
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

SCHEMA = "r8.6.runtime.v1"
SERVICE = "r86-zotero-classifier"
VERSION = "2.0.0"


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def write_json_atomic(path: Path, obj: dict) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp.%d" % os.getpid())
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


class AppState:
    def __init__(self, engine, token: str, runtime_path: Path):
        self.engine = engine
        self.token = token
        self.runtime_path = Path(runtime_path)
        self.lock = threading.Lock()
        self.started = time.time()
        self.n_requests = 0
        self.last_use = time.monotonic()
        self.stopping = threading.Event()

    @contextmanager
    def inference(self):
        with self.lock:
            if self.stopping.is_set():
                raise RuntimeError("service stopping")
            try:
                yield
            finally:
                self.last_use = time.monotonic()

    def watch_idle(self, server, seconds):
        while not self.stopping.wait(min(1, seconds / 4)):
            with self.lock:
                if time.monotonic() - self.last_use < seconds:
                    continue
                self.stopping.set()
            logging.info("IDLE_EXIT pid=%s timeout=%s", os.getpid(), seconds)
            server.shutdown()
            return


class Handler(BaseHTTPRequestHandler):
    server_version = SERVICE + "/" + VERSION
    protocol_version = "HTTP/1.1"
    state: AppState

    # ---- basic plumbing -------------------------------------------------
    def log_message(self, fmt, *args):
        # Keep the real server log compact; BaseHTTPRequestHandler writes stderr.
        if self.path != "/health": logging.info("HTTP %s %s", self.command, self.path)

    def _send(self, code: int, obj) -> None:
        body = json.dumps(obj, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True

    def _auth(self) -> bool:
        got = self.headers.get("X-R86-Token", "")
        if not secrets.compare_digest(got, self.state.token):
            self._send(403, {"ok": False, "error": "forbidden"})
            return False
        return True

    def _read_json(self):
        n = int(self.headers.get("Content-Length", "0") or 0)
        if n <= 0 or n > 80_000_000:
            raise ValueError("invalid content length")
        raw = self.rfile.read(n)
        obj = json.loads(raw.decode("utf-8"))
        if not isinstance(obj, dict):
            raise ValueError("JSON object expected")
        return obj

    # ---- API -------------------------------------------------------------
    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/health":
            if self.state.stopping.is_set():
                self._send(503, {"ok": False, "ready": False})
                return
            self._send(200, {
                "ok": True, "service": SERVICE, "version": VERSION,
                "pid": os.getpid(), "ready": True,
                "started_utc": datetime.fromtimestamp(self.state.started, timezone.utc).isoformat(),
                "n_requests": self.state.n_requests,
                "model": "R9.0 student / 336 dimensions",
            })
        else:
            self._send(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        try:
            if path == "/classify":
                if not self._auth():
                    return
                req = self._read_json()
                snapshot = req.get("snapshot")
                query_id = req.get("query_id")
                if not isinstance(snapshot, dict) or query_id is None:
                    raise ValueError("snapshot and query_id are required")
                t0 = time.time()
                with self.state.inference():
                    res = self.state.engine.classify(snapshot, str(query_id))
                    self.state.n_requests += 1
                res = dict(res)
                res["elapsed_seconds"] = round(time.time() - t0, 4)
                res["service"] = SERVICE
                res["version"] = VERSION
                self._send(200, res)
                logging.info("classify query_id=%s action=%s s_gate=%s",
                             query_id, res.get("action"), res.get("s_gate"))
            elif path == "/classify_batch":
                # Optional convenience: one snapshot, several root item ids.
                if not self._auth():
                    return
                req = self._read_json()
                snapshot = req.get("snapshot")
                ids = req.get("query_ids")
                if not isinstance(snapshot, dict) or not isinstance(ids, list) or not ids:
                    raise ValueError("snapshot and query_ids are required")
                out = []
                t0 = time.time()
                with self.state.inference():
                    if len(ids)>16 or len(set(map(str, ids))) != len(ids):
                        raise ValueError("expected at most 16 distinct ids")
                    out = self.state.engine.classify_batch(snapshot, list(map(str, ids)))
                    self.state.n_requests += len(ids)
                self._send(200, {"ok": True, "results": out,
                                  "elapsed_seconds": round(time.time() - t0, 4)})
            elif path == "/shutdown":
                if not self._auth():
                    return
                self.state.stopping.set()
                self._send(200, {"ok": True, "shutting_down": True, "pid": os.getpid()})
                logging.info("shutdown requested")
                threading.Thread(target=self.server.shutdown, daemon=True).start()
            else:
                self._send(404, {"ok": False, "error": "not found"})
        except Exception as exc:  # always answer JSON; plugin keeps item at ROOT
            logging.exception("request failed: %s %s", path, exc)
            try:
                self._send(500, {"ok": False, "error": str(exc),
                                 "type": type(exc).__name__})
            except Exception:
                pass


class Server(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runtime-file", required=True)
    ap.add_argument("--log-file", required=True)
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--ready-timeout", type=float, default=0)
    ap.add_argument("--idle-seconds", type=int, default=os.getenv("R86_IDLE_SECONDS", "300"))
    args = ap.parse_args()
    if args.idle_seconds < 1:
        ap.error("idle timeout must be positive")
    runtime_path = Path(args.runtime_file)
    runtime_path.parent.mkdir(parents=True, exist_ok=True)
    # Hold the OS lock from before torch import through runtime cleanup.
    guard = runtime_path.with_suffix(".lock").open("a+b")
    guard.seek(0)
    try:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(guard.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except (PermissionError, BlockingIOError):
        raise SystemExit(75)
    log_path = Path(args.log_file)
    log_path.parent.mkdir(parents=True, exist_ok=True)

    logging.basicConfig(
        filename=str(log_path), filemode="a", level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s", encoding="utf-8",
    )
    for name in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
        os.environ[name] = "4"
    logging.info("START pid=%s python=%s", os.getpid(), sys.executable)
    logging.info("CPU NumPy / R9.0")
    # Remove stale error marker when this attempt actually reaches this point.
    err_path = runtime_path.with_name(runtime_path.name + ".error.txt")
    try:
        err_path.unlink()
    except FileNotFoundError:
        pass

    try:
        t0 = time.time()
        # Import after logging is configured (imports are heavy).
        from r86_runtime import R86Engine  # noqa: WPS433
        engine = R86Engine(verbose=False)
        engine.cache_dir = runtime_path.parent
        logging.info("ENGINE_READY %.2fs", time.time() - t0)

        token = secrets.token_hex(32)
        srv = Server(("127.0.0.1", args.port), Handler)
        Handler.state = AppState(engine, token, runtime_path)
        port = int(srv.server_address[1])
        rt = {
            "schema": SCHEMA, "service": SERVICE, "version": VERSION,
            "pid": os.getpid(), "port": port, "host": "127.0.0.1",
            "token": token, "created_utc": utcnow(),
            "engine_ready_seconds": round(time.time() - t0, 2),
            "model": {
                "cohort": "r9.0", "tau": float(engine.tau),
                "n_features": int(len(engine.feature_names)),
                "n_gate_features": int(len(engine.gate_names)),
            },
            "python": sys.executable,
        }
        write_json_atomic(runtime_path, rt)
        logging.info("LISTEN port=%s pid=%s", port, os.getpid())
        try:
            threading.Thread(target=Handler.state.watch_idle,
                             args=(srv, args.idle_seconds), daemon=True).start()
            srv.serve_forever(poll_interval=0.2)
        finally:
            try:
                cur = json.loads(runtime_path.read_text(encoding="utf-8"))
                if cur.get("pid") == os.getpid() and cur.get("token") == token:
                    runtime_path.unlink(missing_ok=True)
            except Exception:
                pass
            Handler.state.stopping.set()
            srv.server_close()
            guard.close()
            logging.info("STOP pid=%s", os.getpid())
    except Exception as exc:
        tb = traceback.format_exc()
        logging.error("FATAL %s\n%s", exc, tb)
        try:
            err_path.write_text(json.dumps({
                "schema": "r8.6.runtime_error.v1",
                "time_utc": utcnow(), "error": str(exc), "traceback": tb,
                "pid": os.getpid(),
            }, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass
        raise


if __name__ == "__main__":
    main()
