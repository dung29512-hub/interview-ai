"""
Nội dung động (web động): mọi nội dung admin sửa được đều lưu trong bảng site_content của CSDL.

Khoá nội dung      | Dùng cho
-------------------|-----------------------------------------------------------------
site               | thương hiệu, màu giao diện, tên hội đồng, chữ + thứ tự + ẩn/hiện các khối trang giới thiệu
settings           | thời lượng buổi, số câu, giới hạn thời gian, ngưỡng đạt, điểm liệt, trọng số theo loại công ty...
companies          | thư viện công ty và JD
sample_cvs         | CV mẫu có chú thích
showcase           | buổi phỏng vấn mẫu
questions          | kho tri thức câu hỏi + ý chính đáp án (RAG)

Giá trị mặc định lấy từ các file trong knowledge/ (và config.py). Admin lưu -> ghi CSDL, kiểm tra hợp lệ,
rồi áp dụng ngay vào hệ thống đang chạy (không cần khởi động lại). "Khôi phục mặc định" xoá bản trong CSDL.
"""
import copy
import json
import sys
from pathlib import Path

import agents
import config

KN = Path(__file__).with_name("knowledge")
KEYS = ("site", "settings", "companies", "sample_cvs", "showcase", "questions")


def _file(name):
    return json.loads((KN / name).read_text(encoding="utf-8"))


def _default_settings() -> dict:
    return {
        "interview_minutes": config.INTERVIEW_MINUTES,
        "min_q_per_agent": config.MIN_Q_PER_AGENT,
        "max_q_per_agent": config.MAX_Q_PER_AGENT,
        "question_time_limit": config.QUESTION_TIME_LIMIT,
        "coding_time_limit": config.CODING_TIME_LIMIT,
        "result_delay_minutes": config.RESULT_DELAY_MINUTES,
        "knockout_score": config.KNOCKOUT_SCORE,
        "moderation_tolerance": config.MODERATION_TOLERANCE,
        "min_answer_words": config.MIN_ANSWER_WORDS,
        "max_interviews_per_day": config.MAX_INTERVIEWS_PER_DAY,
        "audio_retention_days": config.AUDIO_RETENTION_DAYS,
        "levels": {k: {"pass_score": v["pass_score"], "difficulty": v["difficulty"],
                       "github_required": bool(v.get("github_required"))} for k, v in agents.LEVELS.items()},
        "company_types": {k: {"name": v["name"], "name_en": v.get("name_en", v["name"]), "focus": v["focus"],
                              "weights": dict(v["weights"])} for k, v in agents.COMPANY_TYPES.items()},
    }


_DEFAULTS = None


def defaults() -> dict:
    global _DEFAULTS
    if _DEFAULTS is None:
        q = _file("questions.json")
        _DEFAULTS = {
            "site": _file("site.json"),
            "settings": _default_settings(),
            "companies": _file("companies.json"),
            "sample_cvs": _file("sample_cvs.json"),
            "showcase": _file("showcase.json"),
            "questions": q["items"] if isinstance(q, dict) else q,
        }
    return _DEFAULTS


_cache: dict = {}


def _with_defaults(saved: dict, default: dict) -> dict:
    """Bản admin đã lưu từ phiên bản cũ có thể thiếu khối/trường mới: bổ sung từ mặc định, giữ nguyên phần đã sửa."""
    out = {**default, **saved}
    for k, v in default.items():
        if isinstance(v, dict) and isinstance(saved.get(k), dict):
            out[k] = {**v, **saved[k]}
    have = {b["id"] for b in out.get("blocks", [])}
    out["blocks"] = list(out.get("blocks", [])) + [b for b in default.get("blocks", []) if b["id"] not in have]
    return out


def get(key: str):
    if key == "site" and key in _cache:
        return _with_defaults(_cache[key], defaults()["site"])
    return _cache.get(key, defaults()[key])


# ---------------------------------------------------------------- kiểm tra hợp lệ
class Invalid(ValueError):
    pass


def _need(obj, fields, where):
    if not isinstance(obj, dict):
        raise Invalid(f"{where}: phải là một đối tượng")
    for f in fields:
        if f not in obj or obj[f] in (None, ""):
            raise Invalid(f"{where}: thiếu trường '{f}'")


def _unique_ids(items, where):
    ids = [x.get("id") for x in items]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        raise Invalid(f"{where}: mã bị trùng {', '.join(map(str, dup))}")


def validate(key: str, value):
    if key == "site":
        _need(value, ["brand", "theme", "agents", "blocks", "hero"], "Giao diện")
        for k in ("hr", "tech_lead", "manager"):
            _need(value["agents"].get(k), ["name", "full_name", "title"], f"Hội đồng/{k}")
        for k, c in value["theme"].items():
            if not (isinstance(c, str) and c.startswith("#") and len(c) in (4, 7)):
                raise Invalid(f"Màu '{k}' phải có dạng #RRGGBB")
    elif key == "settings":
        s = value
        if not 5 <= int(s["interview_minutes"]) <= 60:
            raise Invalid("Thời lượng buổi phỏng vấn phải từ 5 đến 60 phút")
        if not 1 <= int(s["min_q_per_agent"]) <= int(s["max_q_per_agent"]) <= 10:
            raise Invalid("Số câu mỗi người: 1 ≤ tối thiểu ≤ tối đa ≤ 10")
        if not 1 <= int(s.get("audio_retention_days", 30)) <= 365:
            raise Invalid("Số ngày lưu ghi âm phải từ 1 đến 365")
        if not 0 <= float(s["moderation_tolerance"]) <= 5:
            raise Invalid("Độ lệch cho phép giữa hai lần chấm phải từ 0 đến 5")
        for k, lv in s["levels"].items():
            if not 0 < float(lv["pass_score"]) <= 10:
                raise Invalid(f"Ngưỡng đạt của {k} phải trong khoảng 0 đến 10")
        for k, ct in s["company_types"].items():
            w = ct["weights"]
            if set(w) != {"hr", "tech_lead", "manager"} or sum(float(x) for x in w.values()) <= 0:
                raise Invalid(f"Trọng số của loại công ty {k} không hợp lệ")
    elif key == "companies":
        _unique_ids(value, "Công ty")
        for c in value:
            _need(c, ["id", "name", "type", "industry", "about", "requirements"], f"Công ty {c.get('name', '?')}")
            if c["type"] not in agents.COMPANY_TYPES:
                raise Invalid(f"Công ty {c['name']}: loại hình không hợp lệ")
            if not c.get("jobs"):
                raise Invalid(f"Công ty {c['name']}: cần ít nhất một vị trí tuyển")
            for j in c["jobs"]:
                _need(j, ["title", "position_id", "level", "jd"], f"Công ty {c['name']}/vị trí")
                if j["position_id"] not in agents.POSITION_BY_ID or j["level"] not in agents.LEVELS:
                    raise Invalid(f"Công ty {c['name']}: vị trí hoặc cấp độ không hợp lệ")
    elif key == "sample_cvs":
        _unique_ids(value, "CV mẫu")
        for c in value:
            _need(c, ["id", "title", "position_id", "quality", "text"], f"CV mẫu {c.get('title', '?')}")
    elif key == "showcase":
        _unique_ids(value, "Buổi mẫu")
        ids = {c["id"] for c in get("companies")}
        for s in value:
            _need(s, ["id", "title", "company_id", "verdict", "messages"], f"Buổi mẫu {s.get('title', '?')}")
            if s["company_id"] not in ids:
                raise Invalid(f"Buổi mẫu {s['title']}: công ty '{s['company_id']}' không có trong thư viện")
            for m in s["messages"]:
                _need(m, ["agent", "content"], f"Buổi mẫu {s['title']}/lời thoại")
    elif key == "questions":
        for i, q in enumerate(value, 1):
            _need(q, ["agent", "level", "competency", "q"], f"Câu hỏi số {i}")
            if q["agent"] not in agents.AGENT_BY_KEY or q["level"] not in agents.LEVELS:
                raise Invalid(f"Câu hỏi số {i}: người hỏi hoặc cấp độ không hợp lệ")


def normalize(key: str, value):
    """Điền các trường suy ra được để admin không phải nhập."""
    value = copy.deepcopy(value)
    if key == "companies":
        for c in value:
            c["region"] = "foreign" if c["type"] == "foreign" else "vn"
            c.setdefault("culture", [])
            for f in ("location", "size"):
                c.setdefault(f, "")
    if key == "showcase":
        types = {c["id"]: c["type"] for c in get("companies")}
        for s in value:
            s["language"] = "en" if types.get(s["company_id"]) == "foreign" else "vi"
            s.setdefault("highlights", [])
            s.setdefault("candidate_voice", "candidate_m")
            s["score"] = float(s.get("score") or 0)
    if key == "questions":
        for q in value:
            q.setdefault("positions", ["*"])
            q.setdefault("key_points", [])
    return value


# ---------------------------------------------------------------- áp dụng vào hệ thống đang chạy
def apply(key: str):
    v = get(key)
    if key == "settings":
        names = {"INTERVIEW_MINUTES": "interview_minutes", "MIN_Q_PER_AGENT": "min_q_per_agent",
                 "MAX_Q_PER_AGENT": "max_q_per_agent", "QUESTION_TIME_LIMIT": "question_time_limit",
                 "CODING_TIME_LIMIT": "coding_time_limit", "RESULT_DELAY_MINUTES": "result_delay_minutes",
                 "KNOCKOUT_SCORE": "knockout_score", "MODERATION_TOLERANCE": "moderation_tolerance",
                 "MIN_ANSWER_WORDS": "min_answer_words", "MAX_INTERVIEWS_PER_DAY": "max_interviews_per_day",
                 "AUDIO_RETENTION_DAYS": "audio_retention_days"}
        for mod in ("config", "graph", "main"):  # các module đã import hằng số này
            m = sys.modules.get(mod)
            for const, k in names.items():
                if m is not None and hasattr(m, const) and k in v:
                    setattr(m, const, type(getattr(m, const))(v[k]))
        for k, lv in v["levels"].items():
            if k in agents.LEVELS:
                agents.LEVELS[k].update(pass_score=float(lv["pass_score"]), difficulty=lv["difficulty"],
                                        github_required=bool(lv.get("github_required", False)))
        for k, ct in v["company_types"].items():
            if k in agents.COMPANY_TYPES:
                agents.COMPANY_TYPES[k].update(name=ct["name"], name_en=ct.get("name_en", ct["name"]), focus=ct["focus"],
                                               weights={a: float(x) for a, x in ct["weights"].items()})
    elif key == "site":
        for k, a in v["agents"].items():  # tên và chức danh dùng trong lời thoại của hội đồng
            if k in agents.AGENT_BY_KEY:
                agents.AGENT_BY_KEY[k].update(name=a["name"], title=a["title"])
            import voice
            voice.GENDER[k] = a.get("voice", "")  # giọng nam/nữ khi admin thay người
    elif key in ("companies", "sample_cvs", "showcase"):
        import library
        library.refresh()
    elif key == "questions":
        import rag
        rag.reload(v)


def load_all(db):
    """Gọi khi khởi động: đọc nội dung đã lưu trong CSDL rồi áp dụng."""
    from db import SiteContent
    for row in db.query(SiteContent).all():
        if row.key in KEYS:
            try:
                _cache[row.key] = json.loads(row.value)
            except ValueError:
                print("[Nội dung] Bỏ qua bản lỗi:", row.key)
    for k in KEYS:
        apply(k)


def save(db, key: str, value, user_id=None):
    from db import SiteContent, now
    if key not in KEYS:
        raise Invalid("Không có loại nội dung này")
    value = normalize(key, value)
    validate(key, value)
    old = _cache.get(key)
    _cache[key] = value
    try:
        if key in ("companies", "sample_cvs", "showcase"):
            import library
            library.refresh()
            errors = library.validate()
            if errors:
                raise Invalid("; ".join(errors[:3]))
        row = db.get(SiteContent, key) or SiteContent(key=key)
        row.value, row.updated_at, row.updated_by = json.dumps(value, ensure_ascii=False), now(), user_id
        db.add(row)
        db.commit()
    except Exception:
        if old is None:
            _cache.pop(key, None)
        else:
            _cache[key] = old
        apply(key)
        raise
    apply(key)
    return value


def reset(db, key: str):
    from db import SiteContent
    row = db.get(SiteContent, key)
    if row:
        db.delete(row)
        db.commit()
    _cache.pop(key, None)
    apply(key)
    return get(key)
