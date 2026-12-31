import { choiceText } from "./types.ts";
import type { Env, OrderItem } from "./types.ts";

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

/** One home connection owns a whole IPv6 /64, so those addresses count as one. */
export function ipBucket(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [start = "", end] = ip.split("::");
  const a = start ? start.split(":") : [];
  const b = end ? end.split(":") : [];
  const groups = end === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":");
}

/** Alerts the owner once per order. Carries no customer details: those stay in the dashboard. */
export async function notifyOwner(env: Env, id: number, origin: string): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  try {
    const order = await env.DB.prepare("SELECT id, total FROM orders WHERE id = ? AND notified_at IS NULL").bind(id).first<{ id: number; total: number }>();
    if (!order) return;
    const { results: items } = await env.DB.prepare("SELECT * FROM order_items WHERE order_id = ?").bind(id).all<OrderItem>();
    const lines = items.map((i) => [`${i.name} × ${i.qty}`, choiceText(i)].filter(Boolean).join("، ")).join("\n");
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: `طلب جديد #${order.id}\n${lines}\nالإجمالي: ${order.total} جنيه\n${env.SITE_URL || origin}/admin/orders/${order.id}`,
      }),
    });
    if (res.ok) await env.DB.prepare("UPDATE orders SET notified_at = ? WHERE id = ?").bind(Date.now(), id).run();
    else console.error("Telegram notification failed", res.status);
  } catch {
    // The error text can contain the bot token, so it is not logged.
    console.error("Telegram notification failed");
  }
}

/** Retries alerts that were missed because a request or Telegram failed. */
export async function resendAlerts(env: Env, now = Date.now()): Promise<void> {
  const { results } = await env.DB.prepare("SELECT id FROM orders WHERE notified_at IS NULL AND status = 'new' AND created_at < ? ORDER BY id LIMIT 20")
    .bind(now - 60_000).all<{ id: number }>();
  for (const { id } of results) await notifyOwner(env, id, "");
}

const KEEP_DAYS = 30;

export async function backup(env: Env, now = new Date()): Promise<string> {
  const tables = ["products", "shipping_rates", "orders", "order_items", "choices"];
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
