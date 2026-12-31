import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { cairoMonthStart, csvCell } from "../src/admin.ts";
import { isOwner } from "../src/auth.ts";
import { app } from "../src/index.ts";
import { backup, imageType, ipBucket, notifyOwner, resendAlerts } from "../src/services.ts";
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
  for (const [k, v] of Object.entries({ token: crypto.randomUUID(), ...data })) f.set(k, v);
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
  const add = await form("/admin/products/new", { name: "ياسمين", scent: "الورد", price: "٢٠٠", stock: "4", color: "#ffffff", active: "1", image: png });
  assert.equal(add.status, 303);
  const p = (await env.DB.prepare("SELECT * FROM products WHERE name = 'ياسمين'").first<Record<string, any>>())!;
  assert.deepEqual([p.price, p.stock, p.active], [200, 4, 1]);
  const img = await call(`/img/${p.image_key}`);
  assert.equal(img.headers.get("content-type"), "image/png");
  await img.arrayBuffer();
  assert.equal((await call(`/candles/${encodeURIComponent(p.slug)}`)).status, 200);
  assert.equal((await form(`/admin/products/${p.id}`, { name: "ياسمين", scent: "الورد", price: "210", stock: "-1" })).status, 303);
  const q = (await env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(p.id).first<Record<string, any>>())!;
  assert.deepEqual([q.price, q.stock, q.active, q.image_key], [210, 3, 0, p.image_key]);
});

test("wrong product data and fake images are refused", async () => {
  const bad = new File(["<svg onload=alert(1)>"], "a.png", { type: "image/png" });
  for (const over of [{ price: "0" }, { price: "abc" }, { name: "" }, { stock: "-99" }, { image: bad }, { scent: "" }, { scent: "نعناع" }, { material: "خشب" }, { includes: "شنطة" }] as Record<string, string | File>[]) {
    assert.equal((await form("/admin/products/1", { name: "x", scent: "العود", price: "10", stock: "0", ...over })).status, 400, JSON.stringify(over));
  }
});

test("a piece keeps its scent, material and what comes with it", async () => {
  const f = new FormData();
  for (const [k, v] of [["token", crypto.randomUUID()], ["name", "الكحلي"], ["price", "450"], ["scent", "الورد"], ["material", "كونكريت"], ["includes", "طبق"], ["includes", "غطا"]] as const) f.append(k, v);
  assert.equal((await call("/admin/products/new", { method: "POST", body: f, headers: { origin: "http://localhost" } })).status, 303);
  const p = (await env.DB.prepare("SELECT * FROM products WHERE name = 'الكحلي'").first<Record<string, any>>())!;
  assert.deepEqual([p.scent, p.material, p.includes], ["الورد", "كونكريت", "غطا، طبق"]);
  const page = await (await call(`/admin/products/${p.id}`)).text();
  assert.ok(page.includes("<option selected>الورد") && page.includes("<option selected>كونكريت"));
  assert.ok(page.includes('value="غطا" checked') && page.includes('value="طبق" checked') && !page.includes('value="كوستر" checked'));
  assert.equal((await form(`/admin/products/${p.id}`, { name: "الكحلي", scent: "ديكور", price: "450" })).status, 303);
  const q = (await env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(p.id).first<Record<string, any>>())!;
  assert.deepEqual([q.scent, q.material, q.includes], ["ديكور", "", ""]);
});

test("glass, a card, size, wick and preparation time can be set and changed from the dashboard", async () => {
  const f = { name: "روك", scent: "العود", price: "499", stock: "2", material: "زجاج", includes: "كارت", size: "8 × 9 سم", wick: "فتيل قطن واحد", ready_in: "من يومين لأسبوع", active: "1" };
  assert.equal((await form("/admin/products/new", f)).status, 303);
  const p = (await env.DB.prepare("SELECT * FROM products WHERE name = 'روك'").first<Record<string, any>>())!;
  assert.deepEqual([p.material, p.includes, p.size, p.wick, p.ready_in], ["زجاج", "كارت", "8 × 9 سم", "فتيل قطن واحد", "من يومين لأسبوع"]);
  const shown = await piece(p.slug);
  for (const part of ["<dt>الكوباية</dt><dd>زجاج</dd>", "<dt>المقاس</dt><dd>8 × 9 سم</dd>", "<dt>الفتيل</dt><dd>فتيل قطن واحد</dd>", "<dt>التجهيز</dt><dd>من يومين لأسبوع</dd>"]) assert.ok(shown.includes(part), part);
  assert.equal((await form(`/admin/products/${p.id}`, { ...f, stock: "0", size: "10 × 10 سم", wick: "" })).status, 303);
  const edit = await (await call(`/admin/products/${p.id}`)).text();
  assert.ok(edit.includes('value="10 × 10 سم"') && edit.includes('value="من يومين لأسبوع"') && !edit.includes('value="فتيل قطن واحد"'));
  assert.ok(!(await piece(p.slug)).includes("<dt>الفتيل</dt>"));
});

test("backups are saved but cannot be downloaded from the site", async () => {
  const key = await backup(env);
  assert.ok(JSON.parse(await (await env.MEDIA.get(key))!.text()).products.length);
  assert.equal((await call(`/img/${key}`)).status, 404);
});

test("pressing save twice changes the stock once and adds one candle", async () => {
  const again = { name: "فانيليا", scent: "الفانيليا", price: "250", stock: "10", token: crypto.randomUUID() };
  assert.deepEqual((await Promise.all([form("/admin/products/1", again), form("/admin/products/1", again)])).map((r) => r.status), [303, 303]);
  assert.equal((await env.DB.prepare("SELECT stock FROM products WHERE id = 1").first<{ stock: number }>())!.stock, 15);
  const add = { name: "جديدة", scent: "العود", price: "100", stock: "1", token: crypto.randomUUID() };
  await form("/admin/products/new", add);
  await form("/admin/products/new", add);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM products WHERE name = 'جديدة'").first<{ n: number }>())!.n, 1);
});

test("a mistake in a dashboard form keeps what was typed", async () => {
  const product = await (await form("/admin/products/new", { name: "x", scent: "العود", material: "ريزن", includes: "طبق", price: "250.5", stock: "20" })).text();
  assert.ok(product.includes('value="250.5"') && product.includes('value="20"'));
  assert.ok(product.includes('<option selected>العود') && product.includes('<option selected>ريزن') && product.includes('value="طبق" checked'));
  const res = await form("/admin/shipping", { القاهرة: "75.5", الجيزة: "65" });
  assert.equal(res.status, 400);
  const page = await res.text();
  assert.ok(page.includes('value="75.5"') && page.includes('value="65"') && page.includes("راجع: القاهرة."));
  assert.equal((await env.DB.prepare("SELECT fee FROM shipping_rates WHERE governorate = 'القاهرة'").first<{ fee: number }>())!.fee, 60);
});

test("sales are counted in the month they are delivered", async () => {
  const { id } = (await (await order(body())).json()) as { id: number };
  await env.DB.prepare("UPDATE orders SET status = 'delivered', created_at = ? WHERE id = ?").bind(Date.now() - 40 * 86_400_000, id).run();
  assert.ok((await (await call("/admin")).text()).includes("500 جنيه"));
});

test("a missed Telegram alert is sent later, once, without customer details", async () => {
  const { id } = (await (await order(body())).json()) as { id: number };
  await env.DB.prepare("UPDATE orders SET created_at = 0 WHERE id = ?").bind(id).run();
  const tg = { ...env, TELEGRAM_BOT_TOKEN: "test", TELEGRAM_CHAT_ID: "1", SITE_URL: LIVE };
  const real = globalThis.fetch;
  const sent: string[] = [];
  let up = false;
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => { sent.push(String(init.body)); return new Response("", { status: up ? 200 : 500 }); }) as typeof fetch;
  try {
    await notifyOwner(tg, id, LIVE);
    up = true;
    await resendAlerts(tg);
    await resendAlerts(tg);
  } finally { globalThis.fetch = real; }
  assert.equal(sent.length, 2);
  assert.ok(sent[1]!.includes(`${LIVE}/admin/orders/${id}`) && !sent[1]!.includes("عميل") && !sent[1]!.includes("0100"));
});

test("dashboard forms work in older browsers and can reach the sign-in page", async () => {
  const res = await call("/admin", {}, { ...env, ACCESS_TEAM_DOMAIN: "t.example" });
  assert.equal(res.headers.get("referrer-policy"), "same-origin");
  assert.match(res.headers.get("content-security-policy")!, /form-action 'self' https:\/\/t\.example/);
  assert.equal((await call("/admin/ping")).status, 204);
});

test("small rules", () => {
  assert.equal(ipBucket("203.0.113.9"), "203.0.113.9");
  assert.equal(ipBucket("2001:db8:0:1::5"), ipBucket("2001:0db8::1:9:9:9:9"));
  assert.notEqual(ipBucket("2001:db8:0:1::5"), ipBucket("2001:db8:0:2::5"));
  assert.equal(csvCell('=1+"a"'), `"'=1+""a"""`);
  assert.equal(imageType(new Uint8Array([0xff, 0xd8, 0xff])), "image/jpeg");
  assert.equal(new Date(cairoMonthStart(Date.UTC(2026, 11, 25))).toISOString(), "2026-11-30T22:00:00.000Z");
  assert.equal(new Date(cairoMonthStart(Date.UTC(2026, 6, 10))).toISOString(), "2026-06-30T21:00:00.000Z");
});

test("every link, image and font the shop points to exists", async () => {
  const found = async (path: string) => existsSync(`public${path}`) || (await call(path)).status === 200;
  for (const page of ["/", "/about", "/cart", "/candles/vanilla", "/no-such-page"]) {
    const text = await (await call(page)).text();
    const paths = [...text.matchAll(/(?:href|src)="(\/[^"#]*)/g)].map((m) => m[1]!);
    assert.ok(paths.length > 8, page);
    for (const path of new Set(paths)) assert.ok(await found(path), `${page} -> ${path}`);
  }
  for (const css of ["shop", "admin"]) {
    const text = readFileSync(`public/${css}.css`, "utf8");
    for (const [, path] of text.matchAll(/url\((\/[^)]+)\)/g)) assert.ok(await found(path!), `${css}.css -> ${path}`);
    assert.ok(text.includes("Markazi Text") && !text.includes("Reem Kufi"), `${css}.css heading font`);
  }
});

test("the phone menu button controls the site links, which the footer repeats", async () => {
  const text = await (await call("/about")).text();
  assert.match(text, /<button class="menu"[^>]*aria-expanded="false"[^>]*aria-controls="links"/);
  assert.match(text, /<nav id="links"/);
  const footer = text.slice(text.indexOf("<footer"));
  for (const path of ["/#candles", "/about", "/safety", "/shipping", "/privacy"]) assert.ok(footer.includes(`href="${path}"`), path);
});

/** Home page with one rose candle, one oud candle and one decor piece. */
const homePieces = () => env.DB.batch([
  "DELETE FROM products",
  "INSERT INTO products (id,slug,name,price,stock,scent,material,includes) VALUES (1,'navy','الكحلي',450,5,'الورد','كونكريت','غطا، طبق'),(2,'terra','الطوبي',480,5,'العود','',''),(3,'tray','الطبق الأزرق',180,5,'ديكور','ريزن','')",
  "INSERT INTO products (id,slug,name,price,stock,scent,active) VALUES (4,'gone','القديمة',100,5,'الفانيليا',0)",
].map((s) => env.DB.prepare(s)));
const home = async (scent?: string) => (await call(scent === undefined ? "/" : `/?scent=${encodeURIComponent(scent)}`)).text();
const names = (page: string) => [...page.matchAll(/<h3><a href="\/candles\/[^"]+">([^<]+)/g)].map((m) => m[1]);

test("the home page filters pieces by scent with plain links", async () => {
  await homePieces();
  assert.deepEqual(names(await home()), ["الكحلي", "الطوبي", "الطبق الأزرق"]);
  const rose = await home("الورد");
  assert.deepEqual(names(rose), ["الكحلي"]);
  assert.ok(rose.includes("الورد: قطعة واحدة"));
  assert.match(rose, /href="\/#candles"[^>]*aria-current="true"/, "the chosen scent links back to all pieces");
  assert.deepEqual(names(await home("ديكور")), ["الطبق الأزرق"]);
});

test("only scents that have a piece on sale are offered", async () => {
  await homePieces();
  const offered = [...(await home()).matchAll(/data-filter="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(offered, ["الورد", "العود", "ديكور"]);
});

test("an unknown scent shows every piece, and a sold-off scent says so", async () => {
  await homePieces();
  const odd = await home('"><script>x</script>');
  assert.equal(names(odd).length, 3);
  assert.ok(!odd.includes("<script>x"));
  const none = await home("الفانيليا");
  assert.equal(names(none).length, 0);
  assert.ok(none.includes("مفيش قطع بريحة الفانيليا دلوقتي"));
});

test("a card says what the piece is made of and what comes with it", async () => {
  await homePieces();
  const page = await home();
  assert.ok(page.includes("كونكريت، ومعاها غطا وطبق"));
  assert.ok(page.includes("قطعة ديكور"));
});

test("the menu links lead to sections that exist on the home page", async () => {
  const page = await home();
  const targets = new Set([...page.matchAll(/href="\/#([^"]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...targets].sort(), ["candles", "materials", "questions"]);
  for (const id of targets) assert.ok(page.includes(`id="${id}"`), id);
  for (const [, src] of page.matchAll(/src="(\/art\/[^"]+)"/g)) assert.ok(existsSync(`public${src}`), src);
});

const piece = async (slug: string) => (await call(`/candles/${slug}`)).text();

test("a candle page shows its scent print, material and lotion steps", async () => {
  await homePieces();
  await env.DB.prepare("UPDATE products SET weight_g = 220, burn_hours = 40 WHERE id = 1").run();
  const page = await piece("navy");
  for (const part of ["ريحة الورد", "/art/print-rose.webp", "كونكريت، ومعاها غطا وطبق", "<dt>الكوباية</dt><dd>كونكريت</dd>", "220 جرام", "من الشمعة للّوشن", "جرّبه على حتة صغيرة"]) assert.ok(page.includes(part), part);
});

test("a decor page has no candle advice, and missing details are left out", async () => {
  await homePieces();
  const tray = await piece("tray");
  assert.ok(tray.includes("قطعة ديكور") && tray.includes("<dt>الخامة</dt><dd>ريزن</dd>"));
  for (const part of ["للّوشن", "<dt>الشمع</dt>", "<dt>الوزن</dt>", 'class="print"', "/safety\">إزاي"]) assert.ok(!tray.includes(part), part);
  assert.ok(!(await piece("terra")).includes("<dt>الكوباية</dt>"));
});

test("a piece page lists shipping only for governorates with a price", async () => {
  await homePieces();
  const page = await piece("navy");
  assert.deepEqual([...page.matchAll(/<option data-fee="(\d+)">([^<]+)/g)].map((m) => [m[1], m[2]]), [["60", "القاهرة"]]);
  await env.DB.prepare("UPDATE shipping_rates SET fee = NULL").run();
  assert.ok(!(await piece("navy")).includes("data-gov"));
});

test("a sold-out piece cannot be added and has no buy bar", async () => {
  await homePieces();
  assert.match(await piece("navy"), /class="bar"/);
  await env.DB.prepare("UPDATE products SET stock = 0 WHERE id = 1").run();
  const page = await piece("navy");
  assert.ok(page.includes("خلصت: الكحلي") && !page.includes('class="bar"') && !page.includes('data-add="1"') && !page.includes("data-q="));
});

test("a piece page offers other pieces, same scent first, never itself", async () => {
  await homePieces();
  await env.DB.prepare("INSERT INTO products (id,slug,name,price,stock,scent) VALUES (9,'marble','أم عروق',400,5,'الورد')").run();
  assert.deepEqual(names(await piece("navy")), ["أم عروق", "الطوبي", "الطبق الأزرق"]);
  await env.DB.prepare("DELETE FROM products WHERE id <> 1").run();
  assert.ok(!(await piece("navy")).includes("قطع تانية"));
});

test("the cart data has a picture, a link and a scent for each piece", async () => {
  await homePieces();
  await env.DB.prepare("UPDATE products SET image_key = 'products/abc' WHERE id = 2").run();
  const { products } = (await (await call("/api/catalog")).json()) as { products: Record<string, unknown>[] };
  const { id, slug, scent, image } = products[0]!;
  assert.deepEqual({ id, slug, scent, image }, { id: 1, slug: "navy", scent: "الورد", image: "/art/print-rose.webp" });
  assert.equal(products[1]!.image, "/img/products/abc");
});

const live = () => ({ ...env, SITE_URL: `${LIVE}/` });
const liveText = async (path: string) => (await call(path, {}, live())).text();
const meta = (page: string, name: string) => page.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1];
const canonical = (page: string) => page.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
const data = (page: string) => [...page.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]!)) as Record<string, any>[];

test("each public page has its own title, description and address on the live domain", async () => {
  await homePieces();
  const seen = new Set<string>();
  for (const path of ["/", "/candles/navy", "/candles/tray", "/about", "/shipping", "/privacy", "/safety"]) {
    const page = await liveText(path);
    const title = page.match(/<title>([^<]+)/)![1]!, text = meta(page, "description")!;
    assert.ok(text.length >= 40 && text.length <= 160, `${path}: ${text.length}`);
    assert.ok(!seen.has(title) && !seen.has(text), path);
    seen.add(title).add(text);
    assert.equal(canonical(page), LIVE + path);
    assert.equal(meta(page, "og:url"), LIVE + path);
    assert.equal(meta(page, "og:image"), `${LIVE}/share.jpg`);
    assert.equal(meta(page, "robots"), undefined, path);
  }
  assert.ok(existsSync("public/share.jpg"));
});

test("a piece title says what the piece is", async () => {
  await homePieces();
  assert.ok((await liveText("/candles/navy")).includes("<title>الكحلي، شمعة بريحة الورد | أثر</title>"));
  assert.ok((await liveText("/candles/tray")).includes("<title>الطبق الأزرق، قطعة ديكور | أثر</title>"));
});

test("a filtered list points search engines to the home page", async () => {
  await homePieces();
  assert.equal(canonical(await liveText(`/?scent=${encodeURIComponent("الورد")}`)), `${LIVE}/`);
});

test("the cart, orders, errors and sample pieces stay out of search", async () => {
  await homePieces();
  const { url } = (await (await order(body({ items: [{ id: 1, qty: 1 }], expectedTotal: 510 }))).json()) as { url: string };
  for (const path of ["/cart", url, "/no-such-page"]) {
    const page = await liveText(path);
    assert.equal(meta(page, "robots"), "noindex", path);
    assert.equal(canonical(page), undefined, path);
  }
  await env.DB.prepare("UPDATE products SET is_sample = 1 WHERE id = 1").run();
  assert.equal(meta(await liveText("/candles/navy"), "robots"), "noindex");
  assert.equal(meta(await liveText("/"), "robots"), "noindex");
  assert.ok(!(await liveText("/sitemap.xml")).includes("navy"));
});

test("a piece gives search engines its price, stock and photo", async () => {
  await homePieces();
  await env.DB.prepare("UPDATE products SET image_key = 'products/abc', weight_g = 220, name = 'x</script><b>' WHERE id = 1").run();
  const page = await liveText("/candles/navy");
  const product = data(page).find((x) => x["@type"] === "Product")!;
  assert.equal(product.name, "x</script><b>");
  assert.equal(product.image, `${LIVE}/img/products/abc`);
  assert.equal(meta(page, "og:image"), `${LIVE}/img/products/abc`);
  assert.deepEqual([product.offers.price, product.offers.priceCurrency, product.offers.availability, product.offers.url], [450, "EGP", "https://schema.org/InStock", `${LIVE}/candles/navy`]);
  await env.DB.prepare("UPDATE products SET stock = 0 WHERE id = 2").run();
  const sold = data(await liveText("/candles/terra")).find((x) => x["@type"] === "Product")!;
  assert.equal(sold.offers.availability, "https://schema.org/OutOfStock");
  assert.ok(!("image" in sold) && !("material" in sold), "missing details are left out");
});

test("robots.txt and the sitemap list the pages on sale", async () => {
  await homePieces();
  await env.DB.prepare("UPDATE products SET slug = 'الكحلي-1a2b' WHERE id = 1").run();
  const robots = await liveText("/robots.txt");
  assert.ok(robots.includes("Disallow: /admin") && robots.includes(`Sitemap: ${LIVE}/sitemap.xml`));
  const res = await call("/sitemap.xml", {}, live());
  assert.match(res.headers.get("content-type")!, /xml/);
  const urls = [...(await res.text()).matchAll(/<loc>([^<]+)/g)].map((m) => m[1]!);
  assert.deepEqual(urls, [...["/", "/about", "/shipping", "/privacy", "/safety"], `/candles/${encodeURIComponent("الكحلي-1a2b")}`, "/candles/terra", "/candles/tray"].map((p) => LIVE + p));
  for (const url of urls) {
    const page = await call(url, {}, live());
    assert.equal(page.status, 200, url);
    assert.equal(canonical(await page.text()), url);
  }
});

const madePieces = async () => {
  await homePieces();
  await env.DB.batch(["UPDATE choices SET active = 1", "UPDATE products SET made_to_order = 1, stock = 0 WHERE id IN (1, 3)"].map((q) => env.DB.prepare(q)));
};

test("a made-to-order candle is on sale without stock and offers every scent and color", async () => {
  await madePieces();
  const page = await piece("navy");
  for (const part of ['name="scent" value="الورد" checked', 'name="scent" value="العود"', 'name="color" value="زي الصورة" checked', 'name="color" value="نبيتي"', "data-add="]) assert.ok(page.includes(part), part);
  assert.ok(!page.includes("خلصت") && !page.includes("فاضل"));
  const asked = await (await call(`/candles/navy?scent=${encodeURIComponent("العود")}`)).text();
  assert.ok(asked.includes('name="scent" value="العود" checked'));
  const tray = await piece("tray");
  assert.ok(tray.includes('name="color"') && !tray.includes('name="scent"'));
  assert.ok(!(await piece("terra")).includes('name="color"'), "a ready piece has nothing to choose");
});

test("home sends made-to-order pieces to their page, and every scent finds them", async () => {
  await madePieces();
  const page = await home();
  assert.ok(page.includes('href="/candles/navy">اختار ريحتها ولونها') && page.includes('href="/candles/tray">اختار لونها'));
  assert.ok(page.includes('data-filter="الفانيليا"'));
  const vanilla = await home("الفانيليا");
  assert.deepEqual(names(vanilla), ["الكحلي"]);
  assert.ok(vanilla.includes(`href="/candles/navy?scent=${encodeURIComponent("الفانيليا")}">اختار`));
});

test("the choice reaches the thank-you page, the dashboard, the CSV and the Telegram alert", async () => {
  await madePieces();
  await env.DB.prepare("UPDATE shipping_rates SET fee = 60 WHERE governorate = 'القاهرة'").run();
  const res = await order(body({ items: [{ id: 1, qty: 1, scent: "العود", color: "نبيتي" }], expectedTotal: 510 }));
  assert.equal(res.status, 201);
  const { id, url } = await res.json() as { id: number; url: string };
  const text = "الريحة: العود، اللون: نبيتي";
  const real = globalThis.fetch;
  let sent = "";
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => { sent = String(init.body); return new Response(""); }) as typeof fetch;
  try { await notifyOwner({ ...env, TELEGRAM_BOT_TOKEN: "test", TELEGRAM_CHAT_ID: "1" }, id, LIVE); } finally { globalThis.fetch = real; }
  assert.ok(sent.includes(text));
  for (const path of [url, `/admin/orders/${id}`, "/admin/orders.csv"]) assert.ok((await (await call(path)).text()).includes(text), path);
});

test("the owner adds and hides scents and colors, and cannot hide every scent", async () => {
  await madePieces();
  const keep = { "scent:الورد": "1", "color:أسود": "1", "tint:أسود": "#111111" };
  assert.equal((await form("/admin/choices", { ...keep, new_scent: "لافندر", new_color: "موف", new_tint: "#8866aa" })).status, 303);
  const page = await piece("navy");
  assert.ok(page.includes('value="لافندر"') && page.includes('value="موف"') && page.includes("#8866aa"));
  assert.ok(!page.includes('value="العود"') && !page.includes('value="نبيتي"'));
  assert.ok((await (await call("/admin/choices")).text()).includes("العود"), "a hidden one can be shown again");
  for (const bad of [{ new_scent: "ديكور" }, { new_scent: "الورد" }, { new_color: "زي الصورة" }, { new_color: "a|b" }] as Record<string, string>[]) assert.equal((await form("/admin/choices", { ...keep, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await form("/admin/choices", {})).status, 400);
  await env.DB.batch(["DELETE FROM choices WHERE name IN ('لافندر','موف')", "UPDATE choices SET active = 1"].map((q) => env.DB.prepare(q)));
});

test("the owner marks a piece as made to order", async () => {
  await homePieces();
  const f = { name: "الكحلي", scent: "الورد", price: "450", stock: "0", active: "1" };
  assert.equal((await form("/admin/products/1", { ...f, made_to_order: "1" })).status, 303);
  assert.ok((await piece("navy")).includes('name="color"'));
  assert.ok((await (await call("/admin/products")).text()).includes("بالأوردر"));
  await form("/admin/products/1", f);
  assert.ok(!(await piece("navy")).includes('name="color"'));
});
