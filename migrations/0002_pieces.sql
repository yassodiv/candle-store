-- What a piece is made of, and what comes with it. Empty means the owner has not filled it in yet.
ALTER TABLE products ADD COLUMN material TEXT NOT NULL DEFAULT '' CHECK (material IN ('', 'كونكريت', 'ريزن'));
ALTER TABLE products ADD COLUMN includes TEXT NOT NULL DEFAULT '';  -- from INCLUDES in src/types.ts, joined with '، '
