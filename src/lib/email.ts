import "server-only";
import { connect as tlsConnect } from "node:tls";

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Minimal native TLS (port 465 SMTPS) sender so Gmail App Passwords work with zero domain & zero deps. */
async function sendViaSmtps(email: OutgoingEmail): Promise<boolean> {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const port = Number(process.env.SMTP_PORT ?? 465);
  if (!host || !user || !pass) return false;

  const from = process.env.EMAIL_FROM || `Gapr <${user}>`;
  const boundary = `gapr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const safeSubj = email.subject.replace(/[\r\n]+/g, " ");
  const safeTo = email.to.replace(/[\r\n<>]+/g, "");
  const body = email.html
    ? [
        `From: ${from}`,
        `To: ${safeTo}`,
        `Subject: ${safeSubj}`,
        `MIME-Version: 1.0`,
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        ``,
        `--${boundary}`,
        `Content-Type: text/plain; charset="utf-8"`,
        ``,
        email.text,
        `--${boundary}`,
        `Content-Type: text/html; charset="utf-8"`,
        ``,
        email.html,
        `--${boundary}--`,
      ].join("\r\n")
    : [`From: ${from}`, `To: ${safeTo}`, `Subject: ${safeSubj}`, `Content-Type: text/plain; charset="utf-8"`, ``, email.text].join("\r\n");

  const dotStuffed = body.replace(/\r?\n\./g, "\r\n..");

  return new Promise<boolean>((resolve) => {
    const socket = tlsConnect({ host, port, servername: host });
    socket.setTimeout(10_000);
    let buf = "";
    let step = 0;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    const send = (line: string) => socket.write(`${line}\r\n`);

    const commands = [
      () => send("EHLO gapr.local"),
      () => send("AUTH LOGIN"),
      () => send(Buffer.from(user).toString("base64")),
      () => send(Buffer.from(pass).toString("base64")),
      () => send(`MAIL FROM:<${user}>`),
      () => send(`RCPT TO:<${safeTo}>`),
      () => send("DATA"),
      () => send(`${dotStuffed}\r\n.`),
      () => send("QUIT"),
    ];

    socket.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      const lines = buf.split("\r\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (line.length < 3 || line[3] === "-") continue; // multiline continuation
        const code = Number(line.slice(0, 3));
        if (code >= 400) {
          console.error(`sendViaSmtps failed at step ${step}:`, line);
          return finish(false);
        }
        if (step < commands.length) {
          commands[step++]();
        } else {
          return finish(true);
        }
      }
    });
    socket.on("timeout", () => {
      console.error("sendViaSmtps timeout");
      finish(false);
    });
    socket.on("error", (err) => {
      console.error("sendViaSmtps error", err.message);
      finish(false);
    });
  });
}

/**
 * Sends outgoing email via:
 * 1) Resend (`RESEND_API_KEY`, requires verified domain), OR
 * 2) Native SMTPS (`SMTP_HOST` + `SMTP_USER` + `SMTP_PASS`, e.g. free Gmail App Password — zero domain needed!),
 * 3) Otherwise in local dev prints the sign-in link to stdout.
 */
export async function sendEmail(email: OutgoingEmail): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (key) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM ?? "Gapr <hello@example.com>",
          to: email.to,
          subject: email.subject,
          text: email.text,
          ...(email.html ? { html: email.html } : {}),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        console.error("sendEmail (Resend) failed", res.status, await res.text());
        return false;
      }
      return true;
    } catch (err) {
      console.error("sendEmail network error", err instanceof Error ? err.message : err);
      return false;
    }
  }

  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return sendViaSmtps(email);
  }

  // Local dev only: show the email (it may hold a sign-in link) in the terminal. In production the
  // body never goes to logs, since anyone who can read them could sign in as the recipient.
  if (process.env.NODE_ENV === "production") console.error(`sendEmail: neither RESEND_API_KEY nor SMTP_* set, dropped "${email.subject}"`);
  else console.log(`\n✉️  [email not sent: RESEND_API_KEY / SMTP_* unset]\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n`);
  return false;
}
