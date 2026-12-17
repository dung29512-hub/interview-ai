"""
Xác minh email và quên mật khẩu bằng MÃ DÙNG MỘT LẦN gửi qua email.

Luật an toàn:
- Mã ngẫu nhiên 256 bit (secrets.token_urlsafe(32)); CSDL chỉ lưu SHA-256 của mã.
- Có hạn dùng: xác minh email VERIFY_TOKEN_HOURS giờ, đặt lại mật khẩu RESET_TOKEN_MINUTES phút.
- Dùng một lần; dùng xong thì mọi mã cùng loại còn lại của tài khoản cũng bị vô hiệu.
- Mã gắn với email lúc gửi: đổi email thì mã cũ không dùng được.
- Quên mật khẩu: luôn trả cùng một thông báo (không tiết lộ email/tài khoản có tồn tại hay không),
  tối đa RESET_MAX_PER_HOUR email mỗi giờ cho một tài khoản.
- Đặt lại mật khẩu thành công: đăng xuất mọi thiết bị, gửi email báo đã đổi mật khẩu.
"""
import datetime as dt
import hashlib
import secrets
import time
from typing import Optional

import mailer
from config import RESET_MAX_PER_HOUR, RESET_TOKEN_MINUTES, VERIFY_TOKEN_HOURS
from db import AuthToken, User, now

VERIFY, RESET = "verify_email", "reset_password"


def _hash(raw: str) -> str:
    return hashlib.sha256((raw or "").encode()).hexdigest()


def issue(db, user: User, purpose: str, minutes: int) -> str:
    raw = secrets.token_urlsafe(32)
    db.add(AuthToken(user_id=user.id, purpose=purpose, token_hash=_hash(raw), email=user.email,
                     expires_at=now() + dt.timedelta(minutes=minutes)))
    db.flush()
    return raw


def sent_last_hour(db, user: User, purpose: str) -> int:
    since = now() - dt.timedelta(hours=1)
    return db.query(AuthToken).filter(AuthToken.user_id == user.id, AuthToken.purpose == purpose,
                                      AuthToken.created_at >= since).count()


def consume(db, raw: str, purpose: str) -> tuple[Optional[User], str]:
    """Kiểm tra và dùng mã. Trả về (user, "") hoặc (None, lý do)."""
    tok = db.query(AuthToken).filter_by(token_hash=_hash(raw), purpose=purpose).first()
    if not tok:
        return None, "Đường dẫn không hợp lệ"
    if tok.used_at:
        return None, "Đường dẫn đã được sử dụng"
    if tok.expires_at < now():
        return None, "Đường dẫn đã hết hạn, hãy yêu cầu gửi lại"
    user = db.get(User, tok.user_id)
    if not user or user.is_active is False:
        return None, "Tài khoản không tồn tại hoặc đã bị khoá"
    if (user.email or "").lower() != (tok.email or "").lower():
        return None, "Email của tài khoản đã thay đổi, đường dẫn này không còn hiệu lực"
    stamp = now()
    db.query(AuthToken).filter(AuthToken.user_id == user.id, AuthToken.purpose == purpose,
                               AuthToken.used_at.is_(None)).update({AuthToken.used_at: stamp}, synchronize_session=False)
    tok.used_at = stamp
    return user, ""


def send_verification(db, user: User) -> str:
    raw = issue(db, user, VERIFY, VERIFY_TOKEN_HOURS * 60)
    return mailer.send_action(
        user.email, user.full_name, "Xác minh địa chỉ email",
        "Bấm nút bên dưới để xác minh email của bạn. Kết quả phỏng vấn sẽ được gửi tới địa chỉ này.",
        f"/verify-email?token={raw}", "Xác minh email", f"verify-{user.id}-{int(time.time())}",
        note=f"Đường dẫn có hiệu lực {VERIFY_TOKEN_HOURS} giờ. Nếu bạn không đăng ký tài khoản, hãy bỏ qua email này.")


def send_reset(db, user: User) -> str:
    raw = issue(db, user, RESET, RESET_TOKEN_MINUTES)
    return mailer.send_action(
        user.email, user.full_name, "Đặt lại mật khẩu",
        f"Có yêu cầu đặt lại mật khẩu cho tài khoản \"{user.username}\". Bấm nút bên dưới để đặt mật khẩu mới.",
        f"/reset-password?token={raw}", "Đặt mật khẩu mới", f"reset-{user.id}-{int(time.time())}",
        note=(f"Đường dẫn có hiệu lực {RESET_TOKEN_MINUTES} phút và chỉ dùng được một lần. "
              "Nếu bạn không yêu cầu, hãy bỏ qua email này; mật khẩu hiện tại vẫn giữ nguyên."))


def can_send_reset(db, user: User) -> bool:
    return sent_last_hour(db, user, RESET) < RESET_MAX_PER_HOUR
