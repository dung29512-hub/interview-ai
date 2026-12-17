import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api, { errMsg } from "../api.js";
import { useAuth } from "../App.jsx";
import AgentAvatar from "../components/AgentAvatar.jsx";
import AgentMedia from "../components/AgentMedia.jsx";
import Webcam from "../components/Webcam.jsx";
import useRecorder from "../hooks/useRecorder.js";
import useSpeaker from "../hooks/useSpeaker.js";
import useProctor, { LIVE_TEXT } from "../hooks/useProctor.js";
import { AGENT_BY_KEY, AGENTS } from "../constants.js";

function useTimer(running) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  return sec;
}

// Bài code: gửi code trong khối ``` kèm phần giải thích, để máy chủ tách code ra chạy test
const composeCode = (code, explain, lang) =>
  `\`\`\`${lang || ""}\n${code.replace(/```/g, "")}\n\`\`\`${explain.trim() ? `\n\nGiải thích: ${explain.trim()}` : ""}`;
const show = (v) => JSON.stringify(v);

function CodeTask({ task }) {
  if (!task) return null;
  return (
    <div className="code-task">
      {task.auto_test ? (
        <>
          <div>Hàm cần viết ({task.language_name}): <code>{task.signature}</code></div>
          <div className="small muted">Chấm tự động: {task.examples.length} test ví dụ + {task.hidden_tests} test ẩn, chạy trong sandbox. Điểm = 60% số test đạt + 40% chất lượng code và giải thích.</div>
          <ul className="test-list">
            {task.examples.map((t, i) => <li key={i}>{task.function}({t.args.map(show).join(", ")}) → {show(t.expected)}</li>)}
          </ul>
        </>
      ) : (
        <div className="small muted">Bài này được Tech Lead đọc và nhận xét code (không chạy test tự động cho ngôn ngữ / cấu hình này).</div>
      )}
    </div>
  );
}

const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

/**
 * Phòng phỏng vấn kiểu Google Meet.
 * Nhịp: hội đồng chào -> ứng viên bật mic chào lại -> giới thiệu bản thân -> hỏi đáp (HR, Tech Lead, Manager)
 * -> ứng viên hỏi ngược -> HR cảm ơn, hẹn gửi kết quả qua email.
 */
export default function InterviewRoom() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [data, setData] = useState(null);
  const [fatal, setFatal] = useState("");
  const [error, setError] = useState("");
  const [joined, setJoined] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [autoSend, setAutoSend] = useState(true);   // tắt mic là gửi câu trả lời (như nói chuyện thật)
  // ---- Webcam bắt buộc + giám sát khuôn mặt
  const [camStatus, setCamStatus] = useState("pending");   // pending | ok | denied | ended
  const [camAttempt, setCamAttempt] = useState(0);
  const [videoEl, setVideoEl] = useState(null);
  const [faceLive, setFaceLive] = useState(null);           // vi phạm đang diễn ra (nhắc ngay trên màn hình)
  const camOffRef = useRef(null);
  const copyAtRef = useRef(0);
  const [chatOpen, setChatOpen] = useState(true);
  const [answer, setAnswer] = useState("");
  const [explain, setExplain] = useState("");     // bài code: phần giải thích độ phức tạp
  const [runResult, setRunResult] = useState(null);
  const [running, setRunning] = useState(false);
  const explainRef = useRef("");
  const [busy, setBusy] = useState("");
  const [transcribing, setTranscribing] = useState(false);
  const [audioId, setAudioId] = useState(null);
  const [timeLeft, setTimeLeft] = useState(null);
  const [queueBusy, setQueueBusy] = useState(false); // hội đồng đang lần lượt nói
  const [line, setLine] = useState(null);            // câu đang được đọc (phụ đề)
  // ---- Giám sát gian lận
  const [warn, setWarn] = useState("");              // thông báo cảnh cáo đang hiện
  const [violations, setViolations] = useState(0);
  const [needFs, setNeedFs] = useState(false);       // đã thoát toàn màn hình, phải quay lại mới làm tiếp
  const ignoreRef = useRef(false);                   // tạm bỏ qua khi chính hệ thống mở hộp thoại / xin quyền micro
  const awayRef = useRef(null);
  const fsAwayRef = useRef(null);
  const pasteAtRef = useRef(0);
  const finishRef = useRef(null);
  // ---- Chế độ luyện tập: gợi ý + nhận xét ngay
  const [hint, setHint] = useState(null);
  const [hinting, setHinting] = useState(false);

  const { speak, stop, mouth, speakingAgent } = useSpeaker();
  const rec = useRecorder();
  const chatEndRef = useRef(null);
  const answerRef = useRef("");
  const submitRef = useRef(null);
  const timeoutSentRef = useRef(-1);
  const spokenSeqRef = useRef(-1);     // seq của câu cuối cùng đã đọc
  const messagesRef = useRef([]);
  const runningRef = useRef(false);
  const voiceRef = useRef(true);
  const elapsed = useTimer(joined);

  const messages = data?.messages || [];
  messagesRef.current = messages;
  voiceRef.current = voiceOn;

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/interviews/${id}`);
      if (r.data.done || r.data.terminated) navigate(`/report/${id}`, { replace: true });
      else setData(r.data);
      return r.data;
    } catch (e) {
      setFatal(await errMsg(e));
      return null;
    }
  }, [id, navigate]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages.length, busy]);

  // ---------- Hàng đợi giọng nói: đọc lần lượt mọi câu mới của hội đồng (lời chào, câu hỏi, lời kết)
  const runQueue = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setQueueBusy(true);
    try {
      for (;;) {
        const next = messagesRef.current.find((m) => m.role === "agent" && m.seq > spokenSeqRef.current);
        if (!next) break;
        spokenSeqRef.current = next.seq;
        setLine(next);
        if (!voiceRef.current) continue;
        try {
          await speak(() => api.get(`/interviews/${id}/audio/${next.seq}`, { responseType: "blob" }).then((r) => r.data), next.agent);
        } catch (e) {
          setError(await errMsg(e));
        }
      }
    } finally {
      runningRef.current = false;
      setQueueBusy(false);
    }
  }, [id, speak]);

  useEffect(() => {
    if (joined) runQueue();
  }, [joined, messages.length, runQueue]);

  const toggleVoice = () => {
    if (voiceOn) stop();
    setVoiceOn(!voiceOn);
  };

  // ---------- Đếm ngược thời gian trả lời (chỉ chạy khi hội đồng đã nói xong)
  useEffect(() => { answerRef.current = answer; }, [answer]);
  useEffect(() => { explainRef.current = explain; }, [explain]);
  useEffect(() => { setRunResult(null); setExplain(""); setHint(null); }, [data?.question_seq]);
  useEffect(() => {
    setTimeLeft(data?.waiting && data.time_limit ? data.time_limit : null);
  }, [data?.question_seq, data?.waiting, data?.time_limit]);
  useEffect(() => {
    if (timeLeft === null || !joined || !data?.waiting || busy || queueBusy || speakingAgent || transcribing) return undefined;
    if (timeLeft <= 0) {
      if (timeoutSentRef.current !== data.question_seq) {
        timeoutSentRef.current = data.question_seq;
        if (rec.recording) { // đang ghi âm mà hết giờ: dừng ghi, nhận dạng phần đã nói rồi mới nộp (không mất câu trả lời)
          finishRef.current?.(true);
          return undefined;
        }
        const pending = data.kind === "coding" && answerRef.current.trim()
          ? composeCode(answerRef.current, explainRef.current, data.code_task?.language) : answerRef.current;
        submitRef.current?.(`[HẾT GIỜ] ${pending}`.trim());
      }
      return undefined;
    }
    const t = setTimeout(() => setTimeLeft((x) => (x === null ? null : x - 1)), 1000);
    return () => clearTimeout(t);
  }, [timeLeft, joined, data?.waiting, data?.question_seq, busy, queueBusy, speakingAgent, transcribing, rec.recording]);

  // ---------- Bài code: chạy thử với test ví dụ (test ẩn chỉ chạy khi nộp)
  const runCode = async () => {
    if (!answer.trim()) return setError("Chưa có code để chạy");
    setRunning(true);
    setError("");
    try {
      setRunResult((await api.post(`/interviews/${id}/run-code`, { code: answer })).data);
    } catch (e) {
      setError(await errMsg(e));
    } finally {
      setRunning(false);
    }
  };

  // ---------- Gửi câu trả lời
  const submit = async (e, override, overrideAudio) => {
    e?.preventDefault?.();
    if (rec.recording && override === undefined) { // đang ghi âm mà bấm Gửi: kết thúc ghi âm trước
      await finishRef.current?.(false);
      return;
    }
    const isCode = data?.kind === "coding" && override === undefined;
    const text = (isCode && answer.trim() ? composeCode(answer, explain, data.code_task?.language) : override ?? answer).trim();
    if (!text) {
      setError("Hãy nói hoặc nhập câu trả lời trước khi gửi");
      return;
    }
    if (!data?.waiting) return;
    stop();
    const who = AGENT_BY_KEY[data.agent.key];
    setBusy(
      data.kind === "greeting" ? `${who.name} đang chuẩn bị…`
        : data.kind === "reverse_qa" ? `${who.name} đang tổng kết buổi phỏng vấn…`
          : `${who.name} đang ghi nhận câu trả lời…`
    );
    setError("");
    setAnswer("");
    const sentAudio = override?.startsWith("[BỎ QUA]") ? null : overrideAudio ?? audioId;
    setAudioId(null);
    setData((d) => ({ ...d, waiting: false, messages: [...d.messages, { role: "candidate", agent: d.agent.key, content: text }] }));
    try {
      const r = await api.post(`/interviews/${id}/answer`, { answer: text, audio_id: sentAudio });
      if (r.data.done) navigate(`/report/${id}`);
      else setData(r.data);
    } catch (err) {
      setError(await errMsg(err));
      const fresh = await load();
      if (fresh?.waiting) setAnswer(isCode ? answer : text);
    } finally {
      setBusy("");
    }
  };
  submitRef.current = (text) => submit(null, text);

  const skip = () => {
    if (data.kind === "reverse_qa") {
      submit(null, "Dạ em không có câu hỏi thêm ạ. Em cảm ơn hội đồng.");
      return;
    }
    ignoreRef.current = true;
    const ok = window.confirm("Bỏ qua câu này? Câu bỏ qua được tính 1 điểm và hội đồng chuyển sang câu khác.");
    setTimeout(() => { ignoreRef.current = false; }, 500);
    if (ok) {
      submit(null, "[BỎ QUA] Ứng viên xin bỏ qua câu này.");
    }
  };

  const retry = async () => {
    setBusy("Đang thử lại…");
    setError("");
    try {
      const r = await api.post(`/interviews/${id}/retry`);
      if (r.data.done) navigate(`/report/${id}`);
      else setData(r.data);
    } catch (err) {
      setError(await errMsg(err));
    } finally {
      setBusy("");
    }
  };

  // ---------- Mic kiểu Meet: bật mic để nói, tắt mic thì nhận dạng giọng nói (và tự gửi)
  const toggleMic = async () => {
    if (!rec.recording) {
      stop();
      ignoreRef.current = true; // hộp xin quyền micro có thể làm trang mất focus: không tính là rời phòng
      try {
        await rec.start();
      } catch {
        setError("Không truy cập được micro. Hãy cho phép trình duyệt dùng micro.");
      } finally {
        setTimeout(() => { ignoreRef.current = false; }, 500);
      }
      return;
    }
    await finishRecording(false);
  };

  // Kết thúc ghi âm (bấm "Trả lời xong", tắt mic, bấm Gửi, hoặc HẾT GIỜ): nhận dạng giọng nói rồi gửi
  const finishRecording = async (timedOut = false) => {
    const blob = await rec.stop();
    const typed = answerRef.current;
    const isCode = data.kind === "coding";
    const timeoutText = (extra) => {
      const body = isCode && typed.trim()
        ? composeCode(typed, `${explainRef.current} ${extra}`.trim(), data.code_task?.language)
        : `${typed} ${extra}`.trim();
      return `[HẾT GIỜ] ${body}`.trim();
    };
    if (!blob || blob.size < 1000) {
      if (timedOut) submit(null, timeoutText(""));
      return;
    }
    setTranscribing(true);
    const fd = new FormData();
    fd.append("audio", blob, `answer.${blob.type.includes("mp4") ? "mp4" : "webm"}`);
    fd.append("language", data.kind === "language_check" ? "en" : data.language);
    try {
      const r = await api.post("/stt", fd);
      const spoken = (r.data.text || "").trim();
      if (timedOut) {
        setTranscribing(false);
        await submit(null, timeoutText(spoken), r.data.audio_id);
        return;
      }
      if (!spoken) {
        setError("Không nghe rõ, hãy bật mic nói lại hoặc gõ phím");
      } else if (autoSend && data.kind !== "coding") {
        const full = `${answerRef.current} ${spoken}`.trim();
        setTranscribing(false);
        await submit(null, full, r.data.audio_id);
        return;
      } else if (isCode) { // bài code: lời nói là phần giải thích
        setAudioId(r.data.audio_id);
        setExplain((x) => (x ? `${x} ` : "") + spoken);
      } else {
        setAudioId(r.data.audio_id);
        setAnswer((a) => (a ? `${a} ` : "") + spoken);
      }
    } catch (err) {
      setError(await errMsg(err));
      if (timedOut) submit(null, timeoutText(""));
    } finally {
      setTranscribing(false);
    }
  };
  finishRef.current = finishRecording;

  // ---------- Giám sát gian lận: rời tab / chuyển cửa sổ / thoát toàn màn hình
  const ended0 = !!data?.awaiting_result;
  const practice = data?.mode === "practice";
  const monitoring = joined && !!data && !ended0 && !fatal;
  const reportIntegrity = useCallback(async (kind, seconds) => {
    try {
      const r = await api.post(`/interviews/${id}/integrity`, { kind, seconds });
      if (r.data.terminated) {
        stop();
        if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        navigate(`/report/${id}`, { replace: true });
        return;
      }
      if (r.data.violations != null) setViolations(r.data.violations);
      if (r.data.message) setWarn(r.data.message);
    } catch {
      /* mất mạng: lần sau sẽ báo */
    }
  }, [id, navigate, stop]);

  useEffect(() => { setViolations(data?.integrity?.violations || 0); }, [data?.integrity?.violations]);

  // Khuôn mặt: không thấy mặt / nhiều người / nhìn ra ngoài (xem hooks/useProctor.js)
  const proctor = useProctor({
    video: videoEl, active: monitoring && camStatus === "ok",
    onEvent: (kind, secs) => { if (!ignoreRef.current) reportIntegrity(kind, secs); },
    onLive: setFaceLive,
  });

  // Camera bị tắt / rút giữa buổi: chặn làm bài cho tới khi bật lại, thời gian tắt tính là một lần vi phạm
  useEffect(() => {
    if (!monitoring) return;
    if (camStatus === "ended" || camStatus === "denied") {
      if (!camOffRef.current) camOffRef.current = Date.now();
    } else if (camStatus === "ok" && camOffRef.current) {
      const secs = (Date.now() - camOffRef.current) / 1000;
      camOffRef.current = null;
      reportIntegrity("camera_off", secs);
    }
  }, [camStatus, monitoring, reportIntegrity]);

  // Chặn sao chép nội dung và chuột phải trong phòng phỏng vấn (chống đưa câu hỏi sang công cụ khác)
  useEffect(() => {
    if (!monitoring) return undefined;
    const onCopy = (e) => {
      e.preventDefault();
      setWarn("Không được sao chép nội dung trong phòng phỏng vấn.");
      if (Date.now() - copyAtRef.current > 5000) { copyAtRef.current = Date.now(); reportIntegrity("copy_blocked", 0); }
    };
    const onMenu = (e) => e.preventDefault();
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("contextmenu", onMenu);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("contextmenu", onMenu);
    };
  }, [monitoring, reportIntegrity]);

  const multiScreen = typeof window !== "undefined" && window.screen?.isExtended === true;
  const camReady = camStatus === "ok" && (proctor.engine !== "face" || proctor.face === "ok");

  useEffect(() => {
    if (!monitoring) return undefined;
    const fsSupported = !practice && !!document.documentElement.requestFullscreen; // luyện tập: không bắt toàn màn hình
    const markAway = (kind) => {
      if (ignoreRef.current) return;
      if (!awayRef.current) awayRef.current = { start: Date.now(), kind };
      else if (kind === "tab_hidden") awayRef.current.kind = "tab_hidden";
    };
    const back = () => {
      if (!awayRef.current || document.hidden || !document.hasFocus()) return;
      const { start, kind } = awayRef.current;
      awayRef.current = null;
      if (fsAwayRef.current) fsAwayRef.current.absorbed = true; // rời tab làm thoát toàn màn hình: chỉ tính 1 lần
      reportIntegrity(kind, (Date.now() - start) / 1000);
    };
    const onVis = () => (document.hidden ? markAway("tab_hidden") : back());
    const onBlur = () => markAway("window_blur");
    const onFocus = () => back();
    const onFs = () => {
      if (!fsSupported) return;
      if (!document.fullscreenElement) {
        if (ignoreRef.current) return;
        fsAwayRef.current = { start: Date.now(), absorbed: false };
        setNeedFs(true);
      } else {
        const f = fsAwayRef.current;
        fsAwayRef.current = null;
        setNeedFs(false);
        if (f && !f.absorbed) reportIntegrity("fullscreen_exit", (Date.now() - f.start) / 1000);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [monitoring, reportIntegrity, practice]);

  useEffect(() => { // buổi kết thúc: thoát toàn màn hình
    if (ended0 && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }, [ended0]);

  const enterFullscreen = () => document.documentElement.requestFullscreen?.().catch(() => {});

  const askHint = async () => {
    setHinting(true);
    try {
      setHint((await api.post(`/interviews/${id}/hint`)).data);
    } catch (e) {
      setError(await errMsg(e));
    } finally {
      setHinting(false);
    }
  };

  // Chặn dán nội dung (bài code cho dán đoạn rất ngắn) và chặn kéo thả chữ vào ô trả lời
  const onPaste = (e, allowShort = false) => {
    const txt = e.clipboardData?.getData("text") || "";
    if (allowShort && txt.length <= 30) return;
    e.preventDefault();
    setWarn("Không được dán nội dung vào ô trả lời. Hãy tự gõ hoặc trả lời bằng giọng nói.");
    if (Date.now() - pasteAtRef.current > 5000) {
      pasteAtRef.current = Date.now();
      reportIntegrity("paste_blocked", 0);
    }
  };

  const leave = () => {
    stop();
    ignoreRef.current = true; // hộp xác nhận làm mất focus: không tính là rời phòng
    const ok = window.confirm("Rời phòng? Bạn có thể quay lại tiếp tục từ trang Lịch sử.");
    setTimeout(() => { ignoreRef.current = false; }, 500);
    if (ok) {
      if (rec.recording) rec.stop();
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      navigate("/history");
    }
  };

  if (fatal) {
    return (
      <main className="page center">
        <div className="card">
          <p className="error">{fatal}</p>
          <Link to="/new" className="btn btn-primary">Tạo buổi phỏng vấn mới</Link>
        </div>
      </main>
    );
  }
  if (!data) return <main className="page center muted">Đang vào phòng…</main>;

  const p = data.progress || {};
  const phase = data.awaiting_result ? "ended" : p.phase || "questions";
  const stage = p.stage ?? 0;
  const ended = !!data.awaiting_result;
  const showEnd = ended && !queueBusy && !speakingAgent;
  const canAnswer = data.waiting && joined && !busy && !queueBusy;
  const subtitle = speakingAgent && line ? line : data.waiting && !queueBusy ? { agent: data.agent.key, content: data.question } : null;

  const steps = [
    { label: "Chào hỏi", active: phase === "opening" || phase === "intro", done: phase !== "opening" && phase !== "intro" },
    ...AGENTS.map((a, i) => ({
      label: a.title,
      active: phase === "questions" && stage === i,
      done: (phase === "questions" && stage > i) || ["reverse_qa", "closing", "ended"].includes(phase),
    })),
    { label: "Kết thúc", active: ["reverse_qa", "closing", "ended"].includes(phase), done: false },
  ];

  const agentState = (key, idx) => {
    if (speakingAgent === key) return "Đang nói";
    if (busy && data.agent?.key === key) return "Đang ghi chép";
    if (phase === "questions") return idx === stage ? "Đang hỏi" : idx < stage ? "Đã hỏi xong" : "Chờ";
    return "";
  };

  return (
    <div className="room">
      <header className="room-top">
        <div>
          <strong>{data.position}</strong>
          <span className="room-sub">
            {data.language === "en" ? "English" : "Tiếng Việt"} · {fmt(elapsed)}
            {p.target_minutes ? ` / ~${p.target_minutes} phút` : ""}
          </span>
        </div>
        <ol className="steps" aria-label="Tiến trình">
          {steps.map((s) => <li key={s.label} className={s.active ? "active" : s.done ? "done" : ""}>{s.label}</li>)}
        </ol>
      </header>

      <div className="room-body">
        <section className="stage">
          <div className="meet-grid">
            {AGENTS.map((a, i) => {
              const speaking = speakingAgent === a.key;
              const active = phase === "questions" && i === stage;
              return (
                <div key={a.key} className={`tile ${speaking ? "speaking" : ""} ${active ? "active" : ""}`}>
                  <AgentMedia agentKey={a.key} speaking={speaking} level={speaking ? mouth : 0}
                    thinking={!!busy && data.agent?.key === a.key} />
                  <span className="tile-name">{a.fullName} · {a.title}</span>
                  {agentState(a.key, i) && <span className="tile-state">{agentState(a.key, i)}</span>}
                </div>
              );
            })}
            <div className={`tile tile-me ${rec.recording ? "speaking" : ""}`}>
              <Webcam name={user?.full_name} attempt={camAttempt} onVideo={setVideoEl} onStatus={setCamStatus} />
              <span className="tile-name">
                {rec.recording ? "🎙 " : "🔇 "}{user?.full_name} (Bạn)
              </span>
              {rec.recording && <span className="tile-state live">Đang ghi âm{timeLeft !== null ? ` · còn ${fmt(Math.max(0, timeLeft))}` : ""}</span>}
            </div>
          </div>

          {joined && subtitle && (
            <div className="subtitle">
              <strong style={{ color: AGENT_BY_KEY[subtitle.agent].color }}>{AGENT_BY_KEY[subtitle.agent].name}:</strong> {subtitle.content}
            </div>
          )}
          {joined && canAnswer && !rec.recording && !transcribing && (
            <p className="mic-hint">
              {data.kind === "greeting" ? "Bật mic 🎙 và chào hội đồng, nói xong tắt mic." : "Đến lượt bạn: bật mic 🎙 để trả lời, nói xong tắt mic (hoặc gõ phím ở khung bên phải)."}
            </p>
          )}
          {transcribing && <p className="mic-hint">Đang nhận dạng giọng nói…</p>}
          {rec.recording && !transcribing && (
            <div className="mic-hint recording-bar">
              <span>🎙 Đang ghi âm{timeLeft !== null ? <> · còn <strong className={timeLeft <= 30 ? "warn-text" : ""}>{fmt(Math.max(0, timeLeft))}</strong></> : ""}.
                {" "}Hết giờ hệ thống tự nộp phần bạn đã nói.</span>
              <button type="button" className="btn btn-primary" onClick={() => finishRecording(false)}>✓ Trả lời xong</button>
            </div>
          )}

          <div className="controls">
            <button type="button" className={`ctrl ${rec.recording ? "ctrl-live" : "ctrl-muted"}`} onClick={toggleMic}
              disabled={(!canAnswer && !rec.recording) || transcribing}
              aria-label={rec.recording ? "Tắt mic và gửi câu trả lời" : "Bật mic để trả lời"}
              title={rec.recording ? "Tắt mic (gửi câu trả lời)" : "Bật mic để trả lời"}>
              {rec.recording ? "🎙" : "🔇"}
            </button>
            <span className={`ctrl ctrl-static ${camStatus === "ok" ? "" : "ctrl-off"}`} title="Camera bắt buộc bật trong suốt buổi phỏng vấn">
              {camStatus === "ok" ? "📷" : "🚫"}
            </span>
            <button type="button" className={`ctrl ${voiceOn ? "" : "ctrl-off"}`} onClick={toggleVoice}
              aria-label={voiceOn ? "Tắt tiếng hội đồng" : "Bật tiếng hội đồng"} title={voiceOn ? "Tắt tiếng hội đồng" : "Bật tiếng hội đồng"}>
              {voiceOn ? "🔊" : "🔈"}
            </button>
            <button type="button" className={`ctrl ${chatOpen ? "" : "ctrl-off"}`} onClick={() => setChatOpen(!chatOpen)}
              aria-label="Bật/tắt khung chat" title="Khung chat">💬</button>
            <button type="button" className="ctrl ctrl-leave" onClick={leave} aria-label="Rời phòng" title="Rời phòng">✆</button>
            {joined && practice && <span className="integrity-badge">Luyện tập</span>}
            {joined && !ended0 && !practice && (
              <span className={`integrity-badge ${violations ? "warn" : ""}`} title="Số lần cảnh cáo do rời phòng phỏng vấn">
                ⚠ {violations}/{data.integrity?.max_warnings ?? 3}
              </span>
            )}
          </div>

          {warn && !showEnd && (
            <div className="join-overlay warn-overlay" role="alertdialog" aria-live="assertive">
              <div className="join-card">
                <h2 className="mt0">{practice ? "Nhắc nhở" : "⚠ Cảnh cáo"}</h2>
                <p>{warn}</p>
                <button type="button" className="btn btn-primary" onClick={() => setWarn("")}>Tôi đã hiểu</button>
              </div>
            </div>
          )}
          {monitoring && !warn && faceLive && camStatus === "ok" && (
            <div className="proctor-live" role="status">⚠ {LIVE_TEXT[faceLive]} Kéo dài sẽ bị tính là vi phạm.</div>
          )}
          {monitoring && !warn && (camStatus === "ended" || camStatus === "denied") && (
            <div className="join-overlay" role="alertdialog">
              <div className="join-card">
                <h2 className="mt0">Camera đã tắt</h2>
                <p>Buổi phỏng vấn bắt buộc bật camera để giám sát. Hãy bật lại camera (cho phép trên thanh địa chỉ của trình duyệt
                  hoặc cắm lại webcam). Thời gian tắt camera được tính là một lần vi phạm.</p>
                <button type="button" className="btn btn-primary" onClick={() => setCamAttempt((n) => n + 1)}>Bật lại camera</button>
              </div>
            </div>
          )}
          {needFs && !warn && monitoring && (
            <div className="join-overlay" role="alertdialog">
              <div className="join-card">
                <h2 className="mt0">Bạn đã thoát chế độ toàn màn hình</h2>
                <p>Buổi phỏng vấn yêu cầu toàn màn hình. Quay lại ngay; thời gian ở ngoài được tính là một lần rời phòng.</p>
                <button type="button" className="btn btn-primary" onClick={enterFullscreen}>Quay lại toàn màn hình</button>
              </div>
            </div>
          )}

          {showEnd && (
            <div className="join-overlay">
              <div className="join-card result-card">
                <AgentAvatar agentKey="hr" size={72} />
                <p className="muted small">{AGENT_BY_KEY.hr.fullName} · HR</p>
                <h2 className="mt0">Buổi phỏng vấn đã kết thúc</h2>
                <p className="result-text">
                  Hội đồng đang họp để thống nhất đánh giá. Kết quả sẽ được gửi qua email <strong>{user?.email}</strong>{" "}
                  {formatDelay(data.result_delay_minutes)}.
                </p>
                {data.result_due_at && (
                  <p className="muted small">Thời gian dự kiến: {new Date(data.result_due_at).toLocaleString("vi-VN")}</p>
                )}
                <div className="actions center-row">
                  <button className="btn btn-primary" onClick={() => { stop(); navigate("/history"); }}>Về trang lịch sử</button>
                  <button className="btn" onClick={() => { stop(); navigate("/"); }}>Trang chủ</button>
                </div>
              </div>
            </div>
          )}

          {!joined && (
            <div className="join-overlay">
              <div className="join-card">
                <h2>{ended ? "Buổi phỏng vấn đã kết thúc" : "Hội đồng đã sẵn sàng"}</h2>
                <div className="join-faces">
                  {AGENTS.map((a) => <AgentAvatar key={a.key} agentKey={a.key} size={56} />)}
                </div>
                {!ended && (
                  <>
                    <p className="muted">
                      Buổi phỏng vấn khoảng {p.target_minutes ?? 18} phút: chào hỏi, giới thiệu bản thân, hội đồng đặt câu hỏi,
                      cuối buổi bạn được hỏi lại hội đồng. Kết quả gửi qua email sau buổi phỏng vấn.
                    </p>
                    <label className="check">
                      <input type="checkbox" checked={voiceOn} onChange={(e) => setVoiceOn(e.target.checked)} />
                      Nghe hội đồng nói (giọng đọc)
                    </label>
                    <label className="check">
                      <input type="checkbox" checked={autoSend} onChange={(e) => setAutoSend(e.target.checked)} />
                      Tắt mic là tự gửi câu trả lời (như nói chuyện thật)
                    </label>
                  </>
                )}
                {!ended && practice && (
                  <p className="small rules-note practice-note">
                    <strong>Chế độ luyện tập:</strong> bí thì bấm <strong>Gợi ý</strong> (câu đã xem gợi ý tối đa 8 điểm),
                    sau mỗi câu có nhận xét ngay. Không dán nội dung vào ô trả lời. Camera bắt buộc bật; rời tab hay rời khỏi khung hình chỉ bị nhắc nhở.
                  </p>
                )}
                {!ended && !practice && (
                  <p className="small rules-note">
                    <strong>Quy chế:</strong> buổi phỏng vấn chạy toàn màn hình và bắt buộc bật camera. Rời tab, chuyển sang cửa sổ
                    hoặc phần mềm khác, thoát toàn màn hình, tắt camera, rời khỏi khung hình, có người khác ngồi cùng hoặc nhìn ra ngoài
                    màn hình lâu đều bị ghi nhận; bạn được cảnh cáo {data.integrity?.max_warnings ?? 3} lần, lần vi phạm tiếp theo buổi phỏng vấn
                    sẽ kết thúc với kết luận Không đạt. Không được dán nội dung vào ô trả lời.
                  </p>
                )}
                {!ended && (
                  <ul className="precheck">
                    <li className={camStatus === "ok" ? "ok" : camStatus === "pending" ? "" : "bad"}>
                      {camStatus === "ok" ? "✓ Camera đã bật" : camStatus === "pending" ? "… Đang bật camera" : "✗ Chưa bật được camera"}
                      {(camStatus === "denied" || camStatus === "ended") && (
                        <>
                          <span className="small muted"> Cho phép camera ở biểu tượng 🔒 trên thanh địa chỉ rồi bấm</span>{" "}
                          <button type="button" className="link-btn" onClick={() => setCamAttempt((n) => n + 1)}>thử lại</button>
                        </>
                      )}
                    </li>
                    <li className={proctor.engine === "loading" ? "" : proctor.engine === "basic" || proctor.face === "ok" ? "ok" : "bad"}>
                      {proctor.engine === "loading" ? "… Đang tải bộ nhận diện khuôn mặt"
                        : proctor.engine === "basic" ? "✓ Giám sát cơ bản (không tải được bộ nhận diện khuôn mặt)"
                          : proctor.face === "ok" ? "✓ Đã nhận diện khuôn mặt" : `✗ ${LIVE_TEXT[proctor.face] || "Chưa thấy khuôn mặt"}`}
                    </li>
                    {!practice && <li className="ok">✓ Phòng phỏng vấn sẽ mở toàn màn hình</li>}
                    {multiScreen && <li className="bad">✗ Máy đang dùng nhiều màn hình. Hãy tắt màn hình phụ; việc này được ghi vào biên bản.</li>}
                  </ul>
                )}
                <p className="muted small">Các thành viên hội đồng là nhân vật mô phỏng. Hình ảnh camera chỉ xử lý trên máy bạn, không gửi đi.</p>
                <button className="btn btn-primary btn-lg" disabled={!ended && !camReady} onClick={() => {
                  // Vào lại buổi đang dở: chỉ đọc những gì hội đồng nói sau câu trả lời gần nhất
                  const lastAnswer = Math.max(-1, ...messages.filter((m) => m.role === "candidate" && m.seq != null).map((m) => m.seq));
                  spokenSeqRef.current = lastAnswer;
                  if (!ended && !practice) enterFullscreen();
                  if (!ended && multiScreen) reportIntegrity("multi_screen", 0);
                  setJoined(true);
                }}>
                  {ended ? "Xem lại" : "Vào phòng phỏng vấn"}
                </button>
              </div>
            </div>
          )}
        </section>

        {chatOpen && (
          <aside className="chat">
            <div className="chat-head">Biên bản phỏng vấn</div>
            <div className="chat-list">
              {messages.map((m, i) => {
                const a = AGENT_BY_KEY[m.agent];
                if (m.role === "candidate") {
                  return <div key={i} className="msg me"><div className="bubble">{m.content}</div></div>;
                }
                return (
                  <div key={i} className="msg">
                    <AgentAvatar agentKey={m.agent} size={32} />
                    <div>
                      <div className="msg-name" style={{ color: a.color }}>
                        {a.name} · {a.title} {m.followup && <span className="tag">Hỏi sâu</span>}
                        {m.kind === "coding" && <span className="tag">Bài code</span>}
                        {m.kind === "language_check" && <span className="tag">Kiểm tra tiếng Anh</span>}
                      </div>
                      <div className={`bubble ${m.kind === "coding" ? "code-q" : ""}`}>{m.content}</div>
                    </div>
                  </div>
                );
              })}
              {busy && <div className="thinking"><span className="dot" /> {busy}</div>}
              {!busy && data.pending && (
                <div className="retry-box">
                  <p>Bước AI trước bị lỗi (có thể hết lượt API miễn phí).</p>
                  <button className="btn btn-primary" onClick={retry}>Thử lại</button>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {!ended && (
              <form className="chat-input" onSubmit={submit}>
                <div className="input-head">
                  <span className="small muted">
                    {data.kind === "coding" ? "Bài code: viết code và giải thích ngắn độ phức tạp"
                      : data.kind === "language_check" ? "Câu hỏi tiếng Anh: hãy trả lời bằng tiếng Anh"
                      : data.kind === "greeting" ? "Chào hội đồng"
                        : data.kind === "reverse_qa" ? "Câu hỏi của bạn dành cho hội đồng"
                          : data.competency ? `Chủ đề: ${data.competency}` : ""}
                  </span>
                  {timeLeft !== null && data.waiting && (
                    <span className={`countdown ${timeLeft <= 30 ? "warn" : ""}`} aria-live="polite">⏱ {fmt(timeLeft)}</span>
                  )}
                </div>
                {practice && data.last_feedback && (
                  <details className="practice-feedback" open>
                    <summary>Nhận xét câu vừa rồi: <strong>{data.last_feedback.score}/10</strong>{data.last_feedback.hint_used ? " (đã dùng gợi ý)" : ""}</summary>
                    {data.last_feedback.missing_points && <p className="small"><strong>Còn thiếu:</strong> {data.last_feedback.missing_points}</p>}
                    {data.last_feedback.technical_errors && <p className="small error"><strong>Lỗi:</strong> {data.last_feedback.technical_errors}</p>}
                    {data.last_feedback.better_answer && <p className="small better"><strong>Gợi ý trả lời:</strong> {data.last_feedback.better_answer}</p>}
                  </details>
                )}
                {practice && hint && <p className="hint-box small">💡 {hint.hint} <span className="muted">(câu này tối đa {hint.max_score} điểm)</span></p>}
                {data.kind === "coding" && data.waiting && <CodeTask task={data.code_task} />}
                <textarea
                  onPaste={(e) => onPaste(e, data.kind === "coding")}
                  onDrop={(e) => e.preventDefault()}
                  rows={data.kind === "coding" ? 12 : 3}
                  className={data.kind === "coding" ? "code-editor" : ""}
                  value={answer}
                  spellCheck={data.kind !== "coding"}
                  onChange={(e) => { setAnswer(e.target.value); setError(""); }}
                  onKeyDown={(e) => {
                    if (data.kind === "coding") {
                      if (e.key === "Tab") {
                        e.preventDefault();
                        const el = e.target;
                        const { selectionStart: a, selectionEnd: b } = el;
                        setAnswer(answer.slice(0, a) + "  " + answer.slice(b));
                        requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = a + 2; });
                      }
                      return;
                    }
                    if (e.key === "Enter" && !e.shiftKey) submit(e);
                  }}
                  placeholder={transcribing ? "Đang chuyển giọng nói thành chữ…" : rec.recording ? "Đang nghe bạn nói… tắt mic khi nói xong"
                    : data.kind === "coding" ? (data.code_task?.auto_test ? `// Viết hàm ${data.code_task.signature} (Tab để thụt lề)` : "// Viết code tại đây (Tab để thụt lề)")
                      : "Hoặc gõ câu trả lời (Enter để gửi)"}
                  disabled={!canAnswer}
                  aria-label="Câu trả lời của bạn"
                />
                {data.kind === "coding" && (
                  <>
                    <textarea rows={2} value={explain} onPaste={(e) => onPaste(e)} onDrop={(e) => e.preventDefault()} onChange={(e) => setExplain(e.target.value)} disabled={!canAnswer}
                      placeholder="Giải thích ngắn: cách làm, độ phức tạp thời gian / bộ nhớ" aria-label="Giải thích bài code" />
                    {data.code_task?.auto_test && (
                      <div className="run-result">
                        <button type="button" className="btn btn-sm" onClick={runCode} disabled={!canAnswer || running}>
                          {running ? "Đang chạy…" : "▶ Chạy thử với test ví dụ"}
                        </button>
                        {runResult && (
                          runResult.status === "ok" ? (
                            <ul className="test-list">
                              {runResult.cases.map((c, i) => (
                                <li key={i} className={c.passed ? "pass" : "fail"}>
                                  {c.passed ? "✓" : "✗"} ({c.args.map(show).join(", ")}) → {c.error ? c.error : show(c.got)}{!c.passed && !c.error ? ` (mong đợi ${show(c.expected)})` : ""}
                                </li>
                              ))}
                              <li className="muted">Đạt {runResult.passed}/{runResult.total} test ví dụ · còn {runResult.runs_left} lần chạy thử</li>
                            </ul>
                          ) : <p className="error small">{runResult.message}</p>
                        )}
                      </div>
                    )}
                  </>
                )}
                {audioId && <p className="small muted">🎙 Câu trả lời có ghi âm, sẽ được lưu cùng biên bản.</p>}
                {error && <p className="error small">{error}</p>}
                <div className="input-actions">
                  {practice && !["greeting", "reverse_qa"].includes(data.kind) && !hint && (
                    <button type="button" className="btn" onClick={askHint} disabled={!canAnswer || hinting}
                      title="Câu đã xem gợi ý được tối đa 8 điểm">{hinting ? "Đang lấy gợi ý…" : "💡 Gợi ý"}</button>
                  )}
                  {data.kind !== "greeting" && (
                    <button type="button" className="btn" onClick={skip} disabled={!canAnswer}>
                      {data.kind === "reverse_qa" ? "Không có câu hỏi" : "Bỏ qua câu này"}
                    </button>
                  )}
                  <button className="btn btn-primary" disabled={!canAnswer || transcribing}>Gửi</button>
                </div>
              </form>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function formatDelay(minutes) {
  const m = Number(minutes ?? 0);
  if (m <= 0) return "ngay sau khi họp xong";
  if (m < 60) return `trong khoảng ${Math.round(m)} phút tới`;
  if (m < 1440) return `trong khoảng ${Math.round(m / 60)} giờ tới`;
  return `trong khoảng ${Math.round(m / 1440)} ngày tới`;
}
