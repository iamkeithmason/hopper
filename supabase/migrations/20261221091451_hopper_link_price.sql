-- HOP-47: the price on a product page, read from its markup (schema.org Product JSON-LD, product:price meta, or
-- itemprop="price") when hopper-api fetches the link: { amount, currency, from (a range's lowest), source, read_at }.
-- A price is a snapshot, so it keeps the day it was read; a refetch with no price keeps the last one.
alter table hopper.note_links add column if not exists price jsonb;
comment on column hopper.note_links.price is 'HOP-47: { amount, currency, from, source, read_at } read off a product page when the link was fetched';
