const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const forget = (k) => { try { localStorage.removeItem(k); } catch {} };
const $ = (s) => document.querySelector(s);
const money = (n) => `${n.toLocaleString("en-US")} جنيه`;
const MAX = 20;
let cart = read("athr-cart", {});
let quantity = 1;

// A cart line is a piece, or a piece with its chosen scent and color: "3" or "3|الورد|نبيتي".
const lineKey = (id, scent, color) => color ? [id, scent, color].join("|") : String(id);
const readLine = (key) => { const [id, scent = "", color = ""] = key.split("|"); return { id: Number(id), scent, color }; };
const countOf = (id) => Object.entries(cart).reduce((n, [key, qty]) => n + (readLine(key).id === Number(id) ? qty : 0), 0);
const choiceText = ({ scent, color }) => [scent && `الريحة: ${scent}`, color && `اللون: ${color}`].filter(Boolean).join("، ");

function showCount() {
  const n = Object.values(cart).reduce((a, b) => a + b, 0);
  const el = $("[data-cart-count]");
  el.textContent = n;
  el.hidden = n === 0;
}
let timer;
function toast(text) {
  const el = $("[data-toast]");
  el.textContent = text;
  el.classList.add("on");
  clearTimeout(timer);
  timer = setTimeout(() => { el.classList.remove("on"); el.textContent = ""; }, 3000);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-add]");
  if (!b) return;
  cart = read("athr-cart", {});
  const { add: id, name, stock } = b.dataset;
  const picked = (field) => $(`[data-choose] [name="${field}"]:checked`)?.value ?? "";
  const key = "made" in b.dataset ? lineKey(id, picked("scent"), picked("color")) : id;
  const had = countOf(id);
  // The chosen quantity belongs to this page's piece, not to the other pieces below it.
  const asked = b.closest(".add, .bar") ? quantity : 1;
  const added = Math.min(asked, Math.min(Number(stock), MAX) - had);
  if (added <= 0) return toast(`${name}: كل المتاح في السلة خلاص`);
  cart[key] = (cart[key] ?? 0) + added;
  const some = added > 1 ? `${name} × ${added}` : name;
  toast(!write("athr-cart", cart) ? "المتصفح مانع حفظ السلة. جرّب من غير وضع التصفح الخاص."
    : added < asked ? `ضفنا ${added} بس من ${name}، ده كل المتاح` : `${some} اتضافت للسلة`);
  showCount();
});

const menu = $(".menu");
const showMenu = (on) => menu.setAttribute("aria-expanded", on);
document.addEventListener("click", (e) => {
  if (menu.contains(e.target)) showMenu(menu.getAttribute("aria-expanded") !== "true");
  else if (e.target.closest("#links a") || !e.target.closest("#links")) showMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || menu.getAttribute("aria-expanded") !== "true") return;
  showMenu(false);
  menu.focus();
});

const hero = $("[data-hero]");
if (hero) {
  const button = $("[data-snuff]");
  const toggle = () => { button.textContent = hero.classList.toggle("off") ? "ولّعها تاني" : "اطفي الشمعة"; };
  button.onclick = $("[data-flame]").onclick = toggle;
}

// Scent links work as plain pages. Here only the pieces are swapped, so the page keeps its place.
let shownUrl = location.pathname + location.search;
let latest = 0;
async function showPieces(url, focus) {
  const turn = ++latest;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error();
    const page = new DOMParser().parseFromString(await res.text(), "text/html");
    if (turn !== latest) return;
    const parts = [...document.querySelectorAll("[data-part]")].map((el) => [el, page.querySelector(`[data-part="${el.dataset.part}"]`)]);
    if (parts.some(([, next]) => !next)) throw new Error();
    for (const [el, next] of parts) el.replaceChildren(...next.childNodes);
    shownUrl = url.pathname + url.search;
    if (focus === undefined) return;
    history.pushState(null, "", url);
    ([...document.querySelectorAll("[data-filter]")].find((a) => a.dataset.filter === focus) ?? $("[data-filter]"))?.focus({ preventScroll: true });
  } catch {
    if (turn === latest) focus === undefined ? location.reload() : location.assign(url);
  }
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-filter]");
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  showPieces(new URL(a.href), a.dataset.filter);
});
addEventListener("popstate", () => {
  if ($("[data-part]") && location.pathname + location.search !== shownUrl) showPieces(new URL(location.href));
});

const pieceEl = $("[data-piece]");
if (pieceEl) {
  const price = Number(pieceEl.dataset.price);
  const max = Math.min(Number(pieceEl.dataset.max), MAX);
  const gov = $("[data-gov]");
  const drawPiece = () => {
    if ($("[data-n]")) $("[data-n]").textContent = quantity;
    for (const b of document.querySelectorAll("[data-q]")) b.setAttribute("aria-disabled", b.dataset.q === "1" ? quantity >= max : quantity <= 1);
    $("[data-sum]").textContent = money(price) + (quantity > 1 ? `، والـ ${quantity} بـ ${money(price * quantity)}` : "");
    if ($(".bar")) {
      $("[data-bar-name]").textContent = $(".info h1").textContent + (quantity > 1 ? ` × ${quantity}` : "");
      $("[data-bar-sum]").textContent = money(price * quantity);
    }
    if (!gov) return;
    const fee = gov.selectedOptions[0]?.dataset.fee;
    $("[data-fee-text]").textContent = fee === undefined ? "" : `الشحن ${money(Number(fee))}. الإجمالي ${money(price * quantity + Number(fee))}.`;
  };
  for (const b of document.querySelectorAll("[data-q]")) b.onclick = () => {
    quantity = Math.max(1, Math.min(quantity + Number(b.dataset.q), max));
    drawPiece();
  };
  if (gov) {
    gov.value = read("athr-gov", "");
    if (!gov.value) gov.value = "";
    gov.onchange = () => { write("athr-gov", gov.value); drawPiece(); };
  }
  drawPiece();
}

const form = $("[data-order]");
// The cart can change in another tab, or while this page sits behind the back button.
let refresh = () => { cart = read("athr-cart", {}); showCount(); };
addEventListener("pageshow", (e) => { if (e.persisted) refresh(true); });
addEventListener("storage", (e) => { if (e.key === "athr-cart" || e.key === null) refresh(); });
showCount();
if (form) checkout();

function checkout() {
  let products = [];
  let sending = false;
  const button = form.querySelector("button");
  const error = $("[data-error]");
  const notice = $("[data-notice]");

  const setSending = (on, label = "أكّد الطلب") => { sending = on; button.disabled = on; button.textContent = label; };

  /** Gets current prices, stock and shipping, and trims the cart to what is available. */
  async function load() {
    const res = await fetch("/api/catalog");
    if (!res.ok) throw new Error();
    const data = await res.json();
    products = data.products;
    cart = read("athr-cart", {});
    let changed = false;
    const old = cart;
    cart = {};
    for (const [key, qty] of Object.entries(old)) {
      const { id, scent, color } = readLine(key);
      const p = products.find((x) => x.id === id);
      if (!p) { changed = true; continue; }
      // A line saved before the piece became made to order gets the scent and color of its photo.
      const decor = p.scent === "قطعة ديكور";
      const next = !p.made ? { scent: "", color: "" } : color ? { scent, color } : { scent: decor ? "" : data.scents.includes(p.scent) ? p.scent : data.scents[0], color: data.colors[0] };
      const offered = !p.made || (data.colors.includes(next.color) && (decor ? !next.scent : data.scents.includes(next.scent)));
      const fits = offered ? Math.min(qty, Math.min(p.stock, MAX) - countOf(id)) : 0;
      const nextKey = lineKey(id, next.scent, next.color);
      if (fits !== qty || nextKey !== key) changed = true;
      if (fits > 0) cart[nextKey] = (cart[nextKey] ?? 0) + fits;
    }
    if (changed) write("athr-cart", cart);

    const chosen = form.governorate.value || read("athr-gov", "");
    form.governorate.replaceChildren(new Option("اختار", ""), ...data.rates.map((r) => {
      const o = new Option(r.governorate, r.governorate);
      o.dataset.fee = r.fee;
      return o;
    }));
    form.governorate.value = data.rates.some((r) => r.governorate === chosen) ? chosen : "";
    draw();
    return changed;
  }

  const totals = () => {
    const subtotal = products.reduce((s, p) => s + p.price * countOf(p.id), 0);
    const fee = form.governorate.selectedOptions[0]?.dataset.fee;
    return { subtotal, fee: fee === undefined ? null : Number(fee) };
  };
  function drawTotals() {
    const { subtotal, fee } = totals();
    $("[data-subtotal]").textContent = money(subtotal);
    $("[data-shipping]").textContent = fee === null ? "اختار المحافظة" : money(fee);
    $("[data-total]").textContent = money(subtotal + (fee ?? 0));
  }

  function change(p, key, step) {
    cart = read("athr-cart", {});
    const had = cart[key] ?? 0;
    const next = Math.min(had + step, had + Math.min(p.stock, MAX) - countOf(p.id));
    next > 0 ? (cart[key] = next) : delete cart[key];
    write("athr-cart", cart);
    draw();
    toast(next > 0 ? `${p.name}: ${next}` : `${p.name} اتشالت من السلة`);
    // The list was rebuilt, so put keyboard focus back on the nearest useful control.
    ($(`[data-step="${key}:${step}"]:enabled`) ?? $(`[data-step="${key}:${-step}"]:enabled`)
      ?? $("[data-lines] button:enabled") ?? $("[data-empty] a"))?.focus();
  }

  function draw() {
    const lines = products.flatMap((p) => Object.keys(cart).filter((key) => readLine(key).id === p.id).map((key) => [p, key]));
    $("[data-empty]").hidden = lines.length > 0;
    $("[data-filled]").hidden = lines.length === 0;
    $("[data-lines]").replaceChildren(...lines.map(([p, key]) => {
      const choice = choiceText(readLine(key));
      const make = (tag, props) => Object.assign(document.createElement(tag), props);
      const step = (label, text, by, off) => {
        const b = make("button", { type: "button", textContent: text, disabled: off, onclick: () => change(p, key, by) });
        b.setAttribute("aria-label", [label, p.name, choice].filter(Boolean).join(" "));
        b.dataset.step = `${key}:${by}`;
        return b;
      };
      const li = document.createElement("li");
      const qty = make("div", { className: "qty" });
      qty.append(step(cart[key] > 1 ? "قلّل" : "شيل", "−", -1, false), make("span", { className: "n", textContent: cart[key] }), step("زوّد", "+", 1, countOf(p.id) >= Math.min(p.stock, MAX)));
      const pic = make("div", { className: "thumb" });
      if (p.image) pic.append(make("img", { src: p.image, alt: "", width: 84, height: 100 }));
      const name = make("h2", {});
      name.append(make("a", { href: `/candles/${encodeURIComponent(p.slug)}`, textContent: p.name }));
      const text = make("div", { className: "what" });
      text.append(name, make("p", { className: "scent", textContent: choice || p.scent }));
      li.append(pic, text, qty, make("b", { textContent: money(p.price * cart[key]) }));
      return li;
    }));
    drawTotals();
    showCount();
  }

  /** Waits for a fresh bot-check token. A used token is refused, and a new one takes a moment. */
  async function botToken() {
    if (!form.querySelector(".cf-turnstile")) return "";
    for (let i = 0; i < 60; i++) {
      const token = new FormData(form).get("cf-turnstile-response");
      if (token) return token;
      await new Promise((r) => setTimeout(r, 250));
    }
    return null;
  }

  function showError(text, url) {
    // An emptied cart hides the form, so the reason goes above it.
    const el = $("[data-filled]").hidden ? notice : error;
    el.textContent = text;
    if (url) el.append(" ", Object.assign(document.createElement("a"), { href: url, textContent: "شوف الطلب المسجّل" }));
  }

  async function send() {
    const token = await botToken();
    if (token === null) return showError("التأكد إنك مش روبوت لسه ماخلصش. لو ظهر مربع فوق الزرار دوس عليه، وجرّب تاني.");
    setSending(true, "بنسجّل طلبك...");
    // The same key is reused until the order is confirmed, so a retry never makes a second order.
    let key = read("athr-key", null);
    if (!key) {
      key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
      write("athr-key", key);
    }
    const f = new FormData(form);
    const { subtotal, fee } = totals();
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          key, name: f.get("name"), phone: f.get("phone"), governorate: f.get("governorate"),
          address: f.get("address"), notes: f.get("notes"), turnstile: token,
          items: Object.entries(cart).map(([key, qty]) => ({ ...readLine(key), qty })), expectedTotal: subtotal + (fee ?? 0),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        forget("athr-key");
        cart = {};
        write("athr-cart", cart);
        location.replace(data.url);
        return true;
      }
      if (data.url) forget("athr-key"); // that key belongs to an order that is already saved
      if (res.status === 409) await load();
      showError(data.message, data.url);
    } catch {
      showError("الاتصال قطع. بياناتك لسه مكتوبة هنا، دوس تاني لما النت يرجع.");
    }
    window.turnstile?.reset();
  }

  form.governorate.onchange = () => { write("athr-gov", form.governorate.value); drawTotals(); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (sending) return;
    error.textContent = notice.textContent = "";
    if (JSON.stringify(read("athr-cart", {})) !== JSON.stringify(cart)) {
      await refresh();
      return showError("السلة اتغيّرت في صفحة تانية. راجعها وأكّد.");
    }
    setSending(true, "ثانية واحدة...");
    if (!(await send())) setSending(false);
  };

  refresh = async (returned = false) => {
    if (sending && !returned) return;
    setSending(false);
    try {
      if (await load()) toast("عدّلنا السلة حسب المتاح دلوقتي");
    } catch {
      notice.textContent = "مقدرناش نحمّل السلة. حدّث الصفحة.";
    }
  };
  refresh();
}
