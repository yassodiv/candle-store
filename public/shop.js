const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const $ = (s) => document.querySelector(s);
const money = (n) => `${n.toLocaleString("en-US")} جنيه`;
let cart = read("wanas-cart", {});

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
  timer = setTimeout(() => el.classList.remove("on"), 2500);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-add]");
  if (!b) return;
  cart = read("wanas-cart", {});
  cart[b.dataset.add] = Math.min((cart[b.dataset.add] ?? 0) + 1, 20);
  toast(write("wanas-cart", cart) ? `${b.dataset.name} اتضافت للسلة` : "المتصفح مانع حفظ السلة. جرّب من غير وضع التصفح الخاص.");
  showCount();
});
// Keeps the count right after the back button or a change in another tab.
addEventListener("pageshow", () => { cart = read("wanas-cart", {}); showCount(); });

const form = $("[data-order]");
if (form) checkout();

async function checkout() {
  let products = [];
  const error = $("[data-error]");

  const load = async () => {
    const res = await fetch("/api/catalog");
    if (!res.ok) throw new Error();
    products = await res.json();
    let changed = false;
    for (const id of Object.keys(cart)) {
      const p = products.find((x) => String(x.id) === id);
      const max = p ? Math.min(p.stock, 20) : 0;
      if (cart[id] > max) { changed = true; max ? (cart[id] = max) : delete cart[id]; }
    }
    write("wanas-cart", cart);
    draw();
    return changed;
  };
  const totals = () => {
    const subtotal = products.reduce((s, p) => s + p.price * (cart[p.id] ?? 0), 0);
    const fee = form.governorate.selectedOptions[0]?.dataset.fee;
    return { subtotal, fee: fee === undefined ? null : Number(fee) };
  };
  const drawTotals = () => {
    const { subtotal, fee } = totals();
    $("[data-subtotal]").textContent = money(subtotal);
    $("[data-shipping]").textContent = fee === null ? "اختار المحافظة" : money(fee);
    $("[data-total]").textContent = money(subtotal + (fee ?? 0));
  };
  function draw() {
    const lines = products.filter((p) => cart[p.id]);
    $("[data-empty]").hidden = lines.length > 0;
    $("[data-filled]").hidden = lines.length === 0;
    $("[data-lines]").replaceChildren(...lines.map((p) => {
      const li = document.createElement("li");
      const name = Object.assign(document.createElement("span"), { textContent: p.name });
      const qty = Object.assign(document.createElement("div"), { className: "qty" });
      const btn = (label, text, step, off) => {
        const b = Object.assign(document.createElement("button"), { type: "button", textContent: text, disabled: off });
        b.setAttribute("aria-label", `${label} ${p.name}`);
        b.dataset.step = `${p.id}:${step}`;
        b.onclick = () => {
          const next = cart[p.id] + step;
          next > 0 ? (cart[p.id] = next) : delete cart[p.id];
          write("wanas-cart", cart); draw(); showCount();
          $(`[data-step="${p.id}:${step}"]:enabled`)?.focus();
        };
        return b;
      };
      const n = Object.assign(document.createElement("output"), { textContent: cart[p.id] });
      qty.append(btn("زوّد", "+", 1, cart[p.id] >= Math.min(p.stock, 20)), n, btn("قلّل", "−", -1, false));
      li.append(name, qty, Object.assign(document.createElement("b"), { textContent: money(p.price * cart[p.id]) }));
      return li;
    }));
    drawTotals();
  }

  form.governorate.onchange = drawTotals;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector("button");
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = "بنسجّل طلبك...";
    error.textContent = "";
    // The same key is reused until the order is confirmed, so a retry never makes a second order.
    let key = read("wanas-key", null);
    if (!key) {
      key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
      write("wanas-key", key);
    }
    const f = new FormData(form);
    const { subtotal, fee } = totals();
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          key, name: f.get("name"), phone: f.get("phone"), governorate: f.get("governorate"),
          address: f.get("address"), notes: f.get("notes"), turnstile: f.get("cf-turnstile-response"),
          items: Object.entries(cart).map(([id, qty]) => ({ id: Number(id), qty })), expectedTotal: subtotal + (fee ?? 0),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        cart = {};
        write("wanas-cart", cart);
        try { localStorage.removeItem("wanas-key"); } catch {}
        location.href = data.url;
        return;
      }
      error.textContent = data.message;
      if (res.status === 409) { await load(); showCount(); }
    } catch {
      error.textContent = "الاتصال قطع. طلبك محفوظ هنا، دوس تاني لما النت يرجع.";
    }
    window.turnstile?.reset();
    button.disabled = false;
    button.textContent = "أكّد الطلب";
  };

  try {
    if (await load()) toast("عدّلنا السلة حسب المتاح دلوقتي");
    showCount();
  } catch {
    $("[data-empty]").hidden = false;
    $("[data-empty]").textContent = "مقدرناش نحمّل السلة. حدّث الصفحة.";
  }
}
