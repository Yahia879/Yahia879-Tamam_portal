import { Router } from "express";
import {
  handleGetBrandTheme,
  handleResetBrandTheme,
  handleUpdateBrandTheme,
} from "./branding.controller";

export const brandingRouter = Router();

brandingRouter.get("/branding/theme", handleGetBrandTheme);
brandingRouter.put("/branding/theme", handleUpdateBrandTheme);
brandingRouter.post("/branding/reset", handleResetBrandTheme);
