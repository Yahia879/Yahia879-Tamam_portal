import { useEffect, useRef, useState } from "react";
import type { RexTurn } from "../../../../../server/modules/siraj-agent/siraj-agent.contract";
import { useRexApi } from "../services/useRexApi";
import { readRexTranscript } from "../services/rexAudioApi";
import { readBase64 } from "../utils/readBase64";
import { knownHistory, legacyHistory, loadHistory, mergeHistory, putHistory, renameConversation, replyProgress, saveConversation, type Conversation, type Entry } from "../utils/historyModel";
import { useRexPlayback } from "./useRexPlayback";
import { useRexRecording } from "./useRexRecording";

type Input = { text: string } | { choice: string } | { confirmation: string } | { cancel: true }
  | { attachment: { name: string; mimeType: string; data: string } }
  | { edit: true } | { back: true } | { location: string };

export function useRexConversation(userId: number, visible: boolean) {
  const [text, setText] = useState("");
  const [entries, setEntries] = useState<Entry<RexTurn>[]>([]);
  const storageKey = `manara:agent-history:${userId}`;
  const [history, setHistory] = useState<Conversation<RexTurn>[]>(() => {
    try { return loadHistory<RexTurn>(localStorage.getItem(storageKey)); } catch { return []; }
  });
  const historyRef = useRef(history);
  historyRef.current = history;
  const revision = useRef<number | undefined>(undefined);
  const historyOperation = useRef(0);
  const syncing = useRef(false);
  const loadingMoreRef = useRef(false);
  const loadedExtraPages = useRef(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [pending, setPending] = useState<{ label?: string; status: string }>();
  const conversation = useRef<string | undefined>(undefined);
  const [failure, setFailure] = useState("");
  const last = useRef<RexTurn | undefined>(undefined);
  const operation = useRef(false);
  const transcriptRequest = useRef<AbortController | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const { config, turn, transcribe, speech, fetchHistory, fetchHistoryPage, importHistory, renameStoredHistory,
    removeStoredHistory, refreshRequesterData } = useRexApi(visible);
  const playback = useRexPlayback(setFailure);
  const speaker = playback.speaker;
  const recording = useRexRecording(blob => {
    transcriptRequest.current?.abort();
    const request = new AbortController();
    transcriptRequest.current = request;
    setTranscribing(true);
    const timeout = setTimeout(() => {
      if (!request.signal.aborted) { request.abort(); setFailure("انتهت مهلة تفريغ التسجيل."); }
    }, 30_000);
    void (async () => {
      try {
        const text = config.data?.audioStream ? await readRexTranscript(blob, request.signal) : (
          await transcribe.mutateAsync({ mimeType: blob.type as "audio/mp4" | "audio/wav" | "audio/ogg" | "audio/webm", audio: await readBase64(blob) })
        ).text;
        if (!request.signal.aborted) setText(text);
      } catch (error) {
        if (!request.signal.aborted) setFailure((error as Error).message);
      } finally {
        clearTimeout(timeout);
        if (transcriptRequest.current === request) { transcriptRequest.current = null; setTranscribing(false); }
      }
    })();
  }, setFailure);

  useEffect(() => {
    try {
      const cached = [...history].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30);
      localStorage.setItem(storageKey, JSON.stringify(cached));
    } catch { /* The current session stays usable. */ }
  }, [history, storageKey]);

  useEffect(() => {
    if (!visible || !config.data?.historySync) return;
    let closed = false;
    async function sync() {
      if (syncing.current || operation.current || document.hidden) return;
      syncing.current = true;
      const before = historyRef.current;
      const generation = historyOperation.current;
      try {
        const legacy = legacyHistory(before);
        for (let i = 0; i < legacy.length && !closed; i += 3) await importHistory(legacy.slice(i, i + 3));
        if (closed) return;
        const result = await fetchHistory(knownHistory(before));
        if (!closed && generation === historyOperation.current) {
          setHistory(items => mergeHistory(items, before, result));
          if (!loadedExtraPages.current) setHasMoreHistory(Boolean(result.hasMore));
        }
      } catch {
        // Keep the local view usable while sync is temporarily unavailable.
      } finally {
        syncing.current = false;
      }
    }
    void sync();
    const timer = setInterval(() => void sync(), 8_000);
    window.addEventListener("focus", sync);
    return () => { closed = true; clearInterval(timer); window.removeEventListener("focus", sync); };
  }, [visible, config.data?.historySync, showHistory, fetchHistory, importHistory]);

  useEffect(() => {
    if (!conversation.current || operation.current) return;
    const current = history.find(item => item.id === conversation.current);
    if ((current?.revision ?? -1) > (revision.current ?? -1)) {
      revision.current = current?.revision;
      last.current = current?.entries.at(-1)?.turn;
      setEntries(current?.entries ?? []);
    } else if (!current && revision.current !== undefined) {
      conversation.current = undefined;
      revision.current = undefined;
      last.current = undefined;
      setEntries([]);
    }
  }, [history]);

  useEffect(() => {
    const onHidden = () => {
      if (document.hidden) { transcriptRequest.current?.abort(); recording.reset(); }
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => { document.removeEventListener("visibilitychange", onHidden); transcriptRequest.current?.abort(); };
  }, []);

  async function send(input: Input, label?: string) {
    if (operation.current) return;
    operation.current = true;
    stopPlayback();
    setPending({ label, status: replyProgress(input, Boolean(last.current?.drafting)) });
    setFailure("");
    try {
      const previous = last.current;
      const options = config.data ?? (await config.refetch()).data;
      const id = conversation.current ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      if (options?.historySync) {
        const legacy = legacyHistory(historyRef.current.filter(item => item.id === id));
        if (legacy.length) await importHistory(legacy);
        conversation.current = id;
      }
      const reply = await turn.mutateAsync({
        sessionId: previous?.sessionId, messageId: previous?.messageId,
        ...(options?.historySync ? { conversationId: id, label: label?.slice(0, 240) } : {}),
        ...(options?.guideVersion ? { surface: "web" } : {}), ...input,
      });
      if (reply.conversation) {
        const stored = reply.conversation;
        revision.current = stored.revision;
        conversation.current = stored.id;
        last.current = stored.entries.at(-1)?.turn;
        setEntries(stored.entries);
        setHistory(items => putHistory(items, stored));
        if (reply.superseded) {
          setFailure("تم تحديث المحادثة من جهاز آخر. راجع آخر رد ثم أعد إرسال رسالتك.");
          return;
        }
      }
      if ("text" in input) setText("");
      if (reply.messageId === previous?.messageId) {
        setFailure("أكّد الملخص أو اختر تعديله أو إلغاءه.");
        return;
      }
      if (!reply.conversation) {
        last.current = reply;
        const nextEntries = [...entries, ...(label ? [{ text: label }] : []), { text: reply.text, turn: reply }];
        conversation.current = id;
        setEntries(nextEntries);
        setHistory(items => saveConversation(items, id, nextEntries));
      }
      if (reply.refresh || reply.userChanged) {
        refreshRequesterData();
      }
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      operation.current = false;
      setPending(undefined);
    }
  }

  function stopPlayback() {
    playback.stop();
  }

  function play(reply: RexTurn) {
    setFailure("");
    return playback.play(reply, config.data?.audioStream === 2 ? undefined
      : () => speech.mutateAsync({ sessionId: reply.sessionId, messageId: reply.messageId }));
  }
  useEffect(() => {
    if (!visible) return;
    return () => {
      playback.close();
      transcriptRequest.current?.abort();
      recording.reset();
    };
  }, [visible]);

  function switchConversation(item?: Conversation<RexTurn>, stayInHistory = false) {
    if (operation.current) return;
    transcriptRequest.current?.abort();
    stopPlayback();
    conversation.current = item?.id;
    revision.current = item?.revision;
    last.current = item?.entries.at(-1)?.turn;
    setEntries(item?.entries ?? []);
    setShowHistory(stayInHistory);
    setText("");
    setFailure("");
  }

  async function loadMoreHistory() {
    if (loadingMoreRef.current || !config.data?.historySync) return;
    const synced = historyRef.current
      .filter(item => item.revision !== undefined)
      .sort((a, b) => a.updatedAt - b.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const oldest = synced[0];
    if (!oldest) { setHasMoreHistory(false); return; }
    loadingMoreRef.current = true;
    setLoadingMoreHistory(true);
    try {
      const page = await fetchHistoryPage({ beforeUpdatedAt: oldest.updatedAt, beforeId: oldest.id, limit: 20 });
      loadedExtraPages.current = true;
      setHistory(items => page.items.reduce((acc, item) => putHistory(acc, item), items));
      setHasMoreHistory(page.hasMore);
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMoreHistory(false);
    }
  }

  async function deleteConversation(id: string) {
    historyOperation.current++;
    try {
      if (config.data?.historySync) {
        const legacy = legacyHistory(historyRef.current.filter(item => item.id === id));
        if (legacy.length) await importHistory(legacy);
        await removeStoredHistory(id);
      }
      if (conversation.current === id) switchConversation(undefined, true);
      setHistory(items => items.filter(item => item.id !== id));
    } catch (error) { setFailure((error as Error).message); }
  }

  async function renameStoredConversation(id: string, title: string) {
    historyOperation.current++;
    try {
      if (config.data?.historySync) {
        const legacy = legacyHistory(historyRef.current.filter(item => item.id === id));
        if (legacy.length) await importHistory(legacy);
        const current = await renameStoredHistory({ id, title });
        setHistory(items => putHistory(items, current));
      } else setHistory(items => renameConversation(items, id, title));
    } catch (error) { setFailure((error as Error).message); }
  }

  async function attach(file: File) {
    const current = last.current;
    const info = current?.attachment;
    if (!current || !info) return;
    if (file.size > info.maxBytes) { setFailure("يتجاوز المرفق الحجم المسموح."); return; }
    setAttaching(true);
    try {
      const data = await readBase64(file);
      if (last.current?.messageId === current.messageId) await send({
        attachment: { name: file.name, mimeType: file.type, data },
      }, file.name);
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      setAttaching(false);
    }
  }

  const reply = last.current;
  const busy = Boolean(pending) || transcribing || attaching || recording.stage !== "idle";
  return {
    entries, history, activeConversation: conversation.current, text, setText, showHistory, setShowHistory,
    pending, failure, setFailure, reply, busy, transcribing, attaching, voice: config.data?.voice,
    recording, speaker, audioElement: playback.element, send, play, stopPlayback, attach,
    switchConversation, deleteConversation, renameStoredConversation,
    hasMoreHistory, loadingMoreHistory, loadMoreHistory,
  };
}
