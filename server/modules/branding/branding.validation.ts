import { z } from "zod";
import {
  brandColorsSchema,
  brandExtendedConfigSchema,
  brandThemeUpdateSchema,
  hexColorSchema,
} from "../../../shared/brandIdentity";

export const brandingColorsInputSchema = brandColorsSchema;
export const brandingExtendedInputSchema = brandExtendedConfigSchema;
export const brandingThemeUpdateInputSchema = brandThemeUpdateSchema;
export const brandingColorValueSchema = hexColorSchema;

export const brandingResetSchema = z.object({
  confirm: z.literal(true).default(true),
});

export type BrandingThemeUpdateInput = z.infer<typeof brandingThemeUpdateInputSchema>;
