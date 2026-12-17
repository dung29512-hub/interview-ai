"""Cấu hình chung, đọc từ file .env"""
import os

from dotenv import load_dotenv

load_dotenv()

# LLM: gemini (mặc định) | openai | ollama
LLM_PROVIDER = os.getenv("LLM_PROVIDER", "gemini").lower()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")

# Nhịp buổi phỏng vấn: số câu CHÍNH của mỗi thành viên co giãn theo thời gian
INTERVIEW_MINUTES = float(os.getenv("INTERVIEW_MINUTES", "18"))   # thời lượng mục tiêu (15-20 phút)
MIN_Q_PER_AGENT = int(os.getenv("MIN_Q_PER_AGENT", "2"))
MAX_Q_PER_AGENT = int(os.getenv("MAX_Q_PER_AGENT", "4"))
QUESTIONS_PER_AGENT = MAX_Q_PER_AGENT  # giữ tên cũ cho tương thích
# Ngưỡng đạt mặc định; thực tế lấy theo cấp độ ứng tuyển trong agents.LEVELS
PASS_SCORE = float(os.getenv("PASS_SCORE", "6.5"))
KNOCKOUT_SCORE = int(os.getenv("KNOCKOUT_SCORE", "3"))  # tiêu chí <= mức này là "điểm liệt"
MIN_ANSWER_WORDS = int(os.getenv("MIN_ANSWER_WORDS", "12"))  # trả lời ngắn hơn -> hỏi sâu

# Mặc định SQLite để chạy được ngay; đổi sang MySQL trong .env
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./interview.db")

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "small")  # tiny | base | small | medium
USE_CHROMA = os.getenv("USE_CHROMA", "1") == "1"

# ---- Gửi kết quả qua email ----
# Thời gian từ lúc phỏng vấn xong đến lúc gửi kết quả (thực tế vài ngày; demo để vài phút)
RESULT_DELAY_MINUTES = float(os.getenv("RESULT_DELAY_MINUTES", "2"))
SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
MAIL_FROM = os.getenv("MAIL_FROM", SMTP_USER)
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")

# ---- Chấm lần 2 (moderation) ----
# Hai lần chấm lệch quá mức này (hoặc khác kết luận) -> giám khảo trưởng phân xử
MODERATION_TOLERANCE = float(os.getenv("MODERATION_TOLERANCE", "1.0"))
# Giám khảo lần 2 nên dùng MODEL KHÁC lần 1 để giảm sai lệch chung của một model (để trống = dùng model chung)
EXAMINER_PROVIDER = os.getenv("EXAMINER_PROVIDER", "")
EXAMINER_MODEL = os.getenv("EXAMINER_MODEL", "")

# ---- Thời gian trả lời (giây, 0 = không giới hạn) ----
QUESTION_TIME_LIMIT = int(os.getenv("QUESTION_TIME_LIMIT", "180"))
CODING_TIME_LIMIT = int(os.getenv("CODING_TIME_LIMIT", "600"))

# ---- Ghi âm ----
STORAGE_DIR = os.getenv("STORAGE_DIR", "storage")
AUDIO_RETENTION_DAYS = int(os.getenv("AUDIO_RETENTION_DAYS", "30"))  # tự xoá ghi âm cũ

# ---- Bảo vệ hệ thống ----
MAX_INTERVIEWS_PER_DAY = int(os.getenv("MAX_INTERVIEWS_PER_DAY", "10"))  # kiểm soát chi phí API
MAX_CV_MB = float(os.getenv("MAX_CV_MB", "5"))
TOKEN_DAYS = int(os.getenv("TOKEN_DAYS", "7"))  # phiên đăng nhập hết hạn sau N ngày

# Tên hiển thị trong email (đặt giống BRAND ở frontend/src/constants.js)
APP_NAME = os.getenv("APP_NAME", "Interview Lab")

# ---- Chạy code ứng viên (xem sandbox.py) ----
# auto: dùng Docker nếu có | docker | local (CHỈ khi phát triển, không cô lập) | off: chỉ AI nhận xét
SANDBOX_MODE = os.getenv("SANDBOX_MODE", "auto").lower()
SANDBOX_TIMEOUT = int(os.getenv("SANDBOX_TIMEOUT", "10"))  # giây cho cả lần chạy

# ---- Xác minh email và quên mật khẩu ----
REQUIRE_EMAIL_VERIFICATION = os.getenv("REQUIRE_EMAIL_VERIFICATION", "1") == "1"  # phải xác minh email mới phỏng vấn
VERIFY_TOKEN_HOURS = int(os.getenv("VERIFY_TOKEN_HOURS", "24"))
RESET_TOKEN_MINUTES = int(os.getenv("RESET_TOKEN_MINUTES", "30"))
RESET_MAX_PER_HOUR = int(os.getenv("RESET_MAX_PER_HOUR", "3"))

# ---- Bộ lọc câu hỏi: AI kiểm duyệt câu hỏi trước khi tới ứng viên (1 = bật; kiểm tra bằng code luôn bật) ----
QUESTION_REVIEW = os.getenv("QUESTION_REVIEW", "1") == "1"

# ---- Giám sát gian lận: số lần CẢNH CÁO; vi phạm lần tiếp theo thì kết thúc buổi phỏng vấn ----
INTEGRITY_MAX_WARNINGS = int(os.getenv("INTEGRITY_MAX_WARNINGS", "3"))
INTEGRITY_MIN_SECONDS = float(os.getenv("INTEGRITY_MIN_SECONDS", "2"))  # rời phòng ngắn hơn mức này (bấm nhầm) thì chỉ ghi nhận
