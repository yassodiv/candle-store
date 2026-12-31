import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { html } from "hono/html";
import { isOwner } from "./auth.ts";
import { changeStatus, NEXT, westernDigits } from "./orders.ts";
import { imageType } from "./services.ts";
import { AS_PHOTO, choiceText, DECOR, INCLUDES, MATERIALS, type Choice, type Env, type Order, type OrderItem, type Product, type Rate, type Status } from "./types.ts";
import { adminPage, cairoTime, money, picture, STATUS } from "./ui.ts";

type C = Context<{ Bindings: Env }>;
export const admin = new Hono<{ Bindings: Env }>();

admin.use(async (c, next) => {
  c.header("cache-control", "no-store");
  if (!(await isOwner(c.req.raw, c.env))) return c.text("غير مسموح.", 403);
  await next();
});
admin.use(csrf());

// admin.js asks this before sending a form, so an expired sign-in does not lose what was typed.
admin.get("/ping", (c) => c.body(null, 204));

const PAGE = 50;
const MAX_IMAGE = 5 * 1024 * 1024;

/** Start of the current month in Cairo, as UTC milliseconds. */
export function cairoMonthStart(now = Date.now()): number {
  const parts = (ms: number) => Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
  }).formatToParts(ms).map((p) => [p.type, Number(p.value)]));
  const { year, month } = parts(now);
  const guess = Date.UTC(year!, month! - 1, 1);
  const there = parts(guess);
  return guess - (Date.UTC(there.year!, there.month! - 1, there.day!, there.hour!, there.minute!) - guess);
}

const badge = (s: Status) => html`<span class="badge ${s}">${STATUS[s]}</span>`;

admin.get("/", async (c) => {
  const db = c.env.DB;
  const status = (c.req.query("status") ?? "") as Status | "";
  const known = status in STATUS;
  const page = Math.max(1, Math.trunc(Number(c.req.query("page"))) || 1);
  const [orders, counts, month, low] = await Promise.all([
    db.prepare(`SELECT * FROM orders ${known ? "WHERE status = ?" : ""} ORDER BY id DESC LIMIT ${PAGE + 1} OFFSET ?`)
      .bind(...(known ? [status] : []), (page - 1) * PAGE).all<Order>(),
    db.prepare("SELECT status, COUNT(*) n FROM orders GROUP BY status").all<{ status: Status; n: number }>(),
    // While an order stays delivered, updated_at is the moment it was delivered and paid.
    db.prepare(`SELECT COALESCE(SUM(created_at >= ?1 AND status NOT IN ('cancelled','returned')), 0) n,
                       COALESCE(SUM(CASE WHEN status = 'delivered' AND updated_at >= ?1 THEN subtotal END), 0) sales FROM orders`).bind(cairoMonthStart()).first<{ n: number; sales: number }>(),
    db.prepare("SELECT id, name, stock FROM products WHERE active = 1 AND made_to_order = 0 AND stock <= 3 ORDER BY stock").all<Product>(),
  ]);
  const n = (s: Status) => counts.results.find((r) => r.status === s)?.n ?? 0;
  const rows = orders.results.slice(0, PAGE);
  const link = (p: number) => `/admin?${new URLSearchParams({ ...(known ? { status } : {}), page: String(p) })}`;
  return c.html(adminPage("الطلبات", "orders", html`<div class="title"><h1>الطلبات</h1><a class="btn quiet" href="/admin/orders.csv">نزّل الطلبات CSV</a></div>
<dl class="stats"><div><dt>محتاجة تأكيد</dt><dd>${n("new")}</dd></div><div><dt>محتاجة شحن</dt><dd>${n("confirmed")}</dd></div>
<div><dt>طلبات الشهر</dt><dd>${month!.n}</dd></div><div><dt>مبيعات اتسلمت الشهر ده، من غير الشحن</dt><dd>${money(month!.sales)}</dd></div></dl>
${low.results.length ? html`<p class="note">قرّب يخلص: ${low.results.map((p, i) => html`${i ? "، " : ""}<a href="/admin/products/${p.id}">${p.name}</a> (${p.stock})`)}</p>` : ""}
<nav class="filters" aria-label="حالة الطلب"><a href="/admin" aria-current="${String(!known)}">الكل</a>
${(Object.keys(STATUS) as Status[]).map((s) => html`<a href="/admin?status=${s}" aria-current="${String(status === s)}">${STATUS[s]} ${n(s)}</a>`)}</nav>
${rows.length ? html`<div class="scroll"><table><thead><tr><th>الطلب</th><th>العميل</th><th>المحافظة</th><th>الإجمالي</th><th>الحالة</th><th>الوقت</th></tr></thead><tbody>
${rows.map((o) => html`<tr><td><a href="/admin/orders/${o.id}">#${o.id}</a></td><td>${o.name}</td><td>${o.governorate}</td><td>${money(o.total)}</td><td>${badge(o.status)}</td><td>${cairoTime(o.created_at)}</td></tr>`)}
</tbody></table></div>` : html`<p>مفيش طلبات هنا لسه.</p>`}
<p class="pager">${page > 1 ? html`<a href="${link(page - 1)}">الأحدث</a>` : ""} ${orders.results.length > PAGE ? html`<a href="${link(page + 1)}">الأقدم</a>` : ""}</p>`));
});

const ACTION: Partial<Record<Status, string>> = {
  confirmed: "أكّد الطلب", shipped: "اتشحن", delivered: "اتسلم والفلوس وصلت", cancelled: "ألغي الطلب", returned: "سجّله مرتجع",
};

admin.get("/orders/:id{[0-9]+}", async (c) => {
  const id = Number(c.req.param("id"));
  const [o, items] = await Promise.all([
    c.env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first<Order>(),
    c.env.DB.prepare("SELECT * FROM order_items WHERE order_id = ?").bind(id).all<OrderItem>(),
  ]);
  if (!o) return c.notFound();
  const hello = encodeURIComponent(`أهلًا ${o.name}، معاك أثر. بنأكد طلبك رقم ${o.id} بإجمالي ${o.total} جنيه، الدفع عند الاستلام. نأكده؟`);
  return c.html(adminPage(`طلب #${o.id}`, "orders", html`<p><a href="/admin">كل الطلبات</a></p>
<div class="title"><h1>طلب #${o.id}</h1>${badge(o.status)}</div>
${c.req.query("stale") ? html`<p class="note" role="alert">حالة الطلب كانت اتغيّرت قبل كده. دي آخر حالة.</p>` : ""}
<div class="two"><section><h2>العميل</h2><dl class="facts"><div><dt>الاسم</dt><dd>${o.name}</dd></div><div><dt>الموبايل</dt><dd dir="ltr">${o.phone}</dd></div>
<div><dt>المحافظة</dt><dd>${o.governorate}</dd></div><div><dt>العنوان</dt><dd>${o.address}</dd></div>
${o.notes ? html`<div><dt>ملاحظات</dt><dd>${o.notes}</dd></div>` : ""}<div><dt>وقت الطلب</dt><dd>${cairoTime(o.created_at)}</dd></div></dl>
<p class="actions"><a class="btn quiet" href="tel:${o.phone}">اتصل</a>
<a class="btn quiet" href="https://wa.me/2${o.phone}?text=${hello}" target="_blank" rel="noopener noreferrer">واتساب</a></p></section>
<section><h2>الشموع</h2><dl class="facts">${items.results.map((i) => html`<div><dt>${i.name} × ${i.qty}${choiceText(i) ? html`<b class="choice">${choiceText(i)}</b>` : ""}</dt><dd>${money(i.unit_price * i.qty)}</dd></div>`)}
<div><dt>الشحن</dt><dd>${money(o.shipping)}</dd></div><div class="total"><dt>يتحصّل من العميل</dt><dd>${money(o.total)}</dd></div></dl></section></div>
${NEXT[o.status].length ? html`<section><h2>الخطوة الجاية</h2><div class="actions">${NEXT[o.status].map((to) => {
    const bad = to === "cancelled" || to === "returned";
    return html`<form method="post" action="/admin/orders/${o.id}/status" ${bad ? html`data-confirm="${ACTION[to]!}؟ مش هتقدر ترجع فيها."` : ""}>
<input type="hidden" name="from" value="${o.status}"><input type="hidden" name="to" value="${to}">
${to === "returned" ? html`<label class="check"><input type="checkbox" name="restock" value="1"> الشموع سليمة، رجّعها للمخزون</label>` : ""}
<button class="btn ${bad ? "danger" : ""}">${ACTION[to]!}</button></form>`;
  })}</div></section>` : ""}`));
});

admin.post("/orders/:id{[0-9]+}/status", async (c) => {
  const id = Number(c.req.param("id"));
  const f = await c.req.formData();
  const ok = await changeStatus(c.env.DB, id, String(f.get("from")) as Status, String(f.get("to")) as Status, f.get("restock") === "1");
  return c.redirect(`/admin/orders/${id}${ok ? "" : "?stale=1"}`, 303);
});

/** Quotes a value, and stops spreadsheets from running customer text as a formula. */
export function csvCell(v: unknown): string {
  let s = String(v ?? "");
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}

/** Keeps the leading zero in Excel. Safe because stored phones are digits only. */
const phoneCell = (v: unknown) => (/^\d+$/.test(String(v)) ? `"=""${v}"""` : csvCell(v));

admin.get("/orders.csv", async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT o.*, (SELECT GROUP_CONCAT(name || ' × ' || qty || CASE WHEN scent || color = '' THEN '' ELSE ' (' || CASE WHEN scent = '' THEN '' ELSE 'الريحة: ' || scent || '، ' END || 'اللون: ' || color || ')' END, '، ') FROM order_items WHERE order_id = o.id) AS lines
    FROM orders o ORDER BY id DESC`).all<Order & { lines: string }>();
  const rows = results.map((o) => [o.id, STATUS[o.status], cairoTime(o.created_at), o.name, o.phone, o.governorate, o.address, o.lines, o.subtotal, o.shipping, o.total, o.notes]);
  const csv = [["رقم الطلب", "الحالة", "الوقت", "الاسم", "الموبايل", "المحافظة", "العنوان", "الشموع", "سعر الشموع", "الشحن", "الإجمالي", "ملاحظات"], ...rows]
    .map((r) => r.map((v, i) => (i === 4 ? phoneCell(v) : csvCell(v))).join(",")).join("\r\n");
  return c.body(`\ufeff${csv}`, 200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="athr-orders.csv"' });
});

admin.get("/products", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM products ORDER BY active DESC, id").all<Product>();
  return c.html(adminPage("الشموع", "products", html`<div class="title"><h1>الشموع</h1><a class="btn" href="/admin/products/new">أضف شمعة</a></div>
${results.length ? html`<div class="scroll"><table><thead><tr><th>الشمعة</th><th>السعر</th><th>الكمية</th><th>في الموقع</th></tr></thead><tbody>
${results.map((p) => html`<tr><td><a href="/admin/products/${p.id}">${p.name}</a>${p.is_sample ? " (تجريبية)" : ""}</td><td>${money(p.price)}</td><td>${p.made_to_order ? "بالأوردر" : p.stock}</td><td>${p.active ? "ظاهرة" : "مخفية"}</td></tr>`)}
</tbody></table></div>` : html`<p>لسه مفيش شموع. ضيف أول واحدة.</p>`}`));
});

const blank: Product = { id: 0, slug: "", name: "", scent: "", description: "", weight_g: null, burn_hours: null, price: 0, stock: 0, color: "#e8c56b", image_key: null, active: 1, is_sample: 0, material: "", includes: "", size: "", wick: "", ready_in: "", made_to_order: 1 };

type Raw = { price: string; stock: string; weight_g: string; burn_hours: string };
const rawOf = (p: Product): Raw => ({ price: String(p.price || ""), stock: "0", weight_g: String(p.weight_g ?? ""), burn_hours: String(p.burn_hours ?? "") });

const options = (list: string[], value: string) => list.map((v) => html`<option ${v === value ? "selected" : ""}>${v}</option>`);

const allChoices = async (db: D1Database) => (await db.prepare("SELECT * FROM choices ORDER BY sort, rowid").all<Choice>()).results;
/** The scents a piece can have in the dashboard: the ones on offer, its own even if hidden, and "no candle". */
const scentsFor = async (db: D1Database, own: string) =>
  [...(await allChoices(db)).filter((x) => x.kind === "scent" && (x.active || x.name === own)).map((x) => x.name), DECOR];

const productForm = (p: Product, scents: string[], error = "", raw = rawOf(p)) => adminPage(p.id ? p.name : "شمعة جديدة", "products", html`<p><a href="/admin/products">كل الشموع</a></p>
<h1>${p.id ? p.name : "شمعة جديدة"}</h1>${error ? html`<p class="note" role="alert">${error}</p>` : ""}
<form class="edit" method="post" enctype="multipart/form-data" action="/admin/products/${p.id || "new"}">
<input type="hidden" name="token" value="${crypto.randomUUID()}">
<div><label>اسم الشمعة<input name="name" required maxlength="60" value="${p.name}"></label>
<div class="pair"><label>الريحة<select name="scent" required><option value="">اختار</option>${options(scents, p.scent)}</select></label>
<label>الخامة من بره<select name="material"><option value="">لسه متحددتش</option>${options(MATERIALS, p.material)}</select></label></div>
<fieldset><legend>بتيجي مع</legend>${INCLUDES.map((v) => html`<label class="check"><input type="checkbox" name="includes" value="${v}" ${p.includes.split("، ").includes(v) ? "checked" : ""}> ${v}</label>`)}</fieldset>
<label>الوصف<textarea name="description" rows="5" maxlength="2000">${p.description}</textarea></label>
<label class="check"><input type="checkbox" name="made_to_order" value="1" ${p.made_to_order ? "checked" : ""}> بتتعمل بالأوردر</label>
<p class="hint">الزبون بيختار الريحة واللون، والكمية مش بتتحسب. شيل العلامة لو القطعة جاهزة بعدد محدد.</p>
<div class="pair"><label>السعر بالجنيه<input name="price" inputmode="numeric" required value="${raw.price}"></label>
<label>${p.id ? "ضيف للكمية (أو نقّص بالسالب)" : "الكمية"}<input name="stock" inputmode="text" dir="ltr" value="${raw.stock}"></label></div>
${p.id ? html`<p class="hint">المتاح دلوقتي: ${p.stock}</p>` : ""}
<div class="pair"><label>الوزن بالجرام<input name="weight_g" inputmode="numeric" value="${raw.weight_g}"></label>
<label>ساعات الاحتراق<input name="burn_hours" inputmode="numeric" value="${raw.burn_hours}"></label></div>
<div class="pair"><label>المقاس<input name="size" maxlength="60" placeholder="8 × 7 سم" value="${p.size}"></label>
<label>الفتيل<input name="wick" maxlength="60" placeholder="فتيل قطن واحد" value="${p.wick}"></label></div>
<label>مدة التجهيز<input name="ready_in" maxlength="60" placeholder="من يومين لأسبوع" value="${p.ready_in}"></label>
<p class="hint">أي خانة تسيبها فاضية مش هتظهر في الموقع.</p>
<label class="check"><input type="checkbox" name="active" value="1" ${p.active ? "checked" : ""}> ظاهرة في الموقع</label>
${p.is_sample ? html`<label class="check"><input type="checkbox" name="is_sample" value="1" checked> بيانات تجريبية</label>` : ""}
<button class="btn">احفظ</button></div>
<div><div class="pic" style="--c:${p.color}">${picture(p)}</div>
<label>الصورة (JPG أو PNG أو WebP، لحد 5 ميجا)<input type="file" name="image" accept="image/jpeg,image/png,image/webp"></label>
<label>لون البرطمان في الرسم (لحد ما تضيف صورة)<input type="color" name="color" value="${p.color}"></label></div></form>`);

admin.get("/products/new", async (c) => c.html(productForm(blank, await scentsFor(c.env.DB, ""))));
admin.get("/products/:id{[0-9]+}", async (c) => {
  const p = await c.env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(Number(c.req.param("id"))).first<Product>();
  return p ? c.html(productForm(p, await scentsFor(c.env.DB, p.scent))) : c.notFound();
});

/** Whole number from a form field: null when empty, NaN when wrong. */
const whole = (v: unknown) => {
  const s = westernDigits(String(v ?? "")).trim();
  return s === "" ? null : /^-?\d{1,7}$/.test(s) ? Number(s) : NaN;
};

async function saveProduct(c: C, old: Product) {
  const f = await c.req.formData();
  const text = (k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);
  const price = whole(f.get("price")), weight = whole(f.get("weight_g")), burn = whole(f.get("burn_hours")), delta = whole(f.get("stock")) ?? 0;
  const color = text("color", 7);
  const chosen = f.getAll("includes").map(String);
  const scents = await scentsFor(c.env.DB, old.scent);
  const p: Product = {
    ...old, name: text("name", 60), scent: text("scent", 100), material: text("material", 20),
    includes: INCLUDES.filter((v) => chosen.includes(v)).join("، "), description: text("description", 2000),
    size: text("size", 60), wick: text("wick", 60), ready_in: text("ready_in", 60),
    price: price || 0, weight_g: weight || null, burn_hours: burn || null, color: /^#[0-9a-f]{6}$/i.test(color) ? color : old.color,
    active: f.get("active") ? 1 : 0, is_sample: f.get("is_sample") ? 1 : 0, made_to_order: f.get("made_to_order") ? 1 : 0,
  };
  const file = f.get("image") as unknown;
  const photo = file instanceof File && file.size > 0 ? file : null;
  const raw: Raw = { price: text("price", 20), stock: text("stock", 20), weight_g: text("weight_g", 20), burn_hours: text("burn_hours", 20) };
  const bad = (m: string) => c.html(productForm({ ...p, image_key: old.image_key }, scents, photo ? `${m} واختار الصورة تاني.` : m, raw), 400);
  const token = text("token", 36);
  if (!/^[0-9a-f-]{36}$/.test(token)) return bad("حدّث الصفحة وجرّب تاني.");
  if (!p.name) return bad("اكتب اسم الشمعة.");
  if (!scents.includes(p.scent)) return bad("اختار الريحة من القايمة.");
  if (p.material && !MATERIALS.includes(p.material)) return bad("اختار الخامة من القايمة.");
  if (chosen.some((v) => !INCLUDES.includes(v))) return bad("اختار اللي بييجي مع القطعة من القايمة.");
  if (!(price! > 0)) return bad("اكتب السعر رقم صحيح أكبر من صفر.");
  if ([weight, burn].some((n) => n !== null && !(n > 0))) return bad("الوزن وساعات الاحتراق لازم يكونوا أرقام أكبر من صفر.");
  if (Number.isNaN(delta) || old.stock + delta < 0) return bad("الكمية مش صحيحة.");

  if (photo) {
    if (photo.size > MAX_IMAGE) return bad("الصورة أكبر من 5 ميجا.");
    const bytes = new Uint8Array(await photo.arrayBuffer());
    const type = imageType(bytes);
    if (!type) return bad("الصورة لازم تكون JPG أو PNG أو WebP.");
    p.image_key = `products/${crypto.randomUUID().replaceAll("-", "")}`;
    await c.env.MEDIA.put(p.image_key, bytes, { httpMetadata: { contentType: type } });
  }

  const db = c.env.DB;
  const once = [
    db.prepare("DELETE FROM form_tokens WHERE at < ?").bind(Date.now() - 86_400_000),
    db.prepare("INSERT INTO form_tokens (token, at) VALUES (?, ?)").bind(token, Date.now()),
  ];
  const values = [p.name, p.scent, p.description, p.weight_g, p.burn_hours, p.price, p.color, p.image_key, p.active, p.is_sample, p.material, p.includes, p.size, p.wick, p.ready_in, p.made_to_order];
  let save: D1PreparedStatement;
  if (old.id) {
    // Stock is changed by a difference, so an order that arrives while this form is open is not lost.
    save = db.prepare(`UPDATE products SET name=?, scent=?, description=?, weight_g=?, burn_hours=?, price=?, color=?, image_key=?, active=?, is_sample=?, material=?, includes=?, size=?, wick=?, ready_in=?, made_to_order=?, stock = stock + ? WHERE id = ?`)
      .bind(...values, delta, old.id);
  } else {
    const slug = `${p.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")}-${crypto.randomUUID().slice(0, 4)}`;
    save = db.prepare(`INSERT INTO products (name,scent,description,weight_g,burn_hours,price,color,image_key,active,is_sample,material,includes,size,wick,ready_in,made_to_order,stock,slug,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(...values, delta, slug, Date.now());
  }
  try {
    await db.batch([...once, save]);
  } catch (err) {
    if (p.image_key && p.image_key !== old.image_key) await c.env.MEDIA.delete(p.image_key);
    if (String(err).includes("form_tokens.token")) return c.redirect("/admin/products", 303); // the first press already saved it
    if (String(err).includes("CHECK constraint failed")) return bad("الكمية مش صحيحة.");
    throw err;
  }
  if (old.image_key && old.image_key !== p.image_key) await c.env.MEDIA.delete(old.image_key);
  return c.redirect("/admin/products", 303);
}

admin.post("/products/new", (c) => saveProduct(c, blank));
admin.post("/products/:id{[0-9]+}", async (c) => {
  const old = await c.env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(Number(c.req.param("id"))).first<Product>();
  return old ? saveProduct(c, old) : c.notFound();
});

const choicesForm = (list: Choice[], error = "", saved = false) => {
  const show = (c: Choice) => html`<label class="check"><input type="checkbox" name="${c.kind}:${c.name}" value="1" ${c.active ? "checked" : ""}> ${c.name}</label>`;
  return adminPage("الريحة والألوان", "choices", html`<h1>الريحة والألوان</h1><p>دي اللي الزبون بيختار منها في القطع اللي بالأوردر. شيل العلامة عشان تخفي اختيار من الموقع.</p>
${saved ? html`<p class="note" role="status">اتحفظت.</p>` : ""}${error ? html`<p class="note" role="alert">${error}</p>` : ""}
<form method="post" class="two choices"><section><h2>الروايح</h2>${list.filter((c) => c.kind === "scent").map(show)}
<label>ريحة جديدة<input name="new_scent" maxlength="30"></label></section>
<section><h2>الألوان</h2><p class="hint">"${AS_PHOTO}" موجود دايمًا كأول اختيار.</p>${list.filter((c) => c.kind === "color").map((c) => html`<div class="swatch">${show(c)}<input type="color" name="tint:${c.name}" value="${c.tint}" aria-label="درجة ${c.name}"></div>`)}
<div class="swatch"><label>لون جديد<input name="new_color" maxlength="30"></label><input type="color" name="new_tint" value="#8b8d8c" aria-label="درجة اللون الجديد"></div></section>
<button class="btn">احفظ</button></form>`);
};
admin.get("/choices", async (c) => c.html(choicesForm(await allChoices(c.env.DB), "", !!c.req.query("saved"))));
admin.post("/choices", async (c) => {
  const f = await c.req.formData();
  const tint = (k: string, old = "#8b8d8c") => { const v = String(f.get(k) ?? ""); return /^#[0-9a-f]{6}$/i.test(v) ? v : old; };
  const list = (await allChoices(c.env.DB)).map((x) => ({ ...x, active: f.get(`${x.kind}:${x.name}`) ? 1 : 0, tint: x.kind === "color" ? tint(`tint:${x.name}`, x.tint) : "" }));
  const added = (["scent", "color"] as const).map((kind): Choice => ({
    kind, name: String(f.get(`new_${kind}`) ?? "").trim().slice(0, 30), tint: kind === "color" ? tint("new_tint") : "", active: 1, sort: 100,
  })).filter((x) => x.name);
  const bad = (m: string) => c.html(choicesForm(list, m), 400);
  for (const x of added) {
    if (x.name === DECOR || x.name === AS_PHOTO || /[|"]/.test(x.name)) return bad(`"${x.name}" مش اسم ينفع هنا. اختار اسم تاني.`);
    if (list.some((o) => o.kind === x.kind && o.name === x.name)) return bad(`"${x.name}" موجود في القايمة. حط عليه علامة بس.`);
  }
  if (![...list, ...added].some((x) => x.kind === "scent" && x.active)) return bad("سيب ريحة واحدة على الأقل ظاهرة.");
  await c.env.DB.batch([...list, ...added].map((x) => c.env.DB.prepare(`INSERT INTO choices (kind, name, tint, active, sort) VALUES (?,?,?,?,?)
    ON CONFLICT (kind, name) DO UPDATE SET tint = excluded.tint, active = excluded.active`).bind(x.kind, x.name, x.tint, x.active, x.sort)));
  return c.redirect("/admin/choices?saved=1", 303);
});

type FeeRow = { governorate: string; value: string; wrong?: boolean };
const shippingForm = (rows: FeeRow[], saved = false) => {
  const wrong = rows.filter((r) => r.wrong).map((r) => r.governorate);
  return adminPage("الشحن", "shipping", html`<h1>أسعار الشحن</h1><p>سيب الخانة فاضية لو مش بتوصّل للمحافظة. اكتب 0 لو الشحن مجاني.</p>
${saved ? html`<p class="note" role="status">الأسعار اتحفظت.</p>` : ""}${wrong.length ? html`<p class="note" role="alert">السعر لازم يكون رقم صحيح من غير كسور. راجع: ${wrong.join("، ")}. لسه مفيش حاجة اتحفظت.</p>` : ""}
<form method="post" class="rates">${rows.map((r) => html`<label>${r.governorate}<input name="${r.governorate}" inputmode="numeric" value="${r.value}" aria-invalid="${String(!!r.wrong)}"></label>`)}
<button class="btn">احفظ الأسعار</button></form>`);
};

admin.get("/shipping", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM shipping_rates ORDER BY sort").all<Rate>();
  return c.html(shippingForm(results.map((r) => ({ governorate: r.governorate, value: String(r.fee ?? "") })), !!c.req.query("saved")));
});
admin.post("/shipping", async (c) => {
  const f = await c.req.formData();
  const { results } = await c.env.DB.prepare("SELECT * FROM shipping_rates ORDER BY sort").all<Rate>();
  const fees = results.map((r) => [whole(f.get(r.governorate)), r.governorate] as const);
  const isWrong = (fee: number | null) => fee !== null && !(fee >= 0);
  if (fees.some(([fee]) => isWrong(fee))) {
    return c.html(shippingForm(fees.map(([fee, governorate]) => ({ governorate, value: String(f.get(governorate) ?? "").slice(0, 20), wrong: isWrong(fee) }))), 400);
  }
  await c.env.DB.batch(fees.map((v) => c.env.DB.prepare("UPDATE shipping_rates SET fee = ? WHERE governorate = ?").bind(...v)));
  return c.redirect("/admin/shipping?saved=1", 303);
});
