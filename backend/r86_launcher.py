#!/usr/bin/env python3
"""R8.6 local helper: start/status/stop the detached local classifier HTTP service."""
from __future__ import annotations
import argparse, json, os, subprocess, sys, time, urllib.request, urllib.error
from pathlib import Path

HERE = Path(__file__).resolve().parent
R86 = HERE.parent
RUNTIME = R86 / "cache" / "r86_service_runtime.json"
LOG = R86 / "evidence" / "r86_service.log"
OUT = R86 / "evidence" / "r86_service_stdout.log"
ERR = R86 / "evidence" / "r86_service_stderr.log"
SERVER = HERE / "r86_server.py"
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def read_rt():
    try:
        return json.loads(RUNTIME.read_text(encoding="utf-8"))
    except Exception:
        return None

def health(rt, timeout=1.0):
    if not rt or not rt.get("port"): return None
    try:
        with OPENER.open("http://127.0.0.1:%s/health" % int(rt["port"]), timeout=timeout) as r:
            j = json.loads(r.read().decode("utf-8"))
    except Exception:
        return None
    if j.get("pid") != rt.get("pid") or not j.get("ok") or j.get("service") != "r86-zotero-classifier": return None
    return j

def brief(rt, h=None):
    return {"ok": bool(h), "port": (rt or {}).get("port"), "pid": (rt or {}).get("pid"),
            "health": h, "runtime_file": str(RUNTIME)}

def cmd_start(wait,archive):
    rt = read_rt(); h = health(rt)
    if h:
        print(json.dumps({"command":"start","already_running":True,**brief(rt,h)},ensure_ascii=False)); return 0
    OUT.parent.mkdir(parents=True, exist_ok=True)
    fo = open(OUT, "ab", buffering=0); fe = open(ERR, "ab", buffering=0)
    flags = 0
    if os.name == "nt": flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
    env = dict(os.environ); env["PYTHONUTF8"] = "1"; env["PYTHONIOENCODING"] = "utf-8"
    env["R87_ARCHIVE"]=str(Path(archive).resolve(strict=True))
    python = Path(sys.executable)
    if python.name.lower() == "pythonw.exe":
        python = python.with_name("python.exe")
    p = subprocess.Popen([str(python), "-B", "-X", "utf8", "-u", str(SERVER), "--runtime-file", str(RUNTIME),
                          "--log-file", str(LOG)], cwd=str(HERE), stdin=subprocess.DEVNULL,
                         stdout=fo, stderr=fe, close_fds=True, creationflags=flags, env=env)
    fo.close(); fe.close()
    deadline = time.time() + wait
    while time.time() < deadline:
        rt = read_rt(); h = health(rt)
        if h:
            print(json.dumps({"command":"start","already_running":False,"spawned_pid":p.pid,**brief(rt,h)},ensure_ascii=False)); return 0
        if p.poll() not in (None, 75): break
        time.sleep(0.25)
    print(json.dumps({"command":"start","ok":False,"spawned_pid":p.pid,"returncode":p.poll(),"error":"service did not become healthy", "stderr_tail": (ERR.read_text(encoding="utf-8",errors="replace")[-2000:] if ERR.exists() else "")},ensure_ascii=False)); return 1

def cmd_status():
    rt = read_rt(); h = health(rt)
    print(json.dumps({"command":"status",**brief(rt,h)},ensure_ascii=False)); return 0 if h else 1

def cmd_stop():
    rt = read_rt(); h = health(rt)
    if not h: print(json.dumps({"command":"stop","ok":True,"already_stopped":True})); return 0
    try:
        req = urllib.request.Request("http://127.0.0.1:%s/shutdown" % int(rt["port"]), data=b"{}",
            headers={"X-R86-Token":rt["token"],"Content-Type":"application/json"}, method="POST")
        with OPENER.open(req, timeout=3) as r: r.read()
    except Exception as e:
        print(json.dumps({"command":"stop","ok":False,"error":repr(e)})); return 1
    deadline=time.time()+15
    while time.time()<deadline:
        if health(rt) is None:
            print(json.dumps({"command":"stop","ok":True,"stopped_pid":rt.get("pid")})); return 0
        time.sleep(.25)
    print(json.dumps({"command":"stop","ok":False,"error":"shutdown accepted but health still responds"})); return 1

def main():
    ap=argparse.ArgumentParser(); ap.add_argument("command",choices=["start","status","stop"]); ap.add_argument("--wait",type=float,default=120.0)
    ap.add_argument("--archive")
    a=ap.parse_args()
    if a.command=="start": rc=cmd_start(a.wait,a.archive)
    elif a.command=="status": rc=cmd_status()
    else: rc=cmd_stop()
    raise SystemExit(rc)
if __name__=="__main__": main()