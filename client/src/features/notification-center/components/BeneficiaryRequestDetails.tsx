import { Building2, FileText } from "lucide-react";
import type { BeneficiaryRequestSummary } from "@shared/notificationRecipients";

function RequestLine({ request }: { request: BeneficiaryRequestSummary }) {
  return (
    <div className="grid min-w-0 gap-1 text-xs font-normal text-muted-foreground xl:grid-cols-2">
      <span className="flex min-w-0 items-center gap-1.5"><FileText className="size-3.5 shrink-0 text-teal-700 dark:text-teal-300" aria-hidden="true" /><span className="break-words">{request.name} · <bdi>{request.number}</bdi></span></span>
      {request.mosqueName && <span className="flex min-w-0 items-center gap-1.5"><Building2 className="size-3.5 shrink-0 text-teal-700 dark:text-teal-300" aria-hidden="true" /><span className="break-words">{request.mosqueName}</span></span>}
    </div>
  );
}

export function BeneficiaryRequestDetails({ requests }: { requests?: BeneficiaryRequestSummary[] }) {
  if (!requests?.length) return null;
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-teal-600/15 bg-teal-500/5 px-2.5 py-2" onClick={event => event.stopPropagation()}>
      <RequestLine request={requests[0]} />
      {requests.length > 1 && <details>
        <summary className="cursor-pointer text-xs font-semibold text-teal-700 dark:text-teal-300">الطلبات الأخرى ({requests.length - 1})</summary>
        <div className="mt-2 space-y-2">{requests.slice(1).map(request => <RequestLine key={request.id} request={request} />)}</div>
      </details>}
    </div>
  );
}
