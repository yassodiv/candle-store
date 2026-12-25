import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { changeStatus, createOrder, normalizePhone, parseOrder, type OrderInput } from "../src/orders.ts";
import { body, reset, testEnv } from "./helpers.ts";

let proxy: Awaited<ReturnType<typeof testEnv>>;
let db: D1Database;
before(async () => { proxy = await testEnv(); db = proxy.env.DB; });
beforeEach(() => reset(db));
after(() => proxy.dispose());

const parse = (over = {}) => {
  const r = parseOrder(body(over));
  if ("ok" in r) assert.fail(r.message);
  return r as OrderInput;
};
const stock = async (id: number) => (await db.prepare("SELECT stock FROM products WHERE id=?").bind(id).first<{ stock: number }>())!.stock;
const count = async () => (await db.prepare("SELECT COUNT(*) n FROM orders").first<{ n: number }>())!.n;

test("phone numbers are normalised, wrong ones refused", () => {
  for (const ok of ["01000000000", "+20 100 000 0000", "00201000000000", "٠١٠٠٠٠٠٠٠٠٠"]) assert.equal(normalizePhone(ok), "01000000000", ok);
  for (const bad of ["", "0100000000", "01300000000", "0223456789"]) assert.equal(normalizePhone(bad), null, bad);
});

test("bad input is refused", () => {
  for (const over of [
    { items: [] }, { items: [{ id: 1, qty: -1 }] }, { items: [{ id: 1, qty: 1.5 }] }, { items: [null] },
    { items: [{ id: 1, qty: 15 }, { id: 1, qty: 15 }] }, { key: "x" }, { name: "" }, { address: "قصير" }, { governorate: "" },
  ]) assert.ok("ok" in parseOrder(body(over)), JSON.stringify(over));
  assert.ok("ok" in parseOrder(null));
});

test("an order uses server prices, reduces stock and starts at 1001 or later", async () => {
  const r = await createOrder(db, parse(), "ip");
  assert.ok(r.ok);
  assert.equal(r.total, 560);
  assert.ok(r.id > 1000);
  assert.equal(await stock(1), 3);
});

test("a tampered total is refused and nothing is saved", async () => {
  const r = await createOrder(db, parse({ expectedTotal: 1 }), "ip");
  assert.ok(!r.ok && r.status === 409);
  assert.equal(await count(), 0);
  assert.equal(await stock(1), 5);
});

test("hidden products and places without a shipping price are refused", async () => {
  assert.equal((await createOrder(db, parse({ items: [{ id: 3, qty: 1 }], expectedTotal: 160 }), "ip")).ok, false);
  assert.equal((await createOrder(db, parse({ governorate: "أسوان" }), "ip")).ok, false);
});

test("a double click makes one order", async () => {
  const input = parse();
  const [a, b] = await Promise.all([createOrder(db, input, "ip"), createOrder(db, input, "ip")]);
  assert.ok(a.ok && b.ok && a.id === b.id);
  assert.equal(await count(), 1);
  assert.equal(await stock(1), 3);
});

test("a changed order after a lost reply is never reported as saved", async () => {
  const first = parse();
  const a = await createOrder(db, first, "ip");
  assert.ok(a.ok);
  for (const change of [{ address: "عنوان جديد مختلف تمامًا" }, { phone: "01111111111" }, { items: [{ id: 1, qty: 3 }], expectedTotal: 810 }]) {
    const r = await createOrder(db, { ...first, ...change }, "ip");
    assert.ok(!r.ok && r.status === 409 && r.url === `/thanks/${first.key}`);
  }
  assert.equal(await count(), 1);
});

test("two customers cannot both buy the last candle", async () => {
  const last = { items: [{ id: 2, qty: 1 }], expectedTotal: 360 };
  const rs = await Promise.all([
    createOrder(db, parse(last), "a"), createOrder(db, parse({ ...last, phone: "01111111111" }), "b"),
  ]);
  assert.equal(rs.filter((r) => r.ok).length, 1);
  assert.equal(await stock(2), 0);
  assert.equal(await count(), 1);
});

test("one phone cannot flood the shop", async () => {
  const one = { items: [{ id: 1, qty: 1 }], expectedTotal: 310 };
  await db.prepare("UPDATE products SET stock = 50 WHERE id = 1").run();
  for (let i = 0; i < 5; i++) assert.ok((await createOrder(db, parse(one), "ip")).ok);
  const r = await createOrder(db, parse(one), "ip");
  assert.ok(!r.ok && r.status === 429);
});

test("cancelling restocks once, even from two tabs", async () => {
  const r = await createOrder(db, parse(), "ip");
  assert.ok(r.ok);
  const done = await Promise.all([changeStatus(db, r.id, "new", "cancelled", false), changeStatus(db, r.id, "new", "cancelled", false)]);
  assert.deepEqual(done.sort(), [false, true]);
  assert.equal(await stock(1), 5);
});

test("status moves in order, and a return restocks only when asked", async () => {
  for (const [restock, expected] of [[false, 3], [true, 5]] as const) {
    await reset(db);
    const r = await createOrder(db, parse(), "ip");
    assert.ok(r.ok);
    assert.equal(await changeStatus(db, r.id, "new", "delivered", false), false);
    assert.ok(await changeStatus(db, r.id, "new", "confirmed", false));
    assert.ok(await changeStatus(db, r.id, "confirmed", "shipped", false));
    assert.ok(await changeStatus(db, r.id, "shipped", "returned", restock));
    assert.equal(await stock(1), expected);
  }
});
