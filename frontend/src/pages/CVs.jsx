import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api, { errMsg } from "../api.js";
import { formatDate } from "../constants.js";
import CVConfirm, { ConfirmBadge, GithubInfo } from "../components/CVConfirm.jsx";

function Analysis({ a }) {
  if (!a) return <p className="muted small">Chưa phân tích được CV này (hệ thống đang bận). Mở lại sau để phân tích.</p>;
  return (
    <div className="analysis">
      <p className="muted">{a.summary}</p>
      <div className="chips">
        {a.skills.map((s) => (
          <span key={s.name} className={`chip ${s.evidence ? "chip-ok" : "chip-warn"}`} title={s.evidence || "Chưa thấy minh chứng"}>
            {s.name}
          </span>
        ))}
      </div>
      {a.unproven_skills?.length > 0 && <p className="small warn-text">Chưa có minh chứng (sẽ bị hỏi kiểm chứng): {a.unproven_skills.join(", ")}</p>}
      {a.languages?.length > 0 && <p className="small">Ngoại ngữ: {a.languages.map((x) => `${x.language}${x.level ? ` (${x.level})` : ""}`).join(", ")}</p>}
      {a.certificates?.length > 0 && <p className="small">Chứng chỉ: {a.certificates.join(", ")}</p>}
      <GithubInfo analysis={a} />
      {a.missing_info?.length > 0 && <p className="small muted">Nên bổ sung: {a.missing_info.join("; ")}</p>}
    </div>
  );
}

export default function CVs() {
  const navigate = useNavigate();
  const [cvs, setCvs] = useState(null);
  const [samples, setSamples] = useState([]);
  const [open, setOpen] = useState(null); // CV đang xem chi tiết
  const [sample, setSample] = useState(null); // CV mẫu đang xem
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false); // đang sửa / xác nhận dữ liệu CV

  const saved = (doc) => {
    setOpen(doc);
    setEditing(false);
    setCvs((l) => l.map((x) => (x.id === doc.id ? { ...x, confirmed: doc.confirmed, candidate_name: doc.candidate_name } : x)));
  };

  useEffect(() => {
    Promise.all([api.get("/cvs"), api.get("/sample-cvs")])
      .then(([a, b]) => { setCvs(a.data); setSamples(b.data); })
      .catch(async (e) => setError(await errMsg(e)));
  }, []);

  const run = async (label, fn) => {
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(await errMsg(e));
    } finally {
      setBusy("");
    }
  };

  const upload = (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("CV phải là file PDF");
      return;
    }
    doUpload(file);
  };

  const doUpload = (file) => run("Đang đọc và phân tích CV…", async () => {
    const fd = new FormData();
    fd.append("cv", file);
    const r = await api.post("/cvs", fd);
    setCvs((l) => [r.data, ...l]);
    setOpen(r.data);
    setEditing(!!r.data.analysis); // vừa tải lên: mời xác nhận ngay
  });

  const view = (id) => run("Đang tải phân tích…", async () => {
    setOpen((await api.get(`/cvs/${id}`)).data);
    setEditing(false);
  });

  const rename = (cv) => {
    const name = window.prompt("Tên mới cho CV", cv.filename);
    if (!name?.trim()) return;
    run("Đang đổi tên…", async () => {
      const r = await api.patch(`/cvs/${cv.id}`, { filename: name });
      setCvs((l) => l.map((x) => (x.id === cv.id ? { ...x, ...r.data } : x)));
      if (open?.id === cv.id) setOpen((o) => ({ ...o, filename: r.data.filename }));
    });
  };

  const remove = (cv) => {
    if (!window.confirm(`Xoá CV "${cv.filename}"? Các buổi phỏng vấn cũ vẫn giữ nội dung.`)) return;
    run("Đang xoá…", async () => {
      await api.delete(`/cvs/${cv.id}`);
      setCvs((l) => l.filter((x) => x.id !== cv.id));
      if (open?.id === cv.id) setOpen(null);
    });
  };

  const useSample = (s) => run("Đang thêm CV mẫu vào hồ sơ…", async () => {
    const r = await api.post(`/sample-cvs/${s.id}/use`);
    setCvs((l) => [r.data, ...l]);
    setOpen(r.data);
    setEditing(!!r.data.analysis);
    setSample(null);
  });

  if (error && !cvs) return <main className="page"><p className="error">{error}</p></main>;
  if (!cvs) return <main className="page center muted">Đang tải…</main>;

  return (
    <main className="page">
      <h1>Hồ sơ CV</h1>
      {busy && <p className="muted">{busy}</p>}
      {error && <p className="error">{error}</p>}

      <div className="grid-2">
        <section className="card">
          <div className="row-item">
            <h2 className="mt0">CV của bạn</h2>
            <label className="btn btn-primary">
              Tải CV lên (PDF)
              <input type="file" accept="application/pdf" hidden onChange={(e) => upload(e.target.files[0])} />
            </label>
          </div>
          {cvs.length === 0 && <p className="muted">Chưa có CV. Tải CV PDF lên hoặc dùng một CV mẫu bên cạnh.</p>}
          {cvs.map((cv) => (
            <div key={cv.id} className={`row-item ${open?.id === cv.id ? "selected" : ""}`}>
              <button type="button" className="link-btn" onClick={() => view(cv.id)}>
                <strong>{cv.filename}</strong>
                <span className="muted small meta-line">{formatDate(cv.created_at)}{cv.analyzed ? (cv.confirmed ? " · đã xác nhận" : " · chưa xác nhận") : ", chưa phân tích"}</span>
              </button>
              <span className="row-actions">
                <button type="button" className="btn btn-ghost" onClick={() => rename(cv)}>Đổi tên</button>
                <button type="button" className="btn btn-ghost" onClick={() => remove(cv)}>Xoá</button>
              </span>
            </div>
          ))}
          {open && (
            <div className="cv-detail">
              <h3>{open.filename} <ConfirmBadge analysis={open.analysis} /></h3>
              {open.analysis && (editing || !open.analysis.confirmed) ? (
                <CVConfirm key={open.id} cv={open} onSaved={saved} onCancel={open.analysis.confirmed ? () => setEditing(false) : null} />
              ) : (
                <>
                  <Analysis a={open.analysis} />
                  <div className="actions">
                    <button type="button" className="btn btn-primary" onClick={() => navigate(`/new?cv=${open.id}`)}>Phỏng vấn với CV này</button>
                    {open.analysis && <button type="button" className="btn" onClick={() => setEditing(true)}>Sửa thông tin CV</button>}
                    <Link to="/companies" className="btn">Chọn công ty</Link>
                  </div>
                </>
              )}
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="mt0">CV mẫu tham khảo</h2>
          <p className="muted small">Bản tốt và bản cần sửa, có chú thích chỗ nào hội đồng đánh giá cao và chỗ nào dễ bị hỏi khó.</p>
          {samples.map((s) => (
            <div key={s.id} className={`row-item ${sample?.id === s.id ? "selected" : ""}`}>
              <button type="button" className="link-btn" onClick={() => setSample(s)}>
                <strong>{s.title}</strong>
                <div className="muted small">{s.summary}</div>
              </button>
              <span className={`badge ${s.quality === "good" ? "good" : "warn"}`}>{s.quality === "good" ? "Tốt" : "Cần sửa"}</span>
            </div>
          ))}
        </section>
      </div>

      {sample && (
        <section className="card sample-cv">
          <div className="row-item">
            <h2 className="mt0">{sample.title}</h2>
            <button type="button" className="btn btn-ghost" onClick={() => setSample(null)}>Đóng</button>
          </div>
          <div className="grid-2">
            <pre className="cv-text">{sample.text}</pre>
            <div>
              <h3 className="mt0">Nhận xét</h3>
              {sample.notes.map((n, i) => (
                <p key={i} className={`note note-${n.type}`}>
                  <span className={`badge ${n.type === "good" ? "good" : "warn"}`}>{n.type === "good" ? "Tốt" : n.type === "bad" ? "Cần sửa" : "Gợi ý"}</span>{" "}
                  <strong>{n.part}:</strong> {n.note}
                </p>
              ))}
              <div className="actions">
                <button type="button" className="btn btn-primary" onClick={() => useSample(sample)}>Dùng CV này để phỏng vấn thử</button>
              </div>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
