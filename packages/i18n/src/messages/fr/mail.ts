/**
 * The emails of the API (apps/api/src/auth/mailer.ts). Plain words for every age; they say nothing
 * about any list, since an email may be read over a shoulder.
 */
export const mail = {
  magicLink: {
    subject: (app: string) => `Votre lien de connexion à ${app}`,
    hello: "Bonjour,",
    openLink: (app: string) => `Ouvrez ce lien pour vous connecter à ${app} :`,
    pressButton: (app: string) => `Appuyez sur le bouton pour vous connecter à ${app}.`,
    button: (app: string) => `Me connecter à ${app}`,
    orCopy: "Ou copiez ce lien dans votre navigateur :",
    once: "Il fonctionne une seule fois, pendant 15 minutes. Si vous n'avez rien demandé, ignorez cet e-mail.",
  },
  invitation: {
    subject: (who: string, app: string) => `${who} vous invite sur ${app}`,
    hello: (name: string) => `Bonjour ${name},`,
    openLink: (who: string, app: string) =>
      `${who} vous invite sur ${app}, où la famille partage ses listes de souhaits. Ouvrez ce lien pour avoir votre compte :`,
    pressButton: (who: string, app: string) =>
      `${who} vous invite sur ${app}, où la famille partage ses listes de souhaits. Appuyez sur le bouton pour avoir votre compte, sans mot de passe.`,
    button: "Accepter l'invitation",
    end: (days: number) =>
      `L'invitation est valable ${days} jours, pour vous seulement. Si vous ne connaissez pas cette personne, ignorez cet e-mail.`,
  },
};
