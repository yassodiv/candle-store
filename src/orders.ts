import { sha256 } from "./services.ts";
import { AS_PHOTO, DECOR } from "./types.ts";
import type { Choice, Order, Product, Rate, Status } from "./types.ts";

const HOUR = 3_600_000;
const MAX_PER_PHONE = 5;
// High on purpose: many customers share one address on Egyptian mobile networks.
const MAX_PER_IP = 30;
export const MAX_QTY = 20;

export type Line = { id: number; qty: number; scent: string; color: string };
export type OrderInput = {
  key: string; name: string; phone: string; governorate: string; address: string; notes: string;
  items: Line[]; expectedTotal: number;
};
export type Fail = { ok: false; status: 400 | 409 | 429; message: string; url?: string };
export type Created = { ok: true; id: number; key: string; total: number };

const fail = (status: Fail["status"], message: string): Fail => ({ ok: false, status, message });

export function westernDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
}

/** Returns an 11 digit Egyptian mobile number, or null. */
export function normalizePhone(raw: string): string | null {
  const digits = westernDigits(raw).replace(/\D/g, "").replace(/^(?:00)?20(?=1)/, "0");
  return /^01[0125]\d{8}$/.test(digits) ? digits : null;
}

export function parseOrder(body: unknown): OrderInput | Fail {
  if (typeof body !== "object" || body === null) return fail(400, "الطلب مش مكتمل.");
  const b = body as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const key = text(b.key);
  if (!/^[0-9a-f]{32}$/.test(key)) return fail(400, "حدّث الصفحة وجرّب تاني.");
  const name = text(b.name);
  if (name.length < 2 || name.length > 80) return fail(400, "اكتب اسمك.");
  const phone = normalizePhone(text(b.phone));
  if (!phone) return fail(400, "اكتب رقم موبايل مصري صحيح من 11 رقم.");
  const governorate = text(b.governorate);
  if (!governorate) return fail(400, "اختار المحافظة.");
  const address = text(b.address);
  if (address.length < 10 || address.length > 400) return fail(400, "اكتب العنوان بالتفصيل: المنطقة والشارع ورقم العمارة.");
  const notes = text(b.notes);
  if (notes.length > 400) return fail(400, "الملاحظات طويلة. اختصرها شوية.");

  if (!Array.isArray(b.items) || b.items.length === 0) return fail(400, "السلة فاضية.");
  if (b.items.length > 30) return fail(400, "الأصناف كتير في طلب واحد.");
  const items: Line[] = [];
  const qtyById = new Map<number, number>();
  for (const raw of b.items) {
    const { id, qty, ...choice } = (raw ?? {}) as { id?: unknown; qty?: unknown; scent?: unknown; color?: unknown };
    if (!Number.isInteger(id) || !Number.isInteger(qty) || (qty as number) < 1) return fail(400, "فيه صنف غلط في السلة.");
    qtyById.set(id as number, (qtyById.get(id as number) ?? 0) + (qty as number));
    const line = { id: id as number, qty: qty as number, scent: text(choice.scent).slice(0, 40), color: text(choice.color).slice(0, 40) };
    const same = items.find((i) => i.id === line.id && i.scent === line.scent && i.color === line.color);
    same ? (same.qty += line.qty) : items.push(line);
  }
  for (const qty of qtyById.values()) if (qty > MAX_QTY) return fail(400, `أقصى كمية من الصنف الواحد ${MAX_QTY}.`);

  return {
    key, name, phone, governorate, address, notes,
    items,
    expectedTotal: Number(b.expectedTotal),
  };
}

const findByKey = (db: D1Database, key: string) =>
  db.prepare("SELECT * FROM orders WHERE key = ?").bind(key).first<Order>();

const created = (o: Order): Created => ({ ok: true, id: o.id, key: o.key, total: o.total });

/** A repeat of the same request succeeds. A changed one must never be swallowed as if it had been saved. */
const repeated = (o: Order, fingerprint: string): Created | Fail => o.fingerprint === fingerprint ? created(o) : {
  ...fail(409, `طلبك الأول رقم ${o.id} اتسجّل فعلًا بالبيانات القديمة. لو عايز تعدّله، قول لنا لما نكلمك. ولو عايز طلب جديد كمان، دوس تأكيد تاني.`),
  url: `/thanks/${o.key}`,
};

export async function createOrder(db: D1Database, input: OrderInput, ipHash: string, now = Date.now()): Promise<Created | Fail> {
  const { key: _, ...content } = input;
  const items = [...input.items].sort((a, b) => a.id - b.id || (a.scent + a.color < b.scent + b.color ? -1 : 1));
  const fingerprint = await sha256(JSON.stringify({ ...content, items }));
  const existing = await findByKey(db, input.key);
  if (existing) return repeated(existing, fingerprint);

  const [byPhone, byIp] = await Promise.all([
    db.prepare("SELECT COUNT(*) n FROM orders WHERE phone = ? AND created_at > ?").bind(input.phone, now - HOUR).first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) n FROM rate_hits WHERE bucket = ? AND at > ?").bind(ipHash, now - HOUR).first<{ n: number }>(),
  ]);
  if (byPhone!.n >= MAX_PER_PHONE || byIp!.n >= MAX_PER_IP) return fail(429, "وصلنا منك طلبات كتير. جرّب تاني بعد ساعة.");

  const rate = await db.prepare("SELECT * FROM shipping_rates WHERE governorate = ?").bind(input.governorate).first<Rate>();
  if (!rate || rate.fee === null) return fail(400, "لسه مش بنوصّل للمحافظة دي.");

  const marks = input.items.map(() => "?").join(",");
  const { results } = await db.prepare(`SELECT * FROM products WHERE active = 1 AND id IN (${marks})`)
    .bind(...input.items.map((i) => i.id)).all<Product>();
  const products = new Map(results.map((p) => [p.id, p]));
  const { results: choices } = await db.prepare("SELECT * FROM choices WHERE active = 1").all<Choice>();
  const offered = (kind: Choice["kind"], name: string) => choices.some((c) => c.kind === kind && c.name === name);

  let subtotal = 0;
  for (const { id, qty, scent, color } of input.items) {
    const p = products.get(id);
    if (!p) return fail(409, "فيه شمعة في السلة مبقتش متاحة. راجع السلة.");
    const fits = p.made_to_order
      ? (p.scent === DECOR ? scent === "" : offered("scent", scent)) && (color === AS_PHOTO || offered("color", color))
      : scent === "" && color === "";
    if (!fits) return fail(409, `اختيار الريحة أو اللون في "${p.name}" مبقاش متاح. شيلها من السلة واختارها تاني.`);
    if (!p.made_to_order && p.stock < qty) return fail(409, p.stock === 0 ? `"${p.name}" خلصت.` : `المتاح من "${p.name}" هو ${p.stock} بس.`);
    subtotal += p.price * qty;
  }
  const total = subtotal + rate.fee;
  // Never charge a total the customer did not see.
  if (total !== input.expectedTotal) return fail(409, "السعر اتغيّر. راجع الإجمالي الجديد وأكّد تاني.");

  // One transaction. Overselling breaks CHECK (stock >= 0), a double click breaks UNIQUE (key);
  // either one rolls everything back.
  try {
    await db.batch([
      db.prepare(`INSERT INTO orders (key,fingerprint,name,phone,governorate,address,notes,subtotal,shipping,total,created_at,updated_at)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(input.key, fingerprint, input.name, input.phone, input.governorate, input.address, input.notes, subtotal, rate.fee, total, now, now),
      ...input.items.flatMap(({ id, qty, scent, color }) => {
        const p = products.get(id)!;
        return [
          db.prepare(`INSERT INTO order_items (order_id,product_id,name,unit_price,qty,scent,color,from_stock)
                      SELECT id, ?, ?, ?, ?, ?, ?, ? FROM orders WHERE key = ?`).bind(id, p.name, p.price, qty, scent, color, p.made_to_order ? 0 : 1, input.key),
          ...(p.made_to_order ? [] : [db.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").bind(qty, id)]),
        ];
      }),
      db.prepare("DELETE FROM rate_hits WHERE at < ?").bind(now - HOUR),
      db.prepare("INSERT INTO rate_hits (bucket, at) VALUES (?, ?)").bind(ipHash, now),
    ]);
  } catch (err) {
    const raced = await findByKey(db, input.key);
    if (raced) return repeated(raced, fingerprint);
    if (String(err).includes("CHECK constraint failed")) return fail(409, "الكمية خلصت وإنت بتطلب. راجع السلة.");
    throw err;
  }
  return created((await findByKey(db, input.key))!);
}

export const NEXT: Record<Status, Status[]> = {
  new: ["confirmed", "cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["delivered", "returned"],
  delivered: ["returned"],
  cancelled: [],
  returned: [],
};

/** Moves an order forward. Returns false if it is no longer in `from` or the move is not allowed. */
export async function changeStatus(
  db: D1Database, id: number, from: Status, to: Status, restockReturn: boolean, now = Date.now(),
): Promise<boolean> {
  if (!NEXT[from]?.includes(to)) return false;
  const restock = to === "cancelled" || (to === "returned" && restockReturn);
  const move = db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status = ?").bind(to, now, id, from);
  // The stock update checks `from` too, so two open tabs cannot restock the same order twice.
  const steps = restock
    ? [db.prepare(`UPDATE products
          SET stock = stock + (SELECT SUM(qty) FROM order_items WHERE order_id = ?1 AND product_id = products.id AND from_stock = 1)
          WHERE id IN (SELECT product_id FROM order_items WHERE order_id = ?1 AND from_stock = 1)
            AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status = ?2)`).bind(id, from), move]
    : [move];
  const res = await db.batch(steps);
  return res[res.length - 1]!.meta.changes === 1;
}
