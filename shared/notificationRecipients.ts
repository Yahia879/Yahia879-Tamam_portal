import { z } from "zod";

export const beneficiaryAudienceSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("tamam_only") }),
  z.object({ type: z.literal("mawasim"), seasonId: z.number().int().positive() }),
  z.object({ type: z.literal("program"), programId: z.string().trim().min(1).max(50) }),
  z.object({ type: z.literal("project"), projectId: z.number().int().positive() }),
]);

export type BeneficiaryAudience = z.infer<typeof beneficiaryAudienceSchema>;

export type BeneficiaryRequestSummary = { id: number; number: string; name: string; mosqueName: string | null };

export function directNotificationAccess(permissions: readonly string[]) {
  const useLegacyWildcard = permissions.includes("*") && !permissions.some(p => p.startsWith("notification_center."));
  const canSendTo = (group: "beneficiary" | "staff") => {
    const permission = `notification_center.direct_send_${group}`;
    return !permissions.includes(`!${permission}`) && (permissions.includes(permission) || useLegacyWildcard);
  };
  return { canSendBeneficiary: canSendTo("beneficiary"), canSendStaff: canSendTo("staff") };
}
