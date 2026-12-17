import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Phát giọng agent và đo âm lượng để tạo hiệu ứng sóng âm / nhép miệng.
 * speak(loadBlob, agent): loadBlob là hàm async trả về Blob âm thanh (mp3).
 */
export default function useSpeaker() {
  const [mouth, setMouth] = useState(0);
  const [speakingAgent, setSpeakingAgent] = useState(null);
  const ctxRef = useRef(null);
  const audioRef = useRef(null);
  const rafRef = useRef(0);
  const resolveRef = useRef(null);

  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setMouth(0);
    setSpeakingAgent(null);
    if (resolveRef.current) {
      resolveRef.current();
      resolveRef.current = null;
    }
  }, []);

  const speak = useCallback(async (loadBlob, agent) => {
    stop();
    const blob = await loadBlob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audioRef.current = audio;

    if (!ctxRef.current) ctxRef.current = new (window.AudioContext || window.webkitAudioContext)();
    const ctx = ctxRef.current;
    if (ctx.state === "suspended") await ctx.resume();
    const source = ctx.createMediaElementSource(audio);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    analyser.connect(ctx.destination);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      setMouth(Math.round(Math.min(1, sum / data.length / 55) * 5) / 5);
      rafRef.current = requestAnimationFrame(tick);
    };

    return new Promise((resolve) => {
      resolveRef.current = resolve;
      const finish = () => {
        URL.revokeObjectURL(url);
        if (audioRef.current === audio) stop();
      };
      audio.onended = finish;
      audio.onerror = finish;
      setSpeakingAgent(agent);
      audio.play().then(tick).catch(finish);
    });
  }, [stop]);

  useEffect(() => stop, [stop]);
  return { speak, stop, mouth, speakingAgent };
}
