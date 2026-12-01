const font = "Arial, Helvetica, sans-serif";
const brand = "וי פור ויקיישן";
const logo = "https://vii.spaplus.co/vii-logo.png";
const colors = { ink: "#10323b", text: "#365961", line: "#c6dfe2", hero: "#e8f6f5", page: "#edf6f6", action: "#086c76", white: "#ffffff" };
const statusColors = {
  pending: { background: "#fff0ca", color: "#624405" },
  success: { background: "#dff3dc", color: "#174c2c" },
  info: { background: "#d9eefb", color: "#104d70" },
  issue: { background: "#fae6df", color: "#852f24" },
};

export type EmailDetail = { label: string; value: string; direction?: "ltr" | "rtl" | "auto" };
type EmailContent = {
  title: string;
  status: string;
  tone: keyof typeof statusColors;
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
  const status = statusColors[content.tone];
  const actionHref = content.action && safeActionUrl(content.action.href);
  const rows = content.details.map(({ label, value, direction = "auto" }, index) => {
    const border = index === 0 ? "" : `border-top:1px solid ${colors.line};`;
    return `<tr>
      <th scope="row" width="38%" align="right" valign="top" style="${border}padding:11px 12px;font-family:${font};font-size:14px;line-height:21px;color:${colors.text};font-weight:700;text-align:right">${escapeHtml(label)}</th>
      <td width="62%" align="left" valign="top" style="${border}padding:11px 12px;font-family:${font};font-size:15px;line-height:22px;color:${colors.ink};font-weight:700;text-align:left;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word"><span style="unicode-bidi:isolate" dir="${direction}">${escapeHtml(value).replace(/\r?\n/g, "<br>")}</span></td>
    </tr>`;
  }).join("");

  return `<!doctype html>
<html dir="rtl" lang="he">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>
@media screen and (max-width:480px){
  .vii-email-edge{padding:8px!important}
  .vii-email-section{padding-right:16px!important;padding-left:16px!important}
  .vii-email-title{font-size:25px!important;line-height:33px!important}
  .vii-email-action{display:block!important;text-align:center!important}
}
</style></head>
<body dir="rtl" style="margin:0;padding:0;background:${colors.page};font-family:${font};color:${colors.ink}">
${content.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(content.preheader)}</div>` : ""}
<table role="presentation" dir="rtl" width="100%" cellspacing="0" cellpadding="0" bgcolor="${colors.page}" style="width:100%;background:${colors.page}">
<tr><td class="vii-email-edge" align="center" style="padding:20px 12px">
  <!--[if mso]><table role="presentation" width="600" align="center"><tr><td><![endif]-->
  <table role="presentation" class="vii-email-card" dir="rtl" align="center" width="100%" cellspacing="0" cellpadding="0" bgcolor="${colors.white}" style="width:100%;max-width:600px;margin:0 auto;table-layout:fixed;border:1px solid ${colors.line};border-radius:18px;border-spacing:0;background:${colors.white}">
    <tr><td class="vii-email-section" align="right" style="padding:15px 24px;font-family:${font};color:${colors.ink}">
      <img src="${logo}" width="76" height="58" alt="For Vacation" style="display:block;width:76px;height:58px;border:0;color:${colors.ink};font-family:${font};font-size:13px">
    </td></tr>
    <tr><td class="vii-email-section" align="center" bgcolor="${colors.hero}" style="padding:22px 24px;background:${colors.hero};font-family:${font};color:${colors.ink}">
      <h1 class="vii-email-title" style="margin:0 0 12px;color:${colors.ink};font-family:${font};font-size:30px;line-height:38px;font-weight:700;word-wrap:break-word;overflow-wrap:anywhere">${title}</h1>
      <span style="display:inline-block;padding:5px 12px;border-radius:16px;background:${status.background};color:${status.color};font-family:${font};font-size:14px;line-height:21px;font-weight:700">${escapeHtml(content.status)}</span>
      ${content.description ? `<p style="margin:12px 0 0;color:${colors.text};font-family:${font};font-size:16px;line-height:25px;overflow-wrap:anywhere">${escapeHtml(content.description)}</p>` : ""}
    </td></tr>
    <tr><td class="vii-email-section" align="right" style="padding:20px 24px 24px">
      <table class="vii-email-details" dir="rtl" width="100%" cellspacing="0" cellpadding="0" style="width:100%;table-layout:fixed;border:1px solid ${colors.line};border-radius:12px;border-spacing:0">${rows}</table>
      ${content.note ? `<p style="margin:16px 0 0;color:${colors.text};font-family:${font};font-size:14px;line-height:22px">${escapeHtml(content.note)}</p>` : ""}
      ${actionHref && content.action ? `<p style="margin:18px 0 0"><a class="vii-email-action" href="${escapeHtml(actionHref)}" style="display:inline-block;padding:12px 20px;border-radius:9px;background:${colors.action};color:${colors.white};font-family:${font};font-size:16px;line-height:24px;font-weight:700;text-decoration:none">${escapeHtml(content.action.label)}</a></p>` : ""}
    </td></tr>
    <tr><td class="vii-email-section" align="right" bgcolor="${colors.ink}" style="padding:16px 24px;border-radius:0 0 17px 17px;background:${colors.ink};color:${colors.white};font-family:${font};font-size:15px;line-height:22px;font-weight:700">${brand}${content.footerNote ? `<br><span style="font-size:13px;font-weight:400">${escapeHtml(content.footerNote)}</span>` : ""}</td></tr>
  </table>
  <!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body></html>`;
}
