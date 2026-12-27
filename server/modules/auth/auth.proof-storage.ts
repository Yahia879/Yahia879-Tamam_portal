import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { proofExtensions } from "./auth.validation";

export const proofRoute = "/auth/registration-proofs";
export const privateProofDirectory = () =>
  path.resolve(process.cwd(), "private-uploads", "registration-proofs");

export async function saveRegistrationProof(proof: {
  contents: Buffer;
  extension: (typeof proofExtensions)[number];
}) {
  const filename = `${randomUUID()}.${proof.extension}`;
  const directory = privateProofDirectory();
  const filepath = path.join(directory, filename);
  const remove = async () => {
    try {
      await unlink(filepath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        console.error("تعذر حذف مرفق تسجيل غير مكتمل");
    }
  };
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await writeFile(filepath, proof.contents, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") await remove();
    throw error;
  }
  return { url: `/api${proofRoute}/${filename}`, remove };
}
