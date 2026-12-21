-- HOP-49 (21 Dec 2026): an article's own pictures, kept in Hopper as attachments with image_role 'inline' and the
-- paragraph of the saved text each follows (after_paragraph, -1 before the first). They are never the note's own
-- pictures: a card's cover (note_cards.image_path) passes them over, as do the sweeps (they read image_role null or
-- named roles only). The note view shows them inside "Read the whole text".
alter table hopper.attachments drop constraint if exists attachments_image_role_check;
alter table hopper.attachments add constraint attachments_image_role_check
  check (image_role in ('first-screen-1440','first-screen-390','full-page','figure','motion-strip','page-tile','inline'));
alter table hopper.attachments add column if not exists after_paragraph integer;
comment on column hopper.attachments.after_paragraph is 'HOP-49: for image_role inline, the paragraph of the link''s page_text this picture follows (-1: before the first)';

-- Same columns in the same order; only the cover picture's choice changes.
create or replace view hopper.note_cards as
 select id, title, format, created_at, is_locked, archived,
   case
     when format = any (array['bookmark'::text, 'reference'::text, 'component'::text, 'image'::text]) or coalesce(trim(both from body), ''::text) = ''::text
       then coalesce(nullif(summary, ''::text), "left"(body, 220))
     else "left"(body, 220)
   end as excerpt,
   (select a.storage_path from hopper.attachments a where a.note_id = n.id and a.image_role is distinct from 'inline' limit 1) as image_path,
   (select l.thumbnail_url from hopper.note_links l where l.note_id = n.id and l.thumbnail_url is not null limit 1) as link_thumb,
   (select l.url from hopper.note_links l where l.note_id = n.id limit 1) as link_url,
   (select array_agg(p.name) as array_agg from hopper.note_projects np join hopper.projects p on p.id = np.project_id where np.note_id = n.id) as projects,
   pinned, keep_color, lock_source, deleted_at
 from hopper.notes n;
