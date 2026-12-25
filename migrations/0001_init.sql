CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  scent TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  weight_g INTEGER,
  burn_hours INTEGER,
  price INTEGER NOT NULL CHECK (price > 0),       -- whole EGP
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  color TEXT NOT NULL DEFAULT '#e8c56b',
  image_key TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE shipping_rates (
  governorate TEXT PRIMARY KEY,
  fee INTEGER CHECK (fee >= 0),                   -- NULL = we do not ship there yet
  sort INTEGER NOT NULL
);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,                       -- idempotency key and private thank-you link
  fingerprint TEXT NOT NULL,                      -- hash of the request, to tell a retry from a changed order
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  governorate TEXT NOT NULL,
  address TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL,
  shipping INTEGER NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','confirmed','shipped','delivered','cancelled','returned')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  notified_at INTEGER                             -- when the owner's alert was accepted
);
CREATE INDEX orders_status ON orders (status, created_at);
CREATE INDEX orders_phone ON orders (phone, created_at);
INSERT INTO sqlite_sequence (name, seq) VALUES ('orders', 1000);

CREATE TABLE order_items (
  order_id INTEGER NOT NULL REFERENCES orders (id),
  product_id INTEGER NOT NULL REFERENCES products (id),
  name TEXT NOT NULL,
  unit_price INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (order_id, product_id)
);

-- One-time tokens, so pressing save twice changes the stock once
CREATE TABLE form_tokens (token TEXT PRIMARY KEY, at INTEGER NOT NULL);

CREATE TABLE rate_hits (bucket TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX rate_hits_bucket ON rate_hits (bucket, at);

INSERT INTO shipping_rates (governorate, fee, sort) VALUES
('القاهرة',NULL,1),('الجيزة',NULL,2),('الإسكندرية',NULL,3),('القليوبية',NULL,4),
('الدقهلية',NULL,5),('الشرقية',NULL,6),('الغربية',NULL,7),('المنوفية',NULL,8),
('البحيرة',NULL,9),('كفر الشيخ',NULL,10),('دمياط',NULL,11),('بورسعيد',NULL,12),
('الإسماعيلية',NULL,13),('السويس',NULL,14),('الفيوم',NULL,15),('بني سويف',NULL,16),
('المنيا',NULL,17),('أسيوط',NULL,18),('سوهاج',NULL,19),('قنا',NULL,20),
('الأقصر',NULL,21),('أسوان',NULL,22),('البحر الأحمر',NULL,23),('الوادي الجديد',NULL,24),
('مطروح',NULL,25),('شمال سيناء',NULL,26),('جنوب سيناء',NULL,27);
