import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api, { errMsg } from "../api.js";
import AgentMedia from "../components/AgentMedia.jsx";
import { AGENT_BY_KEY, AGENTS, formatDate } from "../constants.js";
import { useAuth } from "../App.jsx";

const STATUS = { in_progress: "Đang phỏng vấn dở", awaiting_result: "Đang chờ kết quả qua email" };

export default function Home() {
  const { user } = useAuth();
  const [d, setD] = useState(null);
  const [notes, setNotes] = useState([]);
  const [error, setError] = useState("");
  const [spot, setSpot] = useState(0);

  useEffect(() => {
    api.get("/dashboard").then((r) => setD(r.data)).catch(async (e) => setError(await errMsg(e)));
    api.get("/notifications").then((r) => setNotes(r.data.items.slice(0, 4))).catch(() => {});
    const t = setInterval(() => setSpot((x) => (x + 1) % 3), 4000); // lần lượt làm nổi một thành viên
    return () => clearInterval(t);
  }, []);

  if (error) return <main className="page"><p className="error">{error}</p></main>;
  if (!d) return <main className="page center muted">Đang tải…</main>;
  const first = d.done_count === 0;
  const name = user.full_name.split(" ").slice(-1)[0];

  return (
    <>
      <section className="home-hero">
        <div className="home-hero-inner">
          <div>
            <p className="home-hello">Xin chào, {name}</p>
            <h1>{first ? "Bắt đầu buổi phỏng vấn đầu tiên của bạn" : "Sẵn sàng cho buổi luyện tập tiếp theo?"}</h1>
            <p className="home-lead">
              {first ? "Tải CV lên, chọn công ty bạn muốn thử, rồi bước vào phòng phỏng vấn với hội đồng ba người."
                : `Bạn đã hoàn thành ${d.done_count} buổi, đạt ${d.pass_count}. Điểm gần nhất ${d.last_score}.`}
            </p>
            <div className="actions">
              <Link to="/new" className="btn btn-primary btn-lg">Phỏng vấn mới</Link>
              <Link to="/companies" className="btn btn-lg btn-outline-light">Chọn công ty để thử</Link>
            </div>
          </div>
          <div className="home-panel">
            {AGENTS.map((a, i) => (
              <div key={a.key} className={`l-live-tile ${i === spot ? "on" : ""}`}>
                <AgentMedia agentKey={a.key} speaking={false} />
                <span className="l-live-name"><b>{a.fullName}</b>{a.title}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <main className="page home">
        {d.pending.map((iv) => (
          <div key={iv.id} className="home-alert">
            <div>
              <strong>{STATUS[iv.status] || iv.status}: {iv.company_name || iv.position}</strong>
              <span className="muted small">{iv.position}, bắt đầu {formatDate(iv.created_at)}{iv.result_due_at && iv.status !== "in_progress" ? `, kết quả dự kiến ${formatDate(iv.result_due_at)}` : ""}</span>
            </div>
            <Link className="btn" to={iv.status === "in_progress" ? `/interview/${iv.id}` : `/report/${iv.id}`}>{iv.status === "in_progress" ? "Vào tiếp" : "Xem trạng thái"}</Link>
          </div>
        ))}

        <div className="home-shortcuts">
          <Link to="/cvs" className="home-shortcut"><strong>Hồ sơ CV</strong><span>{d.cv_count ? `${d.cv_count} CV đã lưu. Xem phân tích và CV mẫu.` : "Tải CV lên hoặc dùng CV mẫu."}</span></Link>
          <Link to="/companies" className="home-shortcut"><strong>Thư viện JD</strong><span>Công ty Việt Nam và nước ngoài, mỗi nơi một yêu cầu riêng.</span></Link>
          <Link to="/showcase" className="home-shortcut"><strong>Phỏng vấn mẫu</strong><span>Xem lại buổi điểm cao để biết cách trả lời.</span></Link>
          <Link to="/history" className="home-shortcut"><strong>Lịch sử và tiến bộ</strong><span>Biểu đồ điểm qua từng buổi và báo cáo chi tiết.</span></Link>
          <Link to="/improve" className="home-shortcut"><strong>Lộ trình cải thiện</strong><span>Năng lực còn yếu, đề xuất cải thiện và câu luyện tập.</span></Link>
        </div>

        <div className="stats">
          <div className="stat"><span>CV trong hồ sơ</span><strong>{d.cv_count}</strong></div>
          <div className="stat"><span>Buổi đã có kết quả</span><strong>{d.done_count}</strong></div>
          <div className="stat"><span>Số buổi đạt</span><strong>{d.done_count ? `${d.pass_count}/${d.done_count}` : "–"}</strong></div>
          <div className="stat"><span>Điểm gần nhất</span><strong>{d.last_score ?? "–"}</strong></div>
          <div className="stat"><span>Điểm cao nhất</span><strong>{d.best_score ?? "–"}</strong></div>
        </div>

        <div className="grid-2">
          <section className="card">
            <h2 className="mt0">Năng lực cần luyện thêm</h2>
            {d.weak_competencies.length ? d.weak_competencies.map((c) => (
              <div key={c.agent + c.competency} className="criterion">
                <div className="criterion-top"><span>{c.competency} <span className="muted small">({AGENT_BY_KEY[c.agent]?.title})</span></span><strong>{c.score}</strong></div>
                <div className="score-bar"><div className={`score-fill ${c.score >= 8 ? "good" : c.score >= 6 ? "ok" : "low"}`} style={{ width: `${c.score * 10}%` }} /></div>
              </div>
            )) : <p className="muted">Hoàn thành một buổi phỏng vấn để thấy năng lực yếu nhất.</p>}
            <p className="small"><Link to="/history">Xem lịch sử và biểu đồ tiến bộ</Link></p>
          </section>
          <section className="card">
            <h2 className="mt0">Thông báo gần đây</h2>
            {notes.length === 0 && <p className="muted">Chưa có thông báo.</p>}
            {notes.map((n) => (
              <Link key={n.id} to={n.link || "/"} className={`home-note ${n.read ? "" : "unread"}`}>
                <strong>{n.title}</strong><span className="muted small">{formatDate(n.created_at)}</span>
              </Link>
            ))}
          </section>
        </div>

        <h2>Công ty gợi ý cho bạn</h2>
        <div className="company-grid home-companies">
          {d.companies.map((c) => (
            <Link key={c.id} to={`/companies/${c.id}`} className="card company-card">
              <div className="row-item">
                <span className="company-logo" aria-hidden="true">{c.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}</span>
                <span className={`badge ${c.region === "foreign" ? "warn" : "good"}`}>{c.region === "foreign" ? "English" : "Tiếng Việt"}</span>
              </div>
              <h3>{c.name}</h3>
              <p className="muted small">{c.type_name}, {c.location}</p>
              <p className="small">{c.jobs.map((j) => j.title).join("; ")}</p>
            </Link>
          ))}
        </div>

      </main>
    </>
  );
}
