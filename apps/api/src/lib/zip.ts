import { crc32 } from 'node:zlib';

export interface ZipEntry {
  name: string;
  content: Buffer;
}

// The format keeps sizes in 32 bits and the number of files in 16. More needs ZIP64.
const MOST_BYTES = 0xffffffff;
const MOST_FILES = 0xffff;
const VERSION = 20;
const UTF8_NAMES = 0x0800;

/**
 * A ZIP file, one entry at a time, so that only one file is in memory. Nothing is compressed:
 * photos and PDFs already are, and the rest is small.
 */
export async function* zip(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>, at = new Date()): AsyncGenerator<Buffer> {
  const time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1);
  const date = ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate();
  const directory: Buffer[] = [];
  let offset = 0;

  for await (const { name, content } of entries) {
    const path = Buffer.from(name);
    // The part that the file's own header and its line in the directory share.
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(VERSION, 0);
    facts.writeUInt16LE(UTF8_NAMES, 2);
    facts.writeUInt16LE(time, 6);
    facts.writeUInt16LE(date, 8);
    facts.writeUInt32LE(crc32(content), 10);
    facts.writeUInt32LE(content.length, 14);
    facts.writeUInt32LE(content.length, 18);
    facts.writeUInt16LE(path.length, 22);

    const line = Buffer.alloc(46);
    line.writeUInt32LE(0x02014b50, 0);
    line.writeUInt16LE(VERSION, 4);
    facts.copy(line, 6);
    line.writeUInt32LE(offset, 42);
    directory.push(line, path);

    const header = Buffer.alloc(4);
    header.writeUInt32LE(0x04034b50, 0);
    offset += header.length + facts.length + path.length + content.length;
    if (offset > MOST_BYTES || directory.length / 2 > MOST_FILES) throw new Error('Too much for a ZIP file');
    yield Buffer.concat([header, facts, path]);
    yield content;
  }

  const listing = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(listing.length, 12);
  end.writeUInt32LE(offset, 16);
  yield Buffer.concat([listing, end]);
}
