import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useParams } from "react-router-dom";
import api, { errMsg } from "../api.js";
import { useAuth } from "../App.jsx";
import SchemaForm from "../components/SchemaForm.jsx";
import { ADMIN_FEATURES, formatDate } from "../constants.js";
import { useSite } from "../site.jsx";
import { buildSchemas } from "./schemas.js";
import PanelEditor from "./PanelEditor.jsx";

// Thanh bên gom theo use-case của quản trị viên (UC07–UC12)
const MENU = ADMIN_FEATURES.map((f) => [f.name, f.links.map(([label, to]) => [to.replace(/^\/admin\/?/, ""), label])]);

export default function Admin() {
  const { user, logout } = useAuth();
  const { site } = useSite();
  const { section = "" } = useParams();
  if (user.role !== "admin") return <main className="page"><p className="error">Chỉ quản trị viên mới vào được trang này.</p><Link to="/">Về trang chủ</Link></main>;

  return (
    <div className="admin">
      <aside className="admin-side">
        <Link to="/admin" className="brand"><span className="brand-logo" aria-hidden="true">{site.logo_text}</span>{site.brand}</Link>
        <p className="admin-role">Quản trị</p>
        {MENU.map(([group, items]) => (
          <nav key={group} aria-label={group}>
            <p className="admin-group">{group}</p>
            {items.map(([key, label]) => <NavLink key={key} to={`/admin${key ? `/${key}` : ""}`} end className={section === key ? "active" : ""}>{label}</NavLink>)}
          </nav>
        ))}
        <div className="admin-foot">
          <Link to="/">Về trang chủ</Link>
          <button type="button" className="link-btn" onClick={logout}>Đăng xuất ({user.username})</button>
        </div>
      </aside>
      <main className="admin-main">
        {section === "" && <Overview />}
        {section === "users" && <Users me={user} />}
        {section === "interviews" && <Interviews />}
        {section === "notify" && <Notify />}
        {section === "panel" && <PanelEditor />}
        {["companies", "sample_cvs", "showcase", "questions", "settings", "site"].includes(section) && <ContentEditor key={section} k={section} />}
      </main>
    </div>
  );
}

/* ---------------------------------------------------------------- Tổng quan */
function Overview() {
  const [s, setS] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api.get("/admin/stats").then((r) => setS(r.data)).catch(async (e) => setError(await errMsg(e))); }, []);
  if (error) return <p className="error">{error}</p>;
  if (!s) return <p className="muted">Đang tải…</p>;
  const max = Math.max(1, ...s.per_day.map((d) => d.count));
  return (
    <>
      <h1>Tổng quan</h1>
      <div className="stats">
        <div className="stat"><span>Người dùng</span><strong>{s.users}</strong>{s.locked_users > 0 && <small className="muted">{s.locked_users} bị khoá</small>}</div>
        <div className="stat"><span>Buổi phỏng vấn</span><strong>{s.interviews}</strong><small className="muted">{s.in_progress} đang diễn ra</small></div>
        <div className="stat"><span>Đã có kết quả</span><strong>{s.done}</strong><small className="muted">{s.awaiting} đang chờ chấm hoặc gửi</small></div>
        <div className="stat"><span>Tỉ lệ đạt</span><strong>{s.pass_rate == null ? "–" : `${s.pass_rate}%`}</strong></div>
        <div className="stat"><span>Điểm trung bình</span><strong>{s.avg_score ?? "–"}</strong></div>
        <div className="stat"><span>CV đã tải lên</span><strong>{s.cvs}</strong></div>
        <div className="stat"><span>Dung lượng ghi âm</span><strong>{(s.audio_bytes / 1024 / 1024).toFixed(1)} MB</strong><small className="muted">tự xoá sau {s.audio_retention_days} ngày</small></div>
      </div>
      <div className="grid-2">
        <section className="card">
          <h2 className="mt0">Số buổi phỏng vấn 14 ngày qua</h2>
          <div className="bars" role="img" aria-label="Biểu đồ số buổi phỏng vấn theo ngày">
            {s.per_day.map((d) => (
              <div key={d.date} className="bar" title={`${d.date}: ${d.count} buổi`}>
                <span style={{ height: `${(d.count / max) * 100}%` }} />
                <small>{d.date.slice(8)}</small>
              </div>
            ))}
          </div>
        </section>
        <section className="card">
          <h2 className="mt0">Theo vị trí</h2>
          {s.by_position.length === 0 && <p className="muted">Chưa có buổi nào có kết quả.</p>}
          <table className="table"><tbody>
            {s.by_position.map((p) => <tr key={p.position}><td>{p.position}</td><td>{p.count} buổi</td><td>{p.pass} đạt</td><td>TB {p.avg}</td></tr>)}
          </tbody></table>
          <h2>Nội dung</h2>
          <table className="table"><tbody>
            <tr><td>Công ty</td><td>{s.content.companies}</td><td><Link to="/admin/companies">Sửa</Link></td></tr>
            <tr><td>CV mẫu</td><td>{s.content.sample_cvs}</td><td><Link to="/admin/sample_cvs">Sửa</Link></td></tr>
            <tr><td>Buổi mẫu</td><td>{s.content.showcase}</td><td><Link to="/admin/showcase">Sửa</Link></td></tr>
            <tr><td>Câu hỏi trong kho</td><td>{s.content.questions}</td><td><Link to="/admin/questions">Sửa</Link></td></tr>
          </tbody></table>
        </section>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- Người dùng */
function Users({ me }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const load = () => api.get("/admin/users", { params: { q } }).then((r) => setList(r.data)).catch(async (e) => setError(await errMsg(e)));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = async (u, body, done) => {
    setError(""); setMsg("");
    try {
      const r = await api.patch(`/admin/users/${u.id}`, body);
      setList((l) => l.map((x) => (x.id === u.id ? { ...x, ...r.data } : x)));
      setMsg(done);
    } catch (e) { setError(await errMsg(e)); }
  };
  const resetPw = async (u) => {
    if (!window.confirm(`Đặt lại mật khẩu cho ${u.full_name}? Người này sẽ bị đăng xuất.`)) return;
    try {
      const r = await api.post(`/admin/users/${u.id}/reset-password`);
      setMsg(`Mật khẩu tạm của ${u.username}: ${r.data.temporary_password} (gửi cho người dùng và đề nghị đổi lại).`);
    } catch (e) { setError(await errMsg(e)); }
  };

  const removeUser = async (u) => {
    if (!window.prompt(`Xoá vĩnh viễn ${u.full_name} cùng toàn bộ CV, buổi phỏng vấn và ghi âm? Gõ XOA để xác nhận.`)?.trim().toUpperCase().startsWith("XOA")) return;
    try { await api.delete(`/admin/users/${u.id}`); setList((l) => l.filter((x) => x.id !== u.id)); setMsg(`Đã xoá tài khoản ${u.username}.`); }
    catch (e) { setError(await errMsg(e)); }
  };

  return (
    <>
      <h1>Người dùng</h1>
      <form className="admin-toolbar" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo tên, tên đăng nhập, email" aria-label="Tìm người dùng" />
        <button className="btn">Tìm</button>
      </form>
      {msg && <p className="notice">{msg}</p>}
      {error && <p className="error">{error}</p>}
      {!list ? <p className="muted">Đang tải…</p> : (
        <div className="table-wrap card flush"><table className="table">
          <thead><tr><th>Người dùng</th><th>Email</th><th>Ngày tạo</th><th>Số buổi</th><th>Vai trò</th><th>Trạng thái</th><th /></tr></thead>
          <tbody>{list.map((u) => (
            <tr key={u.id} className={u.is_active ? "" : "muted"}>
              <td>{u.full_name}<div className="muted small">{u.username}</div></td>
              <td>{u.email}<div className="small">{u.email_verified
                ? <span className="badge good">Đã xác minh</span>
                : <button type="button" className="btn btn-ghost btn-sm" title="Dùng khi người dùng không nhận được email"
                    onClick={() => patch(u, { email_verified: true }, `Đã xác minh thủ công email của ${u.username}.`)}>Chưa xác minh · xác nhận thủ công</button>}</div></td><td>{formatDate(u.created_at)}</td><td>{u.interviews}</td>
              <td>
                <select value={u.role} disabled={u.id === me.id} aria-label={`Vai trò của ${u.username}`}
                  onChange={(e) => patch(u, { role: e.target.value }, `Đã đổi vai trò của ${u.username}.`)}>
                  <option value="candidate">Ứng viên</option><option value="admin">Quản trị viên</option>
                </select>
              </td>
              <td><span className={`badge ${u.is_active ? "good" : "warn"}`}>{u.is_active ? "Hoạt động" : "Đã khoá"}</span></td>
              <td><div className="row-actions">
                {u.id !== me.id && <button type="button" className="btn btn-ghost btn-sm" onClick={() => patch(u, { is_active: !u.is_active }, u.is_active ? `Đã khoá ${u.username}.` : `Đã mở khoá ${u.username}.`)}>
                  {u.is_active ? "Khoá" : "Mở khoá"}</button>}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => resetPw(u)}>Đặt lại mật khẩu</button>
                {u.id !== me.id && <button type="button" className="btn btn-ghost btn-sm danger" onClick={() => removeUser(u)}>Xoá</button>}
              </div></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- Buổi phỏng vấn */
const ST = { in_progress: "Đang phỏng vấn", awaiting_result: "Chờ kết quả", done: "Đã công bố", expired: "Hết hạn", terminated: "Bị kết thúc (vi phạm)" };
function Interviews() {
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const load = () => api.get("/admin/interviews", { params: { q } }).then((r) => setList(r.data)).catch(async (e) => setError(await errMsg(e)));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (iv) => {
    if (!window.confirm(`Xoá buổi phỏng vấn của ${iv.user.full_name}? Biên bản, điểm và ghi âm bị xoá vĩnh viễn.`)) return;
    try { await api.delete(`/interviews/${iv.id}`); setList((l) => l.filter((x) => x.id !== iv.id)); } catch (e) { setError(await errMsg(e)); }
  };
  return (
    <>
      <h1>Buổi phỏng vấn</h1>
      <form className="admin-toolbar" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo ứng viên, vị trí, công ty" aria-label="Tìm buổi phỏng vấn" />
        <button className="btn">Tìm</button>
      </form>
      {error && <p className="error">{error}</p>}
      {!list ? <p className="muted">Đang tải…</p> : (
        <div className="table-wrap card flush"><table className="table">
          <thead><tr><th>Thời gian</th><th>Ứng viên</th><th>Vị trí</th><th>Công ty</th><th>Trạng thái</th><th>Kết quả</th><th /></tr></thead>
          <tbody>{list.map((iv) => (
            <tr key={iv.id}>
              <td>{formatDate(iv.created_at)}</td><td>{iv.user.full_name}</td><td>{iv.position}</td><td>{iv.company_name || "–"}</td>
              <td>{ST[iv.status] || iv.status}</td>
              <td>{iv.verdict ? <span className={`vote ${iv.verdict === "Đạt" ? "pass" : "fail"}`}>{iv.verdict} {iv.overall_score}</span> : "–"}</td>
              <td><div className="row-actions">
                {iv.status !== "in_progress" && <Link className="btn btn-ghost btn-sm" to={`/report/${iv.id}`}>Xem</Link>}
                <button type="button" className="btn btn-ghost btn-sm danger" onClick={() => remove(iv)}>Xoá</button>
              </div></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- Gửi thông báo */
function Notify() {
  const [form, setForm] = useState({ title: "", body: "", link: "", audience: "all", email: false });
  const [sent, setSent] = useState([]);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const load = () => api.get("/admin/notifications").then((r) => setSent(r.data)).catch(() => {});
  useEffect(() => { load(); }, []);
  const set = (k, v) => setForm({ ...form, [k]: v });
  const submit = async (e) => {
    e.preventDefault(); setError(""); setMsg("");
    try {
      const r = await api.post("/admin/notify", form);
      setMsg(`Đã gửi tới ${r.data.sent} người dùng${form.email ? " (kèm email cho người bật nhận email)" : ""}.`);
      setForm({ ...form, title: "", body: "", link: "" }); load();
    } catch (err) { setError(await errMsg(err)); }
  };
  return (
    <>
      <h1>Gửi thông báo</h1>
      <p className="muted">Thông báo hiện ở chuông trên thanh menu của người dùng. Có thể gửi kèm email.</p>
      <section className="card">
        <form className="form" onSubmit={submit}>
          <label>Tiêu đề<input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="VD: Thêm 3 công ty mới vào Thư viện JD" /></label>
          <label>Nội dung<textarea rows={4} value={form.body} onChange={(e) => set("body", e.target.value)} /></label>
          <div className="grid-2">
            <label>Đường dẫn khi bấm (tuỳ chọn)<input value={form.link} onChange={(e) => set("link", e.target.value)} placeholder="/companies" /></label>
            <label>Gửi tới
              <select value={form.audience} onChange={(e) => set("audience", e.target.value)}>
                <option value="all">Tất cả người dùng</option><option value="candidates">Chỉ ứng viên</option><option value="admins">Chỉ quản trị viên</option>
              </select>
            </label>
          </div>
          <label className="check"><input type="checkbox" checked={form.email} onChange={(e) => set("email", e.target.checked)} /> Gửi kèm email</label>
          {msg && <p className="notice">{msg}</p>}
          {error && <p className="error">{error}</p>}
          <div><button className="btn btn-primary" disabled={!form.title.trim()}>Gửi thông báo</button></div>
        </form>
      </section>
      <h2>Đã gửi</h2>
      <div className="table-wrap card flush"><table className="table">
        <thead><tr><th>Thời gian</th><th>Tiêu đề</th><th>Người nhận</th><th>Đã đọc</th></tr></thead>
        <tbody>
          {sent.length === 0 && <tr><td colSpan={4} className="muted">Chưa gửi thông báo nào.</td></tr>}
          {sent.map((n, i) => <tr key={i}><td>{formatDate(n.created_at)}</td><td>{n.title}</td><td>{n.recipients}</td><td>{n.read}/{n.recipients}</td></tr>)}
        </tbody>
      </table></div>
    </>
  );
}

/* ---------------------------------------------------------------- Duyệt đánh giá */
const RV = { pending: ["Chờ duyệt", "warn"], approved: ["Đang hiển thị", "good"], hidden: ["Đã ẩn", ""] };
function ContentEditor({ k }) {
  const { setSite } = useSite();
  const [catalog, setCatalog] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [data, setData] = useState(null);     // { value, customized, updated_at } từ máy chủ
  const [draft, setDraft] = useState(null);
  const [sel, setSel] = useState(0);
  const [filter, setFilter] = useState({ text: "", agent: "", level: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const frame = useRef(null);

  useEffect(() => {
    Promise.all([api.get("/catalog"), api.get(`/admin/content/${k}`), k === "showcase" ? api.get("/admin/content/companies") : null])
      .then(([c, d, comp]) => { setCatalog(c.data); setData(d.data); setDraft(d.data.value); if (comp) setCompanies(comp.data.value); })
      .catch(async (e) => setError(await errMsg(e)));
  }, [k]);

  const schema = useMemo(() => {
    if (!catalog) return null;
    const all = buildSchemas(catalog);
    return k === "showcase" ? all.showcase(companies) : all[k];
  }, [catalog, companies, k]);

  if (error && !draft) return <p className="error">{error}</p>;
  if (!schema || !draft) return <p className="muted">Đang tải…</p>;
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.value);

  const save = async () => {
    setBusy(true); setError(""); setMsg("");
    try {
      const r = await api.put(`/admin/content/${k}`, { value: draft });
      setData(r.data); setDraft(r.data.value);
      if (k === "site") { setSite(r.data.value); frame.current?.contentWindow?.location.reload(); }
      setMsg("Đã lưu. Thay đổi có hiệu lực ngay trên toàn hệ thống.");
    } catch (e) { setError(await errMsg(e)); } finally { setBusy(false); }
  };
  const reset = async () => {
    if (!window.confirm("Khôi phục nội dung mặc định? Mọi chỉnh sửa của mục này sẽ mất.")) return;
    setBusy(true); setError(""); setMsg("");
    try {
      const r = await api.post(`/admin/content/${k}/reset`);
      setData(r.data); setDraft(r.data.value); setSel(0);
      if (k === "site") { setSite(r.data.value); frame.current?.contentWindow?.location.reload(); }
      setMsg("Đã khôi phục mặc định.");
    } catch (e) { setError(await errMsg(e)); } finally { setBusy(false); }
  };

  const toolbar = (
    <div className="admin-savebar">
      <span className="muted small">
        {data.customized ? `Đã chỉnh sửa, lưu lần cuối ${formatDate(data.updated_at)}` : "Đang dùng nội dung mặc định"}
        {dirty && <strong className="warn-text"> · Có thay đổi chưa lưu</strong>}
      </span>
      <span className="row-actions">
        {dirty && <button type="button" className="btn btn-ghost" onClick={() => setDraft(data.value)} disabled={busy}>Huỷ thay đổi</button>}
        {data.customized && <button type="button" className="btn btn-ghost" onClick={reset} disabled={busy}>Khôi phục mặc định</button>}
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy || !dirty}>{busy ? "Đang lưu…" : "Lưu thay đổi"}</button>
      </span>
    </div>
  );

  if (schema.kind === "object") {
    return (
      <>
        <h1>{schema.title}</h1>
        {toolbar}
        {msg && <p className="notice">{msg}</p>}
        {error && <p className="error">{error}</p>}
        <div className={k === "site" ? "admin-split" : ""}>
          <section className="card"><SchemaForm fields={schema.fields} value={draft} onChange={setDraft} /></section>
          {k === "site" && (
            <section className="admin-preview">
              <p className="muted small">Xem trước trang giới thiệu (cập nhật sau khi lưu)</p>
              <iframe ref={frame} title="Xem trước trang giới thiệu" src="/" />
            </section>
          )}
        </div>
      </>
    );
  }

  // Danh sách: bên trái chọn mục, bên phải sửa mục đang chọn
  const items = draft.map((it, i) => ({ it, i })).filter(({ it }) =>
    (!filter.agent || it.agent === filter.agent) && (!filter.level || it.level === filter.level)
    && (!filter.text || JSON.stringify(it).toLowerCase().includes(filter.text.toLowerCase())));
  const cur = draft[sel];
  const update = (v) => setDraft(draft.map((x, i) => (i === sel ? v : x)));
  const add = () => { setDraft([...draft, schema.newItem()]); setSel(draft.length); };
  const dup = () => { const c = { ...JSON.parse(JSON.stringify(cur)) }; if (c.id) c.id = `${c.id}-ban-sao`; if (c.name) c.name += " (bản sao)"; if (c.title) c.title += " (bản sao)"; setDraft([...draft, c]); setSel(draft.length); };
  const del = () => { if (!window.confirm("Xoá mục này? (chỉ mất hẳn khi bấm Lưu thay đổi)")) return; setDraft(draft.filter((_, i) => i !== sel)); setSel(Math.max(0, sel - 1)); };

  return (
    <>
      <h1>{schema.title}</h1>
      {toolbar}
      {msg && <p className="notice">{msg}</p>}
      {error && <p className="error">{error}</p>}
      <div className="admin-master">
        <section className="card flush admin-list">
          <div className="admin-list-tools">
            <input value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} placeholder="Tìm…" aria-label="Tìm trong danh sách" />
            {schema.filter && (
              <div className="row-actions">
                <select value={filter.agent} onChange={(e) => setFilter({ ...filter, agent: e.target.value })} aria-label="Lọc theo người hỏi">
                  <option value="">Mọi người hỏi</option><option value="hr">HR</option><option value="tech_lead">Tech Lead</option><option value="manager">Manager</option>
                </select>
                <select value={filter.level} onChange={(e) => setFilter({ ...filter, level: e.target.value })} aria-label="Lọc theo cấp độ">
                  <option value="">Mọi cấp độ</option>{catalog.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
            )}
            <button type="button" className="btn btn-sm" onClick={add}>+ {schema.addLabel}</button>
          </div>
          <div className="admin-items">
            {items.map(({ it, i }) => (
              <button key={i} type="button" className={`admin-item ${i === sel ? "active" : ""}`} onClick={() => setSel(i)}>
                <strong>{schema.itemTitle(it)}</strong>
                {schema.itemSub && <small className="muted">{schema.itemSub(it)}</small>}
              </button>
            ))}
            {items.length === 0 && <p className="muted small" style={{ padding: 12 }}>Không có mục phù hợp.</p>}
          </div>
          <p className="muted small admin-count">{items.length}/{draft.length} mục</p>
        </section>
        <section className="card">
          {cur ? (
            <>
              <div className="row-item">
                <h2 className="mt0">{schema.itemTitle(cur)}</h2>
                <span className="row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={dup}>Nhân bản</button>
                  <button type="button" className="btn btn-ghost btn-sm danger" onClick={del}>Xoá</button>
                </span>
              </div>
              <SchemaForm fields={schema.fields} value={cur} onChange={update} />
            </>
          ) : <p className="muted">Chọn một mục bên trái hoặc thêm mục mới.</p>}
        </section>
      </div>
    </>
  );
}
