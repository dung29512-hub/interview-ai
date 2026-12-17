"""THỰC NGHIỆM 1 – ĐỘ NHẤT QUÁN VÀ ĐỘ ĐÚNG CỦA KẾT LUẬN

Câu hỏi: cùng một biên bản phỏng vấn, chấm lại nhiều lần thì điểm và kết luận có ổn định không?
         Kết luận có khớp với nhãn do người soạn (buổi mẫu Đạt / Không đạt) không?

Dữ liệu: 3 buổi phỏng vấn mẫu trong knowledge/showcase.json (2 Đạt, 1 Không đạt, nhãn do người soạn).
Cách làm: với mỗi buổi, chạy lại TOÀN BỘ quy trình chấm N lần
          (chấm từng câu -> hội đồng chấm độc lập + tranh luận -> giám khảo độc lập -> phân xử nếu cần).
Đo:      độ lệch chuẩn và biên độ điểm cuối, điểm lần 1, điểm lần 2; tỉ lệ các lần cho cùng kết luận;
         tỉ lệ kết luận khớp nhãn; tỉ lệ phải phân xử; số căn cứ chưa kiểm chứng.

Chạy (trong thư mục backend, cần API key):  python experiments/consistency.py --runs 5
Lưu ý chi phí: mỗi lần chấm một buổi ~ (số câu + 6) lượt gọi LLM."""
import argparse
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import base_state, merge, stats, write_result  # noqa: E402

LEVEL_ID = {"intern": "intern", "fresher": "fresher", "junior": "junior"}


def build_case(g, sample: dict, companies: dict) -> dict:
    comp = companies.get(sample.get("company_id"), {})
    level = LEVEL_ID.get(sample["level"].lower(), "fresher")
    job = next((j for j in comp.get("jobs", []) if j["level"] == level), (comp.get("jobs") or [{}])[0])
    position_id = job.get("position_id", "frontend")
    state = base_state(g, cv="(Không có CV kèm buổi mẫu – chấm theo biên bản)", jd=job.get("jd", ""),
                       position=sample["position"], position_id=position_id, level=level,
                       company_type=comp.get("type", "general"), language=sample.get("language", "vi"))
    pairs, last_q = [], None
    for m in sample["messages"]:
        if m["agent"] == "candidate":
            if last_q:
                pairs.append((last_q, m["content"]))
                last_q = None
        else:
            last_q = m
    return {"id": sample["id"], "expected": sample["verdict"], "state": state, "pairs": pairs}


def grade_once(g, case: dict) -> dict:
    import copy
    state = copy.deepcopy(case["state"])
    for q, a in case["pairs"]:
        q_msg = g.agent_msg(q["agent"], q["content"], "normal", competency=g.AGENT_BY_KEY[q["agent"]]["title"])
        a_msg = {"role": "candidate", "agent": q["agent"], "content": a, "kind": "normal", "ts": g.clock()}
        state["messages"] += [q_msg, a_msg]
        upd = g.evaluate(state)
        merge(state, {"evals": upd.get("evals", [])})  # chỉ lấy kết quả chấm, không chạy luật chuyển lượt
    merge(state, g.council(state))
    merge(state, g.moderation(state))
    r = state["report"]
    return {"overall": r["overall_score"], "verdict": r["verdict"], "first": r["first_marking"]["overall"],
            "second": r["second_marking"]["overall"], "adjudicated": not r["moderation"]["agreed"],
            "answer_scores": [e["score"] for e in state["evals"]],
            "unverified": r.get("evidence_unverified", 0)}


def main(runs: int, only: str = ""):
    import graph as g
    import library
    companies = library.COMPANY_BY_ID
    cases = [build_case(g, s, companies) for s in library.SHOWCASE if not only or s["id"] == only]
    out, rows = {"runs": runs, "cases": []}, []
    for case in cases:
        results = []
        for i in range(runs):
            print(f"[{case['id']}] lần chấm {i + 1}/{runs}…", flush=True)
            results.append(grade_once(g, case))
        verdicts = Counter(x["verdict"] for x in results)
        majority, n_major = verdicts.most_common(1)[0]
        per_answer = [stats([r["answer_scores"][k] for r in results]) for k in range(len(case["pairs"]))]
        summary = {
            "id": case["id"], "expected": case["expected"], "runs": results,
            "overall": stats([x["overall"] for x in results]),
            "first": stats([x["first"] for x in results]),
            "second": stats([x["second"] for x in results]),
            "verdict_agreement": round(n_major / runs, 2), "majority_verdict": majority,
            "match_label_rate": round(sum(x["verdict"] == case["expected"] for x in results) / runs, 2),
            "adjudication_rate": round(sum(x["adjudicated"] for x in results) / runs, 2),
            "answer_score_mean_std": round(sum(p["std"] for p in per_answer) / max(1, len(per_answer)), 2),
            "unverified_evidence": sum(x["unverified"] for x in results),
        }
        out["cases"].append(summary)
        rows.append(summary)

    md = [f"# Thực nghiệm 1 – Độ nhất quán chấm điểm ({runs} lần chấm mỗi buổi)\n",
          "| Buổi mẫu | Nhãn | Điểm cuối TB | Độ lệch chuẩn | Biên độ | Cùng kết luận | Khớp nhãn | Phải phân xử | Độ lệch chuẩn điểm từng câu (TB) |",
          "|---|---|---|---|---|---|---|---|---|"]
    for s in rows:
        o = s["overall"]
        md.append(f"| {s['id']} | {s['expected']} | {o['mean']} | {o['std']} | {o['range']} | "
                  f"{int(s['verdict_agreement'] * 100)}% | {int(s['match_label_rate'] * 100)}% | "
                  f"{int(s['adjudication_rate'] * 100)}% | {s['answer_score_mean_std']} |")
    md += ["", "Cách đọc: độ lệch chuẩn điểm cuối càng nhỏ càng ổn định (mục tiêu < 0.5 trên thang 10); "
               "'Cùng kết luận' là tỉ lệ các lần chấm cho cùng kết luận với đa số; 'Khớp nhãn' so với nhãn người soạn.",
           "Giới hạn: chỉ 3 buổi mẫu; nhãn do một người soạn; LLM có thể thay đổi theo phiên bản model."]
    write_result("consistency", out, "\n".join(md) + "\n")
    print("\n".join(md))
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=5)
    ap.add_argument("--only", default="", help="chỉ chạy một buổi mẫu (id)")
    a = ap.parse_args()
    main(a.runs, a.only)
