"""Kiểm thử logic hội đồng với LLM giả (không cần API key, không cần langgraph).
Kiểm tra: luật hỏi sâu, luồng câu hỏi, bỏ qua câu, bài code, phỏng vấn thích ứng,
công thức điểm, chấm lần 2 + trọng tài, kho tri thức.
Chạy:  python tests/test_logic.py   (trong thư mục backend)
Lưu ý: file này thay langgraph bằng bản giả nên chỉ chạy riêng, không import chung với app."""
import os
import sys
import types

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ["USE_CHROMA"] = "0"
os.environ.setdefault("SANDBOX_MODE", "local")  # chạy code bằng tiến trình con khi kiểm thử (không cần Docker)

# ---------------------------------------------------------------- langgraph giả
for name in ["langgraph", "langgraph.checkpoint", "langgraph.checkpoint.memory", "langgraph.graph", "langgraph.types"]:
    sys.modules[name] = types.ModuleType(name)


class _G:
    def __init__(self, *a): pass
    def add_node(self, *a): pass
    def add_edge(self, *a): pass
    def add_conditional_edges(self, *a): pass
    def compile(self, **k): return self


sys.modules["langgraph.checkpoint.memory"].MemorySaver = lambda: None
sys.modules["langgraph.graph"].StateGraph = _G
sys.modules["langgraph.graph"].START, sys.modules["langgraph.graph"].END = "S", "E"
sys.modules["langgraph.types"].interrupt = lambda p: None
sys.modules["langgraph.types"].Command = object

# ---------------------------------------------------------------- LLM giả
SECOND_EXAMINER_SCORE = {"value": 6}
llm_mod = types.ModuleType("llm")
sys.modules["llm"] = llm_mod


QN = {"n": 0}
QUESTIONS = [  # câu hỏi giả khác nhau để không bị bộ lọc coi là trùng
    "Em mô tả dự án gần nhất mà em phụ trách phần giao diện?", "Khi gặp lỗi khó tìm, em thường làm những bước nào?",
    "Vì sao em chọn React thay vì một framework khác?", "Em xử lý xung đột với đồng đội trong nhóm thế nào?",
    "Nếu deadline bị rút ngắn một nửa, em ưu tiên việc gì?", "Em kiểm thử chức năng giỏ hàng ra sao?",
    "Điều gì khiến em muốn ứng tuyển vị trí này?", "Em học một công nghệ mới trong bao lâu và bằng cách nào?",
    "Khi khách hàng đổi yêu cầu liên tục, em phản hồi ra sao?", "Hiệu năng trang chậm thì em đo đạc và tối ưu thế nào?",
    "Em đã từng nhận góp ý tiêu cực về sản phẩm chưa, kể lại xem?", "Cơ sở dữ liệu trong dự án được thiết kế như thế nào?",
    "Em chia nhỏ một tính năng lớn thành công việc cụ thể ra sao?", "Em bảo mật trang đăng nhập bằng những cách nào?",
    "Kể về lần em phải học nhanh để kịp tiến độ dự án?", "Em đánh giá rủi ro trước khi phát hành phiên bản mới thế nào?",
]


class FakeStructured:
    def __init__(self, schema): self.schema = schema

    def invoke(self, msgs):
        n, system, human = self.schema.__name__, msgs[0][1], msgs[-1][1]
        if n == "CodingTask":  # test thứ 3 cố tình sai đáp án -> phải bị loại khi kiểm chứng bằng lời giải mẫu
            return self.schema(topic="Xử lý chuỗi", problem="Viết hàm kiểm tra chuỗi đối xứng.", language="python",
                               function_name="is_pal", signature="def is_pal(s):",
                               tests=[{"args_json": '["abba"]', "expected_json": "true"},
                                      {"args_json": '["abc"]', "expected_json": "false"},
                                      {"args_json": '["ab"]', "expected_json": "true"},
                                      {"args_json": '[""]', "expected_json": "true"},
                                      {"args_json": '["racecar"]', "expected_json": "true"},
                                      {"args_json": 'không phải json', "expected_json": "1"}],
                               reference_solution="def is_pal(s):\n    return s == s[::-1]\n")
        if n == "AskOut":
            if "BÀI TẬP LẬP TRÌNH" in human:
                return self.schema(qtype="", topic="Bài code", question="Viết hàm đảo ngược chuỗi.")
            if "KIỂM TRA TIẾNG ANH" in human:
                return self.schema(qtype="", topic="English", question="Could you describe your latest project?")
            import agents, re
            menu = [t for t in agents.QUESTION_TYPES["hr"] + agents.QUESTION_TYPES["tech_lead"] + agents.QUESTION_TYPES["manager"] if f"- {t}" in human]
            used = re.search(r"Loại bạn đã dùng: (.*)", human)
            unused = [t for t in menu if not used or t not in used.group(1)]
            if "HỎI SÂU cho câu" in human:
                q = "[HỎI SÂU] Em giải thích thêm về ý vừa nêu được không?"
            else:
                QN["n"] += 1
                q = QUESTIONS[QN["n"] % len(QUESTIONS)]
            return self.schema(qtype=(unused or menu or [""])[0], topic="Chủ đề", question=q)
        if n == "QuestionReview":
            return self.schema(relevant=True, in_scope=True, professional=True, single_question=True, reason="")
        if n == "AnswerEval":
            ans = human.split("<tra_loi_ung_vien>")[1].split("</tra_loi_ung_vien>")[0]
            score = 3 if "không biết" in ans else (5 if len(ans.split()) < 25 else 8)
            en = sum(w in ans.lower().split() for w in ("i", "the", "my", "is", "and", "we")) >= 2
            return self.schema(relevant=True, gave_up="không biết" in ans, score=score, evidence=ans[:30],
                               key_points_hit=[], missing_points="thiếu ví dụ", technical_errors="",
                               understanding="Hiểu bản chất", need_followup=score < 8,
                               followup_focus="ví dụ cụ thể", better_answer="...", why_better="...",
                               answer_language="en" if en else "vi")
        if n == "AgentReview":
            vote = "Không đạt" if "Tech Lead" in system else "Đạt"
            return self.schema(scores=[{"name": "x", "score": 7, "reason": "r"}] * 3, comment="ok", vote=vote)
        if n == "Deliberation":
            return self.schema(statement="giữ", final_vote="Không đạt" if "Tech Lead" in system else "Đạt")
        if n == "ExaminerOut":
            import agents
            return self.schema(scores=[{"criterion": c, "score": SECOND_EXAMINER_SCORE["value"], "reason": "r"}
                                       for _, c in agents.ALL_CRITERIA], comment="độc lập")
        if n == "Adjudication":
            return self.schema(final_score=99, knockout_confirmed=False, decision="Đạt", reasoning="phân xử")
        if n == "ClosingOut":
            return self.schema(speech="Cảm ơn em. Kết quả sẽ được gửi qua email.")
        if n == "FinalReport":
            return self.schema(discussion="d", strengths=["a"], weaknesses=["b"], advice=["c"])


class FakeLLM:
    def with_structured_output(self, schema): return FakeStructured(schema)


llm_mod.make_llm = lambda t: FakeLLM()
llm_mod.as_text = lambda c: c

import graph as g  # noqa: E402
import rag  # noqa: E402

# ---------------------------------------------------------------- 1. Luật hỏi sâu
tl, hr = g.AGENT_BY_KEY["tech_lead"], g.AGENT_BY_KEY["hr"]
base = dict(gave_up=False, relevant=True, need_followup=False, score=8)
cases = [
    (tl, {**base, "score": 5}, 30, False, True),
    (hr, {**base, "score": 5}, 30, False, False),
    (hr, {**base}, 5, False, True),
    (hr, {**base, "score": 3, "need_followup": True}, 30, False, True),
    (tl, {**base, "score": 5}, 30, True, False),
    (tl, {**base, "gave_up": True, "score": 2}, 30, False, False),
    (tl, {**base, "score": 7, "need_followup": True}, 30, False, True),
    (hr, {**base, "score": 7, "need_followup": True}, 30, False, False),
]
for agent, ev, wc, wf, expect in cases:
    got, why = g.decide_followup(agent, ev, wc, wf)
    assert got == expect, (agent["key"], ev, wc, wf, got, why)
print("1. Luật hỏi sâu:", len(cases), "trường hợp OK")

# ---------------------------------------------------------------- 2. Kho tri thức
assert len(rag.ITEMS) >= 80
r = rag.retrieve("tech_lead", "React", "tester", "intern", k=10)
assert all(set(i["positions"]) & {"*", "tester"} for i in r), "lọc vị trí sai"
assert all(rag.LEVELS[i["level"]]["rank"] <= 2 for i in r), "lọc cấp độ sai"
assert all(i.get("key_points") for i in rag.ITEMS), "thiếu ý chính đáp án"
print("2. Kho tri thức:", len(rag.ITEMS), "mục, lọc vị trí/cấp độ OK")


# ---------------------------------------------------------------- 3. Mô phỏng cả buổi
def run_interview(answers, second_score, seconds_per_turn=60, company_type="product", jd="jd", language="vi", extra=None):
    SECOND_EXAMINER_SCORE["value"] = second_score
    it = iter(answers)
    fake = {"t": 1_000_000.0}

    def clock():
        return fake["t"]
    g.clock = clock

    def listen_and_tick(state):
        fake["t"] += seconds_per_turn          # mỗi lượt hỏi-đáp mất ~1 phút
        g.interrupt = lambda p: next(it)
        return g.listen(state)

    state = {"cv": "cv", "cv_profile": "", "jd": jd, "position": "Frontend", "position_id": "frontend",
             "level": "fresher", "company_type": company_type, "company_name": "", "company_notes": "", "language": language, "coding": True,
             "messages": [], "evals": [], "phase": "opening", "stage": 0, "q_count": 0,
             "started_at": fake["t"], "agent_started_at": fake["t"], "pending_followup": False,
             "followup_focus": "", "panel": None, "report": None, **(extra or {})}

    def merge(upd):
        for k, v in upd.items():
            state[k] = state[k] + v if k in ("messages", "evals") else v
    merge(g.opening(state))
    for _ in range(60):
        merge(listen_and_tick(state)); merge(g.evaluate(state))
        if g.route_after_evaluate(state) == "closing":
            break
        merge(g.ask(state))
    merge(g.closing(state))
    merge(g.council(state)); merge(g.moderation(state))
    return state


long_ans = ("Em dùng Context API để quản lý giỏ hàng và tách component để tránh render lại không cần thiết, "
            "có đo bằng React DevTools trước khi tối ưu và viết test cho phần tính tổng tiền.")
answers = ["Em chào hội đồng ạ", long_ans, "ngắn quá", long_ans, "[BỎ QUA] Ứng viên xin bỏ qua câu này."] + [long_ans] * 40

s = run_interview(answers, second_score=7)
msgs = s["messages"]
qs = [m for m in msgs if m["role"] == "agent"]
kinds = [m["kind"] for m in qs]
assert kinds[:4] == ["greeting"] * 4 and [m["agent"] for m in qs[:3]] == ["hr", "tech_lead", "manager"], "mở đầu sai"
assert kinds[4] == "intro" and qs[4]["agent"] == "hr", "phải mời giới thiệu bản thân sau lời chào"
assert kinds[-2:] == ["reverse_qa", "closing"] and qs[-1]["agent"] == "hr", "phải hỏi ngược rồi HR kết thúc"
graded = [e["kind"] for e in s["evals"]]
assert "greeting" not in graded and "reverse_qa" not in graded, "lời chào / hỏi ngược không được chấm"
order = [m["agent"] for m in qs if m["kind"] not in ("greeting", "reverse_qa", "closing")]
assert order == sorted(order, key=["hr", "tech_lead", "manager"].index), "thứ tự HR -> Tech Lead -> Manager"
counts = {k: sum(1 for m in qs if m["agent"] == k and not m["followup"] and m["kind"] in ("normal", "coding", "intro"))
          for k in ["hr", "tech_lead", "manager"]}
assert all(g.MIN_Q_PER_AGENT <= v <= g.MAX_Q_PER_AGENT for v in counts.values()), counts
for a, b in zip(qs, qs[1:]):
    assert not (a["followup"] and b["followup"]), "2 câu hỏi sâu liên tiếp"
assert sum(m["kind"] == "coding" for m in qs) == 1
skip = [e for e in s["evals"] if e["skipped"]][0]
assert skip["score"] == 1 and not skip["triggered_followup"]
minutes = round(g.active_seconds(msgs, g.clock()) / 60)
print(f"3. Nhịp buổi: chào ({kinds.count('greeting')} lời) → giới thiệu → {sum(counts.values())} câu chính {counts} "
      f"+ {sum(m['followup'] for m in qs)} hỏi sâu → hỏi ngược → kết thúc; ~{minutes} phút mô phỏng OK")

fast = run_interview(answers, second_score=7, seconds_per_turn=10)  # trả lời rất nhanh -> hỏi nhiều hơn
slow = run_interview(answers, second_score=7, seconds_per_turn=240)  # trả lời rất dài -> hỏi ít hơn
n_main = lambda st: sum(1 for m in st["messages"] if m["role"] == "agent" and not m["followup"] and m["kind"] in ("normal", "coding", "intro"))
assert n_main(fast) > n_main(slow), (n_main(fast), n_main(slow))
print(f"   Co giãn theo thời gian: trả lời nhanh {n_main(fast)} câu chính, trả lời chậm {n_main(slow)} câu chính OK")

r = s["report"]
w = g.weights_for(s)
assert abs(sum(w.values()) - 1) < 1e-9 and w["tech_lead"] > w["hr"], "trọng số công ty product sai"
p1 = s["panel"]
exp = round(sum(v["final"] * w[k] for k, v in p1["agent_scores"].items()), 1)
assert exp == p1["overall"], "công thức điểm lần 1 sai"
assert len(p1["deliberation"]) == 3, "phải tranh luận khi bất đồng"
print(f"4. Chấm lần 1: {p1['overall']} ({p1['verdict']}), tranh luận 3 lượt, công thức OK")

m = r["moderation"]
print(f"5a. Lần 2 = {r['second_marking']['overall']} → {m['method']} → {r['verdict']} {r['overall_score']}")
if m["agreed"]:
    assert r["overall_score"] == round((p1["overall"] + r["second_marking"]["overall"]) / 2, 1)

s2 = run_interview(answers, second_score=3)  # giám khảo 2 chấm rất thấp -> phải phân xử
m2 = s2["report"]["moderation"]
assert not m2["agreed"] and m2["adjudication"], "lệch lớn phải có trọng tài"
lo = min(s2["panel"]["overall"], s2["report"]["second_marking"]["overall"])
hi = max(s2["panel"]["overall"], s2["report"]["second_marking"]["overall"])
assert lo <= s2["report"]["overall_score"] <= hi, "điểm trọng tài phải nằm giữa 2 lần chấm"
assert s2["report"]["second_marking"]["knockouts"], "điểm 3 phải bị tính điểm liệt ở lần 2"
print(f"5b. Lệch lớn: lần 1 {s2['panel']['overall']}, lần 2 {s2['report']['second_marking']['overall']} → trọng tài, điểm cuối {s2['report']['overall_score']} trong [{lo}, {hi}] OK")
assert s["report"]["competency_scores"], "thiếu phân tích năng lực"

# ---------------------------------------------------------------- 6. Đa dạng câu hỏi + ngoại ngữ
assert not any(m["kind"] == "language_check" for m in qs), "công ty product, JD không nhắc tiếng Anh: không kiểm tra"
for k in ["hr", "tech_lead", "manager"]:
    types_ = [m.get("qtype") for m in qs if m["agent"] == k and m.get("qtype") and m["kind"] == "normal"]
    assert len(types_) == len(set(types_)), f"{k} lặp loại câu hỏi: {types_}"
en_ans = "I built an online shop with React and my role is the frontend and we used Git."
import agents
assert agents.language_for("foreign") == "en" and agents.language_for("startup") == "vi"
s3 = run_interview(["Em chào hội đồng ạ", long_ans, long_ans, long_ans] + [long_ans] * 40, 7, company_type="outsource")
lc = [e for e in s3["evals"] if e["kind"] == "language_check"]
assert len(lc) == 1 and lc[0]["agent"] == "hr" and lc[0]["expected_language"] == "en"
assert lc[0]["language_mismatch"] and lc[0]["score"] <= 3, "trả lời tiếng Việt cho câu tiếng Anh: tối đa 3"
s4 = run_interview(["Em chào hội đồng ạ", long_ans, en_ans] + [long_ans] * 40, 7, jd="Yêu cầu TOEIC 600")
lc4 = [e for e in s4["evals"] if e["kind"] == "language_check"]
assert len(lc4) == 1 and not lc4[0]["language_mismatch"], "JD có TOEIC -> có câu tiếng Anh, trả lời đúng tiếng Anh"
print(f"6. Loại câu hỏi không lặp; kiểm tra tiếng Anh: công ty outsource/JD có TOEIC → 1 câu, trả lời sai ngôn ngữ → {lc[0]['score']} điểm OK")
s5 = run_interview(["Hello everyone", en_ans] + [en_ans] * 40, 7, company_type="foreign", language="en")
rp = s5["report"]
assert rp["language"] == "en" and rp["company_type"] == "Foreign company"
assert all(not any(ch in r["rule"] for ch in "ĐđếệờởạọỉẩẫăơưĐ") for r in rp["rules"]), "luật xét phải bằng tiếng Anh"
assert not any(e["kind"] == "language_check" for e in s5["evals"]), "buổi tiếng Anh không cần câu kiểm tra riêng"
import mailer
subj, body = mailer.render("Le Dung", "Frontend", rp, "x")
assert subj.startswith("[Interview Lab] Interview result") and "Dear Le Dung" in body
print("7. Công ty nước ngoài: báo cáo, luật xét và email bằng tiếng Anh OK")
import library
assert library.validate() == [], library.validate()
assert all(len(c["jobs"]) >= 1 for c in library.COMPANIES)
assert {c["region"] for c in library.COMPANIES} == {"vn", "foreign"}
notes = library.company_notes(library.COMPANY_BY_ID["hai-dang-software"])
st = {"language": "vi", "company_type": "outsource", "jd": "", "company_notes": notes, "cv_profile": "", "cv": ""}
assert g.needs_language_check(st), "công ty outsource trong thư viện phải có câu tiếng Anh"
print(f"8. Thư viện: {len(library.COMPANIES)} công ty, {len(library.SAMPLE_CVS)} CV mẫu, {len(library.SHOWCASE)} buổi mẫu, dữ liệu khớp danh mục OK")
if __name__ == "__main__":
    print("ALL OK")
