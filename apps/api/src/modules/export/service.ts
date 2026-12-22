import { eq } from 'drizzle-orm';
import type { Config } from '../../config.ts';
import type { Db } from '../../db/client.ts';
import { oauthIdentities } from '../../db/schema.ts';
import type { ImageStore } from '../../lib/images.ts';
import type { PdfFiles } from '../../lib/pdf-files.ts';
import type { ZipEntry } from '../../lib/zip.ts';
import type { UserRow } from '../../plugins/session.ts';
import type { ChatService } from '../chat/service.ts';
import type { MatchService } from '../matches/service.ts';
import type { SocialService } from '../social/service.ts';
import { exportClub } from './club.ts';
import { notice, noticeName } from './notice.ts';
import { exportMatches, exportMessages, exportNotifications, exportPayments, exportProfile, exportSocial } from './player.ts';

interface StoredFile {
  name: string;
  read: () => Promise<Buffer>;
}

/** Everything the app keeps about a person that they may see, to take away (GDPR articles 15 and 20). */
export class DataExport {
  constructor(
    private readonly db: Db,
    private readonly config: Config,
    private readonly images: ImageStore,
    private readonly pdfs: PdfFiles,
    private readonly matches: MatchService,
    private readonly chat: ChatService,
    private readonly social: SocialService,
  ) {}

  /** Reads the database at once, so that a failure can still be answered, and files only as they are sent. */
  async entriesFor(user: UserRow): Promise<AsyncIterable<ZipEntry>> {
    const { db, images } = this;
    const documents: [string, unknown][] = [];
    const files: StoredFile[] = [];
    const photo = user.avatarFile;

    documents.push([
      'account.json',
      {
        exportedAt: new Date(),
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        language: user.locale,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        lastActiveAt: user.lastActiveAt,
        photo: photo && 'photo.webp',
        signIn: [
          ...(user.passwordHash ? [{ method: 'password' }] : []),
          ...(await db
            .select({ method: oauthIdentities.provider, email: oauthIdentities.email, since: oauthIdentities.createdAt })
            .from(oauthIdentities)
            .where(eq(oauthIdentities.userId, user.id))),
        ],
        ...(user.role === 'player' && (await exportProfile(db, user.id))),
      },
    ]);
    if (photo) files.push({ name: 'photo.webp', read: () => images.read('avatars', photo) });

    if (user.role === 'player') {
      const payments = await exportPayments(db, user.id);
      documents.push(
        ['matches.json', await exportMatches(db, this.matches, user.id, user.locale)],
        ['payments.json', payments.list],
        ['messages.json', await exportMessages(this.chat, user.id, user.locale)],
        ['social.json', await exportSocial(db, this.social, user.id)],
        ['notifications.json', await exportNotifications(db, user.id, user.locale)],
      );
      for (const { name, file } of payments.pdfs) files.push({ name, read: () => this.pdfs.read(file) });
    } else if (user.role === 'club') {
      const { club, photos } = await exportClub(db, user.id);
      documents.push(['club.json', club]);
      for (const { name, file } of photos) files.push({ name, read: () => images.read('clubs', file) });
    }

    const texts: ZipEntry[] = [
      { name: noticeName(user.locale), content: Buffer.from(notice(user.locale, user.role, this.config.PRIVACY_EMAIL)) },
      ...documents.map(([name, value]) => ({ name, content: Buffer.from(JSON.stringify(value, null, 2)) })),
    ];
    return withFiles(texts, files);
  }
}

/** A file can be replaced while the download runs: that is said, and the rest still arrives. */
async function* withFiles(texts: ZipEntry[], files: StoredFile[]): AsyncGenerator<ZipEntry> {
  yield* texts;
  const missing: string[] = [];
  for (const { name, read } of files) {
    let content: Buffer;
    try {
      content = await read();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      missing.push(name);
      continue;
    }
    yield { name, content };
  }
  if (missing.length > 0) yield { name: 'missing-files.txt', content: Buffer.from(`${missing.join('\n')}\n`) };
}
