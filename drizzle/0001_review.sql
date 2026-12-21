CREATE TABLE chess_review (
  code TEXT PRIMARY KEY REFERENCES chess_rooms(code) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  frame TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX chess_review_expiry ON chess_review (expires);
