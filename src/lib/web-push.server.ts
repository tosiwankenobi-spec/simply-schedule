/**
 * Server side of Web Push (RFC 8030 + VAPID RFC 8292 + aes128gcm RFC 8291),
 * implemented on WebCrypto so no extra dependency or paid service is needed.
 *
 * The VAPID keypair self-provisions on first use and lives in the
 * service-role-only `push_server_config` table — the private key never
 * reaches a browser, and no secret has to be pasted anywhere. Env vars
 * VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (base64url) override it if set.
 */

export type StoredPushSubscription = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PushPayload = {
  title: string;
  body: string;
  notificationId?: string;
  targetType?: "task" | "appointment" | "planner" | null;
  url?: string;
};

const enc = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(value: string): Uint8Array {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, data as BufferSource));
}

async function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number) {
  const out = new Uint8Array(length);
  let previous: Uint8Array = new Uint8Array(0);
  let offset = 0;
  for (let counter = 1; offset < length; counter++) {
    const input = new Uint8Array(previous.length + info.length + 1);
    input.set(previous);
    input.set(info, previous.length);
    input[input.length - 1] = counter;
    previous = await hmac(prk, input);
    const take = Math.min(previous.length, length - offset);
    out.set(previous.subarray(0, take), offset);
    offset += take;
  }
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Encrypt a payload for one subscription (RFC 8291 aes128gcm). */
export async function encryptPushPayload(
  subscription: { p256dh: string; auth: string },
  payload: string,
): Promise<Uint8Array> {
  const uaPublic = base64UrlDecode(subscription.p256dh);
  const authSecret = base64UrlDecode(subscription.auth);
  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const asPublic = new Uint8Array(
    await crypto.subtle.exportKey("raw", ephemeral.publicKey),
  );
  const uaKey = await crypto.subtle.importKey(
    "raw",
    uaPublic as BufferSource,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaKey },
      ephemeral.privateKey,
      256,
    ),
  );

  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(enc.encode("WebPush: info"), new Uint8Array([0]), uaPublic, asPublic);
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = await hkdfExpand(
    prk,
    concat(enc.encode("Content-Encoding: aes128gcm"), new Uint8Array([0])),
    16,
  );
  const nonce = await hkdfExpand(
    prk,
    concat(enc.encode("Content-Encoding: nonce"), new Uint8Array([0])),
    12,
  );

  const aesKey = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, [
    "encrypt",
  ]);
  const plaintext = concat(enc.encode(payload), new Uint8Array([2])); // final-record delimiter
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce as BufferSource },
      aesKey,
      plaintext as BufferSource,
    ),
  );

  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt);
  new DataView(header.buffer).setUint32(16, 4096); // record size
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, ciphertext);
}

type VapidKeys = { publicKey: string; privateKey: CryptoKey; subject: string };

async function importVapidPrivate(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

async function loadOrCreateVapidKeys(): Promise<VapidKeys> {
  const subject = process.env["VAPID_SUBJECT"] || "mailto:jeff@verolane.ca";
  const envPublic = process.env["VAPID_PUBLIC_KEY"];
  const envPrivate = process.env["VAPID_PRIVATE_KEY"];
  if (envPublic && envPrivate) {
    // Raw 32-byte private scalar + uncompressed public point.
    const pub = base64UrlDecode(envPublic);
    const jwk: JsonWebKey = {
      kty: "EC",
      crv: "P-256",
      x: base64UrlEncode(pub.subarray(1, 33)),
      y: base64UrlEncode(pub.subarray(33, 65)),
      d: envPrivate,
    };
    return { publicKey: envPublic, privateKey: await importVapidPrivate(jwk), subject };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin as unknown as {
    from: (table: string) => {
      select: (cols: string) => {
        eq: (col: string, val: number) => {
          maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: unknown }>;
        };
      };
      insert: (row: Record<string, unknown>) => Promise<{ error: unknown }>;
    };
  };
  const existing = await admin
    .from("push_server_config")
    .select("public_key,private_jwk")
    .eq("id", 1)
    .maybeSingle();
  if (existing.data?.["public_key"] && existing.data?.["private_jwk"]) {
    return {
      publicKey: String(existing.data["public_key"]),
      privateKey: await importVapidPrivate(existing.data["private_jwk"] as JsonWebKey),
      subject,
    };
  }

  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicKey = base64UrlEncode(
    new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
  );
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const { error } = await admin.from("push_server_config").insert({
    id: 1,
    public_key: publicKey,
    private_jwk: privateJwk,
  });
  if (error) {
    // Another request provisioned first — read theirs so subscriptions match.
    const retry = await admin
      .from("push_server_config")
      .select("public_key,private_jwk")
      .eq("id", 1)
      .maybeSingle();
    if (retry.data?.["public_key"]) {
      return {
        publicKey: String(retry.data["public_key"]),
        privateKey: await importVapidPrivate(retry.data["private_jwk"] as JsonWebKey),
        subject,
      };
    }
    throw new Error("Web push is not set up on the server yet.");
  }
  return { publicKey, privateKey: pair.privateKey, subject };
}

export async function getVapidPublicKey(): Promise<string> {
  return (await loadOrCreateVapidKeys()).publicKey;
}

async function vapidAuthorization(endpoint: string, keys: VapidKeys): Promise<string> {
  const audience = new URL(endpoint).origin;
  const header = base64UrlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = base64UrlEncode(
    enc.encode(
      JSON.stringify({
        aud: audience,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: keys.subject,
      }),
    ),
  );
  const signingInput = `${header}.${claims}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      keys.privateKey,
      enc.encode(signingInput) as BufferSource,
    ),
  );
  return `vapid t=${signingInput}.${base64UrlEncode(signature)}, k=${keys.publicKey}`;
}

export type PushSendResult = { endpoint: string; ok: boolean; status: number; gone: boolean };

export async function sendWebPush(
  subscription: StoredPushSubscription,
  payload: PushPayload,
): Promise<PushSendResult> {
  const keys = await loadOrCreateVapidKeys();
  const body = await encryptPushPayload(subscription, JSON.stringify(payload));
  const response = await fetch(subscription.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuthorization(subscription.endpoint, keys),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400",
      Urgency: "high",
    },
    body: body as BodyInit,
  });
  return {
    endpoint: subscription.endpoint,
    ok: response.ok,
    status: response.status,
    gone: response.status === 404 || response.status === 410,
  };
}

/** Send to every device a user subscribed; prune dead endpoints. Best-effort. */
export async function sendWebPushToUser(
  userId: string,
  payload: PushPayload,
): Promise<{ sent: number; failed: number }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin as unknown as {
    from: (table: string) => {
      select: (cols: string) => {
        eq: (col: string, val: string) => Promise<{
          data: StoredPushSubscription[] | null;
          error: unknown;
        }>;
      };
      delete: () => { in: (col: string, vals: string[]) => Promise<unknown> };
    };
  };
  const { data } = await admin
    .from("push_subscriptions")
    .select("id,endpoint,p256dh,auth")
    .eq("user_id", userId);
  const subscriptions = data ?? [];
  let sent = 0;
  let failed = 0;
  const goneIds: string[] = [];
  for (const subscription of subscriptions) {
    try {
      const result = await sendWebPush(subscription, payload);
      if (result.ok) sent++;
      else {
        failed++;
        if (result.gone) goneIds.push(subscription.id);
      }
    } catch {
      failed++;
    }
  }
  if (goneIds.length > 0) {
    await admin.from("push_subscriptions").delete().in("id", goneIds);
  }
  return { sent, failed };
}
