// Quản trị: thay người trong hội đồng phỏng vấn ngay trên web (tên, chức danh, giọng, ảnh, clip)
import { useEffect, useState } from "react";
import api, { errMsg } from "../api.js";
import { AGENTS, mediaFor } from "../constants.js";
import { useSite } from "../site.jsx";

const SLOTS = [
  { key: "photo", label: "Ảnh đại diện", accept: "image/jpeg,image/png,image/webp", hint: "JPG/PNG, ảnh chân dung ngang 16:10" },
  { key: "idle", label: "Clip đang nghe", accept: "video/mp4,video/webm", hint: "MP4 5–10 giây, không tiếng" },
  { key: "talk", label: "Clip đang nói", accept: "video/mp4,video/webm", hint: "MP4 5–10 giây, miệng cử động" },
  { key: "think", label: "Clip đang ghi chép", accept: "video/mp4,video/webm", hint: "Không bắt buộc" },
];

export default function PanelEditor() {
  const { setSite } = useSite();
  const [site, setValue] = useState(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/admin/content/site").then((r) => setValue(r.data.value)).catch(async (e) => setError(await errMsg(e)));
  }, []);
  if (!site) return <>{error ? <p className="error">{error}</p> : <p className="muted">Đang tải…</p>}</>;

  const setAgent = (k, patch) => setValue((v) => ({ ...v, agents: { ...v.agents, [k]: { ...v.agents[k], ...patch } } }));
  const setMedia = (k, patch) => setValue((v) => ({ ...v, agents: { ...v.agents, [k]: { ...v.agents[k], media: { ...(v.agents[k].media || {}), ...patch } } } }));

  const upload = async (k, slot, file) => {
    if (!file) return;
    setBusy(`${k}-${slot}`); setError(""); setMsg("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await api.post(`/admin/agent-media/${k}/${slot}`, fd);
      setMedia(k, { [slot]: r.data.url });
      setMsg("Đã tải lên. Bấm Lưu thay đổi để áp dụng.");
    } catch (e) {
      setError(await errMsg(e));
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    setBusy("save"); setError(""); setMsg("");
    try {
      const r = await api.put("/admin/content/site", { value: site });
      setSite(r.data.value);
      setMsg("Đã lưu. Hội đồng mới hiện ngay ở trang chủ và phòng phỏng vấn.");
    } catch (e) {
      setError(await errMsg(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <h1>Hội đồng phỏng vấn</h1>
      <p className="muted">
        Thay người trong hội đồng: đổi tên, chức danh, giọng đọc, ảnh và clip. Đã thay ảnh mà chưa tải clip thì hội đồng
        dùng ảnh tĩnh kèm hiệu ứng khi nói. Clip nên tạo từ chính ảnh đó (Kling, PixVerse…), vòng lặp 5–10 giây, không tiếng.
      </p>
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={save} disabled={!!busy}>{busy === "save" ? "Đang lưu…" : "Lưu thay đổi"}</button>
      </div>
      {msg && <p className="notice">{msg}</p>}
      {error && <p className="error">{error}</p>}

      <div className="panel-editor">
        {AGENTS.map((ag) => {
          const a = site.agents[ag.key] || {};
          const m = mediaFor(ag.key, a.media);
          const custom = a.media && Object.values(a.media).some(Boolean);
          return (
            <section key={ag.key} className="card pe-card">
              <div className="pe-preview">
                {m.videos.idle
                  ? <video src={m.videos.idle} poster={m.photo} autoPlay loop muted playsInline />
                  : <img src={m.photo} alt="" />}
                <span className="pe-name"><b>{a.full_name}</b>{a.title}</span>
              </div>
              <div className="form pe-form">
                <label>Họ tên đầy đủ<input value={a.full_name || ""} onChange={(e) => setAgent(ag.key, { full_name: e.target.value })} /></label>
                <div className="grid-2">
                  <label>Cách gọi trong lời thoại<input value={a.name || ""} placeholder="vd. Chị Mai" onChange={(e) => setAgent(ag.key, { name: e.target.value })} /></label>
                  <label>Chức danh<input value={a.title || ""} onChange={(e) => setAgent(ag.key, { title: e.target.value })} /></label>
                </div>
                <label>Giọng đọc
                  <select value={a.voice || ""} onChange={(e) => setAgent(ag.key, { voice: e.target.value })}>
                    <option value="">Mặc định</option>
                    <option value="female">Giọng nữ</option>
                    <option value="male">Giọng nam</option>
                  </select>
                </label>
                <div className="pe-slots">
                  {SLOTS.map((sl) => {
                    const cur = a.media?.[sl.key];
                    return (
                      <div key={sl.key} className="pe-slot">
                        <span className="pe-slot-label">{sl.label}{cur ? <i className="badge good">Đã tải</i> : null}</span>
                        <small className="muted">{sl.hint}</small>
                        <div className="row-actions">
                          <label className="btn btn-sm pe-upload">
                            {busy === `${ag.key}-${sl.key}` ? "Đang tải…" : cur ? "Thay tệp" : "Tải lên"}
                            <input type="file" accept={sl.accept} hidden disabled={!!busy}
                              onChange={(e) => { upload(ag.key, sl.key, e.target.files?.[0]); e.target.value = ""; }} />
                          </label>
                          {cur && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMedia(ag.key, { [sl.key]: "" })}>Bỏ</button>}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {custom && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAgent(ag.key, { media: {} })}>
                    Dùng lại ảnh và clip gốc
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
