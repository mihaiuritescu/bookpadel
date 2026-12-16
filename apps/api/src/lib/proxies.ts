import ipaddr from 'ipaddr.js';

// What Fastify knows by name. All are private networks.
const NAMES = new Set(['loopback', 'linklocal', 'uniquelocal']);
/** A wider range is not a proxy any more: too many strangers could say who they are. */
const WIDEST = { ipv4: 8, ipv6: 16 };

/**
 * For production. Left empty behind a proxy, everyone shares one rate limit; set too wide, anyone
 * can make up their address. Reads entries the way Fastify does, with the same library.
 */
export function checkTrustedProxies(value: string): void {
  const refuse = (why: string) => new Error(`TRUSTED_PROXIES ${why}. See "Production" in README.md.`);
  if (!value.trim()) throw refuse('must be set in production');
  for (const entry of value.split(',').map((part) => part.trim())) {
    if (NAMES.has(entry)) continue;
    const range = readRange(entry);
    if (!range) throw refuse(`has an entry that is not an address or range: "${entry}"`);
    if (range.length < WIDEST[range.family]) throw refuse(`trusts too many addresses with "${entry}"`);
  }
}

function readRange(entry: string): { family: 'ipv4' | 'ipv6'; length: number } | null {
  const slash = entry.lastIndexOf('/');
  const address = slash === -1 ? entry : entry.slice(0, slash);
  if (!ipaddr.isValid(address)) return null;
  const ip = ipaddr.parse(address);
  const family = ip.kind();
  const bits = family === 'ipv4' ? 32 : 128;
  let length: number | null = bits;
  if (slash !== -1) {
    const size = entry.slice(slash + 1);
    if (/^\d+$/.test(size)) length = Number(size);
    else if (family === 'ipv4' && ipaddr.IPv4.isValid(size)) length = ipaddr.IPv4.parse(size).prefixLengthFromSubnetMask();
    else return null;
  }
  if (length === null || length > bits) return null;
  // IPv4 written as IPv6: "::ffff:0.0.0.0/96" is every IPv4 address there is.
  if (family === 'ipv6' && length >= 96 && (ip as ipaddr.IPv6).isIPv4MappedAddress()) {
    return { family: 'ipv4', length: length - 96 };
  }
  return { family, length };
}
