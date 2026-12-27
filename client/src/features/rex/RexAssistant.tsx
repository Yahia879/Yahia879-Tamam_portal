import { useEffect, useRef, useState } from "react";
import { ArrowRight, Bot, CalendarDays, ClipboardList, Clock3, History, Mic, Plus, Send, Sparkles, Square, X } from "lucide-react";
import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import type { RexTarget, RexTurn } from "../../../../server/modules/rex/rex.contract";
import { useRexRecording, readBase64 } from "./useRexRecording";
import { RexMapPrompt } from "./RexMapPrompt";
import { readRexTranscript } from "./rexAudioApi";
import { useRexPlayback } from "./useRexPlayback";
import { RexHistory } from "./RexHistory";
import { knownHistory, legacyHistory, loadHistory, mergeHistory, putHistory, renameConversation, replyProgress, saveConversation, type Conversation, type Entry } from "./historyModel";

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
  return requesterScreen ? <RequesterAccountRex animateLaunch={path === "/requester" || path === "/requester/dashboard"} /> : null;
}

function RequesterAccountRex({ animateLaunch }: { animateLaunch: boolean }) {
  const { user } = useAuth();
  if (user?.role !== "service_requester" || user.status !== "active") return null;
  return <RexAssistant key={user.id} userId={user.id} animateLaunch={animateLaunch} />;
}

type Input = { text: string } | { choice: string } | { confirmation: string } | { cancel: true }
  | { attachment: { name: string; mimeType: string; data: string } }
  | { edit: true } | { back: true } | { location: string };

const shortcuts = [
  { label: "أنشئ لي طلب خدمة", icon: ClipboardList },
  { label: "أضف مسجد", icon: Plus },
  { label: "طلباتي", icon: Clock3 },
  { label: "مواسم", icon: CalendarDays },
];

function RexAssistant({ userId, animateLaunch }: { userId: number; animateLaunch: boolean }) {
  const [open, setOpen] = useState(false);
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
  const config = trpc.rex.config.useQuery(undefined, { enabled: open, staleTime: 60_000, retry: false });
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
    if (!open || !config.data?.historySync) return;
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
  }, [open, config.data?.historySync, showHistory, fetchHistory, importHistory]);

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
    const viewport = log.current;
    const message = latestReply.current;
    if (!open || !viewport) return;
    if (pending) { viewport.scrollTop = viewport.scrollHeight; return; }
    if (!message) return;
    const start = viewport.scrollTop + message.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    viewport.scrollTop = viewport.scrollHeight - start > viewport.clientHeight ? start : viewport.scrollHeight;
  }, [open, entries, showHistory, pending]);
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
  function changeOpen(value: boolean) {
    if (!value) {
      playback.close();
      transcriptRequest.current?.abort();
      recording.reset();
    }
    setOpen(value);
  }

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
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] end-5 z-40 h-12 gap-2 rounded-full bg-emerald-900 px-5 text-white shadow-lg hover:bg-emerald-800 print:hidden" aria-label="افتح الوكيل سِراج">
          {animateLaunch && !open && <span aria-hidden="true" className="pointer-events-none absolute -inset-0.5 rounded-full border-2 border-emerald-500 motion-safe:animate-ping motion-reduce:hidden" />}
          <Bot aria-hidden="true" /> الوكيل سِراج
        </Button>
      </DialogTrigger>
      <DialogContent dir="rtl" showCloseButton={false} className="flex max-h-[min(92dvh,48rem)] w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-3 overflow-hidden p-4 sm:p-6">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <DialogTitle className="flex items-center gap-2"><Bot size={22} /> الوكيل سِراج</DialogTitle>
          <div className="flex items-center gap-1">
            <Button type="button" aria-label={showHistory ? "العودة للمحادثة" : "سجل المحادثات"} aria-expanded={showHistory} size="icon-sm" variant="ghost" disabled={busy} onClick={() => setShowHistory(value => !value)}>{showHistory ? <ArrowRight /> : <History />}</Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => switchConversation()}><Plus /> محادثة جديدة</Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label="إغلاق" onClick={() => changeOpen(false)}><X /></Button>
          </div>
        </header>
        <DialogDescription className="sr-only">محادثة الوكيل سِراج لخدمات المساجد وبرامج جمعية منارة.</DialogDescription>
        {showHistory ? <RexHistory history={history} active={conversation.current}
          onOpen={switchConversation} onNew={() => switchConversation()} onDelete={deleteConversation}
          onRename={(id, title) => void renameStoredConversation(id, title)} />
          : <div ref={log} role="log" aria-label="محادثة الوكيل سِراج" className="min-h-28 flex-1 overflow-y-auto overscroll-contain pe-1">
          <div dir="ltr" className="flex flex-col gap-3">
          {!entries.length && !pending && (
            <div dir="rtl" className="grid min-h-[min(48dvh,24rem)] place-content-center gap-5 px-1 py-5 text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-emerald-900 text-white shadow-sm"><Bot className="size-7" /></div>
              <p className="text-xl font-bold">أنا الوكيل سِراج، كيف أقدر أساعدك؟</p>
              <div className="grid grid-cols-2 gap-2.5">
                {shortcuts.map(({ label, icon: Icon }) => <button key={label} type="button" disabled={busy}
                  className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-xl border bg-background px-3 py-2 text-sm font-semibold shadow-sm transition hover:border-emerald-600 hover:bg-emerald-50 dark:hover:bg-muted"
                  onClick={() => void send({ text: label }, label)}><Icon className="size-5 text-emerald-700 dark:text-emerald-300" />{label}</button>)}
              </div>
            </div>
          )}
          {entries.map((entry, index) => (
            <div key={entry.turn?.messageId ?? index} ref={entry.turn && entry.turn === reply ? latestReply : undefined} dir="rtl"
              className={`max-w-[95%] rounded-xl p-3 text-sm ${entry.turn || entry.role === "assistant" ? "self-start bg-muted" : "self-end bg-emerald-900 text-white"} ${entry.turn === reply && reply ? "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1" : ""}`}>
              <MessageText text={entry.turn === reply && reply?.promptText ? reply.promptText : entry.text} />
              {entry.turn && config.data?.voice && (
                <Button size="icon-sm" variant="ghost" className="mt-1 rounded-full"
                  aria-label={speaker === entry.turn.messageId ? "إيقاف الرد الصوتي" : "تشغيل الرد الصوتي"}
                  disabled={recording.stage !== "idle" || transcribing}
                  onClick={() => speaker === entry.turn!.messageId ? stopPlayback() : void play(entry.turn!)}>
                  {speaker === entry.turn.messageId ? <Square size={17} /> : <Mic size={17} />}
                </Button>
              )}
            </div>
          ))}
          {reply?.map && <RexMapPrompt key={reply.messageId} map={reply.map} busy={busy}
            onSelect={location => void send({ location }, "حددت الموقع على الخريطة")} />}
          {reply && (
          <div dir="rtl" className="flex flex-wrap gap-2">
            {reply.choices?.map(choice => <Button key={choice.id} size="sm" variant="outline" disabled={busy}
              className="h-auto min-h-8 max-w-full whitespace-normal break-words" onClick={() => void send({ choice: choice.id }, choice.label)}>{choice.id.startsWith("option-") ? `${Number(choice.id.slice(7)) + 1}. ${choice.label}` : choice.label}</Button>)}
            {reply.attachment && <Button size="sm" variant="outline" disabled={busy} onClick={() => inputFile.current?.click()}>إرفاق ملف</Button>}
            {reply.confirmation && <>
              <Button size="sm" disabled={busy} onClick={() => void send({ confirmation: reply.confirmation! }, "تأكيد التنفيذ")}>{reply.canGoBack ? "تأكيد الإرسال" : "تأكيد التنفيذ"}</Button>
              {reply.canGoBack && <Button size="sm" variant="outline" disabled={busy} onClick={() => void send({ edit: true }, "تعديل البيانات")}>تعديل البيانات</Button>}
            </>}
            {reply.canGoBack && !reply.confirmation && <Button size="sm" variant="outline" disabled={busy} onClick={() => void send({ back: true }, "تعديل إجابة سابقة")}><ArrowRight /> تعديل إجابة سابقة</Button>}
            {reply.drafting && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send({ cancel: true }, "إلغاء المسودة")}>إلغاء المسودة</Button>}
            {reply.target && targetPath(reply.target) && <Button size="sm" variant="outline" disabled={busy} onClick={() => { changeOpen(false); navigate(targetPath(reply.target!)!); }}>{reply.target.name === "newMosque" ? "إضافة مسجد" : "فتح الصفحة"}</Button>}
          </div>
          )}
          {pending?.label && <div dir="rtl" className="max-w-[95%] self-end rounded-xl bg-emerald-900 p-3 text-sm text-white"><MessageText text={pending.label} /></div>}
          {(pending || transcribing || attaching) && <SirajActivity text={pending?.status ?? (transcribing ? "الوكيل سِراج يفرّغ التسجيل…" : "الوكيل سِراج يجهّز المرفق…")} />}
          </div>
        </div>}
        {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
        <input ref={inputFile} hidden type="file" accept={reply?.attachment?.accept} onChange={event => {
          const file = event.target.files?.[0];
          event.currentTarget.value = "";
          if (file) void attach(file);
        }} />
        {!showHistory && <form className="flex items-end gap-2 border-t pt-3" onSubmit={event => { event.preventDefault(); if (!busy && text.trim()) void send({ text: text.trim() }, text.trim()); }}>
          <textarea className="min-h-10 min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-base" rows={2} maxLength={900} aria-label="رسالتك إلى الوكيل سِراج" placeholder="اكتب رسالتك" value={text} onChange={event => setText(event.target.value)} onKeyDown={event => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!busy && text.trim()) void send({ text: text.trim() }, text.trim());
          }} />
          {config.data?.voice && recording.supported && (
            <Button type="button" size="icon" variant={recording.stage === "recording" ? "destructive" : "outline"} disabled={Boolean(pending) || transcribing || attaching || recording.stage === "starting"} aria-label={recording.stage === "recording" ? "إنهاء التسجيل" : "تسجيل رسالة صوتية"} onClick={() => { stopPlayback(); setFailure(""); void recording.toggle(); }}>
              {recording.stage === "recording" ? <Square /> : <Mic />}
            </Button>
          )}
          <Button type="submit" size="icon" disabled={busy || !text.trim()} aria-label="إرسال الرسالة"><Send /></Button>
        </form>}
        <audio ref={playback.element} />
      </DialogContent>
    </Dialog>
  );
}

function SirajActivity({ text }: { text: string }) {
  return <div dir="rtl" role="status" className="flex items-center gap-2.5 self-start rounded-xl border bg-muted/50 px-3 py-2 text-sm motion-safe:animate-in motion-safe:fade-in-0">
    <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-emerald-950 text-amber-200"><Sparkles size={16} /></span>
    <span>{text}</span>
    <span dir="ltr" aria-hidden="true" className="flex items-end gap-0.5 text-emerald-600 dark:text-emerald-300">
      {[0, 120, 240].map((delay, index) => <span key={delay} style={{ animationDelay: `${delay}ms`, height: `${5 + 2 * index}px` }} className="w-0.5 rounded-full bg-current motion-safe:animate-pulse" />)}
    </span>
  </div>;
}

function MessageText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > 320 || text.split("\n").length > 6;
  return (
    <>
      <p className={`whitespace-pre-wrap break-words ${long && !expanded ? "line-clamp-5" : ""}`}>{text}</p>
      {long && <button type="button" className="mt-1 text-xs font-semibold underline underline-offset-2"
        aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? "عرض أقل" : "عرض المزيد"}</button>}
    </>
  );
}
