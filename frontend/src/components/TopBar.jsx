// Thanh menu chung cho mọi trang (kể cả trang chủ giới thiệu).
// Nghiệp vụ của từng tác nhân gom vào menu thả xuống "Chức năng" cho gọn.
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../App.jsx";
import { useSite } from "../site.jsx";
import { ADMIN_FEATURES, USER_FEATURES } from "../constants.js";
import Bell from "./Bell.jsx";

function useDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const { pathname, hash } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname, hash]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return { open, setOpen, ref };
}

function FeatureGroup({ title, items, locked }) {
  return (
    <div className="fm-group">
      {title && <p className="fm-actor">{title}</p>}
      <div className="fm-grid">
        {items.map((it) => (
          <div key={it.code} className="fm-item">
            <p className="fm-name">{it.name}</p>
            {locked
              ? <p className="fm-subs">{it.subs}</p>
              : <ul>{it.links.map(([label, to]) => <li key={to + label}><NavLink to={to} end>{label}</NavLink></li>)}</ul>}
          </div>
        ))}
      </div>
    </div>
  );
}

// Khách: menu "Chức năng" để tham quan nghiệp vụ của từng tác nhân
function FeatureMenu() {
  const { open, setOpen, ref } = useDropdown();
  return (
    <div className="fm" ref={ref}>
      <button type="button" className={`fm-btn ${open ? "on" : ""}`} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        Chức năng <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="fm-panel wide">
          <FeatureGroup title="Người dùng" items={USER_FEATURES} locked />
          <FeatureGroup title="Quản trị viên" items={ADMIN_FEATURES} locked />
          <p className="fm-note"><Link to="/login">Đăng nhập</Link> hoặc <Link to="/login?mode=register">tạo tài khoản</Link> để sử dụng các chức năng.</p>
        </div>
      )}
    </div>
  );
}

// Đã đăng nhập: nghiệp vụ của tác nhân nằm trong menu thả xuống dưới tên tài khoản
function AccountMenu({ user, logout }) {
  const { open, setOpen, ref } = useDropdown();
  const isAdmin = user.role === "admin";
  const items = isAdmin ? ADMIN_FEATURES : USER_FEATURES;
  return (
    <div className="am" ref={ref}>
      <button type="button" className={`am-btn ${open ? "on" : ""}`} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        <span className="am-avatar" aria-hidden="true">{(user.full_name || user.username || "?").trim().charAt(0).toUpperCase()}</span>
        <span className="am-name">{user.full_name}</span> <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="am-panel">
          <div className="am-head">
            <p className="am-who"><b>{user.full_name}</b><span>{isAdmin ? "Quản trị viên" : "Người dùng"} · {user.username}</span></p>
            <NavLink to={isAdmin ? "/admin" : "/tong-quan"} end className="am-home">{isAdmin ? "Trang quản trị" : "Tổng quan của tôi"}</NavLink>
          </div>
          <FeatureGroup items={items} />
          <div className="am-foot">
            {!isAdmin && <NavLink to="/account">Hồ sơ cá nhân</NavLink>}
            <button type="button" onClick={logout}>Đăng xuất</button>
          </div>
        </div>
      )}
    </div>
  );
}

// anchors: [[id, nhãn]] các mục trên trang chủ giới thiệu
export default function TopBar({ anchors = [] }) {
  const { user, logout } = useAuth();
  const { site } = useSite();
  const { pathname } = useLocation();
  const onHome = pathname === "/";
  return (
    <header className="topbar">
      <Link to="/" className="brand" aria-label={site.brand}>
        <span className="brand-logo" aria-hidden="true">{site.logo_text}</span><span className="brand-name">{site.brand}</span>
      </Link>
      <nav className="tb-nav" aria-label="Menu chính">
        {anchors.map(([id, label]) => <a key={id} href={onHome ? `#${id}` : `/#${id}`}>{label}</a>)}
        {!onHome && <Link to="/">Trang chủ</Link>}
      </nav>
      <div className="tb-right">
        {user ? <>
          {user.role !== "admin" && <Link to="/new" className="btn btn-primary btn-sm tb-cta">+ Phỏng vấn mới</Link>}
          <Bell />
          <AccountMenu user={user} logout={logout} />
        </> : <>
          <Link to="/login" className="btn btn-ghost">{site.nav?.login || "Đăng nhập"}</Link>
          <Link to="/login?mode=register" className="btn btn-primary">{site.nav?.register || "Tạo tài khoản"}</Link>
        </>}
      </div>
    </header>
  );
}
