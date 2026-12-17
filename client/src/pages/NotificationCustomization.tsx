import React, { useState, useRef, useEffect, useCallback } from "react";
import { Link } from "wouter";
import DashboardLayout from "@/components/DashboardLayout";
import EnhancedPagination from "@/components/EnhancedPagination";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Bell, Shield, Smartphone, MessageSquare, Mail, Users, Info, ArrowRight, Pencil, X, HeartHandshake, Search, CheckCircle2, XCircle, SlidersHorizontal, Filter, Boxes, Sparkles, Truck, Package } from "lucide-react";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { trpc } from "@/lib/trpc";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogClose } from "@/components/ui/dialog";
import { useUserPermissions } from "@/hooks/usePermission";
import { useAuth } from "@/_core/hooks/useAuth";
import { MAWASIM_APPROVAL_NOTIFICATION_TEMPLATE, MAWASIM_APPROVAL_REVOKED_TEMPLATE, MAWASIM_APPROVAL_REVOKED_TRIGGER, MAWASIM_APPROVAL_TRIGGER } from "@shared/mawasim";
import { MAWASIM_RESCHEDULE_TEMPLATE, MAWASIM_RESCHEDULE_TRIGGER, MAWASIM_SCHEDULE_TRIGGER, mawasimNotificationFallback } from "@shared/mawasim";

const RequestNotificationsTooltip = () => (
  <div className="space-y-3 text-right max-w-sm sm:max-w-md text-foreground" dir="rtl">
    <h4 className="font-bold text-xs sm:text-sm border-b border-border pb-1.5 text-teal-600 dark:text-teal-400">
      إشعارات قسم الطلبات والمساجد وتشمل:
    </h4>
    
    <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1 text-[11px] sm:text-xs">
      <div className="space-y-1">
        <span className="font-bold text-muted-foreground block text-[10px] sm:text-[11px]">
          إشعارات الاستجابة السريعة:
        </span>
        <p className="bg-muted/50 p-2 rounded-lg border-r-4 border-cyan-500 leading-relaxed font-medium">
          تم تكليفك بالطلب رقم REQ-2026-DAA-0140 للاستجابة السريعة
        </p>
      </div>
      
      <div className="space-y-2">
        <span className="font-bold text-muted-foreground block text-[10px] sm:text-[11px]">
          إشعارات الفريق الميداني:
        </span>
        <div className="space-y-1.5">
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-emerald-500">
            <span className="font-semibold block text-emerald-600 dark:text-emerald-400 mb-0.5">إسناد زيارة ميدانية له:</span>
            تم جدولة زيارة ميدانية للطلب رقم REQ-2026-DAA-0140 بتاريخ ٢٥/٦/٢٠٢٦
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-teal-500">
            <span className="font-semibold block text-teal-600 dark:text-teal-400 mb-0.5">إنشاء طلب من مسؤول آخر:</span>
            قام المدير العام عبدالإله المرزوق بإنشاء طلب جديد رقم REQ-2026-DAA-0142
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-blue-500">
            <span className="font-semibold block text-blue-600 dark:text-blue-400 mb-0.5">إنشاء طلب من قبل المستفيد:</span>
            تم إنشاء طلب جديد رقم REQ-2026-BUN-0143 وهو بانتظار المعالجة
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-purple-500">
            <span className="font-semibold block text-purple-600 dark:text-purple-400 mb-0.5">تغيير حالة الطلب للمراجعة الأولية:</span>
            قام المدير العام عبدالإله المرزوق بنقل الطلب رقم REQ-2026-DAA-0142 إلى مرحلة: المراجعة الأولية
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-amber-500">
            <span className="font-semibold block text-amber-600 dark:text-amber-400 mb-0.5">تغيير حالة الطلب للزيارة الميدانية:</span>
            قام المدير العام عبدالإله المرزوق بنقل الطلب رقم REQ-2026-DAA-0142 إلى مرحلة: الزيارة الميدانية
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-indigo-500">
            <span className="font-semibold block text-indigo-600 dark:text-indigo-400 mb-0.5">رفع تقرير الزيارة الميدانية:</span>
            تم رفع تقرير زيارة ميدانية من قبل فريق ميداني جديد للطلب رقم REQ-2026-DAA-0142
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-pink-500">
            <span className="font-semibold block text-pink-600 dark:text-pink-400 mb-0.5">رفع تقرير الاستجابة السريعة:</span>
            تم رفع تقرير الاستجابة السريعة من قبل استجابة سريعة سريعة للطلب رقم REQ-2026-DAA-0142
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-violet-500">
            <span className="font-semibold block text-violet-600 dark:text-violet-400 mb-0.5">تحويل الطلب لمشروع:</span>
            تم تحويل الطلب رقم REQ-2026-DAA-0142 إلى مشروع ويحتاج للتقييم المالي
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-yellow-600">
            <span className="font-semibold block text-yellow-600 dark:text-yellow-400 mb-0.5">تغيير حالة الطلب للتقييم المالي واعتماد العرض:</span>
            قام المدير العام عبدالإله المرزوق بنقل الطلب رقم REQ-2026-DAA-0142 إلى مرحلة: التقييم المالي واعتماد العرض
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-orange-500">
            <span className="font-semibold block text-orange-600 dark:text-orange-400 mb-0.5">تغيير حالة الطلب للتعاقد:</span>
            قام المدير العام عبدالإله المرزوق بنقل الطلب رقم REQ-2026-DAA-0142 إلى مرحلة: التعاقد
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-emerald-600">
            <span className="font-semibold block text-emerald-600 dark:text-emerald-400 mb-0.5">تغيير حالة الطلب للتنفيذ:</span>
            قام المدير العام عبدالإله المرزوق بنقل الطلب رقم REQ-2026-DAA-0142 إلى مرحلة: التنفيذ
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-red-500">
            <span className="font-semibold block text-red-600 dark:text-red-400 mb-0.5">تغيير حالة الطلب للإغلاق:</span>
            قام المدير العام عبدالإله المرزوق بنقل الطلب رقم REQ-2026-DAA-0142 إلى مرحلة: الإغلاق
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-teal-650">
            <span className="font-semibold block text-teal-600 dark:text-teal-400 mb-0.5">تذاكر الدعم الفني:</span>
            وصول تذكرة دعم فني جديدة، تغيير حالة تذكرة الدعم، أو إضافة رد جديد على تذاكر الدعم.
          </div>
          <div className="bg-muted/50 p-2 rounded-lg border-r-4 border-amber-600">
            <span className="font-semibold block text-amber-600 dark:text-amber-400 mb-0.5">استبيانات رضا المستفيدين والتذكير:</span>
            إرسال رابط استبيان قياس الرضا للمستفيدين والداعمين، ورسائل التذكير بالتقييم بعد إغلاق الطلب.
          </div>
        </div>
      </div>
    </div>
  </div>
);

interface NotificationTrigger {
  id: string;
  nameAr: string;
  description: string;
  roles: Record<string, boolean>; // roleId -> active
}

const ChannelToggles = ({
  inApp,
  whatsapp,
  sms,
  email,
  onToggle,
  inherited = { inApp: false, whatsapp: false, sms: false, email: false },
  disabled = false
}: {
  inApp: boolean;
  whatsapp: boolean;
  sms: boolean;
  email: boolean;
  onToggle: (channel: "in_app" | "whatsapp" | "sms" | "email", val: boolean) => void;
  inherited?: { inApp: boolean; whatsapp: boolean; sms: boolean; email: boolean };
  disabled?: boolean;
}) => {
  return (
    <div className={`flex items-center justify-center gap-1 sm:gap-1.5 bg-muted/30 p-1 sm:p-1.5 rounded-lg border border-border/30 w-fit mx-auto lg:mx-auto ${disabled ? "opacity-60" : ""}`}>
      <TooltipProvider delayDuration={200}>
        {/* إشعارات الموقع */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              disabled={disabled}
              onClick={() => !disabled && onToggle("in_app", !inApp)}
              className={`min-h-8 min-w-8 sm:min-h-9 sm:min-w-9 flex items-center justify-center p-1 sm:p-1.5 rounded-md transition-all ${disabled ? "cursor-not-allowed" : "active:scale-95"} ${
                inApp
                  ? "bg-teal-500/10 text-teal-600 dark:text-teal-400 font-semibold"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <Bell className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-[10px] sm:text-xs">
            <span>إشعارات الموقع (In-App){inherited.inApp ? " (مورث من الدور)" : ""}{disabled ? " (غير مصرح بالتعديل)" : ""}</span>
          </TooltipContent>
        </Tooltip>

        {/* واتساب */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              disabled={disabled}
              onClick={() => !disabled && onToggle("whatsapp", !whatsapp)}
              className={`min-h-8 min-w-8 sm:min-h-9 sm:min-w-9 flex items-center justify-center p-1 sm:p-1.5 rounded-md transition-all ${disabled ? "cursor-not-allowed" : "active:scale-95"} ${
                whatsapp
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-[10px] sm:text-xs">
            <span>رسائل الواتساب (WhatsApp){inherited.whatsapp ? " (مورث من الدور)" : ""}{disabled ? " (غير مصرح بالتعديل)" : ""}</span>
          </TooltipContent>
        </Tooltip>

        {/* البريد الإلكتروني */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              disabled={disabled}
              onClick={() => !disabled && onToggle("email", !email)}
              className={`min-h-8 min-w-8 sm:min-h-9 sm:min-w-9 flex items-center justify-center p-1 sm:p-1.5 rounded-md transition-all ${disabled ? "cursor-not-allowed" : "active:scale-95"} ${
                email
                  ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <Mail className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-[10px] sm:text-xs">
            <span>البريد الإلكتروني (Email){inherited.email ? " (مورث من الدور)" : ""}{disabled ? " (غير مصرح بالتعديل)" : ""}</span>
          </TooltipContent>
        </Tooltip>

        {/* الرسائل النصية */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              disabled={disabled}
              onClick={() => !disabled && onToggle("sms", !sms)}
              className={`min-h-8 min-w-8 sm:min-h-9 sm:min-w-9 flex items-center justify-center p-1 sm:p-1.5 rounded-md transition-all ${disabled ? "cursor-not-allowed" : "active:scale-95"} ${
                sms
                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-[10px] sm:text-xs">
            <span>الرسائل النصية (SMS){inherited.sms ? " (مورث من الدور)" : ""}{disabled ? " (غير مصرح بالتعديل)" : ""}</span>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
};

const Pagination = ({
  currentPage,
  totalPages,
  onPageChange
}: {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) => {
  if (totalPages <= 1) return null;
  
  return (
    <EnhancedPagination
      page={currentPage}
      totalPages={totalPages}
      onPageChange={onPageChange}
      itemName="عنصر"
      itemNamePlural="عناصر"
      className="border-t border-border/40 bg-slate-50/30 dark:bg-slate-900/5 px-4 py-3 sm:px-6"
    />
  );
};

export default function NotificationCustomization() {
  const { user } = useAuth();
  const userPermissions = useUserPermissions();
  const effectivePermissions = (userPermissions && userPermissions.length > 0)
    ? userPermissions
    : (user as any)?.permissions || [];

  const hasPerm = (perm: string) => {
    return effectivePermissions.includes(perm) || effectivePermissions.includes("*");
  };

  const canByRole = hasPerm("staff_notifications.by_role");
  const canByDepartment = hasPerm("staff_notifications.by_department") || canByRole;
  const canEditMessageFormats = hasPerm("staff_notifications.edit_message_formats");
  const canByPerson = hasPerm("staff_notifications.by_person");
  const canBeneficiary = hasPerm("staff_notifications.beneficiary");
  const canEditBeneficiaryFormats = hasPerm("staff_notifications.beneficiary_message_formats");

  const canShowRolesTab = canByRole || canByDepartment || canEditMessageFormats;
  const canShowUsersTab = canByPerson;
  const canShowBeneficiaryTab = canBeneficiary || canEditBeneficiaryFormats;

  const availableTabs = [
    ...(canShowRolesTab ? [{ value: "roles", label: "تخصيص حسب الأدوار", icon: Shield }] : []),
    ...(canShowUsersTab ? [{ value: "users", label: "تخصيص حسب الأشخاص", icon: Users }] : []),
    ...(canShowBeneficiaryTab ? [{ value: "beneficiary", label: "إشعارات المستفيد", icon: HeartHandshake }] : []),
  ];

  const [activeTab, setActiveTab] = useState<string>(() => {
    if (canShowRolesTab) return "roles";
    if (canShowUsersTab) return "users";
    if (canShowBeneficiaryTab) return "beneficiary";
    return "roles";
  });

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some(t => t.value === activeTab)) {
      setActiveTab(availableTabs[0].value);
    }
  }, [availableTabs, activeTab]);

  // جلب قائمة الموظفين وتخصيص إشعاراتهم
  const { data: staffUsers, isLoading: isLoadingStaff, refetch: refetchStaff } = trpc.users.getStaffUsers.useQuery();
  // جلب قائمة الأدوار وتخصيص إشعاراتها
  const { data: dbRoles, isLoading: isLoadingRoles, refetch: refetchRoles } = trpc.permissions.getRoles.useQuery();

  const [rolesPage, setRolesPage] = useState(1);
  const [usersPage, setUsersPage] = useState(1);
  const itemsPerPage = 8;

  // الأدوار المفلترة والمصنفة والمقسمة
  const filteredRoles = dbRoles
    ? dbRoles
        .filter(role => role.id !== "service_requester")
        .sort((a, b) => {
          if (a.isSystem && !b.isSystem) return -1;
          if (!a.isSystem && b.isSystem) return 1;
          return 0;
        })
    : [];
  
  const rolesTotalPages = Math.ceil(filteredRoles.length / itemsPerPage);
  const paginatedRoles = filteredRoles.slice(
    (rolesPage - 1) * itemsPerPage,
    rolesPage * itemsPerPage
  );

  // الموظفون المقسمون
  const filteredStaffUsers = staffUsers || [];
  const usersTotalPages = Math.ceil(filteredStaffUsers.length / itemsPerPage);
  const paginatedStaffUsers = filteredStaffUsers.slice(
    (usersPage - 1) * itemsPerPage,
    usersPage * itemsPerPage
  );

  const getRoleChannelState = (roleId: string, category: 'beneficiary' | 'request' | 'financial') => {
    const roleObj = dbRoles?.find(r => r.id === roleId);
    if (!roleObj) return { whatsapp: false, sms: false, email: false };
    
    if (category === 'beneficiary') {
      return {
        whatsapp: !!roleObj.receiveBeneficiaryWhatsapp,
        sms: !!roleObj.receiveBeneficiarySms,
        email: !!roleObj.receiveBeneficiaryEmail,
      };
    }
    if (category === 'request') {
      return {
        whatsapp: !!roleObj.receiveRequestWhatsapp,
        sms: !!roleObj.receiveRequestSms,
        email: !!roleObj.receiveRequestEmail,
      };
    }
    // category === 'financial'
    return {
      whatsapp: !!roleObj.receiveFinancialWhatsapp,
      sms: !!roleObj.receiveFinancialSms,
      email: !!roleObj.receiveFinancialEmail,
    };
  };

  const getUserChannelState = (userId: number, category: 'beneficiary' | 'request' | 'financial') => {
    const userObj = staffUsers?.find(u => u.id === userId);
    const defaultVal = { whatsapp: false, sms: false, email: false, inApp: false, isInherited: { whatsapp: false, sms: false, email: false, inApp: false } };
    if (!userObj) return defaultVal;
    
    const roleObj = dbRoles?.find(r => r.id === userObj.role);
    
    if (category === 'beneficiary') {
      const roleInApp = !!roleObj?.receiveBeneficiaryNotifications;
      const roleWhatsapp = !!roleObj?.receiveBeneficiaryWhatsapp;
      const roleSms = !!roleObj?.receiveBeneficiarySms;
      const roleEmail = !!roleObj?.receiveBeneficiaryEmail;
      
      return {
        inApp: !!userObj.receiveBeneficiaryNotifications || roleInApp,
        whatsapp: !!userObj.receiveBeneficiaryWhatsapp || roleWhatsapp,
        sms: !!userObj.receiveBeneficiarySms || roleSms,
        email: !!userObj.receiveBeneficiaryEmail || roleEmail,
        isInherited: {
          inApp: roleInApp,
          whatsapp: roleWhatsapp,
          sms: roleSms,
          email: roleEmail
        }
      };
    }
    if (category === 'request') {
      const roleInApp = !!roleObj?.receiveRequestNotifications;
      const roleWhatsapp = !!roleObj?.receiveRequestWhatsapp;
      const roleSms = !!roleObj?.receiveRequestSms;
      const roleEmail = !!roleObj?.receiveRequestEmail;
      
      return {
        inApp: !!userObj.receiveRequestNotifications || roleInApp,
        whatsapp: !!userObj.receiveRequestWhatsapp || roleWhatsapp,
        sms: !!userObj.receiveRequestSms || roleSms,
        email: !!userObj.receiveRequestEmail || roleEmail,
        isInherited: {
          inApp: roleInApp,
          whatsapp: roleWhatsapp,
          sms: roleSms,
          email: roleEmail
        }
      };
    }
    // category === 'financial'
    const roleInApp = !!roleObj?.receiveFinancialAndContractNotifications;
    const roleWhatsapp = !!roleObj?.receiveFinancialWhatsapp;
    const roleSms = !!roleObj?.receiveFinancialSms;
    const roleEmail = !!roleObj?.receiveFinancialEmail;
    
    return {
      inApp: !!userObj.receiveFinancialAndContractNotifications || roleInApp,
      whatsapp: !!userObj.receiveFinancialWhatsapp || roleWhatsapp,
      sms: !!userObj.receiveFinancialSms || roleSms,
      email: !!userObj.receiveFinancialEmail || roleEmail,
      isInherited: {
        inApp: roleInApp,
        whatsapp: roleWhatsapp,
        sms: roleSms,
        email: roleEmail
      }
    };
  };

  const utils = trpc.useUtils();

  // مؤقتات لإعادة الجلب المؤجلة (Debounce) لمنع تضارب الطلبات عند التفعيل المتزامن
  const roleRefetchTimer = useRef<NodeJS.Timeout | null>(null);
  const userRefetchTimer = useRef<NodeJS.Timeout | null>(null);
  const triggerRefetchTimer = useRef<NodeJS.Timeout | null>(null);

  const debouncedRefetchRoles = useCallback(() => {
    if (roleRefetchTimer.current) clearTimeout(roleRefetchTimer.current);
    roleRefetchTimer.current = setTimeout(() => {
      refetchRoles();
    }, 600);
  }, [refetchRoles]);

  const debouncedRefetchStaff = useCallback(() => {
    if (userRefetchTimer.current) clearTimeout(userRefetchTimer.current);
    userRefetchTimer.current = setTimeout(() => {
      refetchStaff();
    }, 600);
  }, [refetchStaff]);

  const updateRoleChannelSettingMutation = trpc.permissions.updateRoleChannelSetting.useMutation({
    onSuccess: () => {
      debouncedRefetchRoles();
      toast.success("تم تحديث إعدادات الرسائل بنجاح", { id: "notif-channel-setting" });
    },
    onError: (err) => {
      refetchRoles();
      const msg = err.message || "";
      toast.error(/unexpect|<|token|json/i.test(msg) ? "حدث خطأ حاول مرة أخرى" : (msg || "حدث خطأ حاول مرة أخرى"), { id: "notif-channel-setting" });
    }
  });

  const updateUserChannelSettingMutation = trpc.users.updateUserChannelSetting.useMutation({
    onSuccess: () => {
      debouncedRefetchStaff();
      toast.success("تم تحديث إعدادات الرسائل بنجاح", { id: "notif-channel-setting" });
    },
    onError: (err) => {
      refetchStaff();
      const msg = err.message || "";
      toast.error(/unexpect|<|token|json/i.test(msg) ? "حدث خطأ حاول مرة أخرى" : (msg || "حدث خطأ حاول مرة أخرى"), { id: "notif-channel-setting" });
    }
  });

  const handleToggleRoleChannel = (
    roleId: string,
    category: 'beneficiary' | 'request' | 'financial',
    channel: 'in_app' | 'whatsapp' | 'sms' | 'email',
    val: boolean
  ) => {
    if (!canByRole) {
      toast.error("ليس لديك صلاحية تعديل قنوات الإشعارات للأدوار");
      return;
    }
    const fieldMap = {
      beneficiary: {
        in_app: "receiveBeneficiaryNotifications",
        email: "receiveBeneficiaryEmail",
        whatsapp: "receiveBeneficiaryWhatsapp",
        sms: "receiveBeneficiarySms"
      },
      request: {
        in_app: "receiveRequestNotifications",
        email: "receiveRequestEmail",
        whatsapp: "receiveRequestWhatsapp",
        sms: "receiveRequestSms"
      },
      financial: {
        in_app: "receiveFinancialAndContractNotifications",
        email: "receiveFinancialEmail",
        whatsapp: "receiveFinancialWhatsapp",
        sms: "receiveFinancialSms"
      }
    } as const;
    const field = fieldMap[category][channel];

    // تحديث تفاؤلي فوري في الـ Cache لتبديل المفتاح فوراً بدون بطء
    utils.permissions.getRoles.setData(undefined, (old: any) => {
      if (!Array.isArray(old)) return old;
      return old.map((r: any) => r.id === roleId ? { ...r, [field]: val } : r);
    });

    updateRoleChannelSettingMutation.mutate({
      roleId,
      category,
      channel,
      enabled: val
    });
  };

  const handleToggleUserChannel = (
    userId: number,
    category: 'beneficiary' | 'request' | 'financial',
    channel: 'in_app' | 'whatsapp' | 'sms' | 'email',
    val: boolean
  ) => {
    if (!canByPerson) {
      toast.error("ليس لديك صلاحية تعديل قنوات الإشعارات للأشخاص");
      return;
    }
    const fieldMap = {
      beneficiary: {
        in_app: "receiveBeneficiaryNotifications",
        email: "receiveBeneficiaryEmail",
        whatsapp: "receiveBeneficiaryWhatsapp",
        sms: "receiveBeneficiarySms"
      },
      request: {
        in_app: "receiveRequestNotifications",
        email: "receiveRequestEmail",
        whatsapp: "receiveRequestWhatsapp",
        sms: "receiveRequestSms"
      },
      financial: {
        in_app: "receiveFinancialAndContractNotifications",
        email: "receiveFinancialEmail",
        whatsapp: "receiveFinancialWhatsapp",
        sms: "receiveFinancialSms"
      }
    } as const;
    const field = fieldMap[category][channel];

    // تحديث تفاؤلي فوري في الـ Cache لتبديل المفتاح فوراً بدون بطء
    utils.users.getStaffUsers.setData(undefined, (old: any) => {
      if (!Array.isArray(old)) return old;
      return old.map((u: any) => u.id === userId ? { ...u, [field]: val } : u);
    });

    updateUserChannelSettingMutation.mutate({
      userId,
      category,
      channel,
      enabled: val
    });
  };

  // الأدوار المتاحة في النظام لتخصيص الإشعارات
  const roles = [
    { id: "super_admin", nameAr: "المدير العام", color: "bg-red-500/10 text-red-500 border-red-500/20" },
    { id: "system_admin", nameAr: "مدير النظام", color: "bg-orange-500/10 text-orange-500 border-orange-500/20" },
    { id: "projects_office", nameAr: "مكتب المشاريع", color: "bg-blue-500/10 text-blue-500 border-blue-500/20" },
    { id: "field_team", nameAr: "الفريق الميداني", color: "bg-green-500/10 text-green-500 border-green-500/20" },
    { id: "quick_response", nameAr: "الاستجابة السريعة", color: "bg-cyan-500/10 text-cyan-500 border-cyan-500/20" },
    { id: "financial_manager", nameAr: "الإدارة المالية", color: "bg-amber-500/10 text-amber-500 border-amber-500/20" },
  ];



  // المشغلات والأحداث التلقائية الخاصة بالمستفيد (طالب الخدمة)
  const BENEFICIARY_NOTIFICATION_TRIGGERS = [
    // === الحساب والتسجيل ===
    {
      id: "beneficiary_account_approved",
      category: "account",
      categoryNameAr: "الحساب والتسجيل",
      nameAr: "اعتماد وقبول حساب المستفيد",
      description: "إشعار المستفيد عند قيام الإدارة بالموافقة على تسجيل حسابه وتفعيله في البوابة",
      defaultTemplate: "أهلاً بك {اسم_المستفيد}، تم اعتماد حسابك بنجاح في بوابة تمام. يمكنك الآن تسجيل الدخول وتقديم الطلبات.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" }
      ]
    },
    {
      id: "beneficiary_account_suspended",
      category: "account",
      categoryNameAr: "الحساب والتسجيل",
      nameAr: "تعليق أو رفض حساب المستفيد",
      description: "إشعار المستفيد في حال تم تعليق حسابه أو رفضه من قبل الإدارة",
      defaultTemplate: "مرحباً {اسم_المستفيد}، نود إعلامك بأنه تم تغيير حالة حسابك في بوابة تمام إلى: معلق. للتواصل والاستفسار يرجى مراسلة الدعم الفني.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" }
      ]
    },
    {
      id: "beneficiary_registration_notes",
      category: "account",
      categoryNameAr: "الحساب والتسجيل",
      nameAr: "إرسال ملاحظات تدقيق على بيانات التسجيل",
      description: "إشعار المستفيد بوجود نواقص أو ملاحظات على ملف تسجيله وطلب استكمالها",
      defaultTemplate: "مرحباً {اسم_المستفيد}، توجد ملاحظات على بيانات تسجيل حسابك: {الملاحظات}. يرجى تحديث بياناتك في أقرب وقت.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{الملاحظات}", nameAr: "الملاحظات" }
      ]
    },

    // === المساجد ===
    {
      id: "beneficiary_mosque_created",
      category: "mosque",
      categoryNameAr: "المساجد",
      nameAr: "تأكيد إضافة مسجد جديد",
      description: "إشعار تأكيد للمستفيد عند قيامه بإضافة مسجد جديد في النظام وهو قيد المراجعة",
      defaultTemplate: "تم تسجيل {اسم_المسجد} بنجاح، وهو الآن قيد المراجعة والتدقيق من قبل الإدارة.",
      variables: [
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "beneficiary_mosque_approved",
      category: "mosque",
      categoryNameAr: "المساجد",
      nameAr: "اعتماد وقبول طلب تسجيل المسجد",
      description: "إشعار المستفيد عند قيام الإدارة بالموافقة على اعتماد مسجده المسجل",
      defaultTemplate: "تم قبول واعتماد طلب تسجيل {اسم_المسجد}. يمكنك الآن تقديم طلبات الخدمات الخاصة به.",
      variables: [
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "beneficiary_mosque_rejected",
      category: "mosque",
      categoryNameAr: "المساجد",
      nameAr: "رفض طلب تسجيل المسجد",
      description: "إشعار المستفيد في حال رفض طلب تسجيل المسجد مع ذكر السبب",
      defaultTemplate: "نعتذر منك، تم رفض طلب تسجيل {اسم_المسجد} بسبب: {السبب}. يمكنك مراجعة البيانات وتقديم الطلب مجدداً.",
      variables: [
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{السبب}", nameAr: "سبب الرفض" }
      ]
    },

    // === الطلبات والمراحل ===
    {
      id: "beneficiary_request_created",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "تأكيد استلام طلب خدمة جديد",
      description: "إشعار تأكيد فوري للمستفيد عند تقديم طلب خدمة جديد لمسجده",
      defaultTemplate: "تم استلام طلبك رقم {رقم_الطلب} لـ {اسم_المسجد} بنجاح، وهو الآن قيد المراجعة والتدقيق.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "beneficiary_request_status_changed",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "تحديث عام لحالة الطلب",
      description: "إشعار المستفيد عند أي تغيير عام يطرأ على مسار أو حالة طلبه",
      defaultTemplate: "تم تحديث حالة طلبك رقم {رقم_الطلب} إلى: {المرحلة_الجديدة}",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{المرحلة_الجديدة}", nameAr: "الحالة / المرحلة الجديدة" }
      ]
    },
    {
      id: "beneficiary_stage_initial_review",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "انتقال الطلب لمرحلة المراجعة الأولية",
      description: "إشعار المستفيد ببدء دراسة طلبه والتدقيق المكتبي في التفاصيل",
      defaultTemplate: "تم نقل طلبك رقم {رقم_الطلب} إلى مرحلة: المراجعة الأولية وجارٍ دراسة البيانات المرفقة.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_stage_field_visit",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "انتقال الطلب لمرحلة الزيارة الميدانية",
      description: "إشعار المستفيد بأن طلبه تأهل لمرحلة المعاينة الميدانية",
      defaultTemplate: "تم نقل طلبك رقم {رقم_الطلب} إلى مرحلة: الزيارة الميدانية وسيتم التنسيق معكم للمعاينة.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_field_visit_scheduled",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "جدولة موعد الزيارة الميدانية للمسجد",
      description: "إشعار المستفيد بالموعد المحدد لمعاينة الفريق الميداني للمسجد",
      defaultTemplate: "تم تحديد موعد الزيارة الميدانية للطلب رقم {رقم_الطلب} بتاريخ {تاريخ_الزيارة}. نرجو التواجد أو التنسيق مع الفريق.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{تاريخ_الزيارة}", nameAr: "تاريخ الزيارة" }
      ]
    },
    {
      id: "beneficiary_field_visit_completed",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "اكتمال تقرير المعاينة الميدانية",
      description: "إشعار المستفيد بانتهاء الفريق الميداني من إعداد ورفع تقرير الزيارة",
      defaultTemplate: "تم إكمال تقرير المعاينة الميدانية لطلبك رقم {رقم_الطلب} بنجاح وجارٍ استكمال الإجراءات الفنية.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_technical_eval_convert_to_project",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "التقييم الفني: اعتماد الطلب وتحويله لمشروع",
      description: "إشعار المستفيد باعتماد نتائج التقييم الفني لطلبه وتحويله إلى مشروع للبدء بإعداد جدول الكميات",
      defaultTemplate: "تم اعتماد طلبك رقم {رقم_الطلب} وتحويله إلى مشروع",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_technical_eval_quick_response",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "التقييم الفني: تحويل الطلب للاستجابة السريعة",
      description: "إشعار المستفيد بتوجيه طلبه إلى مسار الاستجابة السريعة للتدخل الفوري",
      defaultTemplate: "تم تحويل طلبك رقم {رقم_الطلب} لفريق الاستجابة السريعة",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_technical_eval_convert_to_donation",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "التقييم الفني: تحويل الطلب لفرصة تبرع",
      description: "إشعار المستفيد باعتماد طلبه وتحويله إلى فرصة تبرع لجمع المبالغ المخصصة",
      defaultTemplate: "تم اعتماد طلبك رقم {رقم_الطلب} وتحويله إلى فرصة تبرع",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_technical_eval_suspend",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "التقييم الفني: تعليق الطلب مؤقتاً",
      description: "إشعار المستفيد بتعليق طلبه مؤقتاً بعد المعاينة الميدانية والتقييم الفني",
      defaultTemplate: "تم تعليق طلبك رقم {رقم_الطلب} مؤقتاً",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_technical_eval_apologize",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "التقييم الفني: الاعتذار عن تنفيذ الطلب",
      description: "إشعار المستفيد بالاعتذار عن تنفيذ الطلب بعد المعاينة والتقييم الفني",
      defaultTemplate: "نعتذر عن عدم إمكانية تنفيذ طلبك رقم {رقم_الطلب}",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_quick_response_completed",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "إنجاز أعمال الاستجابة السريعة",
      description: "إشعار المستفيد بانتهاء وتوثيق أعمال الاستجابة السريعة الطارئة لمسجده",
      defaultTemplate: "تم إنجاز أعمال تقرير الاستجابة السريعة للطلب رقم {رقم_الطلب} بنجاح.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_stage_financial_eval",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "انتقال الطلب لمرحلة التقييم المالي واعتماد العروض",
      description: "إشعار المستفيد ببدء تسعير وتجهيز العروض المالية للمشروع",
      defaultTemplate: "تم نقل طلبك رقم {رقم_الطلب} إلى مرحلة: التقييم المالي واعتماد العرض لدراسة التكاليف والمواصفات.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_financial_approved",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "الموافقة والاعتماد المالي للمشروع",
      description: "إشعار المستفيد باعتماد الميزانية وتخصيص التمويل للبدء بالتعاقد",
      defaultTemplate: "بشرى سارة: تم اعتماد التقييم المالي لطلبك رقم {رقم_الطلب} وجارٍ التجهيز لمرحلة التعاقد والتنفيذ.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_stage_contracting",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "انتقال الطلب لمرحلة التعاقد وتعميد المقاول",
      description: "إشعار المستفيد ببدء إجراءات التعاقد مع الجهة المنفذة المعتمدة",
      defaultTemplate: "تم نقل طلبك رقم {رقم_الطلب} إلى مرحلة: التعاقد وتعميد المقاول المنفذ للبدء بالأعمال.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_stage_execution",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "بدء مرحلة التنفيذ الميداني للمشروع",
      description: "إشعار المستفيد بانطلاق أعمال الصيانة أو الترميم في المسجد ميدانياً",
      defaultTemplate: "تم البدء في مرحلة التنفيذ الفعلي للأعمال في مسجدك للطلب رقم {رقم_الطلب}.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_stage_handover",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "الانتقال إلى مرحلة التسليم النهائي للمشروع",
      description: "إشعار المستفيد بالانتقال إلى مرحلة التسليم النهائي وجاهزية المسجد للاستلام بعد اكتمال أعمال التنفيذ",
      defaultTemplate: "تم الانتهاء من أعمال التنفيذ والانتقال إلى مرحلة التسليم النهائي لطلبك رقم {رقم_الطلب}.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{عنوان_المشروع}", nameAr: "عنوان المشروع" }
      ]
    },
    {
      id: "beneficiary_stage_closed",
      category: "request",
      categoryNameAr: "الطلبات والمراحل",
      nameAr: "إغلاق الطلب واكتمال الخدمة نهائياً",
      description: "إشعار المستفيد باكتمال كافة مراحل العمل وإغلاق الطلب بنجاح",
      defaultTemplate: "تم إغلاق الطلب رقم {رقم_الطلب} بنجاح بعد اكتمال كافة الأعمال الميدانية والموافقات. نسأل الله أن يتقبل من الجميع.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },

    // === طلبات الاستثناء ===
    {
      id: "beneficiary_exception_submitted",
      category: "exceptions",
      categoryNameAr: "طلبات الاستثناء",
      nameAr: "تأكيد تقديم طلب استثناء",
      description: "إشعار تأكيد للمستفيد عند رفعه طلب استثناء لتقديم طلب إضافي",
      defaultTemplate: "تم استلام طلب الاستثناء الخاص بك بنجاح، وهو الآن بانتظار المراجعة والاعتماد من الإدارة.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" }
      ]
    },
    {
      id: "beneficiary_exception_approved",
      category: "exceptions",
      categoryNameAr: "طلبات الاستثناء",
      nameAr: "قبول واعتماد طلب الاستثناء",
      description: "إشعار المستفيد بالموافقة على طلب الاستثناء الخاص به وإمكانية المتابعة",
      defaultTemplate: "يسرنا إبلاغك بأنه تمت الموافقة على طلب الاستثناء المقدم من قبلك. يمكنك الآن متابعة إجراءاتك.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" }
      ]
    },
    {
      id: "beneficiary_exception_rejected",
      category: "exceptions",
      categoryNameAr: "طلبات الاستثناء",
      nameAr: "رفض طلب الاستثناء",
      description: "إشعار المستفيد في حال تعذر الموافقة على طلب الاستثناء مع توضيح السبب",
      defaultTemplate: "نعتذر منك، تم رفض طلب الاستثناء المقدم من قبلك بسبب: {السبب}. نسعد بتواصلك في حال وجود استفسارات.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{السبب}", nameAr: "سبب الرفض" }
      ]
    },

    // === الاستبيانات والتقييم ===
    {
      id: "beneficiary_survey_evaluation",
      category: "surveys",
      categoryNameAr: "الاستبيانات والتقييم",
      nameAr: "طلب تقييم رضا المستفيد بعد اكتمال الطلب",
      description: "دعوة المستفيد لتقييم جودة الخدمة المنفذة لمسجده وإبداء رأيه وملاحظاته",
      defaultTemplate: "السلام عليكم {اسم_المستفيد}، نرجو التكرم بتقييم مستوى الخدمة المقدمة لـ {اسم_المسجد} للطلب رقم {رقم_الطلب} عبر الرابط المرفق.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{رابط_الاستبيان}", nameAr: "رابط التقييم" }
      ]
    },
    {
      id: "beneficiary_survey_reminder",
      category: "surveys",
      categoryNameAr: "الاستبيانات والتقييم",
      nameAr: "الرسالة التذكيرية لتقييم رضا المستفيد",
      description: "رسالة تذكيرية لطيفة للمستفيد الذي لم يستكمل تقييم الرضا بعد إغلاق الطلب",
      defaultTemplate: "تذكير: نود مشاركتكم في تقييم الخدمة لـ {اسم_المسجد} للطلب رقم {رقم_الطلب} لتطوير خدماتنا ومساعدتنا على التحسين المستمر.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{رابط_الاستبيان}", nameAr: "رابط التقييم" }
      ]
    },

    // === مشغلات برنامج سدانة للمستفيد ===
    {
      id: "beneficiary_sedana_inquiry_approved",
      category: "sedana",
      categoryNameAr: "برنامج سدانة",
      nameAr: "اعتماد استبيان الاحتياج",
      description: "إشعار إمام المسجد باعتماد وتأهيل مسجده لبرنامج سدانة وتوقيع الاتفاقية",
      defaultTemplate: "مرحباً {اسم_المستفيد}، يسرنا إبلاغك باعتماد تأهيل {اسم_المسجد} لبرنامج سدانة. يمكنك الآن الدخول وتوقيع الاتفاقية وتقديم طلب الاحتياج السنوي.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "beneficiary_sedana_inquiry_rejected",
      category: "sedana",
      categoryNameAr: "برنامج سدانة",
      nameAr: "تحديث وتوجيه بشأن استبيان الاحتياج",
      description: "إشعار إمام المسجد بنتائج مراجعة استبيان سدانة وتوجيه الفريق",
      defaultTemplate: "مرحباً {اسم_المستفيد}، نود إفادتك بأنه تمت مراجعة استبيان {اسم_المسجد}: {السبب}",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{السبب}", nameAr: "السبب أو التوجيه" }
      ]
    },
    {
      id: "beneficiary_sedana_evaluation_approved",
      category: "sedana",
      categoryNameAr: "برنامج سدانة",
      nameAr: "اعتماد دراسة وتدقيق الاحتياج السنوي",
      description: "إشعار المستفيد باعتماد سلة الاحتياج ومعدلات التوريد الدوري لمسجده",
      defaultTemplate: "السلام عليكم {اسم_المستفيد}، تم تدقيق واعتماد سلة الاحتياج السنوي ومعدلات التوريد الدوري لـ {اسم_المسجد} للطلب رقم {رقم_الطلب}.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_sedana_procurement_approved",
      category: "sedana",
      categoryNameAr: "برنامج سدانة",
      nameAr: "اعتماد مسار تأمين المستلزمات",
      description: "إشعار المستفيد باكتمال إجراءات التأمين والانتقال للتشغيل والتنفيذ",
      defaultTemplate: "تم اعتماد مسار تأمين مستلزمات سدانة لطلبك رقم {رقم_الطلب} والانتقال لمرحلة التشغيل والتنفيذ الميداني.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "beneficiary_sedana_outbound_dispatched",
      category: "sedana",
      categoryNameAr: "برنامج سدانة",
      nameAr: "انطلاق وجدولة شحنة المستلزمات",
      description: "إشعار إمام المسجد بجدولة وتجهيز شحنة المواد النظافة والتعطير في طريقها للمسجد",
      defaultTemplate: "السلام عليكم {اسم_المستفيد}، تم تجهيز وجدولة شحنة مستلزمات سدانة رقم \"{رقم_الشحنة}\" لـ {اسم_المسجد} بتاريخ {تاريخ_التسليم}. يرجى التكرم بالاستلام والتأكيد فور وصولها.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{رقم_الشحنة}", nameAr: "رقم الشحنة" },
        { placeholder: "{تاريخ_التسليم}", nameAr: "تاريخ التسليم" }
      ]
    },
    {
      id: "beneficiary_sedana_delivery_confirmed",
      category: "sedana",
      categoryNameAr: "برنامج سدانة",
      nameAr: "شكر وتوثيق استلام الشحنة",
      description: "رسالة شكر وتوثيق للمستفيد بعد توقيعه وتأكيده استلام شحنة المواد",
      defaultTemplate: "شكراً لتعاونكم إمام {اسم_المسجد}، تم توثيق استلام شحنة مستلزمات سدانة رقم \"{رقم_الشحنة}\" بنجاح وتقييمكم المعتمد. نسأل الله أن يتقبل من الجميع.",
      variables: [
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{رقم_الشحنة}", nameAr: "رقم الشحنة" }
      ]
    },
    {
      id: "beneficiary_sedana_cycle_reminder",
      category: "sedana",
      categoryNameAr: "برنامج سدانة",
      nameAr: "تذكير بموعد الدفعة الدورية القادمة",
      description: "إشعار المستفيد باقتراب موعد استحقاق التوريد الدوري الجديد للمسجد",
      defaultTemplate: "السلام عليكم {اسم_المستفيد}، نود إحاطتكم باقتراب موعد استحقاق الدفعة القادمة من مستلزمات النظافة والتعطير لـ {اسم_المسجد}.",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "beneficiary_sedana_handover",
      category: "sedana",
      categoryNameAr: "برنامج سدانة",
      nameAr: "اكتمال التوريدات والتشغيل النهائي",
      description: "إشعار المستفيد باستيفاء كافة بنود التوريد ونقل الطلب لمرحلة التسليم النهائي",
      defaultTemplate: "تم الانتهاء من أعمال التوريد والتشغيل والانتقال لمرحلة التسليم النهائي للطلب رقم {رقم_الطلب} لـ {اسم_المسجد}.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },

    // === مشغلات برنامج مواسم للمستفيد ===
    {
      id: "beneficiary_mawasim_request_submitted",
      category: "mawasim",
      categoryNameAr: "برنامج مواسم",
      nameAr: "إشعار عند إرسال طلب برنامج مواسم",
      description: "إشعار تأكيد للمستفيد فور إرسال طلب جديد في برنامج مواسم",
      defaultTemplate: "تم استلام طلبك في برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد} ({اسم_الموسم}) وهو قيد المراجعة.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{اسم_الموسم}", nameAr: "اسم الموسم" }
      ]
    },
    {
      id: MAWASIM_APPROVAL_TRIGGER,
      category: "mawasim",
      categoryNameAr: "برنامج مواسم",
      nameAr: "قبول واعتماد طلب برنامج مواسم (كلي أو جزئي)",
      description: "إشعار المستفيد بالخدمات المعتمدة وكميات كل خدمة في برنامج مواسم مع الملاحظات",
      defaultTemplate: MAWASIM_APPROVAL_NOTIFICATION_TEMPLATE,
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{الخدمات_المعتمدة}", nameAr: "الخدمات المعتمدة مع كمياتها ووحداتها" },
        { placeholder: "{تفاصيل_الجدولة}", nameAr: "تفاصيل جدولة التنفيذ" },
        { placeholder: "{السبب}", nameAr: "السبب / الملاحظة" }
      ]
    },
    {
      id: MAWASIM_APPROVAL_REVOKED_TRIGGER,
      category: "mawasim",
      categoryNameAr: "برنامج مواسم",
      nameAr: "إلغاء اعتماد طلب برنامج مواسم",
      description: "إشعار المستفيد بإلغاء اعتماد الخدمات وإعادة الطلب للمراجعة",
      defaultTemplate: MAWASIM_APPROVAL_REVOKED_TEMPLATE,
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: MAWASIM_SCHEDULE_TRIGGER,
      category: "mawasim",
      categoryNameAr: "برنامج مواسم",
      nameAr: "تحديد موعد وتكليف تنفيذ خدمات برنامج مواسم",
      description: "إشعار المستفيد/الإمام عند جدولة موعد وفترة تنفيذ خدمة معتمدة وإصدار أمر العمل",
      defaultTemplate: "تم تحديد موعد تنفيذ خدمات طلب برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد} بتاريخ {موعد_التنفيذ} — {الفترة_الزمنية}.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{موعد_التنفيذ}", nameAr: "موعد التنفيذ" },
        { placeholder: "{الفترة_الزمنية}", nameAr: "الفترة الزمنية" }
      ]
    },
    {
      id: MAWASIM_RESCHEDULE_TRIGGER,
      category: "mawasim",
      categoryNameAr: "برنامج مواسم",
      nameAr: "تعديل موعد تنفيذ خدمات برنامج مواسم",
      description: "إشعار المستفيد بالموعد الجديد بعد إعادة الجدولة",
      defaultTemplate: MAWASIM_RESCHEDULE_TEMPLATE,
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{الموعد_الجديد}", nameAr: "الموعد الجديد" },
      ],
    },
    {
      id: "beneficiary_mawasim_request_rejected",
      category: "mawasim",
      categoryNameAr: "برنامج مواسم",
      nameAr: "رفض طلب برنامج مواسم مع السبب",
      description: "إشعار المستفيد عند رفض الإدارة أو الاعتذار عن طلب برنامج مواسم مع ذكر السبب",
      defaultTemplate: "نعتذر عن عدم إمكانية تنفيذ طلب برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد} بسبب: {السبب}.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{السبب}", nameAr: "سبب الرفض" }
      ]
    }
  ];

  // المشغلات/الأحداث التفصيلية التي ترسل إشعارات مع القوالب والمتغيرات (للأدوار والموظفين)
  const NOTIFICATION_TRIGGERS = [
    {
      id: "notes_response_submitted",
      category: "request",
      nameAr: "تقديم رد من المستفيد على الملاحظات/الرفض",
      description: "قام المستفيد بتقديم رد كتابي أو رفع المرفق المطلوب لحسابه",
      defaultTemplate: "قام المستفيد {اسم_المستفيد} بتقديم رد على الملاحظات للطلب رقم {رقم_الطلب}",
      variables: [
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم المستفيد" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "exception_request_submitted",
      category: "request",
      nameAr: "تقديم طلب استثناء جديد من الإمام",
      description: "قام الإمام بتقديم طلب استثناء لتقديم طلب جديد بالرغم من وجود طلب معلق",
      defaultTemplate: "قام الإمام {اسم_الإمام} بتقديم طلب استثناء للطلب رقم {رقم_الطلب}",
      variables: [
        { placeholder: "{اسم_الإمام}", nameAr: "اسم الإمام" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "mosque_created",
      category: "request",
      nameAr: "إضافة مسجد جديد بانتظار الموافقة",
      description: "تم إضافة مسجد جديد وهو بانتظار الموافقة",
      defaultTemplate: "تم تسجيل {اسم_المسجد} وهو بانتظار الموافقة",
      variables: [
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "mosque_approved",
      category: "request",
      nameAr: "قبول طلب تسجيل مسجد",
      description: "تم قبول طلب تسجيل المسجد الخاص بك: مسجد رحمان",
      defaultTemplate: "تم قبول طلب تسجيل {اسم_المسجد}",
      variables: [
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "request_created_admin",
      category: "request",
      nameAr: "إنشاء طلب من مسؤول آخر",
      description: "قام المدير العام عبدالإله المرزوق بإنشاء طلب جديد رقم...",
      defaultTemplate: "قام المسؤول {اسم_المسؤول} بإنشاء طلب جديد رقم {رقم_الطلب}",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "request_created_beneficiary",
      category: "request",
      nameAr: "إنشاء طلب من قبل المستفيد",
      description: "تم إنشاء طلب جديد وهو بانتظار المعالجة",
      defaultTemplate: "تم إنشاء طلب جديد رقم {رقم_الطلب} وهو بانتظار المعالجة",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "stage_initial_review",
      category: "request",
      nameAr: "تغير حالة الطلب لـ المراجعة الأولية",
      description: "قام المسؤول بنقل الطلب إلى مرحلة: المراجعة الأولية",
      defaultTemplate: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: المراجعة الأولية",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "stage_field_visit",
      category: "request",
      nameAr: "تغير حالة الطلب لـ الزيارة الميدانية",
      description: "قام المسؤول بنقل الطلب إلى مرحلة: الزيارة الميدانية",
      defaultTemplate: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: الزيارة الميدانية",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "field_visit_report_submitted",
      category: "request",
      nameAr: "رفع تقرير الزيارة الميدانية من قبل فريق الزيارة الميدانية",
      description: "تم رفع تقرير زيارة ميدانية من قبل فريق ميداني جديد",
      defaultTemplate: "تم رفع تقرير زيارة ميدانية من قبل الفريق الميداني للطلب رقم {رقم_الطلب}",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "quick_report_submitted",
      category: "request",
      nameAr: "رفع تقرير الاستجابة السريعة من قبل فريق الاستجابة السريعة",
      description: "تم رفع تقرير الاستجابة السريعة من قبل فريق الاستجابة السريعة",
      defaultTemplate: "تم رفع تقرير الاستجابة السريعة للطلب رقم {رقم_الطلب}",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "converted_to_project",
      category: "request",
      nameAr: "تحويل الطلب لمشروع",
      description: "تم تحويل الطلب إلى مشروع ويحتاج للتقييم المالي",
      defaultTemplate: "تم تحويل الطلب رقم {رقم_الطلب} إلى مشروع ويحتاج للتقييم المالي",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "stage_financial_eval",
      category: "request",
      nameAr: "تغير حالة الطلب لـ التقييم المالي واعتماد العرض",
      description: "قام المسؤول بنقل الطلب إلى مرحلة: التقييم المالي واعتماد العرض",
      defaultTemplate: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: التقييم المالي واعتماد العرض",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "stage_contracting",
      category: "request",
      nameAr: "تغير حالة الطلب لـ التعاقد",
      description: "قام المسؤول بنقل الطلب إلى مرحلة: التعاقد",
      defaultTemplate: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: التعاقد",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "stage_execution",
      category: "request",
      nameAr: "تغير حالة الطلب لـ التنفيذ",
      description: "قام المسؤول بنقل الطلب إلى مرحلة: التنفيذ",
      defaultTemplate: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: التنفيذ",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "stage_closed",
      category: "request",
      nameAr: "تغير حالة الطلب لـ الإغلاق",
      description: "قام المسؤول بنقل الطلب إلى مرحلة: الإغلاق",
      defaultTemplate: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: الإغلاق",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "support_ticket_created",
      category: "request",
      nameAr: "اشعار وصول تذكرة دعم",
      description: "قام المسؤول محمد بإضافة رد جديد على تذكرة الدعم رقم #7",
      defaultTemplate: "تم إنشاء تذكرة دعم فني جديدة رقم #{رقم_التذكرة}",
      variables: [
        { placeholder: "{رقم_التذكرة}", nameAr: "رقم التذكرة" }
      ]
    },
    {
      id: "support_ticket_status_changed",
      category: "request",
      nameAr: "اشعار تغير حالة التذكرة",
      description: "تم تغيير حالة تذكرة الدعم رقم #7 إلى: تحتاج توضيح",
      defaultTemplate: "تم تغيير حالة تذكرة الدعم رقم #{رقم_التذكرة} إلى: {الحالة_الجديدة}",
      variables: [
        { placeholder: "{رقم_التذكرة}", nameAr: "رقم التذكرة" },
        { placeholder: "{الحالة_الجديدة}", nameAr: "الحالة الجديدة" }
      ]
    },
    {
      id: "support_ticket_reply_added",
      category: "request",
      nameAr: "اشعار رد عالتذكرة",
      description: "قام مدير النظام بإضافة رد جديد على تذكرة الدعم الخاصة بك رقم #7",
      defaultTemplate: "قام المسؤول {اسم_المرسل} بإضافة رد جديد على تذكرة الدعم رقم #{رقم_التذكرة}",
      variables: [
        { placeholder: "{اسم_المرسل}", nameAr: "اسم المرسل" },
        { placeholder: "{رقم_التذكرة}", nameAr: "رقم التذكرة" }
      ]
    },
    {
      id: "supplier_created",
      category: "financial",
      nameAr: "إضافة مورد جديد",
      description: 'تم تسجيل مورد جديد في البوابة: "محمد الأشعري" وهو بانتظار المراجعة والاعتماد',
      defaultTemplate: "تم تسجيل مورد جديد في البوابة: \"{اسم_المورد}\" وهو بانتظار المراجعة والاعتماد",
      variables: [
        { placeholder: "{اسم_المورد}", nameAr: "اسم المورد" }
      ]
    },
    {
      id: "supplier_approved",
      category: "financial",
      nameAr: "اعتماد مورد",
      description: 'قام المسؤول عبدالإله المرزوق باعتماد المورد: "محمد الأشعري" بنجاح',
      defaultTemplate: "قام المسؤول {اسم_المسؤول} باعتماد المورد: \"{اسم_المورد}\" بنجاح",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{اسم_المورد}", nameAr: "اسم المورد" }
      ]
    },
    {
      id: "supplier_rejected",
      category: "financial",
      nameAr: "رفض مورد",
      description: 'قام المسؤول عبدالإله المرزوق برفض المورد: "محمد الأشعري" بسبب: عدم الالتزام',
      defaultTemplate: "قام المسؤول {اسم_المسؤول} برفض المورد: \"{اسم_المورد}\" بسبب: {السبب}",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{اسم_المورد}", nameAr: "اسم المورد" },
        { placeholder: "{السبب}", nameAr: "السبب" }
      ]
    },
    {
      id: "quotation_created",
      category: "financial",
      nameAr: "إضافة عرض سعر جديد",
      description: 'تم إضافة عرض سعر جديد رقم "PW9R-QJAUT2MQ-QUO" من قبل المورد "محمد الأشعري" للطلب رقم REQ-2026-DAA-0124',
      defaultTemplate: "تم إضافة عرض سعر جديد رقم \"{رقم_العرض}\" من قبل المورد \"{اسم_المورد}\" للطلب رقم {رقم_الطلب}",
      variables: [
        { placeholder: "{رقم_العرض}", nameAr: "رقم العرض" },
        { placeholder: "{اسم_المورد}", nameAr: "اسم المورد" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "quotation_approved",
      category: "financial",
      nameAr: "اعتماد عرض سعر",
      description: 'تم اعتماد عرض السعر رقم "17DF-OC08MPTC-QUO" للمورد "محمد الأشعري" للطلب رقم REQ-2026-DAA-0124 بقيمة 119951.00 ريال',
      defaultTemplate: "تم اعتماد عرض السعر رقم \"{رقم_العرض}\" للمورد \"{اسم_المورد}\" للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال",
      variables: [
        { placeholder: "{رقم_العرض}", nameAr: "رقم العرض" },
        { placeholder: "{اسم_المورد}", nameAr: "اسم المورد" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{القيمة}", nameAr: "القيمة" }
      ]
    },
    {
      id: "contract_created",
      category: "financial",
      nameAr: "إنشاء عقد جديد",
      description: 'تم إنشاء عقد جديد رقم "CNT-2026-0068" مع المورد "محمد" للطلب رقم REQ-2026-DAA-0151 بقيمة 300000 ريال',
      defaultTemplate: "تم إنشاء عقد جديد رقم \"{رقم_العقد}\" مع المورد \"{اسم_المورد}\" للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال",
      variables: [
        { placeholder: "{رقم_العقد}", nameAr: "رقم العقد" },
        { placeholder: "{اسم_المورد}", nameAr: "اسم المورد" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{القيمة}", nameAr: "القيمة" }
      ]
    },
    {
      id: "contract_approved",
      category: "financial",
      nameAr: "اعتماد عقد",
      description: 'تم اعتماد العقد رقم "CNT-2026-0068" للمورد "محمد" للطلب رقم REQ-2026-DAA-0151 بقيمة 300000.00 ريال',
      defaultTemplate: "تم اعتماد العقد رقم \"{رقم_العقد}\" للمورد \"{اسم_المورد}\" للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال",
      variables: [
        { placeholder: "{رقم_العقد}", nameAr: "رقم العقد" },
        { placeholder: "{اسم_المورد}", nameAr: "اسم المورد" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{القيمة}", nameAr: "القيمة" }
      ]
    },
    {
      id: "progress_report_created",
      category: "financial",
      nameAr: "إنشاء تقرير إنجاز",
      description: 'تم إنشاء تقرير إنجاز جديد رقم "RPT-2026-0030" للمشروع "مشروع تجريبي" للطلب رقم REQ-2026-DAA-014',
      defaultTemplate: "تم إنشاء تقرير إنجاز جديد رقم \"{رقم_التقرير}\" للمشروع \"{اسم_المشروع}\" للطلب رقم {رقم_الطلب}",
      variables: [
        { placeholder: "{رقم_التقرير}", nameAr: "رقم التقرير" },
        { placeholder: "{اسم_المشروع}", nameAr: "اسم المشروع" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "progress_report_approved",
      category: "financial",
      nameAr: "اعتماد تقرير إنجاز",
      description: 'تم اعتماد تقرير الإنجاز رقم "RPT-2026-0030" للمشروع "مشروع تجريبي" للطلب رقم REQ-2026-DAA-014',
      defaultTemplate: "تم اعتماد تقرير الإنجاز رقم \"{رقم_التقرير}\" للمشروع \"{اسم_المشروع}\" للطلب رقم {رقم_الطلب}",
      variables: [
        { placeholder: "{رقم_التقرير}", nameAr: "رقم التقرير" },
        { placeholder: "{اسم_المشروع}", nameAr: "اسم المشروع" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "disbursement_request_created",
      category: "financial",
      nameAr: "إنشاء طلب صرف",
      description: 'تم إنشاء طلب صرف جديد رقم "DR-2026-0051" للمشروع "ترميم جامع النور" بقيمة 50,000 ريال',
      defaultTemplate: "تم إنشاء طلب صرف جديد رقم \"{رقم_طلب_الصرف}\" للمشروع \"{اسم_المشروع}\" بقيمة {القيمة} ريال",
      variables: [
        { placeholder: "{رقم_طلب_الصرف}", nameAr: "رقم طلب الصرف" },
        { placeholder: "{اسم_المشروع}", nameAr: "اسم المشروع" },
        { placeholder: "{القيمة}", nameAr: "القيمة" }
      ]
    },
    {
      id: "disbursement_converted_to_order",
      category: "financial",
      nameAr: "تحويل طلب الصرف إلى أمر صرف",
      description: 'تم تحويل طلب الصرف رقم "DR-2026-0051" إلى أمر صرف رقم "DO-2026-0023" للمشروع "ترميم جامع النور" بقيمة 50,000 ريال',
      defaultTemplate: "تم تحويل طلب الصرف رقم \"{رقم_طلب_الصرف}\" إلى أمر صرف رقم \"{رقم_أمر_الصرف}\" للمشروع \"{اسم_المشروع}\" بقيمة {القيمة} ريال",
      variables: [
        { placeholder: "{رقم_طلب_الصرف}", nameAr: "رقم طلب الصرف" },
        { placeholder: "{رقم_أمر_الصرف}", nameAr: "رقم أمر الصرف" },
        { placeholder: "{اسم_المشروع}", nameAr: "اسم المشروع" },
        { placeholder: "{القيمة}", nameAr: "القيمة" }
      ]
    },
    {
      id: "disbursement_order_approved",
      category: "financial",
      nameAr: "الاعتماد المالي (مرتبط بمشروع وطلب صرف)",
      description: 'تم الاعتماد المالي لأمر الصرف رقم "DO-2026-0023" (طلب رقم DR-2026-0051) للمشروع "ترميم جامع النور" بقيمة 50,000 ريال',
      defaultTemplate: "تم الاعتماد المالي لأمر الصرف رقم \"{رقم_أمر_الصرف}\" (طلب رقم {رقم_طلب_الصرف}) للمشروع \"{اسم_المشروع}\" بقيمة {القيمة} ريال",
      variables: [
        { placeholder: "{رقم_أمر_الصرف}", nameAr: "رقم أمر الصرف" },
        { placeholder: "{رقم_طلب_الصرف}", nameAr: "رقم طلب الصرف" },
        { placeholder: "{اسم_المشروع}", nameAr: "اسم المشروع" },
        { placeholder: "{القيمة}", nameAr: "القيمة" }
      ]
    },
    {
      id: "disbursement_order_approved_request_only",
      category: "financial",
      nameAr: "الاعتماد المالي (مرتبط بطلب صرف فقط - غير مرتبط بمشروع)",
      description: 'تم الاعتماد المالي لأمر الصرف رقم "DO-2026-0023" (طلب رقم DR-2026-0051) بقيمة 50,000 ريال',
      defaultTemplate: "تم الاعتماد المالي لأمر الصرف رقم \"{رقم_أمر_الصرف}\" (طلب رقم {رقم_طلب_الصرف}) بقيمة {القيمة} ريال",
      variables: [
        { placeholder: "{رقم_أمر_الصرف}", nameAr: "رقم أمر الصرف" },
        { placeholder: "{رقم_طلب_الصرف}", nameAr: "رقم طلب الصرف" },
        { placeholder: "{القيمة}", nameAr: "القيمة" }
      ]
    },
    {
      id: "disbursement_order_approved_general",
      category: "financial",
      nameAr: "الاعتماد المالي (غير مرتبط بمشروع وغير مرتبط بطلب صرف)",
      description: 'تم تحويل أمر الصرف رقم "DO-2026-0023" بقيمة 50,000 ريال إلى الاعتماد المالي',
      defaultTemplate: "تم تحويل أمر الصرف رقم \"{رقم_أمر_الصرف}\" بقيمة {القيمة} ريال إلى الاعتماد المالي",
      variables: [
        { placeholder: "{رقم_أمر_الصرف}", nameAr: "رقم أمر الصرف" },
        { placeholder: "{القيمة}", nameAr: "القيمة" }
      ]
    },
    {
      id: "disbursement_order_rejected",
      category: "financial",
      nameAr: "رفض أمر صرف",
      description: 'تم رفض أمر الصرف رقم "DO-2026-0023" للمشروع "ترميم جامع النور" بقيمة 50,000 ريال بسبب: عدم اكتمال المرفقات',
      defaultTemplate: "تم رفض أمر الصرف رقم \"{رقم_أمر_الصرف}\" للمشروع \"{اسم_المشروع}\" بقيمة {القيمة} ريال بسبب: {السبب}",
      variables: [
        { placeholder: "{رقم_أمر_الصرف}", nameAr: "رقم أمر الصرف" },
        { placeholder: "{اسم_المشروع}", nameAr: "اسم المشروع" },
        { placeholder: "{القيمة}", nameAr: "القيمة" },
        { placeholder: "{السبب}", nameAr: "السبب" },
        { placeholder: "{رقم_طلب_الصرف}", nameAr: "رقم طلب الصرف (اختياري عند الارتباط بطلب)" }
      ]
    },

    // === مشغلات العهد المالية والاستثناءات ===
    {
      id: "custody_request_created",
      category: "financial",
      nameAr: "فتح طلب عهدة مالية جديد من مسؤول",
      description: "إشعار للمدير التنفيذي عند قيام مسؤول بتقديم طلب صرف عهدة مالية جديدة",
      defaultTemplate: "قام المسؤول {اسم_المسؤول} بتقديم طلب صرف عهدة مالية جديد رقم \"{رقم_الطلب}\" بمبلغ {المبلغ} ريال",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{المبلغ}", nameAr: "المبلغ" },
        { placeholder: "{عنوان_العهدة}", nameAr: "عنوان أو غرض العهدة" }
      ]
    },
    {
      id: "custody_request_approved",
      category: "financial",
      nameAr: "اعتماد طلب العهدة المالية من المدير التنفيذي",
      description: "إشعار للمسؤول مقدم الطلب عند قيام المدير التنفيذي باعتماد طلب العهدة وتحويله لأمر صرف",
      defaultTemplate: "تم اعتماد طلب العهدة المالية رقم \"{رقم_الطلب}\" بمبلغ {المبلغ} ريال من قبل المدير التنفيذي وتحويله لأمر صرف رقم \"{رقم_أمر_الصرف}\"",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{المبلغ}", nameAr: "المبلغ" },
        { placeholder: "{رقم_أمر_الصرف}", nameAr: "رقم أمر الصرف" },
        { placeholder: "{عنوان_العهدة}", nameAr: "عنوان العهدة" }
      ]
    },
    {
      id: "custody_order_executed",
      category: "financial",
      nameAr: "تنفيذ صرف العهدة المالية",
      description: "إشعار للمسؤول بصرف العهدة عند تحويل حالة أمر الصرف المرتبط بالعهدة إلى منفذ",
      defaultTemplate: "تم تنفيذ وصرف العهدة المالية رقم \"{رقم_الطلب}\" (أمر صرف رقم \"{رقم_أمر_الصرف}\") بمبلغ {المبلغ} ريال بنجاح",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{رقم_أمر_الصرف}", nameAr: "رقم أمر الصرف" },
        { placeholder: "{المبلغ}", nameAr: "المبلغ" },
        { placeholder: "{رقم_الحوالة}", nameAr: "رقم الحوالة أو المرجع" }
      ]
    },
    {
      id: "custody_exception_submitted",
      category: "financial",
      nameAr: "إرسال طلب استثناء عهدة مالية من مسؤول",
      description: "إشعار للمدير التنفيذي عند قيام مسؤول برفع طلب استثناء لتقديم عهدة جديدة لوجود عهدة قائمة",
      defaultTemplate: "قام المسؤول {اسم_المسؤول} بتقديم طلب استثناء لصرف عهدة مالية جديدة لوجود عهدة سابقة قائمة برقم \"{رقم_العهدة_السابقة}\"",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_العهدة_السابقة}", nameAr: "رقم العهدة السابقة" },
        { placeholder: "{مبررات_الاستثناء}", nameAr: "مبررات الاستثناء" }
      ]
    },
    {
      id: "custody_exception_approved",
      category: "financial",
      nameAr: "موافقة المدير التنفيذي على طلب استثناء العهدة",
      description: "إشعار للمسؤول عند موافقة المدير التنفيذي على طلب الاستثناء الخاص به لتمكينه من تقديم عهدة جديدة",
      defaultTemplate: "تمت موافقة المدير التنفيذي على طلب الاستثناء الخاص بك، يمكنك الآن تقديم طلب عهدة مالية جديدة",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_العهدة_السابقة}", nameAr: "رقم العهدة السابقة" }
      ]
    },

    // === مشغلات برنامج سدانة والمستودع الافتراضي ===
    {
      id: "sedana_inquiry_submitted",
      category: "sedana",
      nameAr: "تقديم استبيان احتياج جديد من إمام المسجد",
      description: "قام إمام المسجد بتقديم استبيان تأهيل جديد لمسجده بانتظار المراجعة والتدقيق",
      defaultTemplate: "قام إمام {اسم_المسجد} بتقديم استبيان احتياج جديد وهو بانتظار المراجعة والتدقيق",
      variables: [
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "sedana_request_created",
      category: "sedana",
      nameAr: "تقديم طلب رعاية وتشغيل جديد",
      description: "تم تقديم طلب رعاية وتشغيل جديد بانتظار دراسة وتدقيق الاحتياج المكتبي",
      defaultTemplate: "تم تقديم طلب رعاية وتشغيل جديد رقم {رقم_الطلب} لـ {اسم_المسجد} وهو بانتظار دراسة الاحتياج المكتبي",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "sedana_evaluation_approved",
      category: "sedana",
      nameAr: "اعتماد دراسة وتدقيق الاحتياج السنوي",
      description: "قام المسؤول باعتماد الخطة السنوية والكميات الدورية للطلب",
      defaultTemplate: "قام المسؤول {اسم_المسؤول} باعتماد دراسة وتدقيق الاحتياج السنوي للطلب رقم {رقم_الطلب} لـ {اسم_المسجد}",
      variables: [
        { placeholder: "{اسم_المسؤول}", nameAr: "اسم المسؤول" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "sedana_po_created",
      category: "sedana",
      nameAr: "إصدار أمر شراء مستلزمات",
      description: "تم إصدار أمر شراء معتمد لتأمين المستلزمات",
      defaultTemplate: "تم إصدار أمر شراء جديد رقم \"{رقم_الأمر}\" لتأمين المستلزمات للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال",
      variables: [
        { placeholder: "{رقم_الأمر}", nameAr: "رقم أمر الشراء" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{القيمة}", nameAr: "القيمة" }
      ]
    },
    {
      id: "sedana_csr_created",
      category: "sedana",
      nameAr: "إصدار خطاب مسؤولية مجتمعية للشريك",
      description: "تم إصدار خطاب شراكة مجتمعية موجه لشركاء الدعم لتوريد المستلزمات",
      defaultTemplate: "تم إصدار خطاب مسؤولية مجتمعية رقم \"{رقم_الخطاب}\" للشريك \"{اسم_الشريك}\" لتوريد المستلزمات للطلب رقم {رقم_الطلب}",
      variables: [
        { placeholder: "{رقم_الخطاب}", nameAr: "رقم الخطاب" },
        { placeholder: "{اسم_الشريك}", nameAr: "اسم الشريك" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "sedana_inward_received",
      category: "sedana",
      nameAr: "تسجيل إذن إدخال مستودعي للمستلزمات",
      description: "تم توريد وإدخال بضائع ومواد إلى المستودع الافتراضي بعد صرف المستحقات",
      defaultTemplate: "تم تسجيل إذن إدخال مستودعي رقم \"{رقم_الإذن}\" بعدد {عدد_البنود} بنود لمستلزمات الطلب رقم {رقم_الطلب} لـ {اسم_المسجد}",
      variables: [
        { placeholder: "{رقم_الإذن}", nameAr: "رقم إذن الإدخال" },
        { placeholder: "{عدد_البنود}", nameAr: "عدد البنود" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },
    {
      id: "sedana_outbound_created",
      category: "sedana",
      nameAr: "إصدار أمر صرف وتجهيز الشحنة",
      description: "تم تجهيز وجدولة أمر خروج مواد مع مسوغ الصرف لتسليمها للمسجد",
      defaultTemplate: "تم إصدار أمر صرف وتوزيع مجدول رقم \"{رقم_الأمر}\" للمستلزمات لـ {اسم_المسجد} ومسوغ صرف {مسوغ_الصرف}",
      variables: [
        { placeholder: "{رقم_الأمر}", nameAr: "رقم أمر الصرف/الشحنة" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{مسوغ_الصرف}", nameAr: "مسوغ الصرف" }
      ]
    },
    {
      id: "sedana_delivery_confirmed",
      category: "sedana",
      nameAr: "تأكيد إمام المسجد استلام الشحنة بنجاح",
      description: "قام إمام المسجد بتوقيع إثبات الاستلام وتقييم جودة الخدمة",
      defaultTemplate: "قام إمام {اسم_المسجد} بتأكيد استلام شحنة المستلزمات رقم \"{رقم_الشحنة}\" بنجاح مع تقييم الخدمة {التقييم} من 5 نجوم",
      variables: [
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{رقم_الشحنة}", nameAr: "رقم الشحنة" },
        { placeholder: "{التقييم}", nameAr: "التقييم (من 5 نجوم)" }
      ]
    },
    {
      id: "sedana_delivery_rejected",
      category: "sedana",
      nameAr: "رفض إمام المسجد استلام الشحنة",
      description: "إشعار تحذيري برفض إمام المسجد استلام المواد مع بيان السبب",
      defaultTemplate: "قام إمام {اسم_المسجد} برفض استلام شحنة المستلزمات رقم \"{رقم_الشحنة}\" بسبب: {السبب}",
      variables: [
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{رقم_الشحنة}", nameAr: "رقم الشحنة" },
        { placeholder: "{السبب}", nameAr: "سبب الرفض" }
      ]
    },
    {
      id: "sedana_cycle_reminder",
      category: "sedana",
      nameAr: "تذكير دوري بحلول دورة التوريد القادمة",
      description: "تنبيه موظفي العمليات بحلول موعد التوريد المجدول القادم لتجهيز المواد",
      defaultTemplate: "تذكير: اقترب موعد دورة التوريد القادمة لـ {اسم_المسجد} للطلب رقم {رقم_الطلب}. يرجى مراجعة المخزون وتجهيز أمر الصرف",
      variables: [
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" }
      ]
    },
    {
      id: "sedana_handover_submitted",
      category: "sedana",
      nameAr: "تسليم الطلب ونقله لمرحلة التسليم النهائي",
      description: "تم التحقق من استيفاء الدفعات والتوريدات ونقل الطلب لمرحلة التسليم",
      defaultTemplate: "تم نقل الطلب رقم {رقم_الطلب} لـ {اسم_المسجد} إلى مرحلة التسليم النهائي بعد استيفاء التوريدات",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" }
      ]
    },

    // === مشغلات برنامج مواسم ===
    {
      id: "mawasim_request_submitted",
      category: "mawasim",
      nameAr: "وصول طلب برنامج موسم",
      description: "تنبيه المسؤولين عند تقديم طلب جديد في برنامج مواسم",
      defaultTemplate: "وصل طلب جديد في برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد} ({اسم_الموسم}) من {اسم_المستفيد} وهو بانتظار المراجعة.",
      variables: [
        { placeholder: "{رقم_الطلب}", nameAr: "رقم الطلب" },
        { placeholder: "{اسم_المسجد}", nameAr: "اسم المسجد" },
        { placeholder: "{اسم_الموسم}", nameAr: "اسم الموسم" },
        { placeholder: "{اسم_المستفيد}", nameAr: "اسم مقدم الطلب / المستفيد" }
      ]
    }
  ];

  const [selectedTriggerRoleId, setSelectedTriggerRoleId] = useState("super_admin");

  // حاله المودال وتعديل القوالب
  const [selectedTriggerForEdit, setSelectedTriggerForEdit] = useState<any>(null);
  const [editingTemplateMessage, setEditingTemplateMessage] = useState("");
  const [isEditTemplateOpen, setIsEditTemplateOpen] = useState(false);

  const editorRef = useRef<HTMLDivElement>(null);
  const lastInitializedTriggerId = useRef<string | null>(null);
  const debounceTimerRef = useRef<any>(null);

  // تحويل القالب من نص عادي إلى HTML يحتوي على أزرار المتغيرات كـ spans غير قابلة للتعديل
  const convertTemplateToHtml = (template: string, variables: { placeholder: string; nameAr: string }[]) => {
    let html = template;
    // ترميز الرموز الخاصة لتجنب مشاكل HTML
    html = html
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    // استبدال المتغيرات بعناصر Span تفاعلية
    variables.forEach(v => {
      const escapedPlaceholder = v.placeholder.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
      const regex = new RegExp(escapedPlaceholder, 'g');
      html = html.replace(
        regex,
        `<span data-placeholder="${v.placeholder}" contenteditable="false" class="relative inline-flex items-center bg-[#09707e]/10 dark:bg-[#09707e]/20 text-[#09707e] dark:text-teal-350 pr-6 pl-2.5 py-0.5 rounded-lg border border-[#09707e]/25 dark:border-[#09707e]/40 text-[11px] sm:text-xs font-bold mx-1.5 select-all cursor-grab active:cursor-grabbing align-middle" draggable="true" data-type="variable-chip">${v.placeholder}<button type="button" class="absolute -top-1.5 -right-1.5 inline-flex items-center justify-center w-4.5 h-4.5 min-w-[18px] min-h-[18px] bg-red-50 hover:bg-red-500 text-red-600 hover:text-white rounded-full text-[10px] font-extrabold transition-all duration-150 select-none shadow-xs border border-red-200/80 dark:bg-red-950/60 dark:border-red-900/60 leading-none cursor-pointer">×</button></span>`
      );
    });
    return html;
  };

  // تحويل محتوى الـ HTML من المحرر إلى قالب نصي يحتوي على المتغيرات بصيغة {placeholder}
  const convertHtmlToTemplate = (html: string) => {
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = html;
    
    // استبدال كل span متغير بنصه الافتراضي
    const chips = tempDiv.querySelectorAll('[data-type="variable-chip"]');
    chips.forEach(chip => {
      const placeholder = chip.getAttribute('data-placeholder');
      if (placeholder) {
        chip.replaceWith(document.createTextNode(placeholder));
      }
    });
    
    return tempDiv.innerText || tempDiv.textContent || "";
  };

  // معرفة المتغيرات المستخدمة حالياً في النص
  const getUsedVariables = (text: string, variables: { placeholder: string; nameAr: string }[]) => {
    const used: Record<string, boolean> = {};
    variables.forEach(v => {
      if (text.includes(v.placeholder)) {
        used[v.placeholder] = true;
      }
    });
    return used;
  };

  // مزامنة محتوى المحرر مع الحالة
  const syncContent = () => {
    if (editorRef.current && selectedTriggerForEdit) {
      const html = editorRef.current.innerHTML;
      const templateText = convertHtmlToTemplate(html);
      setEditingTemplateMessage(templateText);
    }
  };

  // مزامنة مؤجلة أثناء الكتابة لتفادي بطء الاستجابة ولتمكين الكتابة اللحظية السلسة
  const debouncedSyncContent = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      syncContent();
    }, 350);
  };

  const editorRefCallback = useCallback((node: HTMLDivElement | null) => {
    if (node) {
      (editorRef as any).current = node;
      if (selectedTriggerForEdit && lastInitializedTriggerId.current !== selectedTriggerForEdit.id) {
        lastInitializedTriggerId.current = selectedTriggerForEdit.id;
        const initialHtml = convertTemplateToHtml(
          getTemplateMessage(selectedTriggerForEdit.id),
          selectedTriggerForEdit.variables || []
        );
        node.innerHTML = initialHtml;
      }
    }
  }, [selectedTriggerForEdit]);

  // جلب إعدادات مشغلات الإشعارات التفصيلية من الباكيند
  const { data: triggerSettings, refetch: refetchTriggerSettings } = trpc.notifications.getTriggerSettings.useQuery();

  // جلب قوالب رسائل الإشعارات المخصصة
  const { data: customTemplates, refetch: refetchTemplates } = trpc.notifications.getNotificationTemplates.useQuery();

  const debouncedRefetchTriggers = useCallback(() => {
    if (triggerRefetchTimer.current) clearTimeout(triggerRefetchTimer.current);
    triggerRefetchTimer.current = setTimeout(() => {
      refetchTriggerSettings();
    }, 600);
  }, [refetchTriggerSettings]);

  const updateTriggerSettingMutation = trpc.notifications.updateTriggerSetting.useMutation({
    onSuccess: () => {
      debouncedRefetchTriggers();
      toast.success("تم تحديث إعدادات الرسائل بنجاح", { id: "notif-trigger-setting" });
    },
    onError: (err) => {
      refetchTriggerSettings();
      const msg = err.message || "";
      toast.error(/unexpect|<|token|json/i.test(msg) ? "حدث خطأ حاول مرة أخرى" : (msg || "حدث خطأ حاول مرة أخرى"), { id: "notif-trigger-setting" });
    }
  });

  const updateTemplateMutation = trpc.notifications.updateNotificationTemplate.useMutation({
    onSuccess: () => {
      refetchTemplates();
      toast.success("تم تحديث قالب الإشعار بنجاح");
      setIsEditTemplateOpen(false);
    },
    onError: (err) => {
      const msg = err.message || "";
      toast.error(/unexpect|<|token|json/i.test(msg) ? "حدث خطأ حاول مرة أخرى" : (msg || "حدث خطأ أثناء حفظ القالب"));
    }
  });

  const handleToggleTriggerSetting = (
    triggerId: string,
    channel: 'in_app' | 'email' | 'whatsapp' | 'sms',
    val: boolean
  ) => {
    if (!canByRole) {
      toast.error("ليس لديك صلاحية تعديل قنوات الإشعار للأدوار");
      return;
    }
    // تحديث تفاؤلي فوري في الـ Cache لتبديل المفتاح فوراً بدون بطء
    utils.notifications.getTriggerSettings.setData(undefined, (old: any) => {
      const list = Array.isArray(old) ? [...old] : [];
      const idx = list.findIndex(
        (ts: any) => ts.triggerId === triggerId && ts.roleId === selectedTriggerRoleId && ts.channel === channel
      );
      if (idx >= 0) {
        list[idx] = { ...list[idx], enabled: val };
      } else {
        list.push({
          id: Date.now(),
          triggerId,
          roleId: selectedTriggerRoleId,
          channel,
          enabled: val,
        });
      }
      return list;
    });

    updateTriggerSettingMutation.mutate({
      triggerId,
      roleId: selectedTriggerRoleId,
      channel,
      enabled: val
    });
  };

  const handleToggleBeneficiaryChannel = (
    triggerId: string,
    channel: 'in_app' | 'email' | 'whatsapp' | 'sms',
    val: boolean
  ) => {
    if (!canBeneficiary) {
      toast.error("ليس لديك صلاحية تعديل قنوات إشعارات المستفيد");
      return;
    }
    // تحديث تفاؤلي فوري في الـ Cache لتبديل المفتاح فوراً بدون بطء
    utils.notifications.getTriggerSettings.setData(undefined, (old: any) => {
      const list = Array.isArray(old) ? [...old] : [];
      const idx = list.findIndex(
        (ts: any) => ts.triggerId === triggerId && ts.roleId === "service_requester" && ts.channel === channel
      );
      if (idx >= 0) {
        list[idx] = { ...list[idx], enabled: val };
      } else {
        list.push({
          id: Date.now(),
          triggerId,
          roleId: "service_requester",
          channel,
          enabled: val,
        });
      }
      return list;
    });

    updateTriggerSettingMutation.mutate({
      triggerId,
      roleId: "service_requester",
      channel,
      enabled: val
    });
  };

  const getBeneficiaryChannelState = (triggerId: string, channel: 'in_app' | 'email' | 'whatsapp' | 'sms') => {
    const findOverride = (id: string) => triggerSettings?.find(
      setting => setting.triggerId === id && setting.roleId === "service_requester" && setting.channel === channel,
    );
    const fallbackTrigger = mawasimNotificationFallback(triggerId);
    const override = findOverride(triggerId) ?? (fallbackTrigger ? findOverride(fallbackTrigger) : undefined);
    return override ? Boolean(override.enabled) : triggerId === MAWASIM_RESCHEDULE_TRIGGER && channel === "in_app";
  };

  const getTemplateMessage = (triggerId: string) => {
    const custom = customTemplates?.find(t => t.triggerId === triggerId);
    if (custom) return custom.templateMessage;
    const trigger = NOTIFICATION_TRIGGERS.find(t => t.id === triggerId)
      || BENEFICIARY_NOTIFICATION_TRIGGERS.find(t => t.id === triggerId);
    return trigger?.defaultTemplate || "";
  };

  const DUMMY_SAMPLES: Record<string, string> = {
    "{الموعد_الجديد}": "2026-12-22 — الساعة 10:30 ص",
    "{رقم_الطلب}": "REQ-2026-DAA-0124",
    "{اسم_المستفيد}": "أحمد علي",
    "{اسم_الإمام}": "الشيخ خالد",
    "{اسم_المسجد}": "مسجد التقوى",
    "{اسم_المسؤول}": "عبد الله محمد",
    "{المرحلة_الجديدة}": "الزيارة الميدانية",
    "{الملاحظات}": "يرجى إرفاق صورة صك المسجد وتحديث بيانات الإمام",
    "{السبب}": "عدم اكتمال بيانات الصك",
    "{تاريخ_الزيارة}": "2026/09/15",
    "{رقم_التذكرة}": "7",
    "{الحالة_الجديدة}": "تحتاج توضيح",
    "{اسم_المرسل}": "فريق الدعم الفني",
    "{اسم_المورد}": "شركة المقاولات الحديثة",
    "{رقم_العرض}": "PW9R-QUO",
    "{رقم_العقد}": "CNT-2026-0068",
    "{رقم_التقرير}": "RPT-2026-0030",
    "{اسم_المشروع}": "ترميم جامع النور",
    "{رقم_طلب_الصرف}": "DR-2026-0051",
    "{رقم_أمر_الصرف}": "DO-2026-0023",
    "{القيمة}": "50,000",
    "{اسم_المستلم}": "عيسى بن محمد علي عسيري",
    "{صفة_المستفيد}": "إمام مسجد",
    "{رابط_الاستبيان}": "https://manara.org/survey/123",
    "{رقم_الأمر}": "PO-SED-0012",
    "{رقم_الشحنة}": "OUT-SED-0005",
    "{رقم_الإذن}": "IN-SED-0003",
    "{تاريخ_التسليم}": "2026/09/20",
    "{اسم_الشريك}": "شركة المراعي لخدمة المجتمع",
    "{مسوغ_الصرف}": "DV-SED-001",
    "{عدد_البنود}": "4",
    "{التقييم}": "5",
    "{المبلغ}": "5,000",
    "{عنوان_العهدة}": "شراء أدوات صيانة طارئة",
    "{رقم_الحوالة}": "TXN-984210",
    "{رقم_العهدة_السابقة}": "CR-2026-0001",
    "{مبررات_الاستثناء}": "حاجة ماسة لشراء مواد قبل تصفية العهدة السابقة",
  };

  const getTemplatePreview = (triggerId: string) => {
    let template = getTemplateMessage(triggerId);
    if (!template) return "";
    const samples: Record<string, string> = { ...DUMMY_SAMPLES };
    if (triggerId.startsWith("custody_")) {
      samples["{رقم_الطلب}"] = "CR-2026-0001";
    }
    Object.entries(samples).forEach(([placeholder, sample]) => {
      template = template.replace(new RegExp(placeholder, 'g'), sample);
    });
    return template;
  };

  const renderTruncatedPreview = (triggerId: string) => {
    const raw = getTemplatePreview(triggerId)?.replace(/[\r\n]+/g, " ").trim() || "";
    if (!raw) return null;
    const maxChars = 85;
    const isLong = raw.length > maxChars;
    const truncated = isLong ? raw.substring(0, maxChars).trim() + "..." : raw;
    return (
      <div 
        className="text-[11px] sm:text-xs text-muted-foreground mt-1 line-clamp-2 lg:truncate max-w-full lg:max-w-[550px] cursor-default" 
        title={raw}
      >
        {truncated}
      </div>
    );
  };

  const handleOpenEditTemplateModal = (trigger: any) => {
    const isBeneficiaryTrigger = BENEFICIARY_NOTIFICATION_TRIGGERS.some(b => b.id === trigger.id);
    const hasPermToEdit = isBeneficiaryTrigger ? canEditBeneficiaryFormats : canEditMessageFormats;
    if (!hasPermToEdit) {
      toast.error("ليس لديك صلاحية تعديل صيغ الرسائل");
      return;
    }
    lastInitializedTriggerId.current = null;
    setSelectedTriggerForEdit(trigger);
    setEditingTemplateMessage(getTemplateMessage(trigger.id));
    setIsEditTemplateOpen(true);
  };

  const handleInsertVariable = (placeholder: string) => {
    if (!editorRef.current || !selectedTriggerForEdit) return;

    const chipHtml = `<span data-placeholder="${placeholder}" contenteditable="false" class="relative inline-flex items-center bg-[#09707e]/10 dark:bg-[#09707e]/20 text-[#09707e] dark:text-teal-350 pr-6 pl-2.5 py-0.5 rounded-lg border border-[#09707e]/25 dark:border-[#09707e]/40 text-[11px] sm:text-xs font-bold mx-1.5 select-all cursor-grab active:cursor-grabbing align-middle" draggable="true" data-type="variable-chip">${placeholder}<button type="button" class="absolute -top-1.5 -right-1.5 inline-flex items-center justify-center w-4.5 h-4.5 min-w-[18px] min-h-[18px] bg-red-50 hover:bg-red-500 text-red-600 hover:text-white rounded-full text-[10px] font-extrabold transition-all duration-150 select-none shadow-xs border border-red-200/80 dark:bg-red-950/60 dark:border-red-900/60 leading-none cursor-pointer">×</button></span> `;

    editorRef.current.focus();

    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);

      if (editorRef.current.contains(range.startContainer)) {
        range.deleteContents();

        const tempDiv = document.createElement("div");
        tempDiv.innerHTML = chipHtml;

        const fragment = document.createDocumentFragment();
        let node;
        while ((node = tempDiv.firstChild)) {
          fragment.appendChild(node);
        }

        range.insertNode(fragment);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      } else {
        editorRef.current.innerHTML += chipHtml;
      }
    } else {
      editorRef.current.innerHTML += chipHtml;
    }

    syncContent();
  };

  const handleContentEditableClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'BUTTON' && target.parentElement?.getAttribute('data-type') === 'variable-chip') {
      target.parentElement.remove();
      syncContent();
    }
  };

  const dragCaretRef = useRef<{ container: Node | null; offset: number }>({ container: null, offset: -1 });

  // مساعد لتقريب مؤشر السحب لأقرب فراغ بين الكلمات فقط (Word Boundary Snapping)
  const snapRangeToWordBoundary = (range: Range) => {
    const container = range.startContainer;
    if (container.nodeType === Node.TEXT_NODE) {
      const text = container.textContent || "";
      const offset = range.startOffset;
      
      // إذا كنا في الفراغ أو بداية/نهاية النص، فلا داعي للتغيير
      if (offset === 0 || offset === text.length || /\s/.test(text[offset - 1]) || /\s/.test(text[offset])) {
        return range;
      }
      
      // البحث عن أقرب فراغ قبل المؤشر
      let spaceBefore = -1;
      for (let i = offset - 1; i >= 0; i--) {
        if (/\s/.test(text[i])) {
          spaceBefore = i + 1; // الموقع بعد الفراغ
          break;
        }
      }
      if (spaceBefore === -1) spaceBefore = 0;
      
      // البحث عن أقرب فراغ بعد المؤشر
      let spaceAfter = -1;
      for (let i = offset; i < text.length; i++) {
        if (/\s/.test(text[i])) {
          spaceAfter = i; // الموقع قبل الفراغ
          break;
        }
      }
      if (spaceAfter === -1) spaceAfter = text.length;
      
      // اختيار الفراغ الأقرب رقمياً للمؤشر الفعلي
      const distBefore = offset - spaceBefore;
      const distAfter = spaceAfter - offset;
      
      const newOffset = distBefore <= distAfter ? spaceBefore : spaceAfter;
      range.setStart(container, newOffset);
      range.setEnd(container, newOffset);
    }
    return range;
  };

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.getAttribute('data-type') === 'variable-chip') {
      target.classList.add('is-dragging');
      e.dataTransfer.setData('text/plain', target.getAttribute('data-placeholder') || '');
      
      // إخفاء العنصر الأصلي بعد التقاط صورته من قبل المتصفح لتبدو وكأنها سُحبت بالكامل
      setTimeout(() => {
        target.style.display = 'none';
      }, 0);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    let range: Range | null = null;
    if ((document as any).caretRangeFromPoint) {
      range = (document as any).caretRangeFromPoint(e.clientX, e.clientY);
    }
    if (range && editorRef.current?.contains(range.startContainer)) {
      // تقريب المؤشر للمسافات بين الكلمات فقط
      range = snapRangeToWordBoundary(range);
      
      const container = range.startContainer;
      const offset = range.startOffset;

      if (container !== dragCaretRef.current.container || offset !== dragCaretRef.current.offset) {
        dragCaretRef.current = { container, offset };

        const existing = editorRef.current.querySelector('[data-type="drop-placeholder"]');
        if (existing) {
          existing.remove();
        }

        const placeholder = document.createElement('span');
        placeholder.setAttribute('data-type', 'drop-placeholder');
        placeholder.setAttribute('contenteditable', 'false');
        placeholder.className = "inline-block w-24 h-6 border-2 border-dashed border-teal-405 bg-teal-50/20 dark:bg-teal-950/20 rounded-lg mx-1 align-middle pointer-events-none transition-all duration-300 animate-pulse";
        
        try {
          range.insertNode(placeholder);
        } catch (err) {
          console.error("Error inserting placeholder", err);
        }
      }
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!editorRef.current?.contains(e.relatedTarget as Node)) {
      const existing = editorRef.current?.querySelector('[data-type="drop-placeholder"]');
      if (existing) {
        existing.remove();
      }
      dragCaretRef.current = { container: null, offset: -1 };
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    
    const placeholder = editorRef.current?.querySelector('[data-type="drop-placeholder"]');
    if (placeholder) {
      const data = e.dataTransfer.getData('text/plain');
      if (data && selectedTriggerForEdit) {
        // إزالة العنصر الأصلي المسحوب لتفادي التكرار
        const draggedElement = editorRef.current?.querySelector('.is-dragging');
        if (draggedElement) {
          draggedElement.remove();
        }

        const chipHtml = `<span data-placeholder="${data}" contenteditable="false" class="relative inline-flex items-center bg-[#09707e]/10 dark:bg-[#09707e]/20 text-[#09707e] dark:text-teal-350 pr-6 pl-2.5 py-0.5 rounded-lg border border-[#09707e]/25 dark:border-[#09707e]/40 text-[11px] sm:text-xs font-bold mx-1.5 select-all cursor-grab active:cursor-grabbing align-middle" draggable="true" data-type="variable-chip">${data}<button type="button" class="absolute -top-1.5 -right-1.5 inline-flex items-center justify-center w-4.5 h-4.5 min-w-[18px] min-h-[18px] bg-red-50 hover:bg-red-500 text-red-600 hover:text-white rounded-full text-[10px] font-extrabold transition-all duration-150 select-none shadow-xs border border-red-200/80 dark:bg-red-950/60 dark:border-red-900/60 leading-none cursor-pointer">×</button></span> `;
        
        const tempDiv = document.createElement("div");
        tempDiv.innerHTML = chipHtml;
        
        const fragment = document.createDocumentFragment();
        let node;
        while ((node = tempDiv.firstChild)) {
          fragment.appendChild(node);
        }
        
        placeholder.replaceWith(fragment);
      } else {
        placeholder.remove();
      }
    }
    
    dragCaretRef.current = { container: null, offset: -1 };
    syncContent();
  };

  const handleDragEnd = (e: React.DragEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.getAttribute('data-type') === 'variable-chip') {
      target.classList.remove('is-dragging');
      if (e.dataTransfer.dropEffect === 'none') {
        // إذا تم إفلات العنصر خارج المحرر (إلغاء السحب أو سحبه للخارج)، نقوم بحذفه تماماً كأنه نقر زر الإلغاء
        target.remove();
      } else {
        target.style.display = ''; // استعادة ظهور العنصر الأصلي في حالة إلغاء السحب
      }
    }
    const placeholder = editorRef.current?.querySelector('[data-type="drop-placeholder"]');
    if (placeholder) {
      placeholder.remove();
    }
    dragCaretRef.current = { container: null, offset: -1 };
    setTimeout(() => {
      syncContent();
    }, 50);
  };

  const handleSaveTemplate = () => {
    if (!selectedTriggerForEdit) return;
    
    // قراءة النص النهائي من الـ DOM مباشرة لضمان حفظ التعديلات اللحظية غير المتزامنة بعد
    const finalMessage = editorRef.current 
      ? convertHtmlToTemplate(editorRef.current.innerHTML)
      : editingTemplateMessage;

    updateTemplateMutation.mutate({
      triggerId: selectedTriggerForEdit.id,
      templateMessage: finalMessage
    });
  };

  const getTriggerChannelState = (triggerId: string, channel: 'in_app' | 'email' | 'whatsapp' | 'sms') => {
    // 1. التحقق من وجود تخصيص مخزن في قاعدة البيانات
    const override = triggerSettings?.find(
      ts => ts.triggerId === triggerId && 
            ts.roleId === selectedTriggerRoleId && 
            ts.channel === channel
    );
    if (override !== undefined) {
      return { enabled: !!override.enabled, isInherited: false };
    }

    // 2. إذا لم يوجد تخصيص، نرث القيمة الافتراضية من إعدادات الدور العامة
    const roleObj = dbRoles?.find(r => r.id === selectedTriggerRoleId);
    const financialTriggers = [
      "supplier_created",
      "supplier_approved",
      "supplier_rejected",
      "quotation_created",
      "quotation_approved",
      "contract_created",
      "contract_approved",
      "progress_report_created",
      "progress_report_approved",
      "disbursement_request_created",
      "disbursement_converted_to_order",
      "disbursement_order_approved",
      "disbursement_order_approved_request_only",
      "disbursement_order_approved_general",
      "disbursement_order_rejected",
      "custody_request_created",
      "custody_request_approved",
      "custody_order_executed",
      "custody_exception_submitted",
      "custody_exception_approved"
    ];
    const isFinancial = financialTriggers.includes(triggerId);
    
    let inherited = false;
    if (triggerId.startsWith("custody_")) {
      if (channel === 'in_app') {
        const isExecTrigger = triggerId === "custody_request_created" || triggerId === "custody_exception_submitted";
        const isExecRole = ["executive_director", "general_manager", "custom_role_1781420621086"].includes(selectedTriggerRoleId);
        if (isExecTrigger) {
          inherited = isExecRole;
        } else {
          inherited = true;
        }
      } else {
        if (channel === 'email') inherited = !!roleObj?.receiveFinancialEmail;
        if (channel === 'whatsapp') inherited = !!roleObj?.receiveFinancialWhatsapp;
        if (channel === 'sms') inherited = !!roleObj?.receiveFinancialSms;
      }
    } else if (isFinancial) {
      if (channel === 'in_app') inherited = !!roleObj?.receiveFinancialAndContractNotifications;
      if (channel === 'email') inherited = !!roleObj?.receiveFinancialEmail;
      if (channel === 'whatsapp') inherited = !!roleObj?.receiveFinancialWhatsapp;
      if (channel === 'sms') inherited = !!roleObj?.receiveFinancialSms;
    } else {
      if (channel === 'in_app') inherited = !!roleObj?.receiveRequestNotifications;
      if (channel === 'email') inherited = !!roleObj?.receiveRequestEmail;
      if (channel === 'whatsapp') inherited = !!roleObj?.receiveRequestWhatsapp;
      if (channel === 'sms') inherited = !!roleObj?.receiveRequestSms;
    }

    return { enabled: inherited, isInherited: true };
  };



  return (
    <DashboardLayout tabletNavigation>
      <div className="w-full min-w-0 max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-2 sm:pt-4 pb-8 overflow-x-hidden space-y-5 sm:space-y-6">
        {/* رأس الصفحة مع زر الرجوع */}
        <div className="flex items-start sm:items-center gap-3 sm:gap-4 mb-4 sm:mb-6" dir="rtl">
          <Link href="/settings">
            <Button variant="ghost" size="icon" type="button" className="min-h-10 min-w-10 shrink-0">
              <ArrowRight className="w-5 h-5" />
            </Button>
          </Link>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold text-foreground">تخصيص الإشعارات</h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">تخصيص استقبال إشعارات النظام للأدوار والمستخدمين</p>
          </div>
        </div>

        {/* علامات تبويب التخصيص */}
        {availableTabs.length === 0 ? (
          <Card className="border border-border/50 shadow-sm p-8 sm:p-12 text-center rounded-xl">
            <div className="flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <Shield className="w-12 h-12 text-muted-foreground/40" />
              <h3 className="text-lg font-bold text-foreground">لا تملك صلاحية الوصول</h3>
              <p className="text-sm">ليس لديك صلاحية لعرض أي من أقسام تخصيص الإشعارات.</p>
            </div>
          </Card>
        ) : (
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-5 sm:space-y-6" dir="rtl">
            <div className="flex justify-center w-full mb-4 sm:mb-8">
              <TabsList className="bg-slate-100/80 dark:bg-slate-900/60 p-1.5 sm:p-2 rounded-2xl border border-slate-200/50 dark:border-slate-800/50 grid grid-cols-1 sm:flex sm:flex-nowrap gap-1.5 sm:gap-2.5 w-full max-w-5xl h-auto shadow-inner backdrop-blur-md">
                {availableTabs.map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <TabsTrigger 
                      key={tab.value}
                      value={tab.value} 
                      className="sm:flex-1 rounded-xl py-2.5 sm:py-3 px-3 sm:px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 sm:gap-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-white dark:data-[state=active]:bg-slate-950 data-[state=active]:text-teal-600 dark:data-[state=active]:text-teal-400 data-[state=active]:shadow-lg hover:bg-slate-200/50 dark:hover:bg-slate-800/50 transition-all duration-300"
                    >
                      <Icon className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-teal-600 dark:text-teal-400 shrink-0" />
                      <span>{tab.label}</span>
                    </TabsTrigger>
                  );
                })}
              </TabsList>
            </div>

          {/* تبويب: التخصيص حسب الأدوار */}
          {canShowRolesTab && (
            <TabsContent value="roles" className="space-y-6 focus-visible:outline-none">
            {canByRole && (
              <Card className="border border-border/50 shadow-sm overflow-hidden rounded-xl">
                <CardHeader className="bg-slate-50/50 dark:bg-slate-900/10 border-b border-border/50 p-4 sm:p-6">
                  <CardTitle className="text-sm sm:text-base md:text-lg font-bold text-foreground">تخصيص استقبال إشعارات الطلبات والمالية للأدوار</CardTitle>
                  <CardDescription className="text-[11px] sm:text-xs md:text-sm mt-1 leading-relaxed">
                    حدد الأدوار الأساسية والمخصصة في النظام التي تتلقى إشعارات تلقائية عند إنشاء وتغيير حالة وتحديث طلبات المستفيدين والمساجد (بما في ذلك إسناد الزيارات الميدانية وتقارير الاستجابة السريعة)، أو عند تحديثات الشؤون المالية والعقود والمشاريع.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  {isLoadingRoles ? (
                    <div className="p-8 text-center text-muted-foreground flex flex-col items-center justify-center gap-3">
                      <div className="w-8 h-8 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
                      <span>جاري تحميل قائمة الأدوار...</span>
                    </div>
                  ) : paginatedRoles && paginatedRoles.length > 0 ? (
                    <>
                      <div className="hidden lg:block w-full overflow-x-auto scrollbar-thin">
                        <Table className="min-w-[700px]">
                          <TableHeader>
                            <TableRow className="hover:bg-transparent bg-slate-50/30 dark:bg-slate-950/10 border-b border-border/40">
                              <TableHead className="text-right font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground pr-4 sm:pr-6">الدور الوظيفي</TableHead>
                              <TableHead className="text-right font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground">نوع الدور</TableHead>
                              <TableHead className="text-center py-3 sm:py-4 text-xs sm:text-sm">
                                <div className="flex items-center justify-center gap-1">
                                  <span className="font-bold text-foreground">وصول إشعارات الطلبات والمساجد</span>
                                </div>
                              </TableHead>
                              <TableHead className="text-center font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground pl-4 sm:pl-6">وصول إشعارات المالية والعقود</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody className="divide-y divide-border/40">
                            {paginatedRoles.map(role => {
                              return (
                                <TableRow key={role.id} className="hover:bg-muted/20 transition-colors">
                                  <TableCell className="py-3 sm:py-4 pr-4 sm:pr-6 font-semibold text-xs sm:text-sm text-foreground">
                                    {role.nameAr}
                                  </TableCell>
                                  <TableCell className="py-3 sm:py-4 text-xs sm:text-sm">
                                    <Badge variant="secondary" className={`text-[10px] py-0.5 px-2 rounded font-bold ${role.isSystem ? "bg-blue-500/10 text-blue-600 border border-blue-500/20" : "bg-purple-500/10 text-purple-600 border border-purple-500/20"}`}>
                                      {role.isSystem ? "أساسي" : "مخصص"}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-center py-3 sm:py-4">
                                    <ChannelToggles
                                      inApp={role.receiveRequestNotifications || false}
                                      whatsapp={getRoleChannelState(role.id, 'request').whatsapp}
                                      sms={getRoleChannelState(role.id, 'request').sms}
                                      email={getRoleChannelState(role.id, 'request').email}
                                      disabled={!canByRole}
                                      onToggle={(channel, val) => handleToggleRoleChannel(role.id, 'request', channel, val)}
                                    />
                                  </TableCell>
                                  <TableCell className="text-center py-3 sm:py-4 pl-4 sm:pl-6">
                                    <ChannelToggles
                                      inApp={role.receiveFinancialAndContractNotifications || false}
                                      whatsapp={getRoleChannelState(role.id, 'financial').whatsapp}
                                      sms={getRoleChannelState(role.id, 'financial').sms}
                                      email={getRoleChannelState(role.id, 'financial').email}
                                      disabled={!canByRole}
                                      onToggle={(channel, val) => handleToggleRoleChannel(role.id, 'financial', channel, val)}
                                    />
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>

                      {/* عرض الجوال والآيباد العمودي للأدوار */}
                      <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-3 md:p-4 divide-border/40">
                        {paginatedRoles.map(role => (
                          <div key={role.id} className="p-3.5 sm:p-4 md:rounded-xl md:border md:border-border/60 bg-card space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-sm text-foreground">{role.nameAr}</span>
                              <Badge variant="secondary" className={`text-[10px] py-0.5 px-2 rounded font-bold shrink-0 ${role.isSystem ? "bg-blue-500/10 text-blue-600 border border-blue-500/20" : "bg-purple-500/10 text-purple-600 border border-purple-500/20"}`}>
                                {role.isSystem ? "أساسي" : "مخصص"}
                              </Badge>
                            </div>
                            <div className="space-y-2.5 pt-2 border-t border-border/40">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-muted-foreground">إشعارات الطلبات والمساجد</span>
                                <div className="shrink-0">
                                  <ChannelToggles
                                    inApp={role.receiveRequestNotifications || false}
                                    whatsapp={getRoleChannelState(role.id, 'request').whatsapp}
                                    sms={getRoleChannelState(role.id, 'request').sms}
                                    email={getRoleChannelState(role.id, 'request').email}
                                    disabled={!canByRole}
                                    onToggle={(channel, val) => handleToggleRoleChannel(role.id, 'request', channel, val)}
                                  />
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-muted-foreground">إشعارات المالية والعقود</span>
                                <div className="shrink-0">
                                  <ChannelToggles
                                    inApp={role.receiveFinancialAndContractNotifications || false}
                                    whatsapp={getRoleChannelState(role.id, 'financial').whatsapp}
                                    sms={getRoleChannelState(role.id, 'financial').sms}
                                    email={getRoleChannelState(role.id, 'financial').email}
                                    disabled={!canByRole}
                                    onToggle={(channel, val) => handleToggleRoleChannel(role.id, 'financial', channel, val)}
                                  />
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                      <Pagination
                        currentPage={rolesPage}
                        totalPages={rolesTotalPages}
                        onPageChange={setRolesPage}
                      />
                    </>
                  ) : (
                    <div className="p-8 text-center text-muted-foreground">لا توجد أدوار متاحة حالياً.</div>
                  )}
                </CardContent>
              </Card>
            )}

            <Card className="border border-border/50 shadow-sm overflow-hidden rounded-xl mt-6">
              <CardHeader className="bg-slate-50/50 dark:bg-slate-900/10 border-b border-border/50 p-4 sm:p-6">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div>
                    <CardTitle className="text-sm sm:text-base md:text-lg font-bold text-foreground">تخصيص تفصيلي للإشعارات حسب نوع الحدث</CardTitle>
                    <CardDescription className="text-[11px] sm:text-xs md:text-sm mt-1 leading-relaxed">
                      اختر دوراً وظيفياً وخصص بدقة الأحداث التي يرغب في استلام إشعاراتها والقنوات المستخدمة لكل حدث.
                    </CardDescription>
                  </div>
                  <div className="w-full sm:w-64">
                    <select
                      value={selectedTriggerRoleId}
                      onChange={(e) => setSelectedTriggerRoleId(e.target.value)}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 h-10 text-xs sm:text-sm max-md:text-base font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                    >
                      {dbRoles?.filter(role => role.id !== "service_requester").map(role => (
                        <option key={role.id} value={role.id}>
                          {role.nameAr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="hidden lg:block w-full overflow-x-auto scrollbar-thin">
                  <Table className="min-w-[600px]">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent bg-slate-50/30 dark:bg-slate-950/10 border-b border-border/40">
                        <TableHead className="text-right font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground pr-4 sm:pr-6">الحدث / المشغل</TableHead>
                        {canEditMessageFormats && (
                          <TableHead className="text-center font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground">تعديل الصياغة</TableHead>
                        )}
                        <TableHead className="text-center font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground pl-4 sm:pl-6">قنوات الإرسال المحددة للحدث</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="divide-y divide-border/40">
                      {/* === قسم الطلبات والمساجد === */}
                      <TableRow className="bg-slate-50/50 dark:bg-slate-900/30 hover:bg-transparent">
                        <TableCell colSpan={canEditMessageFormats ? 3 : 2} className="py-3 pr-4 sm:pr-6 text-right font-bold text-teal-600 dark:text-teal-400 text-xs sm:text-sm border-b border-border/40">
                          قسم الطلبات والمساجد
                        </TableCell>
                      </TableRow>
                      {NOTIFICATION_TRIGGERS.filter(t => t.category === "request").map(trig => {
                        const inAppState = getTriggerChannelState(trig.id, 'in_app');
                        const emailState = getTriggerChannelState(trig.id, 'email');
                        const whatsappState = getTriggerChannelState(trig.id, 'whatsapp');
                        const smsState = getTriggerChannelState(trig.id, 'sms');

                        return (
                          <TableRow key={trig.id} className="hover:bg-muted/20 transition-colors">
                            <TableCell className="py-3 sm:py-4 pr-4 sm:pr-6 text-right">
                              <div className="font-semibold text-xs sm:text-sm text-foreground">{trig.nameAr}</div>
                              {renderTruncatedPreview(trig.id)}
                            </TableCell>
                            {canEditMessageFormats && (
                              <TableCell className="text-center py-3 sm:py-4">
                                <TooltipProvider delayDuration={200}>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        variant="outline"
                                        size="icon"
                                        className="h-7 w-7 text-teal-650 dark:text-teal-400 bg-teal-50/70 hover:bg-teal-100/90 hover:text-teal-700 dark:bg-teal-950/20 dark:hover:bg-teal-950/40 border border-teal-100/30 dark:border-teal-900/30 rounded-lg shadow-xs transition-all duration-200 active:scale-95 mx-auto"
                                        onClick={() => handleOpenEditTemplateModal(trig)}
                                        type="button"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">
                                      <span className="text-[10px] sm:text-xs font-semibold">تعديل صيغة الرسالة</span>
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              </TableCell>
                            )}
                            <TableCell className="text-center py-3 sm:py-4 pl-4 sm:pl-6">
                              <ChannelToggles
                                inApp={inAppState.enabled}
                                whatsapp={whatsappState.enabled}
                                sms={smsState.enabled}
                                email={emailState.enabled}
                                disabled={!canByDepartment}
                                onToggle={(channel, val) => handleToggleTriggerSetting(trig.id, channel, val)}
                                inherited={{
                                  inApp: inAppState.isInherited,
                                  whatsapp: whatsappState.isInherited,
                                  sms: smsState.isInherited,
                                  email: emailState.isInherited,
                                }}
                              />
                            </TableCell>
                          </TableRow>
                        );
                      })}

                      {/* === قسم المالية والعقود === */}
                      <TableRow className="bg-slate-50/50 dark:bg-slate-900/30 hover:bg-transparent">
                        <TableCell colSpan={canEditMessageFormats ? 3 : 2} className="py-3 pr-4 sm:pr-6 text-right font-bold text-teal-600 dark:text-teal-400 text-xs sm:text-sm border-b border-border/40 border-t">
                          قسم المالية والعقود
                        </TableCell>
                      </TableRow>
                      {NOTIFICATION_TRIGGERS.filter(t => t.category === "financial" && !t.id.startsWith("custody_")).map(trig => {
                        const inAppState = getTriggerChannelState(trig.id, 'in_app');
                        const emailState = getTriggerChannelState(trig.id, 'email');
                        const whatsappState = getTriggerChannelState(trig.id, 'whatsapp');
                        const smsState = getTriggerChannelState(trig.id, 'sms');

                        return (
                          <TableRow key={trig.id} className="hover:bg-muted/20 transition-colors">
                            <TableCell className="py-3 sm:py-4 pr-4 sm:pr-6 text-right">
                              <div className="font-semibold text-xs sm:text-sm text-foreground">{trig.nameAr}</div>
                              {renderTruncatedPreview(trig.id)}
                            </TableCell>
                            {canEditMessageFormats && (
                              <TableCell className="text-center py-3 sm:py-4">
                                <TooltipProvider delayDuration={200}>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        variant="outline"
                                        size="icon"
                                        className="h-7 w-7 text-teal-650 dark:text-teal-400 bg-teal-50/70 hover:bg-teal-100/90 hover:text-teal-700 dark:bg-teal-950/20 dark:hover:bg-teal-950/40 border border-teal-100/30 dark:border-teal-900/30 rounded-lg shadow-xs transition-all duration-200 active:scale-95 mx-auto"
                                        onClick={() => handleOpenEditTemplateModal(trig)}
                                        type="button"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">
                                      <span className="text-[10px] sm:text-xs font-semibold">تعديل صيغة الرسالة</span>
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              </TableCell>
                            )}
                            <TableCell className="text-center py-3 sm:py-4 pl-4 sm:pl-6">
                              <ChannelToggles
                                inApp={inAppState.enabled}
                                whatsapp={whatsappState.enabled}
                                sms={smsState.enabled}
                                email={emailState.enabled}
                                disabled={!canByDepartment}
                                onToggle={(channel, val) => handleToggleTriggerSetting(trig.id, channel, val)}
                                inherited={{
                                  inApp: inAppState.isInherited,
                                  whatsapp: whatsappState.isInherited,
                                  sms: smsState.isInherited,
                                  email: emailState.isInherited,
                                }}
                              />
                            </TableCell>
                          </TableRow>
                        );
                      })}

                      {/* === قسم العهد المالية والاستثناءات === */}
                      <TableRow className="bg-slate-50/50 dark:bg-slate-900/30 hover:bg-transparent">
                        <TableCell colSpan={canEditMessageFormats ? 3 : 2} className="py-3 pr-4 sm:pr-6 text-right font-bold text-teal-600 dark:text-teal-400 text-xs sm:text-sm border-b border-border/40 border-t">
                          العهد المالية والاستثناءات
                        </TableCell>
                      </TableRow>
                      {NOTIFICATION_TRIGGERS.filter(t => t.id.startsWith("custody_")).map(trig => {
                        const inAppState = getTriggerChannelState(trig.id, 'in_app');
                        const emailState = getTriggerChannelState(trig.id, 'email');
                        const whatsappState = getTriggerChannelState(trig.id, 'whatsapp');
                        const smsState = getTriggerChannelState(trig.id, 'sms');

                        return (
                          <TableRow key={trig.id} className="hover:bg-muted/20 transition-colors">
                            <TableCell className="py-3 sm:py-4 pr-4 sm:pr-6 text-right">
                              <div className="font-semibold text-xs sm:text-sm text-foreground">{trig.nameAr}</div>
                              {renderTruncatedPreview(trig.id)}
                            </TableCell>
                            {canEditMessageFormats && (
                              <TableCell className="text-center py-3 sm:py-4">
                                <TooltipProvider delayDuration={200}>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        variant="outline"
                                        size="icon"
                                        className="h-7 w-7 text-teal-650 dark:text-teal-400 bg-teal-50/70 hover:bg-teal-100/90 hover:text-teal-700 dark:bg-teal-950/20 dark:hover:bg-teal-950/40 border border-teal-100/30 dark:border-teal-900/30 rounded-lg shadow-xs transition-all duration-200 active:scale-95 mx-auto"
                                        onClick={() => handleOpenEditTemplateModal(trig)}
                                        type="button"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">
                                      <span className="text-[10px] sm:text-xs font-semibold">تعديل صيغة الرسالة</span>
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              </TableCell>
                            )}
                            <TableCell className="text-center py-3 sm:py-4 pl-4 sm:pl-6">
                              <ChannelToggles
                                inApp={inAppState.enabled}
                                whatsapp={whatsappState.enabled}
                                sms={smsState.enabled}
                                email={emailState.enabled}
                                disabled={!canByDepartment}
                                onToggle={(channel, val) => handleToggleTriggerSetting(trig.id, channel, val)}
                                inherited={{
                                  inApp: inAppState.isInherited,
                                  whatsapp: whatsappState.isInherited,
                                  sms: smsState.isInherited,
                                  email: emailState.isInherited,
                                }}
                              />
                            </TableCell>
                          </TableRow>
                        );
                      })}

                      {/* === قسم برنامج مواسم === */}
                      <TableRow className="bg-slate-50/50 dark:bg-slate-900/30 hover:bg-transparent">
                        <TableCell colSpan={canEditMessageFormats ? 3 : 2} className="py-3 pr-4 sm:pr-6 text-right font-bold text-teal-600 dark:text-teal-400 text-xs sm:text-sm border-b border-border/40 border-t">
                          قسم برنامج مواسم
                        </TableCell>
                      </TableRow>
                      {NOTIFICATION_TRIGGERS.filter(t => t.category === "mawasim").map(trig => {
                        const inAppState = getTriggerChannelState(trig.id, 'in_app');
                        const emailState = getTriggerChannelState(trig.id, 'email');
                        const whatsappState = getTriggerChannelState(trig.id, 'whatsapp');
                        const smsState = getTriggerChannelState(trig.id, 'sms');

                        return (
                          <TableRow key={trig.id} className="hover:bg-muted/20 transition-colors">
                            <TableCell className="py-3 sm:py-4 pr-4 sm:pr-6 text-right">
                              <div className="font-semibold text-xs sm:text-sm text-foreground">{trig.nameAr}</div>
                              {renderTruncatedPreview(trig.id)}
                            </TableCell>
                            {canEditMessageFormats && (
                              <TableCell className="text-center py-3 sm:py-4">
                                <TooltipProvider delayDuration={200}>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        variant="outline"
                                        size="icon"
                                        className="h-7 w-7 text-teal-650 dark:text-teal-400 bg-teal-50/70 hover:bg-teal-100/90 hover:text-teal-700 dark:bg-teal-950/20 dark:hover:bg-teal-950/40 border border-teal-100/30 dark:border-teal-900/30 rounded-lg shadow-xs transition-all duration-200 active:scale-95 mx-auto"
                                        onClick={() => handleOpenEditTemplateModal(trig)}
                                        type="button"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">
                                      <span className="text-[10px] sm:text-xs font-semibold">تعديل صيغة الرسالة</span>
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              </TableCell>
                            )}
                            <TableCell className="text-center py-3 sm:py-4 pl-4 sm:pl-6">
                              <ChannelToggles
                                inApp={inAppState.enabled}
                                whatsapp={whatsappState.enabled}
                                sms={smsState.enabled}
                                email={emailState.enabled}
                                disabled={!canByDepartment}
                                onToggle={(channel, val) => handleToggleTriggerSetting(trig.id, channel, val)}
                                inherited={{
                                  inApp: inAppState.isInherited,
                                  whatsapp: whatsappState.isInherited,
                                  sms: smsState.isInherited,
                                  email: emailState.isInherited,
                                }}
                              />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                {/* عرض الجوال والآيباد العمودي للأحداث حسب الدور */}
                <div className="lg:hidden divide-y divide-border/40">
                  {[
                    { title: "قسم الطلبات والمساجد", items: NOTIFICATION_TRIGGERS.filter(t => t.category === "request") },
                    { title: "قسم المالية والعقود", items: NOTIFICATION_TRIGGERS.filter(t => t.category === "financial" && !t.id.startsWith("custody_")) },
                    { title: "العهد المالية والاستثناءات", items: NOTIFICATION_TRIGGERS.filter(t => t.id.startsWith("custody_")) },
                    { title: "قسم برنامج مواسم", items: NOTIFICATION_TRIGGERS.filter(t => t.category === "mawasim") },
                  ].map((section) => (
                    <div key={section.title}>
                      <div className="py-2.5 px-4 bg-slate-50/70 dark:bg-slate-900/40 font-bold text-teal-600 dark:text-teal-400 text-xs border-b border-border/40">
                        {section.title}
                      </div>
                      <div className="divide-y divide-border/40">
                        {section.items.map((trig) => {
                          const inAppState = getTriggerChannelState(trig.id, 'in_app');
                          const emailState = getTriggerChannelState(trig.id, 'email');
                          const whatsappState = getTriggerChannelState(trig.id, 'whatsapp');
                          const smsState = getTriggerChannelState(trig.id, 'sms');
                          return (
                            <div key={trig.id} className="p-3.5 sm:p-4 space-y-2.5 bg-card">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="font-semibold text-xs sm:text-sm text-foreground">{trig.nameAr}</div>
                                  {renderTruncatedPreview(trig.id)}
                                </div>
                                {canEditMessageFormats && (
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    className="h-9 w-9 shrink-0 text-teal-600 dark:text-teal-400 bg-teal-50/70 hover:bg-teal-100/90 border border-teal-200/50 rounded-lg"
                                    onClick={() => handleOpenEditTemplateModal(trig)}
                                    type="button"
                                    title="تعديل صيغة الرسالة"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </Button>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-2 pt-1">
                                <span className="text-[11px] font-medium text-muted-foreground">قنوات الإرسال:</span>
                                <div>
                                  <ChannelToggles
                                    inApp={inAppState.enabled}
                                    whatsapp={whatsappState.enabled}
                                    sms={smsState.enabled}
                                    email={emailState.enabled}
                                    disabled={!canByDepartment}
                                    onToggle={(channel, val) => handleToggleTriggerSetting(trig.id, channel, val)}
                                    inherited={{
                                      inApp: inAppState.isInherited,
                                      whatsapp: whatsappState.isInherited,
                                      sms: smsState.isInherited,
                                      email: emailState.isInherited,
                                    }}
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}

          {/* تبويب: التخصيص حسب الأشخاص */}
          {canShowUsersTab && (
            <TabsContent value="users" className="space-y-6 focus-visible:outline-none">
            <Card className="border border-border/50 shadow-sm overflow-hidden rounded-xl">
              <CardHeader className="bg-slate-50/50 dark:bg-slate-900/10 border-b border-border/50 p-4 sm:p-6">
                <CardTitle className="text-sm sm:text-base md:text-lg font-bold text-foreground">تخصيص استقبال إشعارات الطلبات والمالية للأشخاص</CardTitle>
                <CardDescription className="text-[11px] sm:text-xs md:text-sm mt-1 leading-relaxed">
                  حدد الموظفين الذين يتلقون إشعارات عند إنشاء وتغيير حالة وتحديث طلبات المستفيدين والمساجد (بما في ذلك إسناد الزيارات الميدانية وتقارير الاستجابة السريعة)، أو عند تحديثات الشؤون المالية والعقود والمشاريع.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {isLoadingStaff ? (
                  <div className="p-8 text-center text-muted-foreground flex flex-col items-center justify-center gap-3">
                    <div className="w-8 h-8 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
                    <span>جاري تحميل قائمة الموظفين...</span>
                  </div>
                ) : paginatedStaffUsers && paginatedStaffUsers.length > 0 ? (
                  <>
                    <div className="hidden lg:block w-full overflow-x-auto scrollbar-thin">
                      <Table className="min-w-[700px]">
                        <TableHeader>
                          <TableRow className="hover:bg-transparent bg-slate-50/30 dark:bg-slate-950/10 border-b border-border/40">
                            <TableHead className="text-right font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground pr-4 sm:pr-6">الموظف</TableHead>
                            <TableHead className="text-right font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground">البريد الإلكتروني</TableHead>
                            <TableHead className="text-right font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground">الدور الأساسي</TableHead>
                            <TableHead className="text-center py-3 sm:py-4 text-xs sm:text-sm">
                              <div className="flex items-center justify-center gap-1">
                                <span className="font-bold text-foreground">وصول إشعارات الطلبات والمساجد</span>
                              </div>
                            </TableHead>
                            <TableHead className="text-center font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground pl-4 sm:pl-6">وصول إشعارات المالية والعقود</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="divide-y divide-border/40">
                          {paginatedStaffUsers.map(user => {
                            const roleColor = roles.find(r => r.id === user.role)?.color || "bg-slate-500/10 text-slate-600 border-slate-500/20";
                            const roleLabel = dbRoles?.find(r => r.id === user.role)?.nameAr || user.role;
                            
                            return (
                              <TableRow key={user.id} className="hover:bg-muted/20 transition-colors">
                                <TableCell className="py-3 sm:py-4 pr-4 sm:pr-6 font-semibold text-xs sm:text-sm text-foreground">{user.name}</TableCell>
                                <TableCell className="py-3 sm:py-4 text-xs sm:text-sm text-muted-foreground">{user.email}</TableCell>
                                <TableCell className="py-3 sm:py-4">
                                  <Badge variant="outline" className={`text-[10px] sm:text-xs py-0.5 px-2 sm:px-2.5 rounded-full border font-medium ${roleColor}`}>
                                    {roleLabel}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-center py-3 sm:py-4">
                                  <ChannelToggles
                                    inApp={getUserChannelState(user.id, 'request').inApp}
                                    whatsapp={getUserChannelState(user.id, 'request').whatsapp}
                                    sms={getUserChannelState(user.id, 'request').sms}
                                    email={getUserChannelState(user.id, 'request').email}
                                    disabled={!canByPerson}
                                    onToggle={(channel, val) => handleToggleUserChannel(user.id, 'request', channel, val)}
                                    inherited={{
                                      inApp: getUserChannelState(user.id, 'request').isInherited.inApp,
                                      whatsapp: getUserChannelState(user.id, 'request').isInherited.whatsapp,
                                      sms: getUserChannelState(user.id, 'request').isInherited.sms,
                                      email: getUserChannelState(user.id, 'request').isInherited.email,
                                    }}
                                  />
                                </TableCell>
                                <TableCell className="text-center py-3 sm:py-4 pl-4 sm:pl-6">
                                  <ChannelToggles
                                    inApp={getUserChannelState(user.id, 'financial').inApp}
                                    whatsapp={getUserChannelState(user.id, 'financial').whatsapp}
                                    sms={getUserChannelState(user.id, 'financial').sms}
                                    email={getUserChannelState(user.id, 'financial').email}
                                    disabled={!canByPerson}
                                    onToggle={(channel, val) => handleToggleUserChannel(user.id, 'financial', channel, val)}
                                    inherited={{
                                      inApp: getUserChannelState(user.id, 'financial').isInherited.inApp,
                                      whatsapp: getUserChannelState(user.id, 'financial').isInherited.whatsapp,
                                      sms: getUserChannelState(user.id, 'financial').isInherited.sms,
                                      email: getUserChannelState(user.id, 'financial').isInherited.email,
                                    }}
                                  />
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>

                    {/* عرض الجوال والآيباد العمودي للأشخاص */}
                    <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-3 md:p-4 divide-border/40">
                      {paginatedStaffUsers.map(user => {
                        const roleColor = roles.find(r => r.id === user.role)?.color || "bg-slate-500/10 text-slate-600 border-slate-500/20";
                        const roleLabel = dbRoles?.find(r => r.id === user.role)?.nameAr || user.role;
                        return (
                          <div key={user.id} className="p-3.5 sm:p-4 md:rounded-xl md:border md:border-border/60 bg-card space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-sm text-foreground break-words">{user.name}</div>
                                <div className="text-xs text-muted-foreground break-all mt-0.5" dir="ltr">{user.email}</div>
                              </div>
                              <Badge variant="outline" className={`text-[10px] py-0.5 px-2 rounded-full border font-medium shrink-0 ${roleColor}`}>
                                {roleLabel}
                              </Badge>
                            </div>
                            <div className="space-y-2.5 pt-2 border-t border-border/40">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-muted-foreground">إشعارات الطلبات والمساجد</span>
                                <div className="shrink-0">
                                  <ChannelToggles
                                    inApp={getUserChannelState(user.id, 'request').inApp}
                                    whatsapp={getUserChannelState(user.id, 'request').whatsapp}
                                    sms={getUserChannelState(user.id, 'request').sms}
                                    email={getUserChannelState(user.id, 'request').email}
                                    disabled={!canByPerson}
                                    onToggle={(channel, val) => handleToggleUserChannel(user.id, 'request', channel, val)}
                                    inherited={{
                                      inApp: getUserChannelState(user.id, 'request').isInherited.inApp,
                                      whatsapp: getUserChannelState(user.id, 'request').isInherited.whatsapp,
                                      sms: getUserChannelState(user.id, 'request').isInherited.sms,
                                      email: getUserChannelState(user.id, 'request').isInherited.email,
                                    }}
                                  />
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-muted-foreground">إشعارات المالية والعقود</span>
                                <div className="shrink-0">
                                  <ChannelToggles
                                    inApp={getUserChannelState(user.id, 'financial').inApp}
                                    whatsapp={getUserChannelState(user.id, 'financial').whatsapp}
                                    sms={getUserChannelState(user.id, 'financial').sms}
                                    email={getUserChannelState(user.id, 'financial').email}
                                    disabled={!canByPerson}
                                    onToggle={(channel, val) => handleToggleUserChannel(user.id, 'financial', channel, val)}
                                    inherited={{
                                      inApp: getUserChannelState(user.id, 'financial').isInherited.inApp,
                                      whatsapp: getUserChannelState(user.id, 'financial').isInherited.whatsapp,
                                      sms: getUserChannelState(user.id, 'financial').isInherited.sms,
                                      email: getUserChannelState(user.id, 'financial').isInherited.email,
                                    }}
                                  />
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <Pagination
                      currentPage={usersPage}
                      totalPages={usersTotalPages}
                      onPageChange={setUsersPage}
                    />
                  </>
                ) : (
                  <div className="p-8 text-center text-muted-foreground">لا يوجد موظفون متاحون حالياً.</div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

          {/* تبويب: إشعارات المستفيد (طالب الخدمة) */}
          {canShowBeneficiaryTab && (
            <TabsContent value="beneficiary" className="space-y-6 focus-visible:outline-none">
              {(() => {
                const BENEFICIARY_SECTIONS = [
                  {
                    title: "قسم الحساب والتسجيل",
                    triggers: BENEFICIARY_NOTIFICATION_TRIGGERS.filter(t => t.category === "account")
                  },
                  {
                    title: "قسم المساجد",
                    triggers: BENEFICIARY_NOTIFICATION_TRIGGERS.filter(t => t.category === "mosque")
                  },
                  {
                    title: "قسم الطلبات والمراحل",
                    triggers: BENEFICIARY_NOTIFICATION_TRIGGERS.filter(t => t.category === "request")
                  },
                  {
                    title: "قسم طلبات الاستثناء",
                    triggers: BENEFICIARY_NOTIFICATION_TRIGGERS.filter(t => t.category === "exceptions")
                  },
                  {
                    title: "قسم استبيانات الرضا والتقييم",
                    triggers: BENEFICIARY_NOTIFICATION_TRIGGERS.filter(t => t.category === "surveys")
                  },
                  {
                    title: "قسم برنامج مواسم",
                    triggers: BENEFICIARY_NOTIFICATION_TRIGGERS.filter(t => t.category === "mawasim")
                  }
                ].filter(s => s.triggers.length > 0);

                return (
                  <Card className="border border-border/50 shadow-sm overflow-hidden rounded-xl">
                    <CardHeader className="bg-slate-50/50 dark:bg-slate-900/10 border-b border-border/50 p-4 sm:p-6">
                      <CardTitle className="text-sm sm:text-base md:text-lg font-bold text-foreground">
                        تخصيص إشعارات المستفيد (طالب الخدمة)
                      </CardTitle>
                      <CardDescription className="text-[11px] sm:text-xs md:text-sm mt-1 leading-relaxed">
                        حدد إشعارات المستفيد وقنوات الإرسال المحددة لكل حدث، مع إمكانية تعديل صياغة الرسائل.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="p-0">
                      <div className="hidden lg:block w-full overflow-x-auto scrollbar-thin">
                        <Table className="min-w-[600px]">
                          <TableHeader>
                            <TableRow className="hover:bg-transparent bg-slate-50/30 dark:bg-slate-950/10 border-b border-border/40">
                              <TableHead className="text-right font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground pr-4 sm:pr-6">
                                الحدث / المشغل
                              </TableHead>
                              {canEditBeneficiaryFormats && (
                                <TableHead className="text-center font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground">
                                  تعديل الصياغة
                                </TableHead>
                              )}
                              <TableHead className="text-center font-bold py-3 sm:py-4 text-xs sm:text-sm text-foreground pl-4 sm:pl-6">
                                قنوات الإرسال المحددة للحدث
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody className="divide-y divide-border/40">
                            {BENEFICIARY_SECTIONS.map((section, sIdx) => (
                              <React.Fragment key={section.title}>
                                <TableRow className="bg-slate-50/50 dark:bg-slate-900/30 hover:bg-transparent">
                                  <TableCell 
                                    colSpan={canEditBeneficiaryFormats ? 3 : 2} 
                                    className={`py-3 pr-4 sm:pr-6 text-right font-bold text-teal-600 dark:text-teal-400 text-xs sm:text-sm border-b border-border/40 ${sIdx > 0 ? "border-t" : ""}`}
                                  >
                                    {section.title}
                                  </TableCell>
                                </TableRow>
                                {section.triggers.map((trig) => {
                                  const inAppState = getBeneficiaryChannelState(trig.id, 'in_app');
                                  const emailState = getBeneficiaryChannelState(trig.id, 'email');
                                  const whatsappState = getBeneficiaryChannelState(trig.id, 'whatsapp');
                                  const smsState = getBeneficiaryChannelState(trig.id, 'sms');

                                  return (
                                    <TableRow key={trig.id} className="hover:bg-muted/20 transition-colors">
                                      <TableCell className="py-3 sm:py-4 pr-4 sm:pr-6 text-right">
                                        <div className="font-semibold text-xs sm:text-sm text-foreground">{trig.nameAr}</div>
                                        {renderTruncatedPreview(trig.id)}
                                      </TableCell>
                                      {canEditBeneficiaryFormats && (
                                        <TableCell className="text-center py-3 sm:py-4">
                                          <TooltipProvider delayDuration={200}>
                                            <Tooltip>
                                              <TooltipTrigger asChild>
                                                <Button
                                                  variant="outline"
                                                  size="icon"
                                                  className="h-7 w-7 text-teal-650 dark:text-teal-400 bg-teal-50/70 hover:bg-teal-100/90 hover:text-teal-700 dark:bg-teal-950/20 dark:hover:bg-teal-950/40 border border-teal-100/30 dark:border-teal-900/30 rounded-lg shadow-xs transition-all duration-200 active:scale-95 mx-auto"
                                                  onClick={() => handleOpenEditTemplateModal(trig)}
                                                  type="button"
                                                >
                                                  <Pencil className="w-3.5 h-3.5" />
                                                </Button>
                                              </TooltipTrigger>
                                              <TooltipContent side="top">
                                                <span className="text-[10px] sm:text-xs font-semibold">تعديل صيغة الرسالة</span>
                                              </TooltipContent>
                                            </Tooltip>
                                          </TooltipProvider>
                                        </TableCell>
                                      )}
                                      <TableCell className="text-center py-3 sm:py-4 pl-4 sm:pl-6">
                                        <ChannelToggles
                                          inApp={inAppState}
                                          whatsapp={whatsappState}
                                          sms={smsState}
                                          email={emailState}
                                          disabled={!canBeneficiary}
                                          onToggle={(channel, val) => handleToggleBeneficiaryChannel(trig.id, channel, val)}
                                        />
                                      </TableCell>
                                    </TableRow>
                                  );
                                })}
                              </React.Fragment>
                            ))}
                          </TableBody>
                        </Table>
                      </div>

                      {/* عرض الجوال والآيباد العمودي لإشعارات المستفيد */}
                      <div className="lg:hidden divide-y divide-border/40">
                        {BENEFICIARY_SECTIONS.map((section) => (
                          <div key={section.title}>
                            <div className="py-2.5 px-4 bg-slate-50/70 dark:bg-slate-900/40 font-bold text-teal-600 dark:text-teal-400 text-xs border-b border-border/40">
                              {section.title}
                            </div>
                            <div className="divide-y divide-border/40">
                              {section.triggers.map((trig) => {
                                const inAppState = getBeneficiaryChannelState(trig.id, 'in_app');
                                const emailState = getBeneficiaryChannelState(trig.id, 'email');
                                const whatsappState = getBeneficiaryChannelState(trig.id, 'whatsapp');
                                const smsState = getBeneficiaryChannelState(trig.id, 'sms');
                                return (
                                  <div key={trig.id} className="p-3.5 sm:p-4 space-y-2.5 bg-card">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0 flex-1">
                                        <div className="font-semibold text-xs sm:text-sm text-foreground">{trig.nameAr}</div>
                                        {renderTruncatedPreview(trig.id)}
                                      </div>
                                      {canEditBeneficiaryFormats && (
                                        <Button
                                          variant="outline"
                                          size="icon"
                                          className="h-9 w-9 shrink-0 text-teal-600 dark:text-teal-400 bg-teal-50/70 hover:bg-teal-100/90 border border-teal-200/50 rounded-lg"
                                          onClick={() => handleOpenEditTemplateModal(trig)}
                                          type="button"
                                          title="تعديل صيغة الرسالة"
                                        >
                                          <Pencil className="w-4 h-4" />
                                        </Button>
                                      )}
                                    </div>
                                    <div className="flex items-center justify-between gap-2 pt-1">
                                      <span className="text-[11px] font-medium text-muted-foreground">قنوات الإرسال:</span>
                                      <div>
                                        <ChannelToggles
                                          inApp={inAppState}
                                          whatsapp={whatsappState}
                                          sms={smsState}
                                          email={emailState}
                                          disabled={!canBeneficiary}
                                          onToggle={(channel, val) => handleToggleBeneficiaryChannel(trig.id, channel, val)}
                                        />
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                );
              })()}
            </TabsContent>
          )}



        </Tabs>
      )}

        {/* مودال تخصيص رسالة الإشعار */}
        <Dialog open={isEditTemplateOpen} onOpenChange={setIsEditTemplateOpen}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] max-w-xl max-h-[calc(100dvh-2rem)] overflow-y-auto text-right p-4 sm:p-6" dir="rtl" showCloseButton={false}>
            {/* زر إغلاق مخصص لتفادي تداخله جهة اليمين مع العناوين العربية */}
            <DialogClose className="absolute top-4 sm:top-5 left-4 sm:left-5 text-muted-foreground hover:text-foreground opacity-75 hover:opacity-100 transition-all rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-900 border border-transparent hover:border-border/40 focus:outline-none select-none active:scale-95 shadow-sm">
              <X className="h-4 w-4 sm:h-5 sm:w-5" />
              <span className="sr-only">إغلاق</span>
            </DialogClose>
            <DialogHeader className="text-right">
              <DialogTitle className="text-base sm:text-lg font-bold text-foreground flex items-center justify-start gap-2">
                <Pencil className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>تخصيص نص رسالة الإشعار</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-1 text-right">
                قم بتخصيص صياغة الإشعار للحدث: <strong className="text-foreground">{selectedTriggerForEdit?.nameAr}</strong>
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 my-4 text-right">
              <div className="space-y-2">
                <label className="text-xs sm:text-sm font-bold text-foreground block text-right">
                  نص رسالة الإشعار:
                </label>
                <div
                  ref={editorRefCallback}
                  id="template-editor"
                  contentEditable
                  suppressContentEditableWarning
                  onInput={debouncedSyncContent}
                  onClick={handleContentEditableClick}
                  onDragStart={handleDragStart}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onDragEnd={handleDragEnd}
                  className="w-full min-h-[120px] max-h-[250px] overflow-y-auto rounded-xl border border-border bg-background p-3 text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500/20 leading-relaxed text-right rtl cursor-text scrollbar-thin"
                  style={{ direction: 'rtl' }}
                />
              </div>

              {selectedTriggerForEdit?.variables && selectedTriggerForEdit.variables.length > 0 ? (
                (() => {
                  const usedVars = getUsedVariables(editingTemplateMessage, selectedTriggerForEdit.variables);
                  return (
                    <div className="space-y-2 bg-slate-50 dark:bg-slate-900/30 p-3.5 rounded-xl border border-border/40 text-right">
                      <span className="text-[11px] sm:text-xs font-bold text-slate-700 dark:text-slate-300 block text-right">
                        المتغيرات المتاحة (انقر على المتغير أو اسحبه لإدراجه في النص):
                      </span>
                      <div className="flex flex-wrap gap-2 mt-1.5 justify-start" dir="rtl">
                        {selectedTriggerForEdit.variables.map((variable: any) => {
                          const isUsed = usedVars[variable.placeholder];
                          return (
                            <button
                              key={variable.placeholder}
                              onClick={() => !isUsed && handleInsertVariable(variable.placeholder)}
                              draggable={!isUsed}
                              onDragStart={(e) => {
                                if (!isUsed) {
                                  e.dataTransfer.setData("text/plain", variable.placeholder);
                                }
                              }}
                              className={`inline-flex items-center gap-1.5 text-[11px] sm:text-xs py-1.5 px-3 rounded-lg border transition-all duration-250 select-none shadow-xs ${
                                 isUsed
                                   ? "opacity-65 cursor-not-allowed pointer-events-none bg-slate-100/80 dark:bg-slate-900/50 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-800"
                                   : "border-transparent bg-sidebar text-sidebar-foreground hover:bg-white hover:text-sidebar hover:border-sidebar-border dark:hover:bg-slate-950 dark:hover:text-teal-350 hover:-translate-y-0.5 cursor-pointer active:scale-95 transition-all"
                               }`}
                              title={isUsed ? "تم إدراج هذا المتغير بالفعل" : `إدراج ${variable.nameAr}`}
                              type="button"
                              disabled={isUsed}
                            >
                              <span className="font-semibold">{variable.placeholder}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="text-[11px] text-muted-foreground bg-slate-50 dark:bg-slate-900/30 p-3 rounded-lg border border-border/40 text-center">
                  لا توجد متغيرات ديناميكية متاحة لهذا الإشعار.
                </div>
              )}
            </div>

            <DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-start gap-2 border-t border-border/40 pt-4 mt-2">
              <Button
                onClick={handleSaveTemplate}
                className="w-full sm:w-auto bg-teal-600 hover:bg-teal-700 dark:bg-teal-700 dark:hover:bg-teal-600 text-white font-bold px-5 h-10 text-xs sm:text-sm rounded-xl transition-all shadow-sm"
                disabled={updateTemplateMutation.isPending}
              >
                {updateTemplateMutation.isPending ? "جاري الحفظ..." : "حفظ"}
              </Button>
              <Button
                variant="outline"
                onClick={() => setIsEditTemplateOpen(false)}
                className="w-full sm:w-auto font-semibold px-5 h-10 text-xs sm:text-sm rounded-xl"
                type="button"
              >
                إلغاء
              </Button>
            </DialogFooter>
            <style dangerouslySetInnerHTML={{__html: `
              @keyframes wiggle {
                0% { transform: scale(1.08) rotate(-3deg); }
                50% { transform: scale(1.08) rotate(3deg); }
                100% { transform: scale(1.08) rotate(-3deg); }
              }
              [data-type="variable-chip"] {
                transition: transform 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275), box-shadow 0.2s, opacity 0.2s;
              }
              [data-type="variable-chip"]:hover {
                transform: translateY(-1.5px) rotate(0.5deg);
                box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.15), 0 2px 4px -2px rgb(0 0 0 / 0.15);
              }
              [data-type="variable-chip"]:active {
                cursor: grabbing !important;
                transform: scale(1.08) rotate(-3deg) !important;
                box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.2), 0 4px 6px -4px rgb(0 0 0 / 0.2) !important;
                opacity: 0.9;
              }
              [data-type="variable-chip"].is-dragging {
                animation: wiggle 0.5s ease-in-out infinite !important;
                opacity: 0.85;
              }
            `}} />
          </DialogContent>
        </Dialog>
      </div>
    </DashboardLayout>
  );
}
