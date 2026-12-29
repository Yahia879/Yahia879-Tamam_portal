import type { TrpcContext } from "../../../_core/context";
import type { RexApis } from "../siraj-agent.repository";

export async function imamRestriction(api: RexApis, user: NonNullable<TrpcContext["user"]>) {
  if (user.requesterType !== "imam") return false;
  const [latest, exception] = await Promise.all([
    api.requests.getMyRequests({ limit: 1, page: 1 }),
    api.requests.getLatestException(),
  ]);
  const request = latest.requests[0];
  return Boolean(request && !["completed", "rejected"].includes(request.status)
    && !(exception?.status === "approved" && +new Date(exception.createdAt) > +new Date(request.createdAt)));
}
