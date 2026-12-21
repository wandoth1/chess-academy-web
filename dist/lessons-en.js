import {courseRows} from './course-data.js'
import {stageName} from './course-levels.js'
// Only prose lives here. Positions, moves, alternatives and order come from lessons.js.
const sections = {
  Estrategia:'Strategy', 'Cálculo':'Calculation', 'Defensa':'Defence', 'Patrones de mate':'Mating patterns',
  'Desde cero': 'Start here', 'Antes de practicar': 'Before you practice',
  'Primeros pasos': 'First steps', Aperturas: 'Openings', 'Táctica': 'Tactics', Finales: 'Endgames'
}
const levels = { Inicial: 'Beginner', 'Básico': 'Basic', Intermedio: 'Intermediate' }

export const englishText = {
  'primera-jugada': {
    title: 'Your first move',
    description: 'White moves first. Every square has a name made up of its file letter and rank number.',
    steps: [{
      prompt: 'Select the white pawn on e2, then select e4.',
      hint: 'Find the e-file and the second rank. This pawn starts in front of the king, the piece with a cross.',
      explanation: 'The pawn could move two squares because it was on its starting square and both e3 and e4 were empty. Black moves next.'
    }],
    summary: 'A pawn can move one square straight ahead if that square is empty. On its first move it can also move two squares if both are clear.'
  },
  'primera-captura': {
    title: 'Your first capture',
    description: 'Black has replied by moving the pawn from d7 to d5. To capture, your pawn moves one square diagonally forward.',
    steps: [{
      prompt: 'Select your pawn on e4 and take the black pawn on d5.',
      hint: 'The square d5 is one rank closer to Black’s side and one file over from your pawn.',
      explanation: 'Your pawn now occupies d5 and the black pawn leaves the board. The black queen on d8 has a clear path to take your pawn.'
    }],
    summary: 'A pawn captures diagonally and moves straight ahead when it is not capturing. Pawns never go backward.'
  },
  'torre': {
    title: 'The rook moves in straight lines',
    description: 'A rook moves along ranks or files. It can cover several squares at once if its path is clear.',
    steps: [{
      prompt: 'Move the rook on d2 up its file and take the black knight.',
      hint: 'Follow the d-file to the black piece shaped like a horse’s head on d6.',
      explanation: 'Your rook reaches d6 and the knight leaves the board. Black responds by moving the king to b8.'
    }, {
      prompt: 'Now use the same rook to take the black pawn.',
      hint: 'Follow the sixth rank from d6 to g6.',
      explanation: 'The rook changed direction on its second turn. Each individual move followed one straight line.'
    }],
    summary: 'A rook cannot jump over a piece. If the first piece in its path is an enemy piece, the rook can take it as long as its own king remains safe.'
  },
  'alfil': {
    title: 'The bishop moves diagonally',
    description: 'A bishop travels along diagonals without jumping over pieces. Every square on a diagonal is the same color.',
    steps: [{
      prompt: 'Take the only black piece the bishop on c1 can reach.',
      hint: 'The white pawn on e3 blocks the way to g5. Try the diagonal through b2.',
      explanation: 'The bishop passes through b2 and captures on a3. Your own pawn blocked its path to the rook on g5.'
    }],
    summary: 'A bishop stays on squares of its starting color throughout the game.'
  },
  'dama': {
    title: 'How the queen moves',
    description: 'The queen combines the moves of a rook and a bishop. Choose a rank, a file or a diagonal for each move.',
    steps: [{
      prompt: 'Use the queen on c2 to capture the rook on c6.',
      hint: 'Both pieces are on the c-file. Move the queen like a rook.',
      explanation: 'The queen moved along the c-file. Black moves the king to b8.'
    }, {
      prompt: 'Now capture the black pawn by moving the queen like a bishop.',
      hint: 'From c6, follow the diagonal through d5 and e4 to f3.',
      explanation: 'The queen captures on f3. It followed one diagonal without turning or jumping over any pieces.'
    }],
    summary: 'From the center, the queen can move in eight directions if the paths are clear.'
  },
  'caballo': {
    title: 'The knight’s jump',
    description: 'A knight jumps in an L shape. Its destination is two squares in one direction and one square to the side.',
    steps: [{
      prompt: 'Jump with a white knight to attack the queen on d5.',
      hint: 'From b1, jump two ranks and one file to c3. The pawns in front do not get in the way.',
      explanation: 'The knight has jumped to c3. From there it attacks the queen on d5.'
    }],
    summary: 'A knight can jump over pieces of either color. It captures only an opposing piece on the square where it lands.'
  },
  'rey': {
    title: 'A safe step for the king',
    description: 'The king normally moves one square in any direction. It cannot move onto an attacked square. Black has three extra pawns here.',
    steps: [{
      prompt: 'Use your king on e4 to take the undefended pawn next to it.',
      hint: 'The pawn on d6 guards e5 diagonally. Look at the other pawn next to your king, on d3.',
      explanation: 'The king takes on d3 without coming under attack. Taking on e5 would have been illegal because the pawn on d6 attacks that square.'
    }],
    summary: 'Before moving your king, check the attacks of every opposing piece, including the other king.'
  },
  'primer-jaque': {
    title: 'Give your first check',
    description: 'When a piece attacks the opposing king, it gives check. The opponent must get the king out of check on the very next move.',
    steps: [{
      prompt: 'Give check with the rook on a1. There are two solutions.',
      hint: 'Move the rook to the eighth rank or the e-file to attack the king on e8.',
      explanation: 'The rook can give check along the rank from a8 or along the file from e1. In both cases the king has escape squares.'
    }],
    summary: 'A + at the end of a move indicates check. A check alone does not win if the opponent can defend.'
  },
  'evitar-jaque': {
    title: 'Get your king to safety',
    description: 'The black rook on e8 attacks your king on e1. You are in check and must deal with it now. Black still has a material advantage.',
    steps: [{
      prompt: 'Move your white king to one of the two safe squares.',
      hint: 'Your pawns occupy d2 and f2. The rook attacks e2. Look on either side of the king along the first rank.',
      explanation: 'Both d1 and f1 are empty and off the attacked file. No other black piece controls either square.'
    }],
    summary: 'Moving the king is one way out of check. Sometimes you can also capture the attacker or block its attack.'
  },
  'primer-mate': {
    title: 'Your first checkmate',
    description: 'If the king is in check and no legal move can save it, that is checkmate. The game ends and the player giving mate wins.',
    steps: [{
      prompt: 'Give checkmate in one move. Your king already keeps the black king on the edge.',
      hint: 'From a1, move the rook to the h-file to check the king on h4.',
      explanation: 'The black king would still be in check on h3 or h5. Your king on f4 covers g3, g4 and g5. Black cannot block the check or take the rook either.'
    }],
    summary: 'The # symbol indicates checkmate. The game ends with the king still on the board.'
  },
  'valor-piezas': {
    title: 'What is each piece worth?',
    description: 'To compare captures, count 1 point for a pawn, 3 for a knight or bishop, 5 for a rook and 9 for a queen.',
    steps: [{
      prompt: 'Your knight on d4 can take three pieces. Pick the most valuable one.',
      hint: 'Compare the pawn on f5, the rook on f3 and the queen on b5. Which is worth the most on this scale?',
      explanation: 'The knight takes the queen on b5, worth about 9 points. Neither the rook nor the black pawn can take back on b5.'
    }],
    summary: 'These values are approximate. The king gets no point value because checkmate wins the game even if you have less material.'
  },
  'sin-defensa': {
    title: 'Who guards that piece?',
    description: 'Your rook attacks two knights. They are worth the same, but one has a defender that could take your rook.',
    steps: [{
      prompt: 'Capture the undefended knight.',
      hint: 'The pawn on e7 attacks d6. Could any black piece take your rook if it landed on a4?',
      explanation: 'There is no legal recapture on a4. If you had taken on d6, the pawn on e7 could have taken your rook.'
    }],
    summary: 'Before capturing, picture your piece on its destination square. How could your opponent reply?'
  },
  'intercambios': {
    title: 'Count the exchange',
    description: 'A recapture takes the piece that just captured one of yours. Compare the values of the pieces that leave the board in each exchange.',
    steps: [{
      prompt: 'Use your bishop to take a more valuable piece, even though the king can take back.',
      hint: 'The bishop on c4 can reach a bishop and a rook. Which trade improves your material balance more?',
      explanation: 'The king recaptures on f7. You traded a bishop worth about 3 points for a rook worth about 5, recovering roughly 2 points of material.'
    }, {
      prompt: 'Now use your knight to take a piece of about the same value as the knight.',
      hint: 'The knight can reach the pawn on c6 and the bishop on b5. Which is worth about 3 points?',
      explanation: 'If the pawn on c6 takes back on b5, each side will have three pawns. The black pawn on b5 will not be a passed pawn because the white pawn on b2 is in its path.'
    }],
    summary: 'Knights and bishops are each worth about 3 points. Before trading them, also look at where the pawns will end up.'
  },
  'prevenir-mate': {
    title: 'Prevent checkmate',
    description: 'If you move your a2-pawn one square, the black rook can give mate on e1. Before attacking, make room for your king to escape.',
    steps: [{
      prompt: 'Clear h2 for your king. Two pawn advances work.',
      hint: 'Select the pawn on h2. Which squares ahead of it are clear?',
      explanation: 'After either h3 or h4, if the rook gives check on e1, your king can escape to h2. It is the only legal reply to that check.'
    }],
    summary: 'Before deciding, ask what your opponent would do if you ignored the threat. Check their possible checks and your king’s escape squares.'
  },
  'promocion': {
    title: 'Pawn promotion',
    description: 'A white pawn promotes on the eighth rank and a black pawn on the first. It becomes a queen, rook, bishop or knight of its own color.',
    steps: [{
      prompt: 'Promote to a piece that can give mate with help from your king.',
      hint: 'A king with just one bishop or just one knight cannot mate a lone king. Two choices work.',
      explanation: 'Here either a queen or a rook can give mate with the king’s help. Neither promotion stalemates the opponent.'
    }],
    summary: 'Compare your choices before promoting. You can choose a piece even if you already have another one of that kind.'
  },
  'subpromocion': {
    title: 'Avoid stalemate',
    description: 'If the player to move is not in check and has no legal move, the game ends in a draw by stalemate.',
    steps: [{
      prompt: 'Promote without stalemating the black king and keep enough material to give checkmate.',
      hint: 'A queen on c8 would control a6 diagonally. You need to cover the eighth rank while leaving a6 open.',
      explanation: 'A rook leaves a6 open. With a queen, the black king would not be in check and none of its five neighboring squares would be safe.'
    }],
    summary: 'A rook keeps the chance to win. A bishop or knight would leave insufficient material for checkmate.'
  },
  'tablas': {
    title: 'Draw by insufficient material',
    description: 'Neither player wins a drawn game. Here Black has two pawns close to promotion, but you can remove both before they advance.',
    steps: [{
      prompt: 'Take a pawn with your bishop while giving check.',
      hint: 'The bishop on d2 can reach both pawns. Which one is on the same diagonal as the king on h8?',
      explanation: 'Your bishop checks from c3. Black has to move the king and chooses g8 in this example. Your king can still reach the pawn on e3.'
    }, {
      prompt: 'Use your king to take the last pawn. What material remains?',
      hint: 'The king on f3 can step to e3. Neither the opposing king nor any other black piece attacks that square.',
      explanation: 'Only king and bishop against king remain. Neither side can give mate. The game is an automatic draw by insufficient material.'
    }],
    summary: 'Other draws can be claimed when the same position occurs three times or after 50 moves by each side without a pawn move or capture. When comparing positions, the player to move and the possible moves must also be the same.'
  },
  'pastor': {
    title: 'Scholar’s mate',
    description: 'The queen and bishop target the same square. Together they can finish the game on White’s fourth move.',
    steps: [{
      prompt: 'White to move. Find checkmate in one.',
      hint: 'Follow the diagonal of the bishop on c4. Which pawn is guarded only by the black king?',
      explanation: 'The queen captures on f7 with check. The bishop on c4 protects the queen, so the king cannot take it. The king has no escape either.'
    }],
    summary: 'Before giving check at close range, look for a piece that protects the one giving check.'
  },
  'defensa-pastor': {
    title: 'Defend f7',
    description: 'Now play Black, one move before the mistake. Stop the attack coming from two directions.',
    steps: [{
      prompt: 'Block the queen’s diagonal with a pawn that attacks the queen.',
      hint: 'There is only one square between h5 and f7. Move the pawn on g7 to that square.',
      explanation: 'The pawn on g6 blocks the diagonal and attacks h5. From f3, the white queen targets f7 again.'
    }, {
      prompt: 'Block the queen’s path to f7 with a knight.',
      hint: 'From g8, look for an empty square between f3 and f7.',
      explanation: 'The knight on f6 blocks the file and brings a new piece into play. The queen can no longer capture on f7 from f3.'
    }],
    summary: 'When your opponent moves a piece out of danger, check whether it has created a new threat.'
  },
  'italiana': {
    title: 'Your first opening moves',
    description: 'Practice the start of the Italian Game. Each move occupies or targets the center.',
    steps: [{
      prompt: 'Move the pawn in front of the white king two squares.',
      hint: 'The pawn on e2 can move two squares because e3 and e4 are empty.',
      explanation: 'The pawn occupies e4 and opens a diagonal for the bishop on f1. Black also occupies the center.'
    }, {
      prompt: 'Develop a knight and attack the pawn on e5.',
      hint: 'The knight on g1 can jump two ranks and one file to f3.',
      explanation: 'From f3 the knight attacks e5. In this line Black defends that pawn with the knight on c6.'
    }, {
      prompt: 'Move the bishop on f1 to a square where it attacks f7.',
      hint: 'Compare the diagonal f1–e2–d3–c4 with the one leading to f7.',
      explanation: 'On c4 the bishop targets f7 and controls d5. The squares between the king and the rook on h1 are now empty.'
    }],
    summary: 'To develop a piece, bring it off its starting square and give it an active job.'
  },
  'enroque-corto': {
    title: 'Castling kingside',
    description: 'Castling moves the king and a rook on a single turn. Here you can castle on the kingside.',
    steps: [{
      prompt: 'Castle with the rook on h1 by moving the king two squares toward it.',
      hint: 'Select the king on e1 and move it to g1. The rook moves automatically.',
      explanation: 'The king ends up on g1 and the rook on f1. Neither had moved before. The king was not in check and did not cross or land on an attacked square.'
    }],
    summary: 'Castling also requires all the squares between the king and the chosen rook to be empty.'
  },
  'enroque-largo': {
    title: 'Castling queenside',
    description: 'Black has already moved the queen, the queenside bishop and the queenside knight off their starting squares.',
    steps: [{
      prompt: 'Castle with the rook on a8. Make the move with the king.',
      hint: 'The king moves two squares toward the rook even though there are three empty squares between them.',
      explanation: 'The king moves from e8 to c8 and the rook from a8 to d8. The king never crosses b8.'
    }],
    summary: 'For Black to castle queenside, b8 must be empty. An attack on b8 alone does not prevent castling.'
  },
  'captura-peon': {
    title: 'An exchange in the Sicilian',
    description: 'In the Sicilian Defense, Black answers e4 with c5. White has just moved the pawn from d2 to d4.',
    steps: [{
      prompt: 'As Black, trade your c-pawn for the central pawn on d4.',
      hint: 'The pawn on c5 moves toward the first rank. The white knight on f3 can recapture on d4.',
      explanation: 'White recaptures with the knight. Each side has lost one pawn. Black still has both central pawns, on d6 and e7.'
    }, {
      prompt: 'Develop a black knight to attack the white pawn on e4.',
      hint: 'The knight on g8 can reach a square one jump away from e4.',
      explanation: 'The knight comes out to f6 and attacks e4. White can defend that pawn by developing the knight from b1 to c3.'
    }],
    summary: 'After a central exchange, look at which pawns remain and which piece you can develop to attack them.'
  },
  'al-paso': {
    title: 'En passant',
    description: 'Black has just advanced a pawn from d7 to d5. On the way it crossed d6, a square attacked by your pawn.',
    steps: [{
      prompt: 'Capture the pawn on d5 en passant.',
      hint: 'Move your e5-pawn as if the opposing pawn had advanced just one square to d6.',
      explanation: 'Your pawn lands on d6 and the black pawn disappears from d5. You made a capture by moving to an empty square.'
    }],
    summary: 'You may take en passant only immediately after the opposing pawn’s two-square advance. Here you can also play d4. Compare the options first.'
  },
  'bloqueo': {
    title: 'Get out of check',
    description: 'The rook on a1 is checking your king. Your own pawns block both escape squares on the second rank.',
    steps: [{
      prompt: 'Find the only legal move that gets you out of check.',
      hint: 'You cannot capture the rook or move the king. Put a rook in the way on the first rank.',
      explanation: 'Your rook blocks the check on f1. Black can move elsewhere. Here we practice what happens if Black takes that rook with check.'
    }, {
      prompt: 'Now remove the piece giving check.',
      hint: 'Look at the f-file. The rook on f8 has a clear path.',
      explanation: 'The second rook takes back on f1. You have a rook and two pawns against a lone king.'
    }],
    summary: 'When in check, look for a king move, a capture of the attacker or a piece that can block the attack.'
  },
  'apertura-espanola': {
    title: 'The Ruy Lopez',
    description: 'After 1.e4 e5 2.Nf3 Nc6, the black knight defends e5. In the Ruy Lopez, White attacks that defender with a bishop.',
    steps: [{
      prompt: 'Develop the bishop on f1 to attack the knight on c6.',
      hint: 'Follow the diagonal from f1 past c4. Look for the square next to the knight.',
      explanation: 'From b5 the bishop attacks the knight. The pawn on d7 still stands between the knight and its king. Black plays a6, attacking your bishop.'
    }, {
      prompt: 'Retreat the bishop to the a-file while keeping the knight under attack.',
      hint: 'From b5 only one square on the a-file keeps the bishop on the diagonal toward c6.',
      explanation: 'The bishop keeps up the pressure from a4. Black develops the knight from g8 to f6, attacking the pawn on e4.'
    }, {
      prompt: 'Castle kingside before deciding how to handle the attack on e4.',
      hint: 'Your bishop and knight have already cleared f1 and g1. Move the king two squares.',
      explanation: 'The king is on g1 and the rook on f1. The black knight still attacks e4. If it takes that pawn, you can move your rook to e1 to attack the knight.'
    }],
    summary: 'When retreating an attacked piece, look for a square where it keeps doing its job. On a4 the bishop still targets c6.'
  },
  'apertura-escocesa': {
    title: 'The Scotch Game',
    description: 'After 1.e4 e5 2.Nf3 Nc6, you can open the center immediately. In the Scotch Game, White advances the queen’s pawn.',
    steps: [{
      prompt: 'Attack the pawn on e5 with your d-pawn.',
      hint: 'Move two squares from d2. Which black pawn could take it there?',
      explanation: 'The pawn on d4 attacks e5. In this example Black accepts the exchange with the pawn from e5.'
    }, {
      prompt: 'Recapture in the center with a knight.',
      hint: 'The knight on f3 can reach d4. The queen can too, but this time we want to leave it on d1.',
      explanation: 'Your knight occupies d4. Black develops the bishop from f8 to c5. Both this bishop and the knight on c6 attack your knight.'
    }, {
      prompt: 'Develop the bishop on c1 to give the knight on d4 a second defender.',
      hint: 'The queen already guards d4 along the file. Find a square on the e-file for the bishop.',
      explanation: 'From e3 the bishop joins the queen in defending the knight. If the black bishop takes on d4, you can take back with yours.'
    }],
    summary: 'After opening the center, count the pieces attacking and defending the square where the exchange ended.'
  },
  'defensa-francesa': {
    title: 'The French Defense',
    description: 'Play Black. After 1.e4 e6 2.d4, the pawn on e6 can support a central advance.',
    steps: [{
      prompt: 'Advance the queen’s pawn two squares to attack e4.',
      hint: 'The pawn on e6 already controls d5. Move the pawn on d7 there.',
      explanation: 'The pawn on d5 attacks e4. White advances to e5, where the pawn on d4 supports it.'
    }, {
      prompt: 'Use your c-pawn to attack the base of that pawn chain.',
      hint: 'From which square would your c7-pawn attack d4 diagonally?',
      explanation: 'From c5 the pawn attacks d4. In this line White plays c3 to defend d4 with another pawn.'
    }, {
      prompt: 'Bring out the knight on b8 to put more pressure on d4.',
      hint: 'Look for a jump from b8 that leaves the knight one jump away from d4.',
      explanation: 'The knight on c6 and pawn on c5 attack d4. White’s pawn on c3 and queen on d1 defend it.'
    }],
    summary: 'When one pawn supports another, you can attack the supporting pawn. Check its defenders before capturing.'
  },
  'defensa-caro-kann': {
    title: 'The Caro-Kann Defense',
    description: 'Play Black. After 1.e4 c6 2.d4, your pawn on c6 supports d5 and the pawn on e7 is still on its starting square.',
    steps: [{
      prompt: 'Occupy d5 with a pawn and attack e4.',
      hint: 'From d7 move two squares to the square already guarded by c6.',
      explanation: 'The pawn on d5 attacks e4. White brings the knight from b1 to c3 to protect that pawn.'
    }, {
      prompt: 'Trade your pawn on d5 for the one on e4.',
      hint: 'Pawns capture one square diagonally forward. As Black you move toward the first rank.',
      explanation: 'The knight on c3 takes back on e4. Since you already moved the d7-pawn, your bishop on c8 has a clear diagonal to f5.'
    }, {
      prompt: 'Bring the bishop on c8 out to the f-file to attack the knight.',
      hint: 'Follow the diagonal through d7 and e6. The pawn on e7 does not block the way.',
      explanation: 'The bishop attacks e4 from f5. The white knight can retreat, for example to g3.'
    }],
    summary: 'Before advancing a pawn, check whether it would block a bishop. Here the bishop comes out from c8 before the pawn on e7 occupies e6.'
  },
  'gambito-dama': {
    title: 'The Queen’s Gambit',
    description: 'After 1.d4 d5, White offers the c-pawn to challenge for the center.',
    steps: [{
      prompt: 'Advance the pawn on c2 to attack the one on d5.',
      hint: 'From which square on the c-file could your pawn attack d5 diagonally?',
      explanation: 'Black could take on c4. Here Black chooses e6 to defend d5 with a pawn. This is the Queen’s Gambit Declined.'
    }, {
      prompt: 'Develop a white knight that also attacks d5.',
      hint: 'The knight on b1 can jump to a square on the c-file where it targets d5.',
      explanation: 'The knight on c3 and pawn on c4 both target d5. Black brings a knight to f6 to defend that pawn.'
    }, {
      prompt: 'Develop the bishop on c1 to pin the knight on f6 against its queen.',
      hint: 'Look for a square on the g-file on the same diagonal as f6 and d8.',
      explanation: 'From g5 the bishop targets the knight on f6 with the queen on d8 behind it. The knight can legally move, but doing so would expose the queen to attack.'
    }],
    summary: 'A pin against a piece such as the queen is a relative pin. Before moving a pinned piece, work out what would happen if the opponent took the piece behind it.'
  },
  'defensa-alekhine': {
    title: 'Facing Alekhine’s Defense',
    description: 'After 1.e4 Nf6, the black knight is already attacking your central pawn. You can advance with a threat of your own.',
    steps: [{
      prompt: 'Push the pawn on e4 to attack the knight.',
      hint: 'From the fifth rank your pawn will attack d6 and f6.',
      explanation: 'The pawn on e5 attacks the knight on f6. In this example the knight retreats to d5.'
    }, {
      prompt: 'Support your e5-pawn with your d-pawn.',
      hint: 'To guard e5, your pawn must be one rank behind it and one file over.',
      explanation: 'The pawn on d4 protects e5. Black responds with d6, attacking e5 again.'
    }, {
      prompt: 'Develop a white knight that also protects e5.',
      hint: 'From g1, find a square on the third rank one jump away from e5.',
      explanation: 'The knight on f3 and pawn on d4 guard e5. If Black takes there with the pawn from d6, you can take back with either defender.'
    }],
    summary: 'Gaining space with a pawn changes the squares it controls. Before advancing again, check who supports it.'
  },
  'pasillo': {
    title: 'Back-rank mate',
    description: 'The pawns on f7, g7 and h7 shield their king from the front, but they also block its escape.',
    steps: [{
      prompt: 'Give checkmate in one move with the rook.',
      hint: 'Use the e-file to reach the rank of the black king.',
      explanation: 'The rook controls the eighth rank. The king cannot step down because its own pawns occupy all three escape squares.'
    }],
    summary: 'Before moving a rook away from your king’s rank, check whether your king has an escape square.'
  },
  'doble': {
    title: 'The double attack',
    description: 'A knight can attack two pieces at once. If one is the king, the opponent has to deal with the check.',
    steps: [{
      prompt: 'Check with the knight and attack the queen at the same time.',
      hint: 'The knight has two ways to give check. Only one of those squares also lets it attack the queen on a6.',
      explanation: 'From c7 the knight attacks the king on e8 and the queen on a6. The king chooses d7, one of four escape squares.'
    }, {
      prompt: 'Take the queen that is now within reach.',
      hint: 'From c7, jump two files toward the a-file and one rank toward the sixth rank.',
      explanation: 'The knight takes the queen on a6. After any Black reply, it can jump to b4 without coming under attack there.'
    }],
    summary: 'Look for a jump that attacks two valuable targets. Before taking one, check whether the knight will have a safe way out.'
  },
  'clavada': {
    title: 'The absolute pin',
    description: 'The knight on e7 is between the rook on e1 and the black king. Jumping away would expose the king to check.',
    steps: [{
      prompt: 'Use a rook to take the pawn that the pinned knight attacks.',
      hint: 'Leave the rook on e1 where it is. Follow the file of the other rook.',
      explanation: 'The knight on e7 attacks d5, but taking there would be illegal because it would open the e-file against its own king.'
    }],
    summary: 'With an absolute pin, exposing the king is illegal. Some pinned pieces can still move along the line of the pin.'
  },
  'enfilada': {
    title: 'The skewer',
    description: 'The black king and queen share a rank. You can check the king first and then reach the piece behind it.',
    steps: [{
      prompt: 'Give check with the rook along the rank shared by the king and queen.',
      hint: 'Look for the intersection of the a-file and the seventh rank.',
      explanation: 'The king leaves the seventh rank. In this example it goes to f6, clearing the path to the queen.'
    }, {
      prompt: 'Use the open line to capture the queen.',
      hint: 'Follow the seventh rank from a7 to h7.',
      explanation: 'The rook captures on h7. From f6 the black king cannot reach it.'
    }],
    summary: 'In a skewer, the front piece moves away and exposes the one behind it.'
  },
  'descubierta': {
    title: 'The discovered attack',
    description: 'Your rook and the black queen share a file. Your knight stands between them.',
    steps: [{
      prompt: 'Move the knight with check to open the rook’s attack.',
      hint: 'Look for a jump from a4 that attacks the king on e6.',
      explanation: 'The knight checks from c5 and uncovers the rook’s attack. The king has several replies. Here we practice the line where it goes to e7.'
    }, {
      prompt: 'Capture with the piece whose attack you just uncovered.',
      hint: 'The a-file is now clear all the way to the eighth rank.',
      explanation: 'The rook takes the queen on a8. Black had to deal with the check instead of moving the queen to safety.'
    }],
    summary: 'A discovered attack gives the opponent two problems if the piece that moves away also creates a threat.'
  },
  'mate-coz': {
    title: 'Smothered mate',
    description: 'The king on e8 is surrounded by its own pieces. The white knight can jump inside that defense.',
    steps: [{
      prompt: 'Find the only checkmate in one move.',
      hint: 'Look along the white queen’s file. Could the pawn on e7 take a knight on d6?',
      explanation: 'The knight mates on d6. The queen on e2 pins the pawn on e7, and the king is boxed in by its own pieces.'
    }],
    summary: 'You cannot block a knight check. You have to capture the knight or move the king to safety.'
  },
  'doble-jaque': {
    title: 'Double check',
    description: 'Set up an attack with the bishop and rook. First lure the black king onto the d-file with a sacrifice.',
    steps: [{
      prompt: 'Offer the queen with check on the eighth rank to draw the king to d8.',
      hint: 'The d-file is clear from the queen to the edge. Which black piece can capture there?',
      explanation: 'The only reply is to capture with the king. Your bishop on d2 is now the only piece between your rook and that king.'
    }, {
      prompt: 'Give double check with bishop and rook while preventing the king from escaping to e7.',
      hint: 'Find where the diagonal from d2 to h6 crosses the one from d8 to h4.',
      explanation: 'From g5 the bishop gives check and opens the rook’s file. Here the king goes to c7. If it went back to e8, the rook could mate on d8.'
    }, {
      prompt: 'Finish with mate in one against the king on c7.',
      hint: 'The bishop can return along the diagonal to d8, where the rook protects it.',
      explanation: 'The bishop mates from d8. The rook prevents the king from taking the bishop and the other escape squares are occupied or attacked.'
    }],
    summary: 'Double check forces the king to move. To work out the combination, check every escape square.'
  },
  'mate-dama': {
    title: 'Mate with queen and king',
    description: 'Your king is already near the opposing king. Use it to protect the queen at the decisive moment.',
    steps: [{
      prompt: 'Give mate in one with the queen.',
      hint: 'Find a square on the g-file next to both kings.',
      explanation: 'The white king protects g7. The queen checks diagonally and covers the escape squares g8 and h7.'
    }],
    summary: 'When your king protects your queen, the opposing king cannot capture it.'
  },
  'mate-torre': {
    title: 'Mate with rook and king',
    description: 'Your king controls the three squares the black king could use to step down to the seventh rank.',
    steps: [{
      prompt: 'Use your king’s position to give checkmate in one move.',
      hint: 'The rook can give check from a distance along the black king’s rank.',
      explanation: 'The rook controls the eighth rank. The king on f6 covers e7, f7 and g7, leaving the black king no escape.'
    }],
    summary: 'In this pattern the king cuts off the retreat and the rook gives check from a safe distance.'
  },
  'oposicion': {
    title: 'The opposition',
    description: 'In this pawn ending your king can gain ground by forcing the other king to step aside.',
    steps: [{
      prompt: 'Face the kings on the same file with just one square between them.',
      hint: 'Move your king one square toward the king on e7.',
      explanation: 'Your king takes the opposition. The black king cannot go to e6 and in this line moves to d7.'
    }, {
      prompt: 'Bring your king to the sixth rank on the side the opponent has left open.',
      hint: 'The black king on d7 controls d6 and e6. Look for a square on the f-file.',
      explanation: 'From f6 your king controls e5, e6 and e7. It can support the pawn’s advance from in front.'
    }],
    summary: 'In direct opposition the player to move may have to give way.'
  },
  'cuadrado': {
    title: 'The rule of the square',
    description: 'Play Black. The b5-pawn needs three moves to promote. Picture a square with corners on b5, b8, e8 and e5. Your king is just outside.',
    steps: [{
      prompt: 'Enter the square with a diagonal step toward the eighth rank.',
      hint: 'From f5, find the square on the e-file that also brings you closer to the eighth rank.',
      explanation: 'Your king enters on e6. After b6 the pawn is two moves from promotion and the square shrinks to the d-file.'
    }, {
      prompt: 'Keep moving diagonally toward the promotion square.',
      hint: 'Move one file closer to the b-file and one rank closer to the eighth.',
      explanation: 'Your king reaches d7. White pushes to b7. Now reaching a square next to b8 is enough to take the promoted piece.'
    }, {
      prompt: 'Approach the pawn along the seventh rank and control b8.',
      hint: 'From d7 take one step toward the b-file without changing ranks.',
      explanation: 'The king on c7 controls b8. In this line White promotes to a queen with check, but the queen is undefended.'
    }, {
      prompt: 'Take the newly promoted piece.',
      hint: 'Can the white king on h1 protect the queen on b8?',
      explanation: 'Your king takes the queen on b8. Only the two kings remain and the game is drawn.'
    }],
    summary: 'The square helps you tell whether a king can catch a lone running pawn. Account for who moves first and whether the pawn can still move two squares.'
  },
  'rey-peon': {
    title: 'The king escorts a pawn',
    description: 'Your king on d6 is escorting the pawn on e6. Before promoting you need to control e8, where the black king stands.',
    steps: [{
      prompt: 'Push the pawn to the seventh rank with support from your king.',
      hint: 'The king on d6 guards e7. Advancing the pawn will not give check.',
      explanation: 'The pawn controls d8 and f8. Your king guards d7 and e7. The black king can only go to f7.'
    }, {
      prompt: 'Advance your king along the d-file to protect the promotion square.',
      hint: 'If you promote now, the king on f7 can capture on e8. Find the square that guards e7 and e8 at once.',
      explanation: 'The king on d7 controls e8 and protects the pawn on e7. Here Black chooses f6.'
    }, {
      prompt: 'Promote to a piece that can give mate with your king. Two choices work.',
      hint: 'A king and just one minor piece cannot mate a lone king.',
      explanation: 'Either a queen or a rook leaves you enough material for mate. The black king has legal moves in both cases.'
    }],
    summary: 'Defending the pawn is only the first step. Check whether the promoted piece can stay on the board too.'
  },
  'escalera': {
    title: 'The two-rook ladder',
    description: 'The black king is on the sixth rank. Your rook on a5 cuts off the fifth rank. Use the other rook to push the king back.',
    steps: [{
      prompt: 'Give check along the sixth rank without moving the rook on a5.',
      hint: 'The rook on b4 can move up its file to the rank of the black king.',
      explanation: 'The rook on b6 checks and the rook on a5 covers the rank below. Black can only move to the seventh rank. In this example the king goes to e7.'
    }, {
      prompt: 'Keep the sixth rank covered and give check along the seventh with the other rook.',
      hint: 'From a5, move two squares up the same file.',
      explanation: 'The rook on a7 gives check. The rook on b6 prevents a return to the sixth rank. Black moves to the edge, to e8.'
    }, {
      prompt: 'Complete the ladder with checkmate in one move.',
      hint: 'Leave the rook on a7 in place and bring the other rook to the last rank.',
      explanation: 'The rook on b8 gives mate. The king cannot escape to the seventh rank because the rook on a7 controls it.'
    }],
    summary: 'Alternate the rooks. While one gives check, the other cuts off the retreat. Watch for the opposing king getting close enough to capture a rook.'
  },
  'simplificar': {
    title: 'Trade queens and promote',
    description: 'Your a6-pawn is two steps from promotion. If the queens come off, which king can reach the a-file first?',
    steps: [{
      prompt: 'Force a queen trade by capturing with check.',
      hint: 'The queens share the e-file. After you capture, what can the king on d8 do?',
      explanation: 'The only reply is to take your queen with the king. The black king has moved away to e8 and the king on b6 still supports your pawn.'
    }, {
      prompt: 'Advance the pawn now that the queens can no longer intervene.',
      hint: 'From a6 it takes just one step to reach the seventh rank.',
      explanation: 'The white king guards a7. In this example the black king reaches d7, too far away to stop promotion.'
    }, {
      prompt: 'Promote to one of the two pieces that can give mate with your king.',
      hint: 'Choose a queen or rook. Check that the opponent will still have a legal move.',
      explanation: 'Both promotions preserve the chance to give mate. The black king can move and cannot immediately take the new piece.'
    }],
    summary: 'Before exchanging queens, calculate the resulting endgame. Count the moves of the pawn and those of the king trying to stop it.'
  },
  'recurso-ahogado': {
    title: 'Stalemate as a defense',
    description: 'Play Black. Your king on h8 is not in check but has no escape squares. You can only move the queen. What if you no longer had it?',
    steps: [{
      prompt: 'Offer the queen with check on the seventh rank to force a draw by stalemate.',
      hint: 'Place the queen next to the king on f7 on a square where only the king can take it.',
      explanation: 'The only reply to the check from e7 is for the king to take the queen. Then it will be your turn. The white queen on g6 controls g7, g8 and h7 without checking h8. That is stalemate.'
    }],
    summary: 'A sacrifice can save the game if it forces your opponent to leave you with no legal moves and no check. Test every reply.'
  },
  'corte-torre': {
    title: 'Cut off the king with a rook',
    description: 'The black king is already on the last rank. Practice keeping it there while bringing your own king closer.',
    steps: [{
      prompt: 'Cut off the seventh rank with the rook on h1 without giving check.',
      hint: 'Move the rook up the h-file to the rank just short of the black king.',
      explanation: 'From h7 the rook keeps the black king from stepping down. The king can go only to a8 or c8. We will practice the reply to c8.'
    }, {
      prompt: 'Bring your king to the sixth rank on the same file as the opposing king.',
      hint: 'From b5 take one diagonal step to face the king on c8.',
      explanation: 'The king on c6 protects b7, c7 and d7. Black moves along the edge again, this time to d8.'
    }, {
      prompt: 'Follow the opposing king with a sideways step to face it again.',
      hint: 'Move your king along the sixth rank to the d-file.',
      explanation: 'From d6 your king covers c7, d7 and e7. The black king can move to c8 or e8 and the rook still cuts off the seventh rank.'
    }],
    summary: 'A rook can restrict the opposing king without giving check. Use that time to bring your own king closer and check how each reply changes the position.'
  }
}

for(const {id,title,description,summary,steps} of courseRows) englishText[id]={
  title:title[1],description:description[1],summary:summary[1],
  steps:steps.map(({prompt,hint,explanation})=>({prompt:prompt[1],hint:hint[1],explanation:explanation[1]}))
}
export function inEnglish(lesson) {
  const { title, description, steps, summary } = englishText[lesson.id]
  return {
    ...lesson, title, section:sections[lesson.section], level:levels[lesson.level]??stageName(lesson.stage,'en'), description,
    steps:lesson.steps.map((move, i) => {
      const { prompt, hint, explanation } = steps[i]
      return { ...move, prompt, hint, explanation }
    }),
    summary
  }
}
