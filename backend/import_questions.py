"""
Nhập thêm câu hỏi vào kho tri thức từ file CSV (UTF-8).

Cột: agent, positions, level, competency, question, key_points, source
- agent: hr | tech_lead | manager
- positions: * hoặc danh sách id cách nhau bằng dấu phẩy (frontend,backend,...)
- level: intern | fresher | junior
- key_points: các ý chính cách nhau bằng dấu |

Chạy:  python import_questions.py duong_dan.csv
"""
import csv
import json
import sys
from pathlib import Path

from agents import LEVELS, POSITION_BY_ID

KB = Path(__file__).with_name("knowledge") / "questions.json"


def main(path: str):
    data = json.loads(KB.read_text(encoding="utf-8"))
    existing = {it["q"].strip().lower() for it in data["items"]}
    added = skipped = 0
    with open(path, encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            q = (row.get("question") or "").strip()
            agent = (row.get("agent") or "").strip()
            level = (row.get("level") or "intern").strip()
            positions = [p.strip() for p in (row.get("positions") or "*").split(",") if p.strip()]
            if (not q or agent not in ("hr", "tech_lead", "manager") or level not in LEVELS
                    or any(p != "*" and p not in POSITION_BY_ID for p in positions)
                    or q.lower() in existing):
                skipped += 1
                continue
            data["items"].append({
                "agent": agent, "positions": positions, "level": level,
                "competency": (row.get("competency") or "Chung").strip(), "q": q,
                "key_points": [k.strip() for k in (row.get("key_points") or "").split("|") if k.strip()],
                "source": (row.get("source") or "Bổ sung thủ công").strip(),
            })
            existing.add(q.lower())
            added += 1
    KB.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Đã thêm {added} câu, bỏ qua {skipped} dòng (trùng hoặc sai định dạng). Tổng: {len(data['items'])}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(1)
    main(sys.argv[1])
