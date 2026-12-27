import { BlockList, isIP } from "node:net";

/**
 * Reads TRUST_PROXY: how many reverse proxies sit between the internet and this
 * process.
 *
 * It is a hop count and never a boolean. Fastify's `trustProxy: true` believes
 * the LEFTMOST X-Forwarded-For entry, and that entry is whatever the client
 * chose to send. The rate limiter keys on request.ip, so with `true` anyone
 * could rotate a forged header to get a fresh bucket on every request. With a
 * hop count N, exactly N addresses are skipped from the right (the ones our own
 * proxies appended) and everything a client could have put to the left of them
 * is ignored. See trustedProxies below for how the count is applied.
 *
 * Unset, empty, "0" and "false" all mean "no proxy": request.ip is the socket
 * peer, which is correct when the process is reached directly.
 */
export function parseTrustProxy(
  value: string | undefined,
): false | number {
  const normalized = value?.trim().toLowerCase();

  if (
    normalized === undefined ||
    normalized === "" ||
    normalized === "0" ||
    normalized === "false"
  ) {
    return false;
  }

  if (!/^[1-9][0-9]{0,1}$/.test(normalized)) {
    throw new Error(
      'TRUST_PROXY must be a number of proxy hops between 1 and 99 (or unset). "true" is not accepted because it trusts a client-controlled header.',
    );
  }

  return Number(normalized);
}

/** Addresses that cannot belong to a caller coming in from the internet. */
const INTERNAL = new BlockList();
INTERNAL.addSubnet("127.0.0.0", 8, "ipv4");
INTERNAL.addSubnet("10.0.0.0", 8, "ipv4");
INTERNAL.addSubnet("172.16.0.0", 12, "ipv4");
INTERNAL.addSubnet("192.168.0.0", 16, "ipv4");
INTERNAL.addSubnet("169.254.0.0", 16, "ipv4");
INTERNAL.addAddress("::1", "ipv6");
INTERNAL.addSubnet("fc00::", 7, "ipv6");
INTERNAL.addSubnet("fe80::", 10, "ipv6");

function isInternal(address: string): boolean {
  // A dual-stack socket reports an IPv4 peer as ::ffff:127.0.0.1.
  const plain = address.replace(/^::ffff:(?=\d+\.)/i, "");
  const family = isIP(plain);

  return family !== 0 && INTERNAL.check(plain, family === 4 ? "ipv4" : "ipv6");
}

/**
 * Turns the hop count into the check Fastify asks for. Fastify stopped taking
 * a bare number, because a count alone also trusts someone who connects
 * directly and sends a long enough X-Forwarded-For. So the first hop, which is
 * the socket peer and cannot be forged, must also be on the host's own network;
 * if it is not, no header is believed and request.ip is the peer.
 *
 * The later hops are only counted: they were written by the proxies in front,
 * and one of them (Cloudflare on Render) has a public address.
 */
export function trustedProxies(
  hops: false | number,
): false | ((address: string, hop: number) => boolean) {
  if (hops === false) {
    return false;
  }

  return (address, hop) => hop < hops && (hop > 0 || isInternal(address));
}
