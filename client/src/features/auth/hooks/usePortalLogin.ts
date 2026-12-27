import { useLocation } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { clearSidebarExpandedGroup } from "@/lib/sidebarState";
import { isDashboardViewerUser } from "@/lib/dashboardViewer";
import { resolvePostLoginRedirect } from "@/lib/routePermissions";

export function usePortalLogin(onSuspended: () => void) {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();

  return trpc.auth.login.useMutation({
    onSuccess: async ({ user }) => {
      clearSidebarExpandedGroup();
      const search = window.location.search;
      await utils.auth.me.invalidate(undefined, { refetchType: "none" });
      let account;
      try {
        account = await utils.auth.me.fetch();
      } catch {
        toast.error("تعذر تحميل الجلسة. يرجى المحاولة مرة أخرى.");
        return;
      }
      if (!account || account.id !== user.id) {
        toast.error("تعذر بدء الجلسة. يرجى المحاولة مرة أخرى.");
        return;
      }
      if (account.role === "quick_response")
        localStorage.setItem("quick-response-lang", "en");
      const fallback = isDashboardViewerUser(account)
        ? "/information-dashboard"
        : account.role === "service_requester"
          ? "/requester"
          : "/dashboard";
      navigate(resolvePostLoginRedirect(search, account, fallback), {
        replace: true,
      });
      toast.success("تم تسجيل الدخول بنجاح");
    },
    onError: error => {
      if (error.message.includes("ROLE_SUSPENDED")) onSuspended();
      else toast.error(error.message || "فشل تسجيل الدخول");
    },
  });
}
