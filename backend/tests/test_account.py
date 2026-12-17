"""Kiểm thử xác minh email và quên mật khẩu (account.py) với SQLite trong bộ nhớ.
Cần các thư viện của backend (chạy trong venv đã pip install -r requirements.txt).
Chạy:  python tests/test_account.py   (trong thư mục backend)"""
import datetime as dt
import os
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ["DATABASE_URL"] = "sqlite:///" + os.path.join(tempfile.mkdtemp(), "t.db")
os.environ["SMTP_USER"] = os.environ["SMTP_PASSWORD"] = ""  # không gửi thật: email lưu vào outbox

import account  # noqa: E402
import mailer  # noqa: E402
from db import AuthToken, SessionLocal, User, init_db, now  # noqa: E402

mailer.OUTBOX = __import__("pathlib").Path(tempfile.mkdtemp())
links = []
_real = mailer.send_action


def capture(to, name, title, text, link, button, tag, note=""):
    links.append(link)
    return _real(to, name, title, text, link, button, tag, note)


mailer.send_action = capture
init_db()
db = SessionLocal()
u = User(username="ledung", password_hash="x", full_name="Le Dung", email="a@example.com", email_verified=False)
db.add(u)
db.commit()


def last_token():
    return links[-1].split("token=")[1]


# 1. Xác minh email: dùng một lần, chỉ lưu mã băm
account.send_verification(db, u)
db.commit()
raw = last_token()
row = db.query(AuthToken).order_by(AuthToken.id.desc()).first()
assert row.token_hash != raw and len(row.token_hash) == 64, "CSDL chỉ lưu mã băm"
user, why = account.consume(db, raw, account.VERIFY)
assert user and user.id == u.id and why == ""
db.commit()
assert account.consume(db, raw, account.VERIFY)[0] is None, "mã chỉ dùng được một lần"
assert account.consume(db, raw, account.RESET)[0] is None, "mã xác minh không dùng để đặt lại mật khẩu"
assert account.consume(db, "ma-bia", account.VERIFY)[1] == "Đường dẫn không hợp lệ"
print("A1. Xác minh email: mã dùng một lần, đúng mục đích, CSDL chỉ lưu SHA-256 OK")

# 2. Hết hạn
account.send_reset(db, u)
db.commit()
raw = last_token()
row = db.query(AuthToken).filter_by(token_hash=account._hash(raw)).first()
row.expires_at = now() - dt.timedelta(minutes=1)
db.commit()
assert "hết hạn" in account.consume(db, raw, account.RESET)[1]
print("A2. Đường dẫn đặt lại mật khẩu hết hạn thì bị từ chối OK")

# 3. Đổi email -> mã gửi tới email cũ vô hiệu
account.send_verification(db, u)
db.commit()
raw = last_token()
u.email = "b@example.com"
db.commit()
assert "thay đổi" in account.consume(db, raw, account.VERIFY)[1]
print("A3. Đổi email: mã gửi tới email cũ không dùng được OK")

# 4. Dùng một mã thì các mã cùng loại khác cũng hết hiệu lực
account.send_reset(db, u)
r1 = last_token()
account.send_reset(db, u)
r2 = last_token()
db.commit()
assert account.consume(db, r2, account.RESET)[0] is not None
db.commit()
assert account.consume(db, r1, account.RESET)[0] is None
print("A4. Đặt lại mật khẩu xong: mọi đường dẫn cũ hết hiệu lực OK")

# 5. Giới hạn số email đặt lại mật khẩu mỗi giờ
while account.can_send_reset(db, u):
    account.send_reset(db, u)
    db.commit()
assert account.sent_last_hour(db, u, account.RESET) == account.RESET_MAX_PER_HOUR
print(f"A5. Tối đa {account.RESET_MAX_PER_HOUR} email đặt lại mật khẩu mỗi giờ OK")

# 6. Tài khoản bị khoá
account.send_verification(db, u)
db.commit()
raw = last_token()
u.is_active = False
db.commit()
assert account.consume(db, raw, account.VERIFY)[0] is None
print("A6. Tài khoản bị khoá không dùng được đường dẫn OK")
db.close()
shutil.rmtree(mailer.OUTBOX, ignore_errors=True)
print("ALL ACCOUNT OK")
