import { useEffect, useRef, useState } from "react";
import { AGENT_BY_KEY, USE_AGENT_VIDEO } from "../constants.js";

/**
 * Hình agent trong ô Meet, đổi clip theo trạng thái thật của buổi phỏng vấn:
 *   talk  – đang đọc câu hỏi (phát cùng giọng nói)
 *   think – đang chấm / chuẩn bị câu tiếp theo (nếu có clip, không thì dùng idle)
 *   idle  – đang nghe ứng viên
 * Các clip được tải sẵn và chạy song song, chỉ đổi độ mờ nên chuyển cảnh không bị khựng.
 * Không có video thì dùng ảnh tĩnh + hiệu ứng.
 * level: 0..1 âm lượng giọng nói để vẽ sóng âm.
 */
export default function AgentMedia({ agentKey, speaking, thinking = false, level = 0 }) {
  const agent = AGENT_BY_KEY[agentKey];
  const [videoOk, setVideoOk] = useState(USE_AGENT_VIDEO);
  const refs = useRef({});

  const clips = Object.entries(agent.videos || {}).filter(([, src]) => src);
  const state = speaking ? "talk" : thinking && agent.videos?.think ? "think" : "idle";

  // Clip "nói" luôn bắt đầu từ đầu khi agent bắt đầu nói
  useEffect(() => {
    const v = refs.current[state];
    if (state === "talk" && v) v.currentTime = 0;
    v?.play?.().catch(() => {});
  }, [state]);

  return (
    <div className="agent-media">
      {videoOk && clips.length > 0 ? (
        <>
          <img className="media-fill" src={agent.photo} alt="" aria-hidden="true" />
          {clips.map(([name, src]) => (
            <video
              key={name}
              ref={(el) => { refs.current[name] = el; }}
              className="media-fill"
              src={src}
              poster={agent.photo}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              style={{ opacity: state === name ? 1 : 0 }}
              onError={() => setVideoOk(false)}
            />
          ))}
          <span className="sr-only">{`${agent.fullName} – ${agent.title}`}</span>
        </>
      ) : (
        <img className={`media-fill photo ${speaking ? "talking" : ""}`} src={agent.photo}
          alt={`${agent.fullName} – ${agent.title}`} />
      )}

      {speaking && (
        <div className="voice-wave" aria-hidden="true">
          {[0.6, 1, 0.8, 1, 0.6].map((k, i) => (
            <span key={i} style={{ height: `${6 + Math.max(0.15, level) * 22 * k}px` }} />
          ))}
        </div>
      )}
    </div>
  );
}
