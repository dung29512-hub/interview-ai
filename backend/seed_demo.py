"""
Nạp DỮ LIỆU MẪU để hệ thống trông như đã hoạt động một thời gian (dùng khi demo / chạy thử).

Chạy (trong thư mục backend, đã bật venv):
    python seed_demo.py            # tạo (hoặc tạo lại) các tài khoản mẫu và dữ liệu của họ
    python seed_demo.py --remove   # xoá toàn bộ tài khoản mẫu và dữ liệu của họ

Tài khoản mẫu:
    Quản trị viên : admin   / Admin@123
    Người dùng    : ledung  / User@123   (10 buổi phỏng vấn, 3 CV, điểm tiến bộ dần)
    Người dùng khác (minhanh, baongoc, quanghuy, ...) cũng dùng mật khẩu User@123

Dữ liệu lấy từ seed/demo_data.json (báo cáo được tạo bằng đúng code chấm điểm của hệ thống).
Ngày tháng được dời theo thời điểm chạy, nên buổi gần nhất luôn là "vài ngày trước".
Không cần API key, không gọi AI.
"""
import datetime as dt
import json
import sys
import uuid
from pathlib import Path

from auth import hash_password
from db import (AuthToken, CVDocument, IntegrityEvent, Interview, Message, Notification, Score,
                SessionLocal, User, init_db, now)

DATA = Path(__file__).with_name("seed") / "demo_data.json"
PASSWORDS = {"admin": "Admin@123"}
DEFAULT_PASSWORD = "User@123"


def remove_user(db, user: User):
    iv_ids = [i.id for i in db.query(Interview.id).filter_by(user_id=user.id)]
    if iv_ids:
        for model in (Message, Score, IntegrityEvent):
            db.query(model).filter(model.interview_id.in_(iv_ids)).delete(synchronize_session=False)
        db.query(Interview).filter(Interview.id.in_(iv_ids)).delete(synchronize_session=False)
    for model in (CVDocument, Notification, AuthToken):
        db.query(model).filter_by(user_id=user.id).delete(synchronize_session=False)
    db.delete(user)


def main():
    if not DATA.exists():
        sys.exit(f"Không tìm thấy {DATA}")
    data = json.loads(DATA.read_text(encoding="utf-8"))
    shift = now() - dt.datetime.fromisoformat(data["generated_for"])

    def t(s):
        return dt.datetime.fromisoformat(s) + shift if s else None

    init_db()
    db = SessionLocal()
    try:
        names = [u["username"] for u in data["users"]]
        old = db.query(User).filter(User.username.in_(names)).all()
        for u in old:
            remove_user(db, u)
        db.commit()
        if old:
            print(f"Đã xoá {len(old)} tài khoản mẫu cũ: {', '.join(u.username for u in old)}")
        if "--remove" in sys.argv:
            print("Xong. Đã xoá dữ liệu mẫu.")
            return

        users = {}
        for u in data["users"]:
            pw = PASSWORDS.get(u["username"], DEFAULT_PASSWORD)
            user = User(username=u["username"], password_hash=hash_password(pw), full_name=u["full_name"], email=u["email"],
                        role=u["role"], is_active=u["is_active"], email_verified=u["email_verified"], email_notify=True,
                        created_at=t(u["created_at"]))
            db.add(user)
            db.flush()
            users[u["username"]] = user

            cv_ids = []
            for cv in u["cvs"]:
                doc = CVDocument(user_id=user.id, filename=cv["filename"], text=cv["text"],
                                 analysis_json=json.dumps(cv["analysis"], ensure_ascii=False), created_at=t(cv["created_at"]))
                db.add(doc)
                db.flush()
                cv_ids.append(doc.id)

            for iv in u["interviews"]:
                iid = str(uuid.uuid4())
                cv_id = cv_ids[iv["cv_index"]] if cv_ids else None
                finished = t(iv["finished_at"])
                released = t(iv["released_at"])
                due = released or (now() + dt.timedelta(minutes=iv.get("result_due_in_minutes", 60)))
                rep = iv["report"]
                db.add(Interview(id=iid, user_id=user.id, position=iv["position"], position_id=iv["position_id"], level=iv["level"],
                                 company_type=iv["company_type"], company_name=iv["company_name"], coding=False, cv_id=cv_id,
                                 language="vi", jd=iv["jd"], cv_text=u["cvs"][iv["cv_index"]]["text"] if u["cvs"] else "",
                                 status=iv["status"], verdict=iv["verdict"], overall_score=iv["overall_score"],
                                 report_json=json.dumps(rep, ensure_ascii=False), created_at=t(iv["created_at"]),
                                 finished_at=finished, result_due_at=due, released_at=released,
                                 email_status=iv["email_status"], mode=iv["mode"]))
                db.flush()
                start = t(iv["created_at"])
                for seq, m in enumerate(iv["messages"]):
                    db.add(Message(interview_id=iid, seq=seq, role=m["role"], agent=m["agent"], content=m["content"],
                                   followup=bool(m.get("followup")), kind=m.get("kind", "normal"),
                                   created_at=start + dt.timedelta(seconds=40 * seq)))
                for agent_key, review in rep["reviews"].items():
                    for s in review["scores"]:
                        db.add(Score(interview_id=iid, agent=agent_key, criterion=s["name"], score=s["score"], reason=s.get("reason")))
                # Thông báo trên chuông như khi hệ thống chạy thật
                db.add(Notification(user_id=user.id, kind="interview", title=f"Buổi phỏng vấn {iv['position']} đã kết thúc",
                                    body="Hội đồng đang họp và chấm điểm.", link=f"/report/{iid}", created_at=finished,
                                    read_at=finished + dt.timedelta(minutes=5)))
                if released:
                    practice = iv["mode"] == "practice"
                    db.add(Notification(user_id=user.id, kind="result",
                                        title=f"Đã có kết quả {'buổi luyện tập' if practice else 'phỏng vấn'} {iv['position']}",
                                        body=f"Kết luận: {iv['verdict']}, {iv['overall_score']} điểm.", link=f"/report/{iid}",
                                        created_at=released, read_at=None if released > now() - dt.timedelta(days=4) else released + dt.timedelta(hours=2)))

        # Thông báo chung do quản trị viên gửi (chỉ gửi tới người đã có tài khoản lúc đó)
        for a in data["announcements"]:
            at = t(a["created_at"])
            for user in users.values():
                if user.is_active and user.created_at <= at:
                    db.add(Notification(user_id=user.id, kind="announcement", title=a["title"], body=a["body"], link=a["link"],
                                        created_at=at, read_at=at + dt.timedelta(hours=3) if at < now() - dt.timedelta(days=6) else None))
        db.commit()

        n_iv = sum(len(u["interviews"]) for u in data["users"])
        print(f"Đã tạo {len(users)} tài khoản, {sum(len(u['cvs']) for u in data['users'])} CV, {n_iv} buổi phỏng vấn, "
              f"{len(data['announcements'])} thông báo chung.")
        print("Đăng nhập thử:  admin / Admin@123  (quản trị viên)   |   ledung / User@123  (người dùng)")
    finally:
        db.close()


if __name__ == "__main__":
    main()
