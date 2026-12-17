"""
API của hệ thống Hội đồng phỏng vấn AI.
Chạy:  uvicorn main:app --reload      ->  tài liệu API: http://localhost:8000/docs

Vòng đời một buổi phỏng vấn (cột interviews.status):
  in_progress  : đang hỏi đáp
  deliberating : đã phỏng vấn xong; worker nền chạy CHẤM LẦN 1 (hội đồng) + CHẤM LẦN 2 (giám khảo độc lập)
  done         : đã có kết quả, CHỜ đến giờ hẹn (result_due_at) mới gửi email và công bố (released_at)
  expired      : mất trạng thái (hiếm)
"""
import asyncio
import datetime as dt
import io
import json
import os
import re
import shutil
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel
from pypdf import PdfReader
from sqlalchemy import or_
from sqlalchemy.orm import Session

import account
import content
import cv_analysis
import github
import graph as ig
import improvement
import integrity
import library
import rag
import mailer
import voice
from agents import AGENTS, COMPANY_TYPES, LANGUAGES, LEVELS, POSITION_BY_ID, POSITIONS, language_for
from auth import admin_user, current_user, hash_password, new_token, verify_password
from config import (AUDIO_RETENTION_DAYS, INTEGRITY_MAX_WARNINGS, INTEGRITY_MIN_SECONDS, INTERVIEW_MINUTES, MAX_CV_MB,
                    MAX_INTERVIEWS_PER_DAY,
                    REQUIRE_EMAIL_VERIFICATION, RESULT_DELAY_MINUTES, STORAGE_DIR)
from db import (CVDocument, IntegrityEvent, Interview, Message, Notification, Score, SessionLocal, SiteContent, User, get_db,
                init_db, now)

AI_ERROR = "Gọi AI bị lỗi (có thể do hết lượt miễn phí hoặc mạng). Chờ một lát rồi bấm Thử lại."
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
STORAGE = Path(__file__).parent / STORAGE_DIR
AUDIO_DIR, TMP_DIR = STORAGE / "audio", STORAGE / "tmp"
for d in (AUDIO_DIR, TMP_DIR):
    d.mkdir(parents=True, exist_ok=True)


# ================================================================ Worker nền
_backoff: dict = {}
_last_cleanup = {"at": None}


def _can_try(key: str) -> bool:
    _, next_at = _backoff.get(key, (0, None))
    return next_at is None or now() >= next_at


def _failed(key: str) -> int:
    fails, _ = _backoff.get(key, (0, None))
    fails += 1
    _backoff[key] = (fails, now() + dt.timedelta(seconds=min(600, 15 * 2 ** fails)))
    return fails


def cleanup_old_audio(db: Session):
    """Xoá ghi âm cũ hơn AUDIO_RETENTION_DAYS để giảm dung lượng lưu trữ (giữ lại biên bản chữ)."""
    if _last_cleanup["at"] and now() - _last_cleanup["at"] < dt.timedelta(hours=1):
        return
    _last_cleanup["at"] = now()
    cutoff = now() - dt.timedelta(days=AUDIO_RETENTION_DAYS)
    for iv in db.query(Interview).filter(Interview.created_at < cutoff).all():
        folder = AUDIO_DIR / iv.id
        if folder.exists():
            shutil.rmtree(folder, ignore_errors=True)
            db.query(Message).filter_by(interview_id=iv.id).update({Message.audio_path: None})
    for f in TMP_DIR.glob("*"):  # file ghi âm tạm chưa gắn vào câu trả lời nào
        if dt.datetime.fromtimestamp(f.stat().st_mtime) < now() - dt.timedelta(hours=2):
            f.unlink(missing_ok=True)
    db.commit()


def process_background_jobs():
    """1) Chấm lần 1 + lần 2 cho buổi đã xong.  2) Gửi email khi tới giờ hẹn.  3) Dọn ghi âm cũ."""
    db = SessionLocal()
    try:
        for iv in db.query(Interview).filter_by(status="deliberating").all():
            key = f"council:{iv.id}"
            if not _can_try(key):
                continue
            try:
                print(f"[WORKER] Chấm điểm buổi {iv.id[:8]} (hội đồng + giám khảo độc lập)…")
                ig.retry(iv.id)
                _backoff.pop(key, None)
            except KeyError:
                iv.status = "expired"
                db.commit()
                continue
            except Exception as e:  # noqa: BLE001
                print(f"[WORKER] Chấm lỗi (lần {_failed(key)}), sẽ thử lại:", repr(e))
                continue
            persist(db, iv)

        due = (db.query(Interview)
               .filter(Interview.status == "done", Interview.released_at.is_(None), Interview.result_due_at <= now())
               .all())
        for iv in due:
            key = f"mail:{iv.id}"
            if not _can_try(key):
                continue
            user = db.get(User, iv.user_id)
            if iv.mode == "practice":  # buổi luyện tập: không gửi email, chỉ thông báo trên web
                iv.email_status, iv.released_at = "skipped", now()
                notify(db, user, f"Đã có kết quả buổi luyện tập {iv.position}",
                       f"{iv.verdict}, {iv.overall_score} điểm.", f"/report/{iv.id}", kind="result")
                db.commit()
                continue
            result = mailer.send_result(user.email, user.full_name, iv.position, json.loads(iv.report_json), iv.id)
            if result == "failed" and _failed(key) < 4:
                continue
            iv.email_status, iv.released_at = result, now()
            notify(db, user, f"Đã có kết quả phỏng vấn {iv.position}",
                   f"Kết luận: {iv.verdict}, {iv.overall_score} điểm. Báo cáo chi tiết đã được gửi qua email.",
                   f"/report/{iv.id}", kind="result")
            db.commit()
            _backoff.pop(key, None)
        cleanup_old_audio(db)
    finally:
        db.close()


async def worker_loop():
    while True:
        try:
            await asyncio.to_thread(process_background_jobs)
        except Exception as e:  # noqa: BLE001
            print("[WORKER] Lỗi:", repr(e))
        await asyncio.sleep(10)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    with SessionLocal() as db:
        content.load_all(db)  # nội dung admin đã sửa (giao diện, cấu hình, thư viện, kho câu hỏi)
    task = asyncio.create_task(worker_loop())
    yield
    task.cancel()


app = FastAPI(title="Interview AI - Hội đồng phỏng vấn đa tác tử", lifespan=lifespan)
# Địa chỉ frontend được phép gọi API. Khi đưa lên mạng: CORS_ORIGINS=https://ten-mien-cua-ban.id.vn
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    """Kiểm tra hệ thống còn sống (dùng khi triển khai / giám sát): CSDL, chế độ sandbox."""
    from sqlalchemy import text as sql_text
    import sandbox
    db.execute(sql_text("SELECT 1"))
    return {"ok": True, "database": "ok", "sandbox": sandbox.mode(), "llm": os.getenv("LLM_PROVIDER", "gemini")}


# ---- Chống dò mật khẩu: sai 5 lần trong 15 phút (theo tên đăng nhập + IP) thì khoá đăng nhập 15 phút
LOGIN_MAX_FAILS, LOGIN_WINDOW = 5, dt.timedelta(minutes=15)
_login_fails: dict = {}


def _login_key(request: Request, username: str) -> str:
    return f"{username}|{request.client.host if request.client else ''}"


def _login_blocked(key: str) -> Optional[int]:
    fails = [t for t in _login_fails.get(key, []) if now() - t < LOGIN_WINDOW]
    _login_fails[key] = fails
    if len(fails) >= LOGIN_MAX_FAILS:
        return max(1, int((LOGIN_WINDOW - (now() - fails[0])).total_seconds() // 60) + 1)
    return None


# ================================================================ Auth
class RegisterIn(BaseModel):
    username: str
    password: str
    full_name: str
    email: str


class LoginIn(BaseModel):
    username: str
    password: str


def user_out(u: User) -> dict:
    return {"id": u.id, "username": u.username, "full_name": u.full_name, "email": u.email, "role": u.role,
            "is_active": u.is_active is not False, "email_notify": u.email_notify is not False,
            "email_verified": bool(u.email_verified), "require_email_verification": REQUIRE_EMAIL_VERIFICATION}


@app.post("/api/auth/register")
def register(body: RegisterIn, db: Session = Depends(get_db)):
    username, email = body.username.strip().lower(), body.email.strip().lower()
    if len(username) < 3 or len(body.password) < 6:
        raise HTTPException(400, "Tên đăng nhập tối thiểu 3 ký tự, mật khẩu tối thiểu 6 ký tự")
    if not body.full_name.strip():
        raise HTTPException(400, "Hãy nhập họ tên")
    if not EMAIL_RE.match(email):
        raise HTTPException(400, "Email không hợp lệ (dùng để nhận kết quả phỏng vấn)")
    if db.query(User).filter_by(username=username).first():
        raise HTTPException(400, "Tên đăng nhập đã tồn tại")
    # Tài khoản đầu tiên của hệ thống (hoặc trùng ADMIN_USERNAME trong .env) là quản trị viên
    first = db.query(User).count() == 0
    role = "admin" if first or username == os.getenv("ADMIN_USERNAME", "").strip().lower() else "candidate"
    user = User(username=username, password_hash=hash_password(body.password), full_name=body.full_name.strip(),
                email=email, role=role, token=new_token(), token_created_at=now(), email_verified=False)
    db.add(user)
    db.flush()
    account.send_verification(db, user)  # email kèm đường dẫn xác minh (chưa có SMTP: lưu trong backend/outbox/)
    notify(db, user, "Chào mừng bạn đến với hệ thống luyện phỏng vấn",
           "Bắt đầu bằng cách tải CV lên ở Hồ sơ CV, sau đó tạo buổi phỏng vấn ở mục Phỏng vấn mới.",
           "/cvs", kind="account")
    db.commit()
    return {"token": user.token, "user": user_out(user)}


@app.post("/api/auth/login")
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    username = body.username.strip().lower()
    key = _login_key(request, username)
    wait = _login_blocked(key)
    if wait:
        raise HTTPException(429, f"Sai mật khẩu quá {LOGIN_MAX_FAILS} lần. Thử lại sau khoảng {wait} phút hoặc dùng Quên mật khẩu.")
    user = db.query(User).filter_by(username=username).first()
    if not user or not verify_password(body.password, user.password_hash):
        _login_fails.setdefault(key, []).append(now())
        raise HTTPException(400, "Sai tên đăng nhập hoặc mật khẩu")
    _login_fails.pop(key, None)
    if user.is_active is False:
        raise HTTPException(403, "Tài khoản đã bị khoá. Liên hệ quản trị viên.")
    user.token, user.token_created_at = new_token(), now()
    db.commit()
    return {"token": user.token, "user": user_out(user)}


@app.get("/api/auth/me")
def me(user: User = Depends(current_user)):
    return user_out(user)


# ================================================================ Xác minh email, quên mật khẩu
class TokenIn(BaseModel):
    token: str


class ForgotIn(BaseModel):
    login: str  # tên đăng nhập hoặc email


class ResetIn(BaseModel):
    token: str
    new_password: str


@app.post("/api/auth/verify-email")
def verify_email(body: TokenIn, db: Session = Depends(get_db)):
    user, why = account.consume(db, body.token.strip(), account.VERIFY)
    if not user:
        db.rollback()
        raise HTTPException(400, why)
    user.email_verified = True
    notify(db, user, "Email đã được xác minh", f"Kết quả phỏng vấn sẽ được gửi tới {user.email}.", "/account", kind="account")
    db.commit()
    return {"ok": True, "email": user.email}


@app.post("/api/auth/resend-verification")
def resend_verification(user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.email_verified:
        return {"ok": True, "already": True}
    if account.sent_last_hour(db, user, account.VERIFY) >= 3:
        raise HTTPException(429, "Bạn đã yêu cầu gửi lại 3 lần trong 1 giờ. Hãy kiểm tra hộp thư (cả mục Spam) hoặc thử lại sau.")
    status = account.send_verification(db, user)
    db.commit()
    return {"ok": status != "failed", "mail_status": status}


FORGOT_MSG = ("Nếu thông tin bạn nhập khớp với một tài khoản, chúng tôi đã gửi email hướng dẫn đặt lại mật khẩu. "
              "Hãy kiểm tra hộp thư (cả mục Spam).")


@app.post("/api/auth/forgot-password")
def forgot_password(body: ForgotIn, db: Session = Depends(get_db)):
    """Luôn trả cùng một thông báo để không lộ tài khoản / email nào đang tồn tại."""
    key = body.login.strip().lower()
    if not key:
        raise HTTPException(400, "Hãy nhập tên đăng nhập hoặc email")
    users = db.query(User).filter((User.username == key) | (User.email == key)).limit(5).all()
    for u in users:  # một email có thể dùng cho nhiều tài khoản: mỗi tài khoản một email riêng
        if u.is_active is not False and account.can_send_reset(db, u):
            account.send_reset(db, u)
    db.commit()
    return {"ok": True, "message": FORGOT_MSG}


@app.post("/api/auth/reset-password")
def reset_password(body: ResetIn, db: Session = Depends(get_db)):
    if len(body.new_password) < 6:
        raise HTTPException(400, "Mật khẩu mới tối thiểu 6 ký tự")
    user, why = account.consume(db, body.token.strip(), account.RESET)
    if not user:
        db.rollback()
        raise HTTPException(400, why)
    user.password_hash = hash_password(body.new_password)
    user.token, user.token_created_at = None, None  # đăng xuất mọi thiết bị
    user.email_verified = True                       # mở được email = chứng minh sở hữu email
    notify(db, user, "Mật khẩu đã được đặt lại",
           "Mật khẩu của bạn vừa được đặt lại qua email. Nếu không phải bạn, hãy liên hệ quản trị viên ngay.",
           "/account", kind="account", email=True)
    db.commit()
    return {"ok": True, "username": user.username}


@app.post("/api/auth/logout")
def logout(user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.token = None
    db.commit()
    return {"ok": True}


# ================================================================ Danh mục
@app.get("/api/catalog")
def catalog():
    return {
        "positions": [{k: p[k] for k in ("id", "name", "jd", "competencies", "coding_lang")} for p in POSITIONS],
        "levels": [{"id": k, "name": v["name"], "pass_score": v["pass_score"], "difficulty": v["difficulty"],
                    "github_required": bool(v.get("github_required")), "extra_seconds": v.get("extra_seconds", 0)}
                   for k, v in LEVELS.items()],
        "company_types": [{"id": k, "name": v["name"], "focus": v["focus"], "weights": v["weights"]} for k, v in COMPANY_TYPES.items()],
        "languages": [{"id": k, "name": v} for k, v in LANGUAGES.items()],
        "agents": [{k: a[k] for k in ("key", "name", "title", "criteria")} for a in AGENTS],
        "interview_minutes": INTERVIEW_MINUTES,
        "result_delay_minutes": RESULT_DELAY_MINUTES,
    }


# ================================================================ CV
def read_pdf(data: bytes) -> str:
    if len(data) > MAX_CV_MB * 1024 * 1024:
        raise HTTPException(400, f"File quá lớn (tối đa {MAX_CV_MB:g} MB)")
    if not data.startswith(b"%PDF"):  # kiểm tra chữ ký file, không chỉ đuôi .pdf
        raise HTTPException(400, "File không phải PDF hợp lệ")
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise HTTPException(400, "PDF đang đặt mật khẩu, hãy bỏ mật khẩu rồi tải lại")
        if len(reader.pages) > 10:
            raise HTTPException(400, "CV quá dài (tối đa 10 trang)")
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
        links = pdf_links(reader)  # link gắn dưới chữ (vd. chữ "GitHub" có link): extract_text không lấy được
        if links:
            text += "\nLiên kết trong CV: " + " ".join(links)
        return text
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001
        raise HTTPException(400, "Không đọc được file PDF")


def pdf_links(reader) -> list[str]:
    links = []
    try:
        for page in reader.pages:
            for a in page.get("/Annots") or []:
                obj = a.get_object()
                uri = (obj.get("/A") or {}).get("/URI") if obj.get("/Subtype") == "/Link" else None
                if uri and str(uri).startswith(("http://", "https://", "mailto:")) and str(uri) not in links:
                    links.append(str(uri)[:300])
    except Exception:  # noqa: BLE001  (PDF lạ: bỏ qua phần liên kết)
        pass
    return links[:20]


def cv_out(cv: CVDocument, full: bool = False) -> dict:
    analysis = json.loads(cv.analysis_json) if cv.analysis_json else None
    out = {"id": cv.id, "filename": cv.filename, "created_at": cv.created_at.isoformat(),
           "candidate_name": (analysis or {}).get("candidate_name", ""), "analyzed": analysis is not None,
           "confirmed": bool((analysis or {}).get("confirmed"))}
    if full:
        out["analysis"] = analysis
    return out


def owned_cv(db: Session, user: User, cv_id: int) -> CVDocument:
    cv = db.get(CVDocument, cv_id)
    if not cv or cv.user_id != user.id:
        raise HTTPException(404, "Không tìm thấy CV")
    return cv


@app.post("/api/cvs")
def upload_cv(cv: UploadFile = File(...), user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not (cv.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "CV phải là file PDF")
    text = read_pdf(cv.file.read())
    if len(text.strip()) < 30:
        raise HTTPException(400, "CV không có chữ (có thể là ảnh scan). Hãy xuất PDF từ Word/Canva/TopCV.")
    doc = CVDocument(user_id=user.id, filename=cv.filename[:255], text=text)
    try:
        doc.analysis_json = json.dumps(cv_analysis.analyze_cv(text), ensure_ascii=False)
    except Exception as e:  # noqa: BLE001
        print("[CV]", repr(e))  # vẫn lưu CV, phân tích lại sau
    db.add(doc)
    db.commit()
    return cv_out(doc, full=True)


@app.get("/api/cvs")
def list_cvs(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [cv_out(c) for c in db.query(CVDocument).filter_by(user_id=user.id).order_by(CVDocument.created_at.desc())]


@app.get("/api/cvs/{cv_id}")
def get_cv(cv_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    cv = owned_cv(db, user, cv_id)
    if not cv.analysis_json:
        try:
            cv.analysis_json = json.dumps(cv_analysis.analyze_cv(cv.text), ensure_ascii=False)
            db.commit()
        except Exception as e:  # noqa: BLE001
            print("[CV]", repr(e))
    return cv_out(cv, full=True)


@app.delete("/api/cvs/{cv_id}")
def delete_cv(cv_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    cv = owned_cv(db, user, cv_id)
    db.query(Interview).filter_by(cv_id=cv.id).update({Interview.cv_id: None})
    db.delete(cv)
    db.commit()
    return {"ok": True}


class SkillIn(BaseModel):
    name: str
    category: str = "Khác"
    evidence: str = ""


class LangIn(BaseModel):
    language: str
    level: str = ""


class CVConfirmIn(BaseModel):
    """Ứng viên xem lại và sửa thông tin AI trích từ CV trước khi phỏng vấn."""
    candidate_name: str = ""
    summary: str = ""
    estimated_level: str = "fresher"
    skills: list[SkillIn] = []
    projects: list[str] = []
    languages: list[LangIn] = []
    certificates: list[str] = []
    github: str = ""  # link hoặc tên GitHub (không bắt buộc)


SKILL_CATEGORIES = {"Ngôn ngữ", "Framework/Thư viện", "Cơ sở dữ liệu", "Công cụ/DevOps", "Kỹ năng mềm", "Khác"}


@app.put("/api/cvs/{cv_id}/analysis")
def confirm_cv(cv_id: int, body: CVConfirmIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """XÁC NHẬN DỮ LIỆU CV: AI có thể đọc sai CV, nên ứng viên sửa và xác nhận trước khi phỏng vấn.
    Hội đồng chỉ dùng bản đã xác nhận; kỹ năng không có minh chứng vẫn được đánh dấu để hỏi kiểm chứng."""
    cv = owned_cv(db, user, cv_id)
    old = json.loads(cv.analysis_json) if cv.analysis_json else {}
    if body.estimated_level not in LEVELS:
        raise HTTPException(400, "Cấp độ không hợp lệ")
    skills, names = [], set()
    for x in body.skills[:60]:
        name = x.name.strip()[:80]
        if not name or name.lower() in names:
            continue
        names.add(name.lower())
        skills.append({"name": name, "category": x.category if x.category in SKILL_CATEGORIES else "Khác",
                       "evidence": x.evidence.strip()[:300]})
    if not skills:
        raise HTTPException(400, "Cần ít nhất một kỹ năng")
    new = {
        "candidate_name": body.candidate_name.strip()[:120],
        "summary": body.summary.strip()[:1500],
        "estimated_level": body.estimated_level,
        "skills": skills,
        "projects": [p.strip()[:300] for p in body.projects if p.strip()][:15],
        "languages": [{"language": x.language.strip()[:40], "level": x.level.strip()[:60]}
                      for x in body.languages if x.language.strip()][:6],
        "certificates": [c.strip()[:150] for c in body.certificates if c.strip()][:15],
    }
    # GitHub (khuyến khích): đọc repo công khai để kiểm chứng kỹ năng; lỗi mạng không chặn việc xác nhận
    gh_user = None
    if body.github.strip():
        gh_user = github.parse_username(body.github)
        if not gh_user:
            raise HTTPException(400, "Link GitHub không hợp lệ (vd. https://github.com/ten-cua-ban)")
    gh = old.get("github_data") or {}
    user_skills = [dict(x) for x in new["skills"]]  # bản ứng viên xác nhận, trước khi bổ sung minh chứng từ GitHub
    if gh_user:
        fresh = (gh.get("username", "").lower() == gh_user.lower() and not gh.get("error")
                 and gh.get("fetched_at", "") >= (now() - dt.timedelta(hours=24)).isoformat())
        if not fresh:
            gh = github.fetch(gh_user)
        new["skills"] = github.match_skills(new["skills"], gh)
    else:
        gh = {}
    new["github"] = f"https://github.com/{gh_user}" if gh_user else ""
    missing = [m for m in old.get("missing_info", []) if m != cv_analysis.GITHUB_TIP]
    if not gh_user:
        missing.append(cv_analysis.GITHUB_TIP)
    # Ghi lại trường nào ứng viên đã sửa so với bản AI (minh bạch, dùng khi bảo vệ / kiểm thử độ chính xác AI)
    ai = old.get("ai_original") or {k: old.get(k) for k in new}
    cmp = {**new, "skills": user_skills}
    edited = [k for k in cmp if json.dumps(cmp[k], ensure_ascii=False, sort_keys=True)
              != json.dumps(ai.get(k), ensure_ascii=False, sort_keys=True)]
    merged = {**old, **new, "ai_original": ai, "edited_fields": edited, "confirmed": True,
              "github_data": gh, "missing_info": missing,
              "confirmed_at": now().isoformat(),
              "unproven_skills": [x["name"] for x in new["skills"] if not x["evidence"] and x["category"] != "Kỹ năng mềm"]}
    merged.setdefault("suggested_positions", [])
    merged.setdefault("missing_info", [])
    cv.analysis_json = json.dumps(merged, ensure_ascii=False)
    db.commit()
    return cv_out(cv, full=True)


class MatchIn(BaseModel):
    position_id: str
    jd: str = ""


@app.post("/api/cvs/{cv_id}/match")
def match_cv(cv_id: int, body: MatchIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    cv = owned_cv(db, user, cv_id)
    pos = POSITION_BY_ID.get(body.position_id)
    if not pos:
        raise HTTPException(400, "Vị trí không hợp lệ")
    try:
        return cv_analysis.match_jd(cv.text, body.jd.strip() or pos["jd"], pos["name"])
    except Exception as e:  # noqa: BLE001
        print("[MATCH]", repr(e))
        raise HTTPException(502, AI_ERROR)


# ================================================================ Phỏng vấn
def iso(t):
    return t.isoformat() if t else None


def meta(iv: Interview) -> dict:
    released = iv.released_at is not None
    if iv.status in ("in_progress", "expired", "terminated"):
        public_status = iv.status
    else:
        public_status = "done" if released else "awaiting_result"
    return {
        "id": iv.id, "position": iv.position, "position_id": iv.position_id, "level": iv.level,
        "company_type": iv.company_type, "company_name": iv.company_name or "", "coding": iv.coding, "language": iv.language, "status": public_status,
        "verdict": iv.verdict if released else None,          # kết quả chỉ lộ ra sau khi công bố
        "overall_score": iv.overall_score if released else None,
        "created_at": iso(iv.created_at), "finished_at": iso(iv.finished_at),
        "result_due_at": iso(iv.result_due_at), "released_at": iso(iv.released_at),
        "email_status": iv.email_status, "result_delay_minutes": RESULT_DELAY_MINUTES,
        "mode": iv.mode or "real",
    }


def get_owned(db: Session, user: User, interview_id: str, admin_ok: bool = False) -> Interview:
    iv = db.get(Interview, interview_id)
    allowed = iv and (iv.user_id == user.id or (admin_ok and user.role == "admin"))
    if not allowed:  # không xem được buổi phỏng vấn của người khác (admin chỉ được xem/xoá, không trả lời thay)
        raise HTTPException(404, "Không tìm thấy buổi phỏng vấn")
    return iv


def persist(db: Session, iv: Interview):
    """Đồng bộ tin nhắn, trạng thái, điểm và báo cáo từ LangGraph xuống CSDL."""
    snap = ig.get_snapshot(iv.id)
    values = snap.values or {}
    msgs = values.get("messages", [])
    existing = db.query(Message).filter_by(interview_id=iv.id).count()
    for i, m in enumerate(msgs[existing:], start=existing):
        db.add(Message(interview_id=iv.id, seq=i, role=m["role"], agent=m["agent"], content=m["content"],
                       followup=bool(m.get("followup")), kind=m.get("kind", "normal")))

    if iv.status == "in_progress" and snap.next and snap.next[0] in ("council", "moderation"):
        iv.status, iv.finished_at = "deliberating", now()
        # Luyện tập: có kết quả ngay khi chấm xong; phỏng vấn thật: hẹn giờ gửi email như tuyển dụng thật
        iv.result_due_at = iv.finished_at + dt.timedelta(minutes=0 if iv.mode == "practice" else RESULT_DELAY_MINUTES)
        owner = db.get(User, iv.user_id)
        if owner:
            notify(db, owner, f"Buổi phỏng vấn {iv.position} đã kết thúc",
                   f"Hội đồng đang họp và chấm điểm. Kết quả sẽ được gửi qua email vào khoảng {iv.result_due_at:%H:%M %d/%m/%Y}.",
                   f"/report/{iv.id}", kind="interview")

    report = values.get("report")
    if report and iv.status != "done":
        iv.status, iv.verdict, iv.overall_score = "done", report["verdict"], report["overall_score"]
        iv.report_json = json.dumps(report, ensure_ascii=False)
        iv.result_due_at = iv.result_due_at or now() + dt.timedelta(minutes=RESULT_DELAY_MINUTES)
        for agent_key, review in report["reviews"].items():
            for s in review["scores"]:
                db.add(Score(interview_id=iv.id, agent=agent_key, criterion=s["name"], score=s["score"], reason=s.get("reason")))
    db.commit()


def db_messages(db: Session, iv: Interview) -> list:
    rows = db.query(Message).filter_by(interview_id=iv.id).order_by(Message.seq).all()
    return [{"seq": r.seq, "role": r.role, "agent": r.agent, "content": r.content, "followup": r.followup,
             "kind": r.kind, "has_audio": bool(r.audio_path) or r.role == "agent"} for r in rows]


def live_status(db: Session, iv: Interview) -> dict:
    try:
        return ig.current_status(iv.id)
    except KeyError:
        iv.status = "expired"
        db.commit()
        raise HTTPException(410, "Buổi phỏng vấn đã hết hạn. Hãy tạo buổi mới.")


def integrity_summary(db: Session, iv: Interview) -> dict:
    events = db.query(IntegrityEvent).filter_by(interview_id=iv.id).order_by(IntegrityEvent.id).all()
    counted = [e for e in events if e.counted]
    return {"violations": len(counted), "max_warnings": INTEGRITY_MAX_WARNINGS,
            "away_seconds": round(sum(e.seconds or 0 for e in events if e.kind not in ("paste_blocked", "hint_used")), 1),
            "paste_blocked": sum(1 for e in events if e.kind == "paste_blocked"),
            "hints_used": sum(1 for e in events if e.kind == "hint_used"),
            "events": [{"kind": e.kind, "seconds": e.seconds, "counted": e.counted, "question_seq": e.question_seq,
                        "question": (e.question or "").split("\n---GỢI Ý---\n")[0][:200], "at": iso(e.created_at)}
                       for e in events[-50:]]}


def interview_payload(db: Session, iv: Interview) -> dict:
    base = meta(iv)
    if iv.status == "expired":
        raise HTTPException(410, "Buổi phỏng vấn đã hết hạn. Hãy tạo buổi mới.")
    if iv.status == "terminated":
        return {**base, "done": False, "terminated": True, "messages": db_messages(db, iv),
                "integrity": integrity_summary(db, iv), "verdict": iv.verdict}
    if iv.status == "in_progress":
        st = live_status(db, iv)
        st["messages"] = db_messages(db, iv)
        return {**base, **st, "integrity": integrity_summary(db, iv)}
    if iv.released_at is None:
        return {**base, "done": False, "waiting": False, "awaiting_result": True, "messages": db_messages(db, iv)}
    return {**base, "done": True, "report": json.loads(iv.report_json), "messages": db_messages(db, iv),
            "match": json.loads(iv.match_json) if iv.match_json else None, "integrity": integrity_summary(db, iv)}


class CreateIn(BaseModel):
    cv_id: int
    position_id: str
    jd: str = ""
    level: str = "fresher"
    company_type: str = "general"
    language: str = "vi"       # bỏ qua: ngôn ngữ do loại công ty quyết định
    coding: bool = False
    company_name: str = ""     # tuỳ chọn
    company_notes: str = ""    # đặc điểm / yêu cầu riêng của công ty (tuỳ chọn)
    match: Optional[dict] = None  # kết quả so khớp CV-JD đã xem trước (nếu có)
    mode: str = "real"            # real: phỏng vấn thật | practice: luyện tập


@app.post("/api/interviews")
def create_interview(body: CreateIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if REQUIRE_EMAIL_VERIFICATION and not user.email_verified:
        raise HTTPException(403, f"Hãy xác minh email {user.email} trước khi phỏng vấn (kết quả được gửi tới email này). "
                                 "Mở email xác minh hoặc bấm 'Gửi lại email xác minh'.")
    cv = owned_cv(db, user, body.cv_id)
    pos = POSITION_BY_ID.get(body.position_id)
    if not pos or body.level not in LEVELS or body.company_type not in COMPANY_TYPES:
        raise HTTPException(400, "Thông tin buổi phỏng vấn không hợp lệ")
    body.language = language_for(body.company_type)  # công ty VN: tiếng Việt, công ty nước ngoài: tiếng Anh
    today = now().replace(hour=0, minute=0, second=0, microsecond=0)
    if db.query(Interview).filter(Interview.user_id == user.id, Interview.created_at >= today).count() >= MAX_INTERVIEWS_PER_DAY:
        raise HTTPException(429, f"Bạn đã đạt giới hạn {MAX_INTERVIEWS_PER_DAY} buổi phỏng vấn mỗi ngày")

    analysis = json.loads(cv.analysis_json) if cv.analysis_json else None
    if analysis and not analysis.get("confirmed"):
        raise HTTPException(409, "Bạn cần xem lại và xác nhận thông tin AI trích từ CV trước khi phỏng vấn")
    if LEVELS[body.level].get("github_required") and not (analysis or {}).get("github"):
        raise HTTPException(400, f"Cấp độ {LEVELS[body.level]['name']} yêu cầu link GitHub. Hãy thêm GitHub ở bước xác nhận CV.")
    body.mode = "practice" if body.mode == "practice" else "real"
    iv = Interview(id=str(uuid.uuid4()), user_id=user.id, position=pos["name"], position_id=pos["id"],
                   level=body.level, company_type=body.company_type, coding=body.coding, cv_id=cv.id,
                   company_name=body.company_name.strip()[:120], mode=body.mode,
                   language=body.language, jd=body.jd.strip() or pos["jd"], cv_text=cv.text,
                   match_json=json.dumps(body.match, ensure_ascii=False) if body.match else None)
    db.add(iv)
    db.commit()
    try:
        ig.start_interview(iv.id, cv=cv.text, jd=iv.jd, position=pos["name"], position_id=pos["id"],
                           level=body.level, company_type=body.company_type, language=body.language,
                           coding=body.coding, cv_profile=cv_analysis.profile_text(analysis),
                           company_name=body.company_name.strip()[:120], company_notes=body.company_notes.strip()[:2000],
                           mode=body.mode)
    except Exception as e:  # noqa: BLE001
        print("[AI]", repr(e))
        db.delete(iv)
        db.commit()
        raise HTTPException(502, AI_ERROR)
    persist(db, iv)
    return interview_payload(db, iv)


@app.get("/api/interviews")
def list_interviews(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [meta(r) for r in db.query(Interview).filter_by(user_id=user.id).order_by(Interview.created_at.desc())]


@app.get("/api/interviews/{interview_id}")
def get_interview(interview_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return interview_payload(db, get_owned(db, user, interview_id, admin_ok=True))


class AnswerIn(BaseModel):
    answer: str
    audio_id: Optional[str] = None  # file ghi âm câu trả lời (từ /api/stt)


@app.post("/api/interviews/{interview_id}/answer")
def answer(interview_id: str, body: AnswerIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    iv = get_owned(db, user, interview_id)
    if iv.status != "in_progress":
        raise HTTPException(400, "Buổi phỏng vấn đã kết thúc")
    text = body.answer.strip()[:8000]
    if not text:
        raise HTTPException(400, "Câu trả lời đang trống")
    st = live_status(db, iv)
    if not st.get("waiting"):
        raise HTTPException(409, "Hệ thống chưa sẵn sàng nhận câu trả lời. Hãy bấm Thử lại.")
    answer_seq = len(st["messages"])  # câu trả lời sẽ là tin nhắn tiếp theo
    if db.query(IntegrityEvent).filter_by(interview_id=iv.id, kind="hint_used", question_seq=st.get("question_seq")).first():
        text = f"{ig.HINT_MARK} {text}"  # câu đã xem gợi ý: hội đồng chấm tối đa 8 điểm
    try:
        ig.send_answer(iv.id, text)
    except Exception as e:  # noqa: BLE001
        print("[AI]", repr(e))
        persist(db, iv)
        attach_audio(db, iv, answer_seq, body.audio_id)
        raise HTTPException(502, AI_ERROR)
    persist(db, iv)
    attach_audio(db, iv, answer_seq, body.audio_id)
    return interview_payload(db, iv)


class IntegrityIn(BaseModel):
    kind: str          # tab_hidden | window_blur | fullscreen_exit | paste_blocked
    seconds: float = 0


INTEGRITY_KINDS = {"tab_hidden": "rời khỏi tab phỏng vấn", "window_blur": "chuyển sang cửa sổ hoặc phần mềm khác",
                   "fullscreen_exit": "thoát chế độ toàn màn hình", "paste_blocked": "cố dán nội dung vào ô trả lời",
                   "camera_off": "tắt hoặc ngắt camera", "no_face": "rời khỏi khung hình camera",
                   "multi_face": "có người khác trong khung hình", "look_away": "nhìn ra ngoài màn hình phỏng vấn",
                   "copy_blocked": "cố sao chép nội dung câu hỏi", "multi_screen": "dùng nhiều màn hình"}


@app.post("/api/interviews/{interview_id}/hint")
def get_hint(interview_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Chế độ luyện tập: xin gợi ý cho câu đang hỏi (mỗi câu một lần). Câu đã xem gợi ý tối đa 8 điểm."""
    iv = get_owned(db, user, interview_id)
    if iv.status != "in_progress" or iv.mode != "practice":
        raise HTTPException(400, "Gợi ý chỉ có ở chế độ luyện tập")
    st = live_status(db, iv)
    seq = st.get("question_seq")
    old = db.query(IntegrityEvent).filter_by(interview_id=iv.id, kind="hint_used", question_seq=seq).first()
    if old:
        return {"hint": old.question.split("\n---GỢI Ý---\n")[-1], "max_score": ig.HINT_MAX_SCORE, "again": True}
    try:
        h = ig.make_hint(iv.id)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:  # noqa: BLE001
        print("[HINT]", repr(e))
        raise HTTPException(502, AI_ERROR)
    db.add(IntegrityEvent(interview_id=iv.id, kind="hint_used", seconds=0, counted=False, question_seq=seq,
                          question=f"{st.get('question', '')[:800]}\n---GỢI Ý---\n{h['hint']}"))
    db.commit()
    return h


@app.post("/api/interviews/{interview_id}/integrity")
def report_integrity(interview_id: str, body: IntegrityIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """LUẬT GIÁM SÁT: rời tab / chuyển cửa sổ / thoát toàn màn hình (≥ INTEGRITY_MIN_SECONDS giây) là một lần vi phạm.
    Được cảnh cáo INTEGRITY_MAX_WARNINGS lần; vi phạm lần tiếp theo thì KẾT THÚC buổi phỏng vấn, kết luận Không đạt
    và gửi thông báo + email. Cố dán nội dung bị chặn và chỉ ghi nhận (không tính vi phạm)."""
    iv = get_owned(db, user, interview_id)
    if body.kind not in INTEGRITY_KINDS:
        raise HTTPException(400, "Loại sự kiện không hợp lệ")
    if iv.status != "in_progress":
        return {"terminated": iv.status == "terminated", "ignored": True}
    seconds = max(0.0, min(float(body.seconds or 0), 3600.0))
    try:
        st = ig.current_status(iv.id)
        q_seq, question = st.get("question_seq"), st.get("question", "")
    except KeyError:
        q_seq, question = None, ""
    last = (db.query(IntegrityEvent).filter_by(interview_id=iv.id, counted=True)
            .order_by(IntegrityEvent.id.desc()).first())
    before = db.query(IntegrityEvent).filter_by(interview_id=iv.id, counted=True).count()
    practice = iv.mode == "practice"  # luyện tập: chỉ nhắc nhở, không bao giờ kết thúc buổi
    counted, terminate, violations = integrity.decide(
        body.kind, seconds, (now() - last.created_at).total_seconds() if last else None,
        before, 10 ** 6 if practice else INTEGRITY_MAX_WARNINGS, INTEGRITY_MIN_SECONDS)
    db.add(IntegrityEvent(interview_id=iv.id, kind=body.kind, seconds=seconds, counted=counted,
                          question_seq=q_seq, question=question[:1000]))
    db.flush()
    if terminate:
        iv.status, iv.verdict, iv.overall_score = "terminated", "Không đạt", None
        iv.finished_at = iv.released_at = now()
        ig.delete_thread(iv.id)
        notify(db, user, f"Buổi phỏng vấn {iv.position} đã bị kết thúc",
               f"Bạn đã rời phòng phỏng vấn {violations} lần (được cảnh cáo {INTEGRITY_MAX_WARNINGS} lần). "
               "Theo quy chế, buổi phỏng vấn kết thúc và kết luận Không đạt. Bạn có thể tạo buổi mới để luyện tập lại.",
               f"/report/{iv.id}", kind="result", email=True)
        db.commit()
        return {"terminated": True, "violations": violations, "max_warnings": INTEGRITY_MAX_WARNINGS}
    db.commit()
    if practice:
        return {"terminated": False, "counted": counted, "violations": violations, "practice": True,
                "message": ("Nhắc nhở: bạn vừa rời phòng luyện tập. Ở chế độ Phỏng vấn thật, việc này bị cảnh cáo "
                            f"và lần thứ {INTEGRITY_MAX_WARNINGS + 1} sẽ kết thúc buổi.") if counted else ""}
    left = INTEGRITY_MAX_WARNINGS - violations
    msg = (f"Cảnh cáo lần {violations}/{INTEGRITY_MAX_WARNINGS}: bạn vừa {INTEGRITY_KINDS[body.kind]} ({seconds:.0f} giây). "
           + (f"Còn {left} lần cảnh cáo." if left > 0 else "Lần vi phạm tiếp theo buổi phỏng vấn sẽ bị kết thúc.")) if counted else (
           "Không được dán nội dung vào ô trả lời." if body.kind == "paste_blocked" else
           "Không được sao chép nội dung trong phòng phỏng vấn." if body.kind == "copy_blocked" else "")
    return {"terminated": False, "counted": counted, "violations": violations, "max_warnings": INTEGRITY_MAX_WARNINGS,
            "warnings_left": max(0, left), "message": msg}


class RunCodeIn(BaseModel):
    code: str


_code_runs: dict = {}  # (mã buổi, số thứ tự câu hỏi) -> số lần chạy thử
MAX_CODE_RUNS = 15


@app.post("/api/interviews/{interview_id}/run-code")
def run_code(interview_id: str, body: RunCodeIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Chạy thử code với các TEST VÍ DỤ trong sandbox (test ẩn chỉ dùng khi nộp bài). Giới hạn số lần chạy mỗi câu."""
    iv = get_owned(db, user, interview_id)
    if iv.status != "in_progress":
        raise HTTPException(400, "Buổi phỏng vấn đã kết thúc")
    st = live_status(db, iv)
    key = (iv.id, st.get("question_seq"))
    if _code_runs.get(key, 0) >= MAX_CODE_RUNS:
        raise HTTPException(429, f"Đã chạy thử {MAX_CODE_RUNS} lần cho bài này. Hãy nộp bài.")
    if not body.code.strip():
        raise HTTPException(400, "Chưa có code")
    try:
        result = ig.run_examples(iv.id, body.code[:20000])
    except ValueError as e:
        raise HTTPException(400, str(e))
    _code_runs[key] = _code_runs.get(key, 0) + 1
    return {**result, "runs_left": MAX_CODE_RUNS - _code_runs[key]}


def attach_audio(db: Session, iv: Interview, seq: int, audio_id: Optional[str]):
    if not audio_id or not re.fullmatch(r"[0-9a-f]{32}\.(webm|mp4|ogg|wav)", audio_id):
        return
    src = TMP_DIR / audio_id
    msg = db.query(Message).filter_by(interview_id=iv.id, seq=seq, role="candidate").first()
    if not src.exists() or not msg:
        return
    folder = AUDIO_DIR / iv.id
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / f"{seq}{src.suffix}"
    shutil.move(str(src), dest)
    msg.audio_path = str(dest.relative_to(STORAGE))
    db.commit()


@app.post("/api/interviews/{interview_id}/retry")
def retry(interview_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    iv = get_owned(db, user, interview_id)
    if iv.status != "in_progress" or live_status(db, iv).get("waiting"):
        return interview_payload(db, iv)  # phần chấm do worker nền tự thử lại
    try:
        ig.retry(iv.id)
    except Exception as e:  # noqa: BLE001
        print("[AI]", repr(e))
        persist(db, iv)
        raise HTTPException(502, AI_ERROR)
    persist(db, iv)
    return interview_payload(db, iv)


@app.delete("/api/interviews/{interview_id}")
def delete_interview(interview_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    iv = get_owned(db, user, interview_id, admin_ok=True)
    if iv.status == "deliberating":
        raise HTTPException(409, "Hội đồng đang chấm buổi này, hãy xoá sau khi có kết quả")
    purge_interview(db, iv)
    db.commit()
    return {"ok": True}


def purge_interview(db: Session, iv: Interview):
    """Xoá hẳn một buổi: biên bản, điểm, ghi âm, trạng thái LangGraph."""
    db.query(Message).filter_by(interview_id=iv.id).delete()
    db.query(Score).filter_by(interview_id=iv.id).delete()
    db.query(IntegrityEvent).filter_by(interview_id=iv.id).delete()
    shutil.rmtree(AUDIO_DIR / iv.id, ignore_errors=True)
    try:
        ig.delete_thread(iv.id)
    except Exception as e:  # noqa: BLE001
        print("[Xoá]", repr(e))
    db.delete(iv)


def notify(db: Session, user: User, title: str, body: str = "", link: str = "", kind: str = "info", email: bool = False):
    """Tạo thông báo trên web (chuông); email=True thì gửi thêm email nếu người dùng bật nhận email."""
    db.add(Notification(user_id=user.id, kind=kind, title=title[:200], body=body, link=link[:300]))
    if email and user.email_notify is not False and user.email:
        try:
            mailer.send_notice(user.email, user.full_name, title, body, link, tag=f"notice-{user.id}-{int(now().timestamp())}")
        except Exception as e:  # noqa: BLE001
            print("[MAIL] Thông báo lỗi:", repr(e))


def folder_size(path: Path) -> int:
    return sum(f.stat().st_size for f in path.rglob("*") if f.is_file()) if path.exists() else 0


# ================================================================ Ghi âm
@app.get("/api/interviews/{interview_id}/audio/{seq}")
async def message_audio(interview_id: str, seq: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Giọng agent (tạo một lần rồi lưu lại) hoặc ghi âm câu trả lời của ứng viên."""
    iv = get_owned(db, user, interview_id)
    msg = db.query(Message).filter_by(interview_id=iv.id, seq=seq).first()
    if not msg:
        raise HTTPException(404, "Không có tin nhắn này")
    if msg.audio_path and (STORAGE / msg.audio_path).exists():
        return FileResponse(STORAGE / msg.audio_path)
    if msg.role != "agent":
        raise HTTPException(404, "Câu trả lời này được gõ phím, không có ghi âm")
    try:
        audio = await voice.synthesize(msg.content[:3000], msg.agent,
                                       "en" if msg.kind == "language_check" else (iv.language or "vi"))
    except ImportError:
        raise HTTPException(501, "Chưa cài edge-tts. Chạy: pip install edge-tts")
    except Exception as e:  # noqa: BLE001
        print("[TTS]", repr(e))
        raise HTTPException(502, "Không tạo được giọng nói (Edge-TTS cần Internet)")
    folder = AUDIO_DIR / iv.id
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / f"{seq}.mp3"
    dest.write_bytes(audio)
    msg.audio_path = str(dest.relative_to(STORAGE))
    db.commit()
    return FileResponse(dest, media_type="audio/mpeg")


class TTSIn(BaseModel):
    text: str
    agent: str = "hr"
    language: str = "vi"


@app.post("/api/tts")
async def text_to_speech(body: TTSIn, user: User = Depends(current_user)):
    """Đọc câu ngắn không thuộc biên bản (vd. lời kết thúc của HR)."""
    from fastapi.responses import Response
    try:
        audio = await voice.synthesize(body.text[:500], body.agent, body.language if body.language in LANGUAGES else "vi")
    except ImportError:
        raise HTTPException(501, "Chưa cài edge-tts. Chạy: pip install edge-tts")
    except Exception as e:  # noqa: BLE001
        print("[TTS]", repr(e))
        raise HTTPException(502, "Không tạo được giọng nói (Edge-TTS cần Internet)")
    return Response(content=audio, media_type="audio/mpeg")


@app.post("/api/stt")
def speech_to_text(audio: UploadFile = File(...), language: str = Form("vi"), user: User = Depends(current_user)):
    data = audio.file.read()
    if len(data) < 1000:
        raise HTTPException(400, "File ghi âm quá ngắn")
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(400, "File ghi âm quá dài")
    ext = Path(audio.filename or "").suffix.lower().lstrip(".")
    ext = ext if ext in ("webm", "mp4", "ogg", "wav") else "webm"
    audio_id = f"{uuid.uuid4().hex}.{ext}"
    (TMP_DIR / audio_id).write_bytes(data)  # giữ lại để gắn vào câu trả lời
    try:
        text = voice.transcribe(data, audio_id, language if language in LANGUAGES else "vi")
    except ImportError:
        raise HTTPException(501, "Chưa cài faster-whisper. Chạy: pip install faster-whisper")
    except Exception as e:  # noqa: BLE001
        print("[STT]", repr(e))
        raise HTTPException(500, "Không nhận dạng được giọng nói, hãy thử lại hoặc gõ phím")
    return {"text": text, "audio_id": audio_id}


# ================================================================ Lộ trình cải thiện
@app.get("/api/improvement")
def improvement_plan(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Theo dõi năng lực qua các buổi đã công bố kết quả, chọn năng lực cần luyện, gợi ý câu luyện tập."""
    rows = (db.query(Interview)
            .filter(Interview.user_id == user.id, Interview.status == "done", Interview.released_at.isnot(None))
            .order_by(Interview.created_at).all())
    sessions = [{"id": iv.id, "created_at": iso(iv.created_at), "position": iv.position, "position_id": iv.position_id,
                 "level": iv.level, "company_type": iv.company_type, "cv_id": iv.cv_id,
                 "overall_score": iv.overall_score, "verdict": iv.verdict,
                 "report": json.loads(iv.report_json) if iv.report_json else None} for iv in rows]
    plan = improvement.build(sessions)
    last = plan["readiness"] or {}
    for f in plan["focus"]:  # câu luyện tập từ kho tri thức (có ý chính đáp án và nguồn)
        agent = f["agent"] if f["agent"] in ("hr", "tech_lead", "manager") else "tech_lead"
        refs = rag.retrieve(agent, f["competency"], last.get("position_id") or "frontend", last.get("level") or "fresher", k=3)
        f["practice_questions"] = [{"q": r["q"], "key_points": r.get("key_points", []), "source": r.get("source", "")}
                                   for r in refs]
    return plan


# ================================================================ Tiến bộ
@app.get("/api/progress")
def progress(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = (db.query(Interview)
            .filter(Interview.user_id == user.id, Interview.status == "done", Interview.released_at.isnot(None))
            .order_by(Interview.created_at).all())
    out = []
    for iv in rows:
        report = json.loads(iv.report_json or "{}")
        scores = report.get("agent_scores", {})
        out.append({**meta(iv),
                    "by_agent": {a["key"]: (scores.get(a["key"]) or {}).get("final") for a in AGENTS},
                    "competencies": report.get("competency_scores", [])})
    return out


# ================================================================ Hồ sơ CV: đổi tên, CV mẫu
class RenameIn(BaseModel):
    filename: str


@app.patch("/api/cvs/{cv_id}")
def rename_cv(cv_id: int, body: RenameIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    cv = owned_cv(db, user, cv_id)
    name = body.filename.strip()[:255]
    if not name:
        raise HTTPException(400, "Tên CV không được để trống")
    cv.filename = name
    db.commit()
    return cv_out(cv)


@app.get("/api/sample-cvs")
def sample_cvs(user: User = Depends(current_user)):
    return library.SAMPLE_CVS


@app.post("/api/sample-cvs/{sample_id}/use")
def use_sample_cv(sample_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Sao chép CV mẫu vào hồ sơ của người dùng để phỏng vấn thử (không cần file PDF)."""
    sample = library.SAMPLE_CV_BY_ID.get(sample_id)
    if not sample:
        raise HTTPException(404, "Không tìm thấy CV mẫu")
    doc = CVDocument(user_id=user.id, filename=f"[Mẫu] {sample['title']}"[:255], text=sample["text"])
    try:
        doc.analysis_json = json.dumps(cv_analysis.analyze_cv(sample["text"]), ensure_ascii=False)
    except Exception as e:  # noqa: BLE001
        print("[CV]", repr(e))
    db.add(doc)
    db.commit()
    return cv_out(doc, full=True)


# ================================================================ Thư viện công ty + JD
@app.get("/api/companies")
def list_companies(region: str = "", type: str = "", position: str = "", user: User = Depends(current_user)):
    out = []
    for c in library.COMPANIES:
        if region and c["region"] != region:
            continue
        if type and c["type"] != type:
            continue
        if position and not any(j["position_id"] == position for j in c["jobs"]):
            continue
        out.append(library.company_summary(c))
    return out


@app.get("/api/companies/{company_id}")
def get_company(company_id: str, user: User = Depends(current_user)):
    c = library.COMPANY_BY_ID.get(company_id)
    if not c:
        raise HTTPException(404, "Không tìm thấy công ty")
    return {**c, "type_name": COMPANY_TYPES[c["type"]]["name"], "language": language_for(c["type"]),
            "showcase": [s["id"] for s in library.SHOWCASE if s["company_id"] == c["id"]]}


# ================================================================ Phỏng vấn mẫu + thành tích
ACHIEVEMENT_SCORE = 8.0


@app.get("/api/showcase")
def list_showcase(user: User = Depends(current_user), db: Session = Depends(get_db)):
    samples = [{k: s[k] for k in ("id", "title", "company_id", "position", "level", "language", "verdict", "score", "summary")}
               | {"company": library.COMPANY_BY_ID[s["company_id"]]["name"], "turns": len(s["messages"])}
               for s in library.SHOWCASE]
    mine = (db.query(Interview)
            .filter(Interview.user_id == user.id, Interview.status == "done", Interview.released_at.isnot(None),
                    Interview.overall_score >= ACHIEVEMENT_SCORE)
            .order_by(Interview.overall_score.desc()).limit(10).all())
    return {"samples": samples, "achievements": [meta(iv) for iv in mine], "achievement_score": ACHIEVEMENT_SCORE}


@app.get("/api/showcase/{sample_id}")
def get_showcase(sample_id: str, user: User = Depends(current_user)):
    s = library.SHOWCASE_BY_ID.get(sample_id)
    if not s:
        raise HTTPException(404, "Không tìm thấy buổi mẫu")
    return {**s, "company": library.company_summary(library.COMPANY_BY_ID[s["company_id"]])}


@app.get("/api/showcase/{sample_id}/audio/{index}")
async def showcase_audio(sample_id: str, index: int, user: User = Depends(current_user)):
    s = library.SHOWCASE_BY_ID.get(sample_id)
    if not s or not 0 <= index < len(s["messages"]):
        raise HTTPException(404, "Không có lời thoại này")
    folder = STORAGE / "showcase"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{sample_id}-{index}.mp3"
    if not path.exists():  # tạo giọng lần đầu rồi lưu lại
        m = s["messages"][index]
        agent = s.get("candidate_voice", "candidate_m") if m["agent"] == "candidate" else m["agent"]
        try:
            path.write_bytes(await voice.synthesize(m["content"], agent, s["language"]))
        except ImportError:
            raise HTTPException(501, "Chưa cài edge-tts. Chạy: pip install edge-tts")
        except Exception as e:  # noqa: BLE001
            print("[TTS]", repr(e))
            raise HTTPException(502, "Không tạo được giọng nói (Edge-TTS cần Internet)")
    return FileResponse(path, media_type="audio/mpeg")


# ================================================================ Trang chủ
@app.get("/api/dashboard")
def dashboard(user: User = Depends(current_user), db: Session = Depends(get_db)):
    done = progress(user, db)
    scores = [p["overall_score"] for p in done if p.get("overall_score") is not None]
    pending = (db.query(Interview).filter(Interview.user_id == user.id, Interview.status.notin_(["done", "terminated", "expired"]))
               .order_by(Interview.created_at.desc()).limit(5).all())
    latest_cv = db.query(CVDocument).filter_by(user_id=user.id).order_by(CVDocument.created_at.desc()).first()
    suggested = []
    if latest_cv and latest_cv.analysis_json:
        suggested = json.loads(latest_cv.analysis_json).get("suggested_positions", [])
    companies = [library.company_summary(c) for c in library.COMPANIES
                 if not suggested or any(j["position_id"] in suggested for j in c["jobs"])][:4]
    return {
        "cv_count": db.query(CVDocument).filter_by(user_id=user.id).count(),
        "done_count": len(done),
        "pass_count": sum(p["verdict"] == "Đạt" for p in done),
        "last_score": scores[-1] if scores else None,
        "best_score": max(scores) if scores else None,
        "weak_competencies": (done[-1]["competencies"][:3] if done else []),
        "pending": [meta(iv) for iv in pending],
        "suggested_positions": suggested,
        "companies": companies,
        "achievements": sum(1 for x in scores if x >= ACHIEVEMENT_SCORE),
    }


# ================================================================ Giao diện công khai (web động)
@app.get("/api/site")
def site():
    """Thương hiệu, màu, tên hội đồng, nội dung các khối trang giới thiệu. Không cần đăng nhập."""
    return content.get("site")


# ================================================================ Quản trị
@app.get("/api/admin/stats")
def admin_stats(admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    ivs = db.query(Interview).all()
    done = [iv for iv in ivs if iv.status == "done" and iv.overall_score is not None]
    today = now().date()
    days = [(today - dt.timedelta(days=i)) for i in range(13, -1, -1)]
    per_day = {d: 0 for d in days}
    for iv in ivs:
        if iv.created_at and iv.created_at.date() in per_day:
            per_day[iv.created_at.date()] += 1
    by_pos: dict = {}
    for iv in done:
        p = by_pos.setdefault(iv.position, {"position": iv.position, "count": 0, "pass": 0, "total": 0.0})
        p["count"] += 1
        p["pass"] += iv.verdict == "Đạt"
        p["total"] += iv.overall_score
    return {
        "users": db.query(User).count(),
        "locked_users": db.query(User).filter(User.is_active == False).count(),  # noqa: E712 (SQL Server không hỗ trợ IS 0)
        "interviews": len(ivs),
        "in_progress": sum(iv.status == "in_progress" for iv in ivs),
        "awaiting": sum(iv.status in ("deliberating", "awaiting") or (iv.status == "done" and not iv.released_at) for iv in ivs),
        "done": len(done),
        "pass_rate": round(100 * sum(iv.verdict == "Đạt" for iv in done) / len(done)) if done else None,
        "avg_score": round(sum(iv.overall_score for iv in done) / len(done), 1) if done else None,
        "cvs": db.query(CVDocument).count(),
        "audio_bytes": folder_size(AUDIO_DIR),
        "audio_retention_days": AUDIO_RETENTION_DAYS,
        "per_day": [{"date": d.isoformat(), "count": per_day[d]} for d in days],
        "by_position": [{**p, "avg": round(p["total"] / p["count"], 1)} for p in by_pos.values()],
        "content": {k: (len(v) if isinstance(v := content.get(k), list) else None) for k in content.KEYS},
    }


@app.get("/api/admin/users")
def admin_users(q: str = "", admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    query = db.query(User)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter((User.username.like(like)) | (User.full_name.like(like)) | (User.email.like(like)))
    out = []
    for u in query.order_by(User.created_at.desc()).limit(500):
        n = db.query(Interview).filter_by(user_id=u.id).count()
        out.append({**user_out(u), "created_at": iso(u.created_at), "interviews": n})
    return out


class UserPatch(BaseModel):
    role: Optional[str] = None
    is_active: Optional[bool] = None
    full_name: Optional[str] = None
    email: Optional[str] = None
    email_verified: Optional[bool] = None  # admin xác nhận thủ công (vd. người dùng không nhận được email)


@app.patch("/api/admin/users/{user_id}")
def admin_update_user(user_id: int, body: UserPatch, admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "Không tìm thấy người dùng")
    if u.id == admin.id and (body.role not in (None, "admin") or body.is_active is False):
        raise HTTPException(400, "Không thể tự khoá hoặc tự bỏ quyền quản trị của chính mình")
    if body.role is not None:
        if body.role not in ("candidate", "admin"):
            raise HTTPException(400, "Vai trò không hợp lệ")
        u.role = body.role
    if body.is_active is not None:
        u.is_active = body.is_active
        if not body.is_active:
            u.token = None  # đăng xuất ngay
    if body.full_name is not None and body.full_name.strip():
        u.full_name = body.full_name.strip()[:100]
    if body.email is not None:
        if not EMAIL_RE.match(body.email.strip().lower()):
            raise HTTPException(400, "Email không hợp lệ")
        new_email = body.email.strip().lower()
        if new_email != (u.email or "").lower():
            u.email, u.email_verified = new_email, False
    if body.email_verified is not None:
        u.email_verified = body.email_verified
    db.commit()
    return user_out(u)


@app.post("/api/admin/users/{user_id}/reset-password")
def admin_reset_password(user_id: int, admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    import secrets
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "Không tìm thấy người dùng")
    temp = secrets.token_urlsafe(6)
    u.password_hash, u.token = hash_password(temp), None
    db.commit()
    return {"temporary_password": temp}


@app.get("/api/admin/interviews")
def admin_interviews(q: str = "", admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    rows = db.query(Interview, User).join(User, Interview.user_id == User.id).order_by(Interview.created_at.desc()).limit(500).all()
    out = []
    for iv, u in rows:
        if q and q.lower() not in f"{iv.position} {iv.company_name or ''} {u.full_name} {u.username}".lower():
            continue
        m = meta(iv)
        # admin thấy cả điểm đã chấm nhưng chưa công bố
        out.append({**m, "verdict": iv.verdict, "overall_score": iv.overall_score, "status_raw": iv.status,
                    "user": {"id": u.id, "full_name": u.full_name, "username": u.username}})
    return out


@app.get("/api/admin/content/{key}")
def admin_get_content(key: str, admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    if key not in content.KEYS:
        raise HTTPException(404, "Không có loại nội dung này")
    row = db.get(SiteContent, key)
    return {"key": key, "value": content.get(key), "customized": row is not None,
            "updated_at": iso(row.updated_at) if row else None}


class ContentIn(BaseModel):
    value: object


@app.put("/api/admin/content/{key}")
def admin_save_content(key: str, body: ContentIn, admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    try:
        value = content.save(db, key, body.value, admin.id)
    except content.Invalid as e:
        raise HTTPException(400, str(e))
    except (KeyError, TypeError, ValueError) as e:
        raise HTTPException(400, f"Dữ liệu không hợp lệ: {e}")
    return {"key": key, "value": value, "customized": True, "updated_at": iso(now())}


@app.post("/api/admin/content/{key}/reset")
def admin_reset_content(key: str, admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    if key not in content.KEYS:
        raise HTTPException(404, "Không có loại nội dung này")
    return {"key": key, "value": content.reset(db, key), "customized": False, "updated_at": None}


# ================================================================ Ảnh / video hội đồng (admin thay người trên web)
AGENT_MEDIA_DIR = STORAGE / "agent_media"
MEDIA_SLOTS = {"photo": {".jpg", ".jpeg", ".png", ".webp"}, "idle": {".mp4", ".webm"},
               "talk": {".mp4", ".webm"}, "think": {".mp4", ".webm"}}
MEDIA_MAX_MB = 40
MEDIA_NAME = re.compile(r"^(hr|tech_lead|manager)-(photo|idle|talk|think)-\d+\.(jpg|jpeg|png|webp|mp4|webm)$")


@app.post("/api/admin/agent-media/{agent_key}/{slot}")
def upload_agent_media(agent_key: str, slot: str, file: UploadFile = File(...), admin: User = Depends(admin_user)):
    """Tải ảnh đại diện hoặc clip (nghe / nói / ghi chép) cho một thành viên hội đồng. Trả về đường dẫn để lưu vào Giao diện."""
    if agent_key not in ("hr", "tech_lead", "manager") or slot not in MEDIA_SLOTS:
        raise HTTPException(400, "Thành viên hoặc loại tệp không hợp lệ")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in MEDIA_SLOTS[slot]:
        raise HTTPException(400, f"Chỉ nhận tệp {', '.join(sorted(MEDIA_SLOTS[slot]))}")
    data = file.file.read(MEDIA_MAX_MB * 1024 * 1024 + 1)
    if len(data) > MEDIA_MAX_MB * 1024 * 1024:
        raise HTTPException(400, f"Tệp quá lớn (tối đa {MEDIA_MAX_MB} MB)")
    if not data:
        raise HTTPException(400, "Tệp rỗng")
    AGENT_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    name = f"{agent_key}-{slot}-{int(now().timestamp() * 1000)}{ext}"
    (AGENT_MEDIA_DIR / name).write_bytes(data)
    return {"url": f"/api/agent-media/{name}"}


@app.get("/api/agent-media/{name}")
def agent_media(name: str):
    if not MEDIA_NAME.match(name) or not (AGENT_MEDIA_DIR / name).is_file():
        raise HTTPException(404, "Không có tệp này")
    return FileResponse(AGENT_MEDIA_DIR / name, headers={"Cache-Control": "public, max-age=31536000, immutable"})


# ================================================================ Tài khoản của tôi (hồ sơ, mật khẩu, dữ liệu)
class ProfileIn(BaseModel):
    full_name: str
    email: str
    email_notify: Optional[bool] = None


@app.patch("/api/auth/me")
def update_me(body: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    if not body.full_name.strip():
        raise HTTPException(400, "Hãy nhập họ tên")
    if not EMAIL_RE.match(email):
        raise HTTPException(400, "Email không hợp lệ (dùng để nhận kết quả phỏng vấn)")
    changed = email != (user.email or "").lower()
    user.full_name, user.email = body.full_name.strip()[:100], email
    if body.email_notify is not None:
        user.email_notify = body.email_notify
    if changed:  # email mới phải xác minh lại; mã gửi tới email cũ tự hết hiệu lực
        user.email_verified = False
        db.flush()
        account.send_verification(db, user)
    db.commit()
    return user_out(user)


class PasswordIn(BaseModel):
    old_password: str
    new_password: str


@app.post("/api/auth/change-password")
def change_password(body: PasswordIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not verify_password(body.old_password, user.password_hash):
        raise HTTPException(400, "Mật khẩu hiện tại không đúng")
    if len(body.new_password) < 6:
        raise HTTPException(400, "Mật khẩu mới tối thiểu 6 ký tự")
    user.password_hash = hash_password(body.new_password)
    user.token, user.token_created_at = new_token(), now()  # đăng xuất các thiết bị khác
    notify(db, user, "Mật khẩu đã được thay đổi", "Nếu không phải bạn thực hiện, hãy liên hệ quản trị viên ngay.",
           "/account", kind="account", email=True)
    db.commit()
    return {"token": user.token, "user": user_out(user)}


@app.get("/api/me/storage")
def my_storage(user: User = Depends(current_user), db: Session = Depends(get_db)):
    ivs = db.query(Interview).filter_by(user_id=user.id).all()
    cvs = db.query(CVDocument).filter_by(user_id=user.id).all()
    audio = sum(folder_size(AUDIO_DIR / iv.id) for iv in ivs)
    text = sum(len((c.text or "").encode()) + len((c.analysis_json or "").encode()) for c in cvs)
    text += sum(len((iv.report_json or "").encode()) for iv in ivs)
    text += sum(len((m.content or "").encode()) for m in db.query(Message).filter(Message.interview_id.in_([iv.id for iv in ivs])).all()) if ivs else 0
    return {"created_at": iso(user.created_at), "cvs": len(cvs), "interviews": len(ivs),
            "audio_bytes": audio, "text_bytes": text, "audio_retention_days": AUDIO_RETENTION_DAYS}


@app.get("/api/me/export")
def my_export(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Tải về toàn bộ dữ liệu của chính mình (JSON): hồ sơ, CV, các buổi phỏng vấn, biên bản, báo cáo."""
    from fastapi.responses import Response
    ivs = db.query(Interview).filter_by(user_id=user.id).order_by(Interview.created_at).all()
    data = {
        "exported_at": iso(now()),
        "account": {k: v for k, v in user_out(user).items() if k != "is_active"} | {"created_at": iso(user.created_at)},
        "cvs": [{"filename": c.filename, "created_at": iso(c.created_at), "text": c.text,
                 "analysis": json.loads(c.analysis_json) if c.analysis_json else None}
                for c in db.query(CVDocument).filter_by(user_id=user.id).all()],
        "interviews": [{**meta(iv), "jd": iv.jd, "messages": db_messages(db, iv),
                        "report": json.loads(iv.report_json) if iv.report_json and iv.released_at else None} for iv in ivs],
    }
    body = json.dumps(data, ensure_ascii=False, indent=2).encode()
    return Response(body, media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="du-lieu-{user.username}.json"'})


class DeleteMeIn(BaseModel):
    password: str


@app.post("/api/me/delete")
def delete_me(body: DeleteMeIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Xoá tài khoản và TOÀN BỘ dữ liệu: CV, buổi phỏng vấn, biên bản, điểm, ghi âm. Không khôi phục được."""
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(400, "Mật khẩu không đúng")
    if user.role == "admin" and db.query(User).filter_by(role="admin").count() <= 1:
        raise HTTPException(400, "Bạn là quản trị viên duy nhất. Hãy cấp quyền cho người khác trước khi xoá tài khoản.")
    for iv in db.query(Interview).filter_by(user_id=user.id).all():
        if iv.status == "deliberating":
            raise HTTPException(409, "Hội đồng đang chấm một buổi của bạn, hãy xoá sau khi có kết quả")
        purge_interview(db, iv)
    db.query(CVDocument).filter_by(user_id=user.id).delete()
    db.query(Notification).filter_by(user_id=user.id).delete()
    db.query(SiteContent).filter_by(updated_by=user.id).update({SiteContent.updated_by: None})
    db.delete(user)
    db.commit()
    return {"ok": True}


@app.delete("/api/admin/users/{user_id}")
def admin_delete_user(user_id: int, admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    """Admin xoá hẳn một tài khoản cùng toàn bộ dữ liệu (vd. theo yêu cầu của người dùng)."""
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "Không tìm thấy người dùng")
    if u.id == admin.id:
        raise HTTPException(400, "Không thể tự xoá tài khoản của mình ở đây")
    for iv in db.query(Interview).filter_by(user_id=u.id).all():
        purge_interview(db, iv)
    db.query(CVDocument).filter_by(user_id=u.id).delete()
    db.query(Notification).filter_by(user_id=u.id).delete()
    db.query(SiteContent).filter_by(updated_by=u.id).update({SiteContent.updated_by: None})
    db.delete(u)
    db.commit()
    return {"ok": True}


# ================================================================ Thông báo (chuông trên web)
def notif_out(n: Notification) -> dict:
    return {"id": n.id, "kind": n.kind, "title": n.title, "body": n.body, "link": n.link,
            "created_at": iso(n.created_at), "read": n.read_at is not None}


@app.get("/api/notifications")
def my_notifications(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(Notification).filter_by(user_id=user.id).order_by(Notification.created_at.desc()).limit(30).all()
    unread = db.query(Notification).filter(Notification.user_id == user.id, Notification.read_at.is_(None)).count()
    return {"unread": unread, "items": [notif_out(n) for n in rows]}


class ReadIn(BaseModel):
    id: Optional[int] = None  # bỏ trống = đánh dấu tất cả đã đọc


@app.post("/api/notifications/read")
def read_notifications(body: ReadIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = db.query(Notification).filter(Notification.user_id == user.id, Notification.read_at.is_(None))
    if body.id:
        q = q.filter(Notification.id == body.id)
    q.update({Notification.read_at: now()}, synchronize_session=False)
    db.commit()
    return {"ok": True}


class BroadcastIn(BaseModel):
    title: str
    body: str = ""
    link: str = ""
    audience: str = "all"   # all | candidates | admins
    email: bool = False


@app.post("/api/admin/notify")
def admin_broadcast(body: BroadcastIn, admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    """Quản trị viên gửi thông báo tới người dùng (trên web, có thể kèm email)."""
    if not body.title.strip():
        raise HTTPException(400, "Hãy nhập tiêu đề thông báo")
    q = db.query(User).filter(or_(User.is_active.is_(None), User.is_active == True))  # noqa: E712
    if body.audience == "candidates":
        q = q.filter(User.role != "admin")
    elif body.audience == "admins":
        q = q.filter(User.role == "admin")
    users = q.all()
    for u in users:
        notify(db, u, body.title.strip(), body.body.strip(), body.link.strip(), kind="announcement", email=body.email)
    db.commit()
    return {"sent": len(users)}


@app.get("/api/admin/notifications")
def admin_sent(admin: User = Depends(admin_user), db: Session = Depends(get_db)):
    """Các thông báo chung đã gửi (gộp theo tiêu đề và thời điểm)."""
    rows = (db.query(Notification).filter_by(kind="announcement").order_by(Notification.created_at.desc()).limit(500).all())
    groups: dict = {}
    for n in rows:
        key = (n.title, n.created_at.strftime("%Y-%m-%d %H:%M"))
        g = groups.setdefault(key, {"title": n.title, "body": n.body, "link": n.link, "created_at": iso(n.created_at), "recipients": 0, "read": 0})
        g["recipients"] += 1
        g["read"] += n.read_at is not None
    return list(groups.values())[:50]
