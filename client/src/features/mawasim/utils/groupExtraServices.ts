import { seasonalExtraServiceCategoryLabels, type SeasonalExtraServiceItem } from "@shared/mawasim";

type ExtraService = Pick<SeasonalExtraServiceItem, "category" | "title" | "unit" | "quantity">;

export function groupExtraServices(items: readonly ExtraService[]) {
  const services = new Map<string, {
    id: string;
    category: ExtraService["category"];
    title: string;
    quantities: Map<string, number>;
  }>();

  for (const { category, title, unit, quantity } of items) {
    const id = category === "other" ? `other:${title.trim().normalize().toLowerCase()}` : category;
    const service = services.get(id) ?? {
      id,
      category,
      title: category === "other" ? title.trim() : seasonalExtraServiceCategoryLabels[category],
      quantities: new Map<string, number>(),
    };
    service.quantities.set(unit, (service.quantities.get(unit) ?? 0) + quantity);
    services.set(id, service);
  }

  return Array.from(services.values());
}
