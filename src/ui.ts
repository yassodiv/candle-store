import { html, raw } from "hono/html";
import type { Product, Status } from "./types.ts";

export const BRAND = "ونس";

// The word is drawn without the dot of its noon; the flame is the dot.
const MARK = "M638 -544Q630 -544 628 -539Q626 -534 624 -527Q617 -501 603 -485Q588 -469 562 -461Q563 -468 563 -474Q563 -481 563 -488L563 -497Q563 -513 551 -513Q543 -513 537 -502Q532 -494 528 -482Q524 -470 516 -464Q460 -429 440 -429Q437 -429 436 -430Q427 -447 418 -465Q409 -483 400 -503Q396 -511 389 -510Q382 -510 379 -502L326 -371Q335 -342 343 -312Q350 -283 350 -245L350 -242Q339 -232 327 -223Q315 -214 301 -206Q272 -189 234 -175Q195 -162 150 -162Q137 -162 124 -163Q110 -164 94 -167Q71 -177 62 -190Q53 -204 53 -230Q53 -238 54 -247Q55 -257 57 -265Q63 -293 76 -317Q88 -342 99 -364Q104 -375 110 -385Q116 -396 116 -410Q116 -428 99 -428Q89 -428 80 -413Q59 -375 43 -339Q27 -304 16 -272Q-7 -206 -7 -161Q-7 -159 -7 -157Q-7 -156 -7 -153Q-7 -151 -6 -149Q-6 -148 -6 -146Q-1 -101 17 -66Q34 -31 66 -15L66 -16Q82 -9 99 -4Q115 0 132 0Q151 0 171 -4Q191 -9 213 -16Q299 -48 353 -127Q369 -149 380 -169Q390 -189 397 -206L426 -282Q439 -287 452 -292Q464 -297 477 -304L480 -305Q485 -302 493 -302Q495 -302 501 -304Q530 -311 557 -323Q584 -335 600 -354Q624 -386 636 -431Q647 -476 652 -527L652 -531Q650 -544 638 -544ZM753 -381Q773 -398 789 -418Q805 -439 819 -462Q849 -510 851 -581Q852 -648 828 -717Q826 -725 819 -725Q812 -726 807 -719L733 -610Q729 -606 731 -600Q739 -573 746 -550Q752 -528 756 -505Q733 -491 712 -484Q690 -478 663 -474Q636 -471 594 -466Q586 -464 584 -455L562 -335Q561 -329 565 -324Q568 -320 574 -321Q630 -326 676 -339Q721 -353 753 -381ZM1170 -266L1170 -267Q1188 -245 1232 -245Q1248 -245 1261 -248Q1263 -244 1264 -241Q1264 -240 1264 -238Q1264 -237 1264 -235Q1264 -234 1265 -233Q1265 -233 1265 -233L1265 -232Q1238 -202 1197 -185Q1114 -151 1028 -118Q942 -85 866 -43Q857 -37 857 -25Q857 -10 873 -8Q902 -6 932 -3Q962 0 992 0Q996 0 997 0Q998 0 1002 0Q1027 0 1049 -2Q1071 -4 1093 -8L1093 -8Q1143 -18 1185 -46Q1227 -75 1261 -113Q1294 -152 1316 -193Q1331 -222 1342 -257Q1353 -293 1354 -333L1354 -339Q1354 -408 1306 -457Q1299 -464 1288 -471Q1276 -478 1262 -478Q1249 -478 1236 -465Q1218 -445 1206 -420Q1194 -396 1182 -370Q1175 -356 1166 -337Q1156 -319 1156 -301Q1156 -289 1160 -281Q1164 -273 1170 -266Z";
const FLAME = "M815 -1090C840 -1000 910 -940 910 -855C910 -790 868 -748 815 -748C762 -748 720 -790 720 -852C720 -935 800 -975 815 -1090Z";

export const wordmark = () => raw(
  `<svg class="wordmark" viewBox="-20 -1110 1390 1130" role="img" aria-label="${BRAND}"><path fill="currentColor" d="${MARK}"/><path class="flame" d="${FLAME}"/></svg>`,
);

export const money = (n: number) => `${n.toLocaleString("en-US")} جنيه`;

export const STATUS: Record<Status, string> = {
  new: "جديد", confirmed: "متأكد", shipped: "اتشحن", delivered: "اتسلم", cancelled: "ملغي", returned: "مرتجع",
};

const CAIRO = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" });
export const cairoTime = (ms: number) => CAIRO.format(ms);

/** The product photo, or a drawn candle in the product's colour until there is one. */
export function picture(p: Product, eager = false) {
  if (p.image_key) {
    return html`<img src="/img/${p.image_key}" alt="شمعة ${p.name}" width="800" height="800" loading="${eager ? "eager" : "lazy"}">`;
  }
  return html`<svg viewBox="0 0 200 200" role="img" aria-label="رسم لشمعة ${p.name}">
    <ellipse cx="100" cy="176" rx="62" ry="7" fill="#2b1638" opacity=".14"/>
    <path d="M100 34c5 14 13 19 13 30a13 13 0 0 1-26 0c0-12 11-16 13-30Z" fill="#ff9d2e"/>
    <path d="M100 76v18" stroke="#2b1638" stroke-width="3" stroke-linecap="round"/>
    <path d="M54 92h92v72a10 10 0 0 1-10 10H64a10 10 0 0 1-10-10Z" fill="var(--c)"/>
    <path d="M50 76v88a14 14 0 0 0 14 14h72a14 14 0 0 0 14-14V76" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="5" stroke-linecap="round"/>
    <rect x="68" y="112" width="64" height="42" rx="3" fill="#fffdfa"/>
    <text x="100" y="140" text-anchor="middle" font-family="Aref Ruqaa" font-weight="700" font-size="20" fill="#2b1638">${p.name.length <= 9 ? p.name : BRAND}</text>
  </svg>`;
}

type Html = ReturnType<typeof html>;

const head = (title: string, css: string) => html`<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/${css}.css">`;

export const shopPage = (title: string, main: Html, opts: { demo?: boolean; script?: Html } = {}) => html`<!doctype html>
<html lang="ar" dir="rtl"><head>${head(title === BRAND ? `${BRAND} | شموع معطرة` : `${title} | ${BRAND}`, "shop")}
<meta name="description" content="شموع معطرة معمولة بالإيد في مصر. الدفع عند الاستلام."></head>
<body>
<a class="skip" href="#main">روح للمحتوى</a>
${opts.demo ? html`<p class="demo">نسخة تجريبية: المنتجات والأسعار للتجربة بس.</p>` : ""}
<header class="top"><a href="/" aria-label="${BRAND}، الصفحة الرئيسية">${wordmark()}</a>
<nav aria-label="الرئيسي"><a href="/#candles">الشموع</a><a href="/about">عن ونس</a><a class="cart-link" href="/cart">السلة <b data-cart-count hidden></b></a></nav></header>
<main id="main">${main}</main>
<footer><div>${wordmark()}<p>شموع معطرة معمولة بالإيد في مصر.</p></div>
<nav aria-label="معلومات"><a href="/safety">أمان الشموع</a><a href="/shipping">الشحن والاسترجاع</a><a href="/privacy">الخصوصية</a></nav></footer>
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
