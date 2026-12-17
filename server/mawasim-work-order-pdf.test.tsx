import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { SeasonalWorkOrder } from "../shared/mawasim";
import { getWorkOrderSheets, MawasimWorkOrderSheet } from "../client/src/components/MawasimWorkOrderSheet";

const result = vi.hoisted(() => ({ filename: "", pdf: "", capture: vi.fn() }));
vi.mock("html2canvas", () => ({ default: result.capture }));
vi.mock("jspdf", async importOriginal => {
  const actual = await importOriginal<typeof import("jspdf")>();
  return { jsPDF: function (options: ConstructorParameters<typeof actual.jsPDF>[0]) {
    const pdf = new actual.jsPDF(options);
    pdf.save = ((filename: string) => { result.filename = filename; result.pdf = pdf.output(); }) as typeof pdf.save;
    return pdf;
  } };
});

it("renders one operational sheet per service even for older combined orders", () => {
  vi.stubGlobal("React", React);
  const request = {
    id: 12, mosqueName: "مسجد النور", snapshot: { city: "أبها", district: "حي الربيع", address: "شارع الملك فيصل" },
    imamName: "الإمام خالد", imamPhone: "0540000000", contact: { name: "مقدم الطلب", phone: "0550000000" },
    requested: { water: 20, carpet: 12_550 }, approved: { water: 12, carpet: 12_550 },
  };
  const order: SeasonalWorkOrder = { id: "wo_ab", orderNumber: "WO-12-01", status: "scheduled", services: ["carpet", "water"],
    extraServiceIds: [], scheduledFor: "2026-12-21", timeSlot: "morning_early", createdAt: "2026-12-19" };
  const sheets = getWorkOrderSheets(request, order);
  expect(sheets.map(sheet => sheet.quantity)).toEqual([125.5, 12]);
  const first = renderToStaticMarkup(<MawasimWorkOrderSheet sheet={sheets[0]} />);
  expect(first).toContain("أمر عمل غسيل الفرش");
  expect(first).toContain("شارع الملك فيصل");
  expect(first).toContain("الإمام خالد");
  expect(first).toContain("0540000000");
  expect(first).not.toContain("سقيا الماء");
  expect(first).not.toContain("مقدم الطلب");
});

it("writes a single PDF with one page per selected order sheet", async () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC";
  result.capture.mockResolvedValue({ width: 1, height: 1, toDataURL: () => png });
  const { downloadMawasimWorkOrders } = await import("../client/src/lib/mawasimWorkOrderPdf");
  await downloadMawasimWorkOrders([{}, {}, {}] as HTMLElement[], "2026-12-21");
  expect(result.capture).toHaveBeenCalledTimes(3);
  expect(result.filename).toBe("mawasim-work-orders-2026-12-21.pdf");
  expect(result.pdf.match(/\/Type \/Page\b/g)).toHaveLength(3);
});
