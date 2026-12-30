import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

export type TokenKind = "code" | "access" | "refresh";

export interface TokenClaims {
  connectionId: string;
  generation: number;
  /** Seconds since 1970. Only access tokens carry it; the row limits the others. */
  expiresAt: number;
}

const PREFIX: Record<TokenKind, string> = {
  code: "devforge_code_",
  access: "devforge_access_",
  refresh: "devforge_refresh_",
};
const SHAPE = /^([a-z0-9]{1,40})\.(\d{1,9})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/;

const same = (one: string, other: string): boolean => {
  const [a, b] = [Buffer.from(one), Buffer.from(other)];
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * Writes and reads what assistants hold. Everything is signed, so nothing that
 * opens a door is in the database or in a backup of it. The keys are derived from
 * the server's signing secret and the address the tokens are for: none of them is
 * worth anything as a sign-in to the rest of the API, on another DevForge, or as
 * another kind of token. Changing the secret disconnects every assistant.
 */
export class ConnectionTokens {
  private readonly keys = new Map<string, Buffer>();

  constructor(
    private readonly masterSecret: string,
    private readonly resource: string,
  ) {}

  write(kind: TokenKind, { connectionId, generation, expiresAt }: TokenClaims): string {
    const claims = `${connectionId}.${generation}.${expiresAt}`;
    return `${PREFIX[kind]}${claims}.${this.sign(kind, claims)}`;
  }

  /** Null for anything this server did not write. The caller checks the time. */
  read(kind: TokenKind, token: string): TokenClaims | null {
    if (!token.startsWith(PREFIX[kind])) return null;
    const [, connectionId, generation, expiresAt, signature] =
      SHAPE.exec(token.slice(PREFIX[kind].length)) ?? [];
    if (!connectionId || !signature) return null;
    if (!same(signature, this.sign(kind, `${connectionId}.${generation}.${expiresAt}`))) {
      return null;
    }
    return { connectionId, generation: Number(generation), expiresAt: Number(expiresAt) };
  }

  /** What an assistant said about itself, as an id that needs no row of its own. */
  writeClient(client: object): string {
    const text = Buffer.from(JSON.stringify(client)).toString("base64url");
    return `${text}.${this.sign("client", text)}`;
  }

  readClient(clientId: string): unknown {
    const [text, signature, ...rest] = clientId.split(".");
    if (!text || !signature || rest.length > 0) return null;
    return same(signature, this.sign("client", text))
      ? JSON.parse(Buffer.from(text, "base64url").toString("utf8"))
      : null;
  }

  private sign(purpose: string, text: string): string {
    let key = this.keys.get(purpose);
    if (!key) {
      key = Buffer.from(
        hkdfSync(
          "sha256",
          this.masterSecret,
          "",
          `devforge:connection:v1:${purpose}:${this.resource}`,
          32,
        ),
      );
      this.keys.set(purpose, key);
    }
    return createHmac("sha256", key).update(text).digest("base64url");
  }
}
