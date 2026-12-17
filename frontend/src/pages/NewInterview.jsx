import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import api, { errMsg } from "../api.js";
import AgentAvatar from "../components/AgentAvatar.jsx";
import { AGENTS, formatDate } from "../constants.js";
import CVConfirm, { ConfirmBadge, GithubInfo } from "../components/CVConfirm.jsx";

export default function NewInterview() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [catalog, setCatalog] = useState(null);
  const [cvs, setCvs] = useState([]);
  const [cv, setCv] = useState(null); // CV đang chọn (kèm phân tích)
  const [form, setForm] = useState({ mode: "real", position_id: "", level: "fresher", company_type: "general", language: "vi", coding: true, jd: "", company_name: "", company_notes: "" });
  const [match, setMatch] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.get("/catalog"), api.get("/cvs")])
      .then(async ([c, l]) => {
        setCatalog(c.data);
        setCvs(l.data);
        const p = c.data.positions[0];
        setForm((f) => ({ ...f, position_id: p.id, jd: p.jd }));
        const cvId = params.get("cv"); // đến từ Hồ sơ CV (dùng CV mẫu)
        if (cvId) {
          try {
            const doc = (await api.get(`/cvs/${cvId}`)).data;
            setCv(doc);
          } catch {
            /* CV không còn: để người dùng chọn lại */
          }
        }
      })
      .catch(async (e) => setError(await errMsg(e)));
  }, [params]);

  const positionsById = Object.fromEntries((catalog?.positions || []).map((p) => [p.id, p]));
  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (k === "position_id" || k === "jd") setMatch(null);
  };
  const choosePosition = (id) => {
    setForm((f) => ({ ...f, position_id: id, jd: positionsById[id]?.jd || f.jd }));
    setMatch(null);
  };

  const applyAnalysis = (doc) => {
    setCv(doc);
    setMatch(null);
    const a = doc.analysis;
    if (a) { // gợi ý vị trí và cấp độ theo CV
      if (a.suggested_positions?.[0] && positionsById[a.suggested_positions[0]]) choosePosition(a.suggested_positions[0]);
      if (a.estimated_level) set("level", a.estimated_level);
    }
  };

  const upload = async (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("CV phải là file PDF");
      return;
    }
    const fd = new FormData();
    fd.append("cv", file);
    setBusy("Đang đọc và phân tích CV…");
    setError("");
    try {
      const r = await api.post("/cvs", fd);
      setCvs((l) => [r.data, ...l]);
      applyAnalysis(r.data);
    } catch (e) {
      setError(await errMsg(e));
    } finally {
      setBusy("");
    }
  };

  const selectCv = async (id) => {
    setBusy("Đang tải phân tích CV…");
    setError("");
    try {
      applyAnalysis((await api.get(`/cvs/${id}`)).data);
    } catch (e) {
      setError(await errMsg(e));
    } finally {
      setBusy("");
    }
  };

  const removeCv = async (id) => {
    if (!window.confirm("Xoá CV này? Các buổi phỏng vấn cũ vẫn giữ nội dung.")) return;
    try {
      await api.delete(`/cvs/${id}`);
      setCvs((l) => l.filter((c) => c.id !== id));
      if (cv?.id === id) setCv(null);
    } catch (e) {
      setError(await errMsg(e));
    }
  };

  const checkMatch = async () => {
    setBusy("Đang so khớp CV với JD…");
    setError("");
    try {
      setMatch((await api.post(`/cvs/${cv.id}/match`, { position_id: form.position_id, jd: form.jd })).data);
    } catch (e) {
      setError(await errMsg(e));
    } finally {
      setBusy("");
    }
  };

  const start = async () => {
    if (!cv) {
      setError("Hãy chọn hoặc tải lên CV");
      return;
    }
    if (!form.jd.trim()) {
      setError("JD đang trống");
      return;
    }
    if (cv.analysis && !cv.analysis.confirmed) {
      setError("Hãy xem lại và xác nhận thông tin CV (bước 1) trước khi phỏng vấn");
      return;
    }
    setBusy("Đang mời hội đồng vào phòng…");
    setError("");
    try {
      const r = await api.post("/interviews", { ...form, cv_id: cv.id, match });
      navigate(`/interview/${r.data.id}`);
    } catch (e) {
      setError(await errMsg(e));
      setBusy("");
    }
  };

  if (!catalog) return <main className="page center muted">{error || "Đang tải…"}</main>;
  const a = cv?.analysis;
  const ctype = catalog.company_types.find((c) => c.id === form.company_type);
  const level = catalog.levels.find((l) => l.id === form.level);

  return (
    <main className="page">
      <section className="hero">
        <div>
          <h1>Thiết lập buổi phỏng vấn</h1>
          <p className="muted">
            Tải CV, chọn vị trí và loại hình công ty. Ba thành viên hội đồng phỏng vấn bạn, sau đó hội đồng chấm,
            một giám khảo độc lập chấm lại, và kết quả được gửi qua email.
          </p>
        </div>
        <div className="hero-agents">
          {AGENTS.map((ag) => (
            <div key={ag.key} className="hero-agent">
              <AgentAvatar agentKey={ag.key} size={76} />
              <strong className="small">{ag.fullName}</strong>
              <span className="muted small">{ag.title}</span>
            </div>
          ))}
        </div>
      </section>

      <p className="small muted">Muốn tham khảo JD của một công ty cụ thể? Xem trong <Link to="/companies">Thư viện JD</Link> rồi dán JD vào ô bên dưới.</p>

      {/* ---------- Bước 1: CV ---------- */}
      <section className="card form">
        <h2 className="mt0"><span className="step-no">1</span> CV của bạn</h2>
        <label className="file-drop">
          <input type="file" accept="application/pdf,.pdf" onChange={(e) => upload(e.target.files[0])} disabled={!!busy} />
          <span className="file-icon" aria-hidden="true">PDF</span>
          <span>Tải CV mới (PDF, tối đa 5 MB). CV được lưu lại để dùng cho các lần sau.</span>
        </label>
        {cvs.length > 0 && (
          <div className="cv-list">
            {cvs.map((c) => (
              <div key={c.id} className={`cv-item ${cv?.id === c.id ? "active" : ""}`}>
                <button type="button" className="cv-pick" onClick={() => selectCv(c.id)} disabled={!!busy}>
                  <strong>{c.filename}</strong>
                  <span className="muted small">{c.candidate_name || "–"} · {formatDate(c.created_at)}</span>
                </button>
                <button type="button" className="btn btn-ghost small" onClick={() => removeCv(c.id)} aria-label={`Xoá ${c.filename}`}>Xoá</button>
              </div>
            ))}
          </div>
        )}

        {cv && !a && <p className="muted">Chưa phân tích được CV này (hệ thống đang bận). Bạn vẫn có thể phỏng vấn.</p>}
        {a && !a.confirmed && (
          <div className="card-inner">
            <p className="warn-text"><strong>Bước bắt buộc:</strong> xác nhận thông tin AI đọc từ CV <ConfirmBadge analysis={a} /></p>
            <CVConfirm key={cv.id} cv={cv} onSaved={(doc) => {
              applyAnalysis(doc);
              setCvs((l) => l.map((x) => (x.id === doc.id ? { ...x, confirmed: true } : x)));
            }} />
          </div>
        )}
        {a && a.confirmed && (
          <div className="analysis">
            <p><strong>{a.candidate_name || "Ứng viên"}</strong> · ước tính cấp độ <strong>{catalog.levels.find((l) => l.id === a.estimated_level)?.name}</strong> <ConfirmBadge analysis={a} /></p>
            <p className="muted">{a.summary}</p>
            <div className="chips">
              {a.skills.map((s) => (
                <span key={s.name} className={`chip ${s.evidence ? "chip-ok" : "chip-warn"}`} title={s.evidence || "Chưa thấy minh chứng trong CV"}>
                  {s.name}
                </span>
              ))}
            </div>
            {a.unproven_skills?.length > 0 && (
              <p className="small warn-text">Kỹ năng chưa có minh chứng (hội đồng sẽ hỏi kiểm chứng): {a.unproven_skills.join(", ")}</p>
            )}
            {(a.languages?.length > 0 || a.certificates?.length > 0) && (
              <p className="small">
                {a.languages?.length > 0 && <>Ngoại ngữ: {a.languages.map((x) => `${x.language}${x.level ? ` (${x.level})` : ""}`).join(", ")}. </>}
                {a.certificates?.length > 0 && <>Chứng chỉ: {a.certificates.join(", ")}.</>}
              </p>
            )}
            <GithubInfo analysis={a} />
            {a.missing_info?.length > 0 && <p className="small muted">CV nên bổ sung: {a.missing_info.join("; ")}</p>}
            {a.suggested_positions?.length > 0 && (
              <p className="small">Vị trí gợi ý:{" "}
                {a.suggested_positions.map((id) => (
                  <button key={id} type="button" className="chip chip-btn" onClick={() => choosePosition(id)}>{positionsById[id]?.name}</button>
                ))}
              </p>
            )}
          </div>
        )}
      </section>

      {/* ---------- Chế độ ---------- */}
      <section className="card form">
        <h2 className="mt0">Chế độ</h2>
        <div className="mode-pick">
          {[["practice", "Luyện tập", "Có nút Gợi ý khi bí (câu dùng gợi ý tối đa 8 điểm), nhận xét ngay sau mỗi câu, kết quả có ngay. Rời tab chỉ bị nhắc nhở. Phù hợp khi mới làm quen."],
            ["real", "Phỏng vấn thật", "Như buổi phỏng vấn thật: không gợi ý, toàn màn hình, rời tab bị cảnh cáo (lần 4 kết thúc buổi), kết quả gửi qua email."]]
            .map(([id, name, desc]) => (
              <label key={id} className={`mode-card ${form.mode === id ? "on" : ""}`}>
                <input type="radio" name="mode" checked={form.mode === id} onChange={() => set("mode", id)} />
                <strong>{name}</strong>
                <span className="small muted">{desc}</span>
              </label>
            ))}
        </div>
        {form.level === "intern" && form.mode === "real" && (
          <p className="small muted">Mới phỏng vấn lần đầu? Thử chế độ Luyện tập vài buổi trước. Cách chấm điểm ở hai chế độ là như nhau.</p>
        )}
      </section>

      {/* ---------- Bước 2: thiết lập ---------- */}
      <section className="card form">
        <h2 className="mt0"><span className="step-no">2</span> Thiết lập buổi phỏng vấn</h2>
        <div className="grid-2">
          <label>Vị trí ứng tuyển
            <select value={form.position_id} onChange={(e) => choosePosition(e.target.value)}>
              {catalog.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>Cấp độ
            <select value={form.level} onChange={(e) => set("level", e.target.value)}>
              {catalog.levels.map((l) => <option key={l.id} value={l.id}>{l.name} (ngưỡng đạt {l.pass_score}{l.github_required ? ", cần GitHub" : ""})</option>)}
            </select>
          </label>
          <label>Loại hình công ty
            <select value={form.company_type} onChange={(e) => {
              const v = e.target.value;
              // công ty nước ngoài: phỏng vấn tiếng Anh; công ty Việt Nam: tiếng Việt
              setForm((f) => ({ ...f, company_type: v, language: v === "foreign" ? "en" : "vi" }));
            }}>
              {catalog.company_types.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>Ngôn ngữ phỏng vấn
            <input value={form.language === "en" ? "Tiếng Anh (công ty nước ngoài)" : "Tiếng Việt (công ty Việt Nam)"} readOnly />
          </label>
        </div>
        <p className="small muted">
          {level?.name}: {level?.difficulty}. {ctype?.name}: coi trọng {ctype?.focus}.
          Trọng số HR {Math.round(ctype.weights.hr * 100)}% · Tech Lead {Math.round(ctype.weights.tech_lead * 100)}% · Manager {Math.round(ctype.weights.manager * 100)}%.
        </p>
        <label className="check">
          <input type="checkbox" checked={form.coding} onChange={(e) => set("coding", e.target.checked)} />
          Tech Lead ra 1 bài lập trình nhỏ ({positionsById[form.position_id]?.coding_lang})
        </label>
        <label>Mô tả công việc (JD), có thể dán JD thật của công ty
          <textarea rows={6} value={form.jd} onChange={(e) => set("jd", e.target.value)} />
        </label>
        <div className="grid-2">
          <label>Tên công ty (tuỳ chọn)
            <input value={form.company_name} onChange={(e) => set("company_name", e.target.value)} placeholder="VD: Công ty ABC" />
          </label>
          <label>Đặc điểm / yêu cầu riêng của công ty (tuỳ chọn)
            <textarea rows={2} value={form.company_notes} onChange={(e) => set("company_notes", e.target.value)}
              placeholder="VD: làm việc với khách hàng Nhật, onsite 3 tháng, cần TOEIC 600, OT mùa cao điểm…" />
          </label>
        </div>
        {form.company_type === "outsource" && (
          <p className="small muted">Công ty outsource: HR sẽ hỏi 1 câu bằng tiếng Anh để kiểm tra ngoại ngữ (cũng áp dụng khi JD/CV ghi TOEIC, IELTS, tiếng Anh).</p>
        )}
        <p className="small muted">Khung năng lực Tech Lead sẽ đánh giá: {positionsById[form.position_id]?.competencies.join(" · ")}</p>

        <div className="actions">
          <button type="button" className="btn" onClick={checkMatch} disabled={!cv || !!busy}>Kiểm tra độ phù hợp CV – JD</button>
        </div>
        {match && (
          <div className="match">
            <div className="match-head">
              <strong>Độ phù hợp: {match.match_percent}%</strong>
              <div className="score-bar"><div className={`score-fill ${match.match_percent >= 70 ? "good" : match.match_percent >= 50 ? "ok" : "low"}`} style={{ width: `${match.match_percent}%` }} /></div>
            </div>
            <ul className="req-list">
              {match.requirements.map((r) => (
                <li key={r.skill} className={r.matched ? "ok" : "no"}>
                  <span aria-hidden="true">{r.matched ? "✓" : "✗"}</span> {r.skill} <span className="muted small">({r.importance}{r.evidence ? ` · ${r.evidence}` : ""})</span>
                </li>
              ))}
            </ul>
            {match.advice?.length > 0 && <p className="small"><strong>Nên bổ sung:</strong> {match.advice.join("; ")}</p>}
          </div>
        )}

        {error && <p className="error">{error}</p>}
        {busy && <p className="thinking"><span className="dot" /> {busy}</p>}
        <button type="button" className="btn btn-primary btn-lg" onClick={start} disabled={!cv || !!busy}>Bắt đầu phỏng vấn</button>
      </section>
    </main>
  );
}
