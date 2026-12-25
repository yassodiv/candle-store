import type { Env } from "./types.ts";

export async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function passesBotCheck(env: Env, token: unknown, ip: string): Promise<boolean> {
  if (!env.TURNSTILE_SECRET) {
    if (env.DEV_MODE === "1") return true;
    console.error("TURNSTILE_SECRET is not set, so every order is refused");
    return false;
  }
  if (typeof token !== "string" || !token) return false;
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
  });
  return res.ok && ((await res.json()) as { success?: boolean }).success === true;
}

/** Carries no customer details: those stay in the dashboard. */
export async function notifyOwner(env: Env, order: { id: number; total: number }, origin: string): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: `طلب جديد #${order.id}\nالإجمالي: ${order.total} جنيه\n${origin}/admin/orders/${order.id}`,
      }),
    });
    if (!res.ok) console.error("Telegram notification failed", res.status);
  } catch {
    // The error text can contain the bot token, so it is not logged.
    console.error("Telegram notification failed");
  }
}

const KEEP_DAYS = 30;

export async function backup(env: Env, now = new Date()): Promise<string> {
  const tables = ["products", "shipping_rates", "orders", "order_items"];
  const rows = await env.DB.batch(tables.map((t) => env.DB.prepare(`SELECT * FROM ${t}`)));
  const data = Object.fromEntries(tables.map((t, i) => [t, rows[i]!.results]));
  const key = `backups/${now.toISOString().slice(0, 10)}.json`;
  await env.MEDIA.put(key, JSON.stringify(data));

  const oldest = `backups/${new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10)}.json`;
  const { objects } = await env.MEDIA.list({ prefix: "backups/" });
  const expired = objects.map((o) => o.key).filter((k) => k < oldest);
  if (expired.length) await env.MEDIA.delete(expired);
  return key;
}

/** Reads the real file type from its first bytes instead of trusting the browser. */
export function imageType(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}
