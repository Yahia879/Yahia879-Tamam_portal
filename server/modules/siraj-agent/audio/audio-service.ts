import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import { archivedRexSpeech } from "../history/history.repository";
import { limitRex, replyForSpeech } from "../siraj-agent.service";
import type { speechInput, transcriptionInput } from "../siraj-agent.validation";
import { streamRexSpeech, synthesizeRexSpeech, type RexAudioOutput } from "./speech";
import { cachedRexSpeech } from "./speech-cache";
import { transcribeRexAudio } from "./transcription";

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

export function requesterTranscription(userId: number, input: z.infer<typeof transcriptionInput>, signal?: AbortSignal) {
  limitRex(userId, "transcription");
  return transcribeRexAudio(input.mimeType, input.audio, signal);
}
