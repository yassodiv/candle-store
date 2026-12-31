export type Env = {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  DEV_MODE?: string;
  SITE_URL?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
};

/** Stands in the place of a scent for a piece without a candle. The real scents are in the choices table. */
export const DECOR = "ديكور";
export const MATERIALS = ["كونكريت", "ريزن", "زجاج"];
export const INCLUDES = ["غطا", "طبق", "كوستر", "كارت"];

export type Product = {
  id: number; slug: string; name: string; scent: string; description: string;
  weight_g: number | null; burn_hours: number | null; price: number; stock: number;
  color: string; image_key: string | null; active: number; is_sample: number;
  material: string; includes: string; size: string; wick: string; ready_in: string; made_to_order: number;
};

export type Status = "new" | "confirmed" | "shipped" | "delivered" | "cancelled" | "returned";

export type Order = {
  id: number; key: string; fingerprint: string; name: string; phone: string; governorate: string; address: string;
  notes: string; subtotal: number; shipping: number; total: number; status: Status;
  created_at: number; updated_at: number; notified_at: number | null;
};

export type OrderItem = {
  order_id: number; product_id: number; name: string; unit_price: number; qty: number;
  scent: string; color: string; from_stock: number;
};
export type Choice = { kind: "scent" | "color"; name: string; tint: string; active: number; sort: number };

/** The color a customer gets without picking one from the list. */
export const AS_PHOTO = "زي الصورة";
export const choiceText = (c: { scent: string; color: string }) =>
  [c.scent && `الريحة: ${c.scent}`, c.color && `اللون: ${c.color}`].filter(Boolean).join("، ");
export type Rate = { governorate: string; fee: number | null; sort: number };
