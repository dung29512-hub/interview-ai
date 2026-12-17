"""
Đọc hồ sơ GitHub công khai của ứng viên để KIỂM CHỨNG kỹ năng ghi trong CV và để hội đồng hỏi về chính code của họ.

Luật (để giải thích khi bảo vệ):
- GitHub là KHUYẾN KHÍCH, không bắt buộc; không có GitHub không bị trừ điểm.
- KHÔNG chấm điểm theo số sao / số repo / số follower. GitHub chỉ là bằng chứng để đặt câu hỏi.
- Bỏ repo fork và repo ứng viên không có commit nào (tránh "mượn" dự án người khác).
- Chỉ gọi https://api.github.com, có thời gian chờ, kết quả lưu kèm CV (không gọi lại mỗi buổi).
- README là dữ liệu do người dùng viết: được cắt ngắn và bọc thẻ dữ liệu khi đưa vào prompt (chống chèn lệnh).
Không cần token (giới hạn ~60 lượt/giờ). Đặt GITHUB_TOKEN trong .env để có nhiều lượt hơn.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Optional

API = "https://api.github.com"
TIMEOUT = 8
MAX_REPOS = 5      # số repo đọc chi tiết
MAX_README = 3     # số README đọc
USER_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$")
URL_RE = re.compile(r"github\.com/([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})(?=[/?#\s]|$)", re.I)
RESERVED = {"orgs", "about", "features", "pricing", "login", "join", "topics", "explore", "settings", "marketplace"}


def parse_username(value: str) -> Optional[str]:
    """Nhận 'https://github.com/ledung', 'github.com/ledung/repo' hoặc 'ledung' -> 'ledung'."""
    value = (value or "").strip()
    if not value:
        return None
    m = URL_RE.search(value)
    name = m.group(1) if m else (value.lstrip("@") if USER_RE.match(value.lstrip("@")) else None)
    if not name or name.lower() in RESERVED:
        return None
    return name


def find_in_text(text: str) -> Optional[str]:
    for m in URL_RE.finditer(text or ""):
        if m.group(1).lower() not in RESERVED:
            return m.group(1)
    return None


def _get(path: str, raw: bool = False):
    req = urllib.request.Request(API + path, headers={
        "Accept": "application/vnd.github.raw" if raw else "application/vnd.github+json",
        "User-Agent": "InterviewLab", "X-GitHub-Api-Version": "2022-11-28",
        **({"Authorization": f"Bearer {os.getenv('GITHUB_TOKEN')}"} if os.getenv("GITHUB_TOKEN") else {}),
    })
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:  # noqa: S310 (chỉ gọi api.github.com)
        body = r.read(400_000)
    return body.decode("utf-8", "replace") if raw else json.loads(body)


def fetch(username: str) -> dict:
    """Đọc hồ sơ + repo công khai. Lỗi mạng / hết lượt -> trả {'error': ...}, không làm hỏng việc xác nhận CV."""
    if not USER_RE.match(username or ""):
        return {"username": username, "error": "Tên GitHub không hợp lệ"}
    u = urllib.parse.quote(username)
    out = {"username": username, "url": f"https://github.com/{username}",
           "fetched_at": dt.datetime.now().isoformat(timespec="seconds"), "repos": [], "error": ""}
    try:
        prof = _get(f"/users/{u}")
        out["profile"] = {"name": prof.get("name") or "", "public_repos": prof.get("public_repos", 0),
                          "created_at": (prof.get("created_at") or "")[:10], "bio": (prof.get("bio") or "")[:200]}
        repos = _get(f"/users/{u}/repos?per_page=100&sort=pushed&type=owner")
        own = [r for r in repos if not r.get("fork") and not r.get("archived")]
        out["forks_skipped"] = sum(1 for r in repos if r.get("fork"))
        for i, r in enumerate(own[:MAX_REPOS]):
            name = urllib.parse.quote(r["name"])
            item = {"name": r["name"], "url": r.get("html_url", ""), "description": (r.get("description") or "")[:200],
                    "language": r.get("language") or "", "topics": r.get("topics", [])[:8],
                    "pushed_at": (r.get("pushed_at") or "")[:10], "languages": [], "own_commits": None, "readme": ""}
            try:
                langs = _get(f"/repos/{u}/{name}/languages")
                total = sum(langs.values()) or 1
                item["languages"] = [f"{k} {round(100 * v / total)}%" for k, v in sorted(langs.items(), key=lambda x: -x[1])[:5]]
                commits = _get(f"/repos/{u}/{name}/commits?author={u}&per_page=1")
                item["own_commits"] = bool(commits)
                if i < MAX_README:
                    readme = _get(f"/repos/{u}/{name}/readme", raw=True)
                    item["readme"] = re.sub(r"\s+", " ", re.sub(r"<[^>]+>|!\[[^\]]*\]\([^)]*\)", " ", readme))[:800]
            except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, ValueError):
                pass  # repo rỗng / không có README: bỏ qua phần đó
            if item["own_commits"] is not False:  # bỏ repo không có commit nào của chính ứng viên
                out["repos"].append(item)
    except urllib.error.HTTPError as e:
        out["error"] = "Không tìm thấy tài khoản GitHub" if e.code == 404 else (
            "GitHub tạm giới hạn lượt truy cập, thử lại sau" if e.code in (403, 429) else f"GitHub lỗi {e.code}")
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        out["error"] = f"Không kết nối được GitHub ({type(e).__name__})"
    return out


def _mentions(skill: str, text: str) -> bool:
    s = re.escape(skill.lower().strip())
    return bool(s) and re.search(rf"(?<![\w.+#]){s}(?![\w+#])", text.lower()) is not None


def match_skills(skills: list[dict], gh: dict) -> list[dict]:
    """Kỹ năng trong CV chưa có minh chứng: nếu repo GitHub dùng kỹ năng đó (ngôn ngữ, topic, mô tả, README)
    thì ghi minh chứng 'GitHub: <repo>'. Không xoá minh chứng ứng viên đã tự ghi."""
    if not gh or gh.get("error") or not gh.get("repos"):
        return skills
    out = []
    for sk in skills:
        sk = dict(sk)
        if not sk.get("evidence", "").strip() and sk.get("category") != "Kỹ năng mềm":
            for r in gh["repos"]:
                text = " ".join([r["language"], " ".join(r["languages"]), " ".join(r["topics"]), r["description"], r["readme"]])
                if _mentions(sk["name"], text):
                    sk["evidence"] = f"GitHub: {r['name']}"
                    sk["from_github"] = True
                    break
        out.append(sk)
    return out


def summary_for_prompt(gh: dict) -> dict:
    """Bản tóm tắt ngắn đưa vào prompt của hội đồng (sẽ được bọc thẻ dữ liệu)."""
    if not gh or gh.get("error") or not gh.get("repos"):
        return {}
    return {"github": gh["url"], "repo": [
        {"ten": r["name"], "mo_ta": r["description"], "ngon_ngu": r["languages"] or [r["language"]],
         "cap_nhat": r["pushed_at"], "readme_trich": r["readme"][:400]} for r in gh["repos"]]}
