"""Minimal stdio MCP client for the LinkedIn MCP server (one browser session, many calls).

  python li_call.py list                       # tool names + input schemas
  python li_call.py calls.json out.json        # calls.json = [{"tool": "...", "args": {...}}, ...]
"""
import json, os, subprocess, sys, time

import shutil
UVX = os.environ.get("UVX_PATH") or shutil.which("uvx") or "uvx"
CMD = [UVX, "mcp-server-linkedin==4.29.0"]


def main():
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1", UV_HTTP_TIMEOUT="300")
    p = subprocess.Popen(CMD, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                         text=True, encoding="utf-8", env=env)
    nid = [0]

    def send(o):
        p.stdin.write(json.dumps(o) + "\n"); p.stdin.flush()

    def rpc(method, params=None, timeout=300):
        nid[0] += 1; i = nid[0]
        send({"jsonrpc": "2.0", "id": i, "method": method, "params": params or {}})
        end = time.time() + timeout
        while time.time() < end:
            line = p.stdout.readline()
            if not line:
                raise RuntimeError("server closed")
            try:
                m = json.loads(line)
            except Exception:
                continue
            if m.get("id") == i:
                return m
        raise TimeoutError(method)

    rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                       "clientInfo": {"name": "career-ops-dashboard", "version": "1"}}, timeout=240)
    send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    if sys.argv[1] == "list":
        for t in rpc("tools/list")["result"]["tools"]:
            print("##", t["name"], "-", (t.get("description") or "").split("\n")[0][:110])
            print(json.dumps(t.get("inputSchema", {}).get("properties", {}), ensure_ascii=False)[:2500])
    else:
        calls = json.load(open(sys.argv[1], encoding="utf-8-sig"))
        out = []
        for c in calls:
            try:
                r = rpc("tools/call", {"name": c["tool"], "arguments": c.get("args", {})}, timeout=400)
                out.append({"tool": c["tool"], "args": c.get("args", {}), "response": r.get("result", r.get("error"))})
            except Exception as e:
                out.append({"tool": c["tool"], "args": c.get("args", {}), "error": str(e)})
            print("done:", c["tool"], flush=True)
        json.dump(out, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    p.terminate()


main()


