CREATE TABLE IF NOT EXISTS charts (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (owner, id)
);
