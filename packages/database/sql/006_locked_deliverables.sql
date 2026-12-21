ALTER TABLE direct_links
  ADD COLUMN delivery_preview text,
  ADD COLUMN delivery_url text,
  ADD COLUMN delivery_note text;

ALTER TABLE protected_milestones
  ADD COLUMN delivery_preview text,
  ADD COLUMN delivery_url text,
  ADD COLUMN delivery_note text;
