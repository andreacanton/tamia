-- The time of the daily notification, per device: minutes after local midnight, 9:00 until changed.
ALTER TABLE push_device ADD COLUMN notify_at INTEGER NOT NULL DEFAULT 540;
