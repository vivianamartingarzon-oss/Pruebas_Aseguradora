/**
 * Envío de correo por Microsoft Graph (client credentials) desde un buzón
 * corporativo. Si no está configurado, los correos se marcan como "omitido" y
 * las notificaciones siguen visibles en la plataforma.
 */
let token: { valor: string; vence: number } | null = null;

export const correoConfigurado = () =>
  !!(process.env.GRAPH_TENANT_ID && process.env.GRAPH_CLIENT_ID && process.env.GRAPH_CLIENT_SECRET && process.env.GRAPH_SENDER);

async function tokenGraph(): Promise<string> {
  if (token && token.vence > Date.now() + 60_000) return token.valor;
  const r = await fetch(`https://login.microsoftonline.com/${process.env.GRAPH_TENANT_ID}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.GRAPH_CLIENT_ID!,
      client_secret: process.env.GRAPH_CLIENT_SECRET!,
      scope: 'https://graph.microsoft.com/.default',
    }),
  });
  if (!r.ok) throw new Error(`Graph token ${r.status}`);
  const j = (await r.json()) as { access_token: string; expires_in: number };
  token = { valor: j.access_token, vence: Date.now() + j.expires_in * 1000 };
  return token.valor;
}

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function enviarCorreo(para: string, asunto: string, mensaje: string, enlace?: string | null) {
  const base = process.env.URL ?? process.env.APP_URL ?? '';
  const link = enlace ? `${base}${enlace}` : base;
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;color:#1c2a23">
    <div style="background:#0b2d5c;border-bottom:4px solid #f36f21;color:#fff;padding:12px 18px;font-weight:700">${escHtml(process.env.VITE_MARCA_NOMBRE || 'Mi Aseguradora')} · Portal de Gestión</div>
    <div style="padding:18px"><h2 style="font-size:17px;margin:0 0 10px">${escHtml(asunto)}</h2>
    <p style="white-space:pre-line">${escHtml(mensaje)}</p>
    ${link ? `<p><a href="${escHtml(link)}" style="background:#0b2d5c;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">Abrir en el portal</a></p>` : ''}
    <p style="color:#5d6e66;font-size:12px">Mensaje automático. No responda a este correo.</p></div></div>`;
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(process.env.GRAPH_SENDER!)}/sendMail`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await tokenGraph()}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: `[Portal] ${asunto}`,
        body: { contentType: 'HTML', content: html },
        toRecipients: [{ emailAddress: { address: para } }],
      },
      saveToSentItems: false,
    }),
  });
  if (!r.ok) throw new Error(`Graph sendMail ${r.status}: ${await r.text()}`);
}
