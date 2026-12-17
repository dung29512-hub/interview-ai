// Chuông thông báo trên thanh menu: số chưa đọc, danh sách, bấm để mở và đánh dấu đã đọc
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../api.js";
import { formatDate } from "../constants.js";

const KIND = { result: "Kết quả", interview: "Phỏng vấn", account: "Tài khoản", announcement: "Thông báo", info: "Thông tin" };

export default function Bell() {
  const [data, setData] = useState({ unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();

  const load = useCallback(() => api.get("/notifications").then((r) => setData(r.data)).catch(() => {}), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60000); // cập nhật mỗi phút
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const openItem = async (n) => {
    setOpen(false);
    if (!n.read) {
      setData((d) => ({ unread: Math.max(0, d.unread - 1), items: d.items.map((x) => (x.id === n.id ? { ...x, read: true } : x)) }));
      api.post("/notifications/read", { id: n.id }).catch(() => {});
    }
    if (n.link) navigate(n.link);
  };
  const readAll = async () => {
    setData((d) => ({ unread: 0, items: d.items.map((x) => ({ ...x, read: true })) }));
    api.post("/notifications/read", {}).catch(() => {});
  };

  return (
    <div className="bell" ref={ref}>
      <button type="button" className="bell-btn" aria-label={`Thông báo, ${data.unread} chưa đọc`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0" />
        </svg>
        {data.unread > 0 && <span className="bell-count">{data.unread > 9 ? "9+" : data.unread}</span>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Thông báo">
          <div className="bell-head">
            <strong>Thông báo</strong>
            {data.unread > 0 && <button type="button" className="link-btn small" onClick={readAll}>Đánh dấu tất cả đã đọc</button>}
          </div>
          <div className="bell-list">
            {data.items.length === 0 && <p className="muted small bell-empty">Chưa có thông báo nào.</p>}
            {data.items.map((n) => (
              <button key={n.id} type="button" className={`bell-item ${n.read ? "" : "unread"}`} onClick={() => openItem(n)}>
                <span className="bell-kind">{KIND[n.kind] || "Thông tin"} · {formatDate(n.created_at)}</span>
                <strong>{n.title}</strong>
                {n.body && <span className="bell-body">{n.body}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
