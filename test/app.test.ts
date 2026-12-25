import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { cairoMonthStart, csvCell } from "../src/admin.ts";
import { isOwner } from "../src/auth.ts";
import { app } from "../src/index.ts";
import { backup, imageType } from "../src/services.ts";
import type { Env } from "../src/types.ts";
import { body, reset, testEnv } from "./helpers.ts";

let proxy: Awaited<ReturnType<typeof testEnv>>;
let env: Env;
const LIVE = "https://shop.example";
before(async () => { proxy = await testEnv(); env = { ...proxy.env, DEV_MODE: "1" }; });
beforeEach(() => reset(env.DB));
after(() => proxy.dispose());

const call = (url: string, init?: RequestInit, e = env) =>
  app.fetch(new Request(url.startsWith("http") ? url : `http://localhost${url}`, init), e, { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext);
const order = (b: unknown, e = env) => call("/api/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }, e);
const form = (url: string, data: Record<string, string | File>, origin = "http://localhost") => {
  const f = new FormData();
  for (const [k, v] of Object.entries(data)) f.set(k, v);
  return call(url, { method: "POST", body: f, headers: { origin } });
};

test("every dashboard path is closed without sign-in", async () => {
  const live = { ...env, DEV_MODE: undefined };
  for (const path of ["", "/orders/1001", "/orders.csv", "/products", "/products/new", "/products/1", "/shipping", "/nothing"]) {
    assert.equal((await call(`${LIVE}/admin${path}`, {}, live)).status, 403, path);
    assert.equal((await call(`${LIVE}/admin${path}`, {}, env)).status, 403, `${path}: dev mode opens localhost only`);
  }
  assert.equal((await call(`${LIVE}/admin/shipping`, { method: "POST" }, live)).status, 403);
});

test("sign-in accepts only a valid token for this site", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: "RS256" }] });
  const live = { ...env, DEV_MODE: undefined, ACCESS_TEAM_DOMAIN: "t.example", ACCESS_AUD: "aud" };
  const check = async (aud: string, exp: string, key = privateKey) => {
    const jwt = await new SignJWT({}).setProtectedHeader({ alg: "RS256" }).setIssuer("https://t.example").setAudience(aud).setExpirationTime(exp).sign(key);
    return isOwner(new Request(`${LIVE}/admin`, { headers: { "Cf-Access-Jwt-Assertion": jwt } }), live, keys);
  };
  assert.equal(await check("aud", "1h"), true);
  assert.equal(await check("other", "1h"), false);
  assert.equal(await check("aud", "-1h"), false);
  assert.equal(await check("aud", "1h", other.privateKey), false);
});

test("a customer order shows up in the dashboard, escaped", async () => {
  const res = await order(body({ name: "<script>alert(1)</script>" }));
  assert.equal(res.status, 201);
  const { id, url } = (await res.json()) as { id: number; url: string };
  assert.match(await (await call(url)).text(), new RegExp(`#${id}`));
  const page = await (await call(`/admin/orders/${id}`)).text();
  assert.ok(page.includes("&lt;script&gt;") && !page.includes("<script>alert"));
  assert.ok((await (await call("/admin")).text()).includes(`#${id}`));
});

test("orders are refused live when the bot check is not set up", async () => {
  assert.equal((await order(body(), { ...env, DEV_MODE: undefined })).status, 400);
});

test("a form posted from another site is refused", async () => {
  assert.equal((await form("/admin/shipping", { القاهرة: "1" }, "https://evil.example")).status, 403);
});

test("the owner can add a candle with a photo and change it", async () => {
  const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], "a.png");
  const add = await form("/admin/products/new", { name: "ياسمين", price: "٢٠٠", stock: "4", color: "#ffffff", active: "1", image: png });
  assert.equal(add.status, 303);
  const p = (await env.DB.prepare("SELECT * FROM products WHERE name = 'ياسمين'").first<Record<string, any>>())!;
  assert.deepEqual([p.price, p.stock, p.active], [200, 4, 1]);
  const img = await call(`/img/${p.image_key}`);
  assert.equal(img.headers.get("content-type"), "image/png");
  await img.arrayBuffer();
  assert.equal((await call(`/candles/${encodeURIComponent(p.slug)}`)).status, 200);
  assert.equal((await form(`/admin/products/${p.id}`, { name: "ياسمين", price: "210", stock: "-1" })).status, 303);
  const q = (await env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(p.id).first<Record<string, any>>())!;
  assert.deepEqual([q.price, q.stock, q.active, q.image_key], [210, 3, 0, p.image_key]);
});

test("wrong product data and fake images are refused", async () => {
  const bad = new File(["<svg onload=alert(1)>"], "a.png", { type: "image/png" });
  for (const over of [{ price: "0" }, { price: "abc" }, { name: "" }, { stock: "-99" }, { image: bad }] as Record<string, string | File>[]) {
    assert.equal((await form("/admin/products/1", { name: "x", price: "10", stock: "0", ...over })).status, 400);
  }
});

test("backups are saved but cannot be downloaded from the site", async () => {
  const key = await backup(env);
  assert.ok(JSON.parse(await (await env.MEDIA.get(key))!.text()).products.length);
  assert.equal((await call(`/img/${key}`)).status, 404);
});

test("small rules", () => {
  assert.equal(csvCell('=1+"a"'), `"'=1+""a"""`);
  assert.equal(imageType(new Uint8Array([0xff, 0xd8, 0xff])), "image/jpeg");
  assert.equal(new Date(cairoMonthStart(Date.UTC(2026, 11, 25))).toISOString(), "2026-11-30T22:00:00.000Z");
  assert.equal(new Date(cairoMonthStart(Date.UTC(2026, 6, 10))).toISOString(), "2026-06-30T21:00:00.000Z");
});
