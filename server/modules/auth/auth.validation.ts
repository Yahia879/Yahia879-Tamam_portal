import { z } from "zod";

export const accountEmail = z
  .string()
  .trim()
  .max(254)
  .toLowerCase()
  .email("البريد الإلكتروني غير صالح");
const phone = z
  .string()
  .trim()
  .regex(/^05[0-9]{8}$/, "رقم الجوال يجب أن يكون بصيغة 05XXXXXXXX");
export const newPassword = z
  .string()
  .min(8, "كلمة المرور يجب أن تكون 8 أحرف على الأقل")
  .max(128, "كلمة المرور يجب ألا تتجاوز 128 حرفاً");
const loginPassword = z.string().min(1, "كلمة المرور مطلوبة").max(1024);
export const proofExtensions = ["pdf", "jpg", "png", "webp"] as const;
const maxProofBytes = 15 * 1024 * 1024;

export const registerRequesterSchema = z
  .object({
    email: accountEmail,
    password: newPassword,
    name: z.string().trim().min(2, "الاسم يجب أن يكون حرفين على الأقل").max(60),
    phone,
    nationalId: z
      .string()
      .trim()
      .regex(/^[0-9]{10}$/, "رقم الهوية يجب أن يتكون من 10 أرقام")
      .optional(),
    city: z.string().trim().max(100).optional(),
    requesterType: z.enum(["imam", "muezzin"]),
    proof: z
      .string()
      .min(1)
      .max(Math.ceil(maxProofBytes / 3) * 4, "الحد الأقصى للمرفق 15 ميجابايت"),
  })
  .strict();

export const loginSchema = z.discriminatedUnion("portal", [
  z
    .object({
      portal: z.literal("staff"),
      email: accountEmail,
      password: loginPassword,
    })
    .strict(),
  z
    .object({ portal: z.literal("requester"), phone, password: loginPassword })
    .strict(),
]);

export const resetCode = z
  .string()
  .regex(/^[0-9]{4}$/, "يجب أن يتكون الرمز من 4 أرقام");

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterRequesterInput = z.infer<typeof registerRequesterSchema>;

export function readProof(proof: string) {
  const contents = Buffer.from(proof, "base64");
  if (
    contents.length <= maxProofBytes &&
    contents.toString("base64") === proof
  ) {
    if (contents.subarray(0, 5).toString("ascii") === "%PDF-")
      return { contents, extension: "pdf" as const };
    if (contents.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])))
      return { contents, extension: "jpg" as const };
    if (
      contents
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    )
      return { contents, extension: "png" as const };
    if (
      contents.subarray(0, 4).toString("ascii") === "RIFF" &&
      contents.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
      return { contents, extension: "webp" as const };
    }
  }
  return null;
}
