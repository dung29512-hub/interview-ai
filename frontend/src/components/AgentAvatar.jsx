import { useState } from "react";
import { AGENT_BY_KEY } from "../constants.js";

/**
 * Ảnh đại diện tròn của agent (ảnh chân dung AI).
 * Nếu thiếu ảnh thì hiện vòng tròn chữ cái đầu.
 */
export default function AgentAvatar({ agentKey = "hr", size = 48 }) {
  const agent = AGENT_BY_KEY[agentKey] || AGENT_BY_KEY.hr;
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size, flexShrink: 0 };

  if (failed) {
    return (
      <span className="avatar-fallback" style={{ ...style, background: agent.color, fontSize: size * 0.4 }} aria-hidden="true">
        {agent.name.split(" ").pop().charAt(0)}
      </span>
    );
  }
  return (
    <img
      src={agent.photo}
      alt={`${agent.name} – ${agent.title}`}
      className="avatar-photo"
      style={style}
      onError={() => setFailed(true)}
    />
  );
}
