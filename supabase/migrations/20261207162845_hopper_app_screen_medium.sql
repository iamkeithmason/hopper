-- Smart boards (7 Dec 2026): one-off tidy-up of guessed media. Older saves were guessed as an image or a web page when
-- they arrived; Hopper's design reads have since seen that their own picture is an app's UI. Make those notes app
-- screens, still marked as guessed. A medium someone stated is never changed, and notes with captured pages (portfolio
-- pages) stay web pages. hopper-design does the same after each new read from now on. 33 notes on 7 Dec 2026 (applied as version 20261207162845).
update hopper.notes n set medium = 'app-screen', medium_inferred = true
where n.deleted_at is null
  and (n.medium is null or (n.medium_inferred and n.medium in ('image', 'web-page')))
  and not exists (select 1 from hopper.attachments s where s.note_id = n.id
                  and s.image_role in ('first-screen-1440', 'first-screen-390', 'full-page'))
  and exists (select 1 from hopper.attachments a where a.note_id = n.id and a.image_role is null
              and a.design_read->>'kind' in ('app-ui', 'dashboard'));
