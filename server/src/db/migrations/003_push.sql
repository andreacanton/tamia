-- Device data for the daily notification, not household state: none of it belongs in the event log.
-- IF NOT EXISTS: after a rollback (README, "Updating & rollback") the tables are still there.
CREATE TABLE IF NOT EXISTS push_device (
  id INTEGER PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES user(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  -- Local day (YYYY-MM-DD) the device was last dealt with, written before sending.
  last_notified_on TEXT
) STRICT;

-- The server's VAPID key pair, one row, made on first use. In the DB and not in a file or .env, so that
-- there is nothing more to set up, and keys and subscriptions (useless apart) are backed up together.
CREATE TABLE IF NOT EXISTS push_key (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL
) STRICT;
