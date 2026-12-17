import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api, { errMsg } from "../api.js";

const REGIONS = [
  { id: "", name: "Tất cả" },
  { id: "vn", name: "Công ty Việt Nam" },
  { id: "foreign", name: "Công ty nước ngoài" },
];

export function Companies() {
  const [catalog, setCatalog] = useState(null);
  const [list, setList] = useState(null);
  const [filter, setFilter] = useState({ region: "", type: "", position: "" });
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/catalog").then((r) => setCatalog(r.data)).catch(async (e) => setError(await errMsg(e)));
  }, []);
  useEffect(() => {
    api.get("/companies", { params: filter }).then((r) => setList(r.data)).catch(async (e) => setError(await errMsg(e)));
  }, [filter]);

  if (error) return <main className="page"><p className="error">{error}</p></main>;
  if (!catalog || !list) return <main className="page center muted">Đang tải…</main>;
  const posName = Object.fromEntries(catalog.positions.map((p) => [p.id, p.name]));
  const levelName = Object.fromEntries(catalog.levels.map((l) => [l.id, l.name]));
  const set = (k, v) => setFilter((f) => ({ ...f, [k]: v, ...(k === "region" ? { type: "" } : {}) }));
  const types = catalog.company_types.filter((t) => !filter.region || (filter.region === "foreign") === (t.id === "foreign"));

  return (
    <main className="page">
      <h1>Thư viện công ty và JD</h1>
      <p className="muted">
        Các công ty mẫu (tên tự đặt) đại diện cho từng loại hình. Xem JD, yêu cầu và văn hoá của từng công ty để chuẩn bị,
        rồi <Link to="/new">tạo buổi phỏng vấn</Link> và dán JD bạn quan tâm.
      </p>
      <div className="filters">
        <div className="seg">
          {REGIONS.map((r) => (
            <button key={r.id} type="button" className={filter.region === r.id ? "active" : ""} onClick={() => set("region", r.id)}>{r.name}</button>
          ))}
        </div>
        <select value={filter.type} onChange={(e) => set("type", e.target.value)} aria-label="Loại hình công ty">
          <option value="">Mọi loại hình</option>
          {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <select value={filter.position} onChange={(e) => set("position", e.target.value)} aria-label="Vị trí">
          <option value="">Mọi vị trí</option>
          {catalog.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {list.length === 0 && <p className="muted">Không có công ty phù hợp bộ lọc.</p>}
      <div className="company-grid">
        {list.map((c) => (
          <Link key={c.id} to={`/companies/${c.id}`} className="card company-card">
            <div className="row-item">
              <span className="company-logo" aria-hidden="true">{c.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}</span>
            </div>
            <h3>{c.name}</h3>
            <p className="muted small">{c.type_name} · {c.location} · {c.size}</p>
            <p className="small">{c.industry}</p>
            <div className="chips">{c.jobs.map((j) => <span key={j.index} className="chip">{posName[j.position_id]?.split(" (")[0]}, {levelName[j.level] || j.level}</span>)}</div>
          </Link>
        ))}
      </div>
    </main>
  );
}

export function CompanyDetail() {
  const { id } = useParams();
  const [c, setC] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get(`/companies/${id}`).then((r) => setC(r.data)).catch(async (e) => setError(await errMsg(e)));
  }, [id]);

  if (error) return <main className="page"><p className="error">{error}</p></main>;
  if (!c) return <main className="page center muted">Đang tải…</main>;

  return (
    <main className="page">
      <p><Link to="/companies">← Thư viện công ty</Link></p>
      <section className="card">
        <div className="row-item">
          <div>
            <h1 className="mt0">{c.name}</h1>
            <p className="muted">{c.type_name} · {c.location} · {c.size}</p>
          </div>
        </div>
        <p><strong>{c.industry}.</strong> {c.about}</p>
        <div className="grid-2">
          <div>
            <h3>Văn hoá làm việc</h3>
            <ul className="list">{c.culture.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
          <div>
            <h3>Yêu cầu riêng của công ty</h3>
            <p className="small">{c.requirements}</p>
            <p className="small muted">
              {c.language === "en"
                ? "Buổi phỏng vấn diễn ra hoàn toàn bằng tiếng Anh, báo cáo và email kết quả cũng bằng tiếng Anh."
                : "Phỏng vấn bằng tiếng Việt. Nếu công ty yêu cầu tiếng Anh, HR sẽ hỏi 1 câu bằng tiếng Anh."}
            </p>
          </div>
        </div>
      </section>

      <h2>Vị trí đang tuyển</h2>
      {c.jobs.map((j, i) => (
        <section key={i} className="card job">
          <h3 className="mt0">{j.title}</h3>
          <pre className="jd-text">{j.jd}</pre>
        </section>
      ))}

      {c.showcase.length > 0 && (
        <p>Có buổi phỏng vấn mẫu tại công ty này: {c.showcase.map((s) => <Link key={s} to={`/showcase/${s}`} className="chip chip-btn">Xem buổi mẫu</Link>)}</p>
      )}
    </main>
  );
}
