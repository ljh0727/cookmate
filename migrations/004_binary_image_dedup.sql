CREATE TABLE IF NOT EXISTS image_blobs (
  hash TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  data BLOB NOT NULL
);

ALTER TABLE recipe_images ADD COLUMN image_hash TEXT;
ALTER TABLE default_images ADD COLUMN image_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_recipe_images_hash ON recipe_images(image_hash);
CREATE INDEX IF NOT EXISTS idx_default_images_hash ON default_images(image_hash);
