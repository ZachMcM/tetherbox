import { createHmac, timingSafeEqual } from "node:crypto";
import type { WebhookVerification } from "@tetherbox/core";
import type { SecretStore } from "../../credentials/secret-store.ts";

const SHA256_HEX_RE = /^[0-9a-fA-F]{64}$/;

export function parseHmacSha256Signature(rawHeader: string | null): Buffer | undefined {
  if (rawHeader === null) {
    return undefined;
  }

  const hex = rawHeader.startsWith("sha256=") ? rawHeader.slice("sha256=".length) : rawHeader;

  if (!SHA256_HEX_RE.test(hex)) {
    return undefined;
  }

  return Buffer.from(hex, "hex");
}

export async function verifyWebhook(
  verify: WebhookVerification,
  headers: Headers,
  body: Uint8Array,
  secrets: Pick<SecretStore, "get">,
): Promise<boolean> {
  switch (verify.kind) {
    case "public":
      return true;
    case "hmac-sha256": {
      const received = parseHmacSha256Signature(headers.get(verify.header));

      if (received === undefined) {
        return false;
      }

      const secret = await secrets.get(verify.secretKey);

      if (secret === undefined) {
        return false;
      }

      if (secret.binding.kind !== "daemon") {
        console.warn(
          `webhook secret ${verify.secretKey} has binding "${secret.binding.kind}", expected "daemon"`,
        );

        return false;
      }

      const expected = createHmac("sha256", secret.value).update(body).digest();

      return received.length === expected.length && timingSafeEqual(received, expected);
    }
    default: {
      const exhaustive: never = verify;

      return exhaustive;
    }
  }
}
