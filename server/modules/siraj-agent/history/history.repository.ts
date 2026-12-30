import { TRPCError } from "@trpc/server";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getDbPool } from "../../../db";
import { formatAgentBrand, type RexAttachment, type RexConversation, type RexHistoryEntry, type RexTurn } from "../siraj-agent.contract";
import type { RexSession } from "../siraj-agent.service";
import { hideMawasimStock, isMawasimDraft, mawasimQuantityPrompt } from "../conversation/mawasim-privacy";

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
const fields = "id, title, userNamed, updatedAt, revision";
const busy = () => new TRPCError({ code: "CONFLICT", message: "تُعالج هذه المحادثة الآن. حاول بعد لحظة." });
const missing = () => new TRPCError({ code: "NOT_FOUND", message: "المحادثة غير موجودة في سجلك." });
const json = <T>(data: string | T): T => typeof data === "string" ? JSON.parse(data) as T : data;
const keys = (userId: number, id: string) => [userId, id];

export async function historyDatabase() {
  const db = await getDbPool();
  if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "سجل عِمار غير متاح حاليًا." });
  return db;
}

const displayText = (text: string) => hideMawasimStock(formatAgentBrand(text));

function brandedTurn(turn: RexTurn): RexTurn {
  return { ...turn, text: displayText(turn.text),
    promptText: turn.promptText && displayText(turn.promptText), topic: turn.topic && formatAgentBrand(turn.topic) };
}

function view(row: HistoryRow): RexConversation {
  return { id: row.id, title: row.userNamed ? row.title : formatAgentBrand(row.title),
    userNamed: Boolean(row.userNamed), updatedAt: Number(row.updatedAt), revision: Number(row.revision),
    entries: json(row.entries).map(entry => entry.role === "assistant"
      ? { ...entry, text: displayText(entry.text), turn: entry.turn && brandedTurn(entry.turn) } : entry) };
}

async function find(db: Pool, userId: number, id: string) {
  const [rows] = await db.execute<HistoryRow[]>(`SELECT ${fields}, entries, checkpoint, deleted, lease FROM rex_conversations WHERE userId=? AND id=?`, keys(userId, id));
  return rows[0];
}

export async function syncRexHistory(userId: number, known: { id: string; revision: number }[]) {
  const db = await historyDatabase();
  const [rows] = await db.execute<HistoryRow[]>(`SELECT ${fields} FROM rex_conversations WHERE userId=? AND deleted=0 AND revision>0 ORDER BY updatedAt DESC,id DESC LIMIT 31`, [userId]);
  const hasMore = rows.length > 30;
  const index = rows.slice(0, 30);
  const revisions = new Map(known.map(item => [item.id, item.revision]));
  const unseen = index.filter(item => Number(item.revision) !== revisions.get(item.id)).map(item => item.id);
  const changed: RexConversation[] = [];
  // Read in small batches because a transcript can include long service guides.
  for (let i = 0; i < unseen.length; i += 5) {
    const ids = unseen.slice(i, i + 5);
    const [batch] = await db.execute<HistoryRow[]>(`SELECT ${fields}, entries FROM rex_conversations WHERE userId=? AND deleted=0 AND id IN (${ids.map(() => "?").join(",")})`, [userId, ...ids]);
    changed.push(...batch.map(view));
  }
  return { ids: index.map(item => item.id), changed, hasMore };
}

export async function listRexHistoryPage(userId: number, input: { beforeUpdatedAt: number; beforeId: string; limit: number }) {
  const db = await historyDatabase();
  const safeLimit = Math.min(50, Math.max(1, Math.trunc(input.limit)));
  const [rows] = await db.execute<HistoryRow[]>(
    `SELECT ${fields} FROM rex_conversations WHERE userId=? AND deleted=0 AND revision>0 AND (updatedAt < ? OR (updatedAt = ? AND id < ?)) ORDER BY updatedAt DESC,id DESC LIMIT ${safeLimit + 1}`,
    [userId, input.beforeUpdatedAt, input.beforeUpdatedAt, input.beforeId]);
  const hasMore = rows.length > safeLimit;
  const pageIds = rows.slice(0, safeLimit).map(item => item.id);
  const items: RexConversation[] = [];
  for (let i = 0; i < pageIds.length; i += 5) {
    const ids = pageIds.slice(i, i + 5);
    const [batch] = await db.execute<HistoryRow[]>(
      `SELECT ${fields}, entries FROM rex_conversations WHERE userId=? AND deleted=0 AND id IN (${ids.map(() => "?").join(",")})`,
      [userId, ...ids]);
    items.push(...batch.map(view));
  }
  items.sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id));
  return { items, hasMore };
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
  const safeField = (field: NonNullable<RexSession["field"]>) => ({
    ...field, question: field.question && displayText(field.question),
    ...(isMawasimDraft(state.draft) && /^(?:quantity\.|extra\.\d+\.quantity$)/.test(field.key)
      ? { numberPrompt: mawasimQuantityPrompt } : {}),
  });
  return { ...state, last: state.last && brandedTurn(state.last),
    field: state.field && safeField(state.field),
    review: state.review && { ...state.review, text: displayText(state.review.text) },
    fields: new Map(state.fields.map(([key, field]) => [key, safeField(field)])), speech: new Map(),
    draft: state.draft ? { ...state.draft, values: Object.assign(Object.create(null), state.draft.values), attachments } : undefined };
}

export async function saveConversation(db: Pool, userId: number, item: RexConversation, token: string, session: RexSession, previousFiles: Map<string, RexAttachment>) {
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

export async function acquireConversation(db: Pool, userId: number, id: string, token: string, defaultTitle: string) {
  await db.execute("INSERT IGNORE INTO rex_conversations (userId,id,title,entries) VALUES (?,?,?,?)", [...keys(userId, id), defaultTitle, "[]"]);
  const [lock] = await db.execute<ResultSetHeader>(
    "UPDATE rex_conversations SET lease=?,leaseUntil=? WHERE userId=? AND id=? AND deleted=0 AND (lease IS NULL OR leaseUntil < ?)",
    [token, Date.now() + 180_000, ...keys(userId, id), Date.now()]);
  if (!lock.affectedRows) {
    if ((await find(db, userId, id))?.deleted) throw missing();
    throw busy();
  }
}

export async function releaseConversation(db: Pool, userId: number, id: string, token: string) {
  await db.execute("UPDATE rex_conversations SET lease=NULL,leaseUntil=0 WHERE userId=? AND id=? AND lease=?", [...keys(userId, id), token]);
}

export async function loadConversation(db: Pool, userId: number, id: string) {
  const row = (await find(db, userId, id))!;
  return { original: view(row), stored: await restore(db, row, userId) };
}

export async function insertImportedConversation(db: Pool, userId: number, item: Pick<RexConversation, "id" | "title" | "userNamed" | "updatedAt" | "entries">, live?: RexSession) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute<ResultSetHeader>(
      "INSERT IGNORE INTO rex_conversations (userId,id,title,userNamed,entries,checkpoint,sessionId,revision,updatedAt) VALUES (?,?,?,?,?,?,?,?,?)",
      [...keys(userId, item.id), item.title, Boolean(item.userNamed), JSON.stringify(item.entries),
        live ? JSON.stringify(checkpoint(live)) : null, live?.id ?? null, 1, Math.min(item.updatedAt || Date.now(), Date.now())]);
    if (result.affectedRows && live?.draft) {
      for (const [key, file] of Array.from(live.draft.attachments.entries())) {
        await connection.execute("INSERT INTO rex_conversation_files (userId,conversationId,fieldKey,name,mimeType,contents) VALUES (?,?,?,?,?,?)",
          [...keys(userId, item.id), key, file.name, file.mimeType, file.bytes]);
      }
    }
    await connection.commit();
    return Boolean(result.affectedRows);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function renameStoredHistory(db: Pool, userId: number, id: string, title: string) {
  const [result] = await db.execute<ResultSetHeader>(
    "UPDATE rex_conversations SET title=?,userNamed=1,revision=revision+1 WHERE userId=? AND id=? AND deleted=0 AND (lease IS NULL OR leaseUntil<?)",
    [title, ...keys(userId, id), Date.now()]);
  if (!result.affectedRows) {
    const existing = await find(db, userId, id);
    throw !existing || existing.deleted ? missing() : busy();
  }
  return view((await find(db, userId, id))!);
}

export async function deleteRexHistory(userId: number, id: string) {
  const db = await historyDatabase();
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
  const entry = rows.flatMap(row => json(row.entries)).find(item => item.turn?.messageId === messageId && item.turn.sessionId === sessionId);
  return entry?.turn && displayText(entry.turn.text);
}
