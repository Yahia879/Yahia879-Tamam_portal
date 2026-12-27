import type { Request, Response } from "express";
import { sdk } from "../../_core/sdk";
import { checkPermission } from "../../permissions";
import { privateProofDirectory, proofRoute } from "./auth.proof-storage";
import {
  findRegistrationProof,
  isAccountRoleEnabled,
  requireAuthDb,
} from "./auth.repository";

export async function getRegistrationProof(
  req: Request<{ filename: string }>,
  res: Response
) {
  const { filename } = req.params;
  if (
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(pdf|jpg|png|webp)$/.test(
      filename
    )
  ) {
    return res.sendStatus(404);
  }
  const user = await sdk.authenticateRequest(req).catch(() => null);
  if (!user) return res.sendStatus(401);
  try {
    const db = await requireAuthDb();
    if (!(await isAccountRoleEnabled(db, user.id, user.role)))
      return res.sendStatus(403);
    const owner = await findRegistrationProof(
      db,
      `/api${proofRoute}/${filename}`
    );
    if (!owner) return res.sendStatus(404);
    if (
      user.id !== owner.id &&
      (user.role === "service_requester" ||
        !(await checkPermission(user.id, "requester_accounts.view_details")))
    )
      return res.sendStatus(404);

    return res.sendFile(
      filename,
      {
        root: privateProofDirectory(),
        headers: {
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
      error => {
        if (error && !res.headersSent) res.sendStatus(404);
      }
    );
  } catch {
    return res.sendStatus(500);
  }
}
