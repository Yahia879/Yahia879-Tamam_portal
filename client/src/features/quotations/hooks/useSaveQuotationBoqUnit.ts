import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

export function useSaveQuotationBoqUnit() {
  const utils = trpc.useUtils();

  return trpc.projects.updateBOQItem.useMutation({
    onSuccess: async (_, { id, requestId, unit }) => {
      if (requestId === undefined || unit === undefined) return;
      const query = { requestId };
      await utils.projects.getBOQ.cancel(query);
      utils.projects.getBOQ.setData(query, current => {
        if (!current) return current;
        const updateItems = (items: typeof current.items) =>
          items.map(item => (item.id === id ? { ...item, unit } : item));
        return {
          ...current,
          allocationsLocked: current.allocationsLocked,
          items: updateItems(current.items),
          byMosque: Object.fromEntries(
            Object.entries(current.byMosque).map(([key, group]) => [
              key,
              {
                ...group,
                items: updateItems(group.items),
              },
            ])
          ),
        };
      });
      await utils.projects.getBOQ.invalidate(query);
      toast.success("تم تحديث الوحدة في جدول الكميات.");
    },
    onError: error =>
      toast.error(error.message || "تعذّر تحديث الوحدة في جدول الكميات."),
  });
}
