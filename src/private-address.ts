import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

type Family = 'ipv4' | 'ipv6';
type Ranges = Record<Family, BlockList>;

function rangesOf(nets: Record<Family, readonly string[]>): Ranges {
  // One list for each family: a list with both also looks for an IPv4 address in the IPv6 ranges, as a mapped one.
  const listOf = (family: Family): BlockList => {
    const list = new BlockList();
    for (const net of nets[family]) {
      const [address = '', bits] = net.split('/');
      list.addSubnet(address, Number(bits), family);
    }
    return list;
  };
  return { ipv4: listOf('ipv4'), ipv6: listOf('ipv6') };
}

const LINK_LOCAL = rangesOf({
  ipv4: ['169.254.0.0/16'],
  // The second is the same addresses through a NAT64 gateway.
  ipv6: ['fe80::/10', '64:ff9b::a9fe:0/112'],
});

/** The special ranges of the IANA registries. In IPv6 the internet is only 2000::/3, so all the rest goes in three ranges. */
const PRIVATE = rangesOf({
  ipv4: [
    ...['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24'],
    ...['192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3'],
  ],
  ipv6: ['::/3', '4000::/2', '8000::/1', '2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20'],
});

/** The address in its one short form: an IPv4 one inside an IPv6 one comes out as IPv4. */
function plain(address: string): { family: Family; address: string } | undefined {
  const [bare = ''] = address.split('%');
  const version = isIP(bare);
  if (version === 0) return undefined;
  if (version === 4) return { family: 'ipv4', address: bare };
  const short = new URL(`http://[${bare}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(short);
  if (!mapped) return { family: 'ipv6', address: short };
  const bytes = mapped.slice(1).flatMap((group) => [parseInt(group, 16) >> 8, parseInt(group, 16) & 255]);
  return { family: 'ipv4', address: bytes.join('.') };
}

function isIn(ranges: Ranges, address: string): boolean {
  const known = plain(address);
  return known !== undefined && ranges[known.family].check(known.address, known.family);
}

/** Where clouds keep the data of a machine. */
export const isLinkLocal = (address: string): boolean => isIn(LINK_LOCAL, address);
/** This machine, its network, and what is nobody's place on the internet. */
export const isPrivate = (address: string): boolean => isIn(PRIVATE, address);

/** What one visitor has: an IPv4 address, or the /64 of an IPv6 one, which is the least that a home gets. Any other text stays the same. */
export const networkOf = (address: string): string => networksOf(address)[0];

/** The same, and the /48 around it: what a place gets that has many networks, such as an office or a rented server. */
export function networksOf(address: string): [visitor: string, site: string] {
  const known = plain(address);
  if (known?.family !== 'ipv6') return [known?.address ?? address, known?.address ?? address];
  const [left = [], right = []] = known.address.split('::').map((side) => side.split(':').filter(Boolean));
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];
  return [`${groups.slice(0, 4).join(':')}::/64`, `${groups.slice(0, 3).join(':')}::/48`];
}

/** Where to connect for `url` once `address` was checked: to that address, not to the name again, which could answer another one. */
export const connectionTo = (url: URL, address: string): { host: string; port: number; path: string; servername?: string } => ({
  host: address,
  port: Number(url.port) || (url.protocol === 'https:' ? 443 : 80),
  path: `${url.pathname}${url.search}`,
  ...(url.protocol === 'https:' && isIP(url.hostname.replace(/^\[|\]$/g, '')) === 0 ? { servername: url.hostname } : {}),
});

export type ResolveHost = (host: string) => Promise<string[]>;
export const resolveHost: ResolveHost = async (host) => (await lookup(host, { all: true })).map((a) => a.address);
