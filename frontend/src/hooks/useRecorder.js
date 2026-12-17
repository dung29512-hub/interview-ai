import { useCallback, useRef, useState } from "react";

/** Ghi âm câu trả lời bằng micro, nén opus ~24 kbps để giảm dung lượng lưu trữ. */
export default function useRecorder() {
  const [recording, setRecording] = useState(false);
  const recRef = useRef(null);
  const chunksRef = useRef([]);

  const start = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(
      (t) => window.MediaRecorder?.isTypeSupported?.(t)
    );
    const rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 24000 });
    chunksRef.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunksRef.current.push(e.data);
    };
    rec.start();
    recRef.current = rec;
    setRecording(true);
  }, []);

  const stop = useCallback(() => new Promise((resolve) => {
    const rec = recRef.current;
    if (!rec || rec.state === "inactive") {
      resolve(null);
      return;
    }
    rec.onstop = () => {
      rec.stream.getTracks().forEach((t) => t.stop());
      recRef.current = null;
      setRecording(false);
      resolve(new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" }));
    };
    rec.stop();
  }), []);

  return { recording, start, stop };
}
