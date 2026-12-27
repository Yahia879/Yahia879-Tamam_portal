import { randomUUID } from "node:crypto";
import { storagePut } from "../../../storage";
import type { RexAttachment, RexDraft } from "../siraj-agent.contract";
import { attachmentLimit, type attachmentInput } from "../siraj-agent.validation";
import type { z } from "zod";

const types = {
  pdf: { mime: "application/pdf", verify: (data: Buffer) => data.toString("ascii", 0, 5) === "%PDF-" },
  jpg: { mime: "image/jpeg", verify: (data: Buffer) => data[0] === 255 && data[1] === 216 && data[2] === 255 },
  png: { mime: "image/png", verify: (data: Buffer) => data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) },
  webp: { mime: "image/webp", verify: (data: Buffer) => data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP" },
};

export const rexAttachmentInfo = { accept: ".pdf,.jpg,.jpeg,.png,.webp", maxBytes: attachmentLimit };

export function validateAttachment(input: z.infer<typeof attachmentInput>): RexAttachment | undefined {
  const name = input.name.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim();
  const extension = name.split(".").at(-1)?.toLowerCase().replace(/^jpeg$/, "jpg");
  if (!extension || !Object.hasOwn(types, extension)) return;
  const type = types[extension as keyof typeof types];
  const bytes = Buffer.from(input.data, "base64");
  if (bytes.length < 8 || bytes.length > attachmentLimit || !type.verify(bytes)) return;
  return { name, mimeType: type.mime, bytes };
}

export async function storeAttachment(draft: RexDraft, key: string) {
  const file = draft.attachments.get(key);
  if (!file) return null;
  const extension = file.name.split(".").at(-1)!.toLowerCase();
  const { url } = await storagePut(`rex-attachments/${randomUUID()}.${extension}`, file.bytes, file.mimeType);
  return { url, name: file.name, type: file.mimeType, size: file.bytes.length };
}
