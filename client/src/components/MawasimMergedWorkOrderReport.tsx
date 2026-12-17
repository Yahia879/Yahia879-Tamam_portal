import type { SeasonalWorkOrder } from "@shared/mawasim";
import {
  MawasimClassicReportBanner, MawasimClassicReportFrame,
  MawasimClassicReportHeader, MawasimClassicReportMetadata, type MawasimReportBranding,
} from "./MawasimClassicReportFrame";
import { getWorkOrderSheets, MawasimWorkOrderMosqueInfo, type WorkOrderSheetRequest } from "./MawasimWorkOrderSheet";

const mergeDateFormat = new Intl.DateTimeFormat("ar-SA-u-ca-gregory", {
  timeZone: "Asia/Riyadh", day: "numeric", month: "long", year: "numeric",
});
const quantityFormat = new Intl.NumberFormat("ar-SA", { maximumFractionDigits: 2 });

export function MawasimMergedWorkOrderReport({ request, orders, mergedAt, branding }: {
  request: WorkOrderSheetRequest;
  orders: SeasonalWorkOrder[];
  mergedAt: Date;
  branding?: MawasimReportBranding;
}) {
  return (
    <MawasimClassicReportFrame>
      <MawasimClassicReportHeader branding={branding}>
        <MawasimClassicReportMetadata rows={[
          ["تاريخ الدمج", <time dateTime={mergedAt.toISOString()}>{mergeDateFormat.format(mergedAt)}</time>],
          ["رقم الطلب", <bdi dir="ltr">#{request.id}</bdi>],
        ]} />
      </MawasimClassicReportHeader>
      <MawasimClassicReportBanner title="تقرير أوامر العمل المدمج" />
      <MawasimWorkOrderMosqueInfo request={request} />
      <section className="mawasim-classic-section">
        <h2 className="mawasim-classic-section-title mawasim-classic-section-title-green">الخدمات والكميات المعتمدة</h2>
        <table className="mawasim-classic-table">
          <thead>
            <tr>{["أمر العمل", "الخدمة", "الكمية المعتمدة"].map(label => <th key={label} scope="col">{label}</th>)}</tr>
          </thead>
          <tbody>
            {orders.flatMap(order => getWorkOrderSheets(request, order).map(sheet => (
              <tr key={sheet.key}>
                <td><bdi dir="ltr">{order.orderNumber}</bdi></td>
                <th scope="row">{sheet.label}</th>
                <td>{quantityFormat.format(sheet.quantity)} {sheet.unit}</td>
              </tr>
            )))}
          </tbody>
        </table>
      </section>
    </MawasimClassicReportFrame>
  );
}
