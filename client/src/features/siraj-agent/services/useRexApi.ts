import { trpc } from "@/lib/trpc";

export function useRexApi(visible: boolean) {
  const utils = trpc.useUtils();
  const config = trpc.rex.config.useQuery(undefined, { enabled: visible, staleTime: 60_000, retry: false });
  const turn = trpc.rex.turn.useMutation();
  const transcribe = trpc.rex.transcribe.useMutation();
  const speech = trpc.rex.speech.useMutation();
  const { mutateAsync: fetchHistory } = trpc.rex.history.useMutation();
  const { mutateAsync: fetchHistoryPage } = trpc.rex.historyPage.useMutation();
  const { mutateAsync: importHistory } = trpc.rex.importHistory.useMutation();
  const { mutateAsync: renameStoredHistory } = trpc.rex.renameHistory.useMutation();
  const { mutateAsync: removeStoredHistory } = trpc.rex.deleteHistory.useMutation();
  function refreshRequesterData() {
    void Promise.all([utils.auth.me.invalidate(), utils.requests.invalidate(), utils.mosques.invalidate(),
      utils.notifications.invalidate(), utils.mawasim.invalidate(), utils.sedanaExecution.invalidate(),
      utils.sedanaInquiries.invalidate(), utils.supportTickets.invalidate()]);
  }

  return { config, turn, transcribe, speech, fetchHistory, fetchHistoryPage, importHistory, renameStoredHistory, removeStoredHistory, refreshRequesterData };
}
