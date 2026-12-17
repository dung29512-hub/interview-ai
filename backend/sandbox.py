"""
CHẠY CODE ỨNG VIÊN TRONG SANDBOX – không bao giờ chạy trực tiếp trên tiến trình backend.

Chế độ (SANDBOX_MODE trong .env):
  docker : (khuyến nghị) mỗi lần chạy là một container mới, bị xoá ngay sau đó:
           --network none (không có mạng), --read-only (không ghi được hệ thống file), --memory 256m,
           --cpus 1, --pids-limit 64 (chống fork bomb), --cap-drop ALL, --security-opt no-new-privileges,
           chạy bằng user nobody, giới hạn thời gian. Code và test truyền qua stdin, không mount thư mục máy chủ.
  local  : CHỈ DÙNG KHI PHÁT TRIỂN. Tiến trình con có giới hạn thời gian; trên Linux/macOS thêm giới hạn
           bộ nhớ, CPU, số tiến trình. Không cô lập mạng / file -> không dùng khi demo công khai.
  off    : không chạy code, bài code chỉ được AI nhận xét.
  auto   : (mặc định) dùng docker nếu máy có Docker đang chạy, ngược lại off.

Ngôn ngữ chạy được: Python, JavaScript. Ngôn ngữ khác (Java, Kotlin, Bash...) -> AI nhận xét, ghi rõ trong báo cáo.

Dạng bài: ứng viên viết MỘT HÀM; mỗi test gồm danh sách tham số (JSON) và kết quả mong đợi (JSON).
"""
from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys
from typing import Optional

from config import SANDBOX_MODE, SANDBOX_TIMEOUT

LANGS = {"python": "Python", "javascript": "JavaScript"}
IMAGES = {"python": os.getenv("SANDBOX_PYTHON_IMAGE", "python:3.12-alpine"),
          "javascript": os.getenv("SANDBOX_NODE_IMAGE", "node:20-alpine")}
MAX_CODE = 20_000
MAX_OUTPUT = 200_000
PER_TEST_SECONDS = 2

# ---------------------------------------------------------------- harness chạy trong sandbox
# Nhận {"code", "function", "tests": [{"args": [...]}]} qua stdin, in JSON kết quả từng test ra stdout.
PY_HARNESS = r'''
import json, sys, signal, io, contextlib
data = json.loads(sys.stdin.read())
out = {"compile_error": None, "results": []}
ns = {"__name__": "solution"}
try:
    exec(compile(data["code"], "solution.py", "exec"), ns)
    fn = ns.get(data["function"])
    if not callable(fn):
        raise NameError("Không tìm thấy hàm " + data["function"])
except BaseException as e:
    out["compile_error"] = type(e).__name__ + ": " + str(e)[:500]
    print(json.dumps(out)); sys.exit(0)
def _timeout(*a): raise TimeoutError("quá thời gian")
if hasattr(signal, "SIGALRM"): signal.signal(signal.SIGALRM, _timeout)
for t in data["tests"]:
    buf = io.StringIO()
    try:
        if hasattr(signal, "SIGALRM"): signal.alarm(%d)
        with contextlib.redirect_stdout(buf):
            got = fn(*t["args"])
        if hasattr(signal, "SIGALRM"): signal.alarm(0)
        json.dumps(got)
        out["results"].append({"ok": True, "got": got})
    except BaseException as e:
        if hasattr(signal, "SIGALRM"): signal.alarm(0)
        out["results"].append({"ok": False, "error": type(e).__name__ + ": " + str(e)[:300]})
print(json.dumps(out, default=str))
''' % PER_TEST_SECONDS

JS_HARNESS = r'''
const vm = require("vm");
let raw = ""; process.stdin.on("data", d => raw += d); process.stdin.on("end", () => {
  const data = JSON.parse(raw); const out = { compile_error: null, results: [] };
  const ctx = vm.createContext({ console: { log() {}, error() {} } });
  let fn;
  try {
    vm.runInContext(data.code + "\n;globalThis.__fn = (typeof " + data.function + " === 'function') ? " + data.function + " : undefined;",
                    ctx, { timeout: %d });
    fn = ctx.__fn;
    if (typeof fn !== "function") throw new Error("Không tìm thấy hàm " + data.function);
  } catch (e) { out.compile_error = String(e && e.message || e).slice(0, 500); console.log(JSON.stringify(out)); return; }
  for (const t of data.tests) {
    try {
      ctx.__args = JSON.parse(JSON.stringify(t.args));
      const got = vm.runInContext("__fn(...__args)", ctx, { timeout: %d });
      out.results.push({ ok: true, got: got === undefined ? null : JSON.parse(JSON.stringify(got)) });
    } catch (e) { out.results.push({ ok: false, error: String(e && e.message || e).slice(0, 300) }); }
  }
  console.log(JSON.stringify(out));
});
''' % (PER_TEST_SECONDS * 1000, PER_TEST_SECONDS * 1000)


def _docker_ok() -> bool:
    if not shutil.which("docker"):
        return False
    try:
        return subprocess.run(["docker", "info"], capture_output=True, timeout=8).returncode == 0
    except Exception:  # noqa: BLE001
        return False


_MODE: Optional[str] = None


def mode() -> str:
    """Chế độ sandbox đang dùng (tính một lần)."""
    global _MODE
    if _MODE is None:
        m = SANDBOX_MODE
        if m == "auto":
            m = "docker" if _docker_ok() else "off"
        elif m == "docker" and not _docker_ok():
            print("[SANDBOX] SANDBOX_MODE=docker nhưng Docker chưa chạy -> tắt chạy code")
            m = "off"
        _MODE = m
        print(f"[SANDBOX] Chế độ chạy code: {_MODE}")
    return _MODE


def can_run(language: str) -> bool:
    return mode() in ("docker", "local") and language in LANGS


def _command(language: str) -> list[str]:
    if language == "python":
        return ["python3" if mode() == "docker" else sys.executable, "-I", "-S", "-c", PY_HARNESS]
    return ["node", "--max-old-space-size=128", "-e", JS_HARNESS]


def _limits(language: str):
    """Chỉ dùng cho chế độ local trên Linux/macOS. Node.js giới hạn bộ nhớ bằng --max-old-space-size
    (V8 cần nhiều bộ nhớ ảo nên không đặt RLIMIT_AS cho Node)."""
    import resource

    def apply():
        resource.setrlimit(resource.RLIMIT_CPU, (SANDBOX_TIMEOUT, SANDBOX_TIMEOUT))
        if language == "python":
            resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024, 512 * 1024 * 1024))
        resource.setrlimit(resource.RLIMIT_FSIZE, (1024 * 1024, 1024 * 1024))
    return apply


def _raw_run(language: str, payload: dict) -> dict:
    stdin = json.dumps(payload)
    if mode() == "docker":
        cmd = ["docker", "run", "--rm", "-i", "--network", "none", "--read-only", "--tmpfs", "/tmp:size=16m",
               "--memory", "256m", "--memory-swap", "256m", "--cpus", "1", "--pids-limit", "64",
               "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "65534:65534",
               IMAGES[language]] + _command(language)
        kw = {}
    else:
        cmd = _command(language)
        kw = {"preexec_fn": _limits(language)} if os.name == "posix" else {}
        if language == "javascript" and not shutil.which("node"):
            return {"status": "unavailable", "message": "Máy chủ chưa cài Node.js"}
    try:
        p = subprocess.run(cmd, input=stdin, capture_output=True, text=True, encoding="utf-8",
                           timeout=SANDBOX_TIMEOUT + (15 if mode() == "docker" else 2), **kw)
    except subprocess.TimeoutExpired:
        return {"status": "timeout", "message": f"Chạy quá {SANDBOX_TIMEOUT} giây (có thể vòng lặp vô hạn)"}
    except Exception as e:  # noqa: BLE001
        return {"status": "error", "message": f"Không chạy được sandbox: {e}"}
    line = (p.stdout or "").strip().splitlines()[-1:] or [""]
    try:
        return {"status": "ok", **json.loads(line[0][:MAX_OUTPUT])}
    except Exception:  # noqa: BLE001
        err = (p.stderr or "").strip()[-400:]
        if "memory" in err.lower() or p.returncode == 137:
            return {"status": "error", "message": "Vượt giới hạn bộ nhớ"}
        return {"status": "error", "message": err or "Chương trình kết thúc bất thường"}


def same(got, expected, tol: float = 1e-6) -> bool:
    """So sánh kết quả theo giá trị JSON (số thực cho phép sai số nhỏ; tuple/list coi như nhau)."""
    if isinstance(got, bool) or isinstance(expected, bool):
        return isinstance(got, bool) and isinstance(expected, bool) and got == expected
    if isinstance(got, (int, float)) and isinstance(expected, (int, float)):
        return math.isclose(float(got), float(expected), rel_tol=tol, abs_tol=tol)
    if isinstance(got, (list, tuple)) and isinstance(expected, (list, tuple)):
        return len(got) == len(expected) and all(same(a, b, tol) for a, b in zip(got, expected))
    if isinstance(got, dict) and isinstance(expected, dict):
        return got.keys() == expected.keys() and all(same(got[k], expected[k], tol) for k in got)
    return got == expected


def run_tests(language: str, code: str, function: str, tests: list[dict]) -> dict:
    """Chạy code với các test [{"args": [...], "expected": ...}]. Trả về số test đạt và chi tiết từng test."""
    if not can_run(language):
        return {"status": "unavailable", "passed": 0, "total": len(tests),
                "message": f"Không chạy code ({'chế độ ' + mode() if mode() not in ('docker', 'local') else 'ngôn ngữ chưa hỗ trợ'})"}
    if len(code) > MAX_CODE:
        return {"status": "error", "passed": 0, "total": len(tests), "message": "Code quá dài"}
    res = _raw_run(language, {"code": code, "function": function, "tests": [{"args": t["args"]} for t in tests]})
    if res["status"] != "ok":
        return {**res, "passed": 0, "total": len(tests), "cases": []}
    if res.get("compile_error"):
        return {"status": "compile_error", "message": res["compile_error"], "passed": 0, "total": len(tests), "cases": []}
    cases = []
    for t, r in zip(tests, res.get("results", [])):
        ok = bool(r.get("ok")) and same(r.get("got"), t["expected"])
        cases.append({"args": t["args"], "expected": t["expected"], "got": r.get("got"), "error": r.get("error"), "passed": ok})
    passed = sum(c["passed"] for c in cases)
    return {"status": "ok", "passed": passed, "total": len(tests), "cases": cases}


def validate_tests(language: str, reference: str, function: str, tests: list[dict]) -> list[dict]:
    """Test do AI sinh có thể sai đáp án. Chạy LỜI GIẢI MẪU của AI: chỉ giữ test mà lời giải mẫu cho đúng kết quả."""
    res = run_tests(language, reference, function, tests)
    if res["status"] != "ok":
        return []
    return [t for t, c in zip(tests, res["cases"]) if c["passed"]]


def score_from_tests(passed: int, total: int) -> float:
    """Điểm phần chạy test trên thang 1-10."""
    return round(1 + 9 * passed / total, 1) if total else 1.0
