-- Per-item "Store POS" switch (same table as the Order form / Store website switches).
-- Default false: an item shows in the Store POS only after it is ticked.
-- The POS side (SPS-POS migration/06) reads this column. Safe to re-run.
alter table public.public_sale_items
  add column if not exists show_in_pos boolean not null default false;
