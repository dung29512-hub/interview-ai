"""THỰC NGHIỆM 2 – MỘT AGENT hay BA AGENT (hội đồng đa tác tử)?

Câu hỏi: hội đồng 3 agent chuyên trách có hỏi tốt hơn một agent "làm tất cả" không?
Cách làm (cùng CV, cùng JD, cùng ứng viên mô phỏng, cùng số câu hỏi):
  - MULTI : chạy đúng hệ thống (HR -> Tech Lead -> Manager, Moderator bằng LangGraph, hỏi sâu, thích ứng).
  - SINGLE: một LLM đóng vai "người phỏng vấn duy nhất", được giao đủ 9 tiêu chí, hỏi lần lượt đúng số câu như MULTI.
  - Ứng viên mô phỏng: một LLM trả lời dựa trên CV (mức trung bình, có chỗ chưa chắc), dùng chung cho cả hai.
Đo (cùng một bộ đo cho cả hai):
  - Độ phủ tiêu chí: số tiêu chí (trên 9) có ít nhất một câu hỏi, do một LLM phân loại độc lập gán nhãn.
  - Bám CV: % câu hỏi nhắc tới kỹ năng / dự án có trong CV (tính bằng code, so từ khoá).
  - Trùng lặp: % cặp câu hỏi giống nhau (Jaccard từ ≥ 0.5, tính bằng code).
  - Câu hỏi sâu: số câu hỏi bám vào chính câu trả lời trước (chỉ MULTI có luật này).

Chạy (trong thư mục backend, cần API key):  python experiments/single_vs_multi.py --cvs 4
Chi phí: mỗi CV ~ 60-80 lượt gọi LLM."""
import argparse
import itertools
import re
import sys
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import base_state, run_full_interview, stats, write_result  # noqa: E402


class SimAnswer(BaseModel):
    answer: str = Field(description="Câu trả lời của ứng viên, 2-5 câu")


class SingleAsk(BaseModel):
    question: str = Field(description="Đúng một câu hỏi phỏng vấn tiếp theo")


def classifier_schema(labels: list[str]):
    class QLabel(BaseModel):
        criterion: Literal[tuple(labels)]  # type: ignore[valid-type]
    return QLabel


def words(text: str) -> set:
    return {w for w in re.findall(r"\w+", text.lower()) if len(w) > 2}


def jaccard(a: str, b: str) -> float:
    x, y = words(a), words(b)
    return len(x & y) / len(x | y) if x | y else 0.0


def cv_terms(cv_text: str, analysis: dict | None) -> set:
    terms = set()
    for s in (analysis or {}).get("skills", []):
        terms.add(s["name"].lower())
    for p in (analysis or {}).get("projects", []):
        terms |= {w for w in words(p) if len(w) > 4}
    if not terms:  # không phân tích được CV: lấy các từ viết hoa / có chữ số trong CV
        terms = {w.lower() for w in re.findall(r"\b[A-Z][A-Za-z0-9.+#]+\b", cv_text)}
    return terms


def make_candidate(g, cv: str):
    def answer(q_msg: dict, state: dict) -> str:
        if q_msg.get("kind") == "greeting":
            return "Em chào anh chị ạ, em nghe rõ ạ."
        out = g.invoke_structured(SimAnswer, [
            ("system", "Bạn đóng vai ỨNG VIÊN sinh viên CNTT năng lực TRUNG BÌNH đang phỏng vấn. Trả lời dựa trên CV, "
                       "thật thà: phần nào trong CV có dự án thì trả lời khá, phần không chắc thì trả lời chung chung hoặc nói chưa rõ. "
                       "Không bịa kinh nghiệm ngoài CV. Trả lời tiếng Việt, 2-5 câu."),
            ("human", f"CV:\n{cv[:3000]}\n\nCâu hỏi: {q_msg['content']}"),
        ], model=g.ask_llm)
        return out.answer
    return answer


def run_single(g, cv: str, jd: str, position: str, n_questions: int, answer_fn) -> list[str]:
    criteria = "; ".join(f"{a['title']}: {', '.join(a['criteria'])}" for a in g.AGENTS)
    transcript, questions = [], []
    for i in range(n_questions):
        q = g.invoke_structured(SingleAsk, [
            ("system", f"Bạn là NGƯỜI PHỎNG VẤN DUY NHẤT cho vị trí {position}, phải tự đánh giá đủ 9 tiêu chí: {criteria}. "
                       "Mỗi lượt hỏi đúng một câu, bám CV và JD, không lặp chủ đề."),
            ("human", f"CV:\n{cv[:4000]}\n\nJD:\n{jd[:2000]}\n\nDiễn biến:\n" + ("\n".join(transcript) or "(chưa có)")
                      + f"\n\nĐây là câu hỏi thứ {i + 1}/{n_questions}."),
        ], model=g.ask_llm).question
        a = answer_fn({"agent": "hr", "content": q, "kind": "normal"}, {})
        transcript += [f"Người phỏng vấn: {q}", f"Ứng viên: {a}"]
        questions.append(q)
    return questions


def metrics(g, questions: list[str], terms: set, labeler) -> dict:
    labels = [labeler(q) for q in questions]
    covered = {x for x in labels if x != "Khác"}
    grounded = sum(any(t in q.lower() for t in terms) for q in questions)
    pairs = list(itertools.combinations(questions, 2))
    dup = sum(jaccard(a, b) >= 0.5 for a, b in pairs)
    return {"n": len(questions), "coverage": len(covered), "coverage_pct": round(100 * len(covered) / 9),
            "grounded_pct": round(100 * grounded / max(1, len(questions))),
            "duplicate_pairs": dup, "labels": labels}


def main(n_cvs: int):
    import cv_analysis
    import graph as g
    import library
    all_criteria = [c for a in g.AGENTS for c in a["criteria"]]
    QLabel = classifier_schema(all_criteria + ["Khác"])

    def labeler(q: str) -> str:
        return g.invoke_structured(QLabel, [
            ("system", "Phân loại câu hỏi phỏng vấn vào ĐÚNG MỘT tiêu chí mà nó kiểm tra chủ yếu (hoặc 'Khác')."),
            ("human", f"Các tiêu chí: {', '.join(all_criteria)}\nCâu hỏi: {q}"),
        ]).criterion

    rows = []
    for sample in library.SAMPLE_CVS[:n_cvs]:
        pos = g.POSITION_BY_ID.get(sample.get("position_id")) or next(iter(g.POSITION_BY_ID.values()))
        cv = sample["text"]
        try:
            analysis = cv_analysis.analyze_cv(cv)
        except Exception as e:  # noqa: BLE001
            print("[CV]", e)
            analysis = None
        terms = cv_terms(cv, analysis)
        answer_fn = make_candidate(g, cv)
        print(f"\n[{sample['id']}] MULTI-AGENT…", flush=True)
        state = base_state(g, cv=cv, jd=pos["jd"], position=pos["name"], position_id=pos["id"], level="fresher",
                           company_type="general", cv_profile=cv_analysis.profile_text(analysis))
        state = run_full_interview(g, state, answer_fn)
        multi_q = [m["content"] for m in state["messages"]
                   if m["role"] == "agent" and m.get("kind") in ("normal", "coding", "language_check", "intro")]
        followups = sum(1 for m in state["messages"] if m["role"] == "agent" and m.get("followup"))
        print(f"[{sample['id']}] SINGLE-AGENT ({len(multi_q)} câu)…", flush=True)
        single_q = run_single(g, cv, pos["jd"], pos["name"], len(multi_q), answer_fn)  # cùng tổng số lượt hỏi
        m1, m2 = metrics(g, multi_q, terms, labeler), metrics(g, single_q, terms, labeler)
        m1["followups"], m2["followups"] = followups, 0
        rows.append({"cv": sample["id"], "multi": m1, "single": m2,
                     "multi_questions": multi_q, "single_questions": single_q})

    def avg(key, side):
        return stats([r[side][key] for r in rows]).get("mean")

    md = [f"# Thực nghiệm 2 – 1 agent và hội đồng 3 agent ({len(rows)} CV mẫu)\n",
          "| Chỉ số (trung bình) | 1 agent | 3 agent |", "|---|---|---|",
          f"| Số câu hỏi | {avg('n', 'single')} | {avg('n', 'multi')} |",
          f"| Phủ tiêu chí (trên 9) | {avg('coverage', 'single')} | {avg('coverage', 'multi')} |",
          f"| Câu hỏi bám CV (%) | {avg('grounded_pct', 'single')} | {avg('grounded_pct', 'multi')} |",
          f"| Cặp câu hỏi trùng lặp | {avg('duplicate_pairs', 'single')} | {avg('duplicate_pairs', 'multi')} |",
          f"| Câu hỏi sâu bám câu trả lời | 0 | {avg('followups', 'multi')} |", "",
          "Hai bên dùng cùng CV, cùng JD, cùng ứng viên mô phỏng và cùng tổng số lượt hỏi (tính cả câu hỏi sâu của hội đồng). "
          "Nhãn tiêu chí do một LLM phân loại độc lập gán cho cả hai bên.",
          "Giới hạn: ứng viên là LLM mô phỏng; số CV ít; phân loại tiêu chí bằng LLM có thể sai, nên kiểm tra tay một phần nhãn."]
    write_result("single_vs_multi", {"rows": rows}, "\n".join(md) + "\n")
    print("\n".join(md))
    return rows


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--cvs", type=int, default=4)
    main(ap.parse_args().cvs)
