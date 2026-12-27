import { TRPCError } from "@trpc/server";
import { validRecording } from "../siraj-agent.validation";
import { chatModel, generate } from "../providers/gemini";

export async function transcribeRexAudio(mimeType: string, audio: string, signal?: AbortSignal) {
  if (!validRecording(mimeType, Buffer.from(audio, "base64"))) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "تعذّر قراءة صيغة التسجيل." });
  }
  const parts = await generate("transcription", chatModel(), {
    systemInstruction: { parts: [{ text: "فرّغ كلام المستفيد كما نُطق بلهجته. حافظ على أسماء المساجد والأماكن والوحدات، واكتب الأعداد المنطوقة بالأرقام. أرجع كلامه فقط دون إجابة أو تخمين. تجاهل الأصوات غير الواضحة في الخلفية. أرجع نصًا فارغًا إذا لم تسمع كلامًا واضحًا." }] },
    contents: [{ role: "user", parts: [{ inlineData: { mimeType: mimeType === "audio/mp4" ? "audio/m4a" : mimeType, data: audio } }] }],
    generationConfig: { maxOutputTokens: 650 },
  }, Date.now() + 24_000, signal);
  const text = parts.map(part => part.text ?? "").join("").trim().slice(0, 900);
  if (!text) throw new TRPCError({ code: "BAD_REQUEST", message: "لم أسمع كلامًا واضحًا. جرّب التسجيل مرة أخرى." });
  return { text };
}
