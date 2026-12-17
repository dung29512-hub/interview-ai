import { useState } from "react";
import api, { errMsg } from "../api.js";

const CATEGORIES = ["Ngôn ngữ", "Framework/Thư viện", "Cơ sở dữ liệu", "Công cụ/DevOps", "Kỹ năng mềm", "Khác"];
const LEVELS = [["intern", "Intern"], ["fresher", "Fresher"], ["junior", "Junior"]];

const lines = (text) => text.split("\n").map((x) => x.trim()).filter(Boolean);

/**
 * Xác nhận dữ liệu CV: AI có thể đọc sai CV, nên ứng viên xem lại, sửa rồi xác nhận
 * trước khi phỏng vấn. Hội đồng chỉ dùng bản đã xác nhận.
 * Props: cv (kèm analysis), onSaved(cvMới), onCancel (tuỳ chọn)
 */
export default function CVConfirm({ cv, onSaved, onCancel }) {
  const a = cv.analysis || {};
  const [form, setForm] = useState({
    candidate_name: a.candidate_name || "",
    summary: a.summary || "",
    estimated_level: a.estimated_level || "fresher",
    skills: (a.skills || []).map((s) => ({ name: s.name, category: s.category || "Khác", evidence: s.evidence || "" })),
    projects: (a.projects || []).join("\n"),
    languages: (a.languages || []).map((x) => (x.level ? `${x.language} | ${x.level}` : x.language)).join("\n"),
    certificates: (a.certificates || []).join("\n"),
    github: a.github || "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setSkill = (i, k, v) => setForm((f) => ({ ...f, skills: f.skills.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }));
  const addSkill = () => setForm((f) => ({ ...f, skills: [...f.skills, { name: "", category: "Khác", evidence: "" }] }));
  const removeSkill = (i) => setForm((f) => ({ ...f, skills: f.skills.filter((_, j) => j !== i) }));

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const body = {
        candidate_name: form.candidate_name,
        summary: form.summary,
        estimated_level: form.estimated_level,
        skills: form.skills.filter((s) => s.name.trim()),
        projects: lines(form.projects),
        languages: lines(form.languages).map((l) => {
          const [language, level = ""] = l.split("|").map((x) => x.trim());
          return { language, level };
        }),
        certificates: lines(form.certificates),
        github: form.github,
      };
      const r = await api.put(`/cvs/${cv.id}/analysis`, body);
      onSaved(r.data);
    } catch (e) {
      setError(await errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cv-confirm">
      <p className="small">
        AI có thể đọc sai CV. Hãy kiểm tra và sửa các thông tin dưới đây rồi bấm <strong>Xác nhận</strong>.
        Hội đồng chỉ dùng bản bạn đã xác nhận. Kỹ năng để trống minh chứng sẽ được hội đồng hỏi kiểm chứng.
      </p>
      <div className="grid-2">
        <label>Họ tên
          <input value={form.candidate_name} onChange={(e) => set("candidate_name", e.target.value)} />
        </label>
        <label>Cấp độ ước tính
          <select value={form.estimated_level} onChange={(e) => set("estimated_level", e.target.value)}>
            {LEVELS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      </div>
      <label>GitHub (không bắt buộc, nên có)
        <input value={form.github} onChange={(e) => set("github", e.target.value)} placeholder="https://github.com/ten-cua-ban" />
        <span className="small muted">Hệ thống đọc repo công khai (bỏ repo fork) để kiểm chứng kỹ năng, và hội đồng có thể hỏi về chính dự án của bạn.
          Không chấm điểm theo số sao hay số repo.</span>
      </label>
      <label>Tóm tắt hồ sơ
        <textarea rows={2} value={form.summary} onChange={(e) => set("summary", e.target.value)} />
      </label>

      <h4>Kỹ năng</h4>
      <div className="skill-edit">
        {form.skills.map((s, i) => (
          <div key={i} className="skill-row">
            <input aria-label="Tên kỹ năng" placeholder="Kỹ năng" value={s.name} onChange={(e) => setSkill(i, "name", e.target.value)} />
            <select aria-label="Nhóm" value={s.category} onChange={(e) => setSkill(i, "category", e.target.value)}>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <input aria-label="Minh chứng" placeholder="Minh chứng: dùng trong dự án/công việc nào (để trống nếu chưa có)"
              value={s.evidence} onChange={(e) => setSkill(i, "evidence", e.target.value)} />
            <button type="button" className="btn btn-ghost small" onClick={() => removeSkill(i)} aria-label={`Xoá ${s.name}`}>Xoá</button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost small" onClick={addSkill}>+ Thêm kỹ năng</button>
      </div>

      <div className="grid-2">
        <label>Dự án (mỗi dòng một dự án)
          <textarea rows={3} value={form.projects} onChange={(e) => set("projects", e.target.value)} />
        </label>
        <label>Ngoại ngữ (mỗi dòng: ngôn ngữ | trình độ)
          <textarea rows={3} value={form.languages} onChange={(e) => set("languages", e.target.value)} placeholder="Tiếng Anh | TOEIC 650" />
        </label>
      </div>
      <label>Chứng chỉ (mỗi dòng một chứng chỉ)
        <textarea rows={2} value={form.certificates} onChange={(e) => set("certificates", e.target.value)} />
      </label>

      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Đang lưu…" : "Xác nhận thông tin CV"}</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel} disabled={busy}>Huỷ</button>}
      </div>
    </div>
  );
}

export function ConfirmBadge({ analysis }) {
  if (!analysis) return null;
  if (analysis.confirmed) {
    const n = analysis.edited_fields?.length || 0;
    return <span className="badge good">Đã xác nhận{n ? ` · đã sửa ${n} mục` : ""}</span>;
  }
  return <span className="badge warn">Chưa xác nhận</span>;
}

/** Tóm tắt GitHub đã đọc (hiện ở trang Hồ sơ CV và bước 1 khi tạo buổi). */
export function GithubInfo({ analysis }) {
  const g = analysis?.github_data;
  if (!analysis?.github) return null;
  if (!g || g.error) {
    return <p className="small warn-text">GitHub {analysis.github}: {g?.error || "chưa đọc được"}. Bấm "Sửa thông tin CV" rồi xác nhận lại để thử lại.</p>;
  }
  return (
    <div className="small github-info">
      <a href={g.url} target="_blank" rel="noreferrer">{g.url}</a> · {g.repos.length} repo của bạn được dùng làm minh chứng
      {g.forks_skipped ? ` (bỏ qua ${g.forks_skipped} repo fork)` : ""}
      <ul className="list">
        {g.repos.map((r) => <li key={r.name}><strong>{r.name}</strong>{r.languages?.length ? ` · ${r.languages.join(", ")}` : ""}{r.description ? ` · ${r.description}` : ""}</li>)}
      </ul>
    </div>
  );
}
