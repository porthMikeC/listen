-- Listen stats: one row per (hour, event, book, chapter, app, country, device, referrer) with a count.
-- Nothing here identifies a person: no IPs, user agents, tokens or timestamps finer than the hour.
CREATE TABLE IF NOT EXISTS counts (
  day     TEXT    NOT NULL,           -- YYYY-MM-DD (UTC)
  hour    INTEGER NOT NULL,           -- 0-23 (UTC)
  event   TEXT    NOT NULL,           -- chapter_start | play | chapter_complete | book_complete | app_tap | download_start
  book    TEXT    NOT NULL,
  chapter INTEGER NOT NULL DEFAULT -1,
  app     TEXT    NOT NULL DEFAULT '',
  country TEXT    NOT NULL DEFAULT 'XX',
  device  TEXT    NOT NULL DEFAULT '', -- mobile | tablet | desktop
  ref     TEXT    NOT NULL DEFAULT '', -- direct | search | social | dayaweb | other
  n       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, hour, event, book, chapter, app, country, device, ref)
);
CREATE INDEX IF NOT EXISTS counts_book_event ON counts (book, event);
