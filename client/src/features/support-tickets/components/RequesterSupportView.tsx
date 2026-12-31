import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileQuestion,
  LifeBuoy,
  Lightbulb,
  Loader2,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import BeneficiaryLayout from "@/components/BeneficiaryLayout";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { trpc } from "@/lib/trpc";
import { useSupportTicketUploads } from "../hooks/useSupportTicketUploads";
import {
  getSafeAttachments,
  getSafeReplies,
  getTicketTypeLabel,
  SUPPORT_FILE_ACCEPT,
  type SupportTicketType,
} from "../utils/ticketHelpers";
import { AttachmentPreviewModal } from "./AttachmentPreviewModal";
import { CreateTicketDialog } from "./CreateTicketDialog";
import { FileThumbnail } from "./FileThumbnail";

function renderTypeIcon(type: string, sizeClass = "w-3.5 h-3.5") {
  switch (type) {
    case "technical_issue":
      return <AlertCircle className={`${sizeClass} text-rose-500 shrink-0`} />;
    case "improvement":
      return <Sparkles className={`${sizeClass} text-teal-600 shrink-0`} />;
    default:
      return <Lightbulb className={`${sizeClass} text-emerald-500 shrink-0`} />;
  }
}

function renderStatusBadge(status: string) {
  switch (status) {
    case "pending":
      return (
        <Badge
          variant="outline"
          className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/30 dark:text-blue-400 dark:border-blue-800 gap-1.5 font-bold rounded-full text-xs py-0.5 px-2.5 shrink-0"
        >
          <Clock className="w-3.5 h-3.5" />
          قيد الانتظار
        </Badge>
      );
    case "resolved":
      return (
        <Badge
          variant="outline"
          className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800 gap-1.5 font-bold rounded-full text-xs py-0.5 px-2.5 shrink-0"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          تم الحل
        </Badge>
      );
    case "needs_clarification":
      return (
        <Badge
          variant="outline"
          className="bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800 gap-1.5 font-bold rounded-full text-xs py-0.5 px-2.5 shrink-0"
        >
          <AlertCircle className="w-3.5 h-3.5" />
          تحتاج توضيح
        </Badge>
      );
    default:
      return (
        <Badge variant="secondary" className="rounded-full text-xs py-0.5 px-2.5 shrink-0">
          {status}
        </Badge>
      );
  }
}

const REQUESTER_FAQS = [
  {
    q: "كيف يمكنني تقديم تذكرة دعم فني جديدة؟",
    a: "اضغط على زر 'إنشاء تذكرة جديدة' في أعلى الصفحة، ثم اختر نوع التذكرة (مشكلة فنية أو تحسينات أو مقترح)، واكتب التفاصيل وأرفق ملفاً أو صورة أو فيديو عند الحاجة.",
  },
  {
    q: "هل تظهر تذاكري للمستخدمين الآخرين؟",
    a: "لا، تظهر لك التذاكر التي قمت بإنشائها فقط، ولا يمكن لأي طالب خدمة آخر الاطلاع عليها أو الرد عليها.",
  },
  {
    q: "كيف أعرف عند الرد على تذكرتي أو تغيير حالتها؟",
    a: "سيصلك إشعار مباشر داخل البوابة فور قيام فريق الدعم الفني بالرد على تذكرتك أو تغيير حالتها، ويمكنك الضغط على الإشعار لفتح التذكرة مباشرة.",
  },
  {
    q: "ماذا تعني الحالات المختلفة للتذكرة؟",
    a: "(قيد الانتظار) تعني أن التذكرة تحت المراجعة، (تحتاج توضيح) تعني أن فريق الدعم يحتاج معلومات إضافية منك، و(تم الحل) تعني أنه تمت معالجة الطلب.",
  },
];

export function RequesterSupportView() {
  const { user } = useAuth();
  const utils = trpc.useUtils();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const idParam = Number(params.get("ticketId"));
    return Number.isInteger(idParam) && idParam > 0 ? idParam : null;
  });
  const [replyMessage, setReplyMessage] = useState("");
  const [previewDoc, setPreviewDoc] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [faqSearch, setFaqSearch] = useState("");

  const replyUploads = useSupportTicketUploads(false);

  const { data: myTickets, isLoading: loadingMyTickets } =
    trpc.supportTickets.getMyTickets.useQuery(undefined, {
      refetchInterval: 15000,
    });

  const {
    data: selectedTicket,
    isLoading: loadingTicketDetails,
    error: selectedTicketError,
  } = trpc.supportTickets.getTicketById.useQuery(
    { id: selectedTicketId || 0 },
    {
      enabled: !!selectedTicketId,
      refetchInterval: 15000,
      retry: false,
    }
  );

  useEffect(() => {
    if (selectedTicketError) {
      toast.error(selectedTicketError.message || "تعذر فتح هذه التذكرة");
      setSelectedTicketId(null);
    }
  }, [selectedTicketError]);

  const createTicketMutation = trpc.supportTickets.createTicket.useMutation({
    onSuccess: () => {
      toast.success("تم إرسال تذكرة الدعم الفني بنجاح.");
      setIsCreateOpen(false);
      utils.supportTickets.getMyTickets.invalidate();
    },
    onError: err => {
      toast.error(err.message || "فشل إنشاء التذكرة");
    },
  });

  const addReplyMutation = trpc.supportTickets.addReply.useMutation({
    onSuccess: () => {
      setReplyMessage("");
      replyUploads.clearAttachments();
      utils.supportTickets.getTicketById.invalidate({
        id: selectedTicketId || 0,
      });
      utils.supportTickets.getMyTickets.invalidate();
      toast.success("تم إرسال ردك بنجاح");
    },
    onError: err => {
      toast.error(err.message || "فشل إرسال الرد");
    },
  });

  const handleCreateSubmit = (payload: {
    ticketType: SupportTicketType;
    description: string;
    attachments: string[];
    createdAt: Date;
  }) => {
    createTicketMutation.mutate(payload);
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicketId) return;
    if (!replyMessage.trim() && replyUploads.attachments.length === 0) return;

    addReplyMutation.mutate({
      ticketId: selectedTicketId,
      message: replyMessage.trim() || "تم إرفاق ملف/مستند",
      attachments: replyUploads.attachments,
      createdAt: new Date(),
    });
  };

  const handleViewAttachment = (url: string) => {
    if (!url) return;
    const filename = decodeURIComponent(url.split("/").pop() || "مرفق");
    setPreviewDoc({ url, title: filename });
  };

  const totalCount = myTickets?.length || 0;
  const pendingCount =
    myTickets?.filter(t => t.status === "pending").length || 0;
  const resolvedCount =
    myTickets?.filter(t => t.status === "resolved").length || 0;
  const clarificationCount =
    myTickets?.filter(t => t.status === "needs_clarification").length || 0;

  const filteredFaqs = REQUESTER_FAQS.filter(item => {
    if (!faqSearch.trim()) return true;
    const q = faqSearch.toLowerCase();
    return item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q);
  });

  return (
    <BeneficiaryLayout activeTab="support">
      <div className="w-full min-w-0 space-y-5 sm:space-y-6 text-right" dir="rtl">
        {/* Banner */}
        <div className="relative overflow-hidden rounded-2xl sm:rounded-3xl gradient-hero text-white p-5 sm:p-7 md:p-8 shadow-md border border-white/15">
          <div className="absolute inset-0 islamic-pattern pointer-events-none" />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight flex items-center gap-2.5 !leading-normal">
                <LifeBuoy className="w-7 h-7 sm:w-8 sm:h-8 text-white/85 shrink-0" />
                <span>تذاكر الدعم الفني</span>
              </h1>
              <p className="text-white/90 max-w-2xl text-sm sm:text-base leading-relaxed font-medium">
                يمكنك إنشاء تذكرة جديدة لمشكلة فنية أو طلب تحسينات أو تقديم مقترح، ومتابعة حالة تذاكرك والردود عليها من هنا.
              </p>
            </div>

            <CreateTicketDialog
              open={isCreateOpen}
              onOpenChange={setIsCreateOpen}
              onSubmit={handleCreateSubmit}
              isSubmitting={createTicketMutation.isPending}
              inputId="requester-support-file-input"
              trigger={
                <Button className="w-full md:w-auto min-h-11 bg-white hover:bg-white/95 text-primary gap-2 font-bold px-6 py-3 text-sm sm:text-base shadow-lg hover:shadow-xl transition-all shrink-0 cursor-pointer rounded-xl">
                  <Plus className="w-5 h-5" />
                  إنشاء تذكرة جديدة
                </Button>
              }
            />
          </div>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
          {[
            {
              label: "إجمالي تذاكري",
              value: totalCount,
              icon: <LifeBuoy className="w-4 h-4 md:w-5 md:h-5" />,
              iconBg: "bg-blue-100 dark:bg-blue-950/40 text-blue-600",
            },
            {
              label: "قيد الانتظار",
              value: pendingCount,
              icon: <Clock className="w-4 h-4 md:w-5 md:h-5" />,
              iconBg: "bg-amber-100 dark:bg-amber-950/40 text-amber-600",
            },
            {
              label: "تم الحل",
              value: resolvedCount,
              icon: <CheckCircle2 className="w-4 h-4 md:w-5 md:h-5" />,
              iconBg: "bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600",
            },
            {
              label: "تحتاج توضيح",
              value: clarificationCount,
              icon: <AlertCircle className="w-4 h-4 md:w-5 md:h-5" />,
              iconBg: "bg-rose-100 dark:bg-rose-950/40 text-rose-600",
            },
          ].map(stat => (
            <Card
              key={stat.label}
              className="border border-slate-200/80 dark:border-slate-800/80 shadow-xs bg-white dark:bg-slate-900 rounded-2xl"
            >
              <CardContent className="p-3.5 md:p-4 text-right">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-9 h-9 md:w-10 md:h-10 rounded-xl flex items-center justify-center shrink-0 ${stat.iconBg}`}
                  >
                    {stat.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] md:text-xs text-muted-foreground truncate font-semibold">
                      {stat.label}
                    </p>
                    <p className="text-lg md:text-xl font-black text-slate-800 dark:text-slate-100 mt-0.5">
                      {stat.value}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Main Grid: My Tickets + Details/Replies */}
        <div
          className={`grid grid-cols-1 lg:grid-cols-3 gap-6 ${selectedTicketId ? "lg:min-h-[68vh]" : ""}`}
        >
          {/* My Tickets List */}
          <div className="lg:col-span-1 space-y-4">
            <h2 className="text-lg sm:text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2 !leading-normal">
              <MessageSquare className="w-5 h-5 text-primary" />
              تذاكري
              {totalCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold border border-slate-200 dark:border-slate-700">
                  {totalCount}
                </span>
              )}
            </h2>

            {loadingMyTickets ? (
              <div className="space-y-3">
                {[1, 2].map(i => (
                  <Card
                    key={i}
                    className="animate-pulse bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <CardContent className="h-28 rounded-xl" />
                  </Card>
                ))}
              </div>
            ) : myTickets && myTickets.length > 0 ? (
              <div className="space-y-3 max-h-[65vh] overflow-y-auto pl-1.5">
                {myTickets.map(ticket => {
                  const repliesCount = getSafeReplies(ticket.replies).length;
                  return (
                    <div
                      key={ticket.id}
                      onClick={() => setSelectedTicketId(ticket.id)}
                      className={`cursor-pointer transition-all border p-3.5 rounded-xl shadow-2xs hover:shadow-xs text-right space-y-2 ${
                        selectedTicketId === ticket.id
                          ? "border-primary bg-primary/5 ring-1 ring-primary/15"
                          : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700"
                      } ${
                        ticket.status === "pending"
                          ? "border-r-4 border-r-blue-500"
                          : ticket.status === "resolved"
                            ? "border-r-4 border-r-emerald-500"
                            : "border-r-4 border-r-rose-500"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
                          <span className="font-mono font-bold text-slate-600 dark:text-slate-300">
                            #{ticket.id}
                          </span>
                          <span className="opacity-50">•</span>
                          <span className="truncate font-medium">
                            {new Date(ticket.createdAt).toLocaleDateString(
                              "ar-SA"
                            )}
                          </span>
                        </div>
                        {renderStatusBadge(ticket.status)}
                      </div>

                      <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm flex items-center gap-1.5">
                        {renderTypeIcon(ticket.ticketType, "w-4 h-4")}
                        <span className="truncate">
                          {getTicketTypeLabel(ticket.ticketType)}
                        </span>
                      </h3>

                      <p className="text-xs text-slate-600 dark:text-slate-400 truncate font-medium pt-0.5 border-t border-slate-100 dark:border-slate-800/80">
                        {ticket.description}
                      </p>

                      {repliesCount > 0 && (
                        <div className="text-[11px] text-primary flex items-center gap-1.5 font-bold">
                          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                          <span>يوجد {repliesCount} ردود ومراسلات</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center p-10 text-center bg-white dark:bg-slate-900 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 mb-4">
                  <FileQuestion className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-200 mb-1">
                  لا توجد تذاكر دعم فني بعد
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-xs mb-5 leading-relaxed font-medium">
                  إذا واجهت أي مشكلة فنية أو لديك تحسين أو مقترح، يمكنك إنشاء تذكرة جديدة الآن.
                </p>
                <Button
                  onClick={() => setIsCreateOpen(true)}
                  className="gap-2 px-5 rounded-xl cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  إنشاء تذكرتك الأولى
                </Button>
              </div>
            )}
          </div>

          {/* Ticket Details & Replies */}
          <div className="lg:col-span-2 min-w-0">
            {selectedTicketId && loadingTicketDetails ? (
              <Card className="animate-pulse h-[65vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl" />
            ) : selectedTicketId && selectedTicket ? (
              <div className="flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden h-[75dvh] min-h-[460px] max-h-[760px] lg:h-[68vh]">
                {/* Header */}
                <div className="pt-4 pb-3 px-4 sm:px-5 border-b border-slate-100 dark:border-slate-800 flex items-start sm:items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-950/50 shrink-0">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono bg-slate-200 dark:bg-slate-800 px-2 py-0.5 rounded text-slate-600 dark:text-slate-300">
                        #{selectedTicket.id}
                      </span>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        {renderTypeIcon(selectedTicket.ticketType, "w-4 h-4")}
                        <span>
                          {getTicketTypeLabel(selectedTicket.ticketType)}
                        </span>
                      </h3>
                      {renderStatusBadge(selectedTicket.status)}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                      تاريخ التقديم:{" "}
                      {new Date(selectedTicket.createdAt).toLocaleString(
                        "ar-SA"
                      )}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setSelectedTicketId(null)}
                    className="w-8 h-8 rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-800/80 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4 text-slate-500" />
                  </Button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-50/10 dark:bg-slate-900/10">
                  <div className="space-y-5">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-xl p-4 space-y-3 shadow-2xs">
                      <div className="font-bold text-slate-800 dark:text-slate-200 text-xs pb-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-primary" />
                        <span>تفاصيل التذكرة:</span>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 text-sm leading-relaxed whitespace-pre-wrap font-medium break-words">
                        {selectedTicket.description}
                      </p>

                      {getSafeAttachments(selectedTicket.attachments).length >
                        0 && (
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                          <span className="text-xs font-bold text-slate-500 mb-2 flex items-center gap-1.5">
                            <Paperclip className="w-3.5 h-3.5" />
                            المرفقات (
                            {
                              getSafeAttachments(selectedTicket.attachments)
                                .length
                            }
                            )
                          </span>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            {getSafeAttachments(selectedTicket.attachments).map(
                              (url, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => handleViewAttachment(url)}
                                  className="block border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden hover:opacity-90 bg-white dark:bg-slate-900 aspect-square shadow-2xs w-full p-0 cursor-pointer"
                                >
                                  <FileThumbnail url={url} />
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="relative flex items-center justify-center my-4">
                      <Separator className="w-full" />
                      <span className="absolute bg-slate-50 dark:bg-slate-900 px-3 text-[10px] font-bold text-slate-400">
                        الردود والمراسلات
                      </span>
                    </div>

                    <div className="space-y-4">
                      {getSafeReplies(selectedTicket.replies).length > 0 ? (
                        getSafeReplies(selectedTicket.replies).map(reply => {
                          const isMe = reply.senderId === user?.id;
                          const replyFiles = getSafeAttachments(
                            reply.attachments
                          );
                          return (
                            <div
                              key={reply.id}
                              className={`flex gap-2.5 max-w-[90%] sm:max-w-[85%] ${
                                isMe ? "mr-auto flex-row-reverse" : "ml-auto"
                              }`}
                            >
                              <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                                <User className="w-4 h-4 text-slate-500" />
                              </div>
                              <div className="space-y-1 min-w-0">
                                <div
                                  className={`rounded-2xl p-3.5 text-sm leading-relaxed shadow-2xs ${
                                    isMe
                                      ? "bg-primary text-primary-foreground rounded-tr-none"
                                      : "bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200/70 dark:border-slate-800 rounded-tl-none"
                                  }`}
                                >
                                  <p className="whitespace-pre-wrap font-medium break-words">
                                    {reply.message}
                                  </p>
                                  {replyFiles.length > 0 && (
                                    <div
                                      className={`mt-3 pt-2.5 border-t ${
                                        isMe
                                          ? "border-white/20"
                                          : "border-slate-100 dark:border-slate-800"
                                      } grid grid-cols-2 gap-1.5 min-w-[160px]`}
                                    >
                                      {replyFiles.map((url, idx) => (
                                        <button
                                          key={idx}
                                          type="button"
                                          onClick={() =>
                                            handleViewAttachment(url)
                                          }
                                          className="block border border-slate-200/50 dark:border-slate-800 rounded-lg overflow-hidden hover:opacity-90 bg-white dark:bg-slate-900 aspect-square w-full p-0 cursor-pointer"
                                        >
                                          <FileThumbnail url={url} />
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <span
                                  className={`text-[10px] font-bold block ${
                                    isMe ? "text-left" : "text-right"
                                  } text-slate-400`}
                                >
                                  {reply.senderName} •{" "}
                                  {new Date(reply.createdAt).toLocaleTimeString(
                                    "ar-SA",
                                    { hour: "numeric", minute: "2-digit" }
                                  )}
                                </span>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="text-center text-xs text-slate-400 py-8">
                          لا توجد ردود على هذه التذكرة بعد. سيقوم فريق الدعم بالرد عليك قريباً.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Reply Composer */}
                <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col shrink-0">
                  {replyUploads.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 p-3 bg-slate-100/60 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800">
                      {replyUploads.attachments.map((url, idx) => (
                        <div
                          key={idx}
                          className="relative w-14 h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                        >
                          <FileThumbnail url={url} />
                          <button
                            type="button"
                            onClick={() => replyUploads.removeAttachment(idx)}
                            className="absolute top-0 right-0 bg-red-600 hover:bg-red-700 text-white rounded-bl-lg p-1 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={handleSendReply}
                    className="p-3.5 sm:p-4 flex items-center gap-2.5 sm:gap-3"
                  >
                    <input
                      type="file"
                      id="requester-reply-file-input"
                      accept={SUPPORT_FILE_ACCEPT}
                      className="hidden"
                      onChange={replyUploads.handleFileChange}
                      disabled={replyUploads.uploading}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        document
                          .getElementById("requester-reply-file-input")
                          ?.click()
                      }
                      disabled={replyUploads.uploading}
                      className="h-11 w-11 shrink-0 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-800 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer"
                      title="إرفاق ملف أو صورة أو فيديو"
                    >
                      {replyUploads.uploading ? (
                        <Loader2 className="w-4 h-4 animate-spin text-primary" />
                      ) : (
                        <Paperclip className="w-4 h-4 text-slate-500" />
                      )}
                    </Button>

                    <Input
                      value={replyMessage}
                      onChange={e => setReplyMessage(e.target.value)}
                      placeholder="اكتب ردك أو توضيحك لفريق الدعم الفني..."
                      maxLength={5000}
                      className="flex-grow bg-white dark:bg-slate-900 text-right pr-4 h-11 rounded-xl border-slate-200 dark:border-slate-800 text-sm max-md:text-base"
                      required={replyUploads.attachments.length === 0}
                    />
                    <Button
                      type="submit"
                      size="icon"
                      className="h-11 w-11 shrink-0 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm cursor-pointer"
                      disabled={
                        addReplyMutation.isPending || replyUploads.uploading
                      }
                    >
                      {addReplyMutation.isPending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4 rotate-180" />
                      )}
                    </Button>
                  </form>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full min-h-[40vh] text-center bg-white dark:bg-slate-900 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl p-8">
                <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 mb-4">
                  <MessageSquare className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-bold text-slate-700 dark:text-slate-300 mb-1">
                  اختر تذكرة لعرض التفاصيل
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed font-medium">
                  اضغط على أي تذكرة من القائمة لعرض تفاصيلها ومتابعة الردود وإضافة رد جديد.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* FAQ Section */}
        <div className="space-y-4">
          <h2 className="text-lg sm:text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
            <FileQuestion className="w-5 h-5 text-slate-500" />
            الأسئلة الشائعة
          </h2>
          <Card className="border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs bg-white dark:bg-slate-900 rounded-2xl">
            <div className="p-4 bg-slate-50/50 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800">
              <div className="relative max-w-md">
                <Input
                  value={faqSearch}
                  onChange={e => setFaqSearch(e.target.value)}
                  placeholder="ابحث في الأسئلة الشائعة..."
                  className="h-10 sm:h-9 text-right pr-10 pl-4 rounded-lg bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-xs max-md:text-base"
                />
                <Search className="w-4 h-4 text-slate-400 absolute top-2.5 right-3" />
              </div>
            </div>
            <CardContent className="p-4 pt-1 text-right">
              {filteredFaqs.length > 0 ? (
                <Accordion type="single" collapsible className="w-full">
                  {filteredFaqs.map((item, idx) => (
                    <AccordionItem
                      key={idx}
                      value={`faq-${idx}`}
                      className="border-b border-slate-100 dark:border-slate-800 last:border-0 py-1"
                    >
                      <AccordionTrigger className="text-right hover:no-underline font-bold text-slate-700 dark:text-slate-300 text-sm py-3.5 leading-relaxed hover:text-primary transition-colors">
                        {item.q}
                      </AccordionTrigger>
                      <AccordionContent className="text-slate-600 dark:text-slate-400 text-xs leading-relaxed pt-1 pb-3.5 font-medium text-right">
                        {item.a}
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              ) : (
                <div className="text-center py-8 text-slate-400 text-xs font-semibold">
                  لا توجد نتائج بحث مطابقة.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <AttachmentPreviewModal
          previewDoc={previewDoc}
          onClose={() => setPreviewDoc(null)}
        />
      </div>
    </BeneficiaryLayout>
  );
}
