// Plain, table-based HTML with inline CSS so it renders in Gmail, Outlook and mobile clients.
const BRAND = 'Ahia';
const COLOR = '#0f766e';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function layout({ preheader, heading, intro, buttonLabel, link, notes }) {
  const noteHtml = notes.map((n) => `<p style="margin:0 0 8px;font-size:13px;line-height:19px;color:#6b7280;">${esc(n)}</p>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:24px 12px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:32px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
    <tr><td style="font-size:20px;font-weight:700;color:${COLOR};padding-bottom:20px;">${BRAND}</td></tr>
    <tr><td style="font-size:22px;font-weight:700;padding-bottom:12px;">${esc(heading)}</td></tr>
    <tr><td style="font-size:15px;line-height:23px;padding-bottom:24px;">${intro}</td></tr>
    <tr><td style="padding-bottom:24px;">
      <a href="${esc(link)}" style="display:inline-block;background:${COLOR};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 24px;border-radius:8px;">${esc(buttonLabel)}</a>
    </td></tr>
    <tr><td style="padding-bottom:16px;">${noteHtml}</td></tr>
    <tr><td style="border-top:1px solid #e5e7eb;padding-top:16px;font-size:12px;line-height:18px;color:#9ca3af;">
      If the button does not work, copy this address into your browser:<br>
      <a href="${esc(link)}" style="color:${COLOR};word-break:break-all;">${esc(link)}</a>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

const greet = (name) => (name ? `Hi ${name},` : 'Hi,');

export function verifyEmail({ name, link }) {
  const notes = ['This link works for 24 hours and can be used once.', `If you did not create a ${BRAND} account, you can safely ignore this email.`];
  return {
    subject: `Verify your ${BRAND} email`,
    html: layout({
      preheader: 'Confirm your email to start buying and selling on campus.',
      heading: 'Confirm your email',
      intro: `${esc(greet(name))}<br>Welcome to ${BRAND}. Confirm your email address to start buying and selling with students on your campus.`,
      buttonLabel: 'Verify email', link, notes,
    }),
    text: `${greet(name)}\n\nWelcome to ${BRAND}. Confirm your email address to start buying and selling with students on your campus:\n\n${link}\n\n${notes.join('\n')}\n`,
  };
}

export function passwordReset({ name, link }) {
  const notes = ['This link works for 1 hour and can be used once.', 'If you did not ask to reset your password, ignore this email. Your password will not change.'];
  return {
    subject: `Reset your ${BRAND} password`,
    html: layout({
      preheader: 'Use this link to choose a new password.',
      heading: 'Reset your password',
      intro: `${esc(greet(name))}<br>We received a request to reset the password for your ${BRAND} account. Choose a new one with the button below.`,
      buttonLabel: 'Reset password', link, notes,
    }),
    text: `${greet(name)}\n\nWe received a request to reset the password for your ${BRAND} account. Choose a new one here:\n\n${link}\n\n${notes.join('\n')}\n`,
  };
}
