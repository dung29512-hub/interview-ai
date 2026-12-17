// Người dùng viết hoặc sửa đánh giá trải nghiệm (hiện trên trang giới thiệu sau khi quản trị viên duyệt)
import { useEffect, useState } from "react";
import api, { errMsg } from "../api.js";

const STATUS = { pending: "Đang chờ duyệt", approved: "Đang hiển thị trên trang giới thiệu", hidden: "Đã bị ẩn" };

export default function ReviewForm({ compact = false }) {
  const [state, setState] = useState(null);
  const [rating, setRating] = useState(5);
  const [content, setContent] = useState("");
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/reviews/mine").then((r) => {
      setState(r.data);
      if (r.data.review) { setRating(r.data.review.rating); setContent(r.data.review.content); }
    }).catch(() => {});
  }, []);

  if (!state || !state.can_review) return null;
  const mine = state.review;

  const submit = async (e) => {
    e.preventDefault(); setError(""); setMsg("");
    try {
      const r = await api.post("/reviews", { rating, content });
      setState({ ...state, review: r.data }); setEditing(false);
      setMsg("Cảm ơn bạn. Đánh giá sẽ hiển thị sau khi quản trị viên duyệt.");
    } catch (err) { setError(await errMsg(err)); }
  };

  if (mine && !editing) {
    return (
      <section className={`card review-box ${compact ? "compact" : ""}`}>
        <div className="row-item">
          <h2 className="mt0">Đánh giá của bạn</h2>
          <span className={`badge ${mine.status === "approved" ? "good" : "warn"}`}>{STATUS[mine.status]}</span>
        </div>
        <p className="stars-line">{"★".repeat(mine.rating)}<span>{"★".repeat(5 - mine.rating)}</span></p>
        <p>{mine.content}</p>
        {msg && <p className="notice">{msg}</p>}
        <button type="button" className="btn btn-sm" onClick={() => setEditing(true)}>Sửa đánh giá</button>
      </section>
    );
  }
  return (
    <section className={`card review-box ${compact ? "compact" : ""}`}>
      <h2 className="mt0">Chia sẻ trải nghiệm của bạn</h2>
      <p className="muted small">Đánh giá giúp người khác biết hệ thống có ích thế nào. Tên hiển thị dạng rút gọn, ví dụ "Anh N.".</p>
      <form className="form" onSubmit={submit}>
        <div className="star-pick" role="radiogroup" aria-label="Số sao">
          {[1, 2, 3, 4, 5].map((i) => (
            <button key={i} type="button" role="radio" aria-checked={rating === i} aria-label={`${i} sao`} className={i <= rating ? "on" : ""} onClick={() => setRating(i)}>★</button>
          ))}
        </div>
        <textarea rows={3} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Buổi phỏng vấn giúp bạn điều gì? Câu hỏi có sát thực tế không?" aria-label="Nội dung đánh giá" />
        {error && <p className="error">{error}</p>}
        <div className="row-actions">
          <button className="btn btn-primary" disabled={content.trim().length < 10}>Gửi đánh giá</button>
          {editing && <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Huỷ</button>}
        </div>
      </form>
    </section>
  );
}
