import { useEffect, useRef, useState } from "react";

/** Ô webcam của ứng viên (hình chỉ hiển thị và giám sát trên máy, không gửi đi đâu).
 *  onVideo(el|null): thẻ video khi đã có hình; onStatus("pending"|"ok"|"denied"|"ended"). */
export default function Webcam({ on = true, name, onVideo, onStatus, attempt = 0 }) {
  const videoRef = useRef(null);
  const [error, setError] = useState("");
  const cb = useRef({ onVideo, onStatus });
  cb.current = { onVideo, onStatus };

  useEffect(() => {
    if (!on) return undefined;
    let stream;
    let cancelled = false;
    cb.current.onStatus?.("pending");
    navigator.mediaDevices?.getUserMedia({ video: { width: 640, height: 480 }, audio: false })
      .then((s) => {
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s;
        const v = videoRef.current;
        if (v) {
          v.srcObject = s;
          v.onloadeddata = () => cb.current.onVideo?.(v);
        }
        // Camera bị rút, bị tắt bởi hệ điều hành hoặc thu hồi quyền giữa chừng
        s.getVideoTracks().forEach((t) => {
          t.onended = () => { setError("Camera đã bị tắt"); cb.current.onStatus?.("ended"); cb.current.onVideo?.(null); };
        });
        setError("");
        cb.current.onStatus?.("ok");
      })
      .catch(() => { setError("Không bật được camera"); cb.current.onStatus?.("denied"); });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
      cb.current.onVideo?.(null);
    };
  }, [on, attempt]);

  return (
    <>
      <video ref={videoRef} autoPlay playsInline muted className="cam-video" style={!on || error ? { display: "none" } : undefined} />
      {(!on || error) && (
        <div className="cam-off">
          <div className="cam-initial">{(name || "B").trim().charAt(0).toUpperCase()}</div>
          {error && <span className="small">{error}</span>}
        </div>
      )}
    </>
  );
}
