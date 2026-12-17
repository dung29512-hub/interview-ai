import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import api, { errMsg } from "../api.js";
import { AGENTS, formatDate } from "../constants.js";

const STATUS = { in_progress: "Đang phỏng vấn", awaiting_result: "Chờ kết quả", done: "Đã có kết quả", expired: "Hết hạn", terminated: "Bị kết thúc (vi phạm)" };

export default function History() {
  const [list, setList] = useState(null);
  const [progress, setProgress] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.get("/interviews"), api.get("/progress")])
      .then(([a, b]) => {
        setList(a.data);
        setProgress(b.data);
      })
      .catch(async (e) => setError(await errMsg(e)));
  }, []);

  const remove = async (iv) => {
    if (!window.confirm(`Xoá buổi phỏng vấn ${iv.position}? Biên bản, điểm và ghi âm sẽ bị xoá vĩnh viễn.`)) return;
    try {
      await api.delete(`/interviews/${iv.id}`);
      setList((l) => l.filter((x) => x.id !== iv.id));
      setProgress((l) => l.filter((x) => x.id !== iv.id));
    } catch (e) {
      setError(await errMsg(e));
    }
  };

  if (error) return <main className="page"><p className="error">{error}</p></main>;
  if (!list) return <main className="page center muted">Đang tải…</main>;

  const chart = progress.map((p, i) => ({
    label: `Buổi ${i + 1}`,
    overall: p.overall_score,
    ...p.by_agent,
  }));
  const scores = progress.map((p) => p.overall_score);
  const passCount = progress.filter((p) => p.verdict === "Đạt").length;
  const latestWeak = (progress[progress.length - 1]?.competencies || []).slice(0, 3);
  const delta = scores.length >= 2 ? Math.round((scores[scores.length - 1] - scores[0]) * 10) / 10 : null;

  return (
    <main className="page">
      <h1>Lịch sử và tiến bộ</h1>

      <div className="stats">
        <div className="stat"><span>Số buổi hoàn thành</span><strong>{progress.length}</strong></div>
        <div className="stat"><span>Điểm gần nhất</span><strong>{scores.length ? scores[scores.length - 1] : "–"}</strong></div>
        <div className="stat"><span>Điểm cao nhất</span><strong>{scores.length ? Math.max(...scores) : "–"}</strong></div>
        <div className="stat"><span>Số buổi Đạt</span><strong>{progress.length ? `${passCount}/${progress.length}` : "–"}</strong></div>
        <div className="stat"><span>Tiến bộ so với buổi đầu</span><strong>{delta === null ? "–" : `${delta > 0 ? "+" : ""}${delta}`}</strong></div>
      </div>

      <section className="card">
        <h2>Điểm qua các buổi</h2>
        {chart.length < 2 ? (
          <p className="muted">Hoàn thành ít nhất 2 buổi phỏng vấn để xem biểu đồ tiến bộ.</p>
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={chart} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e3e6ec" />
              <XAxis dataKey="label" />
              <YAxis domain={[0, 10]} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="overall" name="Tổng" stroke="#202124" strokeWidth={3} />
              {AGENTS.map((a) => (
                <Line key={a.key} type="monotone" dataKey={a.key} name={a.title} stroke={a.color} strokeWidth={2} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </section>

      {latestWeak.length > 0 && (
        <section className="card">
          <h2 className="mt0">Năng lực cần ưu tiên luyện (buổi gần nhất)</h2>
          <ul className="list">{latestWeak.map((c) => <li key={c.competency}>{c.competency}: {c.score}/10</li>)}</ul>
          <p className="small"><Link to="/improve">Xem lộ trình cải thiện năng lực</Link></p>
        </section>
      )}

      <section className="card">
        <h2>Các buổi phỏng vấn</h2>
        {list.length === 0 ? (
          <p className="muted">Chưa có buổi nào. <Link to="/new">Bắt đầu buổi đầu tiên</Link></p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Thời gian</th><th>Vị trí</th><th>Trạng thái</th><th>Kết quả</th><th>Điểm</th><th /></tr>
              </thead>
              <tbody>
                {list.map((iv) => (
                  <tr key={iv.id}>
                    <td>{formatDate(iv.created_at)}</td>
                    <td>{iv.position}{iv.language !== "vi" ? ` (${iv.language.toUpperCase()})` : ""}{iv.mode === "practice" && <span className="badge"> Luyện tập</span>}</td>
                    <td>{STATUS[iv.status] || iv.status}</td>
                    <td>{iv.verdict ? <span className={`vote ${iv.verdict === "Đạt" ? "pass" : "fail"}`}>{iv.verdict}</span> : "–"}</td>
                    <td>{iv.overall_score ?? "–"}</td>
                    <td>
                      {(iv.status === "done" || iv.status === "terminated") && <Link to={`/report/${iv.id}`}>Xem báo cáo</Link>}
                      {iv.status === "awaiting_result" && <Link to={`/report/${iv.id}`}>Xem trạng thái</Link>}
                      {iv.status !== "awaiting_result" && (
                        <button type="button" className="btn btn-ghost small" onClick={() => remove(iv)}>Xoá</button>
                      )}
                      {iv.status === "in_progress" && <Link to={`/interview/${iv.id}`}>Tiếp tục</Link>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
