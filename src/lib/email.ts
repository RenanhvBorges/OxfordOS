/**
 * Envio de e-mail transacional.
 *
 * No MVP em desenvolvimento, não há provedor configurado: os e-mails são
 * apenas logados no console (incluindo o link de convite/magic link), o que
 * permite testar o fluxo ponta a ponta sem infra externa. Em produção,
 * plugar Resend aqui (RESEND_API_KEY) sem mudar os call sites.
 */
interface SendEmailParams {
  to: string;
  subject: string;
  body: string;
}

export async function sendEmail({ to, subject, body }: SendEmailParams) {
  const hasProvider = Boolean(process.env.RESEND_API_KEY);

  if (!hasProvider) {
    console.log("\n📧 [DEV] E-mail simulado (nenhum provedor configurado)");
    console.log(`   Para: ${to}`);
    console.log(`   Assunto: ${subject}`);
    console.log(`   ${body.replace(/\n/g, "\n   ")}\n`);
    return { delivered: false, simulated: true };
  }

  // TODO(produção): integrar Resend.
  // const resend = new Resend(process.env.RESEND_API_KEY);
  // await resend.emails.send({ from, to, subject, html: body });
  return { delivered: true, simulated: false };
}
