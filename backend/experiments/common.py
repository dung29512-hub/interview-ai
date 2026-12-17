"""Hàm dùng chung cho các script thực nghiệm (cần API key thật trong backend/.env).

Các script gọi TRỰC TIẾP các node của hội đồng (graph.ask / evaluate / council / moderation...),
không qua web, để đo đúng logic đang chạy trong hệ thống."""
import json
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
RESULTS = Path(__file__).resolve().parent / "results"


def load_knowledge(name: str):
    return json.loads((ROOT / "knowledge" / name).read_text(encoding="utf-8"))


def stats(xs: list) -> dict:
    xs = [x for x in xs if x is not None]
    if not xs:
        return {"n": 0}
    return {"n": len(xs), "mean": round(statistics.mean(xs), 2),
            "std": round(statistics.pstdev(xs), 2) if len(xs) > 1 else 0.0,
            "min": min(xs), "max": max(xs), "range": round(max(xs) - min(xs), 2)}


def base_state(g, *, cv: str, jd: str, position: str, position_id: str, level: str, company_type: str,
               language: str = "vi", coding: bool = False, cv_profile: str = "") -> dict:
    now = g.clock()
    return {"cv": cv, "cv_profile": cv_profile, "jd": jd, "position": position, "position_id": position_id,
            "level": level, "company_type": company_type, "language": language, "coding": coding,
            "company_name": "", "company_notes": "", "messages": [], "evals": [], "phase": "opening",
            "stage": 0, "q_count": 0, "started_at": now, "agent_started_at": now, "pending_followup": False,
            "followup_focus": "", "panel": None, "report": None,
            "rules": g.freeze_rules(level, company_type), "focus": []}


def merge(state: dict, upd: dict):
    for k, v in (upd or {}).items():
        state[k] = state[k] + v if k in ("messages", "evals") else v


def candidate_msg(g, question_msg: dict, text: str) -> dict:
    """Giống node listen nhưng không dùng interrupt (chạy ngoài LangGraph)."""
    return {"role": "candidate", "agent": question_msg["agent"], "content": text,
            "kind": question_msg.get("kind", "normal"), "ts": g.clock()}


def run_full_interview(g, state: dict, answer_fn, seconds_per_turn: float = 60, max_turns: int = 60) -> dict:
    """Chạy trọn một buổi bằng các node của hội đồng. answer_fn(câu hỏi, state) -> câu trả lời."""
    fake = {"t": g.clock()}
    real_clock = g.clock
    g.clock = lambda: fake["t"]  # thời gian giả lập: mỗi lượt hỏi-đáp ~ seconds_per_turn
    try:
        merge(state, g.opening(state))
        for _ in range(max_turns):
            fake["t"] += seconds_per_turn
            q = state["messages"][-1]
            merge(state, {"messages": [candidate_msg(g, q, answer_fn(q, state))]})
            merge(state, g.evaluate(state))
            if g.route_after_evaluate(state) == "closing":
                break
            merge(state, g.ask(state))
        merge(state, g.closing(state))
        merge(state, g.council(state))
        merge(state, g.moderation(state))
    finally:
        g.clock = real_clock
    return state


def write_result(name: str, data: dict, markdown: str):
    RESULTS.mkdir(exist_ok=True)
    (RESULTS / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    (RESULTS / f"{name}.md").write_text(markdown, encoding="utf-8")
    print(f"\nĐã lưu: experiments/results/{name}.md và .json")
