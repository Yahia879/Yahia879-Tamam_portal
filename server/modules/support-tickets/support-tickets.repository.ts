import { desc, eq, isNull } from "drizzle-orm";
import { supportTickets, users } from "../../../drizzle/schema";
import { getDb } from "../../db";
import type {
  SupportTicketStatus,
  SupportTicketType,
} from "./support-tickets.validation";

export interface SupportTicketReply {
  id: string;
  senderId: number;
  senderName: string;
  message: string;
  attachments: string[];
  createdAt: string;
}

export async function getUserNameById(userId: number): Promise<string | null> {
  const db = (await getDb())!;
  const rows = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0]?.name ?? null;
}

export async function getActiveUserIds(): Promise<Array<{ id: number }>> {
  const db = (await getDb())!;
  return db
    .select({ id: users.id })
    .from(users)
    .where(isNull(users.deletedAt));
}

export async function insertSupportTicket(data: {
  userId: number;
  ticketType: SupportTicketType;
  description: string;
  attachments: string[];
  status: SupportTicketStatus;
  replies: SupportTicketReply[];
  createdAt: Date;
}): Promise<number> {
  const db = (await getDb())!;
  const result = await db.insert(supportTickets).values(data);
  return result[0].insertId;
}

export async function findSupportTicketsByUserId(userId: number) {
  const db = (await getDb())!;
  return db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.userId, userId))
    .orderBy(desc(supportTickets.createdAt));
}

export async function findAllSupportTicketsWithUsers() {
  const db = (await getDb())!;
  return db
    .select({
      id: supportTickets.id,
      userId: supportTickets.userId,
      ticketType: supportTickets.ticketType,
      description: supportTickets.description,
      attachments: supportTickets.attachments,
      status: supportTickets.status,
      replies: supportTickets.replies,
      createdAt: supportTickets.createdAt,
      updatedAt: supportTickets.updatedAt,
      userName: users.name,
      userEmail: users.email,
      userRole: users.role,
    })
    .from(supportTickets)
    .leftJoin(users, eq(supportTickets.userId, users.id))
    .orderBy(desc(supportTickets.createdAt));
}

export async function findSupportTicketWithUserById(ticketId: number) {
  const db = (await getDb())!;
  const rows = await db
    .select({
      id: supportTickets.id,
      userId: supportTickets.userId,
      ticketType: supportTickets.ticketType,
      description: supportTickets.description,
      attachments: supportTickets.attachments,
      status: supportTickets.status,
      replies: supportTickets.replies,
      createdAt: supportTickets.createdAt,
      updatedAt: supportTickets.updatedAt,
      userName: users.name,
      userEmail: users.email,
      userRole: users.role,
    })
    .from(supportTickets)
    .leftJoin(users, eq(supportTickets.userId, users.id))
    .where(eq(supportTickets.id, ticketId))
    .limit(1);

  return rows[0] ?? null;
}

export async function findSupportTicketById(ticketId: number) {
  const db = (await getDb())!;
  const rows = await db
    .select({
      id: supportTickets.id,
      userId: supportTickets.userId,
      status: supportTickets.status,
      ticketType: supportTickets.ticketType,
      replies: supportTickets.replies,
    })
    .from(supportTickets)
    .where(eq(supportTickets.id, ticketId))
    .limit(1);

  return rows[0] ?? null;
}

export async function updateSupportTicketReplies(
  ticketId: number,
  replies: SupportTicketReply[]
) {
  const db = (await getDb())!;
  await db
    .update(supportTickets)
    .set({ replies })
    .where(eq(supportTickets.id, ticketId));
}

export async function updateSupportTicketStatus(
  ticketId: number,
  updateData: { status: SupportTicketStatus; replies?: SupportTicketReply[] }
) {
  const db = (await getDb())!;
  await db
    .update(supportTickets)
    .set(updateData)
    .where(eq(supportTickets.id, ticketId));
}

export async function findAllSupportTicketsRaw() {
  const db = (await getDb())!;
  return db.select().from(supportTickets);
}
