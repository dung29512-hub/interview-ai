import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import api, { errMsg } from "../api.js";
import { useAuth } from "../App.jsx";
import { useSite } from "../site.jsx";
import AgentMedia from "../components/AgentMedia.jsx";
import { AGENTS } from "../constants.js";

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { site } = useSite();
  const [mode, setMode] = useState(params.get("mode") === "register" ? "register" : "login");
  const [form, setForm] = useState({ username: "", password: "", full_name: "", email: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const set = (k) => (e) => {
    setForm({ ...form, [k]: e.target.value });
    setError("");
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.username.trim() || !form.password) {
      setError("Hãy nhập tên đăng nhập và mật khẩu");
      return;
    }
    if (mode === "register" && !form.full_name.trim()) {
      setError("Hãy nhập họ tên");
      return;
    }
    if (mode === "register" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) {
      setError("Hãy nhập email hợp lệ để nhận kết quả phỏng vấn");
      return;
    }
    setBusy(true);
    try {
      const url = mode === "login" ? "/auth/login" : "/auth/register";
      const r = await api.post(url, form);
      login(r.data.token, r.data.user);
      navigate(location.state?.from || "/", { replace: true });
    } catch (err) {
      setError(await errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const auth = site.auth || {};
  return (
    <div className="auth-split">
      <aside className="auth-visual">
        <Link to="/" className="brand"><span className="brand-logo" aria-hidden="true">{site.logo_text}</span>{site.brand}</Link>
        <div className="auth-visual-body">
          <h1>{auth.title || "Luyện phỏng vấn trước khi phỏng vấn thật"}</h1>
          <ul className="auth-points">{(auth.points || []).map((p) => <li key={p}>{p}</li>)}</ul>
          <div className="auth-panel">
            {AGENTS.map((a) => (
              <figure key={a.key}>
                <AgentMedia agentKey={a.key} speaking={false} />
                <figcaption><b>{a.fullName}</b>{a.title}</figcaption>
              </figure>
            ))}
          </div>
        </div>
        <p className="auth-visual-foot">{site.footer?.right}</p>
      </aside>
      <div className="auth-form-side">
      <div className="auth-card">
        <h2 className="mt0">{mode === "login" ? "Đăng nhập" : "Tạo tài khoản"}</h2>
        <p className="muted">
          {mode === "login" ? "Chào mừng bạn quay lại. Đăng nhập để tiếp tục luyện phỏng vấn." : "Miễn phí. Kết quả phỏng vấn sẽ được gửi tới email bạn đăng ký."}
        </p>

        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === "login"} className={mode === "login" ? "tab active" : "tab"} onClick={() => setMode("login")}>Đăng nhập</button>
          <button role="tab" aria-selected={mode === "register"} className={mode === "register" ? "tab active" : "tab"} onClick={() => setMode("register")}>Đăng ký</button>
        </div>

        <form onSubmit={submit} className="form">
          {mode === "register" && (
            <label>
              Họ tên
              <input value={form.full_name} onChange={set("full_name")} placeholder="Nguyễn Văn A" />
            </label>
          )}
          {mode === "register" && (
            <label>
              Email nhận kết quả
              <input type="email" value={form.email} onChange={set("email")} autoComplete="email" placeholder="nguyenvana@gmail.com" />
            </label>
          )}
          <label>
            Tên đăng nhập
            <input value={form.username} onChange={set("username")} autoComplete="username" placeholder="nguyenvana" />
          </label>
          <label>
            Mật khẩu
            <input type="password" value={form.password} onChange={set("password")} autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="Tối thiểu 6 ký tự" />
          </label>
          {mode === "login" && <p className="small forgot-link"><Link to="/forgot-password">Quên mật khẩu?</Link></p>}
          {error && <p className="error">{error}</p>}
          <button className="btn btn-primary" disabled={busy}>
            {busy ? "Đang xử lý…" : mode === "login" ? "Đăng nhập" : "Tạo tài khoản"}
          </button>
        </form>
        <p className="small muted auth-back"><Link to="/">Về trang giới thiệu</Link></p>
      </div>
      </div>
    </div>
  );
}
