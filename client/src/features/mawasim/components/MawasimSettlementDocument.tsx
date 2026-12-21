import { ArrowRight, Printer } from "lucide-react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../../server/routers";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export type MawasimSettlementDraft = inferRouterOutputs<AppRouter>["mawasim"]["settlementDraft"];

type DocumentDetails = {
  title: string;
  customProjectName: string;
  requiredWorksDesc: string;
  dateMiladi: string;
  beneficiaryName: string;
  beneficiaryBank: string;
  bankAccountName: string;
  beneficiaryIban: string;
};

const formatNumber = new Intl.NumberFormat("ar-SA", { maximumFractionDigits: 2 });

export function MawasimSettlementDocument({ draft, form, onBack }: {
  draft: MawasimSettlementDraft;
  form: DocumentDetails;
  onBack: () => void;
}) {
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6 print:max-w-none print:p-0" dir="rtl">
      <div className="flex flex-wrap justify-between gap-2 print:hidden">
        <Button type="button" variant="outline" onClick={onBack}><ArrowRight className="size-4" /> الرجوع إلى نموذج الصرف</Button>
        <Button type="button" onClick={() => window.print()}><Printer className="size-4" /> طباعة / حفظ PDF</Button>
      </div>
      <article className="space-y-5 rounded-xl border bg-background p-5 sm:p-7 print:border-0 print:bg-white print:p-0 print:text-black">
        <header className="space-y-1 border-b pb-4">
          <p className="text-sm font-semibold">مسودة أمر صرف غير معتمدة</p>
          <h1 className="text-xl font-bold">{form.title}</h1>
          <p>{draft.mainProjectName} / {form.customProjectName}</p>
          <time dateTime={form.dateMiladi}><bdi>{form.dateMiladi}</bdi></time>
        </header>
        <p className="whitespace-pre-wrap break-words">{form.requiredWorksDesc}</p>
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 print:grid-cols-2">
          <div><dt className="font-semibold">المستفيد</dt><dd>{form.beneficiaryName}</dd></div>
          <div><dt className="font-semibold">البنك</dt><dd>{form.beneficiaryBank}</dd></div>
          <div><dt className="font-semibold">اسم الحساب البنكي</dt><dd>{form.bankAccountName}</dd></div>
          <div><dt className="font-semibold">رقم الآيبان</dt><dd><bdi>{form.beneficiaryIban}</bdi></dd></div>
        </dl>
        <Table>
          <TableHeader><TableRow><TableHead>الخدمة</TableHead><TableHead>الكمية</TableHead><TableHead>سعر الوحدة</TableHead><TableHead>المبلغ</TableHead></TableRow></TableHeader>
          <TableBody>{draft.items.map(item => <TableRow key={item.id}>
            <TableCell>{item.itemName}</TableCell><TableCell>{formatNumber.format(item.quantity)} {item.unit}</TableCell>
            <TableCell>{formatNumber.format(item.unitPrice)} ريال</TableCell><TableCell>{formatNumber.format(item.totalPrice)} ريال</TableCell>
          </TableRow>)}</TableBody>
        </Table>
        <p className="border-t pt-4 font-bold">إجمالي الدفعة <bdi>{formatNumber.format(draft.amount)}</bdi> ريال</p>
      </article>
    </main>
  );
}
