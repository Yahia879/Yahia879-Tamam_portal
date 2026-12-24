import type { ReactNode } from "react";
import { seasonalServices, type SeasonalClosureItem, type SeasonalExtraServiceItem, type SeasonalQuantities, type SeasonalWorkOrder } from "@shared/mawasim";
import {
  MawasimClassicFieldTable, MawasimClassicReportBanner, MawasimClassicReportFrame,
  MawasimClassicReportHeader, MawasimClassicReportMetadata, type MawasimReportBranding,
} from "./MawasimClassicReportFrame";

export type WorkOrderSheetRequest = {
  id: number;
  mosqueName: string;
  snapshot: { city: string; district: string; address: string };
  imamName?: string | null;
  imamPhone?: string | null;
  contact: { name: string; phone: string };
  requested: SeasonalQuantities;
  approved?: SeasonalQuantities | null;
  extraServices?: Pick<SeasonalExtraServiceItem, "id" | "title" | "unit" | "quantity">[] | null;
};

export type WorkOrderSheetOrder = Pick<SeasonalWorkOrder, "id" | "orderNumber" | "services" | "extraServiceIds" | "closure" | "status" | "scheduledFor">;

export function getWorkOrderSheets(request: WorkOrderSheetRequest, order: WorkOrderSheetOrder) {
  const standard = order.services.map(service => ({
    key: `service-${service}`,
    label: seasonalServices[service].label,
    unit: seasonalServices[service].unit,
    quantity: order.closure?.items.find(item => item.service === service)?.approvedQuantity ??
      (request.approved?.[service] ?? request.requested[service] ?? 0) / seasonalServices[service].scale,
  }));
  const extras = (order.extraServiceIds ?? []).flatMap(extraId => {
    const extra = request.extraServices?.find(item => item.id === extraId);
    const closed = order.closure?.items.find(item => item.extraServiceId === extraId);
    if (closed) return [{ key: `extra-${extraId}`, label: closed.label, unit: closed.unit, quantity: closed.approvedQuantity }];
    return extra ? [{ key: `extra-${extraId}`, label: extra.title, unit: extra.unit, quantity: extra.quantity }] : [];
  });
  return [...standard, ...extras].map(service => ({
    ...service, key: `${request.id}-${order.id}-${service.key}`, request, orderNumber: order.orderNumber,
    scheduledFor: order.status === "awaiting_schedule" ? "بانتظار الجدولة" : order.scheduledFor ?? "—",
  }));
}

export type MawasimWorkOrderPaper = ReturnType<typeof getWorkOrderSheets>[number];

const executionDate = new Intl.DateTimeFormat("ar-SA-u-ca-gregory", {
  weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});
const sheetNumber = new Intl.NumberFormat("ar-SA", { maximumFractionDigits: 2 });
const labelStyle = { margin: "0 0 3px", fontSize: 12, fontWeight: 700, color: "#4c655d" };

export function MawasimWorkOrderMosqueInfo({ request, title = "معلومات المسجد" }: {
  request: Pick<WorkOrderSheetRequest, "mosqueName" | "snapshot" | "imamName" | "imamPhone" | "contact">;
  title?: string;
}) {
  const addressParts = [request.snapshot.city, request.snapshot.district, request.snapshot.address];
  const address = Array.from(new Set(addressParts.map(part => part?.trim()).filter(Boolean))).join("، ") || "الموقع غير مسجل";
  const imamName = request.imamName?.trim() || request.contact?.name || "غير مسجل";
  const imamPhone = request.imamPhone?.trim() || request.contact?.phone || "—";

  return (
    <MawasimClassicFieldTable title={title} rows={[
      ["اسم المسجد", request.mosqueName],
      ["الموقع / العنوان", address],
      ["اسم الإمام", imamName],
      ["رقم الجوال", <bdi dir="ltr">{imamPhone}</bdi>],
    ]} />
  );
}

function MawasimPrintSheet({ request, title, orderNumber, date, dateTitle, branding, children }: {
  request: WorkOrderSheetRequest;
  title: string;
  orderNumber: string;
  date: string;
  dateTitle: string;
  branding?: MawasimReportBranding;
  children: ReactNode;
}) {
  const parsedDate = new Date(`${date}T00:00:00Z`);
  const dateLabel = Number.isNaN(parsedDate.valueOf()) ? date || "غير محدد" : executionDate.format(parsedDate);
  return (
    <MawasimClassicReportFrame>
      <MawasimClassicReportHeader branding={branding}>
        <MawasimClassicReportMetadata rows={[
          [dateTitle, <time dateTime={date}>{dateLabel}</time>],
          ["رقم أمر العمل", <bdi dir="ltr">{orderNumber}</bdi>],
        ]} />
      </MawasimClassicReportHeader>
      <MawasimClassicReportBanner title={title} />
      <MawasimWorkOrderMosqueInfo request={request} />
      {children}
    </MawasimClassicReportFrame>
  );
}

export function MawasimWorkOrderSheet({ sheet, branding }: { sheet: MawasimWorkOrderPaper; branding?: MawasimReportBranding }) {
  const quantity = sheet.quantity > 0 ? `${sheetNumber.format(sheet.quantity)} ${sheet.unit}` : null;
  const rows: Array<[string, ReactNode]> = [["الخدمة", sheet.label]];
  if (quantity) rows.push(["الكمية", quantity]);
  return (
    <MawasimPrintSheet request={sheet.request} title={`أمر عمل ${sheet.label}`} orderNumber={sheet.orderNumber} date={sheet.scheduledFor} dateTitle="تاريخ التنفيذ" branding={branding}>
      <MawasimClassicFieldTable title="الخدمة المطلوبة" rows={rows} />
    </MawasimPrintSheet>
  );
}

function closureItemFields(item: SeasonalClosureItem) {
  return [
    ["الكمية المعتمدة", `${sheetNumber.format(item.approvedQuantity)} ${item.unit}`],
    ["الكمية المنفّذة", `${sheetNumber.format(item.actualQuantity)} ${item.unit}`],
    ["سعر الوحدة", `${sheetNumber.format(item.unitPriceSar)} ريال`],
    ["المبلغ الفعلي", `${sheetNumber.format(item.actualAmountSar)} ريال`],
  ];
}

function ClosureItemStatus({ item }: { item: SeasonalClosureItem }) {
  const excess = Math.round((item.actualQuantity - item.approvedQuantity) * 100) / 100;
  return (
    <>
      {!item.delivered && <span style={{ color: "#825020", fontSize: 12 }}>لم يُنفّذ</span>}
      {excess > 0 && <span style={{ color: "#825020", fontSize: 12 }}>تجاوز {sheetNumber.format(excess)} {item.unit}</span>}
    </>
  );
}

export function MawasimClosureSheet({ request, orderNumber, closure, branding }: {
  request: WorkOrderSheetRequest;
  orderNumber: string;
  closure: NonNullable<SeasonalWorkOrder["closure"]>;
  branding?: MawasimReportBranding;
}) {
  const orderedItems = closure.items.map(item => ({ item, fields: closureItemFields(item) }));
  const totalLabel = "إجمالي المبلغ الفعلي المستحق للصرف";
  const totalAmount = `${sheetNumber.format(closure.totalAmountSar)} ريال`;
  const disbursement = closure.disbursementOrderNumber && (
    <p style={{ ...labelStyle, margin: "4px 0 0" }}>أمر الصرف <bdi dir="ltr">{closure.disbursementOrderNumber}</bdi></p>
  );
  const overrunWarning = closure.hasQuantityOverrun && closure.overrunSummary && (
    <div style={{ background: "#fff6df", color: "#694417", borderRadius: 8, padding: "10px 14px", fontSize: 13, margin: "0 0 12px", breakInside: "avoid" }}>
      <strong>تنبيه تجاوز الكمية المعتمدة</strong>
      <p style={{ margin: "3px 0 0" }}>{closure.overrunSummary}</p>
    </div>
  );
  return (
    <MawasimPrintSheet request={request} title="تقرير الإغلاق الفعلي" orderNumber={orderNumber} date={closure.closedAt} dateTitle="تاريخ الإغلاق" branding={branding}>
      <section>
        <h2 className="mawasim-classic-section-title mawasim-classic-section-title-green">الخدمات والكميات المنفّذة</h2>
        <table className="mb-3 block w-full border border-gray-200 text-xs sm:table sm:text-sm print:table">
          <thead className="hidden border-b border-gray-200 bg-emerald-50 sm:table-header-group print:table-header-group">
            <tr>
              <th scope="col" className="p-2 text-right">الخدمة</th>
              {orderedItems[0]?.fields.map(([label]) => <th key={label} scope="col" className="p-2 text-center">{label}</th>)}
            </tr>
          </thead>
          <tbody className="block sm:table-row-group print:table-row-group">
            {orderedItems.map(({ item, fields }) => (
              <tr key={item.id} className="grid break-inside-avoid grid-cols-2 border-b border-gray-200 sm:table-row print:table-row">
                <th scope="row" className="col-span-2 p-2 text-right">
                  <div className="flex flex-wrap items-baseline gap-x-2">{item.label}<ClosureItemStatus item={item} /></div>
                </th>
                {fields.map(([label, value]) => (
                  <td key={label} className="p-2 font-semibold tabular-nums sm:text-center print:text-center">
                    <span className="block text-xs text-gray-600 sm:hidden print:hidden">{label}</span>
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot className="block bg-emerald-50/70 font-bold text-[#1a5f4a] sm:table-footer-group print:table-footer-group">
            <tr className="flex items-start justify-between sm:table-row print:table-row">
              <th scope="row" colSpan={4} className="p-2.5 text-right">{totalLabel}{disbursement}</th>
              <td className="p-2.5 text-center tabular-nums">{totalAmount}</td>
            </tr>
          </tfoot>
        </table>
        {overrunWarning}
      </section>
    </MawasimPrintSheet>
  );
}
