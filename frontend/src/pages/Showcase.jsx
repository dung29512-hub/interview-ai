import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api, { errMsg } from "../api.js";
import AgentMedia from "../components/AgentMedia.jsx";
import useSpeaker from "../hooks/useSpeaker.js";
import { AGENT_BY_KEY, AGENTS, formatDate } from "../constants.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------------------------------------- Danh sách buổi mẫu + thành tích */
export function ShowcaseList() {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/showcase").then((r) => setD(r.data)).catch(async (e) => setError(await errMsg(e)));
  }, []);

  if (error) return <main className="page"><p className="error">{error}</p></main>;
  if (!d) return <main className="page center muted">Đang tải…</main>;

  return (
    <main className="page">
      <h1>Phỏng vấn mẫu và thành tích</h1>
      <p className="muted">
        Xem lại các buổi phỏng vấn mẫu như video: nhân vật nói, phụ đề và nhận xét vì sao câu trả lời tốt hoặc chưa tốt.
      </p>

      <div className="company-grid">
        {d.samples.map((s) => (
          <Link key={s.id} to={`/showcase/${s.id}`} className="card company-card">
            <div className="row-item">
              <span className={`vote ${s.verdict === "Đạt" ? "pass" : "fail"}`}>{s.verdict} · {s.score}</span>
              <span className={`badge ${s.language === "en" ? "warn" : "good"}`}>{s.language === "en" ? "English" : "Tiếng Việt"}</span>
            </div>
            <h3>{s.title}</h3>
            <p className="muted small">{s.company} · {s.level} · {s.turns} lượt hội thoại</p>
            <p className="small">{s.summary}</p>
            <span className="btn">Xem buổi mẫu</span>
          </Link>
        ))}
      </div>

      <section className="card">
        <h2 className="mt0">Thành tích của bạn</h2>
        <p className="muted small">Các buổi bạn đạt từ {d.achievement_score} điểm trở lên. Mở báo cáo để nghe lại toàn bộ buổi.</p>
        {d.achievements.length === 0 && <p className="muted">Chưa có. Đạt từ {d.achievement_score} điểm để buổi phỏng vấn xuất hiện ở đây.</p>}
        {d.achievements.map((iv) => (
          <div key={iv.id} className="row-item">
            <div>
              <strong>{iv.company_name || iv.position}</strong>
              <div className="muted small">{iv.position} · {formatDate(iv.finished_at || iv.created_at)}</div>
            </div>
            <span className="row-actions">
              <strong>{iv.overall_score}</strong>
              <Link className="btn" to={`/report/${iv.id}`}>Xem lại</Link>
            </span>
          </div>
        ))}
      </section>
    </main>
  );
}

/* ---------------------------------------------------------------- Trình phát buổi mẫu */
export function ShowcasePlayer() {
  const { id } = useParams();
  const [s, setS] = useState(null);
  const [error, setError] = useState("");
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [noVoice, setNoVoice] = useState(false);
  const runRef = useRef(0); // mỗi lần bấm phát/dừng tạo một lượt chạy mới
  const { speak, stop, mouth, speakingAgent } = useSpeaker();

  useEffect(() => {
    api.get(`/showcase/${id}`).then((r) => setS(r.data)).catch(async (e) => setError(await errMsg(e)));
    return () => { runRef.current += 1; };
  }, [id]);

  const play = async (from) => {
    const run = ++runRef.current;
    setPlaying(true);
    for (let i = from; i < s.messages.length; i++) {
      if (runRef.current !== run) return;
      setIdx(i);
      const m = s.messages[i];
      try {
        await speak(async () => (await api.get(`/showcase/${id}/audio/${i}`, { responseType: "blob" })).data, m.agent);
      } catch {
        setNoVoice(true); // không có Internet cho Edge-TTS: chỉ chạy phụ đề
        await sleep(Math.min(9000, 1200 + m.content.split(" ").length * 320));
      }
      if (runRef.current !== run) return;
      await sleep(m.note ? 1200 : 500);
    }
    setPlaying(false);
  };

  const pause = () => {
    runRef.current += 1;
    stop();
    setPlaying(false);
  };

  const jump = (i) => {
    pause();
    setIdx(Math.max(0, Math.min(s.messages.length - 1, i)));
  };

  if (error) return <main className="page"><p className="error">{error}</p></main>;
  if (!s) return <main className="page center muted">Đang tải…</main>;
  const m = s.messages[idx];
  const isCandidate = m.agent === "candidate";
  const en = s.language === "en";

  return (
    <div className="room">
      <header className="room-top">
        <div>
          <Link to="/showcase" className="room-back">← Phỏng vấn mẫu</Link>
          <strong> {s.title}</strong>
          <span className="room-sub">{s.company.name} · {en ? "English" : "Tiếng Việt"} · Buổi mẫu</span>
        </div>
        <span className={`vote ${s.verdict === "Đạt" ? "pass" : "fail"}`}>{en ? (s.verdict === "Đạt" ? "Pass" : "Fail") : s.verdict} · {s.score}/10</span>
      </header>

      <div className="room-body">
        <section className="stage">
          <div className="meet-grid">
            {AGENTS.map((a) => {
              const speaking = speakingAgent === a.key || (noVoice && playing && m.agent === a.key);
              return (
                <div key={a.key} className={`tile ${speaking ? "speaking" : ""}`}>
                  <AgentMedia agentKey={a.key} speaking={speaking} level={speaking ? mouth || 0.5 : 0} />
                  <span className="tile-name">{a.fullName} · {a.title}</span>
                </div>
              );
            })}
            <div className={`tile tile-me ${isCandidate && playing ? "speaking" : ""}`}>
              <div className="candidate-avatar" aria-hidden="true">ỨV</div>
              <span className="tile-name">{en ? "Candidate" : "Ứng viên"}</span>
            </div>
          </div>

          <div className="subtitle">
            <strong style={{ color: isCandidate ? "#81c995" : AGENT_BY_KEY[m.agent].color }}>
              {isCandidate ? (en ? "Candidate" : "Ứng viên") : AGENT_BY_KEY[m.agent].name}:
            </strong>{" "}{m.content}
          </div>
          {m.note && <div className="coach-note"><strong>Nhận xét:</strong> {m.note}</div>}

          <div className="player-controls">
            <button type="button" className="btn" onClick={() => jump(idx - 1)} disabled={idx === 0}>Câu trước</button>
            {playing
              ? <button type="button" className="btn btn-primary" onClick={pause}>Tạm dừng</button>
              : <button type="button" className="btn btn-primary" onClick={() => play(idx >= s.messages.length - 1 ? 0 : idx)}>{idx ? "Phát tiếp" : "Phát"}</button>}
            <button type="button" className="btn" onClick={() => jump(idx + 1)} disabled={idx >= s.messages.length - 1}>Câu sau</button>
            <span className="room-sub">{idx + 1}/{s.messages.length}{noVoice ? " · chỉ phụ đề (cần Internet để có giọng nói)" : ""}</span>
          </div>
        </section>

        <aside className="chat side">
          <h3>Vì sao buổi này {s.verdict === "Đạt" ? "đạt" : "chưa đạt"}</h3>
          <p className="small">{s.summary}</p>
          <ul className="list small">{s.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
          <h3>Biên bản</h3>
          <div className="mini-transcript">
            {s.messages.map((x, i) => (
              <button key={i} type="button" className={`t-line ${i === idx ? "now" : ""}`} onClick={() => jump(i)}>
                <strong>{x.agent === "candidate" ? (en ? "Candidate" : "Ứng viên") : AGENT_BY_KEY[x.agent].title}:</strong> {x.content}
              </button>
            ))}
          </div>
          <Link to={`/companies/${s.company.id}`} className="btn btn-primary">Thử phỏng vấn {s.company.name}</Link>
        </aside>
      </div>
    </div>
  );
}
