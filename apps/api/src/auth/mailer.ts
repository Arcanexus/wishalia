import { LOCALE_TAGS, type Locale } from "@wishalia/i18n";
import { mailMessages } from "@wishalia/i18n/messages/mail";
import { createTransport } from "nodemailer";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Sends the emails of the API: the magic links and the invitations. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** SMTP through nodemailer: smtp://user:password@host:587 (STARTTLS) or smtps://... (TLS). */
export function smtpMailer(url: string, from: string): Mailer {
  const transport = createTransport(url);
  return {
    async send(mail) {
      await transport.sendMail({ from, ...mail });
    },
  };
}

/** Escapes text for the HTML part of an email. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** An email with one big button, and its link written out too, for every mail client. */
function buttonMail(
  to: string,
  locale: Locale,
  url: string,
  m: {
    subject: string;
    hello: string;
    openLink: string;
    pressButton: string;
    button: string;
    orCopy: string;
    end: string;
  },
): Mail {
  const href = escapeHtml(url);
  return {
    to,
    subject: m.subject,
    text: `${m.hello}\n\n${m.openLink}\n\n${url}\n\n${m.end}\n`,
    html: `<!doctype html><html lang="${LOCALE_TAGS[locale]}"><body style="font-family:system-ui,sans-serif;font-size:18px;line-height:1.5;color:#1f2933">
<p>${escapeHtml(m.hello)}</p>
<p>${escapeHtml(m.pressButton)}</p>
<p><a href="${href}" style="display:inline-block;padding:14px 28px;background:#1f5f8b;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(m.button)}</a></p>
<p>${escapeHtml(m.orCopy)}<br><a href="${href}">${href}</a></p>
<p>${escapeHtml(m.end)}</p>
</body></html>`,
  };
}

/**
 * The magic link email, in the person's language (docs/i18n.md). Plain words, a big button and the
 * link written out too, for every age and every mail client. It says nothing about any list: an
 * email may be read over a shoulder.
 */
export function magicLinkMail(appName: string, to: string, url: string, locale: Locale): Mail {
  const m = mailMessages(locale).magicLink;
  return buttonMail(to, locale, url, {
    subject: m.subject(appName),
    hello: m.hello,
    openLink: m.openLink(appName),
    pressButton: m.pressButton(appName),
    button: m.button(appName),
    orCopy: m.orCopy,
    end: m.once,
  });
}

/** Someone of the family invites this person to have an account (docs/authentication.md). */
export function invitationMail(
  appName: string,
  invitation: { to: string; name: string; inviter: string; url: string; days: number },
  locale: Locale,
): Mail {
  const m = mailMessages(locale).invitation;
  // One line, whatever the name holds: it goes in the subject
  const inviter = invitation.inviter.replace(/\s+/g, " ");
  return buttonMail(invitation.to, locale, invitation.url, {
    subject: m.subject(inviter, appName),
    hello: m.hello(invitation.name),
    openLink: m.openLink(inviter, appName),
    pressButton: m.pressButton(inviter, appName),
    button: m.button,
    orCopy: mailMessages(locale).magicLink.orCopy,
    end: m.end(invitation.days),
  });
}
