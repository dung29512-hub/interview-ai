"""
Cơ sở dữ liệu với SQLAlchemy: MySQL, SQL Server hoặc SQLite (đổi DATABASE_URL trong .env).
Dùng Unicode/UnicodeText để SQL Server lưu tiếng Việt bằng NVARCHAR.
"""
import datetime as dt

from sqlalchemy import (Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Unicode,
                        UnicodeText, create_engine, inspect, text)
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.orm import declarative_base, sessionmaker

from config import DATABASE_URL

LongText = UnicodeText().with_variant(LONGTEXT(), "mysql")

_connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, pool_pre_ping=True, connect_args=_connect_args)
SessionLocal = sessionmaker(bind=engine, autoflush=False)
Base = declarative_base()


def now():
    return dt.datetime.now()


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    username = Column(Unicode(50), unique=True, nullable=False)
    password_hash = Column(Unicode(255), nullable=False)
    full_name = Column(Unicode(100), nullable=False)
    email = Column(Unicode(255), nullable=False)
    role = Column(String(20), default="candidate")  # candidate | admin
    is_active = Column(Boolean, default=True)        # admin khoá tài khoản -> False
    email_notify = Column(Boolean, default=True)     # nhận thông báo chung qua email (email kết quả luôn gửi)
    email_verified = Column(Boolean, default=False)  # đã bấm đường dẫn xác minh gửi tới email
    token = Column(String(64), index=True)
    token_created_at = Column(DateTime)  # phiên đăng nhập hết hạn sau TOKEN_DAYS ngày
    created_at = Column(DateTime, default=now)


class AuthToken(Base):
    """Mã dùng một lần gửi qua email: xác minh email, đặt lại mật khẩu.
    Chỉ lưu MÃ BĂM SHA-256 (lộ CSDL cũng không dùng được mã), có hạn dùng, dùng xong đánh dấu used_at."""
    __tablename__ = "auth_tokens"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    purpose = Column(String(20), nullable=False)        # verify_email | reset_password
    token_hash = Column(String(64), unique=True, nullable=False)
    email = Column(Unicode(255), nullable=False)          # email tại thời điểm gửi (đổi email -> mã cũ vô hiệu)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=now, index=True)


class IntegrityEvent(Base):
    """Nhật ký giám sát buổi phỏng vấn: rời tab, thoát toàn màn hình, cố dán nội dung."""
    __tablename__ = "integrity_events"
    id = Column(Integer, primary_key=True)
    interview_id = Column(String(36), ForeignKey("interviews.id"), index=True, nullable=False)
    kind = Column(String(30), nullable=False)          # tab_hidden | window_blur | fullscreen_exit | paste_blocked
    seconds = Column(Float, default=0)                 # thời gian rời phòng
    counted = Column(Boolean, default=False)           # có tính là một lần vi phạm không
    question_seq = Column(Integer)
    question = Column(UnicodeText)                     # câu hỏi đang trả lời lúc xảy ra
    created_at = Column(DateTime, default=now)


class Notification(Base):
    """Thông báo trên web (chuông thông báo). Có thể kèm gửi email."""
    __tablename__ = "notifications"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    kind = Column(String(20), default="info")  # result | interview | account | announcement | info
    title = Column(Unicode(200), nullable=False)
    body = Column(UnicodeText, default="")
    link = Column(Unicode(300), default="")
    created_at = Column(DateTime, default=now, index=True)
    read_at = Column(DateTime, nullable=True)


class SiteContent(Base):
    """Nội dung động do admin sửa (xem content.py). value là JSON."""
    __tablename__ = "site_content"
    key = Column(String(40), primary_key=True)
    value = Column(LongText, nullable=False)
    updated_at = Column(DateTime, default=now)
    updated_by = Column(Integer, ForeignKey("users.id"), nullable=True)


class CVDocument(Base):
    """CV đã tải lên, lưu lại để dùng cho các lần phỏng vấn sau (mỗi lần là một phiên bản)."""
    __tablename__ = "cv_documents"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    filename = Column(Unicode(255), nullable=False)
    text = Column(LongText, nullable=False)
    analysis_json = Column(LongText)  # kết quả phân tích CV
    created_at = Column(DateTime, default=now)


class Interview(Base):
    __tablename__ = "interviews"
    id = Column(String(36), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    position = Column(Unicode(100), nullable=False)
    position_id = Column(String(30))
    level = Column(String(20), default="fresher")
    company_type = Column(String(20), default="general")
    company_name = Column(Unicode(120), default="")  # tên công ty (thư viện hoặc tự nhập)
    coding = Column(Boolean, default=False)
    cv_id = Column(Integer, ForeignKey("cv_documents.id"))
    match_json = Column(LongText)  # so khớp CV-JD (skill gap)
    language = Column(String(5), default="vi")
    jd = Column(UnicodeText)
    cv_text = Column(LongText)
    # in_progress -> deliberating (hội đồng họp ngầm) -> done (đã có kết quả) ; expired
    status = Column(String(20), default="in_progress")
    verdict = Column(Unicode(20))
    overall_score = Column(Float)
    report_json = Column(LongText)
    created_at = Column(DateTime, default=now)
    finished_at = Column(DateTime)
    result_due_at = Column(DateTime)   # thời điểm hẹn gửi kết quả
    released_at = Column(DateTime)     # thời điểm đã gửi email (công bố)
    email_status = Column(String(20))  # sent | saved (chưa cấu hình SMTP) | failed | skipped (buổi luyện tập)
    mode = Column(String(20), default="real")  # real: phỏng vấn thật | practice: luyện tập (có gợi ý, nhận xét ngay)


class Message(Base):
    __tablename__ = "messages"
    id = Column(Integer, primary_key=True)
    interview_id = Column(String(36), ForeignKey("interviews.id"), index=True, nullable=False)
    seq = Column(Integer, nullable=False)
    role = Column(String(20), nullable=False)   # agent | candidate
    agent = Column(String(20), nullable=False)  # hr | tech_lead | manager
    content = Column(UnicodeText, nullable=False)
    followup = Column(Boolean, default=False)
    kind = Column(String(20), default="normal")  # normal | coding
    audio_path = Column(Unicode(255))  # file ghi âm (giọng ứng viên hoặc giọng agent)
    created_at = Column(DateTime, default=now)


class Score(Base):
    __tablename__ = "scores"
    id = Column(Integer, primary_key=True)
    interview_id = Column(String(36), ForeignKey("interviews.id"), index=True, nullable=False)
    agent = Column(String(20), nullable=False)
    criterion = Column(Unicode(100), nullable=False)
    score = Column(Integer, nullable=False)
    reason = Column(UnicodeText)


def init_db():
    Base.metadata.create_all(engine)
    _migrate()


def _migrate():
    """Thêm cột mới vào CSDL cũ (không cần xoá dữ liệu). Tài khoản có từ trước coi như đã xác minh email."""
    # Bỏ chức năng đánh giá trải nghiệm: xoá bảng cũ nếu còn (tránh vướng khoá ngoại khi xoá người dùng)
    if inspect(engine).has_table("reviews"):
        with engine.begin() as conn:
            conn.execute(text("DROP TABLE reviews"))
        print("[DB] Đã xoá bảng reviews (không còn dùng)")
    cols = {c["name"] for c in inspect(engine).get_columns("users")}
    if "email_verified" not in cols:
        col_type = "BIT" if engine.dialect.name == "mssql" else "BOOLEAN"
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE users ADD email_verified {col_type}"))
            conn.execute(text("UPDATE users SET email_verified = 1"))
        print("[DB] Đã thêm cột users.email_verified (tài khoản cũ được coi là đã xác minh)")
    if "mode" not in {c["name"] for c in inspect(engine).get_columns("interviews")}:
        col_type = "NVARCHAR(20)" if engine.dialect.name == "mssql" else "VARCHAR(20)"
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE interviews ADD mode {col_type}"))
            conn.execute(text("UPDATE interviews SET mode = 'real'"))
        print("[DB] Đã thêm cột interviews.mode")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
