import { useEffect, useRef, useState } from "react";
import api from "../api.js";

let current = null; // chỉ phát một đoạn tại một thời điểm

/** Nút nghe lại một đoạn ghi âm của buổi phỏng vấn (tải kèm token đăng nhập). */
export default function AudioButton({ interviewId, seq, label = "Nghe", onEnded }) {
  const [state, setState] = useState("idle"); // idle | loading | playing | error
  const audioRef = useRef(null);

  useEffect(() => () => audioRef.current?.pause(), []);

  const toggle = async () => {
    if (state === "playing") {
      audioRef.current?.pause();
      setState("idle");
      return;
    }
    setState("loading");
    try {
      const r = await api.get(`/interviews/${interviewId}/audio/${seq}`, { responseType: "blob" });
      current?.pause();
      const audio = new Audio(URL.createObjectURL(r.data));
      audioRef.current = audio;
      current = audio;
      audio.onended = () => {
        setState("idle");
        onEnded?.();
      };
      await audio.play();
      setState("playing");
    } catch {
      setState("error");
    }
  };

  return (
    <button type="button" className="audio-btn" onClick={toggle} aria-label={state === "playing" ? "Dừng" : label}>
      {state === "loading" ? "…" : state === "playing" ? "■ Dừng" : state === "error" ? "Không có ghi âm" : `▶ ${label}`}
    </button>
  );
}

/** Phát lần lượt toàn bộ ghi âm buổi phỏng vấn. */
export async function playSequence(interviewId, seqs, onIndex, signal) {
  for (let i = 0; i < seqs.length; i++) {
    if (signal.aborted) return;
    onIndex(i);
    try {
      const r = await api.get(`/interviews/${interviewId}/audio/${seqs[i]}`, { responseType: "blob" });
      if (signal.aborted) return;
      current?.pause();
      const audio = new Audio(URL.createObjectURL(r.data));
      current = audio;
      await new Promise((resolve) => {
        audio.onended = resolve;
        audio.onerror = resolve;
        signal.addEventListener("abort", () => { audio.pause(); resolve(); }, { once: true });
        audio.play().catch(resolve);
      });
    } catch {
      /* đoạn không có ghi âm: bỏ qua */
    }
  }
  onIndex(-1);
}
