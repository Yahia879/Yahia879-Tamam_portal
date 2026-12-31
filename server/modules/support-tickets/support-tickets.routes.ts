import { Router } from "express";
import { handleUploadSupportAttachment } from "./support-tickets.controller";

export const supportTicketsUploadRouter = Router();

supportTicketsUploadRouter.post(
  "/support-tickets/upload",
  handleUploadSupportAttachment
);
