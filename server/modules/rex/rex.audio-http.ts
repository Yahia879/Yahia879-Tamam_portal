import express, { type Request, type Response } from "express";
import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { z } from "zod";
import { createContext } from "../../_core/context";
import { transcribeRexAudio } from "./rex.provider";
import { requesterSpeech, requireRexRequester, speechInput } from "./rex.routes";
import { limitRex } from "./rex.service";
import { transcriptionInput } from "./rex.validation";

export const rexAudioRouter = express.Router();
const speechDelivery = speechInput.extend({ playback: z.enum(["continuous", "buffered"]).optional() });

async function handleAudio(req: Request, res: Response, work: (userId: number, signal: AbortSignal) => Promise<void>) {
  const controller = new AbortController();
  const disconnect = () => { if (!res.writableEnded) controller.abort(); };
  res.on("close", disconnect);
  res.set("Cache-Control", "no-store");
  try {
    const { user } = await createContext({ req, res });
    const account = requireRexRequester(user);
    controller.signal.throwIfAborted();
    await work(account.id, controller.signal);
  } catch (error) {
    if (controller.signal.aborted || res.destroyed) return;
    const failure = error instanceof TRPCError ? error
      : new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذّر إكمال العملية الصوتية. حاول مرة أخرى." });
    if (res.headersSent) res.end(JSON.stringify({ error: failure.message }) + "\n");
    else res.status(getHTTPStatusCodeFromError(failure)).json({ error: failure.message });
  } finally {
    res.off("close", disconnect);
  }
}

rexAudioRouter.post("/rex/speech", (req, res) => {
  void handleAudio(req, res, async (userId, signal) => {
    const input = speechDelivery.safeParse(req.body);
    if (!input.success) throw new TRPCError({ code: "BAD_REQUEST", message: "تعذّر تحديد الرسالة المطلوب تشغيلها." });
    res.set({ "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no", "Cache-Control": "no-store, no-transform" });
    let frames = 0;
    let incompleteLegacyStream = false;
    const output = (audio: string, replace?: true) => {
      if (signal.aborted || res.destroyed) return;
      if (replace && frames && input.data.playback !== "continuous") {
        incompleteLegacyStream = true;
        return;
      }
      const restart = replace && frames > 0;
      frames++;
      res.write(JSON.stringify(restart ? { audio, replace: true } : { audio }) + "\n");
    };
    const result = await requesterSpeech(userId, input.data, { output: input.data.playback === "buffered" ? undefined : output, signal });
    if (!frames) output(result.audio);
    if (!signal.aborted) res.end(incompleteLegacyStream
      ? JSON.stringify({ error: "انقطع بث الرد الصوتي. أعد تشغيله لسماع التسجيل الكامل." }) + "\n"
      : '{"done":true}\n');
  });
});

rexAudioRouter.post("/rex/transcription", express.raw({ type: "audio/*", limit: 2_100_000 }), (req, res) => {
  void handleAudio(req, res, async (userId, signal) => {
    const mimeType = req.headers["content-type"]?.split(";")[0];
    const input = transcriptionInput.safeParse({
      mimeType, audio: Buffer.isBuffer(req.body) ? req.body.toString("base64") : undefined,
    });
    if (!input.success) throw new TRPCError({ code: "BAD_REQUEST", message: "تعذّر قراءة صيغة التسجيل أو حجمه." });
    limitRex(userId, "transcription");
    const transcript = await transcribeRexAudio(input.data.mimeType, input.data.audio, signal);
    if (!signal.aborted) res.json(transcript);
  });
});
