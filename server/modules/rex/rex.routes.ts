import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../../_core/trpc";
import { rexVoiceAvailable, synthesizeRexSpeech, transcribeRexAudio } from "./rex.provider";
import { limitRex, replyForSpeech, runRexTurn } from "./rex.service";
import { cachedRexSpeech } from "./rex.speech-cache";
import { transcriptionInput, turnInput } from "./rex.validation";

const requester = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "service_requester" || ctx.user.status !== "active" || ctx.user.deletedAt) {
    throw new TRPCError({ code: "FORBIDDEN", message: "الوكيل سِراج متاح لحسابات المستفيدين النشطة." });
  }
  ctx.res.setHeader("Cache-Control", "no-store");
  return next({ ctx });
});

export const rexRouter = router({
  config: requester.query(() => ({ voice: rexVoiceAvailable(), formVersion: 1 as const, mosqueFormVersion: 1 as const, guideVersion: 1 as const, dialogueVersion: 1 as const })),
  turn: requester.input(turnInput).mutation(({ ctx, input }) => runRexTurn(ctx, input)),
  transcribe: requester.input(transcriptionInput).mutation(({ ctx, input }) => {
    limitRex(ctx.user.id, "transcription");
    return transcribeRexAudio(input.mimeType, input.audio);
  }),
  speech: requester.input(z.object({ sessionId: z.uuid(), messageId: z.uuid() }).strict()).mutation(({ ctx, input }) => {
    const userId = ctx.user.id;
    const text = replyForSpeech(userId, input.sessionId, input.messageId);
    return cachedRexSpeech(`${userId}/${input.sessionId}/${input.messageId}`, () => {
      limitRex(userId, "speech");
      return synthesizeRexSpeech(text);
    });
  }),
});
