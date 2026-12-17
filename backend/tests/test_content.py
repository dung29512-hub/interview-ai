"""Kiểm thử nội dung động (trang Quản trị): lưu, kiểm tra hợp lệ, áp dụng ngay, hoàn tác khi lỗi, khôi phục mặc định.
Chạy: python tests/test_content.py (trong thư mục backend). Không cần API key.
Có SQLAlchemy -> dùng SQLite trong bộ nhớ; không có -> dùng CSDL giả lập trong bộ nhớ."""
import copy
import datetime as dt
import os
import sys
import types

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["USE_CHROMA"] = "0"

# graph.py cần langgraph + llm: thay bằng bản giả như test_logic.py
for name in ["langgraph", "langgraph.checkpoint", "langgraph.checkpoint.memory", "langgraph.graph", "langgraph.types"]:
    sys.modules.setdefault(name, types.ModuleType(name))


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
llm = types.ModuleType("llm")
llm.make_llm = lambda t: None
llm.as_text = lambda c: c
sys.modules["llm"] = llm

try:
    import sqlalchemy  # noqa: F401
    from db import Base, SessionLocal, engine
    Base.metadata.create_all(engine)
    db = SessionLocal()
    print("(SQLite trong bộ nhớ)")
except ImportError:
    fake = types.ModuleType("db")

    class SiteContent:
        def __init__(self, key=None):
            self.key, self.value, self.updated_at, self.updated_by = key, None, None, None

    class Session:
        rows = {}
        def get(self, cls, key): return self.rows.get(key)
        def add(self, row): self.rows[row.key] = row
        def delete(self, row): self.rows.pop(row.key, None)
        def commit(self): pass
        def query(self, cls): return types.SimpleNamespace(all=lambda: list(self.rows.values()))

    fake.SiteContent, fake.now = SiteContent, dt.datetime.now
    sys.modules["db"] = fake
    db = Session()
    print("(CSDL giả lập trong bộ nhớ)")

import agents  # noqa: E402
import content  # noqa: E402
import graph  # noqa: E402
import library  # noqa: E402
import rag  # noqa: E402

content.load_all(db)

# 1. Sửa công ty -> thư viện cập nhật ngay, vùng (region) tự suy ra từ loại hình
cs = copy.deepcopy(content.get("companies"))
cs[0]["name"] = "Sao Biển Technology"
cs.append({"id": "new-co", "name": "Công ty Mới", "type": "foreign", "industry": "Fintech", "about": "Mô tả",
           "requirements": "Tiếng Anh tốt", "jobs": [{"title": "Tester", "position_id": "tester", "level": "intern", "jd": "JD"}]})
content.save(db, "companies", cs)
assert library.COMPANY_BY_ID["sao-bien-tech"]["name"] == "Sao Biển Technology"
assert library.COMPANY_BY_ID["new-co"]["region"] == "foreign"
print("1. Sửa/thêm công ty áp dụng ngay OK")

# 2. Dữ liệu sai -> từ chối và giữ nguyên bản cũ
bad = copy.deepcopy(content.get("companies"))
bad[1]["jobs"][0]["position_id"] = "khong-co"
try:
    content.save(db, "companies", bad)
    raise SystemExit("phải từ chối vị trí không hợp lệ")
except content.Invalid:
    pass
assert library.COMPANY_BY_ID["hai-dang-software"]["jobs"][0]["position_id"] == "backend"
try:  # xoá công ty đang được buổi mẫu dùng -> từ chối
    content.save(db, "companies", [c for c in content.get("companies") if c["id"] != "lotus-commerce"])
    raise SystemExit("phải từ chối xoá công ty đang được buổi mẫu dùng")
except content.Invalid:
    pass
assert "lotus-commerce" in library.COMPANY_BY_ID
print("2. Dữ liệu sai bị từ chối, giữ nguyên bản cũ OK")

# 3. Cấu hình chấm điểm áp dụng vào graph đang chạy
st = copy.deepcopy(content.get("settings"))
st["interview_minutes"], st["levels"]["fresher"]["pass_score"] = 25, 7.0
st["company_types"]["startup"]["weights"] = {"hr": 0.2, "tech_lead": 0.5, "manager": 0.3}
content.save(db, "settings", st)
assert graph.INTERVIEW_MINUTES == 25 and agents.LEVELS["fresher"]["pass_score"] == 7.0
assert agents.COMPANY_TYPES["startup"]["weights"]["tech_lead"] == 0.5
st["min_q_per_agent"] = 9
try:
    content.save(db, "settings", st)
    raise SystemExit("tối thiểu > tối đa phải bị từ chối")
except content.Invalid:
    pass
assert graph.MIN_Q_PER_AGENT != 9
print("3. Cấu hình (thời lượng, ngưỡng đạt, trọng số) áp dụng ngay OK")

# 4. Giao diện: đổi tên hội đồng -> lời thoại của agent đổi theo
site = copy.deepcopy(content.get("site"))
site["brand"], site["agents"]["hr"]["name"], site["theme"]["ink"] = "Phòng Phỏng Vấn", "Chị Lan", "#203040"
content.save(db, "site", site)
assert agents.AGENT_BY_KEY["hr"]["name"] == "Chị Lan" and content.get("site")["brand"] == "Phòng Phỏng Vấn"
assert "Lan" in graph.opening_lines({"position": "Tester", "language": "vi"})[0][1]
site["theme"]["ink"] = "xanh"
try:
    content.save(db, "site", site)
    raise SystemExit("màu sai định dạng phải bị từ chối")
except content.Invalid:
    pass
print("4. Thương hiệu, màu, tên hội đồng (cả lời chào của HR) OK")

# 5. Kho câu hỏi -> RAG dùng ngay
qs = content.get("questions") + [{"agent": "tech_lead", "level": "intern", "competency": "GraphQL", "q": "GraphQL khác REST thế nào?",
                                  "key_points": ["Một endpoint", "Client chọn trường"]}]
content.save(db, "questions", qs)
assert any(it["competency"] == "GraphQL" for it in rag.retrieve("tech_lead", "GraphQL REST", "frontend", "fresher", k=5))
print("5. Thêm câu hỏi vào kho tri thức, truy xuất được ngay OK")

# 6. Khởi động lại -> nạp lại từ CSDL; khôi phục mặc định
content._cache.clear()
content.load_all(db)
assert content.get("site")["brand"] == "Phòng Phỏng Vấn" and graph.INTERVIEW_MINUTES == 25
for k in content.KEYS:
    content.reset(db, k)
assert content.get("site")["brand"] == "Interview Lab" and agents.AGENT_BY_KEY["hr"]["name"] == "Chị Mai"
assert graph.INTERVIEW_MINUTES == 18 and agents.LEVELS["fresher"]["pass_score"] == 6.5 and "new-co" not in library.COMPANY_BY_ID
print("6. Lưu bền qua khởi động lại, khôi phục mặc định OK")
print("ALL OK")
