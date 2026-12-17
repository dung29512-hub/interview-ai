"""Đăng ký / đăng nhập đơn giản bằng token."""
import hashlib
import hmac
import datetime as dt
import secrets

from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session

from config import TOKEN_DAYS
from db import User, get_db, now


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 100_000).hex()
    return f"{salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, digest = stored.split("$", 1)
    except ValueError:
        return False
    check = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 100_000).hex()
    return hmac.compare_digest(check, digest)


def new_token() -> str:
    return secrets.token_hex(32)


def current_user(authorization: str | None = Header(default=None), db: Session = Depends(get_db)) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Bạn chưa đăng nhập")
    user = db.query(User).filter_by(token=authorization[7:]).first()
    if not user or not user.token_created_at or now() - user.token_created_at > dt.timedelta(days=TOKEN_DAYS):
        raise HTTPException(401, "Phiên đăng nhập hết hạn, hãy đăng nhập lại")
    if user.is_active is False:
        raise HTTPException(403, "Tài khoản đã bị khoá. Liên hệ quản trị viên.")
    return user


def admin_user(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Chỉ quản trị viên mới dùng được chức năng này")
    return user
