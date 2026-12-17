"""Kiểm thử lộ trình cải thiện năng lực (improvement.py) – không cần API key.
Chạy:  python tests/test_improvement.py   (trong thư mục backend)"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import test_logic as T  # noqa: E402

import improvement  # noqa: E402


def session(i, report, verdict, extra_comp=None):
    rep = dict(report)
    if extra_comp is not None:
        rep["competency_scores"] = extra_comp
    return {"id": f"iv{i}", "created_at": f"2026-12-0{i}T09:00:00", "position": "Frontend", "position_id": "frontend",
            "level": "fresher", "company_type": "product", "cv_id": 1, "overall_score": rep["overall_score"],
            "verdict": verdict, "report": rep}


base = T.run_interview(T.answers, 7)["report"]
s1 = session(1, base, "Không đạt", [{"agent": "tech_lead", "competency": "React Hooks", "score": 4.0},
                                     {"agent": "manager", "competency": "Xử lý deadline", "score": 5.0},
                                     {"agent": "hr", "competency": "Giới thiệu bản thân", "score": 8.0}])
s2 = session(2, base, "Không đạt", [{"agent": "tech_lead", "competency": "react hooks", "score": 5.0},
                                     {"agent": "manager", "competency": "Xử lý deadline", "score": 7.0},
                                     {"agent": "tech_lead", "competency": "REST API", "score": 5.5}])
plan = improvement.build([s1, s2])
comp = {(c["agent"], c["competency"].lower()): c for c in plan["competencies"]}
hooks = comp[("tech_lead", "react hooks")]
assert hooks["measured"] == 2 and hooks["recurring"] and hooks["times_weak"] == 2, "gộp năng lực không phân biệt hoa/thường"
assert hooks["trend"] == "up" and hooks["delta_prev"] == 1.0
assert comp[("manager", "xử lý deadline")]["trend"] == "up" and not comp[("manager", "xử lý deadline")]["weak"]
names = [f["competency"].lower() for f in plan["focus"]]
assert names[0] == "react hooks", "yếu lặp lại phải được ưu tiên đầu tiên"
assert "rest api" in names and "xử lý deadline" not in names
assert len(plan["focus"]) <= improvement.MAX_FOCUS
assert len(plan["criteria"]) == 9 and all(c["measured"] == 2 for c in plan["criteria"])
r = plan["readiness"]
assert r["pass_score"] == 6.5 and r["gap"] == round(6.5 - base["overall_score"], 1) and r["passes_in_row"] == 0
print(f"I1. Theo dõi {len(plan['criteria'])} tiêu chí + {len(plan['competencies'])} năng lực qua 2 buổi; "
      f"luyện tiếp: {[f['competency'] for f in plan['focus']]} OK")

assert improvement.build([])["focus"] == [] and improvement.build([])["readiness"] is None
print("I2. Chưa có buổi nào: không lỗi OK")
print("ALL IMPROVEMENT OK")
