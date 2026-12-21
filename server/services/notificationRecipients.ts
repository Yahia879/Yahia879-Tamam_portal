import { TRPCError } from "@trpc/server";
import { and, asc, eq, exists, isNull, not, or } from "drizzle-orm";
import { mawasimRequests } from "../../drizzle/mawasim";
import { mosqueRequests, mosques, projectMosques, projects, users } from "../../drizzle/schema";
import { projectAccess } from "../../shared/projectPermissions";
import type { BeneficiaryAudience } from "../../shared/notificationRecipients";
import type { getDb } from "../db";

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Actor = { id: number; role: string };

function recipientProjectScope(actor: Actor, permissions: readonly string[]) {
  if (!projectAccess(permissions).canView) {
    throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية عرض المشاريع" });
  }
  return actor.role === "project_manager" ? eq(projects.managerId, actor.id) : undefined;
}

export function listRecipientProjects(db: Database, actor: Actor, permissions: readonly string[]) {
  return db
    .select({ id: projects.id, name: projects.name, projectNumber: projects.projectNumber })
    .from(projects)
    .where(recipientProjectScope(actor, permissions))
    .orderBy(asc(projects.name), asc(projects.id));
}

export function beneficiaryAudienceCondition(
  db: Database,
  audience: BeneficiaryAudience | undefined,
  actor: Actor,
  permissions: readonly string[],
) {
  if (!audience) return undefined;

  switch (audience.type) {
    case "mawasim":
    case "tamam_only": {
      // Older requests can be linked to the submitter or the registered mosque owner.
      const hasMawasimRequest = exists(db.select({ id: mawasimRequests.id })
        .from(mawasimRequests)
        .leftJoin(mosques, eq(mawasimRequests.mosqueId, mosques.id))
        .where(or(
          eq(mawasimRequests.applicantId, users.id),
          and(isNull(mawasimRequests.applicantId), or(
            eq(mawasimRequests.submittedBy, users.id),
            eq(mosques.registeredBy, users.id),
          )),
        )));
      return audience.type === "mawasim" ? hasMawasimRequest : not(hasMawasimRequest);
    }
    case "program":
      return exists(db.select({ id: mosqueRequests.id })
        .from(mosqueRequests)
        .where(and(eq(mosqueRequests.userId, users.id), eq(mosqueRequests.programType, audience.programId))));
    case "project":
      return exists(db.select({ id: projects.id })
        .from(projects)
        .leftJoin(mosqueRequests, eq(projects.requestId, mosqueRequests.id))
        .leftJoin(projectMosques, eq(projects.id, projectMosques.projectId))
        .leftJoin(mosques, eq(projectMosques.mosqueId, mosques.id))
        .where(and(
          recipientProjectScope(actor, permissions),
          eq(projects.id, audience.projectId),
          or(eq(mosqueRequests.userId, users.id), eq(mosques.registeredBy, users.id)),
        )));
  }
}
