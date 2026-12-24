import {
  MawasimClassicReportBanner,
  MawasimClassicReportFrame,
  MawasimClassicReportHeader,
  MawasimClassicReportMetadata,
  type MawasimReportBranding,
} from "./MawasimClassicReportFrame";
import {
  getWorkOrderSheets,
  MawasimWorkOrderMosqueInfo,
  type WorkOrderSheetOrder,
  type WorkOrderSheetRequest,
} from "./MawasimWorkOrderSheet";

const mergeDateFormat = new Intl.DateTimeFormat("ar-SA-u-ca-gregory", {
  timeZone: "Asia/Riyadh",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const quantityFormat = new Intl.NumberFormat("ar-SA", {
  maximumFractionDigits: 2,
});

type ReportRequest = {
  request: WorkOrderSheetRequest;
  orders: readonly WorkOrderSheetOrder[];
};

export function MawasimMergedWorkOrderReport(
  props: (ReportRequest | { requests: readonly ReportRequest[] }) & {
    mergedAt: Date;
    branding?: MawasimReportBranding;
  }
) {
  const { mergedAt, branding } = props;
  const requests = "requests" in props ? props.requests : [props];
  const multiple = requests.length > 1;
  return (
    <MawasimClassicReportFrame>
      <MawasimClassicReportHeader branding={branding}>
        <MawasimClassicReportMetadata
          rows={[
            [
              "تاريخ الدمج",
              <time dateTime={mergedAt.toISOString()}>
                {mergeDateFormat.format(mergedAt)}
              </time>,
            ],
            [
              multiple ? "عدد الطلبات" : "رقم الطلب",
              multiple ? (
                quantityFormat.format(requests.length)
              ) : (
                <bdi dir="ltr">#{requests[0]?.request.id}</bdi>
              ),
            ],
          ]}
        />
      </MawasimClassicReportHeader>
      <MawasimClassicReportBanner title="تقرير أوامر العمل المدمج" />
      {requests.map(({ request, orders }) => (
        <div key={request.id} className="mawasim-classic-section">
          <MawasimWorkOrderMosqueInfo
            request={request}
            title={
              multiple ? `معلومات المسجد · الطلب #${request.id}` : undefined
            }
          />
          <section className="mawasim-classic-section">
            <h2 className="mawasim-classic-section-title mawasim-classic-section-title-green">
              الخدمات والكميات المعتمدة
            </h2>
            <table className="mawasim-classic-table">
              <thead>
                <tr>
                  {["أمر العمل", "الخدمة", "الكمية المعتمدة"].map(label => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {orders.flatMap(order =>
                  getWorkOrderSheets(request, order).map(sheet => (
                    <tr key={sheet.key}>
                      <td>
                        <bdi dir="ltr">{order.orderNumber}</bdi>
                      </td>
                      <th scope="row">{sheet.label}</th>
                      <td>
                        {quantityFormat.format(sheet.quantity)} {sheet.unit}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </div>
      ))}
    </MawasimClassicReportFrame>
  );
}
