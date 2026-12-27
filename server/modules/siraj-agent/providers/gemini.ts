import { z } from "zod";
import { invalidProviderResponse, providerRequest, type ProviderOperation } from "./gemini-transport";

export const modelName = (name: string | undefined, fallback: string) => name && /^[a-z0-9.-]+$/i.test(name) ? name : fallback;
const partSchema = z.object({
  text: z.string().optional(),
  thought: z.boolean().optional(),
  inlineData: z.object({ mimeType: z.string().optional(), data: z.string() }).optional(),
});
const responseSchema = z.object({
  candidates: z.array(z.object({ content: z.object({ parts: z.array(partSchema) }).optional() })).optional(),
});
export const rexVoiceAvailable = () => Boolean(process.env.REX_GEMINI_API_KEY?.trim());

export const chatModel = () => modelName(process.env.REX_GEMINI_CHAT_MODEL, "gemini-3.5-flash-lite");

export async function generate(operation: ProviderOperation, model: string, body: object, deadline: number, signal?: AbortSignal) {
  const payload = responseSchema.safeParse(await providerRequest(operation, model, `models/${model}:generateContent`, body, deadline, { signal }));
  const parts = payload.data?.candidates?.[0]?.content?.parts;
  if (!parts) throw invalidProviderResponse(operation, model);
  return parts.filter(part => !part.thought);
}
