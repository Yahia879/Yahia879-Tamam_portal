import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import type { RexTarget } from "../../../../../server/modules/siraj-agent/siraj-agent.contract";
import { RexMapPrompt } from "./RexMapPrompt";
import { RexHistory } from "./RexHistory";
import { SirajIcon } from "./SirajIcon";
import { SirajMessageText } from "./SirajMessageText";
import { useRexConversation } from "../hooks/useRexConversation";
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

const shortcuts = [
  { label: "أنشئ لي طلب خدمة", icon: "clipboard" },
  { label: "أضف مسجد", icon: "addCircle" },
  { label: "طلباتي", icon: "time" },
  { label: "مواسم", icon: "calendar" },
] as const;

const MESSAGE_PAGE_SIZE = 30;

function RexAssistant({ userId, available, animateLaunch }: { userId: number; available: boolean; animateLaunch: boolean }) {
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const [visibleCount, setVisibleCount] = useState(MESSAGE_PAGE_SIZE);
  const visible = open && available;
  const launcher = useRef<HTMLButtonElement>(null);
  const panelTitle = useRef<HTMLHeadingElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const latestReply = useRef<HTMLDivElement>(null);
  const inputFile = useRef<HTMLInputElement>(null);
  const [, navigate] = useLocation();
  const {
    entries, history, activeConversation, text, setText, showHistory, setShowHistory, pending, failure, setFailure,
    reply, busy, transcribing, attaching, voice, recording, speaker, audioElement, send, play, stopPlayback, attach,
    switchConversation, deleteConversation, renameStoredConversation,
    hasMoreHistory, loadingMoreHistory, loadMoreHistory,
  } = useRexConversation(userId, visible);

  useEffect(() => {
    setVisibleCount(MESSAGE_PAGE_SIZE);
  }, [activeConversation]);

  const hiddenMessages = Math.max(0, entries.length - visibleCount);
  const visibleEntries = hiddenMessages ? entries.slice(hiddenMessages) : entries;

  useLayoutEffect(() => {
    const viewport = log.current;
    const message = latestReply.current;
    if (!viewport) return;
    if (pending) { viewport.scrollTop = viewport.scrollHeight; return; }
    if (!message) return;
    const start = viewport.scrollTop + message.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    viewport.scrollTop = viewport.scrollHeight - start > viewport.clientHeight ? start : viewport.scrollHeight;
  }, [entries, showHistory, pending]);

  function openPanel() {
    setOpen(true);
    requestAnimationFrame(() => panelTitle.current?.focus({ preventScroll: true }));
  }

  function closePanel() {
    setOpen(false);
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
  }

  return (
    <>
      <button ref={launcher} hidden={!available} inert={visible} data-panel-open={visible} dir="rtl" type="button" className="siraj-launch"
        aria-label="افتح الوكيل عِمار" aria-controls="siraj-panel" aria-expanded={visible}
        data-pulse={animateLaunch && !visible} onClick={openPanel}>
        <span className="siraj-launch-mark"><SirajIcon name="chat" /></span>
        الوكيل عِمار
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
              <h2 id="siraj-heading" tabIndex={-1} ref={panelTitle}>الوكيل عِمار</h2>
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
            <button type="button" className="siraj-icon-button" aria-label="إغلاق الوكيل عِمار" title="إغلاق"
              onClick={closePanel}><SirajIcon name="close" /></button>
          </div>
        </header>

        {showHistory ? (
          <RexHistory history={history} active={activeConversation}
            hasMore={hasMoreHistory} loadingMore={loadingMoreHistory} onLoadMore={() => void loadMoreHistory()}
            onOpen={switchConversation} onNew={() => switchConversation()} onDelete={deleteConversation}
            onRename={(id, title) => void renameStoredConversation(id, title)} />
        ) : (
          <div ref={log} className="siraj-feed siraj-scroll" role="log" aria-label="محادثة الوكيل عِمار">
            <div className="siraj-conversation">
              {!entries.length && !pending && (
                <div className="siraj-welcome">
                  <div className="siraj-welcome-emblem">
                    <span className="siraj-mark"><SirajIcon name="sparkle" /></span>
                  </div>
                  <h3>أنا الوكيل عِمار،<br />كيف أقدر أساعدك؟</h3>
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

              {hiddenMessages > 0 && (
                <div className="siraj-load-more">
                  <Button type="button" variant="outline" className="siraj-outline"
                    onClick={() => setVisibleCount(count => count + MESSAGE_PAGE_SIZE)}>
                    عرض رسائل أقدم ({hiddenMessages})
                  </Button>
                </div>
              )}

              {visibleEntries.map((entry, index) => {
                const assistant = Boolean(entry.turn || entry.role === "assistant");
                const isLatest = Boolean(entry.turn && entry.turn === reply);
                const spoken = entry.turn && speaker === entry.turn.messageId;
                return (
                  <div key={entry.turn?.messageId ?? hiddenMessages + index} ref={isLatest ? latestReply : undefined} className="siraj-message"
                    data-speaker={assistant ? "assistant" : "user"} data-latest={isLatest}>
                    {assistant && <span className="siraj-mark siraj-message-mark"><SirajIcon name="chat" /></span>}
                    <div className="siraj-bubble">
                      <SirajMessageText text={isLatest && reply?.promptText ? reply.promptText : entry.text} />
                      {entry.turn && voice && (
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
                  {reply.confirmation && (() => {
                    const confirmLabel = reply.canGoBack ? "تأكيد الإرسال" : "تأكيد التنفيذ";
                    return <>
                      <Button className="siraj-primary" disabled={busy} onClick={() => void send({ confirmation: reply.confirmation! }, confirmLabel)}>{confirmLabel}</Button>
                      {reply.canGoBack && <Button variant="outline" className="siraj-outline" disabled={busy} onClick={() => void send({ edit: true }, "تعديل البيانات")}>تعديل البيانات</Button>}
                    </>;
                  })()}
                  {reply.canGoBack && !reply.confirmation && <Button variant="outline" className="siraj-outline" disabled={busy} onClick={() => void send({ back: true }, "تعديل إجابة سابقة")}><SirajIcon name="back" />تعديل إجابة سابقة</Button>}
                  {reply.drafting && <Button variant="ghost" disabled={busy} onClick={() => void send({ cancel: true }, "إلغاء المسودة")}>إلغاء المسودة</Button>}
                  {reply.target && targetPath(reply.target) && <Button variant="outline" className="siraj-outline" disabled={busy} onClick={() => navigate(targetPath(reply.target!)!)}>
                    <SirajIcon name="open" />{reply.target.name === "newMosque" ? "إضافة مسجد" : "فتح الصفحة"}
                  </Button>}
                </div>
              )}

              {pending?.label && <div className="siraj-message" data-speaker="user"><div className="siraj-bubble"><SirajMessageText text={pending.label} /></div></div>}
              {(pending || transcribing || attaching) && <SirajActivity text={pending?.status ?? (transcribing ? "الوكيل عِمار يفرّغ التسجيل…" : "الوكيل عِمار يجهّز المرفق…")} />}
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
              <textarea dir="rtl" rows={1} maxLength={900} aria-label="رسالتك إلى الوكيل عِمار" placeholder="اكتب رسالتك"
                value={text} onChange={event => setText(event.target.value)} onKeyDown={event => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  if (!busy && text.trim()) void send({ text: text.trim() }, text.trim());
                }} />
              {voice && recording.supported && (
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
        <audio ref={audioElement} />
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
