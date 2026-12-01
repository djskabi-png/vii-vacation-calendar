const font = "Rubik,Heebo,Arial,sans-serif";
const brand = "וי פור ויקיישן";
const logo = "https://vii.spaplus.co/vii-logo.png";
const home = "https://vii.spaplus.co";

export type EmailDetail = { label: string; value: string; direction?: "ltr" | "rtl" | "auto" };
type EmailContent = {
  title: string;
  status: string;
  description?: string;
  preheader?: string;
  note?: string;
  footerNote?: string;
  details: EmailDetail[];
  action?: { label: string; href: string };
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function safeActionUrl(href: string) {
  try {
    const url = new URL(href);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
    if (url.protocol === "mailto:" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(decodeURIComponent(url.pathname)) &&
      !/[\r\n]/.test(decodeURIComponent(url.pathname)) && !/[\r\n]/.test(url.searchParams.get("subject") || "") &&
      [...url.searchParams.keys()].every(key => key === "subject")) return url.href;
  } catch { /* An invalid destination should not become a button. */ }
  return null;
}

export function renderViiEmail(content: EmailContent) {
  const title = escapeHtml(content.title);
  const actionHref = content.action && safeActionUrl(content.action.href);
  const next = content.note ?? content.description;
  const rows = content.details.map(({ label, value, direction = "auto" }) => `<tr>
    <th scope="row" width="34%" align="right" valign="top" style="width:34%;padding:12px 14px;border-bottom:1px solid #dcebed;color:#54727a;font-size:12px;line-height:1.5;font-weight:400;text-align:right;overflow-wrap:anywhere;">${escapeHtml(label)}</th>
    <td align="right" valign="top" style="padding:12px 14px;border-bottom:1px solid #dcebed;color:#12343c;font-size:14px;line-height:1.55;font-weight:700;text-align:right;word-break:break-word;overflow-wrap:anywhere;">
      <span dir="${direction}" style="unicode-bidi:isolate;">${escapeHtml(value).replace(/\r?\n/g, "<br>")}</span>
    </td>
  </tr>`).join("");

  return `<!doctype html>
<html lang="he" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body dir="rtl" style="margin:0;padding:0;background:#eef6f5;color:#12343c;font-family:${font};direction:rtl;text-align:right;">
${content.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(content.preheader)}</div>` : ""}
<table role="presentation" dir="rtl" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#eef6f5;">
<tr><td align="center" style="padding:28px 12px;">
  <!--[if mso]><table role="presentation" width="680" align="center"><tr><td><![endif]-->
  <table role="presentation" class="vii-email-card" dir="rtl" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:680px;background:#ffffff;border:1px solid #d6e7e8;border-radius:24px;overflow:hidden;box-shadow:0 18px 50px rgba(12,72,82,.12);table-layout:fixed;">
    <tr><td align="right" style="padding:20px 30px;border-bottom:1px solid #dcebed;background:#ffffff;">
      <a href="${home}/join" style="text-decoration:none;"><img src="${logo}" width="104" alt="${brand}" style="display:block;width:104px;max-width:100%;height:auto;border:0;"></a>
    </td></tr>
    <tr><td align="right" style="padding:38px 30px 20px;background-color:#f4fbf9;background:linear-gradient(135deg,#e9f8f5 0%,#ffffff 68%);">
      <p style="margin:0 0 10px;color:#0b8c94;font-size:12px;line-height:1.4;font-weight:800;letter-spacing:.04em;">${escapeHtml(content.status)}</p>
      <h1 class="vii-email-title" style="margin:0;color:#12343c;font-size:34px;line-height:1.15;letter-spacing:-.7px;word-break:break-word;overflow-wrap:anywhere;">${title}</h1>
      ${content.note && content.description ? `<p style="margin:16px 0 0;color:#58727a;font-size:16px;line-height:1.75;overflow-wrap:anywhere;">${escapeHtml(content.description)}</p>` : ""}
    </td></tr>
    <tr><td align="right" style="padding:12px 30px 34px;">
      ${next ? `<div style="margin:0 0 20px;padding:18px;border:1px solid #a9dcda;border-radius:16px;background:#eaf9f6;"><strong style="display:block;margin-bottom:7px;color:#12343c;font-size:15px;">מה קורה עכשיו?</strong><p style="margin:0;color:#58727a;font-size:14px;line-height:1.75;overflow-wrap:anywhere;">${escapeHtml(next)}</p></div>` : ""}
      <table class="vii-email-details" dir="rtl" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #dcebed;border-radius:16px;border-collapse:separate;overflow:hidden;table-layout:fixed;">${rows}</table>
      ${content.footerNote ? `<p style="margin:20px 2px 0;color:#58727a;font-size:13px;line-height:1.7;">${escapeHtml(content.footerNote)}</p>` : ""}
      ${actionHref && content.action ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top:26px;"><tr><td style="border-radius:12px;background:#0d8f99;"><a class="vii-email-action" href="${escapeHtml(actionHref)}" style="display:inline-block;padding:14px 24px;color:#ffffff;text-decoration:none;font-size:14px;line-height:1.2;font-weight:800;">${escapeHtml(content.action.label)}</a></td></tr></table>` : ""}
    </td></tr>
    <tr><td align="right" style="padding:22px 30px;background:#12343c;color:#c8dcdf;font-size:12px;line-height:1.7;">${brand}, מקבוצת וילה פור יו<br><a href="${home}" style="color:#ffffff;text-decoration:none;">vii.spaplus.co</a></td></tr>
  </table>
  <!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body></html>`;
}
