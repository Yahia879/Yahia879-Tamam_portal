import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";

export async function downloadMawasimWorkOrders(pages: HTMLElement[], fileLabel: string) {
  if (pages.length === 0) return;
  await globalThis.document?.fonts?.ready;
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const margin = 12;
  const width = pdf.internal.pageSize.getWidth() - 2 * margin;
  const height = pdf.internal.pageSize.getHeight() - 2 * margin;

  for (let index = 0; index < pages.length; index += 1) {
    const canvas = await html2canvas(pages[index], {
      backgroundColor: "#ffffff",
      scale: 2,
      logging: false,
      useCORS: true,
      onclone: (clonedDocument, sheet) => {
        // Keep the report styles while removing application colors html2canvas cannot parse.
        clonedDocument.querySelectorAll('style:not([data-mawasim-pdf-style]), link[rel="stylesheet"]').forEach(node => node.remove());
        clonedDocument.body.replaceChildren(sheet);
        sheet.style.width = "720px";
      },
    });
    if (index > 0) pdf.addPage();
    const scale = Math.min(width / canvas.width, height / canvas.height);
    const imageWidth = canvas.width * scale;
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", margin + (width - imageWidth) / 2, margin, imageWidth, canvas.height * scale);
  }
  pdf.save(`mawasim-work-orders-${fileLabel}.pdf`);
}
