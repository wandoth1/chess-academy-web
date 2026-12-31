CREATE TABLE chess_spectators (
  code TEXT NOT NULL REFERENCES chess_rooms(code) ON DELETE CASCADE,
  seat TEXT NOT NULL,
  created INTEGER NOT NULL,
  issued INTEGER NOT NULL,
  token_hash TEXT PRIMARY KEY
);
--> statement-breakpoint
CREATE INDEX chess_spectators_room ON chess_spectators (code, created, seat, issued);
