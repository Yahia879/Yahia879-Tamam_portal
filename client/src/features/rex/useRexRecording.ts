import { useEffect, useRef, useState } from "react";

type AudioMime = "audio/mp4" | "audio/webm" | "audio/ogg" | "audio/wav";
const formats: readonly AudioMime[] = ["audio/webm", "audio/mp4", "audio/ogg", "audio/wav"];

export function readBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذّرت قراءة الملف."));
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(blob);
  });
}

export function useRexRecording(
  onRecording: (blob: Blob) => void,
  onError: (message: string) => void,
) {
  const [stage, setStage] = useState<"idle" | "starting" | "recording">("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const starting = useRef(false);
  const supported = Boolean(globalThis.MediaRecorder && navigator.mediaDevices?.getUserMedia);

  function release() {
    generation.current++;
    starting.current = false;
    clearTimeout(timer.current);
    const active = recorder.current;
    recorder.current = null;
    if (!active) return;
    active.onstop = null;
    active.onerror = null;
    if (active.state !== "inactive") active.stop();
    active.stream.getTracks().forEach(track => track.stop());
  }

  useEffect(() => release, []);

  async function toggle() {
    if (recorder.current?.state === "recording") {
      recorder.current.stop();
      return;
    }
    if (!supported || starting.current || recorder.current) return;
    const current = ++generation.current;
    starting.current = true;
    setStage("starting");
    let stream: MediaStream | undefined;
    try {
      const mimeType = formats.find(format => MediaRecorder.isTypeSupported(format));
      if (!mimeType) throw new Error("لا يدعم المتصفح صيغة تسجيل متوافقة.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (generation.current !== current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const active = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
      recorder.current = active;
      const chunks: Blob[] = [];
      active.ondataavailable = event => chunks.push(event.data);
      active.onerror = () => {
        release();
        setStage("idle");
        onError("تعذّر تسجيل الصوت.");
      };
      active.onstop = async () => {
        clearTimeout(timer.current);
        active.stream.getTracks().forEach(track => track.stop());
        if (generation.current !== current) return;
        recorder.current = null;
        try {
          const blob = new Blob(chunks, { type: mimeType });
          if (!blob.size || blob.size > 2_100_000) throw new Error("سجّل رسالة صوتية أقصر ثم حاول مجددًا.");
          if (generation.current === current) onRecording(blob);
        } catch (error) {
          if (generation.current === current) onError((error as Error).message);
        } finally {
          if (generation.current === current) setStage("idle");
        }
      };
      active.start();
      timer.current = setTimeout(() => { if (active.state === "recording") active.stop(); }, 25_000);
      setStage("recording");
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (generation.current !== current) return;
      recorder.current = null;
      setStage("idle");
      onError("تعذّر التسجيل. تحقّق من إذن الميكروفون أو اكتب رسالتك.");
    } finally {
      if (generation.current === current) starting.current = false;
    }
  }

  return { supported, stage, toggle, reset: () => { release(); setStage("idle"); } };
}
