import nodemailer from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

// A domain that can never exist (RFC 2606).
const DELETED_DOMAIN = '@deleted.invalid';

/** Takes the place of a deleted player's address, which has to be unique. */
export const placeholderEmail = (userId: string) => `${userId}${DELETED_DOMAIN}`;

/** Around the mailer of the whole app, so that no email anywhere goes to a deleted account. */
export const withoutDeleted = (mailer: Mailer): Mailer => ({
  send: async (mail) => {
    if (!mail.to.endsWith(DELETED_DOMAIN)) await mailer.send(mail);
  },
});

/**
 * What can be logged about an email that was not sent. The library's own error has the
 * address in its message, its stack and several fields, and mail servers quote it as they like,
 * also in part. So only codes are taken from it, and it is not kept as the cause.
 */
class MailError extends Error {
  readonly code?: string;
  /** Of the system, such as ECONNREFUSED. */
  readonly reason?: string;
  readonly command?: string;
  readonly responseCode?: number;
  /** The standard status, such as 5.1.1 for an address that does not exist. */
  readonly status?: string;

  constructor(error: unknown) {
    super('An email could not be sent');
    this.name = 'MailError';
    const { code, originalCode, command, responseCode, response } = (error ?? {}) as Record<string, unknown>;
    if (typeof code === 'string') this.code = code;
    if (typeof originalCode === 'string') this.reason = originalCode;
    if (typeof command === 'string') this.command = command;
    if (typeof responseCode === 'number') this.responseCode = responseCode;
    if (typeof response === 'string') this.status = /^\d{3}[ -]([245]\.\d{1,3}\.\d{1,3})\b/.exec(response)?.[1];
  }
}

export function createSmtpMailer(smtpUrl: string, from: string): Mailer {
  const transport = nodemailer.createTransport(smtpUrl);
  return {
    async send(mail) {
      try {
        await transport.sendMail({ from, ...mail });
      } catch (error) {
        throw new MailError(error);
      }
    },
  };
}
