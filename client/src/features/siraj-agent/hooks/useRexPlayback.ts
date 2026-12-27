import { useEffect, useRef, useState } from "react";
import type { RexTurn } from "../../../../../server/modules/siraj-agent/siraj-agent.contract";
import { readBufferedRexSpeech } from "../services/rexAudioApi";

type Playback = { controller: AbortController; timeout?: ReturnType<typeof setTimeout> };

export function useRexPlayback(onError: (message: string) => void) {
  const element = useRef<HTMLAudioElement>(null);
  const clip = useRef<Playback | null>(null);
  const url = useRef("");
  const cache = useRef<{ id: string; audio: string } | undefined>(undefined);
  const [speaker, setSpeaker] = useState("");

  function stop() {
    clip.current?.controller.abort();
    clearTimeout(clip.current?.timeout);
    clip.current = null;
    const audio = element.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.onplaying = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = "";
    setSpeaker("");
  }

  function close() {
    stop();
    cache.current = undefined;
  }

  async function play(turn: RexTurn, buffered?: () => Promise<{ audio: string }>) {
    stop();
    const audio = element.current;
    if (!audio) return;
    const state: Playback = { controller: new AbortController() };
    clip.current = state;
    setSpeaker(turn.messageId);
    const fail = (message: string) => { if (clip.current === state) { stop(); onError(message); } };
    const timer = setTimeout(() => fail("انتهت مهلة تحميل الرد الصوتي. حاول مجددًا."), 50_000);
    try {
      const wav = cache.current?.id === turn.messageId ? cache.current.audio : buffered
        ? (await buffered()).audio
        : await readBufferedRexSpeech({ sessionId: turn.sessionId, messageId: turn.messageId }, state.controller.signal);
      if (clip.current !== state) return;
      if (!wav) throw new Error("تعذّر تشغيل الرد الصوتي.");
      cache.current = { id: turn.messageId, audio: wav };
      const bytes = Uint8Array.from(atob(wav), c => c.charCodeAt(0));
      url.current = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
      audio.src = url.current;
      audio.playbackRate = 1.15;
      audio.preservesPitch = true;
      audio.onended = () => { if (clip.current === state) stop(); };
      audio.onerror = () => fail("تعذّر تشغيل الرد الصوتي.");
      audio.onplaying = () => clearTimeout(state.timeout);
      state.timeout = setTimeout(() => fail("تعذّر بدء تشغيل الرد الصوتي."), 6_000);
      await audio.play();
    } catch (error) {
      fail(error instanceof Error ? error.message : "تعذّر تشغيل الرد الصوتي.");
    } finally {
      clearTimeout(timer);
    }
  }

  useEffect(() => {
    const onHidden = () => { if (document.hidden) close(); };
    document.addEventListener("visibilitychange", onHidden);
    return () => { document.removeEventListener("visibilitychange", onHidden); close(); };
  }, []);
  return { element, speaker, stop, close, play };
}
