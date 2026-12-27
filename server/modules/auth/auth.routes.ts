import { Router } from "express";
import { getRegistrationProof } from "./auth.controller";
import { proofRoute } from "./auth.proof-storage";

export const authFilesRouter = Router();
authFilesRouter.get(proofRoute + "/:filename", getRegistrationProof);
