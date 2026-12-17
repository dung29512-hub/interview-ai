"""
LỘ TRÌNH CẢI THIỆN NĂNG LỰC (theo dõi tiến bộ qua nhiều buổi) – mọi phép tính bằng CODE, không gọi LLM.

Dữ liệu vào: các buổi ĐÃ CÔNG BỐ kết quả của một ứng viên (cũ -> mới), mỗi buổi kèm báo cáo.
Dữ liệu ra:
  - criteria   : 9 tiêu chí cố định của hội đồng qua từng buổi (ổn định nên so sánh được giữa các buổi).
                 Điểm một tiêu chí trong một buổi = trung bình lần chấm 1 (hội đồng) và lần chấm 2 (giám khảo độc lập).
  - competencies: năng lực cụ thể đã bị hỏi (React Hooks, SQL JOIN...), số lần bị đánh giá yếu, xu hướng.
  - focus      : tối đa 5 năng lực nên luyện tiếp, kèm lý do, điểm hiện tại, ý còn thiếu, câu trả lời gợi ý.
  - readiness  : khoảng cách tới ngưỡng đạt của vị trí/cấp độ gần nhất.

Luật phân loại (nêu rõ để giải thích được):
  - YẾU      : điểm < 6 (dưới mức "khá" của thang điểm)
  - TIẾN BỘ  : tăng ≥ 1 điểm so với lần đo trước
  - GIẢM     : giảm ≥ 1 điểm so với lần đo trước
  - LẶP LẠI  : năng lực bị đánh giá yếu ở ≥ 2 buổi khác nhau -> ưu tiên cao nhất
"""
from __future__ import annotations

from typing import Optional

WEAK_BELOW = 6.0
TREND_STEP = 1.0
MAX_FOCUS = 5


def _mean(xs: list) -> Optional[float]:
    xs = [x for x in xs if x is not None]
    return round(sum(xs) / len(xs), 2) if xs else None


def _key(text: str) -> str:
    return " ".join(str(text or "").lower().split())


def trend(series: list[float]) -> str:
    if len(series) < 2:
        return "new"
    d = series[-1] - series[-2]
    return "up" if d >= TREND_STEP else "down" if d <= -TREND_STEP else "stable"


def _criteria_of(report: dict) -> dict:
    """{(agent, tiêu chí): điểm} = trung bình hai lần chấm."""
    first = {(k, s["name"]): s["score"] for k, r in (report.get("reviews") or {}).items() for s in r.get("scores", [])}
    second = {(k, s["name"]): s["score"]
              for k, rows in ((report.get("second_marking") or {}).get("scores") or {}).items() for s in rows}
    return {key: _mean([first.get(key), second.get(key)]) for key in set(first) | set(second)}


def _evals_for(report: dict, agent: str, competency: str) -> list[dict]:
    return [e for e in report.get("evals", [])
            if e.get("agent") == agent and _key(e.get("competency")) == _key(competency)]


def build(sessions: list[dict]) -> dict:
    """sessions: [{id, created_at, position, position_id, level, company_type, cv_id, overall_score,
                   verdict, report}] theo thứ tự thời gian tăng dần."""
    sessions = [s for s in sessions if s.get("report")]
    criteria: dict = {}
    competencies: dict = {}
    for i, s in enumerate(sessions):
        rep = s["report"]
        for (agent, name), score in _criteria_of(rep).items():
            if score is None:
                continue
            c = criteria.setdefault((agent, name), {"agent": agent, "criterion": name, "points": []})
            c["points"].append({"session": i, "interview_id": s["id"], "date": s.get("created_at"), "score": score})
        for cs in rep.get("competency_scores", []):
            key = (cs["agent"], _key(cs["competency"]))
            c = competencies.setdefault(key, {"agent": cs["agent"], "competency": cs["competency"], "points": []})
            c["points"].append({"session": i, "interview_id": s["id"], "date": s.get("created_at"), "score": cs["score"]})
            c["competency"] = cs["competency"]  # giữ cách viết gần nhất

    def summarize(c: dict) -> dict:
        series = [p["score"] for p in c["points"]]
        weak_sessions = {p["session"] for p in c["points"] if p["score"] < WEAK_BELOW}
        return {**c, "latest": series[-1], "first": series[0], "best": max(series),
                "delta_prev": round(series[-1] - series[-2], 1) if len(series) >= 2 else None,
                "delta_first": round(series[-1] - series[0], 1) if len(series) >= 2 else None,
                "trend": trend(series), "weak": series[-1] < WEAK_BELOW,
                "times_weak": len(weak_sessions), "recurring": len(weak_sessions) >= 2,
                "measured": len(series)}

    crit_list = sorted((summarize(c) for c in criteria.values()), key=lambda x: (x["latest"], x["agent"]))
    comp_list = sorted((summarize(c) for c in competencies.values()), key=lambda x: (not x["recurring"], x["latest"]))

    # ---- Chọn năng lực luyện tiếp (ưu tiên: yếu lặp lại > yếu ở buổi gần nhất > tiêu chí thấp nhất)
    last_idx = len(sessions) - 1
    focus, seen = [], set()

    def add(agent: str, name: str, score: float, reason: str, source: str):
        k = (agent, _key(name))
        if k in seen or len(focus) >= MAX_FOCUS:
            return
        seen.add(k)
        focus.append({"agent": agent, "competency": name, "before": score, "reason": reason, "source": source})

    for c in comp_list:
        if c["recurring"] and c["weak"]:
            add(c["agent"], c["competency"], c["latest"], f"Yếu ở {c['times_weak']} buổi", "competency")
    for c in sorted(comp_list, key=lambda x: x["latest"]):
        if c["weak"] and c["points"][-1]["session"] == last_idx:
            add(c["agent"], c["competency"], c["latest"], "Yếu ở buổi gần nhất", "competency")
    if len(focus) < 3:
        for c in crit_list:
            if c["latest"] < 7:
                add(c["agent"], c["criterion"], c["latest"], "Tiêu chí thấp nhất của hội đồng", "criterion")

    # ---- Gợi ý ôn tập cho từng năng lực: lấy từ chính câu trả lời gần nhất (ý thiếu, lỗi sai, câu trả lời mẫu)
    for f in focus:
        f["notes"] = []
        for s in reversed(sessions):
            evs = _evals_for(s["report"], f["agent"], f["competency"])
            if evs:
                e = min(evs, key=lambda x: x.get("score", 10))
                f["notes"] = [x for x in [e.get("missing_points"), e.get("technical_errors")] if x]
                f["last_question"] = e.get("question", "")
                f["better_answer"] = e.get("better_answer", "")
                f["interview_id"] = s["id"]
                break

    # ---- Mức sẵn sàng: so với ngưỡng đạt của buổi gần nhất
    readiness = None
    if sessions:
        last = sessions[-1]
        pass_score = last["report"].get("pass_score")
        score = last.get("overall_score") if last.get("overall_score") is not None else last["report"].get("overall_score")
        recent = [s.get("overall_score") for s in sessions[-3:] if s.get("overall_score") is not None]
        readiness = {"position": last.get("position"), "position_id": last.get("position_id"),
                     "level": last.get("level"), "company_type": last.get("company_type"), "cv_id": last.get("cv_id"),
                     "latest_score": score, "pass_score": pass_score,
                     "gap": round(pass_score - score, 1) if pass_score is not None and score is not None else None,
                     "recent_avg": _mean(recent), "passes_in_row": _passes_in_row(sessions)}

    return {"sessions": len(sessions), "criteria": crit_list, "competencies": comp_list,
            "focus": focus, "readiness": readiness,
            "rules": {"weak_below": WEAK_BELOW, "trend_step": TREND_STEP, "max_focus": MAX_FOCUS}}


def _passes_in_row(sessions: list[dict]) -> int:
    n = 0
    for s in reversed(sessions):
        if s.get("verdict") != "Đạt":
            break
        n += 1
    return n
