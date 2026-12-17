"""Kiểm thử chạy code ứng viên trong sandbox và chấm bài code bằng test thật (không cần API key).
Mặc định dùng SANDBOX_MODE=local (tiến trình con). Có Docker thì chạy: SANDBOX_MODE=docker python tests/test_sandbox.py
Chạy:  python tests/test_sandbox.py   (trong thư mục backend)"""
import io
import json
import os
import sys
import contextlib

sys.path.insert(0, os.path.dirname(__file__))
with contextlib.redirect_stdout(io.StringIO()):
    import test_logic as T  # noqa: E402

import sandbox as S  # noqa: E402

g = T.g
tests = [{"args": ["abba"], "expected": True}, {"args": ["abc"], "expected": False}, {"args": [""], "expected": True}]

# ---------------------------------------------------------------- 1. Sandbox
assert S.run_tests("python", "def is_pal(s):\n    return s == s[::-1]", "is_pal", tests)["passed"] == 3
assert S.run_tests("javascript", "function is_pal(s){ return s === [...s].reverse().join('') }", "is_pal", tests)["passed"] == 3
loop = S.run_tests("python", "def is_pal(s):\n    while True: pass", "is_pal", tests[:1])
assert loop["passed"] == 0 and "thời gian" in (loop["cases"][0]["error"] or loop.get("message", "")), loop
assert S.run_tests("python", "def is_pal(s) return 1", "is_pal", tests)["status"] == "compile_error"
assert S.run_tests("python", "def other(s): return 1", "is_pal", tests)["status"] == "compile_error"
js_loop = S.run_tests("javascript", "function is_pal(s){ while(true){} }", "is_pal", tests[:1])
assert js_loop["passed"] == 0
assert "require" in S.run_tests("javascript", "require('fs'); function is_pal(){}", "is_pal", tests)["message"], "JS không được dùng require"
assert S.same([1, 2.0000001], [1, 2]) and not S.same(True, 1) and not S.same([1, 2], [2, 1])
bad = [{"args": ["abba"], "expected": True}, {"args": ["ab"], "expected": True}]
assert S.validate_tests("python", "def is_pal(s):\n    return s == s[::-1]", "is_pal", bad) == bad[:1]
assert S.score_from_tests(4, 4) == 10 and S.score_from_tests(0, 4) == 1
print(f"S1. Sandbox ({S.mode()}): Python/JS chạy đúng, chặn vòng lặp vô hạn, báo lỗi cú pháp, chặn require, "
      "loại test sai đáp án bằng lời giải mẫu OK")


# ---------------------------------------------------------------- 2. Buổi phỏng vấn có bài code
def run_with_code(code_answer: str):
    state = {"cv": "cv", "cv_profile": "", "jd": "jd", "position": "Backend", "position_id": "backend",
             "level": "fresher", "company_type": "product", "company_name": "", "company_notes": "", "language": "vi",
             "coding": True, "messages": [], "evals": [], "phase": "opening", "stage": 0, "q_count": 0,
             "started_at": 0, "agent_started_at": 0, "pending_followup": False, "followup_focus": "",
             "panel": None, "report": None, "rules": g.freeze_rules("fresher", "product")}
    fake = {"t": 1_000_000.0}
    g.clock = lambda: fake["t"]

    def merge(upd):
        for k, v in upd.items():
            state[k] = state[k] + v if k in ("messages", "evals") else v
    merge(g.opening(state))
    for _ in range(60):
        fake["t"] += 60
        q = state["messages"][-1]
        ans = code_answer if q.get("kind") == "coding" else T.long_ans
        merge({"messages": [{"role": "candidate", "agent": q["agent"], "content": ans, "kind": q.get("kind"), "ts": fake["t"]}]})
        merge(g.evaluate(state))
        if g.route_after_evaluate(state) == "closing":
            break
        merge(g.ask(state))
    return state


good = run_with_code("```python\ndef is_pal(s):\n    return s == s[::-1]\n```\nĐộ phức tạp O(n) thời gian, O(n) bộ nhớ.")
q = [m for m in good["messages"] if m.get("kind") == "coding" and m["role"] == "agent"][0]
pub = q["code_task"]
assert pub["auto_test"] and pub["function"] == "is_pal" and len(pub["examples"]) == 2
assert pub["hidden_tests"] == 2, "4 test hợp lệ (test sai đáp án và test hỏng bị loại): 2 ví dụ + 2 ẩn"
assert "reference" not in json.dumps(q, ensure_ascii=False) and "return s == s[::-1]" not in json.dumps(q, ensure_ascii=False), \
    "lời giải mẫu không được gửi về trình duyệt"
ev = [e for e in good["evals"] if e["kind"] == "coding"][0]
ex = ev["execution"]
assert ex["passed"] == ex["total"] == 4 and ex["test_score"] == 10
assert ev["score"] == g.clamp(0.6 * 10 + 0.4 * ex["ai_score"])
wrong = run_with_code("```python\ndef is_pal(s):\n    return True\n```")
ex2 = [e for e in wrong["evals"] if e["kind"] == "coding"][0]["execution"]
assert ex2["passed"] == 3 and ex2["total"] == 4
broken = run_with_code("tôi không biết viết")
ev3 = [e for e in broken["evals"] if e["kind"] == "coding"][0]
assert ev3["execution"]["status"] == "compile_error" and ev3["score"] <= g.clamp(0.6 * 1 + 0.4 * 10)
print(f"S2. Bài code: đúng → {ex['passed']}/{ex['total']} test, điểm {ev['score']}; sai → {ex2['passed']}/{ex2['total']}; "
      f"không phải code → lỗi biên dịch, điểm {ev3['score']}; test ẩn và lời giải mẫu không lộ OK")
print(f"   Luật điểm: {ex['rule']}")
print("ALL SANDBOX OK")
