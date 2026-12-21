CREATE TABLE chess_rooms (
  code TEXT PRIMARY KEY,
  white TEXT,
  black TEXT,
  state TEXT NOT NULL,
  revision INTEGER NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  white_ack INTEGER,
  black_ack INTEGER,
  data TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX chess_white ON chess_rooms (white, expires);
--> statement-breakpoint
CREATE INDEX chess_black ON chess_rooms (black, expires);
--> statement-breakpoint
CREATE INDEX chess_expiry ON chess_rooms (expires);
--> statement-breakpoint
CREATE TABLE chess_daily (
  utc TEXT PRIMARY KEY,
  created INTEGER NOT NULL DEFAULT 0,
  started INTEGER NOT NULL DEFAULT 0,
  finished INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE chess_admission (
  minute INTEGER NOT NULL,
  bucket TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  PRIMARY KEY (minute, bucket)
) WITHOUT ROWID;
