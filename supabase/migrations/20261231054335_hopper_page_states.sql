-- HOP-70 (28 Dec 2026): states of a page (an open menu, a filled-in search, step two of a flow), photographed by the capture
-- browser and kept as attachments with image_role 'state'. The sweeps read image_role null or named roles, so states get
-- no design read and cost nothing after the capture. Existing rows are untouched.
alter table hopper.attachments drop constraint if exists attachments_image_role_check;
alter table hopper.attachments add constraint attachments_image_role_check
  check (image_role in ('first-screen-1440','first-screen-390','full-page','figure','motion-strip','page-tile','inline','state'));

-- Same columns in the same order: a card's cover passes over states, as it does inline pictures.
create or replace view hopper.note_cards as
 select id, title, format, created_at, is_locked, archived,
   case
     when format = any (array['bookmark'::text, 'reference'::text, 'component'::text, 'image'::text]) or coalesce(trim(both from body), ''::text) = ''::text
       then coalesce(nullif(summary, ''::text), "left"(body, 220))
     else "left"(body, 220)
   end as excerpt,
   (select a.storage_path from hopper.attachments a where a.note_id = n.id and coalesce(a.image_role, '') not in ('inline', 'state') limit 1) as image_path,
   (select l.thumbnail_url from hopper.note_links l where l.note_id = n.id and l.thumbnail_url is not null limit 1) as link_thumb,
   (select l.url from hopper.note_links l where l.note_id = n.id limit 1) as link_url,
   (select array_agg(p.name) as array_agg from hopper.note_projects np join hopper.projects p on p.id = np.project_id where np.note_id = n.id) as projects,
   pinned, keep_color, lock_source, deleted_at
 from hopper.notes n;
