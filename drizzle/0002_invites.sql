CREATE TABLE chess_invites (
  utc TEXT NOT NULL,
  bucket TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (utc, bucket)
) WITHOUT ROWID;
