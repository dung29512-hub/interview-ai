import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import api, { errMsg } from "../api.js";
import { AGENT_BY_KEY } from "../constants.js";

const TREND = {
  up: { text: "Tiến bộ", cls: "good", icon: "▲" },
  down: { text: "Giảm", cls: "bad", icon: "▼" },
  stable: { text: "Ổn định", cls: "", icon: "■" },
  new: { text: "Mới đo 1 lần", cls: "", icon: "•" },
};

function Trend({ t, delta }) {
  const x = TREND[t] || TREND.new;
  return (
    <span className={`trend ${x.cls}`}>
      {x.icon} {x.text}{delta != null && t !== "new" ? ` (${delta > 0 ? "+" : ""}${delta})` : ""}
    </span>
  );
}

function Spark({ points }) {
  if (points.length < 2) return null;
  const data = points.map((p, i) => ({ i: i + 1, score: p.score }));
  return (
    <ResponsiveContainer width={120} height={36}>
      <LineChart data={data}><YAxis domain={[0, 10]} hide /><Line dataKey="score" stroke="#1d4f91" strokeWidth={2} dot={false} isAnimationActive={false} /></LineChart>
    </ResponsiveContainer>
  );
}

export default function Improve() {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/improvement")
      .then((r) => setPlan(r.data))
      .catch(async (e) => setError(await errMsg(e)));
  }, []);

  if (error) return <main className="page"><p className="error">{error}</p></main>;
  if (!plan) return <main className="page center muted">Đang tải…</main>;

  if (plan.sessions === 0) {
    return (
      <main className="page">
        <h1>Lộ trình cải thiện</h1>
        <section className="card">
          <p>Chưa có buổi phỏng vấn nào có kết quả. Hoàn thành một buổi để hệ thống xác định năng lực cần luyện.</p>
          <Link to="/new" className="btn btn-primary">Phỏng vấn ngay</Link>
        </section>
      </main>
    );
  }

  const r = plan.readiness;
  const improved = plan.criteria.filter((c) => c.trend === "up").length;
  const declined = plan.criteria.filter((c) => c.trend === "down").length;
  const chart = (() => {
    const bySession = {};
    plan.criteria.forEach((c) => c.points.forEach((p) => {
      (bySession[p.session] ||= []).push(p.score);
    }));
    return Object.entries(bySession).map(([s, xs]) => ({ label: `Buổi ${Number(s) + 1}`, avg: Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 }));
  })();

  return (
    <main className="page improve">
      <h1>Lộ trình cải thiện</h1>
      <p className="muted">
        Tổng hợp từ {plan.sessions} buổi đã có kết quả. Mọi phân loại đều tính bằng luật cố định: điểm dưới {plan.rules.weak_below} là <strong>yếu</strong>,
        thay đổi từ {plan.rules.trend_step} điểm trở lên so với lần trước là <strong>tiến bộ / giảm</strong>, yếu ở từ 2 buổi trở lên là <strong>yếu lặp lại</strong>.
      </p>

      {r && (
        <div className="stats">
          <div className="stat"><span>Vị trí gần nhất</span><strong className="small-strong">{r.position}</strong><small>{r.level}</small></div>
          <div className="stat"><span>Điểm gần nhất / ngưỡng đạt</span><strong>{r.latest_score ?? "–"} / {r.pass_score ?? "–"}</strong>
            <small>{r.gap > 0 ? `Còn thiếu ${r.gap} điểm` : "Đã đạt ngưỡng"}</small></div>
          <div className="stat"><span>Trung bình 3 buổi gần nhất</span><strong>{r.recent_avg ?? "–"}</strong></div>
          <div className="stat"><span>Tiêu chí tiến bộ / giảm</span><strong>{improved} / {declined}</strong><small>so với buổi trước</small></div>
          <div className="stat"><span>Đạt liên tiếp</span><strong>{r.passes_in_row}</strong></div>
        </div>
      )}

      {/* ---------- Năng lực nên luyện ---------- */}
      <section className="card">
        <h2 className="mt0">Năng lực nên luyện tiếp</h2>
        {plan.focus.length === 0 ? (
          <p className="muted">Không có năng lực nào dưới mức khá. Hãy thử cấp độ cao hơn hoặc công ty có yêu cầu khó hơn.</p>
        ) : (
          <>
            <p className="small muted">Tối đa 5 năng lực, ưu tiên năng lực yếu lặp lại, rồi đến năng lực yếu ở buổi gần nhất. Mỗi năng lực kèm ý còn thiếu, câu trả lời gợi ý và câu luyện tập từ kho tri thức.</p>
            <div className="focus-list">
              {plan.focus.map((f) => {
                const k = f.agent + "|" + f.competency;
                return (
                  <div key={k} className="focus-item">
                    <p className="mt0">
                      <strong>{f.competency}</strong>
                      <span className="muted small"> · {AGENT_BY_KEY[f.agent]?.title} · hiện tại {f.before}/10 · {f.reason}</span>
                    </p>
                    {f.notes?.length > 0 && <p className="small"><strong>Lần trước còn thiếu:</strong> {f.notes.join("; ")}</p>}
                    {f.better_answer && (
                      <details className="small">
                        <summary>Câu trả lời gợi ý cho câu "{f.last_question}"</summary>
                        <p className="better">{f.better_answer}</p>
                      </details>
                    )}
                    {f.practice_questions?.length > 0 && (
                      <details className="small">
                        <summary>Câu hỏi luyện tập từ kho tri thức ({f.practice_questions.length})</summary>
                        <ul className="list">
                          {f.practice_questions.map((q) => (
                            <li key={q.q}>{q.q}<br /><span className="muted">Ý chính cần nêu: {q.key_points.join("; ")}</span></li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {f.interview_id && <Link className="small" to={`/report/${f.interview_id}`}>Xem lại buổi đó</Link>}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* ---------- 9 tiêu chí qua các buổi ---------- */}
      <section className="card">
        <h2 className="mt0">9 tiêu chí của hội đồng qua các buổi</h2>
        <p className="small muted">Điểm mỗi buổi = trung bình lần chấm 1 (hội đồng) và lần chấm 2 (giám khảo độc lập).</p>
        {chart.length >= 2 && (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={chart} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e3e6ec" />
              <XAxis dataKey="label" /><YAxis domain={[0, 10]} /><Tooltip />
              <Line type="monotone" dataKey="avg" name="Trung bình 9 tiêu chí" stroke="#1d4f91" strokeWidth={3} />
            </LineChart>
          </ResponsiveContainer>
        )}
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Tiêu chí</th><th>Người chấm</th><th>Gần nhất</th><th>Cao nhất</th><th>Xu hướng</th><th /></tr></thead>
            <tbody>
              {plan.criteria.map((c) => (
                <tr key={c.agent + c.criterion}>
                  <td>{c.criterion}{c.weak && <span className="badge warn"> yếu</span>}</td>
                  <td>{AGENT_BY_KEY[c.agent]?.title}</td>
                  <td>{c.latest}</td>
                  <td>{c.best}</td>
                  <td><Trend t={c.trend} delta={c.delta_prev} /></td>
                  <td><Spark points={c.points} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ---------- Năng lực cụ thể đã bị hỏi ---------- */}
      <section className="card">
        <h2 className="mt0">Năng lực cụ thể đã được hỏi</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Năng lực</th><th>Người hỏi</th><th>Số lần đo</th><th>Gần nhất</th><th>Xu hướng</th></tr></thead>
            <tbody>
              {plan.competencies.map((c) => (
                <tr key={c.agent + c.competency}>
                  <td>{c.competency}{c.recurring && <span className="badge warn"> yếu lặp lại</span>}</td>
                  <td>{AGENT_BY_KEY[c.agent]?.title}</td>
                  <td>{c.measured}</td>
                  <td>{c.latest}</td>
                  <td><Trend t={c.trend} delta={c.delta_prev} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
