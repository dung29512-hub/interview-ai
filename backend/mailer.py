"""
Gửi email kết quả phỏng vấn.
- Có cấu hình SMTP (Gmail + App Password) -> gửi thật.
- Chưa cấu hình -> lưu email thành file HTML trong thư mục outbox/ để xem khi demo.
"""
import html
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path

from config import APP_NAME, FRONTEND_URL, MAIL_FROM, SMTP_HOST, SMTP_PASSWORD, SMTP_PORT, SMTP_USER

OUTBOX = Path(__file__).with_name("outbox")


def _li(items) -> str:
    return "".join(f"<li>{html.escape(str(x))}</li>" for x in items or [])


TEXT = {
    "vi": {
        "subject": "[{app}] Kết quả phỏng vấn vị trí {position}",
        "pass": "Chúc mừng em! Hội đồng phỏng vấn đánh giá cao phần thể hiện của em và thống nhất kết luận <b>ĐẠT</b>.",
        "fail": ("Cảm ơn em đã dành thời gian tham gia. Rất tiếc lần này hội đồng kết luận em <b>CHƯA ĐẠT</b>. "
                 "Hy vọng những nhận xét dưới đây sẽ giúp em chuẩn bị tốt hơn cho lần sau."),
        "brand": "{app} · Hội đồng phỏng vấn", "title": "Kết quả phỏng vấn", "hello": "Chào {name},",
        "PASS": "ĐẠT", "FAIL": "CHƯA ĐẠT", "score": "Điểm tổng {score}/10 · {votes}/3 phiếu Đạt",
        "rules": "Điều kiện xét", "strengths": "Điểm mạnh", "weaknesses": "Điểm cần cải thiện",
        "button": "Xem báo cáo chi tiết",
        "note": "Báo cáo chi tiết có điểm từng câu, nhận xét của từng thành viên hội đồng và câu trả lời gợi ý.",
        "sign": "Trân trọng,<br>Trần Thị Mai – HR<br>Thay mặt hội đồng phỏng vấn",
        "footer": "Email tự động từ hệ thống luyện phỏng vấn {app}. Các thành viên hội đồng là nhân vật mô phỏng.",
    },
    "en": {
        "subject": "[{app}] Interview result – {position}",
        "pass": "Congratulations! The interview panel was impressed with your performance and agreed that you <b>PASSED</b>.",
        "fail": ("Thank you for taking the time to interview with us. Unfortunately, the panel decided that you did "
                 "<b>NOT PASS</b> this time. We hope the feedback below helps you prepare for your next interview."),
        "brand": "{app} · Interview panel", "title": "Interview result", "hello": "Dear {name},",
        "PASS": "PASSED", "FAIL": "NOT PASSED", "score": "Overall score {score}/10 · {votes}/3 Pass votes",
        "rules": "Decision criteria", "strengths": "Strengths", "weaknesses": "Areas to improve",
        "button": "View the full report",
        "note": "The full report includes the score for each question, feedback from each panel member and suggested answers.",
        "sign": "Best regards,<br>Mai Tran – HR<br>On behalf of the interview panel",
        "footer": "Automated email from the {app} interview practice system. The panel members are simulated characters.",
    },
}


def render(full_name: str, position: str, report: dict, interview_id: str) -> tuple[str, str]:
    t = TEXT["en" if report.get("language") == "en" else "vi"]
    passed = report["verdict"] == "Đạt"
    color = "#188038" if passed else "#c5221f"
    link = f"{FRONTEND_URL}/report/{interview_id}"
    subject = t["subject"].format(app=APP_NAME, position=position)
    rules = "".join(
        f"<li>{'✓' if r['ok'] else '✗'} {html.escape(r['rule'])}: <b>{html.escape(str(r['value']))}</b></li>"
        for r in report.get("rules", [])
    )
    body = f"""<!doctype html><html><body style="margin:0;background:#f4f5f8;font-family:Arial,sans-serif;color:#1b1f2a">
<div style="max-width:600px;margin:0 auto;padding:24px">
  <div style="background:#fff;border-radius:14px;padding:28px;border-top:6px solid {color}">
    <p style="margin:0 0 4px;color:#5b6170;font-size:13px">{t['brand'].format(app=APP_NAME)}</p>
    <h2 style="margin:0 0 16px">{t['title']}: {html.escape(position)}</h2>
    <p>{t['hello'].format(name=html.escape(full_name))}</p>
    <p style="line-height:1.6">{t['pass'] if passed else t['fail']}</p>
    <div style="text-align:center;margin:20px 0;padding:16px;background:#f6f7fa;border-radius:12px">
      <div style="font-size:28px;font-weight:bold;color:{color}">{t['PASS'] if passed else t['FAIL']}</div>
      <div style="font-size:16px;margin-top:4px">{t['score'].format(score=report['overall_score'], votes=report['votes_pass'])}</div>
    </div>
    <p style="margin-bottom:4px"><b>{t['rules']}</b></p><ul style="margin-top:0;line-height:1.7">{rules}</ul>
    <p style="margin-bottom:4px"><b>{t['strengths']}</b></p><ul style="margin-top:0;line-height:1.7">{_li(report.get('strengths'))}</ul>
    <p style="margin-bottom:4px"><b>{t['weaknesses']}</b></p><ul style="margin-top:0;line-height:1.7">{_li(report.get('weaknesses'))}</ul>
    <p style="text-align:center;margin:24px 0 8px">
      <a href="{link}" style="background:#13294b;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">{t['button']}</a>
    </p>
    <p style="color:#5b6170;font-size:13px;line-height:1.6">{t['note']}</p>
    <p>{t['sign']}</p>
  </div>
  <p style="text-align:center;color:#9aa0ad;font-size:12px">{t['footer'].format(app=APP_NAME)}</p>
</div></body></html>"""
    return subject, body


def deliver(to_email: str, subject: str, body: str, tag: str) -> str:
    """Gửi một email HTML. Trả về: 'sent' | 'saved' (chưa cấu hình SMTP, lưu vào outbox/) | 'failed'."""
    if not (SMTP_USER and SMTP_PASSWORD):
        OUTBOX.mkdir(exist_ok=True)
        path = OUTBOX / f"{tag}.html"
        path.write_text(body, encoding="utf-8")
        print(f"[MAIL] Chưa cấu hình SMTP. Email gửi {to_email} đã lưu tại {path}")
        return "saved"
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"{APP_NAME} <{MAIL_FROM or SMTP_USER}>"
    msg["To"] = to_email
    msg.attach(MIMEText(body, "html", "utf-8"))
    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=30) as server:
            server.starttls()
            server.login(SMTP_USER, SMTP_PASSWORD)
            server.sendmail(MAIL_FROM or SMTP_USER, [to_email], msg.as_string())
        print(f"[MAIL] Đã gửi '{subject}' tới {to_email}")
        return "sent"
    except Exception as e:  # noqa: BLE001
        print("[MAIL] Gửi lỗi:", repr(e))
        return "failed"


def send_result(to_email: str, full_name: str, position: str, report: dict, interview_id: str) -> str:
    """Email kết quả phỏng vấn. Trả về: 'sent' | 'saved' | 'failed'."""
    subject, body = render(full_name, position, report, interview_id)
    return deliver(to_email, subject, body, interview_id)


def send_notice(to_email: str, full_name: str, title: str, text: str, link: str = "", tag: str = "notice") -> str:
    """Email thông báo chung (thông báo của quản trị viên, nhắc việc...)."""
    url = f"{FRONTEND_URL}{link}" if link.startswith("/") else link
    paras = "".join(f"<p style=\"line-height:1.6;margin:0 0 10px\">{html.escape(p)}</p>" for p in text.split("\n") if p.strip())
    button = (f'<p style="margin:20px 0 8px"><a href="{html.escape(url)}" style="background:#13294b;color:#fff;padding:11px 20px;'
              f'border-radius:8px;text-decoration:none;font-weight:bold">Xem chi tiết</a></p>') if url else ""
    body = f"""<!doctype html><html><body style="margin:0;background:#f4f5f8;font-family:Arial,sans-serif;color:#1b1f2a">
<div style="max-width:600px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border-top:5px solid #13294b">
<p style="margin:0 0 4px;color:#5b6170;font-size:13px">{html.escape(APP_NAME)}</p>
<h2 style="margin:0 0 16px">{html.escape(title)}</h2><p>Chào {html.escape(full_name)},</p>{paras}{button}
</div><p style="text-align:center;color:#9aa0ad;font-size:12px">Bạn nhận email này vì đã bật nhận thông báo qua email trong trang Tài khoản.</p></div></body></html>"""
    return deliver(to_email, f"[{APP_NAME}] {title}", body, tag)


def send_action(to_email: str, full_name: str, title: str, text: str, link: str, button: str, tag: str,
                note: str = "") -> str:
    """Email giao dịch có một nút bấm (xác minh email, đặt lại mật khẩu). Luôn gửi, không phụ thuộc cài đặt thông báo."""
    url = f"{FRONTEND_URL}{link}" if link.startswith("/") else link
    paras = "".join(f"<p style=\"line-height:1.6;margin:0 0 10px\">{html.escape(p)}</p>" for p in text.split("\n") if p.strip())
    body = f"""<!doctype html><html><body style="margin:0;background:#f4f5f8;font-family:Arial,sans-serif;color:#1b1f2a">
<div style="max-width:600px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border-top:5px solid #13294b">
<p style="margin:0 0 4px;color:#5b6170;font-size:13px">{html.escape(APP_NAME)}</p>
<h2 style="margin:0 0 16px">{html.escape(title)}</h2><p>Chào {html.escape(full_name)},</p>{paras}
<p style="margin:20px 0 8px"><a href="{html.escape(url)}" style="background:#13294b;color:#fff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:bold">{html.escape(button)}</a></p>
<p style="font-size:12px;color:#5b6170;word-break:break-all">Nếu nút không bấm được, mở đường dẫn: {html.escape(url)}</p>
<p style="font-size:13px;color:#5b6170">{html.escape(note)}</p>
</div><p style="text-align:center;color:#9aa0ad;font-size:12px">Email tự động từ {html.escape(APP_NAME)}. Không trả lời email này.</p></div></body></html>"""
    return deliver(to_email, f"[{APP_NAME}] {title}", body, tag)
