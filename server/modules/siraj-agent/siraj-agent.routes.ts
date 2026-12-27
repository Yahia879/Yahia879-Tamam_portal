import express from "express";
import { protectedProcedure, router } from "../../_core/trpc";
import { requesterSpeech, requesterTranscription } from "./audio/audio-service";
import { deleteRexHistory, listRexHistoryPage, syncRexHistory } from "./history/history.repository";
import { importRexHistory, renameRexHistory, runSyncedRexTurn } from "./history/history-service";
import { rexVoiceAvailable } from "./providers/gemini";
import { requireRexRequester, streamSpeech, transcribeRecording } from "./siraj-agent.controller";
import { historyInput, historyPageInput, importHistoryInput, renameHistoryInput, rexConversationId, speechInput, transcriptionInput, turnInput } from "./siraj-agent.validation";

const requester = protectedProcedure.use(({ ctx, next }) => {
  requireRexRequester(ctx.user);
  ctx.res.setHeader("Cache-Control", "no-store");
  return next({ ctx });
});

export const rexRouter = router({
  config: requester.query(() => ({ voice: rexVoiceAvailable(), audioStream: 2 as const, guideVersion: 1 as const, dialogueVersion: 1 as const, historySync: 1 as const })),
  turn: requester.input(turnInput).mutation(({ ctx, input }) => runSyncedRexTurn(ctx, input)),
  history: requester.input(historyInput).mutation(({ ctx, input }) => syncRexHistory(ctx.user.id, input)),
  historyPage: requester.input(historyPageInput).mutation(({ ctx, input }) => listRexHistoryPage(ctx.user.id, input)),
  importHistory: requester.input(importHistoryInput).mutation(({ ctx, input }) => importRexHistory(ctx.user.id, input)),
  renameHistory: requester.input(renameHistoryInput).mutation(({ ctx, input }) => renameRexHistory(ctx.user.id, input.id, input.title)),
  deleteHistory: requester.input(rexConversationId).mutation(({ ctx, input }) => deleteRexHistory(ctx.user.id, input)),
  transcribe: requester.input(transcriptionInput).mutation(({ ctx, input }) => requesterTranscription(ctx.user.id, input)),
  speech: requester.input(speechInput).mutation(({ ctx, input }) => requesterSpeech(ctx.user.id, input)),
});

export const rexAudioRouter = express.Router();
rexAudioRouter.post("/rex/speech", streamSpeech);
rexAudioRouter.post("/rex/transcription", express.raw({ type: "audio/*", limit: 2_100_000 }), transcribeRecording);
