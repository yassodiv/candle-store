import { html, raw } from "hono/html";
import type { Product, Status } from "./types.ts";

export const BRAND = "أثر";

export const wordmark = () => html`<img class="wordmark" src="/logo.svg" alt="${BRAND}" width="1276" height="1630">`;

/** A candle that has just been put out, in a 300x380 box. `tint` is any CSS colour. */
function vessel(id: string, tint: string, label: string) {
  const shade = (amount: number) => `stop-color:color-mix(in oklab,${tint} ${amount}%,#0c0e0e)`;
  return html`<defs>
<linearGradient id="${id}b"><stop style="${shade(8)}"/><stop offset=".22" style="${shade(46)}"/><stop offset=".6" style="${shade(20)}"/><stop offset="1" style="${shade(4)}"/></linearGradient>
<linearGradient id="${id}i"><stop style="${shade(4)}"/><stop offset="1" style="${shade(46)}"/></linearGradient>
<radialGradient id="${id}w" cy=".45" r=".6"><stop stop-color="#e0ddd5"/><stop offset="1" stop-color="#a7a49b"/></radialGradient></defs>
<path d="M50 112V338a100 24 0 0 0 200 0V112Z" fill="url(#${id}b)"/>
<ellipse cx="150" cy="112" rx="100" ry="24" fill="#6c7271"/><ellipse cx="150" cy="113" rx="94" ry="20.5" fill="url(#${id}i)"/>
<path d="M57 120a94 20.5 0 0 0 186 0a94 18 0 0 0-186 0Z" fill="url(#${id}w)"/>
<path d="M150 124c0-9-1-15 1-23" stroke="#1d1613" stroke-width="2.6" fill="none" stroke-linecap="round"/><circle cx="151" cy="100" r="2.4" fill="#ff7a3d"/>
${label === BRAND
    ? html`<image href="/label.svg" x="90" y="164" width="120" height="150"/>`
    : html`<text x="150" y="250" text-anchor="middle" font-family="Markazi Text" font-weight="600" font-size="${label.length > 8 ? 32 : 44}" fill="#e4e8e5">${label}</text>`}`;
}

export const heroArt = () => html`<svg class="art" viewBox="0 0 640 1000" aria-hidden="true">
<defs><radialGradient id="floor"><stop stop-opacity=".7"/><stop offset="1" stop-opacity="0"/></radialGradient></defs>
<image class="smoke" href="/smoke.svg" width="640" height="700"/><ellipse cx="320" cy="958" rx="190" ry="24" fill="url(#floor)"/>
<g transform="translate(170 600)">${vessel("hero", "#93a09d", BRAND)}</g></svg>`;

export const money = (n: number) => `${n.toLocaleString("en-US")} جنيه`;

export const STATUS: Record<Status, string> = {
  new: "جديد", confirmed: "متأكد", shipped: "اتشحن", delivered: "اتسلم", cancelled: "ملغي", returned: "مرتجع",
};

const CAIRO = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" });
export const cairoTime = (ms: number) => CAIRO.format(ms);

/** The product photo, or a drawn candle tinted with the product's colour until there is one. */
export function picture(p: Product, eager = false) {
  if (p.image_key) {
    return html`<img src="/img/${p.image_key}" alt="شمعة ${p.name}" width="800" height="800" loading="${eager ? "eager" : "lazy"}">`;
  }
  return html`<svg viewBox="-25 50 350 350" role="img" aria-label="رسم لشمعة ${p.name}">${vessel(`p${p.id}`, "var(--c)", p.name.length <= 12 ? p.name : BRAND)}</svg>`;
}

type Html = ReturnType<typeof html>;

const head = (title: string, css: string) => html`<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/${css}.css">`;

export const shopPage = (title: string, main: Html, opts: { demo?: boolean; script?: Html } = {}) => html`<!doctype html>
<html lang="ar" dir="rtl"><head>${head(title === BRAND ? `${BRAND} Athr | شموع معطرة` : `${title} | ${BRAND}`, "shop")}
<meta name="description" content="شموع معطرة معمولة بالإيد في مصر. الدفع عند الاستلام."></head>
<body>
<a class="skip" href="#main">روح للمحتوى</a>
${opts.demo ? html`<p class="demo">نسخة تجريبية: المنتجات والأسعار للتجربة بس.</p>` : ""}
<header class="top"><a class="home" href="/" aria-label="${BRAND}، الصفحة الرئيسية">${wordmark()}</a>
<nav id="links" aria-label="الرئيسي"><a href="/#candles">القطع</a><a href="/about">عن أثر</a><a href="/shipping">الشحن والاسترجاع</a></nav>
<a class="cart-link" href="/cart">السلة <b data-cart-count hidden></b></a>
<button class="menu" type="button" aria-expanded="false" aria-controls="links">القايمة</button></header>
<main id="main">${main}</main>
<footer><p class="motto">الشمعة تنطفي، <b>والأثر يفضل</b></p>
<p>أثر شموع معمولة بالإيد من الصويا وشمع العسل. حتى الكوباية والكوستر بنصبّهم بإيدينا.</p>
<nav aria-label="معلومات"><a href="/#candles">القطع</a><a href="/about">عن أثر</a><a href="/safety">أمان الشموع</a><a href="/shipping">الشحن والاسترجاع</a><a href="/privacy">الخصوصية</a></nav></footer>
<p class="toast" role="status" data-toast></p>
<script src="/shop.js" defer></script>${opts.script ?? ""}
</body></html>`;

export const adminPage = (title: string, tab: string, main: Html) => html`<!doctype html>
<html lang="ar" dir="rtl"><head>${head(`${title} | لوحة ${BRAND}`, "admin")}<meta name="robots" content="noindex"></head>
<body><header class="bar"><a href="/admin" aria-label="لوحة ${BRAND}">${wordmark()}</a><nav aria-label="اللوحة">
${[["orders", "/admin", "الطلبات"], ["products", "/admin/products", "الشموع"], ["shipping", "/admin/shipping", "الشحن"]].map(
  ([id, href, label]) => html`<a href="${href}" ${tab === id ? raw('aria-current="page"') : ""}>${label}</a>`)}
<a href="/">افتح الموقع</a></nav></header>
<main>${main}</main><script src="/admin.js" defer></script></body></html>`;
