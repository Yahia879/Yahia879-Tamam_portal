import { z } from "zod";
import nodemailer from "nodemailer";
import dns from "dns";
import { promisify } from "util";
const dnsLookup = promisify(dns.lookup);
import dotenv from "dotenv";
import { router, protectedProcedure, adminProcedure } from "../_core/trpc";

dotenv.config();
import { getDb } from "../db";
import { mawasimRequests } from "../../drizzle/mawasim";
import { notifications, users, roles as rolesTable, suppliers, mosqueRequests, mosques, projects, notificationTriggerSettings, notificationTemplates } from "../../drizzle/schema";
import { eq, desc, and, sql, inArray, ne, or, like, isNull, getTableColumns } from "drizzle-orm";
import { notifyOwner } from "../_core/notification";
import { TRPCError } from "@trpc/server";
import { calculateUserPermissions } from "../permissions";
import { sendSms } from "../services/sms";
import { recordHandledException } from "../_core/runtime-log";
import { MAWASIM_APPROVAL_REVOKED_TEMPLATE, MAWASIM_APPROVAL_REVOKED_TRIGGER, MAWASIM_NOTIFICATION_RELATED_TYPE, MAWASIM_RESCHEDULE_TRIGGER, mawasimNotificationFallback } from "../../shared/mawasim";
import { beneficiaryAudienceSchema, directNotificationAccess } from "../../shared/notificationRecipients";
import { beneficiaryAudienceCondition, listRecipientMawasimSeasons, listRecipientProjects, listRecipientRequestSummaries } from "../services/notificationRecipients";

// أنواع الإشعارات (مطابقة للـ schema)
export const NOTIFICATION_TYPES = {
  info: "إشعار",
  success: "نجاح",
  warning: "تحذير",
  error: "خطأ",
  request_update: "تحديث طلب",
  system: "نظام",
  mosque: "مسجد",
  request: "طلب",
} as const;

export type NotificationType = "info" | "success" | "warning" | "error" | "request_update" | "system" | "mosque" | "request";

let transporter: nodemailer.Transporter | null = null;
let lastResolvedIp: string | null = null;
let lastResolvedTime = 0;

async function getTransporter() {
  const host = process.env.SMTP_HOST;
  const port = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT) : 587;
  const secure = process.env.SMTP_SECURE === "true";
  const user = process.env.SMTP_USER || "tamamgate@manarah.org.sa";
  const pass = process.env.SMTP_PASS || "pK9#mX2!vL7$qZ4*";
  const service = process.env.SMTP_SERVICE;

  const defaultTimeouts = {
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  };

  if (service) {
    if (!transporter) {
      transporter = nodemailer.createTransport({
        service,
        auth: {
          user,
          pass,
        },
        ...defaultTimeouts,
      });
    }
    return transporter;
  }

  if (host) {
    let connectHost = host;
    try {
      const now = Date.now();
      if (!lastResolvedIp || now - lastResolvedTime > 5 * 60 * 1000) {
        const { address } = await dnsLookup(host);
        lastResolvedIp = address;
        lastResolvedTime = now;
      }
      connectHost = lastResolvedIp;
    } catch (e) {
      console.warn("DNS lookup failed, using host directly:", e);
    }

    return nodemailer.createTransport({
      host: connectHost,
      port,
      secure,
      auth: {
        user,
        pass,
      },
      tls: {
        servername: host,
        rejectUnauthorized: false,
      },
      ...defaultTimeouts,
    });
  }

  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user,
        pass,
      },
      ...defaultTimeouts,
    });
  }

  return transporter;
}

export async function sendEmailNotification(
  to: string, 
  title: string, 
  message: string,
  actionUrl?: string,
  actionText?: string
) {
  const user = process.env.SMTP_USER || "tamamgate@manarah.org.sa";
  
  const formattedMessage = message.replace(/\n/g, "<br />");
  
  const buttonHtml = actionUrl ? `
    <div style="text-align: center; margin: 30px 0 25px 0;">
      <a href="${actionUrl}" target="_blank" style="background: linear-gradient(135deg, #d97706 0%, #b45309 100%); color: #ffffff; text-decoration: none; padding: 14px 34px; font-size: 16px; font-weight: bold; border-radius: 10px; display: inline-block; box-shadow: 0 4px 12px rgba(217, 119, 6, 0.35); letter-spacing: 0.3px;">
        ${actionText || "⭐️ تقييم الخدمة الآن ⭐️"}
      </a>
    </div>
  ` : "";

  try {
    const mailOptions = {
      from: `"جمعية عمارة المساجد (منارة)" <${user}>`,
      to,
      subject: title,
      text: `${message}\n\n${actionUrl ? `${actionText || 'رابط التقييم'}: ${actionUrl}` : ''}`,
      html: `
        <div style="direction: rtl; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; padding: 25px; border: 1px solid #e5e7eb; border-radius: 12px; max-width: 600px; margin: 0 auto; background-color: #ffffff;">
          <div style="text-align: center; margin-bottom: 20px; border-bottom: 2px solid #0d9488; padding-bottom: 15px;">
            <h2 style="color: #0d9488; margin: 0; font-size: 20px;">جمعية عمارة المساجد (منارة)</h2>
          </div>
          <p style="font-size: 16px; line-height: 1.6; color: #1f2937; font-weight: bold;">${title}</p>
          <div style="font-size: 14px; line-height: 1.7; color: #374151; background-color: #f9fafb; padding: 18px; border-radius: 8px; border-right: 4px solid #d97706;">
            ${formattedMessage}
          </div>
          ${buttonHtml}
          <hr style="border: none; border-top: 1px solid #f3f4f6; margin: 25px 0 15px 0;" />
          <p style="font-size: 12px; color: #9ca3af; text-align: center;">هذا البريد تم إرساله تلقائياً من نظام التنبيهات لجمعية عمارة المساجد (منارة).</p>
        </div>
      `,
    };

    const t = await getTransporter();
    const sendMailPromise = t.sendMail(mailOptions);
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error("SMTP timeout (15s)")), 15000)
    );
    const info: any = await Promise.race([sendMailPromise, timeoutPromise]);
    console.log(`Email sent successfully to ${to}: ${info?.messageId || "ok"}`);
    return true;
  } catch (error) {
    recordHandledException("notification.email", "NOTIFICATION_PROVIDER_FAILED", undefined, error);
    console.error("Error sending email notification:", error);
    return false;
  }
}

async function sendWhatsApp(phone: string, title: string, message: string): Promise<boolean> {
  const token = process.env.MOTTASL_API_TOKEN;
  const baseUrl = process.env.MOTTASL_API_URL || "https://api.mottasl.ai/v1";

  if (!token) {
    console.warn("WhatsApp notification skipped: MOTTASL_API_TOKEN is not configured in .env");
    return false;
  }

  // Format phone number: strip '+', '00', spaces, and make sure it has the country code.
  let formattedPhone = phone.replace(/[\s+-]/g, "");
  if (formattedPhone.startsWith("00")) {
    formattedPhone = formattedPhone.substring(2);
  }
  // If phone starts with '05' (Saudi mobile without country code), prepend '966'
  if (formattedPhone.startsWith("05") && formattedPhone.length === 10) {
    formattedPhone = "966" + formattedPhone.substring(1);
  }

  const url = `${baseUrl}/message/send?create=true`;
  const body = JSON.stringify({
    to: formattedPhone,
    type: "text",
    text: {
      body: `${title}\n\n${message}`
    }
  });

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body
    });

    const resText = await response.text();
    if (!response.ok) {
      recordHandledException("notification.whatsapp", "NOTIFICATION_PROVIDER_REJECTED", response.status);
      console.error(`Failed to send WhatsApp message. Status: ${response.status}, Response: ${resText}`);
      return false;
    } else {
      console.log(`WhatsApp message sent successfully to ${formattedPhone}. Response: ${resText}`);
      return true;
    }
  } catch (error) {
    recordHandledException("notification.whatsapp", "NOTIFICATION_PROVIDER_FAILED", undefined, error);
    console.error("Error sending WhatsApp message:", error);
    return false;
  }
}

const DEFAULT_TEMPLATES: Record<string, string> = {
  notes_response_submitted: "قام المستفيد {اسم_المستفيد} بتقديم رد على الملاحظات للطلب رقم {رقم_الطلب}",
  exception_request_submitted: "قام الإمام {اسم_الإمام} بتقديم طلب استثناء للطلب رقم {رقم_الطلب}",
  mosque_created: "تم إضافة مسجد جديد {اسم_المسجد} وهو بانتظار الموافقة",
  mosque_approved: "تم قبول طلب تسجيل المسجد الخاص بك: {اسم_المسجد}",
  request_created_admin: "قام المسؤول {اسم_المسؤول} بإنشاء طلب جديد رقم {رقم_الطلب}",
  request_created_beneficiary: "تم إنشاء طلب جديد رقم {رقم_الطلب} وهو بانتظار المعالجة",
  stage_initial_review: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: المراجعة الأولية",
  stage_field_visit: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: الزيارة الميدانية",
  field_visit_report_submitted: "تم رفع تقرير زيارة ميدانية من قبل الفريق الميداني للطلب رقم {رقم_الطلب}",
  quick_report_submitted: "تم رفع تقرير الاستجابة السريعة للطلب رقم {رقم_الطلب}",
  converted_to_project: "تم تحويل الطلب رقم {رقم_الطلب} إلى مشروع ويحتاج للتقييم المالي",
  stage_financial_eval: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: التقييم المالي واعتماد العرض",
  stage_contracting: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: التعاقد",
  stage_execution: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: التنفيذ",
  stage_closed: "قام المسؤول {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: الإغلاق",
  support_ticket_created: "تم إنشاء تذكرة دعم فني جديدة رقم #{رقم_التذكرة}",
  support_ticket_status_changed: "تم تغيير حالة تذكرة الدعم رقم #{رقم_التذكرة} إلى: {الحالة_الجديدة}",
  support_ticket_reply_added: "قام المسؤول {اسم_المرسل} بإضافة رد جديد على تذكرة الدعم رقم #{رقم_التذكرة}",
  supplier_created: "تم تسجيل مورد جديد في البوابة: \"{اسم_المورد}\" وهو بانتظار المراجعة والاعتماد",
  supplier_approved: "قام المسؤول {اسم_المسؤول} باعتماد المورد: \"{اسم_المورد}\" بنجاح",
  supplier_rejected: "قام المسؤول {اسم_المسؤول} برفض المورد: \"{اسم_المورد}\" بسبب: {السبب}",
  quotation_created: "تم إضافة عرض سعر جديد رقم \"{رقم_العرض}\" من قبل المورد \"{اسم_المورد}\" للطلب رقم {رقم_الطلب}",
  quotation_approved: "تم اعتماد عرض السعر رقم \"{رقم_العرض}\" للمورد \"{اسم_المورد}\" للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال",
  contract_created: "تم إنشاء عقد جديد رقم \"{رقم_العقد}\" مع المورد \"{اسم_المورد}\" للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال",
  contract_approved: "تم اعتماد العقد رقم \"{رقم_العقد}\" للمورد \"{اسم_المورد}\" للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال",
  progress_report_created: "تم إنشاء تقرير إنجاز جديد رقم \"{رقم_التقرير}\" للمشروع \"{اسم_المشروع}\" للطلب رقم {رقم_الطلب}",
  progress_report_approved: "تم اعتماد تقرير الإنجاز رقم \"{رقم_التقرير}\" للمشروع \"{اسم_المشروع}\" للطلب رقم {رقم_الطلب}",
  disbursement_request_created: "تم إنشاء طلب صرف جديد رقم \"{رقم_طلب_الصرف}\" للمشروع \"{اسم_المشروع}\" بقيمة {القيمة} ريال",
  disbursement_converted_to_order: "تم تحويل طلب الصرف رقم \"{رقم_طلب_الصرف}\" إلى أمر صرف رقم \"{رقم_أمر_الصرف}\" للمشروع \"{اسم_المشروع}\" بقيمة {القيمة} ريال",
  disbursement_order_approved: "تم الاعتماد المالي لأمر الصرف رقم \"{رقم_أمر_الصرف}\" (طلب رقم {رقم_طلب_الصرف}) للمشروع \"{اسم_المشروع}\" بقيمة {القيمة} ريال",
  disbursement_order_approved_request_only: "تم الاعتماد المالي لأمر الصرف رقم \"{رقم_أمر_الصرف}\" (طلب رقم {رقم_طلب_الصرف}) بقيمة {القيمة} ريال",
  disbursement_order_approved_general: "تم تحويل أمر الصرف رقم \"{رقم_أمر_الصرف}\" بقيمة {القيمة} ريال إلى الاعتماد المالي",
  disbursement_order_rejected: "تم رفض أمر الصرف رقم \"{رقم_أمر_الصرف}\" للمشروع \"{اسم_المشروع}\" بقيمة {القيمة} ريال بسبب: {السبب}",
  // مشغلات العهد المالية والاستثناءات
  custody_request_created: 'قام المسؤول {اسم_المسؤول} بتقديم طلب صرف عهدة مالية جديد رقم "{رقم_الطلب}" بمبلغ {المبلغ} ريال',
  custody_request_approved: 'تم اعتماد طلب العهدة المالية رقم "{رقم_الطلب}" بمبلغ {المبلغ} ريال من قبل المدير التنفيذي وتحويله لأمر صرف رقم "{رقم_أمر_الصرف}"',
  custody_order_executed: 'تم تنفيذ وصرف العهدة المالية رقم "{رقم_الطلب}" (أمر صرف رقم "{رقم_أمر_الصرف}") بمبلغ {المبلغ} ريال بنجاح',
  custody_exception_submitted: 'قام المسؤول {اسم_المسؤول} بتقديم طلب استثناء لصرف عهدة مالية جديدة لوجود عهدة سابقة قائمة برقم "{رقم_العهدة_السابقة}"',
  custody_exception_approved: 'تمت موافقة المدير التنفيذي على طلب الاستثناء الخاص بك، يمكنك الآن تقديم طلب عهدة مالية جديدة',
  // مشغلات إشعارات المستفيد (service_requester)
  beneficiary_account_approved: "مرحباً {اسم_المستفيد}، تم اعتماد وتفعيل حسابك بنجاح في بوابة تمام. يمكنك الآن تسجيل الدخول والاستفادة من الخدمات.",
  beneficiary_account_suspended: "مرحباً {اسم_المستفيد}، نود إفادتك بأنه تم تعليق/رفض حسابك في بوابة تمام بسبب: {السبب}. يرجى مراجعة البوابة وتعديل المطلوب.",
  beneficiary_registration_notes: "مرحباً {اسم_المستفيد}، تمت إضافة ملاحظات جديدة على طلب التسجيل الخاص بك: {الملاحظات}. يرجى تسجيل الدخول وتحديث البيانات المطلوبة.",
  beneficiary_mosque_created: "تم تسجيل {اسم_المسجد} بنجاح وهو بانتظار الموافقة والاعتماد",
  beneficiary_mosque_approved: "تم قبول طلب تسجيل {اسم_المسجد}",
  beneficiary_mosque_rejected: "تم رفض طلب تسجيل {اسم_المسجد} بسبب: {السبب}",
  beneficiary_request_created: "تم استلام طلبك رقم {رقم_الطلب} بنجاح وهو بانتظار المعالجة",
  beneficiary_request_status_changed: "تم تحديث حالة طلبك رقم {رقم_الطلب} إلى: {الحالة_الجديدة}",
  beneficiary_stage_initial_review: "تم استلام طلبك رقم {رقم_الطلب} وهو قيد المراجعة الأولية. سنتواصل معك قريباً.",
  beneficiary_stage_field_visit: "تمت الموافقة على طلبك رقم {رقم_الطلب} وسيتم جدولة زيارة ميدانية لمسجدك قريباً.",
  beneficiary_field_visit_scheduled: "تم جدولة زيارة ميدانية لطلبك رقم {رقم_الطلب} بتاريخ {تاريخ_الزيارة}",
  beneficiary_field_visit_completed: "تم إتمام الزيارة الميدانية لطلبك رقم {رقم_الطلب} وجارٍ الآن التقييم الفني.",
  beneficiary_technical_eval_convert_to_project: "تم اعتماد طلبك رقم {رقم_الطلب} وتحويله إلى مشروع",
  beneficiary_technical_eval_quick_response: "تم تحويل طلبك رقم {رقم_الطلب} لفريق الاستجابة السريعة",
  beneficiary_technical_eval_convert_to_donation: "تم اعتماد طلبك رقم {رقم_الطلب} وتحويله إلى فرصة تبرع",
  beneficiary_technical_eval_suspend: "تم تعليق طلبك رقم {رقم_الطلب} مؤقتاً",
  beneficiary_technical_eval_apologize: "نعتذر عن عدم إمكانية تنفيذ طلبك رقم {رقم_الطلب}",
  beneficiary_quick_response_completed: "تم تنفيذ وإتمام أعمال الاستجابة السريعة لطلبك رقم {رقم_الطلب}.",
  beneficiary_stage_financial_eval: "اكتمل جدول الكميات لطلبك رقم {رقم_الطلب} وجارٍ تقييم عروض الأسعار واعتمادها.",
  beneficiary_financial_approved: "تم اعتماد طلبك رقم {رقم_الطلب} مالياً بمبلغ {القيمة} ريال وتم الانتقال لمرحلة التعاقد",
  beneficiary_stage_contracting: "تم اعتماد عرض السعر لطلبك رقم {رقم_الطلب} وجارٍ الآن إعداد العقد مع المقاول.",
  beneficiary_stage_execution: "تم توقيع العقد لطلبك رقم {رقم_الطلب} وبدأت أعمال التنفيذ في مسجدك. يمكنك متابعة التقدم من بوابتك.",
  beneficiary_stage_handover: "تم الانتهاء من أعمال التنفيذ والانتقال إلى مرحلة التسليم النهائي لطلبك رقم {رقم_الطلب}.",
  beneficiary_stage_closed: "يسعدنا إعلامك باكتمال مشروع طلبك رقم {رقم_الطلب} وإغلاقه رسمياً. شكراً لثقتك بمنارة.",
  beneficiary_exception_submitted: "تم استلام طلب الاستثناء الخاص بك وهو قيد المراجعة حالياً من قبل الإدارة.",
  beneficiary_exception_approved: "تم قبول طلب الاستثناء الخاص بك، يمكنك الآن تقديم طلب جديد.",
  beneficiary_exception_rejected: "عذراً، تم رفض طلب الاستثناء الخاص بك.",
  beneficiary_survey_evaluation: "تم إغلاق طلبك رقم {رقم_الطلب} بنجاح. يسعدنا مشاركتك تقييم مستوى الخدمة المقدمة عبر الرابط المباشر.",
  beneficiary_survey_reminder: "السلام عليكم ورحمة الله وبركاته {اسم_المستفيد}، نود تذكيركم بلطف بأنه تم إغلاق طلبكم رقم {رقم_الطلب} بنجاح لدى جمعية عمارة المساجد (منارة). رأيكم واقتراحاتكم محل اهتمامنا البالغ وتسهم مباشرة في تطوير جودة خدماتنا لـ {اسم_المسجد}، نأمل منكم التكرم بالضغط على الرابط لتقييم الخدمة:\n\nشاكرين ومقدرين حسن تعاونكم الدائم.",
  beneficiary_survey_invite: "السلام عليكم ورحمة الله وبركاته {اسم_المستلم}، نود دعوتكم بلطف للمشاركة في استبيان قياس رضا المستفيدين لدى جمعية عمارة المساجد (منارة). رأيكم وملاحظاتكم تهمنا للغاية لتطوير خدماتنا والارتقاء برعاية بيوت الله، نأمل منكم التكرم بالضغط على الرابط أدناه لتعبئة الاستبيان:\n\nشاكرين ومقدرين حسن تعاونكم الدائم.",
  
  // مشغلات إشعارات برنامج سدانة (المسؤولين وموظفي النظام)
  sedana_inquiry_submitted: "قام إمام {اسم_المسجد} بتقديم استبيان احتياج جديد وهو بانتظار المراجعة والتدقيق",
  sedana_request_created: "تم تقديم طلب رعاية وتشغيل جديد رقم {رقم_الطلب} لـ {اسم_المسجد} وهو بانتظار دراسة الاحتياج المكتبي",
  sedana_evaluation_approved: "قام المسؤول {اسم_المسؤول} باعتماد دراسة وتدقيق الاحتياج السنوي للطلب رقم {رقم_الطلب} لـ {اسم_المسجد}",
  sedana_po_created: "تم إصدار أمر شراء جديد رقم \"{رقم_الأمر}\" لتأمين المستلزمات للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال",
  sedana_csr_created: "تم إصدار خطاب مسؤولية مجتمعية رقم \"{رقم_الخطاب}\" للشريك \"{اسم_الشريك}\" لتأمين المستلزمات للطلب رقم {رقم_الطلب}",
  sedana_inward_received: "تم تسجيل إذن إدخال مستودعي رقم \"{رقم_الإذن}\" بعدد {عدد_البنود} بنود لمستلزمات الطلب رقم {رقم_الطلب} لـ {اسم_المسجد}",
  sedana_outbound_created: "تم إصدار أمر صرف وتوزيع مجدول رقم \"{رقم_الأمر}\" للمستلزمات لـ {اسم_المسجد} ومسوغ صرف {مسوغ_الصرف}",
  sedana_delivery_confirmed: "قام إمام {اسم_المسجد} بتأكيد استلام شحنة المستلزمات رقم \"{رقم_الشحنة}\" بنجاح مع تقييم الخدمة {التقييم} من 5 نجوم",
  sedana_delivery_rejected: "قام إمام {اسم_المسجد} برفض استلام شحنة المستلزمات رقم \"{رقم_الشحنة}\" بسبب: {السبب}",
  sedana_cycle_reminder: "تذكير: اقترب موعد دورة التوريد القادمة لـ {اسم_المسجد} للطلب رقم {رقم_الطلب}. يرجى مراجعة المخزون وتجهيز أمر الصرف",
  sedana_handover_submitted: "تم نقل الطلب رقم {رقم_الطلب} لـ {اسم_المسجد} إلى مرحلة التسليم النهائي بعد استيفاء التوريدات",

  // مشغلات إشعارات برنامج سدانة (المستفيد / إمام المسجد)
  beneficiary_sedana_inquiry_approved: "مرحباً {اسم_المستفيد}، يسرنا إبلاغك باعتماد تأهيل {اسم_المسجد} لبرنامج سدانة. يمكنك الآن الدخول وتوقيع الاتفاقية وتقديم طلب الاحتياج السنوي.",
  beneficiary_sedana_inquiry_rejected: "مرحباً {اسم_المستفيد}، نود إفادتك بأنه تمت مراجعة استبيان {اسم_المسجد}: {السبب}",
  beneficiary_sedana_evaluation_approved: "السلام عليكم {اسم_المستفيد}، تم تدقيق واعتماد سلة الاحتياج السنوي ومعدلات التوريد الدوري لـ {اسم_المسجد} للطلب رقم {رقم_الطلب}.",
  beneficiary_sedana_procurement_approved: "تم اعتماد مسار تأمين مستلزمات سدانة لطلبك رقم {رقم_الطلب} والانتقال لمرحلة التشغيل والتنفيذ الميداني.",
  beneficiary_sedana_outbound_dispatched: "السلام عليكم {اسم_المستفيد}، تم تجهيز وجدولة شحنة مستلزمات سدانة رقم \"{رقم_الشحنة}\" لـ {اسم_المسجد} بتاريخ {تاريخ_التسليم}. يرجى التكرم بالاستلام والتأكيد فور وصولها.",
  beneficiary_sedana_delivery_confirmed: "شكراً لتعاونكم إمام {اسم_المسجد}، تم توثيق استلام شحنة مستلزمات سدانة رقم \"{رقم_الشحنة}\" بنجاح وتقييمكم المعتمد. نسأل الله أن يتقبل من الجميع.",
  beneficiary_sedana_cycle_reminder: "السلام عليكم {اسم_المستفيد}، نود إحاطتكم باقتراب موعد استحقاق الدفعة القادمة من مستلزمات النظافة والتعطير لـ {اسم_المسجد}.",
  beneficiary_sedana_handover: "تم الانتهاء من أعمال التوريد والتشغيل والانتقال لمرحلة التسليم النهائي للطلب رقم {رقم_الطلب} لـ {اسم_المسجد}.",

  // مشغلات إشعارات برنامج مواسم (الأدوار والمستفيد)
  mawasim_request_submitted: "وصل طلب جديد في برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد} ({اسم_الموسم}) من {اسم_المستفيد} وهو بانتظار المراجعة.",
  beneficiary_mawasim_request_submitted: "تم استلام طلبك في برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد} ({اسم_الموسم}) وهو قيد المراجعة.",
  [MAWASIM_APPROVAL_REVOKED_TRIGGER]: MAWASIM_APPROVAL_REVOKED_TEMPLATE,
  beneficiary_mawasim_request_scheduled: "تم تحديد موعد تنفيذ خدمات طلب برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد} بتاريخ {موعد_التنفيذ} — {الفترة_الزمنية}.",
  beneficiary_mawasim_request_rejected: "نعتذر عن عدم إمكانية تنفيذ طلب برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد} بسبب: {السبب}.",
};

const ALTERNATIVE_PATTERNS: Record<string, string[]> = {
  support_ticket_reply_added: [
    'قام المسؤول {اسم_المرسل} بإضافة رد جديد على تذكرة الدعم الخاصة بك رقم #{رقم_التذكرة}',
    'قام مقدم الطلب {اسم_المرسل} بإضافة رد جديد على تذكرة الدعم رقم #{رقم_التذكرة}',
    'قام مقدم الطلب {اسم_المرسل} بإضافة رد جديد على تذكرة الدعم الخاصة بك رقم #{رقم_التذكرة}',
    'قام المسؤول {اسم_المرسل} بإضافة رد جديد على تذكرة الدعم رقم #{رقم_التذكرة}'
  ],
  support_ticket_status_changed: [
    'تم تغيير حالة تذكرة الدعم الخاصة بك رقم #{رقم_التذكرة} إلى: {الحالة_الجديدة}',
    'تم تغيير حالة تذكرة الدعم رقم #{رقم_التذكرة} إلى: {الحالة_الجديدة}'
  ],
  notes_response_submitted: [
    'قام المستفيد {اسم_المستفيد} بتقديم رد على الملاحظات للطلب رقم {رقم_الطلب}',
    'قام المستفيد {اسم_المستفيد} بتقديم رد على الرفض للطلب رقم {رقم_الطلب}',
    'قام المستفيد {اسم_المستفيد} بتقديم رد على الملاحظات',
    'قام المستفيد {اسم_المستفيد} بتقديم رد على الرفض'
  ],
  mosque_created: [
    'تم تسجيل مسجد جديد "{اسم_المسجد}" وهو بانتظار الاعتماد',
    'تم إضافة مسجد جديد وهو بانتظار الموافقة',
    'قام {اسم_المسؤول} بتسجيل مسجد جديد "{اسم_المسجد}"'
  ],
  mosque_approved: [
    'تم قبول طلب تسجيل المسجد: {اسم_المسجد}',
    'تم قبول طلب تسجيل المسجد الخاص بك: {اسم_المسجد}'
  ],
  stage_initial_review: [
    'قام {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: المراجعة الأولية'
  ],
  stage_field_visit: [
    'قام {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: الزيارة الميدانية'
  ],
  stage_financial_eval: [
    'قام {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: التقييم المالي واعتماد العرض'
  ],
  stage_contracting: [
    'قام {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: التعاقد'
  ],
  stage_execution: [
    'قام {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: التنفيذ'
  ],
  stage_closed: [
    'قام {اسم_المسؤول} بنقل الطلب رقم {رقم_الطلب} إلى مرحلة: الإغلاق'
  ],
  disbursement_request_created: [
    'تم إنشاء طلب صرف جديد رقم "{رقم_طلب_الصرف}" ("{عنوان_الطلب}") للمشروع "{اسم_المشروع}" بقيمة {القيمة} ريال',
    'تم إنشاء طلب صرف جديد رقم "{رقم_طلب_الصرف}" ("{عنوان_الطلب}") بقيمة {القيمة} ريال'
  ],
  disbursement_converted_to_order: [
    'تم تحويل طلب الصرف رقم "{رقم_طلب_الصرف}" إلى أمر صرف رقم "{رقم_أمر_الصرف}" للمشروع "{اسم_المشروع}" بقيمة {القيمة} ريال',
    'تم تحويل طلب الصرف رقم "{رقم_طلب_الصرف}" إلى أمر صرف رقم "{رقم_أمر_الصرف}" بقيمة {القيمة} ريال'
  ],
  disbursement_order_approved: [
    'تم الاعتماد المالي لأمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم "{رقم_طلب_الصرف}") للمشروع "{اسم_المشروع}" بقيمة {القيمة} ريال',
    'تم الاعتماد المالي لأمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم {رقم_طلب_الصرف}) للمشروع "{اسم_المشروع}" بقيمة {القيمة} ريال',
    'تم الاعتماد المالي لأمر الصرف رقم "{رقم_أمر_الصرف}" للمشروع "{اسم_المشروع}" بقيمة {القيمة} ريال',
    'تم اعتماد أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم "{رقم_طلب_الصرف}") للمشروع "{اسم_المشروع}" بقيمة {القيمة} ريال',
    'تم اعتماد أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم {رقم_طلب_الصرف}) للمشروع "{اسم_المشروع}" بقيمة {القيمة} ريال'
  ],
  disbursement_order_approved_request_only: [
    'تم الاعتماد المالي لأمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم "{رقم_طلب_الصرف}") بقيمة {القيمة} ريال',
    'تم الاعتماد المالي لأمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم {رقم_طلب_الصرف}) بقيمة {القيمة} ريال',
    'تم اعتماد أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم "{رقم_طلب_الصرف}") بقيمة {القيمة} ريال',
    'تم اعتماد أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم {رقم_طلب_الصرف}) بقيمة {القيمة} ريال'
  ],
  disbursement_order_approved_general: [
    'تم تحويل أمر الصرف رقم "{رقم_أمر_الصرف}" بقيمة {القيمة} ريال إلى الاعتماد المالي',
    'تم تحويل أمر الصرف رقم "{رقم_أمر_الصرف}" للاعتماد المالي بقيمة {القيمة} ريال',
    'تم الاعتماد المالي لأمر الصرف رقم "{رقم_أمر_الصرف}" بقيمة {القيمة} ريال',
    'تم اعتماد أمر الصرف رقم "{رقم_أمر_الصرف}" بقيمة {القيمة} ريال'
  ],
  quotation_created: [
    'تم إضافة عرض سعر جديد رقم "{رقم_العرض}" من قبل المورد "{اسم_المورد}" للطلب رقم {رقم_الطلب}',
    'تم إضافة عرض سعر جديد رقم "{رقم_العرض}" من قبل المورد "{اسم_المورد}" ',
    'تم إضافة عرض سعر جديد رقم "{رقم_العرض}" من قبل المورد "{اسم_المورد}"'
  ],
  quotation_approved: [
    'تم اعتماد عرض السعر رقم "{رقم_العرض}" للمورد "{اسم_المورد}" للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال',
    'تم اعتماد عرض السعر رقم "{رقم_العرض}" للمورد "{اسم_المورد}"  بقيمة {القيمة} ريال',
    'تم اعتماد عرض السعر رقم "{رقم_العرض}" للمورد "{اسم_المورد}" بقيمة {القيمة} ريال'
  ],
  contract_created: [
    'تم إنشاء عقد جديد رقم "{رقم_العقد}" مع المورد "{اسم_المورد}" للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال',
    'تم إنشاء عقد جديد رقم "{رقم_العقد}" مع المورد "{اسم_المورد}"  بقيمة {القيمة} ريال',
    'تم إنشاء عقد جديد رقم "{رقم_العقد}" مع المورد "{اسم_المورد}" بقيمة {القيمة} ريال'
  ],
  contract_approved: [
    'تم اعتماد العقد رقم "{رقم_العقد}" للمورد "{اسم_المورد}" للطلب رقم {رقم_الطلب} بقيمة {القيمة} ريال',
    'تم اعتماد العقد رقم "{رقم_العقد}" للمورد "{اسم_المورد}"  بقيمة {القيمة} ريال',
    'تم اعتماد العقد رقم "{رقم_العقد}" للمورد "{اسم_المورد}" بقيمة {القيمة} ريال'
  ],
  progress_report_created: [
    'تم إنشاء تقرير إنجاز جديد رقم "{رقم_التقرير}" للمشروع "{اسم_المشروع}" للطلب رقم {رقم_الطلب}',
    'تم إنشاء تقرير إنجاز جديد رقم "{رقم_التقرير}" للمشروع "{اسم_المشروع}" ',
    'تم إنشاء تقرير إنجاز جديد رقم "{رقم_التقرير}" للمشروع "{اسم_المشروع}"'
  ],
  progress_report_approved: [
    'تم اعتماد تقرير الإنجاز رقم "{رقم_التقرير}" للمشروع "{اسم_المشروع}" للطلب رقم {رقم_الطلب}',
    'تم اعتماد تقرير الإنجاز رقم "{رقم_التقرير}" للمشروع "{اسم_المشروع}" ',
    'تم اعتماد تقرير الإنجاز رقم "{رقم_التقرير}" للمشروع "{اسم_المشروع}"'
  ],
  disbursement_order_pending_board_executive: [
    'تم تحويل أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم "{رقم_طلب_الصرف}") للمشروع "{اسم_المشروع}" للاعتماد المالي بقيمة {القيمة} ريال',
    'تم تحويل أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم "{رقم_طلب_الصرف}") للاعتماد المالي بقيمة {القيمة} ريال',
    'تم تحويل أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم {رقم_طلب_الصرف}) للمشروع "{اسم_المشروع}" للاعتماد المالي بقيمة {القيمة} ريال',
    'تم تحويل أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم {رقم_طلب_الصرف}) للاعتماد المالي بقيمة {القيمة} ريال',
    'تم تحويل أمر الصرف رقم "{رقم_أمر_الصرف}" للاعتماد المالي بقيمة {القيمة} ريال'
  ],
  disbursement_order_rejected: [
    'تم رفض أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم "{رقم_طلب_الصرف}") للمشروع "{اسم_المشروع}" بقيمة {القيمة} ريال بسبب: {السبب}',
    'تم رفض أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم "{رقم_طلب_الصرف}") بقيمة {القيمة} ريال بسبب: {السبب}',
    'تم رفض أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم {رقم_طلب_الصرف}) للمشروع "{اسم_المشروع}" بقيمة {القيمة} ريال بسبب: {السبب}',
    'تم رفض أمر الصرف رقم "{رقم_أمر_الصرف}" (طلب رقم {رقم_طلب_الصرف}) بقيمة {القيمة} ريال بسبب: {السبب}'
  ],
  beneficiary_stage_handover: [
    'تم الانتهاء من أعمال التنفيذ والانتقال إلى مرحلة التسليم النهائي لمشروع "{عنوان_المشروع}" لطلبك رقم {رقم_الطلب}.',
    'تم الانتهاء من أعمال التنفيذ والانتقال إلى مرحلة التسليم النهائي لطلبك رقم {رقم_الطلب}.',
    'اكتملت أعمال التنفيذ في مسجدك للطلب رقم {رقم_الطلب} وجارٍ الاستلام الرسمي.',
    'اكتملت أعمال التنفيذ لطلبك رقم {رقم_الطلب}، وهو الآن في مرحلة التسليم النهائي.'
  ],
  custody_request_created: [
    'قام المسؤول {اسم_المسؤول} بتقديم طلب صرف عهدة مالية جديد رقم "{رقم_الطلب}" بمبلغ {المبلغ} ريال',
    'قام المسؤول {اسم_المسؤول} بتقديم طلب صرف عهدة مالية جديد رقم "{رقم_الطلب}" لـ "{عنوان_العهدة}" بمبلغ {المبلغ} ريال',
    'قام الموظف ({اسم_المسؤول}) بتقديم طلب صرف عهدة مالية رقم {رقم_الطلب} بمبلغ {المبلغ} ريال. بانتظار الاعتماد.'
  ],
  custody_request_approved: [
    'تم اعتماد طلب العهدة المالية رقم "{رقم_الطلب}" بمبلغ {المبلغ} ريال من قبل المدير التنفيذي وتحويله لأمر صرف رقم "{رقم_أمر_الصرف}"',
    'تم اعتماد طلب العهدة ({رقم_الطلب}) بمبلغ {المبلغ} ريال وتحويله لأمر صرف رقم ({رقم_أمر_الصرف}) لدى الإدارة المالية.'
  ],
  custody_order_executed: [
    'تم تنفيذ وصرف العهدة المالية رقم "{رقم_الطلب}" (أمر صرف رقم "{رقم_أمر_الصرف}") بمبلغ {المبلغ} ريال بنجاح',
    'تم تنفيذ وصرف العهدة المالية رقم "{رقم_الطلب}" (أمر صرف رقم "{رقم_أمر_الصرف}") بنجاح'
  ],
  custody_exception_submitted: [
    'قام المسؤول {اسم_المسؤول} بتقديم طلب استثناء لصرف عهدة مالية جديدة لوجود عهدة سابقة قائمة برقم "{رقم_العهدة_السابقة}"',
    'قام الموظف ({اسم_المسؤول}) بطلب استثناء لتقديم عهدة جديدة رغم وجود عهدة سابقة قائمة ({رقم_العهدة_السابقة}). بانتظار المراجعة والاعتماد.'
  ],
  custody_exception_approved: [
    'تمت موافقة المدير التنفيذي على طلب الاستثناء الخاص بك، يمكنك الآن تقديم طلب عهدة مالية جديدة',
    'وافق المدير التنفيذي على طلب الاستثناء الخاص بك. يمكنك الآن تقديم طلب صرف عهدة جديدة.'
  ]
};

function formatCustomMessage(defaultTemplate: string, customTemplate: string, actualMessage: string, triggerId?: string): string {
  try {
    const candidateTemplates = [defaultTemplate];
    if (triggerId && ALTERNATIVE_PATTERNS[triggerId]) {
      candidateTemplates.push(...ALTERNATIVE_PATTERNS[triggerId]);
    }

    for (const tpl of candidateTemplates) {
      let regexStr = tpl.replace(/[-\/\\^$*+?.()|[\]{}]/g, (match) => {
        if (match === '{' || match === '}') return match;
        return '\\' + match;
      });

      const placeholders: string[] = [];
      const placeholderRegex = /\{([^}]+)\}/g;
      let match;
      while ((match = placeholderRegex.exec(tpl)) !== null) {
        placeholders.push(match[1]);
      }

      let pattern = regexStr;
      placeholders.forEach((placeholder) => {
        pattern = pattern.replace(`{${placeholder}}`, "([\\s\\S]+?)");
      });

      const regex = new RegExp(`^${pattern}$`);
      const actualMatch = actualMessage.match(regex);

      if (actualMatch) {
        let result = customTemplate;
        placeholders.forEach((placeholder, index) => {
          const value = actualMatch[index + 1];
          if (value) {
            result = result.replace(new RegExp(`\\{${placeholder}\\}`, 'g'), value);
          }
        });
        return result;
      }
    }
  } catch (error) {
    console.error("Error formatting custom message:", error);
  }
  return actualMessage;
}

export async function createNotification(data: {
  userId: number;
  type: NotificationType;
  title: string;
  message: string;
  relatedType?: string;
  relatedId?: number;
  triggerId?: string;
  renderTemplate?: (template: string) => string;
}) {
  const db = await getDb();
  if (!db) return null;

  try {
    // 1. Fetch user details first
    const [user] = await db
      .select({ 
        role: users.role, 
        phone: users.phone,
        email: users.email,
        receiveBeneficiaryNotifications: users.receiveBeneficiaryNotifications,
        receiveBeneficiaryEmail: users.receiveBeneficiaryEmail,
        receiveBeneficiaryWhatsapp: users.receiveBeneficiaryWhatsapp,
        receiveBeneficiarySms: users.receiveBeneficiarySms,
        receiveRequestNotifications: users.receiveRequestNotifications,
        receiveRequestEmail: users.receiveRequestEmail,
        receiveRequestWhatsapp: users.receiveRequestWhatsapp,
        receiveRequestSms: users.receiveRequestSms,
        receiveFinancialAndContractNotifications: users.receiveFinancialAndContractNotifications,
        receiveFinancialEmail: users.receiveFinancialEmail,
        receiveFinancialWhatsapp: users.receiveFinancialWhatsapp,
        receiveFinancialSms: users.receiveFinancialSms,
      })
      .from(users)
      .where(eq(users.id, data.userId))
      .limit(1);

    if (!user) return null;

    // 2. Fetch role settings
    const [roleSetting] = await db
      .select({
        receiveBeneficiaryNotifications: rolesTable.receiveBeneficiaryNotifications,
        receiveBeneficiaryEmail: rolesTable.receiveBeneficiaryEmail,
        receiveBeneficiaryWhatsapp: rolesTable.receiveBeneficiaryWhatsapp,
        receiveBeneficiarySms: rolesTable.receiveBeneficiarySms,
        
        receiveRequestNotifications: rolesTable.receiveRequestNotifications,
        receiveRequestEmail: rolesTable.receiveRequestEmail,
        receiveRequestWhatsapp: rolesTable.receiveRequestWhatsapp,
        receiveRequestSms: rolesTable.receiveRequestSms,
        
        receiveFinancialAndContractNotifications: rolesTable.receiveFinancialAndContractNotifications,
        receiveFinancialEmail: rolesTable.receiveFinancialEmail,
        receiveFinancialWhatsapp: rolesTable.receiveFinancialWhatsapp,
        receiveFinancialSms: rolesTable.receiveFinancialSms,
      })
      .from(rolesTable)
      .where(eq(rolesTable.id, user.role))
      .limit(1);

    // الكشف عن الـ triggerId بناءً على المدخل المباشر أو الفحص التلقائي للبيانات
    let triggerId: string | null = data.triggerId || null;

    if (!triggerId && user.role === "service_requester") {
      if (data.title.includes("اعتماد حسابك") || data.message.includes("تم اعتماد وتفعيل حسابك")) {
        triggerId = "beneficiary_account_approved";
      } else if (data.title.includes("تعليق/رفض حسابك") || data.title.includes("إيقاف/رفض حسابك") || data.message.includes("تم تعليق/رفض حسابك") || data.message.includes("تم رفض أو تعليق حسابك")) {
        triggerId = "beneficiary_account_suspended";
      } else if (data.title.includes("ملاحظات جديدة على طلب التسجيل") || data.message.includes("ملاحظات جديدة على طلب التسجيل")) {
        triggerId = "beneficiary_registration_notes";
      } else if (data.title === "رفض طلب تسجيل المسجد" || data.message.includes("تم رفض طلب تسجيل المسجد")) {
        triggerId = "beneficiary_mosque_rejected";
      } else if (data.title === "تم اعتماد المسجد" || data.message.includes("تم قبول طلب تسجيل المسجد الخاص بك")) {
        triggerId = "beneficiary_mosque_approved";
      } else if (data.title === "مسجد جديد" && (data.message.includes("بانتظار الموافقة") || data.message.includes("بانتظار الاعتماد"))) {
        triggerId = "beneficiary_mosque_created";
      } else if (data.title === "طلب جديد" && data.message.includes("بانتظار المعالجة")) {
        triggerId = "beneficiary_request_created";
      } else if (data.title === "تحديث حالة الطلب") {
        triggerId = "beneficiary_request_status_changed";
      } else if (data.title === "✅ تم استلام طلبك" || data.message.includes("المراجعة الأولية")) {
        triggerId = "beneficiary_stage_initial_review";
      } else if (data.title === "📋 جدولة زيارة ميدانية" || data.message.includes("زيارة ميدانية لمسجدك قريباً")) {
        triggerId = "beneficiary_stage_field_visit";
      } else if (data.title === "تم جدولة زيارة ميدانية" || data.message.includes("جدولة زيارة ميدانية لطلبك")) {
        triggerId = "beneficiary_field_visit_scheduled";
      } else if (data.title === "إتمام الزيارة الميدانية" || data.message.includes("تم إتمام الزيارة الميدانية لطلبك")) {
        triggerId = "beneficiary_field_visit_completed";
      } else if (data.title === "تحديث التقييم الفني" || data.message.includes("التقييم الفني")) {
        if (data.message.includes("وتحويله إلى مشروع")) {
          triggerId = "beneficiary_technical_eval_convert_to_project";
        } else if (data.message.includes("الاستجابة السريعة")) {
          triggerId = "beneficiary_technical_eval_quick_response";
        } else if (data.message.includes("فرصة تبرع")) {
          triggerId = "beneficiary_technical_eval_convert_to_donation";
        } else if (data.message.includes("تعليق طلبك")) {
          triggerId = "beneficiary_technical_eval_suspend";
        } else if (data.message.includes("نعتذر عن عدم إمكانية")) {
          triggerId = "beneficiary_technical_eval_apologize";
        }
      } else if (data.title === "إتمام الاستجابة السريعة" || data.message.includes("تم تنفيذ وإتمام أعمال الاستجابة السريعة")) {
        triggerId = "beneficiary_quick_response_completed";
      } else if (data.title === "💰 تقييم العروض المالية" || data.message.includes("تقييم عروض الأسعار واعتمادها")) {
        triggerId = "beneficiary_stage_financial_eval";
      } else if (data.title === "تم اعتماد طلبك مالياً" || data.message.includes("مالياً بمبلغ")) {
        triggerId = "beneficiary_financial_approved";
      } else if (data.title === "📝 مرحلة التعاقد" || data.message.includes("إعداد العقد مع المقاول")) {
        triggerId = "beneficiary_stage_contracting";
      } else if (data.title === "🏗️ بدء التنفيذ" || data.message.includes("بدأت أعمال التنفيذ في مسجدك")) {
        triggerId = "beneficiary_stage_execution";
      } else if (
        data.title === "🎉 اكتمال التنفيذ" || 
        data.title.includes("التسليم النهائي") || 
        data.title.includes("مرحلة التسليم") || 
        (data.message.includes("اكتمال التنفيذ") && data.message.includes("الاستلام الرسمي")) || 
        data.message.includes("مرحلة التسليم النهائي") ||
        data.message.includes("مرحلة التسليم")
      ) {
        triggerId = "beneficiary_stage_handover";
      } else if (data.title === "✨ تم إغلاق الطلب بنجاح" || data.message.includes("إغلاقه رسمياً")) {
        triggerId = "beneficiary_stage_closed";
      } else if (data.title === "تم تقديم طلب الاستثناء") {
        triggerId = "beneficiary_exception_submitted";
      } else if (data.title === "تم قبول طلب الاستثناء") {
        triggerId = "beneficiary_exception_approved";
      } else if (data.title === "تم رفض طلب الاستثناء") {
        triggerId = "beneficiary_exception_rejected";
      } else if (data.title.includes("تذكير: تقييم رضا المستفيد") || data.message.includes("الرسالة التذكيرية")) {
        triggerId = "beneficiary_survey_reminder";
      } else if (data.title.includes("تقييم رضا المستفيد") || data.relatedType === "request_evaluation") {
        triggerId = "beneficiary_survey_evaluation";
      } else if (data.title.includes("استبيان") || data.relatedType === "evaluation") {
        triggerId = "beneficiary_survey_invite";
      }
    }

    if (!triggerId) {
      if (data.title === "تقديم رد على الرفض" || data.title === "تقديم رد على الملاحظات" || data.message.includes("بتقديم رد على")) {
        triggerId = "notes_response_submitted";
      } else if (data.title === "طلب استثناء جديد" || data.message.includes("بتقديم طلب استثناء")) {
        triggerId = "exception_request_submitted";
      } else if (data.title === "طلب جديد مضاف من مسؤول" || (data.title === "طلب جديد" && data.message.includes("بإنشاء طلب"))) {
        triggerId = "request_created_admin";
      } else if (data.title === "طلب جديد" && data.message.includes("بانتظار المعالجة")) {
        triggerId = "request_created_beneficiary";
      } else if (data.message.includes("المراجعة الأولية")) {
        triggerId = "stage_initial_review";
      } else if (data.message.includes("الزيارة الميدانية")) {
        triggerId = "stage_field_visit";
      } else if (data.title === "تم رفع تقرير المعاينة الميدانية" || data.message.includes("تقرير زيارة ميدانية")) {
        triggerId = "field_visit_report_submitted";
      } else if (data.title === "تم رفع تقرير الاستجابة السريعة" || data.message.includes("تقرير الاستجابة السريعة")) {
        triggerId = "quick_report_submitted";
      } else if (data.title === "مشروع جديد للتقييم المالي" || data.message.includes("إلى مشروع ويحتاج للتقييم المالي")) {
        triggerId = "converted_to_project";
      } else if (data.message.includes("التقييم المالي واعتماد العرض")) {
        triggerId = "stage_financial_eval";
      } else if (data.message.includes("التعاقد")) {
        triggerId = "stage_contracting";
      } else if (data.message.includes("التنفيذ")) {
        triggerId = "stage_execution";
      } else if (data.message.includes("الإغلاق") || data.message.includes("closed") || data.message.includes("إغلاق")) {
        triggerId = "stage_closed";
      } else if (data.message.includes("بانتظار الموافقة") || data.message.includes("بانتظار الاعتماد") || data.title === "تسجيل مسجد من قبل مسؤول") {
        triggerId = "mosque_created";
      } else if (data.title === "تم اعتماد المسجد" || data.message.includes("تم قبول طلب تسجيل المسجد")) {
        triggerId = "mosque_approved";
      } else if (data.title === "مورد جديد قيد المراجعة" || data.message.includes("تم تسجيل مورد جديد في البوابة")) {
        triggerId = "supplier_created";
      } else if (data.title === "اعتماد مورد" || data.message.includes("باعتماد المورد")) {
        triggerId = "supplier_approved";
      } else if (data.title === "رفض مورد" || data.message.includes("برفض المورد")) {
        triggerId = "supplier_rejected";
      } else if (data.title === "إضافة عرض سعر جديد" || data.message.includes("تم إضافة عرض سعر جديد")) {
        triggerId = "quotation_created";
      } else if (data.title === "اعتماد عرض سعر" || data.message.includes("تم اعتماد عرض السعر")) {
        triggerId = "quotation_approved";
      } else if (data.title === "إنشاء عقد جديد" || data.title === "عقد جديد" || data.message.includes("تم إنشاء عقد جديد")) {
        triggerId = "contract_created";
      } else if (data.title === "اعتماد عقد" || data.message.includes("تم اعتماد العقد")) {
        triggerId = "contract_approved";
      } else if (data.title === "إنشاء تقرير إنجاز" || data.message.includes("تم إنشاء تقرير إنجاز جديد")) {
        triggerId = "progress_report_created";
      } else if (data.title === "اعتماد تقرير إنجاز" || data.message.includes("تم اعتماد تقرير الإنجاز")) {
        triggerId = "progress_report_approved";
      } else if (data.title === "إنشاء طلب صرف" || data.message.includes("تم إنشاء طلب صرف جديد")) {
        triggerId = "disbursement_request_created";
      } else if (data.title === "تحويل إلى أمر صرف" || data.message.includes("تم تحويل طلب الصرف")) {
        triggerId = "disbursement_converted_to_order";
      } else if (data.title === "الاعتماد المالي" || data.title === "اعتماد أمر صرف" || data.message.includes("الاعتماد المالي لأمر الصرف") || data.message.includes("تم اعتماد أمر الصرف") || data.message.includes("للاعتماد المالي")) {
        if (data.message.includes("طلب رقم") && data.message.includes("للمشروع")) {
          triggerId = "disbursement_order_approved";
        } else if (data.message.includes("طلب رقم")) {
          triggerId = "disbursement_order_approved_request_only";
        } else {
          triggerId = "disbursement_order_approved_general";
        }
      } else if (data.title === "رفض أمر صرف" || data.message.includes("تم رفض أمر الصرف")) {
        triggerId = "disbursement_order_rejected";
      } else if (data.title === "تذكرة دعم فني جديدة" || data.message.includes("بتقديم تذكرة دعم فني جديدة")) {
        triggerId = "support_ticket_created";
      } else if (data.title === "تحديث حالة التذكرة" || data.message.includes("تغيير حالة تذكرة الدعم")) {
        triggerId = "support_ticket_status_changed";
      } else if (data.title === "رد جديد على التذكرة" || data.message.includes("بإضافة رد جديد على تذكرة الدعم")) {
        triggerId = "support_ticket_reply_added";
      } else if (data.title.includes("استبيان احتياج") || data.title.includes("استبيان تأهيل سدانة") || data.message.includes("استبيان احتياج") || data.message.includes("استبيان تأهيل لبرنامج سدانة")) {
        triggerId = "sedana_inquiry_submitted";
      } else if (data.title.includes("اعتماد استبيان الاحتياج") || data.title.includes("تأهيل المسجد لبرنامج سدانة") || data.message.includes("اعتماد تأهيل")) {
        triggerId = "beneficiary_sedana_inquiry_approved";
      } else if (data.title.includes("تحديث بشأن استبيان") || data.message.includes("مراجعة استبيان")) {
        triggerId = "beneficiary_sedana_inquiry_rejected";
      } else if (data.title.includes("طلب رعاية وتشغيل") || data.title.includes("طلب سدانة جديد") || data.message.includes("طلب رعاية وتشغيل")) {
        triggerId = "sedana_request_created";
      } else if (data.title.includes("اعتماد دراسة وتدقيق الاحتياج") || data.title.includes("اعتماد دراسة احتياج") || data.message.includes("سلة الاحتياج السنوي")) {
        triggerId = data.title.includes("مسجدك") || data.message.includes("السلام عليكم، تم تدقيق") ? "beneficiary_sedana_evaluation_approved" : "sedana_evaluation_approved";
      } else if (data.title.includes("إصدار أمر شراء") || data.title.includes("أمر شراء سدانة") || data.message.includes("أمر شراء جديد رقم")) {
        triggerId = "sedana_po_created";
      } else if (data.title.includes("خطاب شراكة مجتمعية") || data.title.includes("خطاب مسؤولية مجتمعية")) {
        triggerId = "sedana_csr_created";
      } else if (data.title.includes("إذن توريد وإدخال") || data.message.includes("إذن إدخال مستودعي")) {
        triggerId = "sedana_inward_received";
      } else if (data.title.includes("انطلاق وجدولة شحنة") || data.title.includes("شحنة مستلزمات") || data.message.includes("شحنة مستلزمات سدانة رقم")) {
        triggerId = "beneficiary_sedana_outbound_dispatched";
      } else if (data.title.includes("إصدار أمر صرف وتجهيز شحنة") || data.message.includes("أمر صرف وتوزيع مجدول")) {
        triggerId = "sedana_outbound_created";
      } else if (data.title.includes("تأكيد استلام") || data.title.includes("توثيق استلام") || data.title.includes("تم توثيق استلام")) {
        triggerId = data.title.includes("شكراً") || data.title.includes("توثيق") ? "beneficiary_sedana_delivery_confirmed" : "sedana_delivery_confirmed";
      } else if (data.title.includes("رفض استلام شحنة") || data.message.includes("برفض استلام شحنة")) {
        triggerId = "sedana_delivery_rejected";
      } else if (data.title.includes("دورة التوريد القادمة") || data.title.includes("الدفعة الدورية القادمة") || data.message.includes("الدفعة القادمة من مستلزمات")) {
        triggerId = data.title.includes("موعد توريد") || data.title.includes("الدفعة الدورية") ? "beneficiary_sedana_cycle_reminder" : "sedana_cycle_reminder";
      } else if (data.title.includes("تسليم الطلب ونقله لمرحلة التسليم") || data.title.includes("تسليم طلب سدانة") || data.title.includes("اكتمال التوريدات والتشغيل") || data.title.includes("اكتمال توريدات وتشغيل سدانة")) {
        triggerId = data.title.includes("اكتمال") ? "beneficiary_sedana_handover" : "sedana_handover_submitted";
      }
    }

    const financialTriggerIds = [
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

    let isInAppEnabled = false;
    let isEmailEnabled = false;
    let isWhatsappEnabled = false;
    let isSmsEnabled = false;

    if (user.role === "service_requester") {
      // إعدادات القنوات الافتراضية للمستفيد (معطلة بشكل تلقائي، وتفعل فقط إذا قام المسؤول بتفعيلها)
      isInAppEnabled = false;
      isEmailEnabled = false;
      isWhatsappEnabled = false;
      isSmsEnabled = false;
    } else {
      const isFinancial = 
        (triggerId && financialTriggerIds.includes(triggerId)) ||
        data.relatedType?.startsWith("disbursement") || 
        data.relatedType === "contract" || 
        (data.type as string) === "financial";

      const isRequest = 
        data.relatedType === "request" || 
        data.relatedType === "support_ticket" || 
        data.type === "request" || 
        data.type === "request_update" ||
        data.type === "mosque" ||
        Boolean(data.relatedType && data.relatedType.startsWith("sedana")) ||
        Boolean(data.relatedType && data.relatedType.startsWith("mawasim")) ||
        (triggerId !== null && triggerId.startsWith("sedana_")) ||
        (triggerId !== null && triggerId.startsWith("mawasim_")) ||
        triggerId === "exception_request_submitted" ||
        (triggerId !== null && triggerId.startsWith("support_ticket_"));

      if (isFinancial) {
        isInAppEnabled = !!user.receiveFinancialAndContractNotifications || !!(roleSetting && roleSetting.receiveFinancialAndContractNotifications);
        isEmailEnabled = !!user.receiveFinancialEmail || !!(roleSetting && roleSetting.receiveFinancialEmail);
        isWhatsappEnabled = !!user.receiveFinancialWhatsapp || !!(roleSetting && roleSetting.receiveFinancialWhatsapp);
        isSmsEnabled = !!user.receiveFinancialSms || !!(roleSetting && roleSetting.receiveFinancialSms);
      } else if (isRequest) {
        isInAppEnabled = !!user.receiveRequestNotifications || !!(roleSetting && roleSetting.receiveRequestNotifications);
        isEmailEnabled = !!user.receiveRequestEmail || !!(roleSetting && roleSetting.receiveRequestEmail);
        isWhatsappEnabled = !!user.receiveRequestWhatsapp || !!(roleSetting && roleSetting.receiveRequestWhatsapp);
        isSmsEnabled = !!user.receiveRequestSms || !!(roleSetting && roleSetting.receiveRequestSms);
      } else {
        isInAppEnabled = !!user.receiveBeneficiaryNotifications || !!(roleSetting && roleSetting.receiveBeneficiaryNotifications);
        isEmailEnabled = !!user.receiveBeneficiaryEmail || !!(roleSetting && roleSetting.receiveBeneficiaryEmail);
        isWhatsappEnabled = !!user.receiveBeneficiaryWhatsapp || !!(roleSetting && roleSetting.receiveBeneficiaryWhatsapp);
        isSmsEnabled = !!user.receiveBeneficiarySms || !!(roleSetting && roleSetting.receiveBeneficiarySms);
      }
    }

    // تطبيق قيم تخصيص مشغلات الإشعارات التفصيلية إذا تم العثور عليها (لكل من المستفيد وموظفي النظام)
    if (triggerId) {
      const fallbackTrigger = mawasimNotificationFallback(triggerId);
      const triggerOverrides = await db
        .select()
        .from(notificationTriggerSettings)
        .where(
          and(
            fallbackTrigger
              ? inArray(notificationTriggerSettings.triggerId, [triggerId, fallbackTrigger])
              : eq(notificationTriggerSettings.triggerId, triggerId),
            eq(notificationTriggerSettings.roleId, user.role)
          )
        );

      const channelOverride = (channel: string) =>
        triggerOverrides.find(setting => setting.triggerId === triggerId && setting.channel === channel) ??
        (fallbackTrigger
          ? triggerOverrides.find(setting => setting.triggerId === fallbackTrigger && setting.channel === channel)
          : undefined);
      const inAppOverride = channelOverride("in_app");
      const emailOverride = channelOverride("email");
      const whatsappOverride = channelOverride("whatsapp");
      const smsOverride = channelOverride("sms");

      const custodyTriggerIds = [
        "custody_request_created",
        "custody_request_approved",
        "custody_order_executed",
        "custody_exception_submitted",
        "custody_exception_approved"
      ];
      const isCustodyTrigger = custodyTriggerIds.includes(triggerId);

      if (inAppOverride !== undefined) {
        isInAppEnabled = Boolean(inAppOverride.enabled);
      } else if (triggerId === MAWASIM_RESCHEDULE_TRIGGER && user.role === "service_requester") {
        isInAppEnabled = true;
      } else if (
        (triggerId === "support_ticket_reply_added" ||
          triggerId === "support_ticket_status_changed") &&
        user.role === "service_requester"
      ) {
        isInAppEnabled = true;
      } else if (isCustodyTrigger) {
        const isExecTrigger = triggerId === "custody_request_created" || triggerId === "custody_exception_submitted";
        const isExecRole = ["executive_director", "general_manager", "custom_role_1781420621086"].includes(user.role);
        if (isExecTrigger) {
          isInAppEnabled = isExecRole || isInAppEnabled;
        } else {
          // إشعارات اعتماد العهدة وتنفيذ الصرف وقبول الاستثناء موجهة لصاحب الطلب ومفعلة له افتراضياً
          isInAppEnabled = true;
        }
      }

      if (emailOverride !== undefined) {
        isEmailEnabled = Boolean(emailOverride.enabled);
      }
      if (whatsappOverride !== undefined) {
        isWhatsappEnabled = Boolean(whatsappOverride.enabled);
      }
      if (smsOverride !== undefined) {
        isSmsEnabled = Boolean(smsOverride.enabled);
      }
    }

    // جلب القالب المخصص من قاعدة البيانات وتطبيقه
    let customizedMessage = data.message;
    if (triggerId) {
      const template = await db
        .select()
        .from(notificationTemplates)
        .where(eq(notificationTemplates.triggerId, triggerId))
        .limit(1);

      if (template && template.length > 0 && template[0].templateMessage) {
        const customTemplate = template[0].templateMessage;
        if (data.renderTemplate) {
          customizedMessage = data.renderTemplate(customTemplate);
        } else if (DEFAULT_TEMPLATES[triggerId]) {
          customizedMessage = formatCustomMessage(DEFAULT_TEMPLATES[triggerId], customTemplate, data.message, triggerId);
        }
      }
    }

    let result = null;

    // 3. إدراج الإشعار في جدول إشعارات الموقع الداخلي فقط إذا كان مفعلاً
    if (isInAppEnabled) {
      result = await db.insert(notifications).values({
        userId: data.userId,
        type: data.type as any,
        title: data.title,
        message: customizedMessage,
        relatedType: data.relatedType,
        relatedId: data.relatedId,
        channel: "in_app",
        deliveryStatus: "sent",
        recipientPhone: user.phone || null,
        recipientEmail: user.email || null,
        isRead: false,
      });
    }

    // 4. إرسال الإشعارات الخارجية (واتساب، بريد إلكتروني، ورسائل نصية قصيرة SMS) وتوثيقها
    if (isWhatsappEnabled) {
      if (user.phone) {
        sendWhatsApp(user.phone, data.title, customizedMessage).then(async (waSuccess) => {
          await db.insert(notifications).values({
            userId: data.userId,
            type: data.type as any,
            title: data.title,
            message: customizedMessage,
            relatedType: data.relatedType,
            relatedId: data.relatedId,
            channel: "whatsapp",
            deliveryStatus: waSuccess ? "sent" : "failed",
            recipientPhone: user.phone,
            recipientEmail: user.email || null,
            isRead: false,
          }).catch((e) => console.error("Auto whatsapp log error:", e));
        }).catch(async (err) => {
          console.error("Async WhatsApp error:", err);
          await db.insert(notifications).values({
            userId: data.userId,
            type: data.type as any,
            title: data.title,
            message: customizedMessage,
            relatedType: data.relatedType,
            relatedId: data.relatedId,
            channel: "whatsapp",
            deliveryStatus: "failed",
            recipientPhone: user.phone,
            recipientEmail: user.email || null,
            isRead: false,
          }).catch(() => {});
        });
      } else {
        await db.insert(notifications).values({
          userId: data.userId,
          type: data.type as any,
          title: data.title,
          message: customizedMessage,
          relatedType: data.relatedType,
          relatedId: data.relatedId,
          channel: "whatsapp",
          deliveryStatus: "failed",
          recipientPhone: null,
          recipientEmail: user.email || null,
          isRead: false,
        }).catch(() => {});
      }
    }

    if (isEmailEnabled) {
      if (user.email && !data.title.includes("طلب الاستثناء")) {
        sendEmailNotification(user.email, data.title, customizedMessage).then(async (emailRes) => {
          await db.insert(notifications).values({
            userId: data.userId,
            type: data.type as any,
            title: data.title,
            message: customizedMessage,
            relatedType: data.relatedType,
            relatedId: data.relatedId,
            channel: "email",
            deliveryStatus: emailRes ? "sent" : "failed",
            recipientPhone: user.phone || null,
            recipientEmail: user.email,
            isRead: false,
          }).catch((e) => console.error("Auto email log error:", e));
        }).catch(async (err) => {
          console.error("Async Email error:", err);
          await db.insert(notifications).values({
            userId: data.userId,
            type: data.type as any,
            title: data.title,
            message: customizedMessage,
            relatedType: data.relatedType,
            relatedId: data.relatedId,
            channel: "email",
            deliveryStatus: "failed",
            recipientPhone: user.phone || null,
            recipientEmail: user.email,
            isRead: false,
          }).catch(() => {});
        });
      } else if (!user.email) {
        await db.insert(notifications).values({
          userId: data.userId,
          type: data.type as any,
          title: data.title,
          message: customizedMessage,
          relatedType: data.relatedType,
          relatedId: data.relatedId,
          channel: "email",
          deliveryStatus: "failed",
          recipientPhone: user.phone || null,
          recipientEmail: null,
          isRead: false,
        }).catch(() => {});
      }
    }

    if (isSmsEnabled) {
      if (user.phone) {
        const smsMessage = `${data.title}\n\n${customizedMessage}`;
        sendSms(user.phone, smsMessage).then(async (smsRes) => {
          await db.insert(notifications).values({
            userId: data.userId,
            type: data.type as any,
            title: data.title,
            message: customizedMessage,
            relatedType: data.relatedType,
            relatedId: data.relatedId,
            channel: "sms",
            deliveryStatus: smsRes?.success === true ? "sent" : "failed",
            recipientPhone: user.phone,
            recipientEmail: user.email || null,
            isRead: false,
          }).catch((e) => console.error("Auto sms log error:", e));
        }).catch(async (err) => {
          console.error("Async 4jawaly SMS error:", err);
          await db.insert(notifications).values({
            userId: data.userId,
            type: data.type as any,
            title: data.title,
            message: customizedMessage,
            relatedType: data.relatedType,
            relatedId: data.relatedId,
            channel: "sms",
            deliveryStatus: "failed",
            recipientPhone: user.phone,
            recipientEmail: user.email || null,
            isRead: false,
          }).catch(() => {});
        });
      } else {
        await db.insert(notifications).values({
          userId: data.userId,
          type: data.type as any,
          title: data.title,
          message: customizedMessage,
          relatedType: data.relatedType,
          relatedId: data.relatedId,
          channel: "sms",
          deliveryStatus: "failed",
          recipientPhone: null,
          recipientEmail: user.email || null,
          isRead: false,
        }).catch(() => {});
      }
    }

    return result;
  } catch (error) {
    console.error("Error creating notification:", error);
    return null;
  }
}

// دالة لجلب معرفات جميع المسؤولين عن الطلبات (الذين لديهم أدوار افتراضية أو صلاحية requests.view_details)
// دالة لجلب معرفات جميع المسؤولين عن الطلبات (الذين لديهم خيار receiveBeneficiaryNotifications مفعل)
async function getRequestOfficerIds(db: any, excludeUserId?: number): Promise<number[]> {
  try {
    const candidateUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          isNull(users.deletedAt),
          ne(users.role, "service_requester")
        )
      );

    const officerIds: number[] = [];
    for (const row of candidateUsers) {
      if (excludeUserId && row.id === excludeUserId) continue;
      officerIds.push(row.id);
    }

    return officerIds;
  } catch (error) {
    console.error("Error in getRequestOfficerIds:", error);
    return [];
  }
}

// دالة لجلب معرفات المسؤولين الذين لديهم خيار receiveRequestNotifications مفعل
async function getRequestNotificationOfficerIds(db: any, excludeUserId?: number): Promise<number[]> {
  try {
    const candidateUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          isNull(users.deletedAt),
          ne(users.role, "service_requester")
        )
      );

    const officerIds: number[] = [];
    for (const row of candidateUsers) {
      if (excludeUserId && row.id === excludeUserId) continue;
      officerIds.push(row.id);
    }

    return officerIds;
  } catch (error) {
    console.error("Error in getRequestNotificationOfficerIds:", error);
    return [];
  }
}

// دالة لجلب معرفات المسؤولين الذين لديهم خيار receiveFinancialAndContractNotifications مفعل
async function getFinancialNotificationOfficerIds(db: any, excludeUserId?: number): Promise<number[]> {
  try {
    const candidateUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          isNull(users.deletedAt),
          ne(users.role, "service_requester")
        )
      );

    const officerIds: number[] = [];
    for (const row of candidateUsers) {
      if (excludeUserId && row.id === excludeUserId) continue;
      officerIds.push(row.id);
    }

    return officerIds;
  } catch (error) {
    console.error("Error in getFinancialNotificationOfficerIds:", error);
    return [];
  }
}

// دالة لإرسال إشعار لمجموعة من المستخدمين حسب الدور
export async function notifyUsersByRole(
  roles: string[],
  type: NotificationType,
  title: string,
  message: string,
  relatedType?: string,
  relatedId?: number
) {
  const db = await getDb();
  if (!db) return;

  try {
    const userIds = new Set<number>();

    // جلب المستخدمين حسب الأدوار
    const targetUsersByRole = await db
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.role, roles as any), isNull(users.deletedAt)));

    targetUsersByRole.forEach(u => userIds.add(u.id));

    // إذا كانت الأدوار المستهدفة تشمل مسؤولي الطلبات الافتراضيين، نقوم بإضافة المسؤولين ذوي الصلاحية المباشرة أيضاً
    const defaultOfficerRoles = ["super_admin", "system_admin", "projects_office"];
    const targetsRequestOfficers = roles.some(r => defaultOfficerRoles.includes(r));
    
    if (targetsRequestOfficers) {
      const extraOfficers = await getRequestNotificationOfficerIds(db);
      extraOfficers.forEach(id => userIds.add(id));
    }

    // إنشاء إشعارات لجميع المستخدمين
    for (const userId of Array.from(userIds)) {
      if (relatedType === "request") {
        const [userSetting] = await db
          .select({
            role: users.role,
            receiveRequestNotifications: users.receiveRequestNotifications,
            receiveRequestEmail: users.receiveRequestEmail,
            receiveRequestWhatsapp: users.receiveRequestWhatsapp,
            receiveRequestSms: users.receiveRequestSms,
          })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);

        if (userSetting) {
          const [roleSetting] = await db
            .select({
              receiveRequestNotifications: rolesTable.receiveRequestNotifications,
              receiveRequestEmail: rolesTable.receiveRequestEmail,
              receiveRequestWhatsapp: rolesTable.receiveRequestWhatsapp,
              receiveRequestSms: rolesTable.receiveRequestSms,
            })
            .from(rolesTable)
            .where(eq(rolesTable.id, userSetting.role))
            .limit(1);

          const inAppEnabled = userSetting.receiveRequestNotifications || (roleSetting && roleSetting.receiveRequestNotifications);
          const emailEnabled = userSetting.receiveRequestEmail || (roleSetting && roleSetting.receiveRequestEmail);
          const whatsappEnabled = userSetting.receiveRequestWhatsapp || (roleSetting && roleSetting.receiveRequestWhatsapp);
          const smsEnabled = userSetting.receiveRequestSms || (roleSetting && roleSetting.receiveRequestSms);

          const enabled = inAppEnabled || emailEnabled || whatsappEnabled || smsEnabled;
          if (!enabled) {
            continue;
          }
        }
      }

      await createNotification({
        userId,
        type,
        title,
        message,
        relatedType,
        relatedId,
      });
    }

    // إرسال إشعار للمالك أيضاً
    await notifyOwner({
      title,
      content: message,
    });
  } catch (error) {
    console.error("Error notifying users by role:", error);
  }
}

// دالة لإرسال إشعار عند تقديم طلب جديد
export async function notifyNewRequest(
  requestId: number,
  requestNumber: string,
  programName: string,
  mosqueName: string
) {
  const db = await getDb();
  if (!db) return;

  try {
    const officerIds = await getRequestNotificationOfficerIds(db);
    const title = "طلب جديد";
    const message = `تم تقديم طلب جديد رقم ${requestNumber} لبرنامج ${programName} - ${mosqueName}`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "request_update",
        title,
        message,
        relatedType: "request",
        relatedId: requestId,
      });
    }

    // إرسال إشعار للمالك أيضاً
    await notifyOwner({
      title,
      content: message,
    });
  } catch (error) {
    console.error("Error in notifyNewRequest:", error);
  }
}

// دالة لإرسال إشعار عند إنشاء طلب جديد (للمستفيد والمدراء)
export async function notifyRequestCreation(
  requestId: number,
  requestNumber: string,
  requesterId: number
) {
  const db = await getDb();
  if (!db) return;

  try {
    const [creator] = await db
      .select({ name: users.name, role: users.role })
      .from(users)
      .where(eq(users.id, requesterId))
      .limit(1);

    const creatorPerms = await calculateUserPermissions(requesterId);
    const isCreatorAdmin = creator && (
      ["super_admin", "system_admin", "projects_office"].includes(creator.role) ||
      creatorPerms.includes("requests.view_details")
    );

    if (!isCreatorAdmin) {
      // إشعار لمقدم الطلب
      await createNotification({
        userId: requesterId,
        type: "request",
        title: "طلب جديد",
        message: "تم إنشاء طلب جديد وهو بانتظار المعالجة",
        relatedType: "request",
        relatedId: requestId,
        triggerId: "beneficiary_request_created",
      });

      // إشعار للمدراء والمسؤولين
      const officerIds = await getRequestNotificationOfficerIds(db, requesterId);
      const title = "طلب جديد";
      const message = `تم إنشاء طلب جديد رقم ${requestNumber} وهو بانتظار المعالجة`;

      for (const userId of officerIds) {
        await createNotification({
          userId,
          type: "request",
          title,
          message,
          relatedType: "request",
          relatedId: requestId,
        });
      }
    } else {
      // إذا كان مقدم الطلب أحد المسؤولين، لا نرسل له إشعاراً بل نرسل للآخرين فقط
      const officerIds = await getRequestNotificationOfficerIds(db, requesterId);

      const roleLabels: Record<string, string> = {
        super_admin: "المدير العام",
        system_admin: "مدير النظام",
        projects_office: "مكتب المشاريع",
      };
      const roleName = creator ? (roleLabels[creator.role] || creator.role) : "المسؤول";
      const creatorName = creator ? creator.name : "";

      for (const userId of officerIds) {
        await createNotification({
          userId,
          type: "request",
          title: "طلب جديد مضاف من مسؤول",
          message: `قام ${roleName} ${creatorName} بإنشاء طلب جديد رقم ${requestNumber}`,
          relatedType: "request",
          relatedId: requestId,
        });
      }
    }
  } catch (error) {
    console.error("Error in notifyRequestCreation:", error);
  }
}

// دالة لإرسال إشعار عند تسجيل مسجد جديد
// دالة لإرسال إشعار عند تسجيل مسجد جديد
export async function notifyNewMosque(
  mosqueId: number,
  mosqueName: string,
  requesterId: number
) {
  const db = await getDb();
  if (!db) return;

  try {
    const [creator] = await db
      .select({ name: users.name, role: users.role })
      .from(users)
      .where(eq(users.id, requesterId))
      .limit(1);

    const isCreatorAdmin = creator && ["super_admin", "system_admin", "projects_office"].includes(creator.role);

    if (!isCreatorAdmin) {
      // إشعار للمسؤولين
      const officerIds = await getRequestOfficerIds(db, requesterId);
      for (const userId of officerIds) {
        await createNotification({
          userId,
          type: "mosque",
          title: "مسجد جديد",
          message: `تم تسجيل مسجد جديد "${mosqueName}" وهو بانتظار الاعتماد`,
          relatedType: "mosque",
          relatedId: mosqueId,
        });
      }

      // إشعار لمقدم الطلب لتأكيد استلام طلبه
      await createNotification({
        userId: requesterId,
        type: "mosque",
        title: "مسجد جديد",
        message: "تم إضافة مسجد جديد وهو بانتظار الموافقة",
        relatedType: "mosque",
        relatedId: mosqueId,
      });
    } else {
      // إذا كان مقدم الطلب مسؤولاً، لا نرسل له إشعاراً بل نرسل للآخرين فقط
      const officerIds = await getRequestOfficerIds(db, requesterId);

      const roleLabels: Record<string, string> = {
        super_admin: "المدير العام",
        system_admin: "مدير النظام",
        projects_office: "مكتب المشاريع",
      };
      const roleName = creator ? (roleLabels[creator.role] || creator.role) : "المسؤول";
      const creatorName = creator ? creator.name : "";

      for (const targetId of officerIds) {
        await createNotification({
          userId: targetId,
          type: "mosque",
          title: "تسجيل مسجد من قبل مسؤول",
          message: `قام ${roleName} ${creatorName} بتسجيل مسجد جديد "${mosqueName}"`,
          relatedType: "mosque",
          relatedId: mosqueId,
        });
      }
    }
  } catch (error) {
    console.error("Error in notifyNewMosque:", error);
  }
}

// دالة لإرسال إشعار عند اعتماد مسجد
export async function notifyMosqueApproval(
  mosqueId: number,
  mosqueName: string,
  requesterId: number
) {
  const db = await getDb();
  if (!db) return;

  // 1. إشعار مقدم الطلب (المستفيد)
  await createNotification({
    userId: requesterId,
    type: "mosque",
    title: "تم اعتماد المسجد",
    message: `تم قبول طلب تسجيل المسجد الخاص بك: ${mosqueName}`,
    relatedType: "mosque",
    relatedId: mosqueId,
  });

  // 2. إشعار المسؤولين (مثل الفريق الميداني والمشرفين)
  try {
    const officerIds = await getRequestNotificationOfficerIds(db, requesterId);
    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "mosque",
        title: "تم اعتماد المسجد",
        message: `تم قبول طلب تسجيل المسجد: ${mosqueName}`,
        relatedType: "mosque",
        relatedId: mosqueId,
      });
    }
  } catch (err) {
    console.error("Error in notifyMosqueApproval for officers:", err);
  }
}

// دالة لإرسال إشعار عند تغيير حالة الطلب
export async function notifyRequestStatusChange(
  requestId: number,
  requestNumber: string,
  newStatus: string,
  statusLabel: string,
  requesterId: number
) {
  // إشعار مقدم الطلب
  await createNotification({
    userId: requesterId,
    type: "request_update",
    title: "تحديث حالة الطلب",
    message: `تم تحديث حالة طلبك رقم ${requestNumber} إلى: ${statusLabel}`,
    relatedType: "request",
    relatedId: requestId,
  });
}

// دالة لإرسال إشعار عند إضافة تعليق (تم إيقافها بناءً على رغبة المستخدم)
export async function notifyNewComment(
  _requestId: number,
  _requestNumber: string,
  _commenterName: string,
  _requesterId: number
) {
  // تم إيقاف إرسال إشعارات التعليقات
  return;
}

// دالة لإرسال إشعار عند جدولة زيارة ميدانية
export async function notifyFieldVisitScheduled(
  requestId: number,
  requestNumber: string,
  visitDate: Date,
  assignedUserId: number
) {
  await createNotification({
    userId: assignedUserId,
    type: "info",
    title: "زيارة ميدانية مجدولة",
    message: `تم جدولة زيارة ميدانية للطلب رقم ${requestNumber} بتاريخ ${visitDate.toLocaleDateString("ar-SA")}`,
    relatedType: "request",
    relatedId: requestId,
  });
}

// دالة لإرسال إشعار عند تعيين مدير للمشروع
export async function notifyProjectManagerAssigned(
  projectId: number,
  projectNumber: string,
  projectName: string,
  managerId: number
) {
  await createNotification({
    userId: managerId,
    type: "info",
    title: "تعيينك مديراً للمشروع",
    message: `تم تكليفك كمدير للمشروع: "${projectName}" (رقم المشروع: ${projectNumber})`,
    relatedType: "project",
    relatedId: projectId,
  });
}

// دالة لإرسال إشعار للمسؤولين الآخرين عند تغيير مرحلة الطلب من قبل مسؤول آخر
export async function notifyRequestStageChangeToOfficers(
  requestId: number,
  requestNumber: string,
  fromStage: string,
  toStage: string,
  changerId: number
) {
  const db = await getDb();
  if (!db) return;

  try {
    const [changer] = await db
      .select({ name: users.name, role: users.role })
      .from(users)
      .where(eq(users.id, changerId))
      .limit(1);

    const roleLabels: Record<string, string> = {
      super_admin: "المدير العام",
      system_admin: "مدير النظام",
      projects_office: "مكتب المشاريع",
    };
    const changerRoleLabel = changer ? (roleLabels[changer.role] || changer.role) : "المسؤول";
    const changerName = changer ? changer.name : "";

    const stageLabels: Record<string, string> = {
      submitted: "تقديم الطلب",
      initial_review: "المراجعة الأولية",
      field_visit: "الزيارة الميدانية",
      technical_eval: "التقييم الفني",
      boq_preparation: "إعداد جدول الكميات",
      financial_eval: "التقييم المالي",
      financial_eval_and_approval: "التقييم المالي واعتماد العرض",
      quotation_approval: "اعتماد العرض",
      contracting: "التعاقد",
      execution: "التنفيذ",
      handover: "الاستلام",
      closed: "الإغلاق",
    };

    const newStageLabel = stageLabels[toStage] || toStage;

    const officerIds = await getRequestNotificationOfficerIds(db, changerId);

    const title = "تحديث مرحلة الطلب";
    const message = `قام ${changerRoleLabel} ${changerName} بنقل الطلب رقم ${requestNumber} إلى مرحلة: ${newStageLabel}`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "request_update",
        title,
        message,
        relatedType: "request",
        relatedId: requestId,
      });
    }
  } catch (error) {
    console.error("Error in notifyRequestStageChangeToOfficers:", error);
  }
}


// ==========================================
// دالة إرسال إشعارات برنامج سدانة الموحدة
// ==========================================
export async function notifySedanaEvent(options: {
  event: 
    | "sedana_inquiry_submitted"
    | "sedana_inquiry_approved"
    | "sedana_inquiry_rejected"
    | "sedana_request_created"
    | "sedana_evaluation_approved"
    | "sedana_po_created"
    | "sedana_csr_created"
    | "sedana_inward_received"
    | "sedana_outbound_created"
    | "sedana_delivery_confirmed"
    | "sedana_delivery_rejected"
    | "sedana_cycle_reminder"
    | "sedana_handover_submitted";
  requestId?: number;
  requestNumber?: string;
  mosqueName?: string;
  requesterUserId?: number;
  actorName?: string;
  data?: {
    orderNumber?: string;
    voucherCode?: string;
    itemsCount?: number;
    amount?: number | string;
    reason?: string;
    scheduledDate?: string;
    partnerName?: string;
    rating?: number;
  };
}) {
  const db = await getDb();
  if (!db) return;

  const mosqueName = options.mosqueName || "المسجد";
  const reqNum = options.requestNumber || (options.requestId ? `REQ-${options.requestId}` : "");
  const actor = options.actorName || "المسؤول";
  const extra = options.data || {};

  try {
    switch (options.event) {
      case "sedana_inquiry_submitted": {
        const officerIds = await getRequestNotificationOfficerIds(db, options.requesterUserId);
        for (const userId of officerIds) {
          await createNotification({
            userId,
            type: "info",
            title: "📋 استبيان احتياج جديد",
            message: `قام إمام ${mosqueName} بتقديم استبيان احتياج جديد وهو بانتظار المراجعة والتدقيق`,
            relatedType: "sedana_inquiry",
            relatedId: options.requestId,
            triggerId: "sedana_inquiry_submitted",
          });
        }
        break;
      }

      case "sedana_inquiry_approved": {
        if (options.requesterUserId) {
          await createNotification({
            userId: options.requesterUserId,
            type: "success",
            title: "✅ اعتماد استبيان الاحتياج",
            message: `مرحباً، يسرنا إبلاغك باعتماد تأهيل ${mosqueName} لبرنامج سدانة. يمكنك الآن الدخول وتوقيع الاتفاقية وتقديم طلب الاحتياج السنوي.`,
            relatedType: "sedana_inquiry",
            relatedId: options.requestId,
            triggerId: "beneficiary_sedana_inquiry_approved",
          });
        }
        break;
      }

      case "sedana_inquiry_rejected": {
        if (options.requesterUserId) {
          await createNotification({
            userId: options.requesterUserId,
            type: "warning",
            title: "تحديث بشأن استبيان الاحتياج",
            message: `مرحباً، نود إفادتك بأنه تمت مراجعة استبيان ${mosqueName}: ${extra.reason || "يرجى مراجعة توجيه وملاحظات فريق المشاريع في البوابة."}`,
            relatedType: "sedana_inquiry",
            relatedId: options.requestId,
            triggerId: "beneficiary_sedana_inquiry_rejected",
          });
        }
        break;
      }

      case "sedana_request_created": {
        const officerIds = await getRequestNotificationOfficerIds(db);
        for (const userId of officerIds) {
          await createNotification({
            userId,
            type: "info",
            title: "✨ طلب رعاية وتشغيل جديد",
            message: `تم تقديم طلب رعاية وتشغيل جديد رقم ${reqNum} لـ ${mosqueName} وهو بانتظار دراسة الاحتياج المكتبي`,
            relatedType: "request",
            relatedId: options.requestId,
            triggerId: "sedana_request_created",
          });
        }
        break;
      }

      case "sedana_evaluation_approved": {
        if (options.requesterUserId) {
          await createNotification({
            userId: options.requesterUserId,
            type: "success",
            title: "📋 اعتماد دراسة وتدقيق الاحتياج السنوي",
            message: `السلام عليكم، تم تدقيق واعتماد سلة الاحتياج السنوي ومعدلات التوريد الدوري لـ ${mosqueName} للطلب رقم ${reqNum}.`,
            relatedType: "request",
            relatedId: options.requestId,
            triggerId: "beneficiary_sedana_evaluation_approved",
          });
        }
        const officerIds = await getRequestNotificationOfficerIds(db);
        for (const userId of officerIds) {
          await createNotification({
            userId,
            type: "info",
            title: "📊 اعتماد دراسة وتدقيق الاحتياج السنوي",
            message: `قام المسؤول ${actor} باعتماد دراسة وتدقيق الاحتياج السنوي للطلب رقم ${reqNum} لـ ${mosqueName}`,
            relatedType: "request",
            relatedId: options.requestId,
            triggerId: "sedana_evaluation_approved",
          });
        }
        break;
      }

      case "sedana_po_created": {
        if (options.requesterUserId) {
          await createNotification({
            userId: options.requesterUserId,
            type: "info",
            title: "🛒 اعتماد مسار تأمين المستلزمات",
            message: `تم اعتماد مسار تأمين مستلزمات سدانة لطلبك رقم ${reqNum} والانتقال لمرحلة التشغيل والتنفيذ الميداني.`,
            relatedType: "request",
            relatedId: options.requestId,
            triggerId: "beneficiary_sedana_procurement_approved",
          });
        }
        const officerIds = await getRequestNotificationOfficerIds(db);
        for (const userId of officerIds) {
          await createNotification({
            userId,
            type: "info",
            title: "🛒 إصدار أمر شراء مستلزمات",
            message: `تم إصدار أمر شراء جديد رقم "${extra.orderNumber || "PO-SED"}" لتأمين المستلزمات للطلب رقم ${reqNum}${extra.amount ? ` بقيمة ${extra.amount} ريال` : ""}`,
            relatedType: "sedana_procurement",
            relatedId: options.requestId,
            triggerId: "sedana_po_created",
          });
        }
        break;
      }

      case "sedana_inward_received": {
        const officerIds = await getRequestNotificationOfficerIds(db);
        for (const userId of officerIds) {
          await createNotification({
            userId,
            type: "info",
            title: "📥 إذن توريد وإدخال مستودعي",
            message: `تم تسجيل إذن إدخال مستودعي رقم "${extra.orderNumber || ""}" بعدد ${extra.itemsCount || 0} بنود لمستلزمات الطلب رقم ${reqNum} لـ ${mosqueName}`,
            relatedType: "sedana_execution",
            relatedId: options.requestId,
            triggerId: "sedana_inward_received",
          });
        }
        break;
      }

      case "sedana_outbound_created": {
        if (options.requesterUserId) {
          await createNotification({
            userId: options.requesterUserId,
            type: "info",
            title: "🚚 انطلاق وجدولة شحنة المستلزمات",
            message: `السلام عليكم، تم تجهيز وجدولة شحنة مستلزمات سدانة رقم "${extra.orderNumber || ""}" لـ ${mosqueName}${extra.scheduledDate ? ` بتاريخ ${extra.scheduledDate}` : ""}. يرجى التكرم بالاستلام والتأكيد فور وصولها.`,
            relatedType: "sedana_execution",
            relatedId: options.requestId,
            triggerId: "beneficiary_sedana_outbound_dispatched",
          });
        }
        const officerIds = await getRequestNotificationOfficerIds(db);
        for (const userId of officerIds) {
          await createNotification({
            userId,
            type: "info",
            title: "📦 إصدار أمر صرف وتجهيز الشحنة",
            message: `تم إصدار أمر صرف وتوزيع مجدول رقم "${extra.orderNumber || ""}" للمستلزمات لـ ${mosqueName} ومسوغ صرف ${extra.voucherCode || ""}`,
            relatedType: "sedana_execution",
            relatedId: options.requestId,
            triggerId: "sedana_outbound_created",
          });
        }
        break;
      }

      case "sedana_delivery_confirmed": {
        if (options.requesterUserId) {
          await createNotification({
            userId: options.requesterUserId,
            type: "success",
            title: "🎉 توثيق استلام الشحنة",
            message: `شكراً لتعاونكم إمام ${mosqueName}، تم توثيق استلام شحنة مستلزمات سدانة رقم "${extra.orderNumber || ""}" بنجاح وتقييمكم المعتمد. نسأل الله أن يتقبل من الجميع.`,
            relatedType: "sedana_execution",
            relatedId: options.requestId,
            triggerId: "beneficiary_sedana_delivery_confirmed",
          });
        }
        const officerIds = await getRequestNotificationOfficerIds(db);
        for (const userId of officerIds) {
          await createNotification({
            userId,
            type: "success",
            title: "✅ تأكيد استلام الشحنة",
            message: `قام إمام ${mosqueName} بتأكيد استلام شحنة المستلزمات رقم "${extra.orderNumber || ""}" بنجاح مع تقييم الخدمة (${extra.rating || 5} من 5 نجوم)`,
            relatedType: "sedana_execution",
            relatedId: options.requestId,
            triggerId: "sedana_delivery_confirmed",
          });
        }
        break;
      }

      case "sedana_delivery_rejected": {
        const officerIds = await getRequestNotificationOfficerIds(db);
        for (const userId of officerIds) {
          await createNotification({
            userId,
            type: "warning",
            title: "⚠️ رفض استلام الشحنة",
            message: `قام إمام ${mosqueName} برفض استلام شحنة المستلزمات رقم "${extra.orderNumber || ""}" بسبب: ${extra.reason || "عدم المطابقة"}`,
            relatedType: "sedana_execution",
            relatedId: options.requestId,
            triggerId: "sedana_delivery_rejected",
          });
        }
        break;
      }

      case "sedana_handover_submitted": {
        if (options.requesterUserId) {
          await createNotification({
            userId: options.requesterUserId,
            type: "success",
            title: "🎉 اكتمال التوريدات والتشغيل النهائي",
            message: `تم الانتهاء من أعمال التوريد والتشغيل والانتقال لمرحلة التسليم النهائي لطلب سدانة رقم ${reqNum} لـ ${mosqueName}.`,
            relatedType: "request",
            relatedId: options.requestId,
            triggerId: "beneficiary_sedana_handover",
          });
        }
        const officerIds = await getRequestNotificationOfficerIds(db);
        for (const userId of officerIds) {
          await createNotification({
            userId,
            type: "info",
            title: "📋 تسليم الطلب ونقله لمرحلة التسليم النهائي",
            message: `تم نقل طلب سدانة رقم ${reqNum} لـ ${mosqueName} إلى مرحلة التسليم النهائي بعد استيفاء التوريدات`,
            relatedType: "request",
            relatedId: options.requestId,
            triggerId: "sedana_handover_submitted",
          });
        }
        break;
      }

      case "sedana_cycle_reminder": {
        if (options.requesterUserId) {
          await createNotification({
            userId: options.requesterUserId,
            type: "info",
            title: "🔔 تذكير بموعد الدفعة الدورية القادمة",
            message: `السلام عليكم، نود إحاطتكم باقتراب موعد استحقاق الدفعة القادمة من مستلزمات النظافة والتعطير لـ ${mosqueName}.`,
            relatedType: "sedana_execution",
            relatedId: options.requestId,
            triggerId: "beneficiary_sedana_cycle_reminder",
          });
        }
        const officerIds = await getRequestNotificationOfficerIds(db);
        for (const userId of officerIds) {
          await createNotification({
            userId,
            type: "warning",
            title: "⏰ تذكير بموعد دورة التوريد القادمة",
            message: `تذكير: اقترب موعد دورة التوريد القادمة لـ ${mosqueName} للطلب رقم ${reqNum}. يرجى مراجعة المخزون وتجهيز أمر الصرف`,
            relatedType: "sedana_execution",
            relatedId: options.requestId,
            triggerId: "sedana_cycle_reminder",
          });
        }
        break;
      }
    }
  } catch (error) {
    console.error("Error in notifySedanaEvent:", error);
  }
}

// مساعد لإعادة محاولة استعلامات قاعدة البيانات تلقائياً في حال حدوث Deadlock أو Lock Wait Timeout بسبب التزامن
async function withDeadlockRetry<T>(fn: () => Promise<T>, maxRetries = 3, baseDelayMs = 50): Promise<T> {
  let lastError: any;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const isLockError =
        err?.code === "ER_LOCK_DEADLOCK" ||
        err?.errno === 1213 ||
        err?.code === "ER_LOCK_WAIT_TIMEOUT" ||
        err?.errno === 1205 ||
        (typeof err?.message === "string" && (err.message.includes("Deadlock") || err.message.includes("Lock wait timeout")));

      if (isLockError && attempt < maxRetries) {
        const jitter = Math.floor(Math.random() * 40);
        await new Promise(resolve => setTimeout(resolve, baseDelayMs * attempt + jitter));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

// هيكل بيانات مهمة الإرسال في الخلفية
interface NotificationBackgroundJob {
  id: string;
  createdAt: Date;
  createdBy: { id: number; name: string };
  totalRecipients: number;
  processedCount: number;
  successCount: number;
  failureCount: number;
  status: "pending" | "processing" | "completed" | "failed";
  channels: { in_app: boolean; whatsapp: boolean; email: boolean; sms: boolean };
  title: string;
  message: string;
  warnings: string[];
  completedAt?: Date;
}

// سجل مهام الإرسال النشطة في الذاكرة لتتبع حالتها اللحظية
const activeNotificationJobs = new Map<string, NotificationBackgroundJob>();

async function runNotificationJobInBackground(
  jobId: string,
  targetUsers: Array<{ id: number; name: string; email: string | null; phone: string | null }>,
  title: string,
  message: string,
  channels: { in_app: boolean; whatsapp: boolean; email: boolean; sms: boolean },
  senderId?: number
) {
  const job = activeNotificationJobs.get(jobId);
  if (!job) return;

  try {
    const db = await getDb();
    if (!db) {
      job.status = "failed";
      job.warnings.push("فشل الاتصال بقاعدة البيانات أثناء تشغيل المهمة");
      return;
    }

    const { in_app, whatsapp, email, sms } = channels;

    // 1. إشعارات داخل الموقع (حفظ في قاعدة البيانات على دفعات لتفادي حدود الاستعلام)
    if (in_app) {
      try {
        const inAppRecords = targetUsers.map((user) => ({
          userId: user.id,
          type: "info" as const,
          title,
          message,
          relatedType: "custom_direct",
          channel: "in_app",
          senderId,
          deliveryStatus: "sent",
          recipientPhone: user.phone || null,
          recipientEmail: user.email || null,
          isRead: false,
        }));

        for (let i = 0; i < inAppRecords.length; i += 50) {
          const chunk = inAppRecords.slice(i, i + 50);
          await db.insert(notifications).values(chunk);
        }
      } catch (err: any) {
        console.error(`[NotificationJob ${jobId}] Error inserting in-app notifications:`, err);
        job.warnings.push("حدث خطأ أثناء حفظ بعض الإشعارات في قاعدة البيانات");
      }
    }

    // 2. القنوات الخارجية (SMS, Email, WhatsApp) على دفعات متحكم بها لتفادي الضغط وتوثيق كل قناة
    const CHUNK_SIZE = 5;
    for (let i = 0; i < targetUsers.length; i += CHUNK_SIZE) {
      const chunk = targetUsers.slice(i, i + CHUNK_SIZE);

      await Promise.allSettled(
        chunk.map(async (user) => {
          let hasChannelSuccess = false;
          try {
            // WhatsApp
            if (whatsapp) {
              let waSuccess = false;
              if (user.phone) {
                const res = await sendWhatsApp(user.phone, title, message).catch((e) => {
                  console.error(`[NotificationJob ${jobId}] WhatsApp error for user ${user.id}:`, e);
                  return false;
                });
                waSuccess = Boolean(res);
                if (waSuccess) hasChannelSuccess = true;
                else job.warnings.push(`تعذر تسليم واتساب لـ "${user.name}"`);
              } else {
                job.warnings.push(`تعذر إرسال واتساب لـ "${user.name}" لعدم توفر رقم جوال`);
              }
              await db.insert(notifications).values({
                userId: user.id,
                type: "info",
                title,
                message,
                relatedType: "custom_direct",
                channel: "whatsapp",
                senderId,
                deliveryStatus: waSuccess ? "sent" : "failed",
                recipientPhone: user.phone || null,
                recipientEmail: user.email || null,
                isRead: false,
              }).catch((e) => console.error("Job whatsapp log error:", e));
            }

            // Email
            if (email) {
              let emailSuccess = false;
              if (user.email) {
                const res = await sendEmailNotification(user.email, title, message).catch((e) => {
                  console.error(`[NotificationJob ${jobId}] Email error for user ${user.id}:`, e);
                  return false;
                });
                emailSuccess = Boolean(res);
                hasChannelSuccess = emailSuccess;
              } else {
                job.warnings.push(`تعذر إرسال البريد لـ "${user.name}" لعدم توفر بريد إلكتروني`);
              }
              await db.insert(notifications).values({
                userId: user.id,
                type: "info",
                title,
                message,
                relatedType: "custom_direct",
                channel: "email",
                senderId,
                deliveryStatus: emailSuccess ? "sent" : "failed",
                recipientPhone: user.phone || null,
                recipientEmail: user.email || null,
                isRead: false,
              }).catch((e) => console.error("Job email log error:", e));
            }

            // SMS
            if (sms) {
              let smsSuccess = false;
              if (user.phone) {
                const res = await sendSms(user.phone, message).catch((e) => {
                  console.error(`[NotificationJob ${jobId}] SMS error for user ${user.id}:`, e);
                  return { success: false, error: String(e) };
                });
                smsSuccess = res?.success === true;
                hasChannelSuccess = smsSuccess;
              } else {
                job.warnings.push(`تعذر إرسال SMS لـ "${user.name}" لعدم توفر رقم جوال`);
              }
              await db.insert(notifications).values({
                userId: user.id,
                type: "info",
                title,
                message,
                relatedType: "custom_direct",
                channel: "sms",
                senderId,
                deliveryStatus: smsSuccess ? "sent" : "failed",
                recipientPhone: user.phone || null,
                recipientEmail: user.email || null,
                isRead: false,
              }).catch((e) => console.error("Job sms log error:", e));
            }

            if (in_app) {
              hasChannelSuccess = true;
            }

            if (hasChannelSuccess) {
              job.successCount++;
            } else {
              job.failureCount++;
            }
          } catch (err) {
            job.failureCount++;
            recordHandledException("notification.job.recipient", "NOTIFICATION_JOB_FAILED", undefined, err);
            console.error(`[NotificationJob ${jobId}] Error processing recipient ${user.id}:`, err);
          } finally {
            job.processedCount++;
          }
        })
      );

      // تأخير بسيط بين كل دفعة لحماية بوابات الرسائل
      if (i + CHUNK_SIZE < targetUsers.length) {
        await new Promise((r) => setTimeout(r, 200));
      }
    }

    job.status = job.failureCount === targetUsers.length && targetUsers.length > 0 ? "failed" : "completed";
    job.completedAt = new Date();
    console.log(`[NotificationJob ${jobId}] Finished: ${job.successCount}/${job.totalRecipients} succeeded`);
  } catch (err: any) {
    recordHandledException("notification.job", "NOTIFICATION_JOB_FAILED", undefined, err);
    console.error(`[NotificationJob ${jobId}] Fatal background job error:`, err);
    job.status = "failed";
    job.warnings.push(`خطأ غير متوقع: ${err?.message || err}`);
  }
}

export const notificationsRouter = router({
  // جلب إشعارات المستخدم الحالي
  getMyNotifications: protectedProcedure
    .input(
      z.object({
        page: z.number().default(1),
        limit: z.number().default(20),
        unreadOnly: z.boolean().default(false),
        category: z.enum(["all", "sedana", "requests", "financial", "unread"]).default("all").optional(),
      })
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }

      const offset = (input.page - 1) * input.limit;
      const relatedType = sql<string>`coalesce(${notifications.relatedType}, '')`;
      const isSedanaNotification = and(
        ne(relatedType, MAWASIM_NOTIFICATION_RELATED_TYPE),
        or(
          like(relatedType, "%sedana%"),
          like(notifications.title, "%سدانة%"),
          like(notifications.message, "%سدانة%"),
        ),
      );

      const conditions: any[] = [
        eq(notifications.userId, ctx.user.id),
        or(eq(notifications.channel, "in_app"), isNull(notifications.channel)),
      ];
      if (input.unreadOnly || input.category === "unread") {
        conditions.push(eq(notifications.isRead, false));
      }

      if (input.category === "sedana") {
        conditions.push(isSedanaNotification);
      } else if (input.category === "financial") {
        conditions.push(
          or(
            eq(notifications.type, "financial" as any),
            like(notifications.relatedType, "%disbursement%"),
            like(notifications.relatedType, "%contract%"),
            like(notifications.relatedType, "%quotation%"),
            like(notifications.relatedType, "%supplier%")
          )
        );
      } else if (input.category === "requests") {
        conditions.push(
          and(
            or(
              eq(notifications.relatedType, "request"),
              eq(notifications.relatedType, MAWASIM_NOTIFICATION_RELATED_TYPE),
              eq(notifications.relatedType, "mosque"),
              eq(notifications.relatedType, "request_evaluation"),
              eq(notifications.type, "request"),
              eq(notifications.type, "request_update")
            ),
            sql`NOT (${isSedanaNotification})`
          )
        );
      }

      const [notificationsList, countResult, sedanaCountResult, unreadCountResult] = await Promise.all([
        db
          .select({ ...getTableColumns(notifications), mawasimSeasonId: mawasimRequests.seasonId })
          .from(notifications)
          .leftJoin(mawasimRequests, and(
            eq(notifications.relatedType, MAWASIM_NOTIFICATION_RELATED_TYPE),
            eq(notifications.relatedId, mawasimRequests.id),
          ))
          .where(and(...conditions))
          .orderBy(desc(notifications.createdAt))
          .limit(input.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)` })
          .from(notifications)
          .where(and(...conditions)),
        db
          .select({ count: sql<number>`count(*)` })
          .from(notifications)
          .where(
            and(
              eq(notifications.userId, ctx.user.id),
              or(eq(notifications.channel, "in_app"), isNull(notifications.channel)),
              isSedanaNotification
            )
          ),
        db
          .select({ count: sql<number>`count(*)` })
          .from(notifications)
          .where(
            and(
              eq(notifications.userId, ctx.user.id),
              eq(notifications.isRead, false),
              or(eq(notifications.channel, "in_app"), isNull(notifications.channel))
            )
          ),
      ]);

      return {
        notifications: notificationsList,
        total: countResult[0]?.count || 0,
        page: input.page,
        totalPages: Math.ceil((countResult[0]?.count || 0) / input.limit),
        sedanaCount: sedanaCountResult[0]?.count || 0,
        unreadCount: unreadCountResult[0]?.count || 0,
      };
    }),

  // إرسال إشعار يدوي أو تذكير خاص ببرنامج سدانة
  sendSedanaNotification: protectedProcedure
    .input(
      z.object({
        requestId: z.number(),
        type: z.enum([
          "shipment_dispatched",
          "delivery_reminder",
          "receipt_confirmed",
          "cycle_reminder",
          "custom"
        ]),
        customTitle: z.string().optional(),
        customMessage: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }

      const [reqRow] = await db
        .select({
          request: mosqueRequests,
          mosque: mosques,
          requester: users,
        })
        .from(mosqueRequests)
        .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
        .leftJoin(users, eq(mosqueRequests.userId, users.id))
        .where(eq(mosqueRequests.id, input.requestId))
        .limit(1);

      if (!reqRow || !reqRow.request) {
        throw new TRPCError({ code: "NOT_FOUND", message: "طلب سدانة غير موجود" });
      }

      const req = reqRow.request;
      const mosque = reqRow.mosque;
      const mosqueName = mosque?.name || "المسجد";
      const requesterUserId = req.userId;

      if (!requesterUserId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "لا يوجد مستخدم مقدم للطلب لإرسال الإشعار له" });
      }

      let title = input.customTitle || "إشعار من برنامج سدانة";
      let message = input.customMessage || "يرجى متابعة طلب سدانة لمسجدكم";
      let triggerId: string | undefined = undefined;

      switch (input.type) {
        case "shipment_dispatched":
          title = "🚚 شحنة مستلزمات سدانة في الطريق لمسجدك";
          message = `السلام عليكم، تم تجهيز وجدولة شحنة مستلزمات سدانة لمسجد "${mosqueName}". يرجى التكرم بالاستلام وتأكيد الاستلام عبر البوابة فور وصول المندوب.`;
          triggerId = "beneficiary_sedana_outbound_dispatched";
          break;
        case "delivery_reminder":
          title = "⏰ تذكير بتأكيد استلام مستلزمات سدانة";
          message = `السلام عليكم، نود تذكيركم بلطف بتأكيد استلام شحنة مستلزمات سدانة لمسجد "${mosqueName}" عبر بوابة تمام لتوثيق التسليم واكتمال الدورة.`;
          triggerId = "beneficiary_sedana_outbound_dispatched";
          break;
        case "cycle_reminder":
          title = "🔔 موعد توريد الدفعة الدورية القادمة";
          message = `السلام عليكم، نود إحاطتكم باقتراب موعد استحقاق الدفعة القادمة من مستلزمات النظافة والتعطير لمسجد "${mosqueName}".`;
          triggerId = "beneficiary_sedana_cycle_reminder";
          break;
        case "receipt_confirmed":
          title = "🎉 شكراً لك - تم توثيق استلام المستلزمات";
          message = `شكراً لتعاونكم إمام مسجد "${mosqueName}"، تم توثيق استلام شحنة مستلزمات سدانة بنجاح. نسأل الله أن يتقبل من الجميع.`;
          triggerId = "beneficiary_sedana_delivery_confirmed";
          break;
        case "custom":
          title = input.customTitle || "تنبيه من برنامج سدانة";
          message = input.customMessage || `تنبيه خاص بطلب سدانة لمسجد "${mosqueName}"`;
          break;
      }

      await createNotification({
        userId: requesterUserId,
        type: "info",
        title,
        message,
        relatedType: "sedana_execution",
        relatedId: req.id,
        triggerId,
      });

      return {
        success: true,
        message: "تم إرسال إشعار سدانة للمستفيد بنجاح عبر القنوات المحددة",
      };
    }),

  // عدد الإشعارات غير المقروءة
  getUnreadCount: protectedProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) return 0;

    const conditions = [
      eq(notifications.userId, ctx.user.id),
      eq(notifications.isRead, false),
      or(eq(notifications.channel, "in_app"), isNull(notifications.channel)),
    ];
    
    // Removed restrictive title/message filtering for request officers to ensure accurate unread count.

    const result = await db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(and(...conditions));

    return result[0]?.count || 0;
  }),

  // تحديد إشعار كمقروء
  markAsRead: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }

      await db
        .update(notifications)
        .set({ isRead: true, readAt: new Date() })
        .where(
          and(
            eq(notifications.id, input.id),
            eq(notifications.userId, ctx.user.id),
            or(eq(notifications.channel, "in_app"), isNull(notifications.channel))
          )
        );

      return { success: true };
    }),

  // تحديد جميع الإشعارات كمقروءة
  markAllAsRead: protectedProcedure.mutation(async ({ ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
    }

    const conditions = [
      eq(notifications.userId, ctx.user.id),
      eq(notifications.isRead, false),
      or(eq(notifications.channel, "in_app"), isNull(notifications.channel)),
    ];

    // Removed restrictive title/message filtering for request officers.

    await db
      .update(notifications)
      .set({ isRead: true, readAt: new Date() })
      .where(and(...conditions));

    return { success: true };
  }),

  // إرسال إشعار (للمدراء فقط)
  send: adminProcedure
    .input(
      z.object({
        userId: z.number().optional(),
        roles: z.array(z.string()).optional(),
        type: z.string().default("general"),
        title: z.string().min(1),
        message: z.string().min(1),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }

      if (input.userId) {
        // إرسال لمستخدم محدد
        await createNotification({
          userId: input.userId,
          type: input.type as NotificationType,
          title: input.title,
          message: input.message,
        });
      } else if (input.roles && input.roles.length > 0) {
        // إرسال لمجموعة أدوار
        await notifyUsersByRole(
          input.roles,
          input.type as NotificationType,
          input.title,
          input.message
        );
      } else {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "يجب تحديد مستخدم أو أدوار لإرسال الإشعار",
        });
      }

      return { success: true };
    }),

  // جلب المستفيدين لإرسال إشعار مباشر
  getBeneficiaryRecipients: protectedProcedure.input(beneficiaryAudienceSchema.optional()).query(async ({ ctx, input }) => {
    const userPerms = await calculateUserPermissions(ctx.user.id);
    if (!directNotificationAccess(userPerms).canSendBeneficiary) {
      throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية استعراض المستفيدين للإرسال المباشر" });
    }

    const db = await getDb();
    if (!db) {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
    }

    const recipients = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        city: users.city,
        requesterType: users.requesterType,
        status: users.status,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(
        and(
          eq(users.role, "service_requester"),
          isNull(users.deletedAt),
          beneficiaryAudienceCondition(db, input, ctx.user, userPerms),
        )
      )
      .orderBy(desc(users.createdAt));
    const summaries = recipients.length ? await listRecipientRequestSummaries(db, input, ctx.user, userPerms) : undefined;
    return recipients.map(recipient => ({ ...recipient, requests: summaries?.get(recipient.id) ?? [] }));
  }),

  getBeneficiaryRecipientSeasons: protectedProcedure.query(async ({ ctx }) => {
    const permissions = await calculateUserPermissions(ctx.user.id);
    if (!directNotificationAccess(permissions).canSendBeneficiary) {
      throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية استعراض المستفيدين للإرسال المباشر" });
    }
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذر الاتصال بقاعدة البيانات" });
    return listRecipientMawasimSeasons(db, ctx.user, permissions);
  }),

  getBeneficiaryRecipientProjects: protectedProcedure.query(async ({ ctx }) => {
    const userPerms = await calculateUserPermissions(ctx.user.id);
    if (!directNotificationAccess(userPerms).canSendBeneficiary) {
      throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية استعراض المستفيدين للإرسال المباشر" });
    }
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذر الاتصال بقاعدة البيانات" });
    return listRecipientProjects(db, ctx.user, userPerms);
  }),

  // إرسال إشعار مخصص لشخص أو عدة أشخاص عبر قنوات محددة في الخلفية
  sendCustomNotification: protectedProcedure
    .input(
      z.object({
        recipientId: z.number().int().positive().optional(),
        recipientIds: z.array(z.number().int().positive()).optional(),
        beneficiaryAudience: beneficiaryAudienceSchema.optional(),
        title: z.string().optional().default("إشعار من إدارة البوابة"),
        message: z.string().min(1, "نص الرسالة مطلوب"),
        channels: z.object({
          in_app: z.boolean().default(false),
          whatsapp: z.boolean().default(false),
          email: z.boolean().default(false),
          sms: z.boolean().default(false),
        }),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const userPerms = await calculateUserPermissions(ctx.user.id);
      const { canSendStaff, canSendBeneficiary } = directNotificationAccess(userPerms);

      if (!canSendStaff && !canSendBeneficiary) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إرسال الإشعارات المباشرة" });
      }
      if (input.beneficiaryAudience && !canSendBeneficiary) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إرسال إشعار مباشر لطالبي الخدمة (المستفيدين)" });
      }

      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذر الاتصال بقاعدة البيانات" });
      }

      const targetIds = Array.from(new Set([
        ...(input.recipientId ? [input.recipientId] : []),
        ...(input.recipientIds ?? []),
      ]));

      if (targetIds.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "يرجى تحديد شخص واحد على الأقل للإرسال إليه" });
      }

      const { in_app, whatsapp, email, sms } = input.channels;
      if (!in_app && !whatsapp && !email && !sms) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "يرجى تحديد قناة إرسال واحدة على الأقل" });
      }

      const targetUsers = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          phone: users.phone,
          role: users.role,
        })
        .from(users)
        .where(and(
          inArray(users.id, targetIds),
          isNull(users.deletedAt),
          input.beneficiaryAudience ? eq(users.role, "service_requester") : undefined,
          beneficiaryAudienceCondition(db, input.beneficiaryAudience, ctx.user, userPerms),
        ));

      if (input.beneficiaryAudience && targetUsers.length !== targetIds.length) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "تغيّرت قائمة المستفيدين. أعد تحديد المستلمين من النتائج الحالية." });
      }
      if (targetUsers.length === 0) {
        throw new TRPCError({ code: "NOT_FOUND", message: "المستخدمون المحددون غير موجودين أو تم حذفهم" });
      }

      const hasBeneficiaries = targetUsers.some((u) => u.role === "service_requester");
      const hasStaff = targetUsers.some((u) => u.role !== "service_requester");

      if (hasBeneficiaries && !canSendBeneficiary) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إرسال إشعار مباشر لطالبي الخدمة (المستفيدين)" });
      }
      if (hasStaff && !canSendStaff) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إرسال إشعار مباشر للمسؤولين والموظفين" });
      }

      const effectiveTitle = input.title?.trim() || "إشعار من إدارة البوابة";
      const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

      const job: NotificationBackgroundJob = {
        id: jobId,
        createdAt: new Date(),
        createdBy: { id: ctx.user.id, name: ctx.user.name || "مستخدم" },
        totalRecipients: targetUsers.length,
        processedCount: 0,
        successCount: 0,
        failureCount: 0,
        status: "processing",
        channels: input.channels,
        title: effectiveTitle,
        message: input.message,
        warnings: [],
      };

      activeNotificationJobs.set(jobId, job);

      // تنظيف السجل القديم عند الحاجة
      if (activeNotificationJobs.size > 50) {
        const oldestKey = activeNotificationJobs.keys().next().value;
        if (oldestKey) activeNotificationJobs.delete(oldestKey);
      }

      // تشغيل المهمة في خلفية الخادم بشكل منفصل تماماً
      setImmediate(() => {
        runNotificationJobInBackground(
          jobId,
          targetUsers,
          effectiveTitle,
          input.message,
          input.channels,
          ctx.user.id
        ).catch((err) => {
          console.error(`[NotificationJob ${jobId}] Unhandled background execution error:`, err);
        });
      });

      return {
        success: true,
        jobId,
        totalRecipients: targetUsers.length,
        recipientName: targetUsers.length === 1 ? targetUsers[0].name : `${targetUsers.length} أشخاص`,
        sentChannels: {
          in_app: Boolean(in_app),
          whatsapp: Boolean(whatsapp),
          email: Boolean(email),
          sms: Boolean(sms),
        },
        warnings: [],
        message: `تم بدء إرسال الإشعار إلى ${targetUsers.length} شخص في الخلفية بنجاح`,
      };
    }),

  // تتبع حالة مهمة الإرسال في الخلفية
  getNotificationJobStatus: protectedProcedure
    .input(z.object({ jobId: z.string() }))
    .query(async ({ input }) => {
      const job = activeNotificationJobs.get(input.jobId);
      if (!job) return null;
      return {
        id: job.id,
        status: job.status,
        totalRecipients: job.totalRecipients,
        processedCount: job.processedCount,
        successCount: job.successCount,
        failureCount: job.failureCount,
        warnings: job.warnings.slice(0, 5),
        createdAt: job.createdAt,
        completedAt: job.completedAt,
      };
    }),

  // جلب سجلات الإرسال السابقة والجديدة مع الإحصائيات والفلاتر الشاملة
  getNotificationDispatchLogs: protectedProcedure
    .input(
      z.object({
        page: z.number().default(1),
        limit: z.number().default(15),
        channel: z.enum(["all", "in_app", "email", "sms", "whatsapp"]).default("all"),
        sourceType: z.enum(["all", "direct", "system"]).default("all"),
        search: z.string().optional(),
        status: z.enum(["all", "read", "unread"]).default("all"),
        deliveryStatus: z.enum(["all", "sent", "failed", "pending"]).default("all"),
      })
    )
    .query(async ({ ctx, input }) => {
      const userPerms = await calculateUserPermissions(ctx.user.id);
      const hasWildcard = userPerms.includes("*");
      if (
        !hasWildcard &&
        !userPerms.includes("notification_center.view") &&
        !userPerms.includes("notification_center.send_logs") &&
        !userPerms.includes("notification_center")
      ) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية عرض سجلات الإشعارات" });
      }

      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }

      const offset = (input.page - 1) * input.limit;

      const conditions: any[] = [];

      // 1. فلتر القناة
      if (input.channel !== "all") {
        if (input.channel === "in_app") {
          conditions.push(or(eq(notifications.channel, "in_app"), isNull(notifications.channel)));
        } else {
          conditions.push(eq(notifications.channel, input.channel));
        }
      }

      // 2. فلتر المصدر (إرسال مباشر أو آلي من النظام)
      if (input.sourceType === "direct") {
        conditions.push(eq(notifications.relatedType, "custom_direct"));
      } else if (input.sourceType === "system") {
        conditions.push(or(ne(notifications.relatedType, "custom_direct"), isNull(notifications.relatedType)));
      }

      // 3. فلتر حالة القراءة
      if (input.status === "read") {
        conditions.push(eq(notifications.isRead, true));
      } else if (input.status === "unread") {
        conditions.push(eq(notifications.isRead, false));
      }

      // 4. فلتر حالة الإرسال والتسليم
      if (input.deliveryStatus && input.deliveryStatus !== "all") {
        if (input.deliveryStatus === "sent") {
          conditions.push(or(eq(notifications.deliveryStatus, "sent"), isNull(notifications.deliveryStatus)));
        } else {
          conditions.push(eq(notifications.deliveryStatus, input.deliveryStatus));
        }
      }

      // 4. فلتر البحث
      if (input.search && input.search.trim()) {
        const searchTerm = `%${input.search.trim()}%`;
        conditions.push(
          or(
            like(notifications.title, searchTerm),
            like(notifications.message, searchTerm),
            like(users.name, searchTerm),
            like(users.phone, searchTerm),
            like(users.email, searchTerm),
            like(notifications.recipientPhone, searchTerm),
            like(notifications.recipientEmail, searchTerm)
          )
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      // جلب السجلات مع الربط
      const items = await db
        .select({
          id: notifications.id,
          title: notifications.title,
          message: notifications.message,
          type: notifications.type,
          relatedType: notifications.relatedType,
          relatedId: notifications.relatedId,
          channel: sql<string>`COALESCE(${notifications.channel}, 'in_app')`,
          deliveryStatus: sql<string>`COALESCE(${notifications.deliveryStatus}, 'sent')`,
          isRead: notifications.isRead,
          readAt: notifications.readAt,
          createdAt: notifications.createdAt,
          recipientId: users.id,
          recipientName: users.name,
          recipientRole: users.role,
          recipientPhone: sql<string | null>`COALESCE(${notifications.recipientPhone}, ${users.phone})`,
          recipientEmail: sql<string | null>`COALESCE(${notifications.recipientEmail}, ${users.email})`,
          senderId: notifications.senderId,
        })
        .from(notifications)
        .leftJoin(users, eq(notifications.userId, users.id))
        .where(whereClause)
        .orderBy(desc(notifications.createdAt))
        .limit(input.limit)
        .offset(offset);

      // جلب إجمالي النتائج المطابقة
      const [countResult] = await db
        .select({ count: sql<number>`count(*)` })
        .from(notifications)
        .leftJoin(users, eq(notifications.userId, users.id))
        .where(whereClause);

      const total = Number(countResult?.count || 0);

      // إحصائيات سريعة للبطاقات العلوية
      const [statsResult]: any = await db.execute(`
        SELECT 
          COUNT(*) as total,
          SUM(CASE WHEN channel = 'in_app' OR channel IS NULL THEN 1 ELSE 0 END) as inAppCount,
          SUM(CASE WHEN channel = 'email' THEN 1 ELSE 0 END) as emailCount,
          SUM(CASE WHEN channel = 'sms' THEN 1 ELSE 0 END) as smsCount,
          SUM(CASE WHEN channel = 'whatsapp' THEN 1 ELSE 0 END) as whatsappCount,
          SUM(CASE WHEN relatedType = 'custom_direct' THEN 1 ELSE 0 END) as directCount
        FROM notifications
      `);

      const stats = {
        total: Number(statsResult?.[0]?.total || 0),
        inApp: Number(statsResult?.[0]?.inAppCount || 0),
        email: Number(statsResult?.[0]?.emailCount || 0),
        sms: Number(statsResult?.[0]?.smsCount || 0),
        whatsapp: Number(statsResult?.[0]?.whatsappCount || 0),
        direct: Number(statsResult?.[0]?.directCount || 0),
      };

      return {
        items,
        total,
        page: input.page,
        totalPages: Math.ceil(total / input.limit),
        stats,
      };
    }),

  // إعادة إرسال إشعار فاشل عبر القناة المسجلة
  resendNotification: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const userPerms = await calculateUserPermissions(ctx.user.id);
      const hasWildcard = userPerms.includes("*");
      if (
        !hasWildcard &&
        !userPerms.includes("notification_center.view") &&
        !userPerms.includes("notification_center.send_logs") &&
        !userPerms.includes("notification_center.direct_send") &&
        !userPerms.includes("notification_center.direct_send_staff") &&
        !userPerms.includes("notification_center.direct_send_beneficiary") &&
        !userPerms.includes("notification_center")
      ) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إعادة إرسال الإشعارات" });
      }

      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }

      const [record] = await db
        .select({
          id: notifications.id,
          userId: notifications.userId,
          title: notifications.title,
          message: notifications.message,
          channel: sql<string>`COALESCE(${notifications.channel}, 'in_app')`,
          recipientPhone: sql<string | null>`COALESCE(${notifications.recipientPhone}, ${users.phone})`,
          recipientEmail: sql<string | null>`COALESCE(${notifications.recipientEmail}, ${users.email})`,
          userName: users.name,
        })
        .from(notifications)
        .leftJoin(users, eq(notifications.userId, users.id))
        .where(eq(notifications.id, input.id))
        .limit(1);

      if (!record) {
        throw new TRPCError({ code: "NOT_FOUND", message: "سجل الإشعار غير موجود" });
      }

      let resendSuccess = false;
      let channelLabel = "الإشعار";

      if (record.channel === "sms") {
        channelLabel = "رسالة SMS";
        const phone = record.recipientPhone;
        if (!phone) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "لا يتوفر رقم جوال لإعادة إرسال الرسالة النصية" });
        }
        const smsRes = await sendSms(phone, `${record.title}\n\n${record.message}`).catch((err) => {
          console.error("[Resend SMS Error]:", err);
          return { success: false, error: err?.message };
        });
        resendSuccess = smsRes?.success === true;
      } else if (record.channel === "email") {
        channelLabel = "البريد الإلكتروني";
        const email = record.recipientEmail;
        if (!email) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "لا يتوفر عنوان بريد إلكتروني لإعادة الإرسال" });
        }
        resendSuccess = await sendEmailNotification(email, record.title, record.message).catch((err) => {
          console.error("[Resend Email Error]:", err);
          return false;
        });
      } else if (record.channel === "whatsapp") {
        channelLabel = "رسالة الواتساب";
        const phone = record.recipientPhone;
        if (!phone) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "لا يتوفر رقم جوال لإعادة إرسال رسالة الواتساب" });
        }
        const waRes = await sendWhatsApp(phone, record.title, record.message).catch((err) => {
          console.error("[Resend WhatsApp Error]:", err);
          return false;
        });
        resendSuccess = waRes === true;
      } else {
        // in_app
        channelLabel = "إشعار الموقع";
        resendSuccess = true;
      }

      // تحديث حالة السجل في قاعدة البيانات
      await db
        .update(notifications)
        .set({
          deliveryStatus: resendSuccess ? "sent" : "failed",
          isRead: false,
          readAt: null,
          createdAt: new Date(),
        })
        .where(eq(notifications.id, input.id));

      if (!resendSuccess) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `تعذرت إعادة إرسال ${channelLabel}، يرجى التحقق من اتصال مزود الخدمة` });
      }

      return {
        success: true,
        message: `تمت إعادة إرسال ${channelLabel} بنجاح`,
      };
    }),

  // حذف إشعار
  delete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }

      await db
        .delete(notifications)
        .where(
          and(
            eq(notifications.id, input.id),
            eq(notifications.userId, ctx.user.id),
            or(eq(notifications.channel, "in_app"), isNull(notifications.channel))
          )
        );

      return { success: true };
    }),

  // جلب إعدادات مشغلات الإشعارات لجميع الأدوار
  getTriggerSettings: protectedProcedure
    .query(async () => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }
      return db.select().from(notificationTriggerSettings);
    }),

  // تحديث إعدادات مشغلات الإشعارات
  updateTriggerSetting: protectedProcedure
    .input(
      z.object({
        triggerId: z.string(),
        roleId: z.string(),
        channel: z.enum(["in_app", "email", "whatsapp", "sms"]),
        enabled: z.boolean(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const userPerms = await calculateUserPermissions(ctx.user.id);
      const hasAccess = userPerms.includes("*") || userPerms.includes("staff_notifications.edit") ||
        (input.roleId === "service_requester" 
          ? userPerms.includes("staff_notifications.beneficiary") 
          : (userPerms.includes("staff_notifications.by_role") || userPerms.includes("staff_notifications.by_department")));
      if (!hasAccess) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية تعديل قنوات الإشعار" });
      }

      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }

      await withDeadlockRetry(async () => {
        await db
          .insert(notificationTriggerSettings)
          .values({
            triggerId: input.triggerId,
            roleId: input.roleId,
            channel: input.channel,
            enabled: input.enabled,
          })
          .onDuplicateKeyUpdate({
            set: {
              enabled: input.enabled,
            },
          });
      });

      return { success: true };
    }),

  // تفعيل أو تعطيل إشعار المستفيد بالكامل بجميع قنواته بنقرة واحدة
  toggleBeneficiaryTrigger: protectedProcedure
    .input(
      z.object({
        triggerId: z.string(),
        enabled: z.boolean(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const userPerms = await calculateUserPermissions(ctx.user.id);
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role as any);
      if (!isAdmin && !userPerms.includes("staff_notifications.edit") && !userPerms.includes("staff_notifications.beneficiary")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية تعديل إشعارات المستفيد" });
      }

      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }

      const channels = ["in_app", "email", "whatsapp", "sms"] as const;
      await withDeadlockRetry(async () => {
        for (const channel of channels) {
          const isChannelEnabled = input.enabled ? (channel !== "sms") : false;
          await db
            .insert(notificationTriggerSettings)
            .values({
              triggerId: input.triggerId,
              roleId: "service_requester",
              channel,
              enabled: isChannelEnabled,
            })
            .onDuplicateKeyUpdate({
              set: {
                enabled: isChannelEnabled,
              },
            });
        }
      });

      return { success: true };
    }),

  // جلب قوالب رسائل الإشعارات المخصصة
  getNotificationTemplates: protectedProcedure
    .query(async () => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }
      return db.select().from(notificationTemplates);
    }),

  // تحديث أو إنشاء قالب رسالة إشعار مخصصة
  updateNotificationTemplate: protectedProcedure
    .input(
      z.object({
        triggerId: z.string(),
        templateMessage: z.string(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const userPerms = await calculateUserPermissions(ctx.user.id);
      const isBeneficiaryTrigger = input.triggerId.startsWith("beneficiary_") || input.triggerId.includes("requester");
      const hasPerm = userPerms.includes("*") || userPerms.includes("staff_notifications.edit") ||
        (isBeneficiaryTrigger
          ? userPerms.includes("staff_notifications.beneficiary_message_formats")
          : userPerms.includes("staff_notifications.edit_message_formats"));
      if (!hasPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية تعديل صيغ الرسائل" });
      }

      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      }

      await db
        .insert(notificationTemplates)
        .values({
          triggerId: input.triggerId,
          templateMessage: input.templateMessage,
        })
        .onDuplicateKeyUpdate({
          set: {
            templateMessage: input.templateMessage,
          },
        });

      return { success: true };
    }),
});

export async function notifySupplierRegistration(supplierId: number, supplierName: string) {
  const db = await getDb();
  if (!db) return;

  try {
    const officerIds = await getFinancialNotificationOfficerIds(db);
    const title = "مورد جديد قيد المراجعة";
    const message = `تم تسجيل مورد جديد في البوابة: "${supplierName}" وهو بانتظار المراجعة والاعتماد`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "info",
        title,
        message,
        relatedType: "supplier",
        relatedId: supplierId,
      });
    }
  } catch (error) {
    console.error("Error in notifySupplierRegistration:", error);
  }
}

export async function notifySupplierApproval(supplierId: number, supplierName: string, approverName: string) {
  const db = await getDb();
  if (!db) return;

  try {
    const officerIds = await getFinancialNotificationOfficerIds(db);
    const title = "اعتماد مورد";
    const message = `قام المسؤول ${approverName} باعتماد المورد: "${supplierName}" بنجاح`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "success",
        title,
        message,
        relatedType: "supplier",
        relatedId: supplierId,
      });
    }
  } catch (error) {
    console.error("Error in notifySupplierApproval:", error);
  }
}

export async function notifySupplierRejection(supplierId: number, supplierName: string, rejecterName: string, reason: string) {
  const db = await getDb();
  if (!db) return;

  try {
    const officerIds = await getFinancialNotificationOfficerIds(db);
    const title = "رفض مورد";
    const message = `قام المسؤول ${rejecterName} برفض المورد: "${supplierName}" بسبب: ${reason}`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "error",
        title,
        message,
        relatedType: "supplier",
        relatedId: supplierId,
      });
    }
  } catch (error) {
    console.error("Error in notifySupplierRejection:", error);
  }
}

export async function notifyQuotationCreation(
  quotationId: number,
  quotationNumber: string,
  requestId: number | null,
  projectId: number | null,
  supplierId: number
) {
  const db = await getDb();
  if (!db) return;

  try {
    const [supplier] = await db
      .select({ name: suppliers.name })
      .from(suppliers)
      .where(eq(suppliers.id, supplierId))
      .limit(1);

    const supplierName = supplier ? supplier.name : "غير معروف";

    let requestNumber = "";
    if (requestId) {
      const [req] = await db
        .select({ requestNumber: mosqueRequests.requestNumber })
        .from(mosqueRequests)
        .where(eq(mosqueRequests.id, requestId))
        .limit(1);
      if (req) {
        requestNumber = req.requestNumber;
      }
    }

    const officerIds = await getFinancialNotificationOfficerIds(db);
    const title = "إضافة عرض سعر جديد";
    const message = `تم إضافة عرض سعر جديد رقم "${quotationNumber}" من قبل المورد "${supplierName}" ${requestNumber ? `للطلب رقم ${requestNumber}` : ""}`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "info",
        title,
        message,
        relatedType: "request",
        relatedId: requestId || undefined,
      });
    }
  } catch (error) {
    console.error("Error in notifyQuotationCreation:", error);
  }
}

export async function notifyQuotationApproval(
  quotationId: number,
  quotationNumber: string,
  requestId: number | null,
  projectId: number | null,
  supplierId: number,
  approvedAmount: string
) {
  const db = await getDb();
  if (!db) return;

  try {
    const [supplier] = await db
      .select({ name: suppliers.name })
      .from(suppliers)
      .where(eq(suppliers.id, supplierId))
      .limit(1);

    const supplierName = supplier ? supplier.name : "غير معروف";

    let requestNumber = "";
    if (requestId) {
      const [req] = await db
        .select({ requestNumber: mosqueRequests.requestNumber })
        .from(mosqueRequests)
        .where(eq(mosqueRequests.id, requestId))
        .limit(1);
      if (req) {
        requestNumber = req.requestNumber;
      }
    }

    const officerIds = await getFinancialNotificationOfficerIds(db);
    const title = "اعتماد عرض سعر";
    const message = `تم اعتماد عرض السعر رقم "${quotationNumber}" للمورد "${supplierName}" ${requestNumber ? `للطلب رقم ${requestNumber}` : ""} بقيمة ${approvedAmount} ريال`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "success",
        title,
        message,
        relatedType: "request",
        relatedId: requestId || undefined,
      });
    }
  } catch (error) {
    console.error("Error in notifyQuotationApproval:", error);
  }
}

export async function notifyContractCreation(
  contractId: number,
  contractNumber: string,
  contractTitle: string,
  secondPartyName: string,
  contractAmount: string,
  requestId: number | null,
  projectId: number | null
) {
  const db = await getDb();
  if (!db) return;

  try {
    let requestNumber = "";
    if (requestId) {
      const [req] = await db
        .select({ requestNumber: mosqueRequests.requestNumber })
        .from(mosqueRequests)
        .where(eq(mosqueRequests.id, requestId))
        .limit(1);
      if (req) {
        requestNumber = req.requestNumber;
      }
    }

    const officerIds = await getFinancialNotificationOfficerIds(db);
    const title = "إنشاء عقد مع مورد";
    const message = `تم إنشاء عقد جديد رقم "${contractNumber}" مع المورد "${secondPartyName}" ${requestNumber ? `للطلب رقم ${requestNumber}` : ""} بقيمة ${contractAmount} ريال`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "info",
        title,
        message,
        relatedType: "request",
        relatedId: requestId || undefined,
      });
    }
  } catch (error) {
    console.error("Error in notifyContractCreation:", error);
  }
}

export async function notifyContractApproval(
  contractId: number,
  contractNumber: string,
  contractTitle: string,
  secondPartyName: string,
  contractAmount: string,
  requestId: number | null,
  projectId: number | null
) {
  const db = await getDb();
  if (!db) return;

  try {
    let requestNumber = "";
    if (requestId) {
      const [req] = await db
        .select({ requestNumber: mosqueRequests.requestNumber })
        .from(mosqueRequests)
        .where(eq(mosqueRequests.id, requestId))
        .limit(1);
      if (req) {
        requestNumber = req.requestNumber;
      }
    }

    const officerIds = await getFinancialNotificationOfficerIds(db);
    const title = "اعتماد عقد مع مورد";
    const message = `تم اعتماد العقد رقم "${contractNumber}" للمورد "${secondPartyName}" ${requestNumber ? `للطلب رقم ${requestNumber}` : ""} بقيمة ${contractAmount} ريال`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "success",
        title,
        message,
        relatedType: "request",
        relatedId: requestId || undefined,
      });
    }
  } catch (error) {
    console.error("Error in notifyContractApproval:", error);
  }
}

export async function notifyProgressReportCreation(
  reportId: number,
  reportNumber: string,
  reportTitle: string,
  projectId: number
) {
  const db = await getDb();
  if (!db) return;

  try {
    const [project] = await db
      .select({ name: projects.name, requestId: projects.requestId })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    const projectName = project ? project.name : "غير معروف";
    const requestId = project ? project.requestId : null;

    let requestNumber = "";
    if (requestId) {
      const [req] = await db
        .select({ requestNumber: mosqueRequests.requestNumber })
        .from(mosqueRequests)
        .where(eq(mosqueRequests.id, requestId))
        .limit(1);
      if (req) {
        requestNumber = req.requestNumber;
      }
    }

    const officerIds = await getFinancialNotificationOfficerIds(db);
    const title = "إنشاء تقرير إنجاز";
    const message = `تم إنشاء تقرير إنجاز جديد رقم "${reportNumber}" للمشروع "${projectName}" ${requestNumber ? `للطلب رقم ${requestNumber}` : ""}`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "info",
        title,
        message,
        relatedType: "request",
        relatedId: requestId || undefined,
      });
    }
  } catch (error) {
    console.error("Error in notifyProgressReportCreation:", error);
  }
}

export async function notifyProgressReportApproval(
  reportId: number,
  reportNumber: string,
  reportTitle: string,
  projectId: number
) {
  const db = await getDb();
  if (!db) return;

  try {
    const [project] = await db
      .select({ name: projects.name, requestId: projects.requestId })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    const projectName = project ? project.name : "غير معروف";
    const requestId = project ? project.requestId : null;

    let requestNumber = "";
    if (requestId) {
      const [req] = await db
        .select({ requestNumber: mosqueRequests.requestNumber })
        .from(mosqueRequests)
        .where(eq(mosqueRequests.id, requestId))
        .limit(1);
      if (req) {
        requestNumber = req.requestNumber;
      }
    }

    const officerIds = await getFinancialNotificationOfficerIds(db);
    const title = "اعتماد تقرير إنجاز";
    const message = `تم اعتماد تقرير الإنجاز رقم "${reportNumber}" للمشروع "${projectName}" ${requestNumber ? `للطلب رقم ${requestNumber}` : ""}`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "success",
        title,
        message,
        relatedType: "request",
        relatedId: requestId || undefined,
      });
    }
  } catch (error) {
    console.error("Error in notifyProgressReportApproval:", error);
  }
}

export async function notifyDisbursementRequestCreation(
  requestId: number,
  requestNumber: string,
  title: string,
  amount: string,
  projectId: number | null
) {
  const db = await getDb();
  if (!db) return;

  try {
    let projectName = "";
    if (projectId) {
      const [project] = await db
        .select({ name: projects.name })
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1);
      if (project) {
        projectName = project.name;
      }
    }

    const officerIds = await getFinancialNotificationOfficerIds(db);
    const notificationTitle = "إنشاء طلب صرف";
    const message = `تم إنشاء طلب صرف جديد رقم "${requestNumber}" ("${title}")${projectName ? ` للمشروع "${projectName}"` : ""} بقيمة ${amount} ريال`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "info",
        title: notificationTitle,
        message,
        relatedType: "disbursement_request",
        relatedId: requestId,
      });
    }
  } catch (error) {
    console.error("Error in notifyDisbursementRequestCreation:", error);
  }
}

export async function notifyDisbursementOrderCreation(
  orderId: number,
  orderNumber: string,
  requestNumber: string,
  amount: string,
  projectId: number | null
) {
  const db = await getDb();
  if (!db) return;

  try {
    let projectName = "";
    if (projectId) {
      const [project] = await db
        .select({ name: projects.name })
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1);
      if (project) {
        projectName = project.name;
      }
    }

    const officerIds = await getFinancialNotificationOfficerIds(db);
    const notificationTitle = "تحويل إلى أمر صرف";
    const message = `تم تحويل طلب الصرف رقم "${requestNumber}" إلى أمر صرف رقم "${orderNumber}"${projectName ? ` للمشروع "${projectName}"` : ""} بقيمة ${amount} ريال`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "success",
        title: notificationTitle,
        message,
        relatedType: "disbursement_order",
        relatedId: orderId,
      });
    }
  } catch (error) {
    console.error("Error in notifyDisbursementOrderCreation:", error);
  }
}

export async function notifyDisbursementOrderApproval(
  orderId: number,
  orderNumber: string,
  requestNumber: string,
  amount: string,
  projectId: number | null
) {
  const db = await getDb();
  if (!db) return;

  try {
    let projectName = "";
    if (projectId) {
      const [project] = await db
        .select({ name: projects.name })
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1);
      if (project) {
        projectName = project.name;
      }
    }

    const officerIds = await getFinancialNotificationOfficerIds(db);
    const notificationTitle = "الاعتماد المالي";
    let message = "";
    if (projectName && requestNumber) {
      message = `تم الاعتماد المالي لأمر الصرف رقم "${orderNumber}" (طلب رقم "${requestNumber}") للمشروع "${projectName}" بقيمة ${amount} ريال`;
    } else if (requestNumber) {
      message = `تم الاعتماد المالي لأمر الصرف رقم "${orderNumber}" (طلب رقم "${requestNumber}") بقيمة ${amount} ريال`;
    } else {
      message = `تم تحويل أمر الصرف رقم "${orderNumber}" بقيمة ${amount} ريال إلى الاعتماد المالي`;
    }

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "success",
        title: notificationTitle,
        message,
        relatedType: "disbursement_order",
        relatedId: orderId,
      });
    }
  } catch (error) {
    console.error("Error in notifyDisbursementOrderApproval:", error);
  }
}

export async function notifyDisbursementOrderRejection(
  orderId: number,
  orderNumber: string,
  requestNumber: string,
  amount: string,
  projectId: number | null,
  reason: string
) {
  const db = await getDb();
  if (!db) return;

  try {
    let projectName = "";
    if (projectId) {
      const [project] = await db
        .select({ name: projects.name })
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1);
      if (project) {
        projectName = project.name;
      }
    }

    const officerIds = await getFinancialNotificationOfficerIds(db);
    const notificationTitle = "رفض أمر صرف";
    const message = `تم رفض أمر الصرف رقم "${orderNumber}"${requestNumber ? ` (طلب رقم "${requestNumber}")` : ""}${projectName ? ` للمشروع "${projectName}"` : ""} بقيمة ${amount} ريال بسبب: ${reason}`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "error",
        title: notificationTitle,
        message,
        relatedType: "disbursement_order",
        relatedId: orderId,
      });
    }
  } catch (error) {
    console.error("Error in notifyDisbursementOrderRejection:", error);
  }
}

export async function notifyNotesResponseSubmitted(
  requesterId: number,
  isRejectionResponse: boolean
) {
  const db = await getDb();
  if (!db) return;

  try {
    const [requester] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, requesterId))
      .limit(1);

    if (!requester) return;

    // Get administrators/officers to notify
    const officerIds = await getRequestOfficerIds(db);

    const title = isRejectionResponse ? "تقديم رد على الرفض" : "تقديم رد على الملاحظات";
    const message = `قام المستفيد ${requester.name} بتقديم رد على ${isRejectionResponse ? "الرفض" : "الملاحظات"}`;

    for (const userId of officerIds) {
      await createNotification({
        userId,
        type: "request_update",
        title,
        message,
        relatedType: "requester_approval",
        relatedId: requesterId,
      });
    }
  } catch (error) {
    console.error("Error in notifyNotesResponseSubmitted:", error);
  }
}
