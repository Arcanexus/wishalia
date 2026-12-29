import type { MailMessages } from "../mail.js";

export const mail: MailMessages = {
  magicLink: {
    subject: (app) => `Your sign-in link for ${app}`,
    hello: "Hello,",
    openLink: (app) => `Open this link to sign in to ${app}:`,
    pressButton: (app) => `Press the button to sign in to ${app}.`,
    button: (app) => `Sign me in to ${app}`,
    orCopy: "Or copy this link into your browser:",
    once: "It works only once, for 15 minutes. If you did not ask for it, ignore this email.",
  },
  invitation: {
    subject: (who, app) => `${who} invites you to ${app}`,
    hello: (name) => `Hello ${name},`,
    openLink: (who, app) =>
      `${who} invites you to ${app}, where the family shares its wishlists. Open this link to get your account:`,
    pressButton: (who, app) =>
      `${who} invites you to ${app}, where the family shares its wishlists. Press the button to get your account, without any password.`,
    button: "Accept the invitation",
    end: (days) =>
      `The invitation is good for ${days} days, for you only. If you do not know this person, ignore this email.`,
  },
};
