import type { Board, CastlingRights, Color, Coords, GameState, Move, Piece, PieceKind, Square } from './types.js';

// ── Unicode piece map ──────────────────────────────────────────
const UNICODE: Record<Color, Record<PieceKind, string>> = {
  white: { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙' },
  black: { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' },
};

const FILES = 'abcdefgh';

// ── Coordinate helpers ─────────────────────────────────────────
export function toAlgebraic(c: Coords): string {
  return FILES[c.file] + (c.rank + 1);
}

export function fromAlgebraic(s: string): Coords {
  return { file: FILES.indexOf(s[0]), rank: parseInt(s[1]) - 1 };
}

export function coordsEqual(a: Coords, b: Coords): boolean {
  return a.file === b.file && a.rank === b.rank;
}

// ── Initial board ──────────────────────────────────────────────
export function createInitialBoard(): Board {
  const board: Board = Array.from({ length: 8 }, () => Array(8).fill(null));

  const backRank: PieceKind[] = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];

  for (let f = 0; f < 8; f++) {
    board[0][f] = { color: 'white', kind: backRank[f] };
    board[1][f] = { color: 'white', kind: 'P' };
    board[6][f] = { color: 'black', kind: 'P' };
    board[7][f] = { color: 'black', kind: backRank[f] };
  }

  return board;
}

export function createInitialState(): GameState {
  return {
    board: createInitialBoard(),
    turn: 'white',
    moveNumber: 1,
    halfmoveClock: 0,
    castling: {
      whiteKingside: true,
      whiteQueenside: true,
      blackKingside: true,
      blackQueenside: true,
    },
    enPassantTarget: null,
    moveHistory: [],
    captured: { white: [], black: [] },
    isCheck: false,
    isCheckmate: false,
    isStalemate: false,
    isDraw: false,
  };
}

// ── Board query helpers ────────────────────────────────────────
export function getPiece(board: Board, c: Coords): Square {
  return board[c.rank]?.[c.file] ?? null;
}

function setPiece(board: Board, c: Coords, piece: Square): void {
  board[c.rank][c.file] = piece;
}

export function findKing(board: Board, color: Color): Coords {
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (p && p.color === color && p.kind === 'K') {
        return { file: f, rank: r };
      }
    }
  }
  throw new Error(`No ${color} king found`);
}

// ── Deep clone ─────────────────────────────────────────────────
export function cloneBoard(board: Board): Board {
  return board.map(rank => rank.map(sq => (sq ? { ...sq } : null)));
}

export function cloneState(state: GameState): GameState {
  return {
    ...state,
    board: cloneBoard(state.board),
    castling: { ...state.castling },
    enPassantTarget: state.enPassantTarget ? { ...state.enPassantTarget } : null,
    moveHistory: [...state.moveHistory],
    captured: {
      white: [...state.captured.white],
      black: [...state.captured.black],
    },
  };
}

// ── Attack detection ───────────────────────────────────────────
function isUnderAttack(board: Board, target: Coords, byColor: Color): boolean {
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p || p.color !== byColor) continue;
      if (canPieceAttack(board, { file: f, rank: r }, target, p)) return true;
    }
  }
  return false;
}

function canPieceAttack(board: Board, from: Coords, to: Coords, piece: Piece): boolean {
  const df = to.file - from.file;
  const dr = to.rank - from.rank;
  const adf = Math.abs(df);
  const adr = Math.abs(dr);

  switch (piece.kind) {
    case 'P': {
      const dir = piece.color === 'white' ? 1 : -1;
      return adf === 1 && dr === dir;
    }
    case 'N':
      return (adf === 1 && adr === 2) || (adf === 2 && adr === 1);
    case 'K':
      return adf <= 1 && adr <= 1 && (adf + adr > 0);
    case 'B':
      return adf === adr && adf > 0 && isPathClear(board, from, to);
    case 'R':
      return (adf === 0 || adr === 0) && (adf + adr > 0) && isPathClear(board, from, to);
    case 'Q':
      return ((adf === adr) || (adf === 0 || adr === 0)) && (adf + adr > 0) && isPathClear(board, from, to);
  }
}

function isPathClear(board: Board, from: Coords, to: Coords): boolean {
  const df = Math.sign(to.file - from.file);
  const dr = Math.sign(to.rank - from.rank);
  let f = from.file + df;
  let r = from.rank + dr;
  while (f !== to.file || r !== to.rank) {
    if (board[r][f] !== null) return false;
    f += df;
    r += dr;
  }
  return true;
}

export function isInCheck(board: Board, color: Color): boolean {
  const king = findKing(board, color);
  const enemy: Color = color === 'white' ? 'black' : 'white';
  return isUnderAttack(board, king, enemy);
}

// ── Pseudo-legal move generation ───────────────────────────────
function generatePseudoLegalMoves(state: GameState): Move[] {
  const moves: Move[] = [];
  const { board, turn, castling, enPassantTarget } = state;

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p || p.color !== turn) continue;
      const from: Coords = { file: f, rank: r };

      switch (p.kind) {
        case 'P':
          addPawnMoves(moves, board, from, turn, enPassantTarget);
          break;
        case 'N':
          addKnightMoves(moves, board, from, turn);
          break;
        case 'B':
          addSlidingMoves(moves, board, from, turn, [[-1,-1],[-1,1],[1,-1],[1,1]]);
          break;
        case 'R':
          addSlidingMoves(moves, board, from, turn, [[-1,0],[1,0],[0,-1],[0,1]]);
          break;
        case 'Q':
          addSlidingMoves(moves, board, from, turn, [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]]);
          break;
        case 'K':
          addKingMoves(moves, board, from, turn, castling);
          break;
      }
    }
  }

  return moves;
}

function addPawnMoves(moves: Move[], board: Board, from: Coords, color: Color, ep: Coords | null): void {
  const dir = color === 'white' ? 1 : -1;
  const startRank = color === 'white' ? 1 : 6;
  const promoRank = color === 'white' ? 7 : 0;

  // Forward one
  const fwd: Coords = { file: from.file, rank: from.rank + dir };
  if (fwd.rank >= 0 && fwd.rank < 8 && !board[fwd.rank][fwd.file]) {
    if (fwd.rank === promoRank) {
      for (const promo of ['Q', 'R', 'B', 'N'] as PieceKind[]) {
        moves.push({ from, to: fwd, promotion: promo });
      }
    } else {
      moves.push({ from, to: fwd });
    }

    // Forward two from start
    if (from.rank === startRank) {
      const fwd2: Coords = { file: from.file, rank: from.rank + 2 * dir };
      if (!board[fwd2.rank][fwd2.file]) {
        moves.push({ from, to: fwd2 });
      }
    }
  }

  // Captures
  for (const df of [-1, 1]) {
    const cap: Coords = { file: from.file + df, rank: from.rank + dir };
    if (cap.file < 0 || cap.file > 7 || cap.rank < 0 || cap.rank > 7) continue;
    const target = board[cap.rank][cap.file];
    const isEp = ep && coordsEqual(cap, ep);
    if ((target && target.color !== color) || isEp) {
      if (cap.rank === promoRank) {
        for (const promo of ['Q', 'R', 'B', 'N'] as PieceKind[]) {
          moves.push({ from, to: cap, promotion: promo });
        }
      } else {
        moves.push({ from, to: cap });
      }
    }
  }
}

function addKnightMoves(moves: Move[], board: Board, from: Coords, color: Color): void {
  const offsets = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
  for (const [dr, df] of offsets) {
    const to: Coords = { file: from.file + df, rank: from.rank + dr };
    if (to.file < 0 || to.file > 7 || to.rank < 0 || to.rank > 7) continue;
    const target = board[to.rank][to.file];
    if (!target || target.color !== color) {
      moves.push({ from, to });
    }
  }
}

function addSlidingMoves(moves: Move[], board: Board, from: Coords, color: Color, dirs: number[][]): void {
  for (const [dr, df] of dirs) {
    let r = from.rank + dr;
    let f = from.file + df;
    while (r >= 0 && r < 8 && f >= 0 && f < 8) {
      const target = board[r][f];
      if (target) {
        if (target.color !== color) moves.push({ from, to: { file: f, rank: r } });
        break;
      }
      moves.push({ from, to: { file: f, rank: r } });
      r += dr;
      f += df;
    }
  }
}

function addKingMoves(moves: Move[], board: Board, from: Coords, color: Color, castling: CastlingRights): void {
  // Normal king moves
  for (let dr = -1; dr <= 1; dr++) {
    for (let df = -1; df <= 1; df++) {
      if (dr === 0 && df === 0) continue;
      const to: Coords = { file: from.file + df, rank: from.rank + dr };
      if (to.file < 0 || to.file > 7 || to.rank < 0 || to.rank > 7) continue;
      const target = board[to.rank][to.file];
      if (!target || target.color !== color) {
        moves.push({ from, to });
      }
    }
  }

  // Castling
  const enemy: Color = color === 'white' ? 'black' : 'white';
  const rank = color === 'white' ? 0 : 7;

  if (color === 'white' ? castling.whiteKingside : castling.blackKingside) {
    if (!board[rank][5] && !board[rank][6] &&
        !isUnderAttack(board, { file: 4, rank }, enemy) &&
        !isUnderAttack(board, { file: 5, rank }, enemy) &&
        !isUnderAttack(board, { file: 6, rank }, enemy)) {
      moves.push({ from, to: { file: 6, rank } });
    }
  }

  if (color === 'white' ? castling.whiteQueenside : castling.blackQueenside) {
    if (!board[rank][3] && !board[rank][2] && !board[rank][1] &&
        !isUnderAttack(board, { file: 4, rank }, enemy) &&
        !isUnderAttack(board, { file: 3, rank }, enemy) &&
        !isUnderAttack(board, { file: 2, rank }, enemy)) {
      moves.push({ from, to: { file: 2, rank } });
    }
  }
}

// ── Legal move generation (filters out self-check) ─────────────
export function getLegalMoves(state: GameState): Move[] {
  const pseudo = generatePseudoLegalMoves(state);
  return pseudo.filter(move => {
    const testBoard = cloneBoard(state.board);
    applyMoveToBoard(testBoard, move, state.enPassantTarget);
    return !isInCheck(testBoard, state.turn);
  });
}

// ── Apply move to board (mutates) ──────────────────────────────
function applyMoveToBoard(board: Board, move: Move, ep: Coords | null): Square {
  const piece = board[move.from.rank][move.from.file]!;
  let captured = board[move.to.rank][move.to.file];

  // En passant capture
  if (piece.kind === 'P' && ep && coordsEqual(move.to, ep)) {
    const capturedRank = piece.color === 'white' ? ep.rank - 1 : ep.rank + 1;
    captured = board[capturedRank][ep.file];
    board[capturedRank][ep.file] = null;
  }

  // Castling — move the rook
  if (piece.kind === 'K' && Math.abs(move.to.file - move.from.file) === 2) {
    const rank = move.from.rank;
    if (move.to.file === 6) {
      // Kingside
      board[rank][5] = board[rank][7];
      board[rank][7] = null;
    } else {
      // Queenside
      board[rank][3] = board[rank][0];
      board[rank][0] = null;
    }
  }

  // Move the piece
  board[move.to.rank][move.to.file] = move.promotion
    ? { color: piece.color, kind: move.promotion }
    : piece;
  board[move.from.rank][move.from.file] = null;

  return captured;
}

// ── Move to algebraic notation ─────────────────────────────────
export function moveToAlgebraic(state: GameState, move: Move): string {
  const piece = getPiece(state.board, move.from)!;

  // Castling
  if (piece.kind === 'K' && Math.abs(move.to.file - move.from.file) === 2) {
    return move.to.file === 6 ? 'O-O' : 'O-O-O';
  }

  let notation = '';

  if (piece.kind !== 'P') {
    notation += piece.kind;

    // Disambiguation: check if another piece of same type can move to same square
    const legalMoves = getLegalMoves(state);
    const ambiguous = legalMoves.filter(m => {
      const p = getPiece(state.board, m.from);
      return p && p.kind === piece.kind && coordsEqual(m.to, move.to) && !coordsEqual(m.from, move.from);
    });
    if (ambiguous.length > 0) {
      const sameFile = ambiguous.some(m => m.from.file === move.from.file);
      const sameRank = ambiguous.some(m => m.from.rank === move.from.rank);
      if (!sameFile) {
        notation += FILES[move.from.file];
      } else if (!sameRank) {
        notation += (move.from.rank + 1);
      } else {
        notation += FILES[move.from.file] + (move.from.rank + 1);
      }
    }
  }

  // Capture
  const isCapture = getPiece(state.board, move.to) !== null ||
    (piece.kind === 'P' && state.enPassantTarget && coordsEqual(move.to, state.enPassantTarget));
  if (isCapture) {
    if (piece.kind === 'P') notation += FILES[move.from.file];
    notation += 'x';
  }

  notation += toAlgebraic(move.to);

  // Promotion
  if (move.promotion) notation += '=' + move.promotion;

  // Check/checkmate (need to apply move first)
  const nextState = applyMove(state, move);
  if (nextState.isCheckmate) {
    notation += '#';
  } else if (nextState.isCheck) {
    notation += '+';
  }

  return notation;
}

// ── Apply move — returns NEW state (immutable) ─────────────────
// This is the MERGE operation — dental chart pattern.
// Takes current state + move → produces complete new state snapshot.
export function applyMove(state: GameState, move: Move): GameState {
  const next = cloneState(state);
  const piece = getPiece(next.board, move.from)!;
  const captured = applyMoveToBoard(next.board, move, state.enPassantTarget);

  // Track captures
  if (captured) {
    next.captured[state.turn].push(captured.kind);
  }

  // Update castling rights
  if (piece.kind === 'K') {
    if (state.turn === 'white') {
      next.castling.whiteKingside = false;
      next.castling.whiteQueenside = false;
    } else {
      next.castling.blackKingside = false;
      next.castling.blackQueenside = false;
    }
  }
  if (piece.kind === 'R') {
    if (move.from.rank === 0 && move.from.file === 0) next.castling.whiteQueenside = false;
    if (move.from.rank === 0 && move.from.file === 7) next.castling.whiteKingside = false;
    if (move.from.rank === 7 && move.from.file === 0) next.castling.blackQueenside = false;
    if (move.from.rank === 7 && move.from.file === 7) next.castling.blackKingside = false;
  }

  // En passant target
  if (piece.kind === 'P' && Math.abs(move.to.rank - move.from.rank) === 2) {
    next.enPassantTarget = {
      file: move.from.file,
      rank: (move.from.rank + move.to.rank) / 2,
    };
  } else {
    next.enPassantTarget = null;
  }

  // Halfmove clock
  if (piece.kind === 'P' || captured) {
    next.halfmoveClock = 0;
  } else {
    next.halfmoveClock++;
  }

  // Move number increments after black's move
  if (state.turn === 'black') {
    next.moveNumber++;
  }

  // Switch turn
  next.turn = state.turn === 'white' ? 'black' : 'white';

  // Check/checkmate/stalemate detection
  next.isCheck = isInCheck(next.board, next.turn);
  const legal = getLegalMoves(next);
  if (legal.length === 0) {
    if (next.isCheck) {
      next.isCheckmate = true;
    } else {
      next.isStalemate = true;
      next.isDraw = true;
    }
  }
  if (next.halfmoveClock >= 100) {
    next.isDraw = true;
  }

  return next;
}

// ── Parse algebraic move from legal moves ──────────────────────
export function parseAlgebraicMove(state: GameState, notation: string): Move | null {
  const legal = getLegalMoves(state);

  // Clean up notation
  const clean = notation.replace(/[+#!?]/g, '').trim();

  // Castling
  if (clean === 'O-O' || clean === '0-0') {
    const rank = state.turn === 'white' ? 0 : 7;
    return legal.find(m => {
      const p = getPiece(state.board, m.from);
      return p?.kind === 'K' && m.to.file === 6 && m.to.rank === rank;
    }) ?? null;
  }
  if (clean === 'O-O-O' || clean === '0-0-0') {
    const rank = state.turn === 'white' ? 0 : 7;
    return legal.find(m => {
      const p = getPiece(state.board, m.from);
      return p?.kind === 'K' && m.to.file === 2 && m.to.rank === rank;
    }) ?? null;
  }

  // Parse standard notation: [KQRBN]?[a-h]?[1-8]?[x]?[a-h][1-8][=QRBN]?
  let idx = 0;
  let pieceKind: PieceKind = 'P';
  if ('KQRBN'.includes(clean[idx])) {
    pieceKind = clean[idx] as PieceKind;
    idx++;
  }

  // Collect remaining characters
  const rest = clean.slice(idx).replace('x', '');

  // Promotion
  let promotion: PieceKind | undefined;
  const promoMatch = rest.match(/=([QRBN])/);
  const coords = promoMatch ? rest.replace(/=[QRBN]/, '') : rest;

  if (promoMatch) {
    promotion = promoMatch[1] as PieceKind;
  }

  // Destination is always the last two characters
  if (coords.length < 2) return null;
  const destStr = coords.slice(-2);
  const dest = fromAlgebraic(destStr);

  // Disambiguation from remaining characters
  const disambig = coords.slice(0, -2);
  let fromFile: number | undefined;
  let fromRank: number | undefined;
  for (const ch of disambig) {
    if (FILES.includes(ch)) fromFile = FILES.indexOf(ch);
    else if ('12345678'.includes(ch)) fromRank = parseInt(ch) - 1;
  }

  // Find matching legal move
  return legal.find(m => {
    const p = getPiece(state.board, m.from);
    if (!p || p.kind !== pieceKind) return false;
    if (!coordsEqual(m.to, dest)) return false;
    if (fromFile !== undefined && m.from.file !== fromFile) return false;
    if (fromRank !== undefined && m.from.rank !== fromRank) return false;
    if (promotion && m.promotion !== promotion) return false;
    if (!promotion && m.promotion && m.promotion !== 'Q') return false; // default to queen promo
    return true;
  }) ?? null;
}

// ── Serialize board for LLM injection ──────────────────────────
// THE CORE PATTERN: full state snapshot, every turn, no history replay needed.
export function serializeBoardForInjection(state: GameState): string {
  const lines: string[] = [];

  lines.push(`═══ BOARD STATE — Move ${state.moveNumber}, ${state.turn.toUpperCase()} to play ═══`);
  lines.push('');

  // Board grid (from black's perspective: rank 8 at top)
  lines.push('    a   b   c   d   e   f   g   h');
  lines.push('  ┌───┬───┬───┬───┬───┬───┬───┬───┐');
  for (let r = 7; r >= 0; r--) {
    const cells = state.board[r].map((sq, f) => {
      if (!sq) {
        // Checkerboard pattern for empty squares
        return (r + f) % 2 === 0 ? ' · ' : '   ';
      }
      return ` ${UNICODE[sq.color][sq.kind]} `;
    });
    lines.push(`${r + 1} │${cells.join('│')}│ ${r + 1}`);
    if (r > 0) {
      lines.push('  ├───┼───┼───┼───┼───┼───┼───┼───┤');
    }
  }
  lines.push('  └───┴───┴───┴───┴───┴───┴───┴───┘');
  lines.push('    a   b   c   d   e   f   g   h');
  lines.push('');

  // Status line
  const statusParts: string[] = [];
  if (state.isCheckmate) statusParts.push('CHECKMATE');
  else if (state.isStalemate) statusParts.push('STALEMATE');
  else if (state.isDraw) statusParts.push('DRAW');
  else if (state.isCheck) statusParts.push('CHECK');
  if (statusParts.length > 0) {
    lines.push(`⚠ Status: ${statusParts.join(', ')}`);
  }

  // Last move
  if (state.moveHistory.length > 0) {
    lines.push(`Last move: ${state.moveHistory[state.moveHistory.length - 1]}`);
  }

  // Captured pieces
  const wCap = state.captured.white.map(k => UNICODE.black[k]).join(' ');
  const bCap = state.captured.black.map(k => UNICODE.white[k]).join(' ');
  if (wCap || bCap) {
    lines.push(`Captured — White took: [${wCap}]  Black took: [${bCap}]`);
  }

  // Castling
  const castleParts: string[] = [];
  if (state.castling.whiteKingside) castleParts.push('K');
  if (state.castling.whiteQueenside) castleParts.push('Q');
  if (state.castling.blackKingside) castleParts.push('k');
  if (state.castling.blackQueenside) castleParts.push('q');
  lines.push(`Castling: ${castleParts.length > 0 ? castleParts.join('') : 'none'}`);

  // En passant
  if (state.enPassantTarget) {
    lines.push(`En passant: ${toAlgebraic(state.enPassantTarget)}`);
  }

  // Legal moves
  const legal = getLegalMoves(state);
  const algebraicMoves = legal.map(m => {
    // Simple algebraic for the move list
    const piece = getPiece(state.board, m.from)!;
    let n = piece.kind === 'P' ? '' : piece.kind;
    const isCapture = getPiece(state.board, m.to) !== null ||
      (piece.kind === 'P' && state.enPassantTarget && coordsEqual(m.to, state.enPassantTarget));
    if (isCapture) {
      if (piece.kind === 'P') n += FILES[m.from.file];
      n += 'x';
    }
    n += toAlgebraic(m.to);
    if (m.promotion) n += '=' + m.promotion;
    return n;
  });
  // Deduplicate
  const uniqueMoves = [...new Set(algebraicMoves)];
  lines.push(`Legal moves (${uniqueMoves.length}): ${uniqueMoves.join(', ')}`);

  lines.push('');
  lines.push(`Your color: ${state.turn}. Reply with your move in algebraic notation (e.g., e4, Nf3, O-O).`);

  return lines.join('\n');
}
