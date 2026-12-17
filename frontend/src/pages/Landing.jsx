import { memo, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AgentMedia from "../components/AgentMedia.jsx";
import { AGENT_BY_KEY, AGENTS } from "../constants.js";
import TopBar from "../components/TopBar.jsx";
import api from "../api.js";
import { useAuth } from "../App.jsx";
import { useSite } from "../site.jsx";

// Toàn bộ chữ, thứ tự và việc ẩn/hiện các khối lấy từ nội dung "site" do admin sửa trên trang Quản trị.

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Khai báo ngoài LivePanel và memo: tin nhắn cũ không bị dựng lại (và không chạy lại hiệu ứng) mỗi khi chữ mới hiện
const Bubble = memo(function Bubble({ who, agent, text, typing }) {
  if (who === "me") return <div className="l-msg me"><p>{text}</p></div>;
  const a = AGENT_BY_KEY[agent] || AGENTS[0];
  return (
    <div className="l-msg">
      <img src={a.photo} alt="" />
      <div>
        <span>{a.fullName}</span>
        <p>{text}{typing && <i className="caret" />}</p>
      </div>
    </div>
  );
});

function LivePanel({ lines, label }) {
  const [log, setLog] = useState([]);          // tin nhắn đã gửi xong
  const [draft, setDraft] = useState(null);    // câu hỏi đang hiện dần: { id, agent, text }
  const [replying, setReplying] = useState(false);
  const [speaking, setSpeaking] = useState(lines[0]?.agent || "hr");
  const [talking, setTalking] = useState(false);
  const [secs, setSecs] = useState(14 * 60 + 32);
  const idRef = useRef(0);

  useEffect(() => {
    const t = setInterval(() => setSecs((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!lines.length) return undefined;
    let alive = true;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    (async () => {
      for (let i = 0; alive; i = (i + 1) % lines.length) {
        const { agent, question: q, answer: a } = lines[i];
        const qid = idRef.current++;
        setSpeaking(agent);
        setTalking(true);
        if (!reduce) {
          const words = q.split(" ");
          for (let n = 1; n <= words.length && alive; n++) {
            setDraft({ id: qid, agent, text: words.slice(0, n).join(" ") });
            await wait(150);
          }
        }
        if (!alive) return;
        // cùng id với bản nháp: React giữ nguyên bong bóng, chỉ bỏ con trỏ
        setDraft(null);
        setLog((l) => [...l, { id: qid, who: "agent", agent, text: q }].slice(-6));
        await wait(900);
        setTalking(false); // hỏi xong, nhân vật chuyển sang nghe
        if (!a) { await wait(2000); continue; }
        setReplying(true);
        await wait(1500);
        if (!alive) return;
        setReplying(false);
        setLog((l) => [...l, { id: idRef.current++, who: "me", text: a }].slice(-6));
        await wait(2600);
      }
    })();
    return () => { alive = false; };
  }, [lines]);

  const mm = String(Math.floor(secs / 60)).padStart(2, "0");
  const ss = String(secs % 60).padStart(2, "0");

  return (
    <figure className="l-live" aria-label="Minh hoạ buổi phỏng vấn đang diễn ra">
      <div className="l-live-stage">
        {AGENTS.map((a) => (
          <div key={a.key} className={`l-live-tile ${a.key === speaking ? "on" : ""}`}>
            <AgentMedia agentKey={a.key} speaking={a.key === speaking && talking} level={0.6} />
            <span className="l-live-name"><b>{a.fullName}</b>{a.title}</span>
          </div>
        ))}
        <span className="l-live-rec"><i aria-hidden="true" />{label} <time>{mm}:{ss}</time></span>
      </div>
      <div className="l-chat" aria-hidden="true">
        <div className="l-chat-list">
          {log.map((m) => <Bubble key={m.id} who={m.who} agent={m.agent} text={m.text} />)}
          {draft && <Bubble key={draft.id} who="agent" agent={draft.agent} text={draft.text} typing />}
          {replying && <div key="dots" className="l-msg me"><p className="l-dots"><i /><i /><i /></p></div>}
        </div>
      </div>
    </figure>
  );
}

// Biểu tượng nét mảnh cho từng loại công ty (vẽ bằng SVG, không dùng ảnh)
const TYPE_ICON = {
  startup: <path d="M12 2c3 2 5 6 5 10l-2 3H9l-2-3c0-4 2-8 5-10Zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM9 15l-3 3 1 3 3-2m5-4 3 3-1 3-3-2" />,
  outsource: <path d="M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0Zm0 0h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z" />,
  product: <path d="M4 20V10m6 10V4m6 16v-7m4 7H2" />,
  general: <path d="M4 21V5l8-2v18m0-12h8v12M8 8h.01M8 12h.01M8 16h.01M16 13h.01M16 17h.01M2 21h20" />,
  foreign: <path d="M4 5h8M8 3v2m2 0c-.7 3.5-2.8 6.3-6 8m2-4c1.2 2 3 3.4 5 4m2 7 4.5-10L22 21m-7.5-3h6" />,
};
const AGENT_ORDER = ["hr", "tech_lead", "manager"];

function CompanyTypes({ c }) {
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [weights, setWeights] = useState({});
  useEffect(() => {
    api.get("/catalog").then((r) => setWeights(Object.fromEntries(r.data.company_types.map((t) => [t.id, t.weights])))).catch(() => {});
  }, []);
  useEffect(() => {   // tự chuyển loại công ty cho tới khi người xem tự chọn
    if (!auto) return undefined;
    const t = setInterval(() => setActive((i) => (i + 1) % c.types.length), 6000);
    return () => clearInterval(t);
  }, [auto, c.types.length]);
  const t = c.types[active] || c.types[0];
  const w = weights[t.id];
  const total = w ? AGENT_ORDER.reduce((x, k) => x + (w[k] || 0), 0) || 1 : 1;
  const asker = AGENT_BY_KEY[t.agent] || AGENTS[0];
  const pick = (i) => { setActive(i); setAuto(false); };

  return (
    <section id="cong-ty" className="l-section l-ctypes">
      <div className="l-ctypes-head">
        <h2>{c.title}</h2>
        <p className="l-sub">{c.subtitle}</p>
      </div>
      <div className="l-ctypes-body">
        <div className="l-ctype-tabs" role="tablist" aria-label="Loại công ty">
          {c.types.map((x, i) => (
            <button key={x.id} type="button" role="tab" aria-selected={i === active} className={`l-ctype-tab ${i === active ? "on" : ""}`} onClick={() => pick(i)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{TYPE_ICON[x.id] || TYPE_ICON.general}</svg>
              <span><b>{x.name}</b><small>{x.tagline}</small></span>
              {i === active && auto && <i className="l-ctype-progress" key={active} aria-hidden="true" />}
            </button>
          ))}
        </div>
        <article className="l-ctype-card" key={t.id} role="tabpanel">
          <div className="l-ctype-top">
            <span className="l-ctype-icon"><svg viewBox="0 0 24 24" aria-hidden="true">{TYPE_ICON[t.id] || TYPE_ICON.general}</svg></span>
            <div>
              <h3>{t.name}</h3>
              <p>{t.tagline}</p>
            </div>
          </div>
          <div className="l-ctype-grid">
            <div>
              <p className="l-ctype-label">Hội đồng chú ý</p>
              <ul className="l-ctype-traits">{(t.traits || []).map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
            {w && (
              <div>
                <p className="l-ctype-label">Trọng số chấm điểm</p>
                <div className="l-weight-bar" role="img" aria-label={AGENT_ORDER.map((k) => `${AGENT_BY_KEY[k].title} ${Math.round((100 * (w[k] || 0)) / total)}%`).join(", ")}>
                  {AGENT_ORDER.map((k) => <span key={k} style={{ flexGrow: w[k] || 0, background: AGENT_BY_KEY[k].color }} />)}
                </div>
                <ul className="l-weight-legend">
                  {AGENT_ORDER.map((k) => (
                    <li key={k}><i style={{ background: AGENT_BY_KEY[k].color }} />{AGENT_BY_KEY[k].title}<b>{Math.round((100 * (w[k] || 0)) / total)}%</b></li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {t.question && (
            <figure className="l-ctype-q">
              <img src={asker.photo} alt="" />
              <div>
                <figcaption>{asker.fullName} · {asker.title} có thể hỏi</figcaption>
                <blockquote>{t.question}</blockquote>
              </div>
            </figure>
          )}
        </article>
      </div>
    </section>
  );
}

// Nút "Bắt đầu": khách -> đăng ký, người dùng -> tạo buổi phỏng vấn, quản trị viên -> trang quản trị
function StartLink({ className, children }) {
  const { user } = useAuth();
  const to = !user ? "/login?mode=register" : user.role === "admin" ? "/admin" : "/new";
  return <Link to={to} className={className}>{children}</Link>;
}

/* ---------------------------------------------------------------- các khối */
const BLOCKS = {
  hero: ({ s }) => (
    <section className="l-stage">
      <div className="l-stage-inner">
        <div className="l-stage-text">
          <h1>{s.hero.title}</h1>
          <p className="l-lead">{s.hero.lead}</p>
          <div className="actions">
            <StartLink className="btn btn-primary btn-lg">{s.hero.cta_primary}</StartLink>
            <a href="#quy-trinh" className="btn btn-lg btn-outline-light">{s.hero.cta_secondary}</a>
          </div>
        </div>
        <LivePanel lines={s.dialogue || []} label={s.hero.live_label} />
      </div>
    </section>
  ),
  about: ({ s }) => (
    <section id="gioi-thieu" className="l-section l-about">
      <div>
        <h2>{s.about.title}</h2>
        {(s.about.text || "").split("\n").filter(Boolean).map((p, i) => <p key={i} className="l-about-text">{p}</p>)}
      </div>
      <ul className="l-features">
        {(s.about.features || []).map((f, i) => <li key={i}><h3>{f.title}</h3><p>{f.text}</p></li>)}
      </ul>
    </section>
  ),
  process: ({ s }) => (
    <section id="quy-trinh" className="l-section">
      <h2>{s.process.title}</h2>
      <ol className="l-steps" style={{ "--cols": Math.max(1, s.process.steps.length) }}>
        {s.process.steps.map((st, i) => <li key={i}><span className="l-when">{st.when}</span><h3>{st.title}</h3><p>{st.text}</p></li>)}
      </ol>
    </section>
  ),
  panel: ({ s }) => (
    <section id="hoi-dong" className="l-section">
      <h2>{s.panel.title}</h2>
      <p className="l-sub">{s.panel.subtitle}</p>
      <div className="l-panel">
        {AGENTS.map((a) => {
          const r = s.panel.roles?.[a.key] || {};
          return (
            <article key={a.key} className="l-person">
              <img src={a.photo} alt={`${a.fullName}, ${a.title}`} />
              <div>
                <h3>{a.fullName}</h3>
                <p className="l-role">{a.title}</p>
                {r.assesses && <p><strong>Đánh giá:</strong> {r.assesses}.</p>}
                {r.asks && <p className="muted">{r.asks}</p>}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  ),
  rules: ({ s }) => (
    <section id="cham-diem" className="l-band">
      <div className="l-band-inner">
        <h2>{s.rules.title}</h2>
        <p className="l-sub">{s.rules.subtitle}</p>
        {s.rules.marking?.length > 0 && (
          <div className="l-marking" aria-label="Ví dụ chấm hai lần">
            {s.rules.marking.map((m, i) => (
              <div key={i} style={{ display: "contents" }}>
                {i > 0 && <div className="l-join" aria-hidden="true" />}
                <div className={`l-mark ${i === s.rules.marking.length - 1 ? "l-final" : ""}`}><span>{m.label}</span><b>{m.score}</b><small>{m.note}</small></div>
              </div>
            ))}
          </div>
        )}
        <table className="l-rules">
          <tbody>{s.rules.items.map((r, i) => <tr key={i}><th scope="row">{r.rule}</th><td>{r.detail}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  ),
  companies: ({ s }) => (s.companies.types?.length ? <CompanyTypes c={s.companies} /> : (
    <section className="l-section l-split">
      <div><h2>{s.companies.vn_title}</h2><p>{s.companies.vn_text}</p></div>
      <div><h2>{s.companies.foreign_title}</h2><p>{s.companies.foreign_text}</p></div>
    </section>
  )),
  faq: ({ s }) => (
    <section id="hoi-dap" className="l-section">
      <h2>{s.faq.title}</h2>
      {s.faq.items.map((f, i) => <details key={i} className="l-faq"><summary>{f.q}</summary><p>{f.a}</p></details>)}
    </section>
  ),
  cta: ({ s }) => (
    <section className="l-section l-end">
      <h2>{s.cta.title}</h2>
      <StartLink className="btn btn-primary btn-lg">{s.cta.button}</StartLink>
    </section>
  ),
};

const ANCHOR = { about: ["gioi-thieu", "about"], process: ["quy-trinh", "process"], panel: ["hoi-dong", "panel"], rules: ["cham-diem", "rules"], companies: ["cong-ty", "companies"], faq: ["hoi-dap", "faq"] };

export default function Landing() {
  // Trang chủ chung cho mọi tác nhân (khách, người dùng, quản trị viên)
  const { site: s } = useSite();
  const blocks = (s.blocks || []).filter((b) => b.visible && BLOCKS[b.id] && s[b.id]);
  const nav = s.nav || {};

  return (
    <div className="landing">
      <TopBar anchors={blocks.filter((b) => ANCHOR[b.id] && nav[ANCHOR[b.id][1]]).map((b) => [ANCHOR[b.id][0], nav[ANCHOR[b.id][1]]])} />

      {blocks.map((b) => { const B = BLOCKS[b.id]; return <B key={b.id} s={s} />; })}

      <footer className="l-foot">
        <span>{s.footer?.left || s.brand}</span>
        <span>{s.footer?.right}</span>
      </footer>
    </div>
  );
}
