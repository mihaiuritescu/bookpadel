import { crc32 } from 'node:zlib';
import { PASSWORD } from './helpers.ts';

interface Browser {
  send(method: 'GET' | 'POST', url: string, payload?: object): Promise<{ statusCode: number; rawPayload: Buffer }>;
}

/** Reads a ZIP file through its directory, as programs do, and checks each header and checksum. */
export function unzip(zipped: Buffer): Map<string, Buffer> {
  const end = zipped.length - 22;
  if (zipped.readUInt32LE(end) !== 0x06054b50) throw new Error('No end of directory');
  const files = new Map<string, Buffer>();
  let at = zipped.readUInt32LE(end + 16);
  for (let left = zipped.readUInt16LE(end + 10); left > 0; left--) {
    if (zipped.readUInt32LE(at) !== 0x02014b50) throw new Error('No line in the directory');
    const size = zipped.readUInt32LE(at + 20);
    const nameLength = zipped.readUInt16LE(at + 28);
    const name = zipped.toString('utf8', at + 46, at + 46 + nameLength);
    const header = zipped.readUInt32LE(at + 42);
    if (zipped.readUInt32LE(header) !== 0x04034b50) throw new Error(`No header for ${name}`);
    if (!zipped.subarray(header + 4, header + 30).equals(zipped.subarray(at + 6, at + 32))) {
      throw new Error(`Two stories about ${name}`);
    }
    const content = zipped.subarray(header + 30 + nameLength, header + 30 + nameLength + size);
    if (crc32(content) !== zipped.readUInt32LE(at + 16)) throw new Error(`Wrong checksum for ${name}`);
    if (files.has(name)) throw new Error(`${name} is there twice`);
    files.set(name, content);
    at += 46 + nameLength;
  }
  return files;
}

export async function downloadFiles(browser: Browser, password = PASSWORD): Promise<Map<string, Buffer>> {
  const prepared = await browser.send('POST', '/api/me/export', { password });
  if (prepared.statusCode !== 204) throw new Error(`Preparing answered ${prepared.statusCode}`);
  const response = await browser.send('GET', '/api/me/export');
  if (response.statusCode !== 200) throw new Error(`Downloading answered ${response.statusCode}`);
  return unzip(response.rawPayload);
}

/** All of it as values, without the moment it was made. */
export async function downloadData(browser: Browser): Promise<Record<string, any>> {
  const data: Record<string, any> = {};
  for (const [name, content] of await downloadFiles(browser)) {
    data[name] = name.endsWith('.json') ? JSON.parse(content.toString()) : content.toString();
  }
  delete data['account.json'].exportedAt;
  return data;
}

export const matchesInData = async (browser: Browser) => (await downloadData(browser))['matches.json'];
