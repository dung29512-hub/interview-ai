import { useEffect, useState } from "react";
import api, { errMsg } from "../api.js";
import { useAuth } from "../App.jsx";
import { formatDate } from "../constants.js";
import { ResendButton } from "./AuthPages.jsx";

const mb = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default function Account() {
  const { user, login, logout } = useAuth();
  const [profile, setProfile] = useState({ full_name: user.full_name, email: user.email, email_notify: user.email_notify !== false });
  const [pw, setPw] = useState({ old_password: "", new_password: "", confirm: "" });
  const [del, setDel] = useState("");
  const [usage, setUsage] = useState(null);
  const [msg, setMsg] = useState({});
  const [busy, setBusy] = useState("");

  useEffect(() => { api.get("/me/storage").then((r) => setUsage(r.data)).catch(() => {}); }, []);

  const run = async (key, fn, ok) => {
    setBusy(key); setMsg({});
    try { await fn(); setMsg({ [key]: { ok } }); } catch (e) { setMsg({ [key]: { error: await errMsg(e) } }); } finally { setBusy(""); }
  };
  const Note = ({ k }) => (msg[k]?.ok ? <p className="notice">{msg[k].ok}</p> : msg[k]?.error ? <p className="error">{msg[k].error}</p> : null);

  const saveProfile = (e) => { e.preventDefault(); run("profile", async () => {
    const r = await api.patch("/auth/me", profile); login(localStorage.getItem("token"), r.data);
  }, profile.email.trim().toLowerCase() !== user.email ? "Đã lưu. Email mới cần xác minh: hãy mở email xác minh vừa gửi." : "Đã lưu thông tin."); };

  const changePw = (e) => {
    e.preventDefault();
    if (pw.new_password !== pw.confirm) { setMsg({ pw: { error: "Mật khẩu nhập lại không khớp" } }); return; }
    run("pw", async () => {
      const r = await api.post("/auth/change-password", { old_password: pw.old_password, new_password: pw.new_password });
      login(r.data.token, r.data.user); setPw({ old_password: "", new_password: "", confirm: "" });
    }, "Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.");
  };

  const exportData = () => run("export", async () => {
    const r = await api.get("/me/export", { responseType: "blob" });
    const url = URL.createObjectURL(r.data);
    const a = document.createElement("a");
    a.href = url; a.download = `du-lieu-${user.username}.json`; a.click();
    URL.revokeObjectURL(url);
  }, "Đã tải về tệp dữ liệu.");

  const deleteAccount = (e) => {
    e.preventDefault();
    if (!window.confirm("Xoá vĩnh viễn tài khoản cùng toàn bộ CV, buổi phỏng vấn, báo cáo và ghi âm? Không thể khôi phục.")) return;
    run("del", async () => { await api.post("/me/delete", { password: del }); logout(); }, "Đã xoá tài khoản.");
  };

  return (
    <main className="page narrow">
      <h1>Tài khoản</h1>

      <section className="card">
        <h2 className="mt0">Thông tin cá nhân</h2>
        <form className="form" onSubmit={saveProfile}>
          <div className="grid-2">
            <label>Họ tên<input value={profile.full_name} onChange={(e) => setProfile({ ...profile, full_name: e.target.value })} /></label>
            <label>Email nhận kết quả<input type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} />
              <span className="small">{user.email_verified ? <span className="badge good">Đã xác minh</span>
                : <><span className="badge warn">Chưa xác minh</span> <ResendButton /></>}</span>
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={profile.email_notify} onChange={(e) => setProfile({ ...profile, email_notify: e.target.checked })} />
            Nhận thông báo qua email (thông báo của quản trị viên, đổi mật khẩu). Email kết quả phỏng vấn luôn được gửi.
          </label>
          <p className="small muted">Tên đăng nhập: <strong>{user.username}</strong>{usage && <>, tạo ngày {formatDate(usage.created_at)}</>}</p>
          <Note k="profile" />
          <div><button className="btn btn-primary" disabled={busy === "profile"}>Lưu thông tin</button></div>
        </form>
      </section>

      <section className="card">
        <h2 className="mt0">Đổi mật khẩu</h2>
        <form className="form" onSubmit={changePw}>
          <div className="grid-2">
            <label>Mật khẩu hiện tại<input type="password" autoComplete="current-password" value={pw.old_password} onChange={(e) => setPw({ ...pw, old_password: e.target.value })} /></label>
            <span />
            <label>Mật khẩu mới<input type="password" autoComplete="new-password" placeholder="Tối thiểu 6 ký tự" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} /></label>
            <label>Nhập lại mật khẩu mới<input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></label>
          </div>
          <Note k="pw" />
          <div><button className="btn btn-primary" disabled={busy === "pw" || !pw.old_password || !pw.new_password}>Đổi mật khẩu</button></div>
        </form>
      </section>

      <section className="card">
        <h2 className="mt0">Dữ liệu của bạn</h2>
        {usage ? (
          <table className="table"><tbody>
            <tr><td>CV đã lưu</td><td>{usage.cvs}</td></tr>
            <tr><td>Buổi phỏng vấn (biên bản, điểm, báo cáo)</td><td>{usage.interviews}</td></tr>
            <tr><td>Dung lượng chữ (CV, biên bản, báo cáo)</td><td>{mb(usage.text_bytes)}</td></tr>
            <tr><td>Dung lượng ghi âm</td><td>{mb(usage.audio_bytes)}</td></tr>
          </tbody></table>
        ) : <p className="muted">Đang tải…</p>}
        <p className="small muted">
          Chỉ bạn xem được dữ liệu của mình. Mật khẩu được lưu dạng mã hoá một chiều. CV chỉ lưu phần chữ, không giữ tệp PDF.
          Ghi âm tự xoá sau {usage?.audio_retention_days ?? 30} ngày, biên bản chữ vẫn được giữ. Bạn xoá được từng CV ở Hồ sơ CV và từng buổi ở Lịch sử.
        </p>
        <Note k="export" />
        <button type="button" className="btn" onClick={exportData} disabled={busy === "export"}>Tải về toàn bộ dữ liệu (JSON)</button>
      </section>

      <section className="card danger-zone">
        <h2 className="mt0">Xoá tài khoản</h2>
        <p className="small">Xoá vĩnh viễn tài khoản cùng toàn bộ CV, buổi phỏng vấn, báo cáo và ghi âm. Thao tác này không thể khôi phục.</p>
        <form className="admin-toolbar" onSubmit={deleteAccount}>
          <input type="password" placeholder="Nhập mật khẩu để xác nhận" value={del} onChange={(e) => setDel(e.target.value)} aria-label="Mật khẩu xác nhận xoá tài khoản" />
          <button className="btn danger-btn" disabled={!del || busy === "del"}>Xoá tài khoản</button>
        </form>
        <Note k="del" />
      </section>
    </main>
  );
}
