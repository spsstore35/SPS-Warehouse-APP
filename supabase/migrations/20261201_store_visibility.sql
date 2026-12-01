-- Per-surface visibility for public items: the /order form vs the /website store.
-- Antony (voice note, 1 Dec 2026): the store list must be independent from the /order list;
-- both keep feeding the same orders system. Defaults preserve current behavior: every item
-- already open stays visible on BOTH surfaces, so nothing disappears when this lands.
alter table public.public_sale_items
  add column if not exists show_in_order boolean not null default true,
  add column if not exists show_in_store boolean not null default true;
