import { useEffect, useRef, useState } from "react";
import { ArrowRight, Bot, CalendarDays, ClipboardList, Clock3, History, Mic, Plus, Send, Sparkles, Square, X } from "lucide-react";
import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import type { RexTarget, RexTurn, RexValue } from "../../../../server/modules/rex/rex.contract";
import { useRexRecording, readBase64 } from "./useRexRecording";
import { RexRequestForm } from "./RexRequestForm";
import { RexHistory } from "./RexHistory";
import { loadHistory, renameConversation, replyProgress, saveConversation, type Conversation, type Entry } from "./historyModel";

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
  const requesterScreen = /^\/(?:requester(?:\/|$)|my-(?:requests|mosques)$|request-form-dynamic$|mosques\/\d+$|requests\/\d+(?:\/|$)|mawasim\/requests\/\d+\/\d+$|profile$|notifications$|support$)/.test(path);
  return requesterScreen ? <RequesterAccountRex animateLaunch={path === "/requester" || path === "/requester/dashboard"} /> : null;
}

function RequesterAccountRex({ animateLaunch }: { animateLaunch: boolean }) {
  const { user } = useAuth();
  if (user?.role !== "service_requester" || user.status !== "active") return null;
  return <RexAssistant key={user.id} userId={user.id} animateLaunch={animateLaunch} />;
}

type Values = Record<string, RexValue>;
type Input = { text: string } | { choice: string } | { confirmation: string } | { cancel: true }
  | { attachment: { name: string; mimeType: string; data: string; fieldKey?: string }; answers?: Values }
  | { edit: true } | { answers: Values } | { back: true; answers?: Values };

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
  const [showHistory, setShowHistory] = useState(false);
  const [pending, setPending] = useState<{ label?: string; status: string }>();
  const conversation = useRef<string | undefined>(undefined);
  const [failure, setFailure] = useState("");
  const last = useRef<RexTurn | undefined>(undefined);
  const operation = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const latestReply = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLAudioElement>(null);
  const playbackUrl = useRef("");
  const playbackMessage = useRef("");
  const speechGeneration = useRef(0);
  const dialogGeneration = useRef(0);
  const inputFile = useRef<HTMLInputElement>(null);
  const [speaker, setSpeaker] = useState("");
  const [attaching, setAttaching] = useState(false);
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const config = trpc.rex.config.useQuery(undefined, { enabled: open, staleTime: 60_000, retry: false });
  const turn = trpc.rex.turn.useMutation();
  const transcribe = trpc.rex.transcribe.useMutation();
  const speech = trpc.rex.speech.useMutation();
  const recording = useRexRecording(audio => {
    const generation = dialogGeneration.current;
    void transcribe.mutateAsync(audio).then(({ text: transcript }) => {
      if (dialogGeneration.current !== generation) return;
      setText(transcript);
    }).catch(error => { if (dialogGeneration.current === generation) setFailure(error.message); });
  }, setFailure);

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(history)); } catch { /* The current session stays usable. */ }
  }, [history, storageKey]);

  useEffect(() => {
    const viewport = log.current;
    const message = latestReply.current;
    if (!open || !viewport) return;
    if (pending) { viewport.scrollTop = viewport.scrollHeight; return; }
    if (!message) return;
    const start = viewport.scrollTop + message.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    viewport.scrollTop = viewport.scrollHeight - start > viewport.clientHeight ? start : viewport.scrollHeight;
  }, [open, entries, showHistory, pending]);
  useEffect(() => () => { if (playbackUrl.current) URL.revokeObjectURL(playbackUrl.current); }, []);

  async function send(input: Input, label?: string) {
    if (operation.current) return;
    operation.current = true;
    stopPlayback();
    setPending({ label, status: replyProgress(input, Boolean(last.current?.drafting)) });
    setFailure("");
    try {
      const previous = last.current;
      const options = config.data ?? (await config.refetch()).data;
      const reply = await turn.mutateAsync({
        sessionId: previous?.sessionId, messageId: previous?.messageId,
        ...(options?.formVersion ? { formVersion: options.formVersion } : {}),
        ...(options?.mosqueFormVersion ? { mosqueFormVersion: options.mosqueFormVersion } : {}),
        ...(options?.guideVersion ? { surface: "web" } : {}), ...input,
      });
      if ("text" in input) setText("");
      if (reply.messageId === previous?.messageId) {
        setFailure("أكّد الملخص أو اختر تعديله أو إلغاءه.");
        return;
      }
      last.current = reply;
      const nextEntries = [...entries, ...(label ? [{ text: label }] : []), { text: reply.text, turn: reply }];
      const id = conversation.current ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      conversation.current = id;
      setEntries(nextEntries);
      setHistory(items => saveConversation(items, id, nextEntries));
      if (reply.refresh) {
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
    speechGeneration.current++;
    player.current?.pause();
    setSpeaker("");
  }

  async function play(reply: RexTurn) {
    const audio = player.current;
    if (!audio) return;
    const generation = ++speechGeneration.current;
    audio.pause();
    setFailure("");
    setSpeaker(reply.messageId);
    try {
      if (playbackMessage.current !== reply.messageId) {
        const { audio: base64, mimeType } = await speech.mutateAsync({ sessionId: reply.sessionId, messageId: reply.messageId });
        if (speechGeneration.current !== generation || player.current !== audio) return;
        const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
        const previousUrl = playbackUrl.current;
        playbackUrl.current = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
        playbackMessage.current = reply.messageId;
        audio.src = playbackUrl.current;
        if (previousUrl) URL.revokeObjectURL(previousUrl);
      }
      audio.currentTime = 0;
      audio.playbackRate = 1.15;
      audio.preservesPitch = true;
      await audio.play();
    } catch (error) {
      if (speechGeneration.current === generation) {
        setFailure((error as Error).message || "تعذّر تشغيل صوت الوكيل سِراج.");
        setSpeaker("");
      }
    }
  }

  function changeOpen(value: boolean) {
    if (!value) {
      dialogGeneration.current++;
      stopPlayback();
      player.current?.removeAttribute("src");
      if (playbackUrl.current) URL.revokeObjectURL(playbackUrl.current);
      playbackUrl.current = "";
      playbackMessage.current = "";
      recording.reset();
    }
    setOpen(value);
  }

  function switchConversation(item?: Conversation<RexTurn>, stayInHistory = false) {
    if (operation.current) return;
    dialogGeneration.current++;
    stopPlayback();
    conversation.current = item?.id;
    last.current = item?.entries.at(-1)?.turn;
    setEntries(item?.entries ?? []);
    setShowHistory(stayInHistory);
    setText("");
    setFailure("");
  }

  function deleteConversation(id: string) {
    if (conversation.current === id) switchConversation(undefined, true);
    setHistory(items => items.filter(item => item.id !== id));
  }

  async function attach(file: File, fieldKey?: string, answers?: Values) {
    const current = last.current;
    const info = fieldKey ? current?.form?.attachment : current?.attachment;
    if (!current || !info) return;
    if (file.size > info.maxBytes) { setFailure("يتجاوز المرفق الحجم المسموح."); return; }
    setAttaching(true);
    try {
      const data = await readBase64(file);
      if (last.current?.messageId === current.messageId) await send({
        attachment: { name: file.name, mimeType: file.type, data, ...(fieldKey ? { fieldKey } : {}) },
        ...(answers ? { answers } : {}),
      }, file.name);
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      setAttaching(false);
    }
  }

  const reply = last.current;
  const busy = Boolean(pending) || transcribe.isPending || attaching || recording.stage !== "idle";
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button className="fixed bottom-5 end-5 z-40 h-12 gap-2 rounded-full bg-emerald-900 px-5 text-white shadow-lg hover:bg-emerald-800 print:hidden" aria-label="افتح الوكيل سِراج">
          {animateLaunch && !open && <span aria-hidden="true" className="pointer-events-none absolute -inset-0.5 rounded-full border-2 border-emerald-500 motion-safe:animate-ping motion-reduce:hidden" />}
          <Bot aria-hidden="true" /> الوكيل سِراج
        </Button>
      </DialogTrigger>
      <DialogContent dir="rtl" showCloseButton={false} className="flex max-h-[min(90dvh,44rem)] w-[calc(100%-1.5rem)] max-w-xl flex-col gap-3 overflow-hidden p-4 sm:p-6">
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
          onRename={(id, title) => setHistory(items => renameConversation(items, id, title))} />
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
              className={`max-w-[95%] rounded-xl p-3 text-sm ${entry.turn ? "self-start bg-muted" : "self-end bg-emerald-900 text-white"} ${entry.turn === reply && reply ? "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1" : ""}`}>
              <MessageText text={entry.turn === reply && reply?.promptText ? reply.promptText : entry.text} />
              {entry.turn && config.data?.voice && (
                <Button size="icon-sm" variant="ghost" className="mt-1 rounded-full"
                  aria-label={speaker === entry.turn.messageId ? "إيقاف الرد الصوتي" : "تشغيل الرد الصوتي"}
                  disabled={recording.stage !== "idle" || transcribe.isPending}
                  onClick={() => speaker === entry.turn!.messageId ? stopPlayback() : void play(entry.turn!)}>
                  {speaker === entry.turn.messageId ? <Square size={17} /> : <Mic size={17} />}
                </Button>
              )}
            </div>
          ))}
          {reply?.form && <RexRequestForm key={reply.formId ?? reply.messageId} form={reply.form} busy={busy}
            onBack={answers => void send({ back: true, answers }, "رجوع")}
            onSubmit={answers => void send({ answers }, reply.form?.mode === "mosque" ? "مراجعة تسجيل المسجد" : reply.form?.mode === "selection" ? "متابعة" : "مراجعة الطلب")}
            onFile={(key, file, answers) => void attach(file, key, answers)} />}
          {reply && (
          <div dir="rtl" className="flex flex-wrap gap-2">
            {reply.choices?.map(choice => <Button key={choice.id} size="sm" variant="outline" disabled={busy}
              className="h-auto min-h-8 max-w-full whitespace-normal break-words" onClick={() => void send({ choice: choice.id }, choice.label)}>{choice.id.startsWith("option-") ? `${Number(choice.id.slice(7)) + 1}. ${choice.label}` : choice.label}</Button>)}
            {reply.attachment && <Button size="sm" variant="outline" disabled={busy} onClick={() => inputFile.current?.click()}>إرفاق ملف</Button>}
            {reply.confirmation && <>
              <Button size="sm" disabled={busy} onClick={() => void send({ confirmation: reply.confirmation! }, "تأكيد التنفيذ")}>{reply.canGoBack ? "تأكيد الإرسال" : "تأكيد التنفيذ"}</Button>
              {!reply.canGoBack && <Button size="sm" variant="outline" disabled={busy} onClick={() => void send({ edit: true }, "تعديل البيانات")}>تعديل</Button>}
            </>}
            {reply.canGoBack && !reply.form && <Button size="sm" variant="outline" disabled={busy} onClick={() => void send({ back: true }, "رجوع")}><ArrowRight /> الخطوة السابقة</Button>}
            {reply.drafting && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send({ cancel: true }, "إلغاء المسودة")}>إلغاء المسودة</Button>}
            {reply.target && targetPath(reply.target) && <Button size="sm" variant="outline" disabled={busy} onClick={() => { changeOpen(false); navigate(targetPath(reply.target!)!); }}>{reply.target.name === "newMosque" ? "إضافة مسجد" : "فتح الصفحة"}</Button>}
          </div>
          )}
          {pending?.label && <div dir="rtl" className="max-w-[95%] self-end rounded-xl bg-emerald-900 p-3 text-sm text-white"><MessageText text={pending.label} /></div>}
          {(pending || transcribe.isPending || attaching) && <SirajActivity text={pending?.status ?? (transcribe.isPending ? "الوكيل سِراج يفرّغ التسجيل…" : "الوكيل سِراج يجهّز المرفق…")} />}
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
            <Button type="button" size="icon" variant={recording.stage === "recording" ? "destructive" : "outline"} disabled={Boolean(pending) || transcribe.isPending || attaching || recording.stage === "starting"} aria-label={recording.stage === "recording" ? "إنهاء التسجيل" : "تسجيل رسالة صوتية"} onClick={() => { stopPlayback(); setFailure(""); void recording.toggle(); }}>
              {recording.stage === "recording" ? <Square /> : <Mic />}
            </Button>
          )}
          <Button type="submit" size="icon" disabled={busy || !text.trim()} aria-label="إرسال الرسالة"><Send /></Button>
        </form>}
        <audio ref={player} onEnded={() => setSpeaker("")} />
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
