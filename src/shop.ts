import { Hono } from "hono";
import { html, raw } from "hono/html";
import { createOrder, parseOrder } from "./orders.ts";
import { ipBucket, notifyOwner, passesBotCheck, sha256 } from "./services.ts";
import type { Env, Order, OrderItem, Product, Rate } from "./types.ts";
import { BRAND, heroArt, money, picture, shopPage } from "./ui.ts";

export const shop = new Hono<{ Bindings: Env }>();

const activeProducts = async (db: D1Database) =>
  (await db.prepare("SELECT * FROM products WHERE active = 1 ORDER BY stock = 0, id").all<Product>()).results;

const isDemo = (ps: Product[]) => ps.some((p) => p.is_sample);

const addButton = (p: Product) => p.stock > 0
  ? html`<button class="btn" type="button" data-add="${p.id}" data-name="${p.name}" aria-label="أضف للسلة: ${p.name}">أضف للسلة</button>`
  : html`<button class="btn" type="button" disabled aria-label="خلصت: ${p.name}">خلصت</button>`;

shop.get("/", async (c) => {
  const ps = await activeProducts(c.env.DB);
  return c.html(shopPage(BRAND, html`
<section class="hero"><div class="copy"><h1>الشمعة تنطفي،<br>والأثر يفضل.</h1>
<p>شموع معطرة معمولة بالإيد في مصر. اطلب من هنا وادفع لما توصلك.</p>
<a class="btn" href="#candles">شوف الشموع</a></div>${heroArt()}</section>
<section class="wrap" id="candles"><h2>الشموع</h2>
${ps.length ? html`<ul class="grid">${ps.map((p) => html`<li class="card" style="--c:${p.color}">
<a class="pic" href="/candles/${p.slug}">${picture(p)}</a>
<div class="row"><h3><a href="/candles/${p.slug}">${p.name}</a></h3><strong>${money(p.price)}</strong></div>
<p>${p.scent}</p>${addButton(p)}</li>`)}</ul>` : html`<p>الشموع بتتجهز دلوقتي. ارجع لنا قريب.</p>`}
</section>`, { demo: isDemo(ps) }));
});

shop.get("/candles/:slug", async (c) => {
  const p = await c.env.DB.prepare("SELECT * FROM products WHERE slug = ? AND active = 1").bind(c.req.param("slug")).first<Product>();
  if (!p) return c.notFound();
  return c.html(shopPage(p.name, html`<article class="product" style="--c:${p.color}">
<div class="pic">${picture(p, true)}</div>
<div class="info"><h1>${p.name}</h1><p class="lead">${p.scent}</p><p class="price">${money(p.price)}</p>
${p.stock > 0 && p.stock <= 3 ? html`<p class="low">فاضل ${p.stock} بس.</p>` : ""}
${addButton(p)}
<p class="desc">${p.description}</p>
<dl>${p.weight_g ? html`<div><dt>الوزن</dt><dd>${p.weight_g} جرام</dd></div>` : ""}
${p.burn_hours ? html`<div><dt>مدة الاحتراق</dt><dd>حوالي ${p.burn_hours} ساعة</dd></div>` : ""}
<div><dt>الدفع</dt><dd>عند الاستلام</dd></div></dl>
<p><a href="/safety">إزاي تستخدم الشمعة بأمان</a></p></div></article>`, { demo: !!p.is_sample }));
});

shop.get("/cart", async (c) => {
  const [ps, rates] = await Promise.all([
    activeProducts(c.env.DB),
    c.env.DB.prepare("SELECT * FROM shipping_rates WHERE fee IS NOT NULL ORDER BY sort").all<Rate>(),
  ]);
  const siteKey = c.env.TURNSTILE_SITE_KEY;
  return c.html(shopPage("السلة", html`<div class="wrap checkout"><h1>السلة</h1>
<noscript><p>الطلب محتاج JavaScript. فعّلها في المتصفح وحدّث الصفحة.</p></noscript>
<p class="error" role="alert" data-notice></p>
<p data-empty hidden>السلة فاضية. <a href="/#candles">اختار شمعة</a></p>
<div class="cols" data-filled hidden><section aria-label="الشموع المختارة"><ul class="lines" data-lines></ul>
<dl class="sum"><div><dt>الشموع</dt><dd data-subtotal></dd></div><div><dt>الشحن</dt><dd data-shipping></dd></div>
<div class="total"><dt>الإجمالي</dt><dd data-total></dd></div></dl></section>
<form data-order><h2>هنوصّلها فين؟</h2>
<label>الاسم<input name="name" autocomplete="name" required minlength="2" maxlength="80"></label>
<label>الموبايل<input name="phone" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" required placeholder="01xxxxxxxxx"></label>
<label>المحافظة<select name="governorate" required><option value="">اختار</option>
${rates.results.map((r) => html`<option data-fee="${r.fee}">${r.governorate}</option>`)}</select></label>
<label>العنوان بالتفصيل<textarea name="address" rows="3" autocomplete="street-address" required minlength="10" maxlength="400" placeholder="المنطقة، الشارع، رقم العمارة والشقة"></textarea></label>
<label>ملاحظات (اختياري)<textarea name="notes" rows="2" maxlength="400"></textarea></label>
${siteKey ? html`<div class="cf-turnstile" data-sitekey="${siteKey}" data-language="ar-eg"></div>` : ""}
<p class="error" role="alert" data-error></p>
<button class="btn wide">أكّد الطلب</button>
<p class="hint">الدفع عند الاستلام. هنكلمك نأكد الطلب قبل الشحن.</p></form></div></div>`, {
    demo: isDemo(ps),
    script: siteKey ? html`<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` : undefined,
  }));
});

shop.get("/api/catalog", async (c) => {
  const [ps, rates] = await Promise.all([
    activeProducts(c.env.DB),
    c.env.DB.prepare("SELECT governorate, fee FROM shipping_rates WHERE fee IS NOT NULL ORDER BY sort").all<Rate>(),
  ]);
  return c.json({ products: ps.map(({ id, name, price, stock }) => ({ id, name, price, stock })), rates: rates.results }, 200, { "cache-control": "no-store" });
});

shop.post("/api/orders", async (c) => {
  // A JSON body cannot be sent from another site without a CORS check, which this app never grants.
  if (!c.req.header("content-type")?.startsWith("application/json")) return c.json({ message: "الطلب مش مكتمل." }, 415);
  const text = await c.req.text();
  if (text.length > 10_000) return c.json({ message: "الطلب كبير زيادة." }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(text); } catch { return c.json({ message: "الطلب مش مكتمل." }, 400); }

  const input = parseOrder(body);
  if ("ok" in input) return c.json({ message: input.message }, input.status);
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  if (!(await passesBotCheck(c.env, body.turnstile, ip))) return c.json({ message: "مقدرناش نتأكد إنك مش روبوت. حدّث الصفحة وجرّب تاني." }, 400);

  const result = await createOrder(c.env.DB, input, await sha256(ipBucket(ip)));
  if (!result.ok) return c.json({ message: result.message, url: result.url }, result.status);
  c.executionCtx.waitUntil(notifyOwner(c.env, result.id, new URL(c.req.url).origin));
  return c.json({ id: result.id, url: `/thanks/${result.key}` }, 201);
});

shop.get("/thanks/:key", async (c) => {
  const o = await c.env.DB.prepare("SELECT * FROM orders WHERE key = ?").bind(c.req.param("key")).first<Order>();
  if (!o) return c.notFound();
  const { results: items } = await c.env.DB.prepare("SELECT * FROM order_items WHERE order_id = ?").bind(o.id).all<OrderItem>();
  c.header("cache-control", "no-store");
  return c.html(shopPage("طلبك وصل", html`<div class="wrap narrow"><h1>طلبك وصلنا</h1>
<p class="lead">رقم الطلب <b dir="ltr">#${o.id}</b></p>
<p>هنكلمك على الموبايل نأكد الطلب، وبعدها نشحنه. احتفظ برقم الطلب.</p>
<ul class="lines">${items.map((i) => html`<li><span>${i.name} × ${i.qty}</span><b>${money(i.unit_price * i.qty)}</b></li>`)}
<li><span>الشحن</span><b>${money(o.shipping)}</b></li></ul>
<p class="price">هتدفع عند الاستلام: ${money(o.total)}</p><a class="btn" href="/">ارجع للشموع</a></div>`));
});

const pages: Record<string, [string, string]> = {
  about: ["عن أثر", `<p class="lead">الأثر هو اللي بيفضل بعد ما الشمعة تنطفي: ريحة في المكان، وقعدة تفتكرها.</p>
<p>كل شمعة هنا بتتصب وبتتجهز بالإيد في مصر، بكميات صغيرة.</p>
<p>بتختار شمعتك وتكتب عنوانك، وإحنا بنكلمك نأكد الطلب ونشحنه لك. وبتدفع لما توصلك.</p>`],
  shipping: ["الشحن والاسترجاع", `<h2>الشحن</h2><p>سعر الشحن حسب المحافظة، وبيظهر لك قبل ما تأكد الطلب. بنكلمك الأول نأكد، وبعدها نشحن.</p>
<h2>الاسترجاع</h2><p>لو الشمعة وصلت مكسورة أو مش اللي طلبتها، كلمنا وهنبدلها أو نرجع لك فلوسك.</p>
<p>تقدر ترجع الشمعة خلال 14 يوم من الاستلام، بشرط تكون ما اتولعتش وفي تغليفها.</p>`],
  privacy: ["الخصوصية", `<p>بناخد اسمك ورقمك وعنوانك عشان نأكد طلبك ونوصّله، ومش بنبيع بياناتك لحد.</p>
<p>شركة الشحن بتاخد البيانات اللي محتاجاها للتوصيل بس.</p>
<p>السلة محفوظة على جهازك إنت. ولو عايز تمسح بيانات طلب قديم، كلمنا.</p>`],
  safety: ["أمان الشموع", `<ul><li>ماتسيبش الشمعة والعة لوحدها أبدًا.</li><li>خليها بعيد عن الأطفال والحيوانات والستاير وأي حاجة بتولع.</li>
<li>حطها على سطح ثابت بيستحمل الحرارة، وبعيد عن الهوا.</li><li>قص الفتيل لحوالي نص سنتي قبل كل مرة.</li>
<li>أول مرة، سيبها لحد ما السطح كله يسيح، عشان تسيح بالتساوي بعد كده.</li><li>ماتولعهاش أكتر من 4 ساعات متواصلة.</li>
<li>وقّف استخدامها لما يفضل حوالي سنتي شمع في القاع.</li><li>ماتنقلهاش وهي والعة أو الشمع لسه سايح، وماتطفيهاش بمية.</li></ul>`],
};
for (const [path, [title, content]] of Object.entries(pages)) {
  shop.get(`/${path}`, (c) => c.html(shopPage(title, html`<div class="wrap narrow prose"><h1>${title}</h1>${raw(content)}</div>`)));
}

shop.get("/img/products/:file{[0-9a-f]{32}}", async (c) => {
  const obj = await c.env.MEDIA.get(`products/${c.req.param("file")}`);
  if (!obj) return c.notFound();
  return c.body(obj.body as ReadableStream, 200, {
    "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
    "cache-control": "public, max-age=31536000, immutable",
  });
});
