import type { ReactNode } from "react";

const reportStyles = `
  .mawasim-classic-paper {
    box-sizing: border-box; position: relative; width: 100%; overflow: hidden; padding: 12px;
    background: #fff; color: #0f172a; font-family: Cairo, system-ui, sans-serif; line-height: 1.5;
    text-align: right; overflow-wrap: anywhere; print-color-adjust: exact;
    border: 3px solid #1a5f4a; border-radius: 8px; box-shadow: 0 6px 15px rgba(15, 23, 42, .14);
  }
  .mawasim-classic-paper *, .mawasim-classic-paper *::before { box-sizing: border-box; }
  .mawasim-classic-rule {
    position: absolute; inset: 6px; pointer-events: none; border: 1px solid #d4a574; border-radius: 4px;
  }
  .mawasim-classic-content { position: relative; z-index: 1; }
  .mawasim-classic-banner {
    margin-bottom: 20px; border-radius: 8px; background: #1a5f4a; color: #fff; text-align: center; padding: 14px 16px;
  }
  .mawasim-classic-banner h1 { margin: 0; font-size: 18px; font-weight: 700; line-height: 1.375; }
  .mawasim-classic-header {
    display: flex; flex-direction: column; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px;
  }
  .mawasim-classic-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .mawasim-classic-logo, .mawasim-classic-logo-placeholder { height: 56px; flex-shrink: 0; }
  .mawasim-classic-logo { width: auto; max-width: 96px; object-fit: contain; }
  .mawasim-classic-logo-placeholder {
    display: flex; width: 56px; align-items: center; justify-content: center;
    border-radius: 8px; background: #e8efec; color: #1a5f4a; font-weight: 700;
  }
  .mawasim-classic-brand-name { margin: 0; color: #1a5f4a; font-size: 14px; font-weight: 700; }
  .mawasim-classic-brand-caption { margin: 0; color: #6b7280; font-size: 12px; }
  .mawasim-classic-meta { margin: 0; font-size: 12px; }
  .mawasim-classic-meta > div {
    display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 8px; margin: 0 0 3px;
  }
  .mawasim-classic-meta dt { font-weight: 700; }
  .mawasim-classic-meta dd { margin: 0; padding: 0 8px; border-bottom: 1px dotted #9ca3af; }
  .mawasim-classic-section { margin: 0 0 20px; }
  .mawasim-classic-section:last-child { margin-bottom: 0; }
  .mawasim-classic-section-title {
    margin: 0 0 12px; border-radius: 4px; padding: 8px 12px; background: #d4a574; color: #5d4037;
    font-size: 14px; font-weight: 700;
  }
  .mawasim-classic-section-title-green { background: #1a5f4a; color: #fff; }
  .mawasim-classic-table { width: 100%; border-collapse: collapse; font-size: 12px; text-align: right; }
  .mawasim-classic-table tr { border-bottom: 1px solid #e5e7eb; break-inside: avoid; }
  .mawasim-classic-table th, .mawasim-classic-table td { padding: 10px 8px; text-align: right; }
  .mawasim-classic-table thead { background: #ecfdf5; }
  .mawasim-classic-fields th { width: 33.333%; background: #f8fafc; color: #4b5563; font-weight: 700; }
  @media (min-width: 640px), print {
    .mawasim-classic-paper { padding: 24px; }
    .mawasim-classic-banner { margin-bottom: 24px; padding: 16px 24px; }
    .mawasim-classic-banner h1 { font-size: 24px; }
    .mawasim-classic-header { flex-direction: row; align-items: flex-start; gap: 16px; margin-bottom: 24px; }
    .mawasim-classic-logo, .mawasim-classic-logo-placeholder { height: 64px; }
    .mawasim-classic-logo-placeholder { width: 64px; font-size: 20px; }
    .mawasim-classic-brand-name { font-size: 16px; }
    .mawasim-classic-meta { padding-left: 20px; }
    .mawasim-classic-meta > div { justify-content: flex-end; }
    .mawasim-classic-table { font-size: 14px; }
  }
  @media print {
    .mawasim-classic-paper { padding: 16px; overflow: visible; box-shadow: none; border-width: 2px; }
    .mawasim-classic-rule { display: none; }
    .mawasim-classic-logo, .mawasim-classic-logo-placeholder { height: 56px; }
    .mawasim-classic-logo-placeholder { width: 56px; }
  }
`;

export function MawasimClassicReportFrame({ children }: { children: ReactNode }) {
  return (
    <article dir="rtl" lang="ar" className="mawasim-classic-paper">
      <style data-mawasim-pdf-style>{reportStyles}</style>
      <div aria-hidden="true" className="mawasim-classic-rule" />
      <div className="mawasim-classic-content">{children}</div>
    </article>
  );
}

export function MawasimClassicReportBanner({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mawasim-classic-banner">
      <h1>{title}</h1>
      {children}
    </header>
  );
}

export type MawasimReportBranding = {
  organizationName?: string | null;
  officialReportsName?: string | null;
  logoUrl?: string | null;
} | null;

export function MawasimClassicReportHeader({ branding, children }: { branding?: MawasimReportBranding; children: ReactNode }) {
  return (
    <header className="mawasim-classic-header">
      <div className="mawasim-classic-brand">
        {branding?.logoUrl ? (
          <img src={branding.logoUrl} alt="شعار الجمعية" className="mawasim-classic-logo" />
        ) : (
          <div className="mawasim-classic-logo-placeholder">تمام</div>
        )}
        <div>
          <p className="mawasim-classic-brand-name">
            {branding?.officialReportsName || branding?.organizationName || "بوابة منارة للعناية بالمساجد"}
          </p>
          <p className="mawasim-classic-brand-caption">برنامج مواسم — إدارة المشاريع والصيانة</p>
        </div>
      </div>
      {children}
    </header>
  );
}

export function MawasimClassicReportMetadata({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="mawasim-classic-meta">
      {rows.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

export function MawasimClassicFieldTable({ title, rows }: { title: string; rows: Array<[string, ReactNode]> }) {
  return (
    <section className="mawasim-classic-section">
      <h2 className="mawasim-classic-section-title">{title}</h2>
      <table className="mawasim-classic-table mawasim-classic-fields">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
