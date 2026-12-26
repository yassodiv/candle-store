import { readdirSync, readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import type { Env } from "../src/types.ts";

/** A throwaway local database and file store with the real schema. */
export async function testEnv() {
  const proxy = await getPlatformProxy<Env>({ persist: false });
  const sql = readdirSync("migrations").sort().map((f) => readFileSync(`migrations/${f}`, "utf8")).join("\n").replace(/--.*$/gm, "");
  for (const s of sql.split(";").map((x) => x.trim()).filter(Boolean)) await proxy.env.DB.prepare(s).run();
  return proxy;
}

export async function reset(db: D1Database) {
  await db.batch([
    "DELETE FROM order_items", "DELETE FROM orders", "DELETE FROM products", "DELETE FROM rate_hits", "DELETE FROM form_tokens",
    "UPDATE shipping_rates SET fee = NULL",
    "UPDATE shipping_rates SET fee = 60 WHERE governorate = 'القاهرة'",
    "INSERT INTO products (id,slug,name,price,stock) VALUES (1,'vanilla','فانيليا',250,5),(2,'oud','عود',300,1)",
    "INSERT INTO products (id,slug,name,price,stock,active) VALUES (3,'hidden','مخفي',100,5,0)",
  ].map((s) => db.prepare(s)));
}

export const newKey = () => crypto.randomUUID().replaceAll("-", "");

export const body = (over: Record<string, unknown> = {}) => ({
  key: newKey(), name: "عميل تجريبي", phone: "01000000000", governorate: "القاهرة",
  address: "شارع التجربة، عمارة 1، شقة 2", notes: "", items: [{ id: 1, qty: 2 }], expectedTotal: 560, ...over,
});
