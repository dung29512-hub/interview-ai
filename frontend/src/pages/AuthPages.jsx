import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import api, { errMsg } from "../api.js";
import { useAuth } from "../App.jsx";
import { useSite } from "../site.jsx";

function Shell({ title, children }) {
  const { site } = useSite();
  return (
    <main className="page auth-simple">
      <div className="card auth-card">
        <Link to="/" className="brand"><span className="brand-logo" aria-hidden="true">{site.logo_text}</span>{site.brand}</Link>
        <h1 className="mt0">{title}</h1>
        {children}
      </div>
    </main>
  );
}

/* ---------- Quên mật khẩu: nhập tên đăng nhập hoặc email ---------- */
export function ForgotPassword() {
  const [login, setLogin] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (!login.trim()) return setError("Hãy nhập tên đăng nhập hoặc email");
    setBusy(true);
    setError("");
    try {
      setDone((await api.post("/auth/forgot-password", { login })).data.message);
    } catch (err) {
      setError(await errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title="Quên mật khẩu">
      {done ? (
        <>
          <p className="notice">{done}</p>
          <p className="small muted">Đường dẫn có hiệu lực 30 phút và chỉ dùng được một lần.</p>
          <Link to="/login" className="btn">Về đăng nhập</Link>
        </>
      ) : (
        <form className="form" onSubmit={submit}>
          <p className="muted">Nhập tên đăng nhập hoặc email đã đăng ký. Chúng tôi sẽ gửi đường dẫn đặt lại mật khẩu tới email của tài khoản.</p>
          <label>Tên đăng nhập hoặc email
            <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoFocus />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="btn btn-primary" disabled={busy}>{busy ? "Đang gửi…" : "Gửi email đặt lại mật khẩu"}</button>
          <p className="small"><Link to="/login">Quay lại đăng nhập</Link></p>
        </form>
      )}
    </Shell>
  );
}

/* ---------- Đặt lại mật khẩu từ đường dẫn trong email ---------- */
export function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [pw, setPw] = useState({ a: "", b: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (pw.a.length < 6) return setError("Mật khẩu mới tối thiểu 6 ký tự");
    if (pw.a !== pw.b) return setError("Hai lần nhập mật khẩu không khớp");
    setBusy(true);
    setError("");
    try {
      const r = await api.post("/auth/reset-password", { token, new_password: pw.a });
      setDone(r.data.username);
    } catch (err) {
      setError(await errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  if (!token) return <Shell title="Đặt lại mật khẩu"><p className="error">Đường dẫn thiếu mã. Hãy mở lại đường dẫn trong email.</p></Shell>;
  return (
    <Shell title="Đặt mật khẩu mới">
      {done ? (
        <>
          <p className="notice">Đã đặt lại mật khẩu cho tài khoản <strong>{done}</strong>. Mọi thiết bị đã được đăng xuất.</p>
          <Link to="/login" className="btn btn-primary">Đăng nhập</Link>
        </>
      ) : (
        <form className="form" onSubmit={submit}>
          <label>Mật khẩu mới
            <input type="password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} autoComplete="new-password" placeholder="Tối thiểu 6 ký tự" />
          </label>
          <label>Nhập lại mật khẩu mới
            <input type="password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} autoComplete="new-password" />
          </label>
          {error && <p className="error">{error} {error.includes("hết hạn") && <Link to="/forgot-password">Gửi lại email</Link>}</p>}
          <button className="btn btn-primary" disabled={busy}>{busy ? "Đang lưu…" : "Đặt mật khẩu mới"}</button>
        </form>
      )}
    </Shell>
  );
}

/* ---------- Xác minh email từ đường dẫn trong email ---------- */
export function VerifyEmail() {
  const [params] = useSearchParams();
  const { user, refresh } = useAuth();
  const [state, setState] = useState({ status: "loading", text: "" });
  const sent = useRef(false); // React StrictMode gọi effect 2 lần: mã chỉ dùng được 1 lần

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const token = params.get("token");
    if (!token) {
      setState({ status: "error", text: "Đường dẫn thiếu mã xác minh." });
      return;
    }
    api.post("/auth/verify-email", { token })
      .then((r) => {
        setState({ status: "ok", text: `Đã xác minh ${r.data.email}. Kết quả phỏng vấn sẽ được gửi tới địa chỉ này.` });
        refresh?.();
      })
      .catch(async (e) => setState({ status: "error", text: await errMsg(e) }));
  }, [params, refresh]);

  return (
    <Shell title="Xác minh email">
      {state.status === "loading" && <p className="muted">Đang xác minh…</p>}
      {state.status === "ok" && <p className="notice">{state.text}</p>}
      {state.status === "error" && <p className="error">{state.text}</p>}
      {state.status !== "loading" && (
        user ? <Link to="/" className="btn btn-primary">Về trang chủ</Link> : <Link to="/login" className="btn btn-primary">Đăng nhập</Link>
      )}
      {state.status === "error" && user && !user.email_verified && <p className="small"><ResendButton /></p>}
    </Shell>
  );
}

/* ---------- Nút gửi lại email xác minh (dùng ở banner, trang Tài khoản) ---------- */
export function ResendButton({ className = "btn btn-ghost btn-sm" }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    setBusy(true);
    try {
      const r = await api.post("/auth/resend-verification");
      setMsg(r.data.already ? "Email đã được xác minh." : r.data.mail_status === "saved"
        ? "Chưa cấu hình SMTP: email được lưu trong thư mục backend/outbox." : "Đã gửi lại, hãy kiểm tra hộp thư (cả mục Spam).");
    } catch (e) {
      setMsg(await errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className={className} onClick={resend} disabled={busy}>{busy ? "Đang gửi…" : "Gửi lại email xác minh"}</button>
      {msg && <span className="small"> {msg}</span>}
    </>
  );
}

/* ---------- Banner nhắc xác minh email ---------- */
export function VerifyBanner() {
  const { user } = useAuth();
  if (!user || user.email_verified) return null;
  return (
    <div className="verify-banner" role="status">
      Email <strong>{user.email}</strong> chưa được xác minh{user.require_email_verification ? ", bạn cần xác minh trước khi phỏng vấn" : ""}.
      {" "}Mở email xác minh vừa được gửi tới hộp thư của bạn. <ResendButton />
    </div>
  );
}
