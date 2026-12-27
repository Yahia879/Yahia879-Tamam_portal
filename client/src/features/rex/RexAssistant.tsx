import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import type { RexTarget, RexTurn } from "../../../../server/modules/rex/rex.contract";
import { useRexRecording, readBase64 } from "./useRexRecording";
import { RexMapPrompt } from "./RexMapPrompt";
import { readRexTranscript } from "./rexAudioApi";
import { useRexPlayback } from "./useRexPlayback";
import { RexHistory } from "./RexHistory";
import { SirajIcon } from "./SirajIcon";
import { knownHistory, legacyHistory, loadHistory, mergeHistory, putHistory, renameConversation, replyProgress, saveConversation, type Conversation, type Entry } from "./historyModel";
import "./siraj.css";

const destinations = {
  dashboard: "/requester/dashboard", requests: "/my-requests", mosques: "/my-mosques",
  newMosque: "/requester/mosques/new", evaluations: "/requester/evaluations",
  notifications: "/notifications", profile: "/profile", support: "/support",
  mawasim: "/requester/mawasim",
};

function targetPath(target: RexTarget) {
  switch (target.name) {
    case "requestDetails": return `/requester/requests/${target.id}`;
    case "requestEvaluation": return `/requester/requests/${target.id}/evaluation`;
    case "mosqueDetails": return `/requester/mosques/${target.id}`;
    case "newRequest": {
      const params = new URLSearchParams();
      if (target.program) params.set("service", target.program);
      if (target.mosqueId) params.set("mosqueId", String(target.mosqueId));
      return "/request-form-dynamic" + (params.size ? `?${params}` : "");
    }
    default: return target.name === "shipments" ? undefined : destinations[target.name];
  }
}

export function RequesterRex() {
  const [location] = useLocation();
  const path = location.replace(/\/+$/, "");
  const requesterScreen = /^\/(?:requester(?:\/|$)|my-(?:requests|mosques)$|request-form-dynamic$|service-request$|track$|evaluation$|mosques\/(?:new|\d+(?:\/edit)?)$|requests\/\d+(?:\/|$)|mawasim\/requests\/\d+\/\d+(?:\/|$)|profile$|notifications$|support$)/.test(path);
  const [visited, setVisited] = useState(requesterScreen);
  useEffect(() => {
    if (requesterScreen) setVisited(true);
  }, [requesterScreen]);
  if (!requesterScreen && !visited) return null;
  return <RequesterAccountRex available={requesterScreen} animateLaunch={path === "/requester" || path === "/requester/dashboard"} />;
}

function RequesterAccountRex({ available, animateLaunch }: { available: boolean; animateLaunch: boolean }) {
  const { user } = useAuth();
  if (user?.role !== "service_requester" || user.status !== "active") return null;
  return <RexAssistant key={user.id} userId={user.id} available={available} animateLaunch={animateLaunch} />;
}

type Input = { text: string } | { choice: string } | { confirmation: string } | { cancel: true }
  | { attachment: { name: string; mimeType: string; data: string } }
  | { edit: true } | { back: true } | { location: string };

const shortcuts = [
  { label: "أنشئ لي طلب خدمة", icon: "clipboard" },
  { label: "أضف مسجد", icon: "addCircle" },
  { label: "طلباتي", icon: "time" },
  { label: "مواسم", icon: "calendar" },
] as const;

function RexAssistant({ userId, available, animateLaunch }: { userId: number; available: boolean; animateLaunch: boolean }) {
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const visible = open && available;
  const launcher = useRef<HTMLButtonElement>(null);
  const panelTitle = useRef<HTMLHeadingElement>(null);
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
  const [showHistory, setShowHistory] = useState(false);
  const [pending, setPending] = useState<{ label?: string; status: string }>();
  const conversation = useRef<string | undefined>(undefined);
  const [failure, setFailure] = useState("");
  const last = useRef<RexTurn | undefined>(undefined);
  const operation = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const latestReply = useRef<HTMLDivElement>(null);
  const transcriptRequest = useRef<AbortController | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const inputFile = useRef<HTMLInputElement>(null);
  const [attaching, setAttaching] = useState(false);
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const config = trpc.rex.config.useQuery(undefined, { enabled: visible, staleTime: 60_000, retry: false });
  const turn = trpc.rex.turn.useMutation();
  const transcribe = trpc.rex.transcribe.useMutation();
  const speech = trpc.rex.speech.useMutation();
  const { mutateAsync: fetchHistory } = trpc.rex.history.useMutation();
  const { mutateAsync: importHistory } = trpc.rex.importHistory.useMutation();
  const { mutateAsync: renameStoredHistory } = trpc.rex.renameHistory.useMutation();
  const { mutateAsync: removeStoredHistory } = trpc.rex.deleteHistory.useMutation();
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
    try { localStorage.setItem(storageKey, JSON.stringify(history)); } catch { /* The current session stays usable. */ }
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
        if (!closed && generation === historyOperation.current) setHistory(items => mergeHistory(items, before, result));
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

  useLayoutEffect(() => {
    const viewport = log.current;
    const message = latestReply.current;
    if (!viewport) return;
    if (pending) { viewport.scrollTop = viewport.scrollHeight; return; }
    if (!message) return;
    const start = viewport.scrollTop + message.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    viewport.scrollTop = viewport.scrollHeight - start > viewport.clientHeight ? start : viewport.scrollHeight;
  }, [entries, showHistory, pending]);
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
        void Promise.all([utils.auth.me.invalidate(), utils.requests.invalidate(), utils.mosques.invalidate(),
          utils.notifications.invalidate(), utils.mawasim.invalidate(), utils.sedanaExecution.invalidate(),
          utils.sedanaInquiries.invalidate(), utils.supportTickets.invalidate()]);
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
  function openPanel() {
    setOpen(true);
    requestAnimationFrame(() => panelTitle.current?.focus({ preventScroll: true }));
  }

  function closePanel() {
    setOpen(false);
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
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
  return (
    <>
      <button ref={launcher} hidden={!available} inert={visible} data-panel-open={visible} dir="rtl" type="button" className="siraj-launch"
        aria-label="افتح الوكيل سِراج" aria-controls="siraj-panel" aria-expanded={visible}
        data-pulse={animateLaunch && !visible} onClick={openPanel}>
        <span className="siraj-launch-mark"><SirajIcon name="chat" /></span>
        الوكيل سِراج
      </button>

      <aside id="siraj-panel" dir="rtl" className="siraj-panel" data-open={visible} data-wide={wide}
        aria-labelledby="siraj-heading" aria-hidden={!visible} inert={!visible}
        onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented) return;
          event.stopPropagation();
          closePanel();
        }}>
        <header className="siraj-header">
          <div className="siraj-identity">
            <span className="siraj-mark"><SirajIcon name="chat" /></span>
            <div>
              <h2 id="siraj-heading" tabIndex={-1} ref={panelTitle}>الوكيل سِراج</h2>
              <p>جمعية منارة</p>
            </div>
          </div>
          <div className="siraj-toolbar">
            <button type="button" className="siraj-icon-button" aria-label={showHistory ? "العودة للمحادثة" : "سجل المحادثات"}
              title={showHistory ? "العودة للمحادثة" : "سجل المحادثات"} aria-pressed={showHistory} disabled={busy}
              onClick={() => setShowHistory(value => !value)}><SirajIcon name={showHistory ? "back" : "time"} /></button>
            <button type="button" className="siraj-new-chat" aria-label="محادثة جديدة" title="محادثة جديدة"
              disabled={busy} onClick={() => switchConversation()}>
              <SirajIcon name="add" /><span>محادثة جديدة</span>
            </button>
            <button type="button" className="siraj-icon-button" aria-label={wide ? "تصغير اللوحة" : "تكبير اللوحة"}
              title={wide ? "تصغير اللوحة" : "تكبير اللوحة"} aria-pressed={wide}
              onClick={() => setWide(value => !value)}><SirajIcon name={wide ? "contract" : "expand"} /></button>
            <button type="button" className="siraj-icon-button" aria-label="إغلاق الوكيل سِراج" title="إغلاق"
              onClick={closePanel}><SirajIcon name="close" /></button>
          </div>
        </header>

        {showHistory ? (
          <RexHistory history={history} active={conversation.current} onOpen={switchConversation}
            onNew={() => switchConversation()} onDelete={deleteConversation}
            onRename={(id, title) => void renameStoredConversation(id, title)} />
        ) : (
          <div ref={log} className="siraj-feed siraj-scroll" role="log" aria-label="محادثة الوكيل سِراج">
            <div className="siraj-conversation">
              {!entries.length && !pending && (
                <div className="siraj-welcome">
                  <div className="siraj-welcome-emblem">
                    <span className="siraj-mark"><SirajIcon name="sparkle" /></span>
                  </div>
                  <h3>أنا الوكيل سِراج،<br />كيف أقدر أساعدك؟</h3>
                  <div className="siraj-shortcuts">
                    {shortcuts.map(({ label, icon }) => (
                      <button type="button" key={label} disabled={busy} onClick={() => void send({ text: label }, label)}>
                        <span className="siraj-shortcut-icon"><SirajIcon name={icon} /></span>
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {entries.map((entry, index) => {
                const assistant = Boolean(entry.turn || entry.role === "assistant");
                const isLatest = Boolean(entry.turn && entry.turn === reply);
                const spoken = entry.turn && speaker === entry.turn.messageId;
                return (
                  <div key={entry.turn?.messageId ?? index} ref={isLatest ? latestReply : undefined} className="siraj-message"
                    data-speaker={assistant ? "assistant" : "user"} data-latest={isLatest}>
                    {assistant && <span className="siraj-mark siraj-message-mark"><SirajIcon name="chat" /></span>}
                    <div className="siraj-bubble">
                      <p>{isLatest && reply?.promptText ? reply.promptText : entry.text}</p>
                      {entry.turn && config.data?.voice && (
                        <button type="button" className="siraj-icon-button siraj-replay"
                          aria-label={spoken ? "إيقاف الرد الصوتي" : "تشغيل الرد الصوتي"}
                          title={spoken ? "إيقاف الرد الصوتي" : "تشغيل الرد الصوتي"}
                          disabled={recording.stage !== "idle" || transcribing}
                          onClick={() => spoken ? stopPlayback() : void play(entry.turn!)}>
                          <SirajIcon name={spoken ? "stop" : "mic"} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {reply?.map && <RexMapPrompt key={reply.messageId} map={reply.map} busy={busy}
                onSelect={location => void send({ location }, "حددت الموقع على الخريطة")} />}

              {reply && (
                <div className="siraj-choices">
                  {reply.choices?.map(choice => (
                    <Button key={choice.id} variant="outline" className="siraj-outline" disabled={busy}
                      onClick={() => void send({ choice: choice.id }, choice.label)}>
                      {choice.id.startsWith("option-") ? Number(choice.id.slice(7)) + 1 + ". " + choice.label : choice.label}
                    </Button>
                  ))}
                  {reply.attachment && <Button variant="outline" className="siraj-outline" disabled={busy} onClick={() => inputFile.current?.click()}><SirajIcon name="attach" />إرفاق ملف</Button>}
                  {reply.confirmation && <>
                    <Button className="siraj-primary" disabled={busy} onClick={() => void send({ confirmation: reply.confirmation! }, "تأكيد التنفيذ")}>{reply.canGoBack ? "تأكيد الإرسال" : "تأكيد التنفيذ"}</Button>
                    {reply.canGoBack && <Button variant="outline" className="siraj-outline" disabled={busy} onClick={() => void send({ edit: true }, "تعديل البيانات")}>تعديل البيانات</Button>}
                  </>}
                  {reply.canGoBack && !reply.confirmation && <Button variant="outline" className="siraj-outline" disabled={busy} onClick={() => void send({ back: true }, "تعديل إجابة سابقة")}><SirajIcon name="back" />تعديل إجابة سابقة</Button>}
                  {reply.drafting && <Button variant="ghost" disabled={busy} onClick={() => void send({ cancel: true }, "إلغاء المسودة")}>إلغاء المسودة</Button>}
                  {reply.target && targetPath(reply.target) && <Button variant="outline" className="siraj-outline" disabled={busy} onClick={() => navigate(targetPath(reply.target!)!)}>
                    <SirajIcon name="open" />{reply.target.name === "newMosque" ? "إضافة مسجد" : "فتح الصفحة"}
                  </Button>}
                </div>
              )}

              {pending?.label && <div className="siraj-message" data-speaker="user"><div className="siraj-bubble"><p>{pending.label}</p></div></div>}
              {(pending || transcribing || attaching) && <SirajActivity text={pending?.status ?? (transcribing ? "الوكيل سِراج يفرّغ التسجيل…" : "الوكيل سِراج يجهّز المرفق…")} />}
            </div>
          </div>
        )}

        {failure && <p role="alert" className="siraj-error">{failure}</p>}
        <input ref={inputFile} hidden type="file" accept={reply?.attachment?.accept} onChange={event => {
          const file = event.target.files?.[0];
          event.currentTarget.value = "";
          if (file) void attach(file);
        }} />
        {!showHistory && (
          <form className="siraj-footer" onSubmit={event => {
            event.preventDefault();
            if (!busy && text.trim()) void send({ text: text.trim() }, text.trim());
          }}>
            <div className="siraj-composer">
              <textarea rows={1} maxLength={900} aria-label="رسالتك إلى الوكيل سِراج" placeholder="اكتب رسالتك"
                value={text} onChange={event => setText(event.target.value)} onKeyDown={event => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  if (!busy && text.trim()) void send({ text: text.trim() }, text.trim());
                }} />
              {config.data?.voice && recording.supported && (
                <button type="button" className="siraj-icon-button siraj-record"
                  data-recording={recording.stage === "recording"}
                  disabled={Boolean(pending) || transcribing || attaching || recording.stage === "starting"}
                  aria-label={recording.stage === "recording" ? "إنهاء التسجيل" : "تسجيل رسالة صوتية"}
                  title={recording.stage === "recording" ? "إنهاء التسجيل" : "تسجيل رسالة صوتية"}
                  onClick={() => { stopPlayback(); setFailure(""); void recording.toggle(); }}>
                  <SirajIcon name={recording.stage === "recording" ? "stop" : "mic"} />
                </button>
              )}
              <button type="submit" className="siraj-icon-button siraj-primary siraj-send" disabled={busy || !text.trim()}
                aria-label="إرسال الرسالة" title="إرسال الرسالة"><SirajIcon name="send" /></button>
            </div>
          </form>
        )}
        <audio ref={playback.element} />
      </aside>
    </>
  );
}

function SirajActivity({ text }: { text: string }) {
  return (
    <div role="status" className="siraj-activity">
      <span className="siraj-mark"><SirajIcon name="sparkle" /></span>
      <span>{text}</span>
      <span aria-hidden="true" className="siraj-activity-bars"><i /><i /><i /></span>
    </div>
  );
}
