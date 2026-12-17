// GIÁM SÁT QUA WEBCAM (chạy hoàn toàn trên trình duyệt, không gửi hình ảnh đi đâu).
// Nhận diện khuôn mặt bằng MediaPipe Face Detector, mỗi 0,5 giây kiểm tra một khung hình:
//   - no_face    : không thấy khuôn mặt (rời chỗ ngồi, che camera) liên tục ≥ 5 giây
//   - multi_face : có từ 2 khuôn mặt trở lên (người khác nhắc bài) liên tục ≥ 3 giây
//   - look_away  : quay mặt sang hẳn một bên (nhìn màn hình / tài liệu khác) liên tục ≥ 6 giây
// Mỗi đợt đủ ngưỡng gửi về máy chủ thành một sự kiện; máy chủ quyết định cảnh cáo theo quy chế.
// Nếu không tải được bộ nhận diện (mất mạng) thì chỉ kiểm tra camera bị che (khung hình tối đen).
import { useEffect, useRef, useState } from "react";

const VERSION = "0.10.14";
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";

export const THRESHOLD = { no_face: 5, multi_face: 3, look_away: 6 };   // giây
const REPORT_EVERY = 30;   // vi phạm kéo dài: cứ 30 giây tính thêm một lần
const LOOK_AWAY_YAW = 0.6; // độ lệch mũi so với giữa hai mắt (theo khoảng cách hai mắt)

export const LIVE_TEXT = {
  no_face: "Không thấy khuôn mặt của bạn trong khung hình. Hãy ngồi ngay ngắn trước camera.",
  multi_face: "Phát hiện nhiều người trong khung hình. Buổi phỏng vấn chỉ có một mình bạn.",
  look_away: "Bạn đang nhìn ra ngoài màn hình phỏng vấn. Hãy nhìn vào màn hình.",
};

let detectorPromise = null;
export function loadFaceDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const { FilesetResolver, FaceDetector } = await import("@mediapipe/tasks-vision");
      const vision = await FilesetResolver.forVisionTasks(WASM);
      const make = (delegate) => FaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", minDetectionConfidence: 0.6,
      });
      try { return await make("GPU"); } catch { return await make("CPU"); }
    })().catch((e) => {
      console.warn("[Giám sát] Không tải được bộ nhận diện khuôn mặt, chỉ kiểm tra camera bị che", e);
      return null;
    });
  }
  return detectorPromise;
}

/** Phân loại một khung hình từ kết quả nhận diện. */
export function classify(detections) {
  if (!detections.length) return "no_face";
  if (detections.length > 1) return "multi_face";
  const kp = detections[0].keypoints || [];
  if (kp.length >= 3) {
    const [re, le, nose] = kp;
    const eyeDist = Math.abs(re.x - le.x) || 0.001;
    const yaw = (nose.x - (re.x + le.x) / 2) / eyeDist;
    if (Math.abs(yaw) > LOOK_AWAY_YAW) return "look_away";
  }
  return "ok";
}

function brightness(video, canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return sum / (d.length / 4);
}

/**
 * video: thẻ <video> của webcam; active: đang giám sát (đã vào phòng);
 * onEvent(kind, seconds): một đợt vi phạm đủ ngưỡng; onLive(kind|null): trạng thái hiện tại để nhắc ngay.
 * Trả về { engine: "loading" | "face" | "basic", face: trạng thái khung hình gần nhất }.
 */
export default function useProctor({ video, active, onEvent, onLive }) {
  const [engine, setEngine] = useState("loading");
  const [face, setFace] = useState(null);
  const detRef = useRef(null);
  const cbRef = useRef({ onEvent, onLive });
  cbRef.current = { onEvent, onLive };

  useEffect(() => {
    let alive = true;
    loadFaceDetector().then((d) => { if (alive) { detRef.current = d; setEngine(d ? "face" : "basic"); } });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!video || engine === "loading") return undefined;
    const canvas = document.createElement("canvas");
    canvas.width = 32; canvas.height = 24;
    let ep = null;            // đợt hiện tại: { kind, start, reported }
    let liveShown = null;
    let lastTs = -1;
    const tick = () => {
      if (video.readyState < 2 || video.videoWidth === 0) return;
      let state = "ok";
      try {
        if (detRef.current) {
          const ts = Math.max(performance.now(), lastTs + 1);
          lastTs = ts;
          state = classify(detRef.current.detectForVideo(video, ts).detections || []);
        } else if (brightness(video, canvas) < 12) {
          state = "no_face";   // khung hình gần như đen: camera bị che
        }
      } catch { return; }
      setFace(state);
      if (!active) { ep = null; return; }
      const now = Date.now();
      if (ep && ep.kind !== state) {           // đợt cũ kết thúc
        const secs = (now - ep.start) / 1000;
        if (!ep.reported && secs >= THRESHOLD[ep.kind]) cbRef.current.onEvent(ep.kind, secs);
        ep = null;
      }
      if (state !== "ok" && !ep) ep = { kind: state, start: now, reported: false };
      if (ep) {
        const secs = (now - ep.start) / 1000;
        if (secs >= REPORT_EVERY) { cbRef.current.onEvent(ep.kind, secs); ep = { kind: ep.kind, start: now, reported: false }; }
      }
      const live = ep && (now - ep.start) / 1000 >= 1.5 ? ep.kind : null;
      if (live !== liveShown) { liveShown = live; cbRef.current.onLive(live); }
    };
    const t = setInterval(tick, 500);
    return () => { clearInterval(t); if (liveShown) cbRef.current.onLive(null); };
  }, [video, engine, active]);

  return { engine, face };
}
