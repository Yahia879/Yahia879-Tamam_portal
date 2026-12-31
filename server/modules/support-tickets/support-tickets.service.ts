import { TRPCError } from "@trpc/server";
import { nanoid } from "nanoid";
import { checkPermission } from "../../permissions";
import { createNotification } from "../../routers/notifications";
import {
  findAllSupportTicketsRaw,
  findAllSupportTicketsWithUsers,
  findSupportTicketById,
  findSupportTicketWithUserById,
  findSupportTicketsByUserId,
  getActiveUserIds,
  getUserNameById,
  insertSupportTicket,
  updateSupportTicketReplies,
  updateSupportTicketStatus,
  type SupportTicketReply,
} from "./support-tickets.repository";
import type {
  SupportRequesterFilter,
  SupportTicketStatus,
  SupportTicketType,
} from "./support-tickets.validation";

export interface SupportTicketActor {
  id: number;
  role?: string | null;
  name?: string | null;
}

export function resolveRequesterType(
  userRole?: string | null
): "service_requester" | "staff" {
  return userRole === "service_requester" ? "service_requester" : "staff";
}

export function isServiceRequesterRole(role?: string | null): boolean {
  return role === "service_requester";
}

export async function canCreateSupportTicket(
  actor: SupportTicketActor
): Promise<boolean> {
  if (isServiceRequesterRole(actor.role)) {
    return true;
  }
  return checkPermission(actor.id, "Create_Ticket");
}

export function parseSafeReplies(rawReplies: unknown): SupportTicketReply[] {
  let candidate: unknown = rawReplies;
  if (typeof candidate === "string" && candidate.trim()) {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(candidate)) {
    return [];
  }
  return candidate.filter(
    (r: any): r is SupportTicketReply =>
      Boolean(r && typeof r === "object" && r.id && r.message)
  );
}

async function notifyUsersWithPermission(
  permission: string,
  title: string,
  message: string,
  relatedType: string,
  relatedId: number,
  excludeUserId?: number
) {
  try {
    const candidateUsers = await getActiveUserIds();
    for (const u of candidateUsers) {
      if (excludeUserId && u.id === excludeUserId) continue;
      const hasPerm = await checkPermission(u.id, permission);
      if (hasPerm) {
        await createNotification({
          userId: u.id,
          type: "info",
          title,
          message,
          relatedType,
          relatedId,
        });
      }
    }
  } catch (error) {
    console.error("Error in notifyUsersWithPermission:", error);
  }
}

export async function createSupportTicketService(
  actor: SupportTicketActor,
  input: {
    ticketType: SupportTicketType;
    description: string;
    attachments?: string[];
    createdAt?: Date;
  }
) {
  const allowed = await canCreateSupportTicket(actor);
  if (!allowed) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "ليس لديك صلاحية: Create_Ticket",
    });
  }

  const autoReply: SupportTicketReply = {
    id: nanoid(),
    senderId: 0,
    senderName: "فريق الدعم الفني",
    message:
      "شكرًا للتواصل معنا،\nتم استلام التذكرة بنجاح، وسيتم الرد من قبل فريق الدعم الفني في أقرب وقت ممكن.\n\nفريق الدعم الفني",
    attachments: [],
    createdAt: new Date().toISOString(),
  };

  const insertedId = await insertSupportTicket({
    userId: actor.id,
    ticketType: input.ticketType,
    description: input.description,
    attachments: input.attachments || [],
    status: "pending",
    replies: [autoReply],
    createdAt: input.createdAt || new Date(),
  });

  try {
    const creatorName = (await getUserNameById(actor.id)) || "مستخدم";
    const senderLabel = isServiceRequesterRole(actor.role)
      ? "طالب الخدمة"
      : "مقدم الطلب";

    await notifyUsersWithPermission(
      "View_Tickets",
      "تذكرة دعم فني جديدة",
      `قام ${senderLabel} ${creatorName} بتقديم تذكرة دعم فني جديدة رقم #${insertedId}`,
      "support_ticket",
      insertedId,
      actor.id
    );
  } catch (err) {
    console.error("Failed to send support ticket creation notification:", err);
  }

  return { success: true };
}

export async function getMySupportTicketsService(actor: SupportTicketActor) {
  const allowed = await canCreateSupportTicket(actor);
  if (!allowed) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "ليس لديك صلاحية الوصول للدعم الفني",
    });
  }

  return findSupportTicketsByUserId(actor.id);
}

export async function getAllSupportTicketsService(filters?: {
  requesterType?: SupportRequesterFilter;
  ticketType?: "all" | SupportTicketType;
  status?: "all" | SupportTicketStatus;
}) {
  const tickets = await findAllSupportTicketsWithUsers();
  if (!Array.isArray(tickets)) {
    return [];
  }

  const enriched = tickets.map(ticket => ({
    ...ticket,
    requesterType: resolveRequesterType(ticket.userRole),
  }));

  if (!filters) {
    return enriched;
  }

  return enriched.filter(ticket => {
    if (
      filters.requesterType &&
      filters.requesterType !== "all" &&
      ticket.requesterType !== filters.requesterType
    ) {
      return false;
    }
    if (
      filters.ticketType &&
      filters.ticketType !== "all" &&
      ticket.ticketType !== filters.ticketType
    ) {
      return false;
    }
    if (
      filters.status &&
      filters.status !== "all" &&
      ticket.status !== filters.status
    ) {
      return false;
    }
    return true;
  });
}

export async function getSupportTicketByIdService(
  actor: SupportTicketActor,
  ticketId: number
) {
  const ticket = await findSupportTicketWithUserById(ticketId);
  if (!ticket) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "التذكرة المطلوبة غير موجودة",
    });
  }

  const hasViewAll = await checkPermission(actor.id, "View_Tickets");
  if (!hasViewAll) {
    const canCreate = await canCreateSupportTicket(actor);
    if (!canCreate || ticket.userId !== actor.id) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "غير مصرح لك بعرض هذه التذكرة",
      });
    }
  }

  return {
    ...ticket,
    requesterType: resolveRequesterType(ticket.userRole),
  };
}

export async function addSupportTicketReplyService(
  actor: SupportTicketActor,
  input: {
    ticketId: number;
    message: string;
    attachments?: string[];
    createdAt?: Date;
  }
) {
  const ticket = await findSupportTicketById(input.ticketId);
  if (!ticket) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "التذكرة غير موجودة",
    });
  }

  const hasViewAll = await checkPermission(actor.id, "View_Tickets");
  if (!hasViewAll) {
    const canCreate = await canCreateSupportTicket(actor);
    if (!canCreate || ticket.userId !== actor.id) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "غير مصرح لك بالرد على هذه التذكرة",
      });
    }
  }

  const senderName = (await getUserNameById(actor.id)) || "مستخدم";
  const currentReplies = parseSafeReplies(ticket.replies);

  const newReply: SupportTicketReply = {
    id: nanoid(),
    senderId: actor.id,
    senderName,
    message: input.message,
    attachments: input.attachments || [],
    createdAt: input.createdAt
      ? input.createdAt.toISOString()
      : new Date().toISOString(),
  };

  await updateSupportTicketReplies(input.ticketId, [
    ...currentReplies,
    newReply,
  ]);

  try {
    const title = "رد جديد على التذكرة";
    const isOwner = actor.id === ticket.userId;

    if (isOwner) {
      const senderLabel = isServiceRequesterRole(actor.role)
        ? "طالب الخدمة"
        : "مقدم الطلب";
      await notifyUsersWithPermission(
        "View_Tickets",
        title,
        `قام ${senderLabel} ${senderName} بإضافة رد جديد على تذكرة الدعم رقم #${ticket.id}`,
        "support_ticket",
        ticket.id,
        actor.id
      );
    } else if (hasViewAll) {
      await createNotification({
        userId: ticket.userId,
        type: "info",
        title,
        message: `قام المسؤول ${senderName} بإضافة رد جديد على تذكرة الدعم الخاصة بك رقم #${ticket.id}`,
        relatedType: "support_ticket",
        relatedId: ticket.id,
        triggerId: "support_ticket_reply_added",
      });
    }
  } catch (err) {
    console.error("Failed to send support ticket reply notification:", err);
  }

  return { success: true, reply: newReply };
}

export async function updateSupportTicketStatusService(
  actor: SupportTicketActor,
  input: {
    ticketId: number;
    status: SupportTicketStatus;
  }
) {
  let modifierName = "مسؤول الدعم";
  let autoReplyMessage = "";

  const ticket = await findSupportTicketById(input.ticketId);
  if (!ticket) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "التذكرة غير موجودة",
    });
  }

  const updateData: {
    status: SupportTicketStatus;
    replies?: SupportTicketReply[];
  } = { status: input.status };

  const isResolvedTransition =
    input.status === "resolved" && ticket.status !== "resolved";
  const isNeedsClarificationTransition =
    input.status === "needs_clarification" &&
    ticket.status !== "needs_clarification";

  if (isResolvedTransition || isNeedsClarificationTransition) {
    modifierName = (await getUserNameById(actor.id)) || "مسؤول الدعم";

    if (isResolvedTransition) {
      if (ticket.ticketType === "technical_issue") {
        autoReplyMessage = `تم حل المشكلة المُبلغ عنها بنجاح، في حال وجود اي ملاحظات إضافية، يسعدنا استقبالها في اي وقت \n\n${modifierName} - فريق الدعم الفني`;
      } else if (ticket.ticketType === "improvement") {
        autoReplyMessage = `تمت مراجعة طلب التحسين وتنفيذه بنجاح، في حال وجود أي ملاحظات إضافية، نسعد باستقبالها في أي وقت\n\n${modifierName} - فريق الدعم الفني`;
      } else if (ticket.ticketType === "suggestion") {
        autoReplyMessage = `تمت مراجعة المقترح وتنفيذه بشكل كامل، في حال وجود اي ملاحظات او تحسينات إضافية، نسعد ب استقبالها في اي وقت\n\n${modifierName} - فريق الدعم الفني`;
      }
    } else if (isNeedsClarificationTransition) {
      autoReplyMessage = `شكرا للتواصل معنا،\nنرجو توضيح الطلب بشكل أدق لنتمكن من تقديم الدعم المطلوب ب أفضل صورة ممكنة\n\n${modifierName} - فريق الدعم الفني`;
    }

    if (autoReplyMessage) {
      const autoReply: SupportTicketReply = {
        id: nanoid(),
        senderId: actor.id,
        senderName: modifierName,
        message: autoReplyMessage,
        attachments: [],
        createdAt: new Date().toISOString(),
      };
      updateData.replies = [...parseSafeReplies(ticket.replies), autoReply];
    }
  }

  await updateSupportTicketStatus(input.ticketId, updateData);

  try {
    const statusNamesAr: Record<SupportTicketStatus, string> = {
      pending: "قيد الانتظار",
      resolved: "تم الحل",
      needs_clarification: "تحتاج توضيح",
    };

    const title = "تحديث حالة التذكرة";
    const message = `تم تغيير حالة تذكرة الدعم رقم #${ticket.id} إلى: ${statusNamesAr[input.status]}`;

    await createNotification({
      userId: ticket.userId,
      type: "info",
      title,
      message,
      relatedType: "support_ticket",
      relatedId: ticket.id,
      triggerId: "support_ticket_status_changed",
    });

    if (isResolvedTransition || isNeedsClarificationTransition) {
      await createNotification({
        userId: ticket.userId,
        type: "info",
        title: "رد جديد على التذكرة",
        message: autoReplyMessage,
        relatedType: "support_ticket",
        relatedId: ticket.id,
        triggerId: "support_ticket_reply_added",
      });
    }
  } catch (err) {
    console.error(
      "Failed to send support ticket status update notification:",
      err
    );
  }

  return { success: true };
}

export async function cleanupSupportTicketRepliesService() {
  const allTicketsData = await findAllSupportTicketsRaw();
  let fixedCount = 0;

  for (const ticket of allTicketsData) {
    let rawReplies: unknown = ticket.replies;
    let cleanReplies: SupportTicketReply[] = [];
    let needsFix = false;

    if (typeof rawReplies === "string") {
      try {
        rawReplies = JSON.parse(rawReplies);
      } catch {
        rawReplies = [];
        needsFix = true;
      }
    }

    if (Array.isArray(rawReplies)) {
      cleanReplies = rawReplies.filter(
        (r: any): r is SupportTicketReply =>
          Boolean(r && typeof r === "object" && r.id && r.message)
      );
      if (cleanReplies.length !== rawReplies.length) {
        needsFix = true;
      }
    } else {
      needsFix = true;
    }

    if (needsFix) {
      await updateSupportTicketReplies(ticket.id, cleanReplies);
      fixedCount++;
    }
  }

  return { success: true, fixedCount, totalChecked: allTicketsData.length };
}
