import { isIPv6 } from "node:net";

const MINUTE_MS = 60 * 1000;
/** Counters kept at most, so that made-up addresses cannot fill the memory. */
const MAX_COUNTERS = 10_000;

interface Rule {
  max: number;
  windowMs: number;
  /** What the tries are counted for. */
  keyOf: (account: string, network: string) => string;
}

/**
 * Wrong passwords only: whoever gets in is not counted. The first rule stops guessing
 * at one account, the second trying one password on many accounts. The third is for
 * guessing from many addresses at once. It is far higher, because it also holds up the
 * owner, and a stranger should not be able to lock somebody out with a few tries.
 */
export const SIGN_IN_RULES: readonly Rule[] = [
  { max: 10, windowMs: 15 * MINUTE_MS, keyOf: (account, network) => `${network} ${account}` },
  { max: 50, windowMs: 15 * MINUTE_MS, keyOf: (_account, network) => network },
  { max: 100, windowMs: 60 * MINUTE_MS, keyOf: (account) => account },
];

/** One home or server has a whole /64 of IPv6 addresses, so those count as one. */
export function networkOf(address: string): string {
  const plain = address.replace(/^::ffff:(?=\d+\.)/i, "");
  if (!isIPv6(plain)) return plain;

  const [head = "", tail] = plain.split("::");
  const groups = head === "" ? [] : head.split(":");
  if (tail !== undefined) {
    const after = tail === "" ? 0 : tail.split(":").length;
    while (groups.length + after < 8 && groups.length < 4) groups.push("0");
  }
  return groups
    .concat(tail ? tail.split(":") : [])
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, "").toLowerCase())
    .join(":");
}

export type SignInTry =
  | { isAllowed: true; /** Call it when the password was not wrong. */ forget: () => void }
  | { isAllowed: false; retryAfterSeconds: number };

/**
 * Counts in this process, as the server's other limits do: a restart starts anew, and
 * several instances would each count for themselves.
 */
export class SignInGuard {
  private readonly counters = new Map<string, { count: number; endsAt: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Counts the try before the password is checked, so that many at once do not slip by. */
  start(email: string, address: string): SignInTry {
    const now = this.now();
    const account = email.trim().toLowerCase();
    const network = networkOf(address);
    const found = SIGN_IN_RULES.map((rule, index) => {
      const key = `${index} ${rule.keyOf(account, network)}`;
      const counter = this.counters.get(key);
      return { rule, key, counter: counter && counter.endsAt > now ? counter : undefined };
    });

    const waits = found
      .filter(({ rule, counter }) => counter && counter.count >= rule.max)
      .map(({ counter }) => counter!.endsAt - now);
    if (waits.length > 0) {
      return { isAllowed: false, retryAfterSeconds: Math.ceil(Math.max(...waits) / 1000) };
    }

    const counted = found.map(({ rule, key, counter }) => {
      const current = counter ?? { count: 0, endsAt: now + rule.windowMs };
      current.count += 1;
      if (!counter) {
        this.makeRoom(now);
        this.counters.delete(key);
        this.counters.set(key, current);
      }
      return current;
    });
    return {
      isAllowed: true,
      forget: () => {
        for (const counter of counted) counter.count -= 1;
      },
    };
  }

  private makeRoom(now: number): void {
    if (this.counters.size < MAX_COUNTERS) return;
    for (const [key, { endsAt }] of this.counters) {
      if (endsAt <= now) this.counters.delete(key);
    }
    for (const key of this.counters.keys()) {
      if (this.counters.size < MAX_COUNTERS) return;
      this.counters.delete(key);
    }
  }
}

/** Such as "in 12 minutes". */
export const inMinutes = (seconds: number): string => {
  const minutes = Math.ceil(seconds / 60);
  return minutes <= 1 ? "in a minute" : `in ${minutes} minutes`;
};
