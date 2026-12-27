import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../../_core/trpc";
import { rexVoiceAvailable, streamRexSpeech, synthesizeRexSpeech, transcribeRexAudio, type RexAudioOutput } from "./rex.provider";
import type { TrpcContext } from "../../_core/context";
import { limitRex, replyForSpeech } from "./rex.service";
import { cachedRexSpeech } from "./rex.speech-cache";
import { archivedRexSpeech, deleteRexHistory, importRexHistory, renameRexHistory, runSyncedRexTurn, syncRexHistory } from "./rex.history";
import { rexConversationId, transcriptionInput, turnInput } from "./rex.validation";

export function requireRexRequester(user: TrpcContext["user"]) {
  if (!user) throw new TRPCError({ code: "UNAUTHORIZED", message: "سجّل الدخول للمتابعة مع الوكيل سِراج." });
  if (user.role !== "service_requester" || user.status !== "active" || user.deletedAt) {
    throw new TRPCError({ code: "FORBIDDEN", message: "الوكيل سِراج متاح لحسابات المستفيدين النشطة." });
  }
  return user;
}

export const speechInput = z.object({ sessionId: z.uuid(), messageId: z.uuid() }).strict();

export async function requesterSpeech(userId: number, input: z.infer<typeof speechInput>, delivery?: { signal: AbortSignal; output?: RexAudioOutput }) {
  let text: string;
  try {
    text = replyForSpeech(userId, input.sessionId, input.messageId);
  } catch (error) {
    if (!(error instanceof TRPCError && error.code === "NOT_FOUND")) throw error;
    const saved = await archivedRexSpeech(userId, input.sessionId, input.messageId);
    if (!saved) throw error;
    text = saved;
  }
  return cachedRexSpeech(`${userId}/${input.sessionId}/${input.messageId}`, (signal, emit) => {
    limitRex(userId, "speech");
    return delivery?.output ? streamRexSpeech(text, emit, signal) : synthesizeRexSpeech(text, signal);
  }, delivery);
}

const requester = protectedProcedure.use(({ ctx, next }) => {
  requireRexRequester(ctx.user);
  ctx.res.setHeader("Cache-Control", "no-store");
  return next({ ctx });
});

export const rexRouter = router({
  config: requester.query(() => ({ voice: rexVoiceAvailable(), audioStream: 2 as const, guideVersion: 1 as const, dialogueVersion: 1 as const, historySync: 1 as const })),
  turn: requester.input(turnInput).mutation(({ ctx, input }) => runSyncedRexTurn(ctx, input)),
  history: requester.input(z.array(z.object({ id: rexConversationId, revision: z.int().nonnegative() })).max(30))
    .mutation(({ ctx, input }) => syncRexHistory(ctx.user.id, input)),
  importHistory: requester.input(z.array(z.object({
    id: rexConversationId, title: z.string().max(64), updatedAt: z.number().nonnegative(), userNamed: z.boolean().optional(),
    sessionId: z.uuid().optional(), messageId: z.uuid().optional(),
    entries: z.array(z.object({ text: z.string().max(40_000), role: z.enum(["user", "assistant"]) })).min(1).max(100),
  })).max(3)).mutation(({ ctx, input }) => importRexHistory(ctx.user.id, input)),
  renameHistory: requester.input(z.object({ id: rexConversationId, title: z.string().trim().min(1).max(64) }))
    .mutation(({ ctx, input }) => renameRexHistory(ctx.user.id, input.id, input.title)),
  deleteHistory: requester.input(rexConversationId).mutation(({ ctx, input }) => deleteRexHistory(ctx.user.id, input)),
  transcribe: requester.input(transcriptionInput).mutation(({ ctx, input }) => {
    limitRex(ctx.user.id, "transcription");
    return transcribeRexAudio(input.mimeType, input.audio);
  }),
  speech: requester.input(speechInput).mutation(({ ctx, input }) => requesterSpeech(ctx.user.id, input)),
});
