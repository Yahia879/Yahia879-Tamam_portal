import { useState, useEffect } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import BeneficiaryLayout from "@/components/BeneficiaryLayout";
import EnhancedPagination, { usePersistedPage } from "@/components/EnhancedPagination";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { 
  Bell, 
  CheckCheck, 
  FileText, 
  Building2, 
  User, 
  AlertCircle, 
  Loader2, 
  ArrowRight, 
  ArrowLeft, 
  Star,
  Boxes,
  MoonStar,
  Truck,
  PackageCheck,
  ShoppingCart,
  FileSignature,
  Sparkles,
  SlidersHorizontal,
  LifeBuoy,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { format } from "date-fns";
import { ar } from "date-fns/locale";
import { useAuth } from "@/_core/hooks/useAuth";
import { Link, useLocation } from "wouter";
import { MAWASIM_NOTIFICATION_RELATED_TYPE } from "@shared/mawasim";
import { MAWASIM_ASSIGNMENT_NOTIFICATION_TYPE, MAWASIM_ASSIGNMENT_PATH } from "@shared/mawasimAssignments";

const notificationIcons: Record<string, any> = {
  request_update: FileText,
  request: FileText,
  mosque: Building2,
  user: User,
  system: Bell,
  info: Bell,
  request_evaluation: Star,
  sedana: Boxes,
  sedana_execution: Truck,
  sedana_procurement: ShoppingCart,
  sedana_inquiry: FileSignature,
};

export default function Notifications() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [page, setPage] = usePersistedPage("notifications_page");
  const category = "all";
  const limit = 10;

  // حالة اللغة الخاصة بدور الاستجابة السريعة (quick_response)
  const customRoleNameAr = (user as any)?.customRole?.nameAr || "";
  const customRoleNameEn = (user as any)?.customRole?.nameEn || "";
  const isQuickResponse = 
    user?.role === "quick_response" ||
    user?.name === "فريق الاستجابة السريعة" ||
    customRoleNameAr.includes("استجابة") ||
    customRoleNameEn.includes("quick_response") ||
    customRoleNameEn.toLowerCase().includes("quick");

  const [quickResponseLang, setQuickResponseLang] = useState<"ar" | "en">(() => {
    return (localStorage.getItem("quick-response-lang") as "ar" | "en") || "ar";
  });

  useEffect(() => {
    const handleStorageChange = () => {
      const stored = localStorage.getItem("quick-response-lang") as "ar" | "en";
      if (stored && (stored === "ar" || stored === "en")) {
        setQuickResponseLang(stored);
      }
    };
    window.addEventListener("storage", handleStorageChange);
    window.addEventListener("quick-response-lang-change", handleStorageChange);
    return () => {
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener("quick-response-lang-change", handleStorageChange);
    };
  }, []);

  const isEn = isQuickResponse && quickResponseLang === "en";
  
  const { data, isLoading, error } = trpc.notifications.getMyNotifications.useQuery({
    page,
    limit,
    category,
  });

  const { data: unreadCountData } = trpc.notifications.getUnreadCount.useQuery();

  const markAsReadMutation = trpc.notifications.markAsRead.useMutation({
    onSuccess: () => {
      utils.notifications.getMyNotifications.invalidate();
      utils.notifications.getUnreadCount.invalidate();
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });

  const markAllAsReadMutation = trpc.notifications.markAllAsRead.useMutation({
    onSuccess: () => {
      utils.notifications.getMyNotifications.invalidate();
      utils.notifications.getUnreadCount.invalidate();
      toast.success(isEn ? "All marked as read" : "تم تحديد الكل كمقروء");
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });

  const handleMarkAsRead = (id: number, isRead: boolean) => {
    if (!isRead) {
      markAsReadMutation.mutate({ id });
    }
  };

  const notifications = data?.notifications || [];
  const isRequester = user?.role === "service_requester";
  const Layout = isRequester ? BeneficiaryLayout : DashboardLayout;
  const layoutProps = isRequester ? {} : { tabletNavigation: true };

  return (
    <Layout {...layoutProps}>
      <div className="w-full min-w-0 max-w-5xl mx-auto px-3 sm:px-6 py-2 sm:py-4 overflow-x-hidden space-y-4 sm:space-y-6" dir={isEn ? "ltr" : "rtl"}>
        {/* شريط العنوان وزر تحديد الكل كمقروء */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-start sm:items-center gap-3 sm:gap-4 min-w-0">
            <Link href={user?.role === "service_requester" ? "/requester" : "/dashboard"}>
              <Button variant="ghost" size="icon" className="flex-shrink-0 min-h-10 min-w-10">
                {isEn ? <ArrowLeft className="w-5 h-5" /> : <ArrowRight className="w-5 h-5" />}
              </Button>
            </Link>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl font-bold text-foreground">
                {isEn ? "Notifications" : "الإشعارات"}
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {isEn ? "Program alerts, request updates and system notifications" : "تنبيهات البرامج وتحديثات الطلبات والنظام"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {user?.role !== "service_requester" && (
              <Link href="/notifications/customization" className="flex-1 sm:flex-initial">
                <Button 
                  variant="outline" 
                  className="w-full sm:w-auto flex items-center justify-center gap-1.5 h-10 text-xs sm:text-sm text-muted-foreground hover:text-foreground border-border bg-card cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>{isEn ? "Customize" : "تخصيص الإشعارات"}</span>
                </Button>
              </Link>
            )}
            <Button 
              variant="outline" 
              className="flex items-center justify-center gap-2 flex-1 sm:flex-initial h-10 text-xs sm:text-sm"
              onClick={() => markAllAsReadMutation.mutate()}
              disabled={markAllAsReadMutation.isPending || !unreadCountData || unreadCountData === 0}
            >
              <CheckCheck className="w-4 h-4 shrink-0" />
              <span>{isEn ? "Mark all as read" : "تحديد الكل كمقروء"}</span>
            </Button>
          </div>
        </div>


        {error && (
          <div className="bg-destructive/10 text-destructive p-3 sm:p-4 rounded-lg flex items-center gap-2 sm:gap-3">
            <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <p className="text-xs sm:text-sm">{error.message}</p>
          </div>
        )}

        <Card className="border-0 shadow-xs overflow-hidden">
          <CardContent className="p-0">
            {isLoading ? (
              <div className="p-8 sm:p-12 text-center">
                <Loader2 className="w-6 h-6 sm:w-8 sm:h-8 animate-spin text-primary mx-auto mb-3 sm:mb-4" />
                <p className="text-xs sm:text-sm text-muted-foreground">
                  {isEn ? "Loading notifications..." : "جاري تحميل الإشعارات..."}
                </p>
              </div>
            ) : notifications.length > 0 ? (
              <div className="flex flex-col">
                <div className="divide-y divide-border">
                  {notifications.map((notification) => {
                    const isEvalNotif = notification.relatedType === "request_evaluation";
                    const isSupportTicketNotif = notification.relatedType === "support_ticket";
                    const isMawasimAssignment = notification.relatedType === MAWASIM_ASSIGNMENT_NOTIFICATION_TYPE;
                    const isMawasimNotif = isMawasimAssignment || notification.relatedType === MAWASIM_NOTIFICATION_RELATED_TYPE;
                    const isSedanaNotif = !isMawasimNotif && (
                      notification.relatedType?.startsWith("sedana") ||
                      notification.title.includes("سدانة") ||
                      notification.message.includes("سدانة")
                    );
                    const mawasimHref = isMawasimNotif && (
                      isMawasimAssignment ? MAWASIM_ASSIGNMENT_PATH : isRequester
                        ? "/my-requests?seasonal=mawasim"
                        : notification.mawasimSeasonId && notification.relatedId
                          ? `/mawasim/requests/${notification.mawasimSeasonId}/${notification.relatedId}`
                          : "/mawasim"
                    );

                    // اختيار الأيقونة الأنسب لنوع الإشعار
                    let SedanaIcon = Boxes;
                    if (
                      notification.relatedType === "sedana_procurement" || 
                      notification.title.includes("أمر شراء") || 
                      notification.title.includes("تأمين")
                    ) {
                      SedanaIcon = ShoppingCart;
                    } else if (
                      notification.relatedType === "sedana_inquiry" || 
                      notification.title.includes("استبيان")
                    ) {
                      SedanaIcon = FileSignature;
                    } else if (
                      notification.title.includes("شحنة") || 
                      notification.title.includes("صرف وتوزيع") || 
                      notification.title.includes("توريد")
                    ) {
                      SedanaIcon = Truck;
                    } else if (
                      notification.title.includes("تأكيد استلام") || 
                      notification.title.includes("توثيق")
                    ) {
                      SedanaIcon = PackageCheck;
                    }

                    const Icon = isMawasimNotif ? MoonStar
                      : isEvalNotif ? Star
                      : isSupportTicketNotif ? LifeBuoy
                      : isSedanaNotif ? SedanaIcon
                      : (notificationIcons[notification.type || "info"] || Bell);

                    // تخصيص الحدود والتلوين بناءً على القراءة وتصنيف سدانة
                    const unreadBorderClass = !notification.isRead 
                      ? (isSedanaNotif
                          ? (isEn ? "bg-emerald-50/40 dark:bg-emerald-950/15 border-l-4 border-l-emerald-600" : "bg-emerald-50/40 dark:bg-emerald-950/15 border-r-4 border-r-emerald-600")
                          : (isEn ? "bg-primary/5 border-l-4 border-l-primary" : "bg-primary/5 border-r-4 border-r-primary")) 
                      : "";

                    const iconBoxClass = isEvalNotif 
                      ? "bg-amber-500/20 text-amber-500" 
                      : isSedanaNotif 
                      ? (!notification.isRead 
                          ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400" 
                          : "bg-emerald-500/10 text-emerald-600/70 dark:text-emerald-400/70")
                      : !notification.isRead 
                      ? "bg-primary/10 text-primary" 
                      : "bg-muted text-muted-foreground";

                    return (
                      <div 
                        key={notification.id} 
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-3.5 sm:p-4 hover:bg-muted/50 transition-colors cursor-pointer ${unreadBorderClass}`}
                        onClick={() => {
                          if (!notification.isRead) {
                            handleMarkAsRead(notification.id, false);
                          }
                          if (mawasimHref) {
                            setLocation(mawasimHref);
                          } else if (isEvalNotif && notification.relatedId) {
                            setLocation(`/requests/${notification.relatedId}/evaluation`);
                          } else if (isSupportTicketNotif) {
                            setLocation(notification.relatedId ? `/support?ticketId=${notification.relatedId}` : "/support");
                          } else if (notification.relatedType === "sedana_inquiry") {
                            setLocation(isRequester ? "/sedana-request" : "/sedana/inquiries");
                          } else if (notification.relatedType === "sedana_procurement" && notification.relatedId) {
                            setLocation(`/sedana/procurement/${notification.relatedId}`);
                          } else if (
                            (notification.relatedType === "sedana" || notification.relatedType === "sedana_execution") && 
                            notification.relatedId
                          ) {
                            setLocation(isRequester ? `/requests/${notification.relatedId}` : `/sedana/execution?requestId=${notification.relatedId}`);
                          } else if (notification.relatedType === "request" && notification.relatedId) {
                            setLocation(`/requests/${notification.relatedId}`);
                          }
                        }}
                      >
                        <div className="flex items-start gap-3 sm:gap-4 flex-1 min-w-0">
                          <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center shrink-0 ${iconBoxClass}`}>
                            <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className={`text-sm sm:text-base font-medium break-words ${!notification.isRead ? "text-foreground font-bold" : "text-muted-foreground"}`} title={notification.title}>
                                  {notification.title}
                                </p>
                                {isMawasimNotif && (
                                  <span className="inline-flex items-center gap-1 rounded border border-primary/20 bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                                    <MoonStar className="size-2.5" />
                                    {isEn ? "Mawasim" : "برنامج مواسم"}
                                  </span>
                                )}
                                {isSedanaNotif && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                                    <Sparkles className="w-2.5 h-2.5" />
                                    {isEn ? "Sedana" : "برنامج سدانة"}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] sm:text-xs text-muted-foreground shrink-0">
                                {notification.createdAt ? (() => {
                                  const d = new Date(notification.createdAt);
                                  return format(d, 'dd MMM yyyy, hh:mm a', isEn ? undefined : { locale: ar });
                                })() : ""}
                              </span>
                            </div>
                            <p className="text-xs sm:text-sm text-muted-foreground mt-1 leading-relaxed">
                              {notification.message}
                            </p>
                          </div>
                        </div>

                        {/* زر العمل المباشر لتذاكر الدعم الفني */}
                        {isSupportTicketNotif && (
                          <div className="shrink-0 pt-2 sm:pt-0 self-end sm:self-center">
                            <Link
                              href={notification.relatedId ? `/support?ticketId=${notification.relatedId}` : "/support"}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMarkAsRead(notification.id, Boolean(notification.isRead));
                              }}
                            >
                              <Button size="sm" variant="outline" className="gap-1.5 text-xs text-teal-700 dark:text-teal-300 border-teal-300 dark:border-teal-800 hover:bg-teal-50 dark:hover:bg-teal-950/40">
                                <LifeBuoy className="w-3.5 h-3.5" />
                                {isEn ? "View Ticket" : "عرض التذكرة"}
                              </Button>
                            </Link>
                          </div>
                        )}

                        {/* زر العمل المباشر للتقييم */}
                        {isEvalNotif && notification.relatedId && (
                          <div className="shrink-0 pt-2 sm:pt-0 self-end sm:self-center">
                            <Link href={`/requests/${notification.relatedId}/evaluation`} onClick={(e) => e.stopPropagation()}>
                              <Button size="sm" className="gap-1.5 bg-amber-500 hover:bg-amber-600 text-white font-bold shadow-xs text-xs">
                                <Star className="w-3.5 h-3.5 fill-current" />
                                {isEn ? "Evaluate Service" : "تقييم الخدمة"}
                              </Button>
                            </Link>
                          </div>
                        )}

                        {mawasimHref && (
                          <Button asChild size="sm" variant="outline" className="shrink-0 gap-1.5 self-end text-xs sm:self-center">
                            <Link href={mawasimHref} onClick={event => {
                              event.stopPropagation();
                              handleMarkAsRead(notification.id, Boolean(notification.isRead));
                            }}>
                              <MoonStar className="size-3.5" />
                              {isMawasimAssignment ? (isEn ? "View Assignments" : "عرض التكليفات") : isRequester
                                ? (isEn ? "View Mawasim" : "عرض طلبات المواسم")
                                : (isEn ? "View Details" : "عرض التفاصيل")}
                            </Link>
                          </Button>
                        )}

                        {/* زر العمل المباشر الخاص بإشعارات سدانة */}
                        {isSedanaNotif && (
                          <div className="shrink-0 pt-2 sm:pt-0 self-end sm:self-center flex items-center gap-2">
                            {notification.relatedType === "sedana_inquiry" ? (
                              <Link href={isRequester ? "/sedana-request" : "/sedana/inquiries"} onClick={(e) => e.stopPropagation()}>
                                <Button size="sm" variant="outline" className="gap-1.5 text-xs text-cyan-700 dark:text-cyan-300 border-cyan-300 dark:border-cyan-800 hover:bg-cyan-50 dark:hover:bg-cyan-950/40">
                                  <FileSignature className="w-3.5 h-3.5" />
                                  {isEn ? "View Inquiry" : "عرض الاستبيان"}
                                </Button>
                              </Link>
                            ) : notification.relatedType === "sedana_procurement" && notification.relatedId ? (
                              <Link href={`/sedana/procurement/${notification.relatedId}`} onClick={(e) => e.stopPropagation()}>
                                <Button size="sm" variant="outline" className="gap-1.5 text-xs text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40">
                                  <ShoppingCart className="w-3.5 h-3.5" />
                                  {isEn ? "Procurement" : "أمر الشراء والتأمين"}
                                </Button>
                              </Link>
                            ) : notification.relatedId ? (
                              <Link href={isRequester ? `/requests/${notification.relatedId}` : `/sedana/execution?requestId=${notification.relatedId}`} onClick={(e) => e.stopPropagation()}>
                                <Button size="sm" className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs text-xs">
                                  <PackageCheck className="w-3.5 h-3.5" />
                                  {notification.title.includes("شحنة") || notification.title.includes("استلام")
                                    ? (isRequester ? (isEn ? "Confirm Receipt" : "تأكيد الاستلام") : (isEn ? "Track Shipment" : "متابعة الشحنة"))
                                    : (isEn ? "View Details" : "عرض التفاصيل")}
                                </Button>
                              </Link>
                            ) : null}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {data && data.totalPages > 1 && (
                  <EnhancedPagination
                    page={page}
                    totalPages={data.totalPages}
                    onPageChange={(p) => {
                      setPage(p);
                    }}
                    totalItems={data.total}
                    itemsPerPage={limit}
                    itemName={isEn ? "notification" : "إشعار"}
                    itemNamePlural={isEn ? "notifications" : "إشعارات"}
                    isEn={isEn}
                  />
                )}
              </div>
            ) : (
              <div className="p-8 sm:p-12 text-center">
                <Bell className="w-10 h-10 sm:w-12 sm:h-12 text-muted-foreground mx-auto mb-3 sm:mb-4" />
                <p className="text-xs sm:text-sm text-muted-foreground">
                  {isEn ? "No notifications" : "لا توجد إشعارات"}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
