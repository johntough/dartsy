/*
 * How the emails look (spec: tournament-registration, D26): the app's blue and its logo, one column, a button. Tables and
 * inline styles, as Outlook and Gmail ignore much else. Pure.
 */

export interface EmailContent {
  heading: string;
  /** What happened, then what to do about it. */
  opening: string;
  next: string;
  tournamentName: string;
  venueName: string;
  start: string;
  tournamentUrl: string;
  profileUrl: string;
  logoUrl: string;
}

const FONT = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
/** --primary in ui/src/app/globals.css. */
const BLUE = '#2563eb';
const TABLE = 'table role="presentation" cellpadding="0" cellspacing="0" border="0"';

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Names are typed by people, so nothing goes into the HTML without this. */
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (character) => ENTITIES[character]!);

export function emailHtml(content: EmailContent): string {
  const safe = Object.fromEntries(Object.entries(content).map(([key, text]) => [key, escapeHtml(text)])) as unknown as EmailContent;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light">
<title>${safe.heading}</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9">
<${TABLE} width="100%" bgcolor="#f1f5f9"><tr><td align="center" style="padding:24px 12px">
<${TABLE} width="100%" style="max-width:520px">
<tr><td bgcolor="${BLUE}" style="padding:16px 24px;border-radius:12px 12px 0 0"><${TABLE}><tr>
<td><img src="${safe.logoUrl}" width="36" height="36" alt="" style="display:block;border:0"></td>
<td style="padding-left:12px;${FONT};font-size:22px;font-weight:700;color:#ffffff">Dartsy</td>
</tr></table></td></tr>
<tr><td bgcolor="#ffffff" style="padding:28px 24px;border-radius:0 0 12px 12px;${FONT};font-size:16px;line-height:24px;color:#0f172a;word-break:break-word">
<h1 style="margin:0 0 12px;font-size:24px;line-height:30px;font-weight:700">${safe.heading}</h1>
<p style="margin:0 0 20px">${safe.opening}</p>
<${TABLE} width="100%"><tr><td bgcolor="#f1f5f9" style="padding:16px;border-radius:8px;${FONT};font-size:16px;line-height:24px;color:#0f172a;word-break:break-word"><strong style="font-size:18px">${safe.tournamentName}</strong><br>${safe.venueName}<br>${safe.start}</td></tr></table>
<p style="margin:20px 0">${safe.next}</p>
<${TABLE}><tr><td bgcolor="${BLUE}" style="border-radius:8px"><a href="${safe.tournamentUrl}" style="display:inline-block;padding:14px 24px;${FONT};font-size:16px;font-weight:600;color:#ffffff;text-decoration:none">View the Tournament</a></td></tr></table>
</td></tr>
<tr><td align="center" style="padding:20px 24px;${FONT};font-size:13px;line-height:20px;color:#475569">You're getting this because you registered for this tournament.<br><a href="${safe.profileUrl}" style="color:#475569">Turn off tournament emails</a></td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}
