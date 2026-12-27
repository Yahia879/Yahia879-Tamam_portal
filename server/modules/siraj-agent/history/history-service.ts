import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { TrpcContext } from "../../../_core/context";
import { sirajName, type RexConversation, type RexHistoryEntry, type RexSyncedTurn, type RexTurn } from "../siraj-agent.contract";
import { hasPrivateAccountData } from "../conversation/dialogue";
import { forgetLegacyRexSession, legacyRexSession, runRexTurn, type RexTurnRuntime } from "../siraj-agent.service";
import type { importHistoryInput, turnInput } from "../siraj-agent.validation";
import {
  acquireConversation, historyDatabase, insertImportedConversation, loadConversation, releaseConversation,
  renameStoredHistory, saveConversation,
} from "./history.repository";

type Input = z.infer<typeof turnInput>;
type Context = TrpcContext & { user: NonNullable<TrpcContext["user"]> };

const defaultTitle = `محادثة مع ${sirajName}`;
const redact = (text: string) => hasPrivateAccountData(text) ? "تم إخفاء هذه الرسالة من السجل لحماية بيانات الحساب." : text;
const cleanTitle = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, 64) || defaultTitle;

function userEntry(input: Input, previous?: RexTurn): RexHistoryEntry {
  const choice = input.choice ? previous?.choices?.find(item => item.id === input.choice)?.label : undefined;
  const label = input.text ?? (input.attachment ? input.attachment.name
    : input.confirmation ? "تأكيد التنفيذ" : input.location ? "حددت الموقع على الخريطة"
    : input.cancel ? "إلغاء المسودة" : input.edit || input.back ? "تعديل إجابة" : choice ?? input.label ?? "اختيار");
  return { role: "user", text: redact(label) };
}

export async function runSyncedRexTurn(ctx: Context, input: Input): Promise<RexSyncedTurn> {
  if (!input.conversationId) return runRexTurn(ctx, input);
  const db = await historyDatabase();
  const userId = ctx.user.id;
  const id = input.conversationId;
  const token = randomUUID();
  await acquireConversation(db, userId, id, token, defaultTitle);
  try {
    const { original, stored } = await loadConversation(db, userId, id);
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
      beforeExecute: async (session, pending) => { files = await saveConversation(db, userId, makeConversation(pending), token, session, files); },
    };
    const reply = await runRexTurn(ctx, input, runtime);
    if (reply.messageId === previousTurn?.messageId) return { ...reply, conversation: original };
    const conversation = makeConversation(reply);
    await saveConversation(db, userId, conversation, token, runtime.session!, files);
    return { ...reply, conversation };
  } finally {
    await releaseConversation(db, userId, id, token);
  }
}

export async function importRexHistory(userId: number, items: z.infer<typeof importHistoryInput>) {
  const db = await historyDatabase();
  for (const item of items) {
    const entries: RexHistoryEntry[] = item.entries.map(entry => ({ ...entry, text: entry.role === "user" ? redact(entry.text) : entry.text }));
    const session = legacyRexSession(userId, item.sessionId);
    // Import display text only. A live session is eligible only when it was created
    // by this server for this account and the last turn matches.
    const live = session?.last && session.last.messageId === item.messageId ? session : undefined;
    if (live?.last && entries.at(-1)?.role === "assistant") entries[entries.length - 1] = { role: "assistant", text: live.last.text, turn: live.last };
    const inserted = await insertImportedConversation(db, userId, { ...item, title: cleanTitle(redact(item.title)), entries }, live);
    if (inserted && live) forgetLegacyRexSession(userId, live.id);
  }
  return { ok: true as const };
}

export async function renameRexHistory(userId: number, id: string, title: string) {
  return renameStoredHistory(await historyDatabase(), userId, id, cleanTitle(redact(title)));
}
