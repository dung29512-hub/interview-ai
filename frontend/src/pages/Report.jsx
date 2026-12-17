import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api, { errMsg } from "../api.js";
import AgentAvatar from "../components/AgentAvatar.jsx";
import AudioButton, { playSequence } from "../components/AudioButton.jsx";
import { AGENT_BY_KEY, AGENTS, CRITERIA_EN, UNDERSTANDING_EN, formatDate } from "../constants.js";

const level = (s) => (s >= 8 ? "good" : s >= 6 ? "ok" : "low");

function ScoreBar({ score }) {
  return (
    <div className="score-bar">
      <div className={`score-fill ${level(score)}`} style={{ width: `${score * 10}%` }} />
    </div>
  );
}

function Rules({ rules }) {
  return (
    <ul className="rules">
      {(rules || []).map((rule) => (
        <li key={rule.rule} className={rule.ok ? "ok" : "no"}>
          <span className="rule-icon" aria-hidden="true">{rule.ok ? "✓" : "✗"}</span>
          {rule.rule}: <strong>{rule.value}</strong>
        </li>
      ))}
    </ul>
  );
}

const INTEGRITY_KIND = { tab_hidden: "Rời tab", window_blur: "Chuyển cửa sổ / phần mềm khác", fullscreen_exit: "Thoát toàn màn hình",
  paste_blocked: "Cố dán nội dung", copy_blocked: "Cố sao chép nội dung", hint_used: "Dùng gợi ý (luyện tập)",
  camera_off: "Tắt camera", no_face: "Rời khỏi khung hình", multi_face: "Có người khác trong khung hình",
  look_away: "Nhìn ra ngoài màn hình", multi_screen: "Dùng nhiều màn hình" };

function IntegrityLog({ integrity, t }) {
  if (!integrity || !integrity.events?.length) return null;
  return (
    <section className="card">
      <h2 className="mt0">{t("Tính trung thực của buổi phỏng vấn", "Interview integrity")}</h2>
      <p className="small">
        {t("Số lần vi phạm", "Violations")}: <strong>{integrity.violations}</strong> ({t("được cảnh cáo", "warnings allowed")} {integrity.max_warnings})
        {" · "}{t("Tổng thời gian rời phòng", "Total time away")}: <strong>{integrity.away_seconds}s</strong>
        {" · "}{t("Lần cố dán", "Paste attempts")}: <strong>{integrity.paste_blocked}</strong>
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>{t("Thời điểm", "Time")}</th><th>{t("Sự kiện", "Event")}</th><th>{t("Thời gian", "Duration")}</th><th>{t("Đang ở câu hỏi", "During question")}</th><th /></tr></thead>
          <tbody>
            {integrity.events.map((e, i) => (
              <tr key={i}>
                <td>{formatDate(e.at)}</td>
                <td>{INTEGRITY_KIND[e.kind] || e.kind}</td>
                <td>{e.seconds ? `${Math.round(e.seconds)}s` : "–"}</td>
                <td className="small">{e.question || "–"}</td>
                <td>{e.counted ? <span className="badge warn">{t("tính vi phạm", "counted")}</span> : <span className="badge">{t("ghi nhận", "logged")}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function Report() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(-1);
  const abortRef = useRef(null);

  useEffect(() => {
    let timer;
    const load = () =>
      api.get(`/interviews/${id}`)
        .then((r) => {
          if (r.data.status === "in_progress") navigate(`/interview/${id}`, { replace: true });
          else setData(r.data);
          if (r.data.awaiting_result) timer = setTimeout(load, 15000);
        })
        .catch(async (e) => setError(await errMsg(e)));
    load();
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [id, navigate]);

  if (error) return <main className="page"><p className="error">{error}</p></main>;
  if (!data) return <main className="page center muted">Đang tải báo cáo…</main>;
  // Công ty nước ngoài phỏng vấn tiếng Anh -> báo cáo tiếng Anh
  const en = (data.report?.language || data.language) === "en";
  const t = (vi, eng) => (en ? eng : vi);
  const crit = (n) => (en ? CRITERIA_EN[n] || n : n);
  const vText = (v) => (en ? (v === "Đạt" ? "Pass" : "Fail") : v);

  if (data.terminated) {
    return (
      <main className="page report">
        <section className="card verdict fail">
          <div className="verdict-main">
            <p className="muted small">{data.position} · {formatDate(data.finished_at || data.created_at)}</p>
            <h1>{t("Buổi phỏng vấn đã bị kết thúc", "The interview was terminated")}</h1>
            <p>{t(`Bạn đã rời phòng phỏng vấn ${data.integrity?.violations} lần, vượt quá ${data.integrity?.max_warnings} lần cảnh cáo. `
              + "Theo quy chế, buổi phỏng vấn kết thúc với kết luận Không đạt và không được chấm điểm.",
              `You left the interview ${data.integrity?.violations} times, more than the ${data.integrity?.max_warnings} warnings allowed. The interview was ended without scoring.`)}</p>
            <Link to="/new" className="btn btn-primary">{t("Tạo buổi phỏng vấn mới", "Start a new interview")}</Link>
          </div>
        </section>
        <IntegrityLog integrity={data.integrity} t={t} />
      </main>
    );
  }

  if (data.awaiting_result) {
    return (
      <main className="page">
        <section className="card awaiting">
          <AgentAvatar agentKey="hr" size={72} />
          <div>
            <h1>{t("Đang chờ kết quả", "Waiting for your result")}</h1>
            <p className="muted">
              {en ? <>Your interview for <strong>{data.position}</strong> ended at {formatDate(data.finished_at)}.
                The panel marks it, an independent examiner marks it again, and the result is emailed to you
                {data.result_due_at ? <> at about <strong>{formatDate(data.result_due_at)}</strong></> : null}.</>
              : <>Buổi phỏng vấn vị trí <strong>{data.position}</strong> đã kết thúc lúc {formatDate(data.finished_at)}.
              Hội đồng chấm, giám khảo độc lập chấm lại, rồi kết quả được gửi qua email
              {data.result_due_at ? <> vào khoảng <strong>{formatDate(data.result_due_at)}</strong></> : null}.</>}
            </p>
            <p className="muted small">{t("Trang này tự cập nhật khi kết quả được công bố.", "This page updates automatically when the result is released.")}</p>
            <div className="actions">
              <Link to="/history" className="btn">{t("Về lịch sử", "Back to history")}</Link>
              <Link to="/new" className="btn btn-primary">{t("Luyện thêm một buổi", "Practise another interview")}</Link>
            </div>
          </div>
        </section>
      </main>
    );
  }

  const r = data.report;
  const passed = r.verdict === "Đạt";
  const evals = r.evals || [];
  const first = r.first_marking;
  const second = r.second_marking;
  const mod = r.moderation;
  const audioSeqs = data.messages.filter((m) => m.has_audio).map((m) => m.seq);

  const playAll = () => {
    if (playing >= 0) {
      abortRef.current?.abort();
      setPlaying(-1);
      return;
    }
    abortRef.current = new AbortController();
    playSequence(id, audioSeqs, setPlaying, abortRef.current.signal);
  };

  return (
    <main className="page report">
      {/* ---------- Kết luận cuối ---------- */}
      <section className={`card verdict ${passed ? "pass" : "fail"}`}>
        <div className="verdict-main">
          <p className="muted small">
            {data.position} · {r.level} · {r.company_type} · {formatDate(data.finished_at || data.created_at)}
            {r.mode === "practice" && <> · <span className="badge">{t("Luyện tập", "Practice")}{r.hints_used ? ` · ${r.hints_used} ${t("gợi ý", "hints")}` : ""}</span></>}
          </p>
          <h1>{t("Kết luận", "Decision")}: {vText(r.verdict)}</h1>
          <Rules rules={r.rules} />
          <p className="muted small">
            {mod?.method}
            {data.released_at && <> {t("Công bố lúc", "Released at")} {formatDate(data.released_at)}{data.email_status === "sent" ? t(", đã gửi email", ", emailed") : ""}.</>}
          </p>
        </div>
        <div className="big-score">{r.overall_score}<span>/10</span></div>
      </section>

      {/* ---------- Quy trình chấm 2 lần ---------- */}
      {first && second && (
        <section className="card">
          <h2 className="mt0">{t("Quy trình chấm điểm", "Marking process")}</h2>
          <div className="marking">
            <div className="mark-box">
              <span className="muted small">{t("Lần 1 · Hội đồng phỏng vấn", "Marking 1 · Interview panel")}</span>
              <strong>{first.overall}</strong>
              <span className={`vote ${first.verdict === "Đạt" ? "pass" : "fail"}`}>{vText(first.verdict)}</span>
              <span className="muted small">{first.votes_pass}/3 {t("phiếu Đạt", "Pass votes")}</span>
            </div>
            <div className="mark-box">
              <span className="muted small">{t("Lần 2 · Giám khảo độc lập", "Marking 2 · Independent examiner")}</span>
              <strong>{second.overall}</strong>
              <span className={`vote ${second.verdict === "Đạt" ? "pass" : "fail"}`}>{vText(second.verdict)}</span>
              <span className="muted small">{t("Không xem điểm lần 1", "Blind to marking 1")}</span>
            </div>
            <div className="mark-box">
              <span className="muted small">{t("Đối chiếu", "Comparison")}</span>
              <strong>{mod.agreed ? t("Thống nhất", "Agreed") : t("Phân xử", "Adjudicated")}</strong>
              <span className="muted small">{t("Lệch", "Difference")} {mod.delta} ({t("cho phép", "allowed")} {mod.tolerance})</span>
            </div>
          </div>
          {mod.adjudication && (
            <p className="adjudication"><strong>{t("Giám khảo trưởng", "Chief examiner")}:</strong> {mod.adjudication.reasoning}</p>
          )}
          <p className="small muted"><strong>{t("Giám khảo độc lập nhận xét", "Independent examiner")}:</strong> {second.comment}</p>

          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("Tiêu chí", "Criterion")}</th><th>{t("Lần 1", "Marking 1")}</th><th>{t("Lần 2", "Marking 2")}</th><th>{t("Lệch", "Diff.")}</th></tr></thead>
              <tbody>
                {AGENTS.flatMap((a) => (r.reviews[a.key]?.scores || []).map((s, i) => {
                  const s2 = second.scores?.[a.key]?.[i]?.score;
                  const d = s2 != null ? Math.abs(s.score - s2) : null;
                  return (
                    <tr key={a.key + s.name}>
                      <td>{a.title} – {crit(s.name)}</td><td>{s.score}</td><td>{s2 ?? "–"}</td>
                      <td className={d >= 2 ? "warn-text" : ""}>{d ?? "–"}</td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ---------- Cách tính điểm lần 1 ---------- */}
      {r.agent_scores && (
        <section className="card">
          <h2 className="mt0">{t("Cách tính điểm lần 1", "How marking 1 is calculated")}</h2>
          <p className="muted small">
            {t("Điểm mỗi thành viên = 50% TB điểm tiêu chí + 50% TB điểm từng câu. Điểm tổng = tổng (điểm × trọng số theo loại hình công ty).",
              "Each member's score = 50% average criteria score + 50% average answer score. Overall = sum of (score × weight for the company type).")}
          </p>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("Thành viên", "Member")}</th><th>{t("TB tiêu chí", "Criteria avg.")}</th><th>{t("TB từng câu", "Answers avg.")}</th><th>{t("Điểm", "Score")}</th><th>{t("Trọng số", "Weight")}</th></tr></thead>
              <tbody>
                {AGENTS.map((a) => {
                  const s = r.agent_scores[a.key];
                  return s && (
                    <tr key={a.key}>
                      <td>{a.fullName} ({a.title})</td><td>{s.criteria_mean}</td><td>{s.answers_mean ?? "–"}</td>
                      <td><strong>{s.final}</strong></td><td>{Math.round(s.weight * 100)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Rules rules={first?.rules} />
        </section>
      )}

      {/* ---------- Họp hội đồng ---------- */}
      <h2>{t("Cuộc họp hội đồng", "Panel meeting")}</h2>
      <p className="card discussion">{r.discussion}</p>
      <div className="reviews">
        {AGENTS.map((a) => {
          const rv = r.reviews[a.key];
          if (!rv) return null;
          const changed = rv.initial_vote && rv.initial_vote !== rv.vote;
          return (
            <article key={a.key} className="card review">
              <header className="review-head">
                <AgentAvatar agentKey={a.key} size={48} />
                <div><strong>{a.fullName}</strong><div className="muted small">{a.title}</div></div>
                <span className={`vote ${rv.vote === "Đạt" ? "pass" : "fail"}`}>{changed ? `${vText(rv.initial_vote)} → ${vText(rv.vote)}` : vText(rv.vote)}</span>
              </header>
              <p className="quote">“{rv.comment}”</p>
              {rv.scores.map((s) => (
                <div key={s.name} className="criterion">
                  <div className="criterion-top"><span>{crit(s.name)}</span><strong>{s.score}/10</strong></div>
                  <ScoreBar score={s.score} />
                  <p className="muted small">{s.reason}</p>
                </div>
              ))}
            </article>
          );
        })}
      </div>
      {r.deliberation?.length > 0 && (
        <section className="card debate">
          <h2 className="mt0">{t("Tranh luận khi bất đồng ý kiến", "Deliberation after a split vote")}</h2>
          {r.deliberation.map((d) => (
            <div key={d.agent} className="debate-row">
              <AgentAvatar agentKey={d.agent} size={36} />
              <div>
                <strong>{AGENT_BY_KEY[d.agent].fullName}</strong>{" "}
                <span className="muted small">{d.initial_vote === d.final_vote ? `${t("giữ phiếu", "kept vote")} ${vText(d.final_vote)}` : `${t("đổi phiếu", "changed vote")} ${vText(d.initial_vote)} → ${vText(d.final_vote)}`}</span>
                <p>{d.statement}</p>
              </div>
            </div>
          ))}
        </section>
      )}

      <IntegrityLog integrity={data.integrity} t={t} />

      {/* ---------- Khoảng cách kỹ năng ---------- */}
      <h2>{t("Phân tích năng lực và khoảng cách kỹ năng", "Competencies and skill gaps")}</h2>
      <div className="grid-2">
        <section className="card">
          <h3 className="mt0">{t("Điểm theo năng lực đã hỏi", "Score by competency")}</h3>
          {(r.competency_scores || []).map((c) => (
            <div key={c.agent + c.competency} className="criterion">
              <div className="criterion-top"><span>{c.competency} <span className="muted small">({AGENT_BY_KEY[c.agent].title})</span></span><strong>{c.score}</strong></div>
              <ScoreBar score={c.score} />
            </div>
          ))}
        </section>
        <section className="card">
          <h3 className="mt0">{t("Đối chiếu CV với JD", "CV vs. job description")}</h3>
          {data.match ? (
            <>
              <p>{t("Độ phù hợp", "Match")}: <strong>{data.match.match_percent}%</strong></p>
              {data.match.gaps?.length > 0 && <p className="small">{t("Kỹ năng còn thiếu", "Missing skills")}: {data.match.gaps.join(", ")}</p>}
              {data.match.advice?.length > 0 && <ul className="list small">{data.match.advice.map((x) => <li key={x}>{x}</li>)}</ul>}
            </>
          ) : <p className="muted small">{t("Buổi này chưa chạy kiểm tra CV – JD.", "No CV–JD check was run for this interview.")}</p>}
        </section>
      </div>

      <div className="grid-3">
        <section className="card"><h3 className="mt0">{t("Điểm mạnh", "Strengths")}</h3><ul className="list">{r.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></section>
        <section className="card"><h3 className="mt0">{t("Cần cải thiện", "Areas to improve")}</h3><ul className="list">{r.weaknesses.map((s, i) => <li key={i}>{s}</li>)}</ul></section>
        <section className="card"><h3 className="mt0">{t("Nên làm tiếp theo", "Next steps")}</h3><ul className="list">{(r.advice || []).map((s, i) => <li key={i}>{s}</li>)}</ul></section>
      </div>

      {/* ---------- Từng câu ---------- */}
      <h2>{t("Chấm điểm và gợi ý từng câu", "Score and feedback for each question")}</h2>
      <div className="suggestions">
        {evals.map((e, i) => {
          const a = AGENT_BY_KEY[e.agent];
          return (
            <details key={i} className="card suggestion" open={i === 0}>
              <summary>
                <span className={`q-score ${level(e.score)}`}>{e.score}</span>
                <span>
                  <span className="muted small">
                    {a.title}{e.is_followup ? t(" · hỏi sâu", " · follow-up") : ""}{e.hint_used ? t(" · đã dùng gợi ý (tối đa 8)", " · hint used (max 8)") : ""}{e.kind === "coding" ? t(" · bài code", " · coding task") : ""}{e.kind === "language_check" ? t(" · kiểm tra tiếng Anh", " · English check") : ""}{e.competency ? ` · ${e.competency}` : ""}
                    {e.skipped ? t(" · bỏ qua", " · skipped") : e.timed_out ? t(" · hết giờ", " · time out") : ""}
                  </span><br />
                  {e.question}
                </span>
              </summary>
              <div className="sug-body">
                <p><strong>{t("Bạn trả lời", "Your answer")}:</strong> <span className={e.kind === "coding" ? "code-answer" : ""}>{e.answer}</span></p>
                <p><span className={`badge ${e.understanding === "Hiểu bản chất" ? "good" : e.understanding === "Học thuộc / bề mặt" ? "warn" : ""}`}>{en ? UNDERSTANDING_EN[e.understanding] || e.understanding : e.understanding}</span></p>
                <p><strong>{t("Căn cứ chấm", "Evidence")}:</strong> {e.evidence}
                  {e.evidence_verified === true && <span className="badge good"> {t("đã kiểm chứng trong câu trả lời", "verified in answer")}</span>}
                  {e.evidence_verified === false && <span className="badge warn"> {t("chưa kiểm chứng được, xem lại câu trả lời", "could not be verified")}</span>}</p>
                {e.execution && e.execution.status !== "unavailable" && (
                  <div className="code-task">
                    <strong>{t("Chạy test tự động", "Automated tests")}:</strong>{" "}
                    {e.execution.status === "ok" ? `${e.execution.passed}/${e.execution.total} ${t("test đạt", "tests passed")}` : e.execution.message}
                    {e.execution.rule && <div className="small muted">{t("Cách tính điểm", "Scoring")}: {e.execution.rule}</div>}
                    {e.execution.cases?.length > 0 && (
                      <ul className="test-list">
                        {e.execution.cases.map((c, k) => (
                          <li key={k} className={c.passed ? "pass" : "fail"}>
                            {c.passed ? "✓" : "✗"} ({c.args.map((v) => JSON.stringify(v)).join(", ")}) → {c.error || JSON.stringify(c.got)}
                            {!c.passed && !c.error ? ` (${t("mong đợi", "expected")} ${JSON.stringify(c.expected)})` : ""}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {e.key_points_hit?.length > 0 && <p><strong>{t("Ý đã nêu đúng", "Key points covered")}:</strong> {e.key_points_hit.join("; ")}</p>}
                <p><strong>{t("Còn thiếu", "Missing")}:</strong> {e.missing_points}</p>
                {e.technical_errors && <p className="error"><strong>{t("Lỗi kỹ thuật", "Technical errors")}:</strong> {e.technical_errors}</p>}
                <p className="better"><strong>{t("Gợi ý trả lời", "Suggested answer")}:</strong> {e.better_answer}</p>
                {e.why_better && <p className="small"><strong>{t("Vì sao tốt hơn", "Why it is better")}:</strong> {e.why_better}</p>}
                {!en && e.reference_points?.length > 0 && (
                  <p className="small muted"><strong>Ý chính đáp án tham chiếu:</strong> {e.reference_points.join("; ")}
                    {e.reference_sources?.length > 0 && <> (nguồn: {e.reference_sources.join("; ")})</>}</p>
                )}
                {!en && e.qtype && <p className="small muted">Loại câu hỏi: {e.qtype}</p>}
                {e.language_mismatch && <p className="small warn-text">{t(e.language_rule, "The answer was not in the required language")}</p>}
                {en ? <p className="small muted">Follow-up asked: {e.triggered_followup ? "Yes" : "No"}</p>
                  : <p className="small muted">Quyết định hỏi sâu: {e.triggered_followup ? "Có" : "Không"} ({e.followup_rule}){e.difficulty ? ` · Độ khó: ${e.difficulty}` : ""}</p>}
              </div>
            </details>
          );
        })}
      </div>

      {/* ---------- Biên bản + ghi âm ---------- */}
      <section className="card transcript">
        <div className="transcript-head">
          <h2 className="mt0">{t("Biên bản và ghi âm", "Transcript and recording")}</h2>
          {audioSeqs.length > 0 && (
            <button className="btn" onClick={playAll}>{playing >= 0 ? t("■ Dừng nghe", "■ Stop") : t("▶ Nghe lại toàn bộ", "▶ Play the whole interview")}</button>
          )}
        </div>
        {data.messages.map((m, i) => (
          <div key={m.seq ?? i} className={`t-row ${audioSeqs[playing] === m.seq ? "now" : ""}`}>
            <p>
              <strong>{m.role === "candidate" ? t("Bạn", "You") : `${AGENT_BY_KEY[m.agent].fullName} (${AGENT_BY_KEY[m.agent].title})`}:</strong>{" "}
              <span className={m.kind === "coding" ? "code-answer" : ""}>{m.content}</span>
            </p>
            {m.has_audio && <AudioButton interviewId={id} seq={m.seq} />}
          </div>
        ))}
      </section>


      <div className="actions">
        <Link to="/new" className="btn btn-primary">{t("Phỏng vấn lại", "Interview again")}</Link>
        <Link to="/history" className="btn">{t("Xem tiến bộ", "View progress")}</Link>
        <button className="btn" onClick={() => window.print()}>{t("In / lưu PDF", "Print / save as PDF")}</button>
      </div>
    </main>
  );
}
