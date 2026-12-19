-- +goose Up
ALTER TABLE menu ADD COLUMN label_pendek TEXT NOT NULL DEFAULT '';
-- +goose Down
ALTER TABLE menu DROP COLUMN label_pendek;
