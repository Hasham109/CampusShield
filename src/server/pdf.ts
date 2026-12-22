import PDFDocument from "pdfkit";
import { STATUS_LABEL } from "./workflow";
import type { buildReport } from "./admin";

type Report = Awaited<ReturnType<typeof buildReport>>;

/** Report PDF contains only aggregates: no complainant data of any kind. */
export function reportPdf(r: Report): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(20).text("CampusShield - Complaint Report");
    doc.moveDown(0.3).fontSize(10).fillColor("#555").text(`Generated: ${new Date().toISOString()}`);
    doc.text(
      `Date range (by submission date): ${r.filter.from?.slice(0, 10) ?? "all time"} to ${r.filter.to?.slice(0, 10) ?? "now"}`,
    );
    doc.fillColor("black").moveDown();

    const h = (t: string) => doc.moveDown(0.6).fontSize(13).text(t, { underline: true }).fontSize(11).moveDown(0.2);
    h("Totals");
    doc.text(`Total complaints: ${r.total}`);
    (Object.keys(r.byStatus) as (keyof typeof STATUS_LABEL)[]).forEach((s) =>
      doc.text(`${STATUS_LABEL[s]}: ${r.byStatus[s]}`),
    );
    h("By category");
    if (!r.byCategory.length) doc.text("No data");
    r.byCategory.forEach((c) => doc.text(`${c.name}: ${c.count}`));
    h("By Warden (current assignee)");
    if (!r.byWarden.length) doc.text("No data");
    r.byWarden.forEach((c) => doc.text(`${c.name}: ${c.count}`));
    h("Average resolution time");
    doc.text(
      r.avgResolutionHours === null
        ? "No resolved complaints"
        : `${r.avgResolutionHours.toFixed(1)} hours (n=${r.resolvedCount})`,
    );
    h("Feedback");
    doc.text(
      r.feedback.count
        ? `Average rating: ${r.feedback.average!.toFixed(2)} from ${r.feedback.count} response(s)`
        : "No feedback yet",
    );
    for (let i = 5; i >= 1; i--) doc.text(`${i} star: ${r.feedback.distribution[i]}`);
    h("Metric definitions");
    doc
      .fontSize(9)
      .text(
        "Warden totals group complaints by their current assignee. Average resolution time is the mean of (first resolution time - creation time) for complaints that were ever resolved; reopened complaints keep their first resolution. Feedback is one rating per resolution cycle.",
      );

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      doc
        .fontSize(8)
        .fillColor("#777")
        .text(`Page ${i + 1} of ${range.count}`, 50, doc.page.height - 40, { align: "center" });
    }
    doc.end();
  });
}
