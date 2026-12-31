import { Hono } from "hono";
import type { Context } from "hono";
import { html, raw } from "hono/html";
import { createOrder, MAX_QTY, parseOrder } from "./orders.ts";
import { ipBucket, notifyOwner, passesBotCheck, sha256 } from "./services.ts";
import { AS_PHOTO, choiceText, DECOR } from "./types.ts";
import type { Choice, Env, Order, OrderItem, Product, Rate } from "./types.ts";
import { BRAND, money, picture, shopPage } from "./ui.ts";
import type { Search } from "./ui.ts";

export const shop = new Hono<{ Bindings: Env }>();

const activeProducts = async (db: D1Database) =>
  (await db.prepare("SELECT * FROM products WHERE active = 1 ORDER BY made_to_order = 0 AND stock = 0, id").all<Product>()).results;

/** What customers can pick from, in the owner's order. */
const activeChoices = async (db: D1Database) =>
  (await db.prepare("SELECT * FROM choices WHERE active = 1 ORDER BY sort, rowid").all<Choice>()).results;
const namesOf = (list: Choice[], kind: Choice["kind"]) => list.filter((x) => x.kind === kind).map((x) => x.name);

/** How many can go in one order now. A made-to-order piece never runs out. */
const available = (p: Product) => p.made_to_order ? MAX_QTY : p.stock;
/** A candle that is made with any scent the customer picks. */
const anyScent = (p: Product) => !!p.made_to_order && p.scent !== DECOR;

const shippingRates = async (db: D1Database) =>
  (await db.prepare("SELECT * FROM shipping_rates WHERE fee IS NOT NULL ORDER BY sort").all<Rate>()).results;

const rateOptions = (rates: Rate[]) => rates.map((r) => html`<option data-fee="${r.fee}">${r.governorate}</option>`);

/** The live address when it is set, so that copies on other addresses still point to it. */
const siteOrigin = (c: Context<{ Bindings: Env }>) => (c.env.SITE_URL || new URL(c.req.url).origin).replace(/\/+$/, "");

const isDemo = (ps: Product[]) => ps.some((p) => p.is_sample);

const addButton = (p: Product) => available(p) > 0
  ? html`<button class="btn" type="button" data-add="${p.id}" data-name="${p.name}" data-stock="${available(p)}" ${p.made_to_order ? raw("data-made") : ""} aria-label="ضيف للسلة: ${p.name}">ضيف للسلة</button>`
  : html`<button class="btn" type="button" disabled aria-label="خلصت: ${p.name}">خلصت</button>`;

const PRINTS: Record<string, string> = {
  "التوت البري": "berry", "التوت المسكّر": "sweet", "الفانيليا": "vanilla", "الورد": "rose", "العود": "oud", [DECOR]: "dry",
};
const count = (n: number) => n === 1 ? "قطعة واحدة" : n === 2 ? "قطعتين" : n >= 3 && n <= 10 ? `${n} قطع` : `${n} قطعة`;

/** What a piece is made of and what comes with it, or nothing until the owner fills it in. */
const madeOf = (p: Product) =>
  [p.material, p.includes && `${p.material ? "ومعاها" : "معاها"} ${p.includes.split("، ").join(" و")}`].filter(Boolean).join("، ");

/** On a card, a made-to-order piece leads to its page, where the choice is made. */
const cardButton = (p: Product, scent: string) => p.made_to_order
  ? html`<a class="btn" href="/candles/${p.slug}${scent && anyScent(p) ? `?scent=${encodeURIComponent(scent)}` : ""}">${anyScent(p) ? "اختار ريحتها ولونها" : "اختار لونها"}</a>` : addButton(p);

const card = (p: Product, scent = "") => html`<li class="card" style="--c:${p.color}">
<a class="pic" href="/candles/${p.slug}" tabindex="-1" aria-hidden="true">${picture(p)}</a>
<h3><a href="/candles/${p.slug}">${p.name}</a></h3>
<p class="scent">${p.scent === DECOR ? "قطعة ديكور" : p.made_to_order ? "بالريحة اللي تختارها" : p.scent}</p>${madeOf(p) ? html`<p class="made">${madeOf(p)}</p>` : ""}
<div class="buy"><strong>${money(p.price)}</strong>${cardButton(p, scent)}</div></li>`;

/** The scent links are real pages. shop.js only swaps the data-part areas so the page does not reload. */
function pieces(all: Product[], scents: string[], scent: string) {
  const has = (p: Product, s: string) => p.scent === s || (anyScent(p) && s !== DECOR);
  const shown = scent ? all.filter((p) => has(p, scent)) : all;
  const none = scent === DECOR ? "مفيش قطع ديكور دلوقتي." : `مفيش قطع بريحة ${scent} دلوقتي.`;
  return html`<section class="wrap" id="candles"><div class="head">${all.some(anyScent) ? html`<h2>اختار ريحتك</h2><p>بنعملهالك بالريحة واللون اللي تختارهم. ابدأ بالريحة، أو انزل شوف القطع.</p>` : html`<h2>كل قطعة بريحتها</h2><p>اختار ريحة تشوف قطعها، أو انزل شوفهم كلهم.</p>`}</div>
<ul class="scents" aria-label="اعرض القطع حسب الريحة" data-part="scents">${scents.filter((s) => all.some((p) => has(p, s))).map((s) => html`<li>
<a href="${s === scent ? "/" : `/?scent=${encodeURIComponent(s)}`}#candles" data-filter="${s}" ${s === scent ? raw('aria-current="true"') : ""}><img src="/art/print-${PRINTS[s] ?? "dry"}.webp" alt="" width="800" height="1000" loading="lazy"><span>${s}</span></a></li>`)}</ul>
<div class="found"><p role="status" data-part="found">${!scent ? `كل القطع: ${all.length}` : shown.length ? `${scent}: ${count(shown.length)}` : none}</p>
<p data-part="all">${scent ? html`<a href="/#candles" data-filter="">اعرض الكل</a>` : ""}</p></div>
<div data-part="pieces">${shown.length ? html`<ul class="grid">${shown.map((p) => card(p, scent))}${scent ? "" : html`<li class="say"><h3>كله مصبوب بالإيد، حتى الكوستر</h3><p>فهتلاقي كل قطعة مختلفة شوية عن أختها.</p></li>`}</ul>` : ""}</div></section>`;
}

const HERO = html`<section class="hero" data-hero><div class="copy"><h1><span>الشمعة تنطفي،</span> <span>والأثر يفضل</span></h1>
<p>شموع من صويا وشمع عسل طبيعي 100%، معمولة بالإيد. والكوباية تفضل معاك بعد ما الشمعة تخلص.</p>
<div class="acts"><a class="btn" href="#candles">شوف القطع</a><button class="btn ghost" type="button" data-snuff>اطفي الشمعة</button></div></div>
<div class="stage"><img class="photo" src="/art/hero-out.jpg" alt="" width="853" height="855"><img class="photo lit" src="/art/hero-lit.jpg" alt="شمعة خضرا مضلعة على طبق أخضر في الضلمة" width="853" height="855" fetchpriority="high">
<img class="smoke" src="/art/smoke.webp" alt="" width="900" height="1300"><i class="coal"></i><div class="flame" data-flame></div></div></section>`;

const STORY = html`<section class="after"><div class="wrap"><h2>بعد ما تنطفي، بيفضل تلات حاجات</h2><ul class="traces">
<li><div class="im"><img src="/art/trace-room.jpg" alt="شمعة في كوباية مدورة بعروق وردي" width="747" height="747" loading="lazy"></div><h3>في المكان</h3><p>الريحة تفضل في الأوضة.</p></li>
<li><div class="im"><img class="close" src="/art/trace-skin.jpg" alt="سطح الشمع عن قرب" width="1024" height="1024" loading="lazy"></div><h3>على بشرتك</h3><p>بنستخدم الشمع الدافي لوشن على بشرتنا. اطفي الشمعة، واستنى لحد ما السخونة تروح، وجرّبه على حتة صغيرة الأول.</p></li>
<li><div class="im"><img class="high" src="/art/trace-home.jpg" alt="فازة وردي فيها زهور مجففة" width="853" height="1138" loading="lazy"></div><h3>في بيتك</h3><p>الكوباية الفاضية تبقى مكان لوردة ناشفة أو حاجاتك الصغيرة.</p></li></ul></div></section>
<section class="mat" id="materials"><img src="/art/print-dry.webp" alt="" width="800" height="1000" loading="lazy"><div class="copy"><h2>جوه طبيعي،<br>وبره مصبوب بالإيد</h2>
<h3>اللي بيتحرق</h3><dl><div><dt>الشمع</dt><dd>صويا وشمع عسل، طبيعي 100%.</dd></div><div><dt>الريحة</dt><dd>زيوت عطرية طبيعية.</dd></div><div><dt>الفتيل</dt><dd>خامة طبيعية.</dd></div></dl>
<h3>اللي بيفضل</h3><dl><div><dt>الكوباية</dt><dd>كونكريت أو ريزن مصبوبين بالإيد، أو زجاج، حسب القطعة.</dd></div><div><dt>الكوستر</dt><dd>بنصبّه بإيدينا كمان، عشان يكمّل القطعة.</dd></div></dl></div></section>
<section class="wrap faq" id="questions"><h2>قبل ما تطلب</h2><div>
<div><h3>بدفع إزاي؟</h3><p>عند الاستلام. هنكلمك نأكد الطلب قبل الشحن.</p></div>
<div><h3>الشحن بكام؟</h3><p>حسب المحافظة. بتختارها في صفحة القطعة أو في السلة، والسعر بيظهرلك قبل ما تأكد الطلب.</p></div>
<div><h3>أول مرة أولّعها أعمل إيه؟</h3><p>سيبها لحد ما السطح كله يسيح، عشان الشمع يخلص بالتساوي. وماتسيبهاش والعة لوحدها. <a href="/safety">باقي نصايح الأمان</a></p></div>
<div><h3>كل القطع شبه الصور؟</h3><p>كل قطعة مصبوبة لوحدها، فالعروق والألوان بتختلف شوية من واحدة للتانية.</p></div>
<div><h3>ينفع أرجّعها؟</h3><p>خلال 14 يوم من الاستلام، لو ما اتولعتش وفي تغليفها. ولو وصلت مكسورة نبدلها أو نرجعلك فلوسك. <a href="/shipping">الشحن والاسترجاع</a></p></div></div></section>`;

shop.get("/", async (c) => {
  const [ps, choices] = await Promise.all([activeProducts(c.env.DB), activeChoices(c.env.DB)]);
  const scents = [...new Set([...namesOf(choices, "scent"), ...ps.map((p) => p.scent).filter((s) => s && s !== DECOR)]), DECOR];
  const origin = siteOrigin(c);
  const asked = c.req.query("scent") ?? "";
  const list = ps.length ? pieces(ps, scents, scents.includes(asked) ? asked : "")
    : html`<section class="wrap" id="candles"><h2>كل قطعة بريحتها</h2><p>القطع بتتجهز دلوقتي. ارجع لنا قريب.</p></section>`;
  return c.html(shopPage(BRAND, html`${HERO}${list}${STORY}`, {
    demo: isDemo(ps),
    search: isDemo(ps) ? undefined : {
      origin, path: "/", description: "شموع من صويا وشمع عسل طبيعي 100%، معمولة بالإيد في مصر. اختار ريحتك، والكوباية تفضل معاك. الدفع عند الاستلام.",
      data: [{ "@context": "https://schema.org", "@type": "Organization", name: BRAND, alternateName: "Athr", url: `${origin}/`, logo: `${origin}/apple-touch-icon.png` },
        { "@context": "https://schema.org", "@type": "WebSite", name: BRAND, alternateName: "Athr", url: `${origin}/`, inLanguage: "ar-EG" }],
    },
  }));
});

const piecePath = (p: Product) => `/candles/${encodeURIComponent(p.slug)}`;

/** "شمعة بريحة الورد" or "قطعة ديكور", or nothing for an old piece without a scent. */
const kind = (p: Product) => p.scent === DECOR ? "قطعة ديكور" : p.made_to_order ? "شمعة بالريحة واللون اللي تختارهم" : p.scent && `شمعة بريحة ${p.scent}`;

function pieceSearch(p: Product, origin: string): Search {
  const end = " معمولة بالإيد في مصر، والدفع عند الاستلام.";
  const about = p.description.replace(/\s+/g, " ").trim()
    || `${[p.name, kind(p), madeOf(p)].filter(Boolean).join("، ")}.`;
  const room = 155 - end.length;
  const description = (about.length > room ? `${about.slice(0, room).replace(/\s+\S*$/, "")}…` : about) + end;
  const path = piecePath(p);
  const image = p.image_key ? `/img/${p.image_key}` : undefined;
  return {
    origin, path, description, image,
    data: [{
      "@context": "https://schema.org", "@type": "Product", name: p.name, description: p.description || description, sku: String(p.id),
      brand: { "@type": "Brand", name: BRAND }, ...(image && { image: origin + image }), ...(p.material && { material: p.material }),
      ...(p.weight_g && { weight: { "@type": "QuantitativeValue", value: p.weight_g, unitCode: "GRM" } }),
      offers: {
        "@type": "Offer", url: origin + path, price: p.price, priceCurrency: "EGP", itemCondition: "https://schema.org/NewCondition",
        availability: `https://schema.org/${available(p) > 0 ? "InStock" : "OutOfStock"}`,
      },
    }, {
      "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "القطع", item: `${origin}/` }, { "@type": "ListItem", position: 2, name: p.name, item: origin + path }],
    }],
  };
}

const row = (label: string, value: unknown) => value ? html`<div><dt>${label}</dt><dd>${value}</dd></div>` : "";

/** The scent and color of a made-to-order piece. The first color is the one in the photo. */
function chooser(p: Product, choices: Choice[], asked: string) {
  const scents = namesOf(choices, "scent");
  const first = [asked, p.scent].find((s) => scents.includes(s)) ?? scents[0];
  return html`<div class="choose" data-choose>${anyScent(p) ? html`<fieldset><legend>الريحة</legend><div class="smells">${scents.map((s) => html`<label>
<input type="radio" name="scent" value="${s}" ${s === first ? "checked" : ""}>${PRINTS[s] ? html`<img src="/art/print-${PRINTS[s]}.webp" alt="" width="800" height="1000">` : html`<i></i>`}<span>${s}</span></label>`)}</div></fieldset>` : ""}
<fieldset><legend>اللون</legend><div class="colors"><label><input type="radio" name="color" value="${AS_PHOTO}" checked><i class="same"></i><span>${AS_PHOTO}</span></label>
${choices.filter((x) => x.kind === "color").map((x) => html`<label><input type="radio" name="color" value="${x.name}"><i style="background:${x.tint}"></i><span>${x.name}</span></label>`)}</div></fieldset></div>`;
}

shop.get("/candles/:slug", async (c) => {
  const [all, rates, choices] = await Promise.all([activeProducts(c.env.DB), shippingRates(c.env.DB), activeChoices(c.env.DB)]);
  const p = all.find((x) => x.slug === c.req.param("slug"));
  if (!p) return c.notFound();
  const candle = p.scent !== DECOR;
  const others = all.filter((x) => x !== p);
  const more = [...others.filter((x) => x.scent === p.scent), ...others.filter((x) => x.scent !== p.scent)].slice(0, 3);
  const quantity = html`<div class="qty" role="group" aria-label="العدد"><button type="button" data-q="-1" aria-label="قلّل" aria-disabled="true">−</button><span class="n" data-n aria-live="polite">1</span><button type="button" data-q="1" aria-label="زوّد" aria-disabled="${available(p) < 2}">+</button></div>`;
  return c.html(shopPage([p.name, kind(p)].filter(Boolean).join("، "), html`<p class="crumb"><a href="/#candles">القطع</a> / ${p.name}</p>
<article class="product" style="--c:${p.color}" data-piece data-price="${p.price}" data-max="${available(p)}">
<div class="pic">${picture(p, true)}</div>
<div class="info"><h1>${p.name}</h1>${p.scent ? html`<p class="lead">${!candle ? "قطعة ديكور" : p.made_to_order ? "بالريحة واللون اللي تختارهم" : `ريحة ${p.scent}`}</p>` : ""}
${madeOf(p) ? html`<p>${madeOf(p)}.</p>` : ""}${p.description ? html`<p class="desc">${p.description}</p>` : ""}
<p class="price" data-sum>${money(p.price)}</p>
${!p.made_to_order && p.stock > 0 && p.stock <= 3 ? html`<p class="low">${p.stock === 1 ? "فاضل قطعة واحدة بس." : `فاضل ${count(p.stock)} بس.`}</p>` : ""}
${p.made_to_order ? chooser(p, choices, c.req.query("scent") ?? "") : ""}<div class="add">${available(p) > 0 ? quantity : ""}${addButton(p)}</div>
${p.made_to_order ? html`<p class="fee">بنعملها مخصوص ليك بعد ما نأكد معاك${p.ready_in ? `، والتجهيز ${p.ready_in}` : ""}.</p>` : ""}<p class="fee">الدفع عند الاستلام، وهنكلمك نأكد قبل الشحن. <a href="/shipping">الشحن والاسترجاع</a></p>
${rates.length ? html`<div class="ship"><label for="gov">الشحن لحد فين؟</label><select id="gov" data-gov><option value="">اختار المحافظة</option>${rateOptions(rates)}</select><p class="fee" role="status" data-fee-text></p></div>` : ""}
${candle && !p.made_to_order && PRINTS[p.scent] ? html`<div class="print"><img src="/art/print-${PRINTS[p.scent]}.webp" alt="" width="800" height="1000" loading="lazy"><div><h2>ريحتها ${p.scent}</h2><p>الطبعة دي بتميّز كل القطع اللي بالريحة دي.</p></div></div>` : ""}
<h2>معمولة من إيه</h2><dl>${candle ? html`${row("الشمع", "صويا وشمع عسل، طبيعي 100%.")}${row("الريحة", p.made_to_order ? "زيوت عطرية طبيعية." : p.scent && `${p.scent}، زيوت عطرية طبيعية.`)}` : ""}
${row(candle ? "الكوباية" : "الخامة", p.material)}${row("المقاس", p.size)}${row("الوزن", p.weight_g && `${p.weight_g} جرام`)}${candle ? row("الفتيل", p.wick) : ""}${candle ? row("بتولع", p.burn_hours && `حوالي ${p.burn_hours} ساعة`) : ""}${row("التجهيز", p.ready_in)}</dl>
${candle ? html`<h2>من الشمعة للّوشن</h2><ol><li>سيبها والعة لحد ما السطح كله يسيح.</li><li>اطفيها، واستنى لحد ما الشمع يبقى دافي مش سخن.</li><li>جرّبه على حتة صغيرة الأول، وبعدها ادهن.</li></ol>
<h2>ولما تخلص</h2><p>نضّف الكوباية وخليها لوردة ناشفة أو حاجاتك الصغيرة.</p><p><a href="/safety">إزاي تستخدم الشمعة بأمان</a></p>` : ""}</div></article>
${more.length ? html`<section class="wrap more"><h2>قطع تانية</h2><ul class="grid">${more.map((x) => card(x))}</ul></section>` : ""}
${available(p) > 0 ? html`<div class="bar"><div><span data-bar-name>${p.name}</span><b data-bar-sum>${money(p.price)}</b></div>${addButton(p)}</div>` : ""}`, { demo: !!p.is_sample, search: p.is_sample ? undefined : pieceSearch(p, siteOrigin(c)) }));
});

shop.get("/cart", async (c) => {
  const [ps, rates] = await Promise.all([
    activeProducts(c.env.DB), shippingRates(c.env.DB),
  ]);
  const siteKey = c.env.TURNSTILE_SITE_KEY;
  return c.html(shopPage("السلة", html`<div class="wrap checkout"><h1>السلة</h1>
<noscript><p>الطلب محتاج JavaScript. فعّلها في المتصفح وحدّث الصفحة.</p></noscript>
<p class="error" role="alert" data-notice></p>
<p data-empty hidden>السلة لسه فاضية. <a href="/#candles">اختار قطعة تعجبك</a> وهتلاقيها هنا.</p>
<div class="cols" data-filled hidden><section aria-label="القطع المختارة"><ul class="lines" data-lines></ul>
<dl class="sum"><div><dt>تمن القطع</dt><dd data-subtotal></dd></div><div><dt>الشحن</dt><dd data-shipping></dd></div>
<div class="total"><dt>الإجمالي</dt><dd data-total></dd></div></dl></section>
<form data-order><h2>هنوصّلها فين؟</h2>
<label>الاسم<input name="name" autocomplete="name" required minlength="2" maxlength="80"></label>
<label>الموبايل<input name="phone" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" required placeholder="01xxxxxxxxx"></label>
<label>المحافظة<select name="governorate" required><option value="">اختار</option>
${rateOptions(rates)}</select></label>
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
  const [ps, rates, choices] = await Promise.all([
    activeProducts(c.env.DB), shippingRates(c.env.DB), activeChoices(c.env.DB),
  ]);
  const image = (p: Product) => p.image_key ? `/img/${p.image_key}` : PRINTS[p.scent] ? `/art/print-${PRINTS[p.scent]}.webp` : null;
  return c.json({
    products: ps.map((p) => ({ id: p.id, name: p.name, price: p.price, stock: available(p), made: !!p.made_to_order, slug: p.slug, scent: p.scent === DECOR ? "قطعة ديكور" : p.scent, image: image(p) })),
    scents: namesOf(choices, "scent"), colors: [AS_PHOTO, ...namesOf(choices, "color")],
    rates: rates.map(({ governorate, fee }) => ({ governorate, fee })),
  }, 200, { "cache-control": "no-store" });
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
<ul class="lines">${items.map((i) => html`<li><span>${i.name} × ${i.qty}${choiceText(i) ? html`<small>${choiceText(i)}</small>` : ""}</span><b>${money(i.unit_price * i.qty)}</b></li>`)}
<li><span>الشحن</span><b>${money(o.shipping)}</b></li></ul>
<p class="price">هتدفع عند الاستلام: ${money(o.total)}</p><a class="btn" href="/">ارجع للشموع</a></div>`));
});

const pages: Record<string, [title: string, description: string, content: string]> = {
  about: ["عن أثر", "أثر شموع بتتصب وبتتجهز بالإيد في مصر بكميات صغيرة. اعرف حكاية الاسم وإزاي بنوصّلك شمعتك.", `<p class="lead">الأثر هو اللي بيفضل بعد ما الشمعة تنطفي: ريحة في المكان، وقعدة تفتكرها.</p>
<p>كل شمعة هنا بتتصب وبتتجهز بالإيد في مصر، بكميات صغيرة.</p>
<p>بتختار شمعتك وتكتب عنوانك، وإحنا بنكلمك نأكد الطلب ونشحنه لك. وبتدفع لما توصلك.</p>`],
  shipping: ["الشحن والاسترجاع", "سعر الشحن حسب المحافظة وبيظهر قبل ما تأكد الطلب. واعرف إزاي ترجع قطعة أو تبدلها لو وصلت مكسورة.", `<h2>الشحن</h2><p>سعر الشحن حسب المحافظة، وبيظهر لك قبل ما تأكد الطلب. بنكلمك الأول نأكد، وبعدها نشحن.</p>
<h2>الاسترجاع</h2><p>لو الشمعة وصلت مكسورة أو مش اللي طلبتها، كلمنا وهنبدلها أو نرجع لك فلوسك.</p>
<p>تقدر ترجع الشمعة خلال 14 يوم من الاستلام، بشرط تكون ما اتولعتش وفي تغليفها.</p>`],
  privacy: ["الخصوصية", "البيانات اللي متجر أثر بياخدها عشان يأكد طلبك ويوصّله، ومين بيشوفها، وإزاي تطلب مسحها.", `<p>بناخد اسمك ورقمك وعنوانك عشان نأكد طلبك ونوصّله، ومش بنبيع بياناتك لحد.</p>
<p>شركة الشحن بتاخد البيانات اللي محتاجاها للتوصيل بس.</p>
<p>السلة محفوظة على جهازك إنت. ولو عايز تمسح بيانات طلب قديم، كلمنا.</p>`],
  safety: ["أمان الشموع", "نصايح بسيطة عشان تولّع شمعتك بأمان: أول مرة، قص الفتيل، المكان المناسب، وإمتى تبطّل تستخدمها.", `<ul><li>ماتسيبش الشمعة والعة لوحدها أبدًا.</li><li>خليها بعيد عن الأطفال والحيوانات والستاير وأي حاجة بتولع.</li>
<li>حطها على سطح ثابت بيستحمل الحرارة، وبعيد عن الهوا.</li><li>قص الفتيل لحوالي نص سنتي قبل كل مرة.</li>
<li>أول مرة، سيبها لحد ما السطح كله يسيح، عشان تسيح بالتساوي بعد كده.</li><li>ماتولعهاش أكتر من 4 ساعات متواصلة.</li>
<li>وقّف استخدامها لما يفضل حوالي سنتي شمع في القاع.</li><li>ماتنقلهاش وهي والعة أو الشمع لسه سايح، وماتطفيهاش بمية.</li></ul>`],
};
for (const [path, [title, description, content]] of Object.entries(pages)) {
  shop.get(`/${path}`, (c) => c.html(shopPage(title, html`<div class="wrap narrow prose"><h1>${title}</h1>${raw(content)}</div>`, {
    search: { origin: siteOrigin(c), path: `/${path}`, description },
  })));
}

// The cart is not blocked here: a search engine has to open it to see that it asks to be left out.
shop.get("/robots.txt", (c) => c.text(`User-agent: *\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${siteOrigin(c)}/sitemap.xml\n`));

shop.get("/sitemap.xml", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM products WHERE active = 1 AND is_sample = 0 ORDER BY id").all<Product>();
  const paths = ["/", ...Object.keys(pages).map((p) => `/${p}`), ...results.map(piecePath)];
  const origin = siteOrigin(c);
  return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
    paths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join("\n")}\n</urlset>\n`, 200, { "content-type": "application/xml; charset=utf-8" });
});

shop.get("/img/products/:file{[0-9a-f]{32}}", async (c) => {
  const obj = await c.env.MEDIA.get(`products/${c.req.param("file")}`);
  if (!obj) return c.notFound();
  return c.body(obj.body as ReadableStream, 200, {
    "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
    "cache-control": "public, max-age=31536000, immutable",
  });
});
