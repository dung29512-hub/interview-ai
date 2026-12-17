"""
Thư viện nội dung tham khảo (đọc từ knowledge/*.json, không cần cơ sở dữ liệu):
Dữ liệu là nội dung động (content.py): admin sửa trên trang Quản trị, mặc định lấy từ:
- companies.json : công ty mẫu (tên tự đặt) + JD + đặc điểm, để tham khảo khi tạo buổi phỏng vấn
- sample_cvs.json: CV mẫu tốt / cần sửa, có chú thích
- showcase.json  : buổi phỏng vấn mẫu (kịch bản + nhận xét) để xem lại như video
"""
from agents import COMPANY_TYPES, LEVELS, POSITION_BY_ID

COMPANIES, SAMPLE_CVS, SHOWCASE = [], [], []
COMPANY_BY_ID, SAMPLE_CV_BY_ID, SHOWCASE_BY_ID = {}, {}, {}


def refresh():
    """Nạp lại từ nội dung động (CSDL, mặc định là các file JSON). Admin lưu -> gọi hàm này."""
    import content
    global COMPANIES, SAMPLE_CVS, SHOWCASE, COMPANY_BY_ID, SAMPLE_CV_BY_ID, SHOWCASE_BY_ID
    COMPANIES, SAMPLE_CVS, SHOWCASE = content.get("companies"), content.get("sample_cvs"), content.get("showcase")
    COMPANY_BY_ID = {c["id"]: c for c in COMPANIES}
    SAMPLE_CV_BY_ID = {c["id"]: c for c in SAMPLE_CVS}
    SHOWCASE_BY_ID = {s["id"]: s for s in SHOWCASE}


refresh()


def company_summary(c: dict) -> dict:
    return {k: c[k] for k in ("id", "name", "type", "region", "location", "size", "industry", "about")} | {
        "type_name": COMPANY_TYPES[c["type"]]["name"],
        "jobs": [{"index": i, "title": j["title"], "position_id": j["position_id"], "level": j["level"]}
                 for i, j in enumerate(c["jobs"])],
    }


def company_notes(c: dict) -> str:
    """Đặc điểm + yêu cầu riêng đưa vào prompt của hội đồng."""
    return (f"{c['industry']}. {c['about']} Văn hoá: {'; '.join(c['culture'])}. "
            f"Yêu cầu riêng: {c['requirements']}")


def validate() -> list[str]:
    """Kiểm tra dữ liệu thư viện khớp danh mục vị trí / cấp độ / loại công ty."""
    errors = []
    for c in COMPANIES:
        if c["type"] not in COMPANY_TYPES:
            errors.append(f"{c['id']}: loại công ty sai")
        if (c["type"] == "foreign") != (c["region"] == "foreign"):
            errors.append(f"{c['id']}: region không khớp loại công ty")
        for j in c["jobs"]:
            if j["position_id"] not in POSITION_BY_ID or j["level"] not in LEVELS:
                errors.append(f"{c['id']}: {j['title']} sai vị trí/cấp độ")
    for cv in SAMPLE_CVS:
        if cv["position_id"] not in POSITION_BY_ID or cv["quality"] not in ("good", "weak"):
            errors.append(f"CV mẫu {cv['id']} sai")
    for s in SHOWCASE:
        if s["company_id"] not in COMPANY_BY_ID:
            errors.append(f"Buổi mẫu {s['id']}: công ty không tồn tại")
        if s["language"] != ("en" if COMPANY_BY_ID.get(s["company_id"], {}).get("type") == "foreign" else "vi"):
            errors.append(f"Buổi mẫu {s['id']}: ngôn ngữ không khớp loại công ty")
    return errors
