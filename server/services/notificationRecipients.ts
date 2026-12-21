import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, exists, isNull, not, or } from "drizzle-orm";
import { mawasimRequests, mawasimSeasons } from "../../drizzle/mawasim";
import { mosqueRequests, mosques, programs, projectMosques, projects, users } from "../../drizzle/schema";
import { projectAccess } from "../../shared/projectPermissions";
import type { BeneficiaryAudience, BeneficiaryRequestSummary } from "../../shared/notificationRecipients";
import type { getDb } from "../db";

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Actor = { id: number; role: string };

function recipientMawasimSeasonScope(actor: Actor, permissions: readonly string[]) {
  return permissions.includes("mawasim.view_assigned") && !permissions.includes("mawasim.view")
    ? eq(mawasimSeasons.managerId, actor.id) : undefined;
}

function mawasimApplicantCondition() {
  return or(eq(mawasimRequests.applicantId, users.id), and(isNull(mawasimRequests.applicantId), or(
    eq(mawasimRequests.submittedBy, users.id), eq(mosques.registeredBy, users.id),
  )));
}

export function listRecipientMawasimSeasons(db: Database, actor: Actor, permissions: readonly string[]) {
  return db.select({ id: mawasimSeasons.id, title: mawasimSeasons.title, hijriYear: mawasimSeasons.hijriYear })
    .from(mawasimSeasons).where(recipientMawasimSeasonScope(actor, permissions))
    .orderBy(desc(mawasimSeasons.hijriYear), desc(mawasimSeasons.id));
}

export async function listRecipientRequestSummaries(
  db: Database, audience: BeneficiaryAudience | undefined, actor: Actor, permissions: readonly string[],
) {
  const summaries = new Map<number, BeneficiaryRequestSummary[]>();
  if (audience?.type === "mawasim") {
    const rows = await db.select({ userId: users.id, id: mawasimRequests.id, mosqueName: mawasimRequests.mosqueName, title: mawasimSeasons.title })
      .from(mawasimRequests)
      .innerJoin(mawasimSeasons, eq(mawasimRequests.seasonId, mawasimSeasons.id))
      .leftJoin(mosques, eq(mawasimRequests.mosqueId, mosques.id))
      .innerJoin(users, mawasimApplicantCondition())
      .where(and(eq(mawasimSeasons.id, audience.seasonId), recipientMawasimSeasonScope(actor, permissions),
        eq(users.role, "service_requester"), isNull(users.deletedAt)))
      .orderBy(desc(mawasimRequests.id));
    for (const row of rows) {
      const requests = summaries.get(row.userId) ?? [];
      requests.push({ id: row.id, number: `#${row.id}`, name: row.title, mosqueName: row.mosqueName });
      summaries.set(row.userId, requests);
    }
  }
  if (audience?.type === "program") {
    const rows = await db.select({ userId: users.id, id: mosqueRequests.id, number: mosqueRequests.requestNumber,
      name: mosqueRequests.descriptiveName, program: programs.name, mosqueName: mosques.name })
      .from(mosqueRequests)
      .innerJoin(programs, eq(mosqueRequests.programType, programs.id))
      .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
      .innerJoin(users, eq(mosqueRequests.userId, users.id))
      .where(and(eq(programs.id, audience.programId), eq(programs.isActive, true),
        eq(users.role, "service_requester"), isNull(users.deletedAt)))
      .orderBy(desc(mosqueRequests.id));
    for (const row of rows) {
      const requests = summaries.get(row.userId) ?? [];
      requests.push({ id: row.id, number: row.number, name: row.name?.trim() || row.program, mosqueName: row.mosqueName });
      summaries.set(row.userId, requests);
    }
  }
  return summaries;
}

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
      return exists(db.select({ id: mawasimRequests.id }).from(mawasimRequests)
        .innerJoin(mawasimSeasons, eq(mawasimRequests.seasonId, mawasimSeasons.id))
        .leftJoin(mosques, eq(mawasimRequests.mosqueId, mosques.id))
        .where(and(eq(mawasimSeasons.id, audience.seasonId), recipientMawasimSeasonScope(actor, permissions), mawasimApplicantCondition())));
    case "tamam_only": {
      // Older requests can be linked to the submitter or the registered mosque owner.
      const hasMawasimRequest = exists(db.select({ id: mawasimRequests.id })
        .from(mawasimRequests)
        .leftJoin(mosques, eq(mawasimRequests.mosqueId, mosques.id))
        .where(mawasimApplicantCondition()));
      return not(hasMawasimRequest);
    }
    case "program":
      return exists(db.select({ id: mosqueRequests.id })
        .from(mosqueRequests)
        .innerJoin(programs, eq(mosqueRequests.programType, programs.id))
        .where(and(eq(mosqueRequests.userId, users.id), eq(programs.id, audience.programId), eq(programs.isActive, true))));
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
