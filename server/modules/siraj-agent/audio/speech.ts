import { z } from "zod";
import { formatAgentBrand } from "../siraj-agent.contract";
import { generate, modelName } from "../providers/gemini";
import { canRetryWithoutStreaming, canUseSpeechCompatibilityApi, invalidProviderResponse, providerRequest, speechStreamFailure } from "../providers/gemini-transport";

const audioResponse = z.object({
  steps: z.array(z.object({
    type: z.string(),
    content: z.array(z.object({ type: z.string(), data: z.string().optional(), sample_rate: z.number().int().optional() })).optional(),
  })),
});

export function pcmToWav(pcm: Buffer, sampleRate = 24_000) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const speechModel = () => modelName(process.env.REX_GEMINI_TTS_MODEL, "gemini-3.8-flash-lite-tts");
const speechText = formatAgentBrand;
const style = "Read verbatim with clear Saudi Arabian Arabic (ar-SA) pronunciation, using natural Saudi Gulf intonation for this turn. Keep the Fenrir timbre. Pronounce عِمار as ʿImār, with a short i after the initial Arabic ʿayn.";
const voice = "Fenrir";
const sampleRate = 24_000;
const maxAudioBytes = 6_000_000;

function speechInput(model: string, text: string, stream = false) {
  return {
    model, store: false, ...(stream ? { stream: true } : {}),
    input: [{ type: "user_input", content: [{ type: "text", text: speechText(text), annotations: [{ type: "speech_metadata", style }] }] }],
    response_format: stream ? { type: "audio", mime_type: "audio/l16", sample_rate: sampleRate } : { type: "audio", mime_type: "audio/wav" },
    generation_config: { speech_config: [{ voice }] },
  };
}

export async function synthesizeRexSpeech(text: string, signal?: AbortSignal, deadline = Date.now() + 43_000) {
  const model = speechModel();
  let data: string | undefined;
  let declaredRate = 24_000;
  try {
    const payload = audioResponse.safeParse(await providerRequest("speech", model, "interactions", speechInput(model, text), deadline, { signal }));
    const part = payload.data?.steps.filter(step => step.type === "model_output")
      .flatMap(step => step.content ?? []).find(item => item.type === "audio" && item.data);
    data = part?.data;
    declaredRate = part?.sample_rate ?? declaredRate;
  } catch (error) {
    if (!canUseSpeechCompatibilityApi(error)) throw error;
  }
  if (!data && deadline - Date.now() > 500) {
    const parts = await generate("speech", model, {
      contents: [{ role: "user", parts: [{ text: speechText(text), speechMetadata: { style } }] }],
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
    }, deadline, signal);
    const audio = parts.find(part => part.inlineData?.data)?.inlineData;
    data = audio?.data;
    declaredRate = Number(audio?.mimeType?.match(/rate=(\d+)/i)?.[1] ?? declaredRate);
  }
  const pcm = data ? Buffer.from(data, "base64") : null;
  if (!pcm?.length || pcm.length > maxAudioBytes) {
    throw invalidProviderResponse("speech", model);
  }
  const wav = pcm.toString("ascii", 0, 4) === "RIFF" ? pcm : pcmToWav(pcm, declaredRate >= 8000 && declaredRate <= 96_000 ? declaredRate : sampleRate);
  return { audio: wav.toString("base64"), mimeType: "audio/wav" as const };
}

export type RexAudioOutput = (audio: string, replace?: true) => void;

export async function streamRexSpeech(text: string, output: RexAudioOutput, signal: AbortSignal) {
  const model = speechModel();
  const startedAt = Date.now();
  const deadline = startedAt + 43_000;
  const stream = new AbortController();
  const sessionSignal = AbortSignal.any([signal, stream.signal]);
  let emitted = false;
  let stall: ReturnType<typeof setTimeout>;
  const refreshStall = () => {
    clearTimeout(stall);
    // Gemini can send progress events while it prepares the next audio delta.
    // The whole interaction still has its own deadline.
    stall = setTimeout(() => stream.abort(new DOMException("Gemini audio stream stalled", "TimeoutError")), 10_000);
  };
  refreshStall();
  try {
    const pcm = await providerRequest("speech", model, "interactions", speechInput(model, text, true), deadline, {
      signal: sessionSignal, streaming: true,
      read: async response => {
        if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
          await response.body?.cancel();
          throw invalidProviderResponse("speech", model);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const decoded: Buffer[] = [];
        let queue = Buffer.alloc(0);
        let bytes = 0;
        let pending = "";
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            refreshStall();
            pending += decoder.decode(value, { stream: true });
            if (pending.length > 9_000_000) break;
            let boundary: number;
            while ((boundary = pending.indexOf("\n")) !== -1) {
              const line = pending.slice(0, boundary).trim();
              pending = pending.slice(boundary + 1);
              if (!line.startsWith("data:")) continue;
              try {
                const event = JSON.parse(line.slice(5));
                if (event.event_type === "interaction.completed" && event.interaction?.status === "completed" && bytes > 0 && bytes % 2 === 0) {
                  if (queue.length) { emitted = true; output(pcmToWav(queue).toString("base64")); }
                  return Buffer.concat(decoded, bytes);
                }
                if (event.event_type === "error" || event.event_type === "interaction.failed") throw speechStreamFailure(model, event.error);
                if (event.delta?.type !== "audio" || typeof event.delta.data !== "string") continue;
                const chunk = Buffer.from(event.delta.data, "base64");
                bytes += chunk.length;
                if (!chunk.length || bytes > maxAudioBytes) throw invalidProviderResponse("speech", model);
                decoded.push(chunk);
                queue = Buffer.concat([queue, chunk]);
                const available = queue.length - (queue.length % 2);
                const length = emitted ? 96_000 : 72_000;
                if (available >= length) {
                  emitted = true;
                  output(pcmToWav(queue.subarray(0, available)).toString("base64"));
                  queue = queue.subarray(available);
                }
              } catch (error) {
                if (!(error instanceof SyntaxError)) throw error;
                throw invalidProviderResponse("speech", model);
              }
            }
          }
          throw invalidProviderResponse("speech", model);
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
      },
    });
    return { audio: pcmToWav(pcm).toString("base64"), mimeType: "audio/wav" as const };
  } catch (error) {
    signal.throwIfAborted();
    if (!stream.signal.aborted && !canRetryWithoutStreaming(error)) throw error;
    console.warn("[rex] Retrying speech without streaming", { model, partialAudioSent: emitted, stalled: stream.signal.aborted });
    const recoveryDeadline = emitted ? Math.max(deadline, Math.min(startedAt + 58_000, Date.now() + 18_000)) : deadline;
    const complete = await synthesizeRexSpeech(text, signal, recoveryDeadline);
    if (emitted) output(complete.audio, true);
    return complete;
  } finally {
    clearTimeout(stall!);
  }
}
