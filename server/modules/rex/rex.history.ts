import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { z } from "zod";
import { getDbPool } from "../../db";
import type { TrpcContext } from "../../_core/context";
import { sirajName, type RexAttachment, type RexConversation, type RexHistoryEntry, type RexSyncedTurn, type RexTurn } from "./rex.contract";
import { hasPrivateAccountData } from "./rex.dialogue";
import { forgetLegacyRexSession, legacyRexSession, runRexTurn, type RexSession, type RexTurnRuntime } from "./rex.service";
import type { turnInput } from "./rex.validation";

type Input = z.infer<typeof turnInput>;
type Context = TrpcContext & { user: NonNullable<TrpcContext["user"]> };
type Checkpoint = Omit<RexSession, "fields" | "speech" | "draft"> & {
  fields: [string, NonNullable<RexSession["field"]>][];
  draft?: Omit<NonNullable<RexSession["draft"]>, "attachments">;
};
type HistoryRow = RowDataPacket & Omit<RexConversation, "entries"> & {
  entries: string | RexHistoryEntry[];
  checkpoint: string | Checkpoint | null;
  deleted: number;
  lease: string | null;
};
type LegacyConversation = Omit<RexConversation, "revision" | "entries"> & {
  entries: { role: "assistant" | "user"; text: string }[];
  sessionId?: string;
  messageId?: string;
};

const defaultTitle = `محادثة مع ${sirajName}`;
const fields = "id, title, userNamed, updatedAt, revision";
const busy = () => new TRPCError({ code: "CONFLICT", message: "تُعالج هذه المحادثة الآن. حاول بعد لحظة." });
const missing = () => new TRPCError({ code: "NOT_FOUND", message: "المحادثة غير موجودة في سجلك." });
const redact = (text: string) => hasPrivateAccountData(text) ? "تم إخفاء هذه الرسالة من السجل لحماية بيانات الحساب." : text;
const json = <T>(data: string | T): T => typeof data === "string" ? JSON.parse(data) as T : data;
const cleanTitle = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, 64) || defaultTitle;
const keys = (userId: number, id: string) => [userId, id];

async function database() {
  const db = await getDbPool();
  if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "سجل سِراج غير متاح حاليًا." });
  return db;
}

function view(row: HistoryRow): RexConversation {
  return { id: row.id, title: row.title, userNamed: Boolean(row.userNamed), updatedAt: Number(row.updatedAt),
    revision: Number(row.revision), entries: json(row.entries) };
}

async function find(db: Pool, userId: number, id: string) {
  const [rows] = await db.execute<HistoryRow[]>(`SELECT ${fields}, entries, checkpoint, deleted, lease FROM rex_conversations WHERE userId=? AND id=?`, keys(userId, id));
  return rows[0];
}

export async function syncRexHistory(userId: number, known: { id: string; revision: number }[]) {
  const db = await database();
  const [index] = await db.execute<HistoryRow[]>(`SELECT ${fields} FROM rex_conversations WHERE userId=? AND deleted=0 AND revision>0 ORDER BY updatedAt DESC,id DESC LIMIT 30`, [userId]);
  const revisions = new Map(known.map(item => [item.id, item.revision]));
  const unseen = index.filter(item => Number(item.revision) !== revisions.get(item.id)).map(item => item.id);
  const changed: RexConversation[] = [];
  // Read in small batches because a transcript can include long service guides.
  for (let i = 0; i < unseen.length; i += 5) {
    const ids = unseen.slice(i, i + 5);
    const [rows] = await db.execute<HistoryRow[]>(`SELECT ${fields}, entries FROM rex_conversations WHERE userId=? AND deleted=0 AND id IN (${ids.map(() => "?").join(",")})`, [userId, ...ids]);
    changed.push(...rows.map(view));
  }
  return { ids: index.map(item => item.id), changed };
}

function checkpoint(session: RexSession) {
  const { draft, fields, speech: _speech, ...state } = session;
  const { attachments: _attachments, ...draftState } = draft ?? {};
  return { ...state, fields: Array.from(fields.entries()), draft: draft ? draftState : undefined };
}

async function restore(db: Pool, row: HistoryRow, userId: number): Promise<RexSession | undefined> {
  if (!row.checkpoint) return;
  const state = json(row.checkpoint);
  if (state.userId !== userId) return;
  const attachments = new Map<string, RexAttachment>();
  if (state.draft) {
    const [files] = await db.execute<(RowDataPacket & { fieldKey: string; name: string; mimeType: string; contents: Buffer })[]>(
      "SELECT fieldKey,name,mimeType,contents FROM rex_conversation_files WHERE userId=? AND conversationId=?", keys(userId, row.id));
    for (const file of files) attachments.set(file.fieldKey, { name: file.name, mimeType: file.mimeType, bytes: file.contents });
  }
  return { ...state, fields: new Map(state.fields), speech: new Map(),
    draft: state.draft ? { ...state.draft, values: Object.assign(Object.create(null), state.draft.values), attachments } : undefined };
}

async function save(db: Pool, userId: number, item: RexConversation, token: string, session: RexSession, previousFiles: Map<string, RexAttachment>) {
  const connection = await db.getConnection();
  const attachments = session.draft?.attachments ?? new Map<string, RexAttachment>();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute<ResultSetHeader>(
      "UPDATE rex_conversations SET title=?, entries=?, checkpoint=?, sessionId=?, revision=?, updatedAt=? WHERE userId=? AND id=? AND deleted=0 AND lease=?",
      [item.title, JSON.stringify(item.entries), JSON.stringify(checkpoint(session)), session.id, item.revision, item.updatedAt, ...keys(userId, item.id), token]);
    if (result.affectedRows !== 1) throw busy();
    for (const key of Array.from(previousFiles.keys())) {
      if (!attachments.has(key)) await connection.execute("DELETE FROM rex_conversation_files WHERE userId=? AND conversationId=? AND fieldKey=?", [...keys(userId, item.id), key]);
    }
    for (const [key, file] of Array.from(attachments.entries())) {
      if (previousFiles.get(key) === file) continue;
      await connection.execute(
        "INSERT INTO rex_conversation_files (userId, conversationId, fieldKey, name, mimeType, contents) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name), mimeType=VALUES(mimeType), contents=VALUES(contents)",
        [...keys(userId, item.id), key, file.name, file.mimeType, file.bytes]);
    }
    await connection.commit();
    return new Map(attachments);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function userEntry(input: Input, previous?: RexTurn): RexHistoryEntry {
  const choice = input.choice ? previous?.choices?.find(item => item.id === input.choice)?.label : undefined;
  const label = input.text ?? (input.attachment ? input.attachment.name
    : input.confirmation ? "تأكيد التنفيذ" : input.location ? "حددت الموقع على الخريطة"
    : input.cancel ? "إلغاء المسودة" : input.edit || input.back ? "تعديل إجابة" : choice ?? input.label ?? "اختيار");
  return { role: "user", text: redact(label) };
}

export async function runSyncedRexTurn(ctx: Context, input: Input): Promise<RexSyncedTurn> {
  if (!input.conversationId) return runRexTurn(ctx, input);
  const db = await database();
  const userId = ctx.user.id;
  const id = input.conversationId;
  const token = randomUUID();
  await db.execute("INSERT IGNORE INTO rex_conversations (userId,id,title,entries) VALUES (?,?,?,?)", [...keys(userId, id), defaultTitle, "[]"]);
  const [lock] = await db.execute<ResultSetHeader>(
    "UPDATE rex_conversations SET lease=?,leaseUntil=? WHERE userId=? AND id=? AND deleted=0 AND (lease IS NULL OR leaseUntil < ?)",
    [token, Date.now() + 180_000, ...keys(userId, id), Date.now()]);
  if (!lock.affectedRows) {
    if ((await find(db, userId, id))?.deleted) throw missing();
    throw busy();
  }
  try {
    const row = (await find(db, userId, id))!;
    const original = view(row);
    const stored = await restore(db, row, userId);
    const previousTurn = stored?.last;
    if (previousTurn && (input.messageId !== previousTurn.messageId || input.sessionId !== previousTurn.sessionId)) {
      return { ...previousTurn, conversation: original, superseded: true };
    }
    let files = new Map(stored?.draft?.attachments);
    let revision = original.revision;
    const author = userEntry(input, previousTurn);
    const firstTopic = original.entries.find(entry => entry.turn?.topic && !entry.turn.topic.startsWith("التعرّف على"))?.turn?.topic;
    const makeConversation = (turn: RexTurn): RexConversation => ({
      ...original, revision: ++revision, updatedAt: Date.now(),
      title: original.userNamed ? original.title
        : cleanTitle(firstTopic || (turn.topic && !turn.topic.startsWith("التعرّف على") ? turn.topic : undefined)
          || (original.revision ? original.title : turn.topic ?? author.text)),
      entries: [...original.entries, author, { role: "assistant" as const, text: turn.text, turn }].slice(-100),
    });
    const runtime: RexTurnRuntime = {
      session: stored,
      recentMessages: original.entries.filter(entry => entry.role === "user").slice(-4).map(entry => entry.text.slice(0, 350)),
      beforeExecute: async (session, pending) => { files = await save(db, userId, makeConversation(pending), token, session, files); },
    };
    const reply = await runRexTurn(ctx, input, runtime);
    if (reply.messageId === previousTurn?.messageId) return { ...reply, conversation: original };
    const conversation = makeConversation(reply);
    await save(db, userId, conversation, token, runtime.session!, files);
    return { ...reply, conversation };
  } finally {
    await db.execute("UPDATE rex_conversations SET lease=NULL,leaseUntil=0 WHERE userId=? AND id=? AND lease=?", [...keys(userId, id), token]);
  }
}

export async function importRexHistory(userId: number, items: LegacyConversation[]) {
  const db = await database();
  for (const item of items) {
    const entries: RexHistoryEntry[] = item.entries.map(entry => ({ ...entry, text: entry.role === "user" ? redact(entry.text) : entry.text }));
    const session = legacyRexSession(userId, item.sessionId);
    // Import display text only. A live session is eligible only when it was created
    // by this server for this account and the last turn matches.
    const live = session?.last && session.last.messageId === item.messageId ? session : undefined;
    if (live?.last && entries.at(-1)?.role === "assistant") entries[entries.length - 1] = { role: "assistant", text: live.last.text, turn: live.last };
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.execute<ResultSetHeader>(
        "INSERT IGNORE INTO rex_conversations (userId,id,title,userNamed,entries,checkpoint,sessionId,revision,updatedAt) VALUES (?,?,?,?,?,?,?,?,?)",
        [...keys(userId, item.id), cleanTitle(redact(item.title)), Boolean(item.userNamed), JSON.stringify(entries),
          live ? JSON.stringify(checkpoint(live)) : null, live?.id ?? null, 1, Math.min(item.updatedAt || Date.now(), Date.now())]);
      if (result.affectedRows && live?.draft) {
        for (const [key, file] of Array.from(live.draft.attachments.entries())) {
          await connection.execute("INSERT INTO rex_conversation_files (userId,conversationId,fieldKey,name,mimeType,contents) VALUES (?,?,?,?,?,?)",
            [...keys(userId, item.id), key, file.name, file.mimeType, file.bytes]);
        }
      }
      await connection.commit();
      if (result.affectedRows && live) forgetLegacyRexSession(userId, live.id);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
  return { ok: true as const };
}

export async function renameRexHistory(userId: number, id: string, title: string) {
  const db = await database();
  const [result] = await db.execute<ResultSetHeader>(
    "UPDATE rex_conversations SET title=?,userNamed=1,revision=revision+1 WHERE userId=? AND id=? AND deleted=0 AND (lease IS NULL OR leaseUntil<?)",
    [cleanTitle(redact(title)), ...keys(userId, id), Date.now()]);
  if (!result.affectedRows) {
    const existing = await find(db, userId, id);
    throw !existing || existing.deleted ? missing() : busy();
  }
  return view((await find(db, userId, id))!);
}

export async function deleteRexHistory(userId: number, id: string) {
  const db = await database();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute<ResultSetHeader>(
      "UPDATE rex_conversations SET deleted=1,title='',entries='[]',checkpoint=NULL,sessionId=NULL,revision=revision+1 WHERE userId=? AND id=? AND deleted=0 AND (lease IS NULL OR leaseUntil<?)",
      [...keys(userId, id), Date.now()]);
    if (!result.affectedRows) {
      const [rows] = await connection.execute<HistoryRow[]>("SELECT deleted FROM rex_conversations WHERE userId=? AND id=?", keys(userId, id));
      if (rows[0] && !rows[0].deleted) throw busy();
    }
    await connection.execute("DELETE FROM rex_conversation_files WHERE userId=? AND conversationId=?", keys(userId, id));
    await connection.commit();
    return { ok: true as const };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function archivedRexSpeech(userId: number, sessionId: string, messageId: string) {
  const db = await getDbPool();
  if (!db) return;
  const [rows] = await db.execute<HistoryRow[]>("SELECT entries FROM rex_conversations WHERE userId=? AND sessionId=? AND deleted=0", [userId, sessionId]);
  return rows.flatMap(row => json(row.entries)).find(entry => entry.turn?.messageId === messageId && entry.turn.sessionId === sessionId)?.turn?.text;
}
