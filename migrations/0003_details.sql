-- Glass is now a choice too. The list lives in MATERIALS (src/types.ts), so the column no longer repeats it.
ALTER TABLE products ADD COLUMN material_any TEXT NOT NULL DEFAULT '';
UPDATE products SET material_any = material;
ALTER TABLE products DROP COLUMN material;
ALTER TABLE products RENAME COLUMN material_any TO material;
-- Free text the owner writes. Empty means it is not shown on the site.
ALTER TABLE products ADD COLUMN size TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN wick TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN ready_in TEXT NOT NULL DEFAULT '';
