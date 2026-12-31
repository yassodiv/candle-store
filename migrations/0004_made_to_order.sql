-- Scents and colors a customer can choose from. A hidden one stays here, so it can be shown again.
CREATE TABLE choices (
  kind TEXT NOT NULL CHECK (kind IN ('scent', 'color')),
  name TEXT NOT NULL,
  tint TEXT NOT NULL DEFAULT '',                  -- the swatch of a color, like #7a1f33
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, name)
);
INSERT INTO choices (kind, name, tint, sort) VALUES
('scent','التوت البري','',1),('scent','التوت المسكّر','',2),('scent','الفانيليا','',3),('scent','الورد','',4),('scent','العود','',5),
('color','أبيض','#f2eee4',1),('color','بيج','#d3bd9c',2),('color','رمادي','#8b8d8c',3),('color','أسود','#26262a',4),
('color','أزرق','#5b84ad',5),('color','أخضر','#3d7a5a',6),('color','وردي','#d9a0a5',7),('color','نبيتي','#7a2a40',8);

-- A made-to-order piece has no stock: the customer picks its scent and color.
ALTER TABLE products ADD COLUMN made_to_order INTEGER NOT NULL DEFAULT 0;

-- One order can hold the same piece with different choices, so the choice joins the key.
CREATE TABLE order_lines (
  order_id INTEGER NOT NULL REFERENCES orders (id),
  product_id INTEGER NOT NULL REFERENCES products (id),
  name TEXT NOT NULL,
  unit_price INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  scent TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '',
  from_stock INTEGER NOT NULL DEFAULT 1,          -- 0 = made to order, so a cancelled order adds nothing to stock
  PRIMARY KEY (order_id, product_id, scent, color)
);
INSERT INTO order_lines (order_id, product_id, name, unit_price, qty) SELECT order_id, product_id, name, unit_price, qty FROM order_items;
DROP TABLE order_items;
ALTER TABLE order_lines RENAME TO order_items;
