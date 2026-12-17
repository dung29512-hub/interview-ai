"""
Kho tri thức phỏng vấn + truy xuất (RAG).

Hệ thống KHÔNG huấn luyện lại (fine-tune) mô hình. Thay vào đó, mỗi lần đặt câu hỏi hoặc chấm điểm,
agent tra cứu kho tri thức knowledge/questions.json: câu hỏi theo vị trí, cấp độ, năng lực,
kèm ý chính của đáp án chuẩn và nguồn tham khảo. Kho cập nhật được ngay (admin sửa trên trang Quản trị, hoặc import CSV),
không tốn chi phí huấn luyện, và mọi câu hỏi/đáp án đều truy được nguồn.

- Tìm kiếm ngữ nghĩa bằng ChromaDB (embedding) có lọc theo agent, vị trí, cấp độ.
- ChromaDB không dùng được -> tìm theo từ khoá trùng lặp (vẫn có lọc).
"""
import hashlib
import json
import re
from pathlib import Path

from agents import LEVELS, POSITION_BY_ID
from config import USE_CHROMA

KB_FILE = Path(__file__).with_name("knowledge") / "questions.json"


def load_items() -> list[dict]:
    if not KB_FILE.exists():
        return []
    data = json.loads(KB_FILE.read_text(encoding="utf-8"))
    items = data["items"] if isinstance(data, dict) else data
    for i, it in enumerate(items):
        it.setdefault("id", f"q{i}")
    return items


ITEMS = load_items()
_collection = None  # None = chưa khởi tạo, False = không dùng được


def reload(items: list[dict]):
    """Admin sửa kho câu hỏi -> nạp lại, chỉ mục ChromaDB được tạo lại ở lần truy vấn sau."""
    global ITEMS, _collection
    ITEMS = [dict(it, id=it.get("id") or f"q{i}") for i, it in enumerate(items)]
    _collection = None


def _pool(position_id: str) -> set:
    pos = POSITION_BY_ID.get(position_id, {})
    return {"*", position_id, *pos.get("pool", [])}


def _matches(it: dict, agent: str, position_id: str, max_rank: int) -> bool:
    return (it["agent"] == agent
            and bool(set(it.get("positions", ["*"])) & _pool(position_id))
            and LEVELS.get(it.get("level", "intern"), {"rank": 1})["rank"] <= max_rank)


def _init():
    global _collection
    if not USE_CHROMA:
        _collection = False
        return
    try:
        import chromadb

        client = chromadb.PersistentClient(path=str(Path(__file__).with_name("chroma_db")))
        version = hashlib.md5(json.dumps(ITEMS, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:8]
        col = client.get_or_create_collection(f"kb_{version}")  # đổi file -> chỉ mục mới
        if ITEMS and col.count() != len(ITEMS):
            col.upsert(
                ids=[it["id"] for it in ITEMS],
                documents=[f"{it['competency']}: {it['q']}" for it in ITEMS],
                metadatas=[{"agent": it["agent"], "idx": i} for i, it in enumerate(ITEMS)],
            )
        _collection = col
        print(f"[RAG] ChromaDB sẵn sàng với {len(ITEMS)} mục tri thức")
    except Exception as e:  # noqa: BLE001
        print("[RAG] Không dùng được ChromaDB, chuyển sang tìm theo từ khoá:", e)
        _collection = False


def _words(text: str) -> set:
    return {w for w in re.findall(r"\w+", text.lower()) if len(w) > 1}


def retrieve(agent: str, query: str, position_id: str = "frontend", level: str = "fresher", k: int = 5) -> list[dict]:
    """Lấy k mục tri thức liên quan nhất, chỉ trong phạm vi agent / vị trí / cấp độ (+1 bậc)."""
    if _collection is None:
        _init()
    max_rank = LEVELS.get(level, LEVELS["fresher"])["rank"] + 1
    allowed = [i for i, it in enumerate(ITEMS) if _matches(it, agent, position_id, max_rank)]
    if not allowed:
        return []

    if _collection:
        try:
            res = _collection.query(query_texts=[query[:2000]], n_results=min(len(ITEMS), 40),
                                    where={"agent": agent})
            ranked = [m["idx"] for m in res["metadatas"][0] if m["idx"] in set(allowed)]
            if ranked:
                return [ITEMS[i] for i in ranked[:k]]
        except Exception as e:  # noqa: BLE001
            print("[RAG] Lỗi truy vấn, dùng từ khoá:", e)

    qw = _words(query)
    scored = sorted(allowed, key=lambda i: -len(qw & _words(ITEMS[i]["q"] + " " + ITEMS[i]["competency"])))
    return [ITEMS[i] for i in scored[:k]]


def format_refs(items: list[dict], with_answers: bool = False) -> str:
    lines = []
    for it in items:
        line = f"- [{it['competency']}] {it['q']}"
        if with_answers:
            line += "\n  Ý chính đáp án chuẩn: " + "; ".join(it.get("key_points", []))
        lines.append(line)
    return "\n".join(lines) or "(không có)"
