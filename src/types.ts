// ── Piece & Color ──────────────────────────────────────────────
export type Color = 'white' | 'black';
export type PieceKind = 'K' | 'Q' | 'R' | 'B' | 'N' | 'P';

export interface Piece {
  color: Color;
  kind: PieceKind;
}

// ── Board ──────────────────────────────────────────────────────
// Files a-h = 0-7, Ranks 1-8 = 0-7
export type Square = Piece | null;
export type Board = Square[][]; // board[rank][file] — rank 0 = rank 1 (white's back rank)

// ── Move ───────────────────────────────────────────────────────
export interface Move {
  from: Coords;
  to: Coords;
  promotion?: PieceKind; // Q, R, B, N
}

export interface Coords {
  file: number; // 0-7 (a-h)
  rank: number; // 0-7 (1-8)
}

// ── Rich Move Record ───────────────────────────────────────────
export interface MoveRecord {
  notation: string;
  player: Color;
  move: Move;
  thinking: string;
  raw: string;
  timestamp: number;
}

// ── Game State (the "dental chart" — full snapshot every turn) ─
export interface GameState {
  board: Board;
  turn: Color;
  moveNumber: number;
  halfmoveClock: number; // for 50-move rule
  castling: CastlingRights;
  enPassantTarget: Coords | null;
  moveHistory: string[]; // algebraic notation log
  moveRecords?: MoveRecord[]; // rich move record log for rationale gradients
  captured: { white: PieceKind[]; black: PieceKind[] }; // pieces captured BY each color
  isCheck: boolean;
  isCheckmate: boolean;
  isStalemate: boolean;
  isDraw: boolean;
}

export interface CastlingRights {
  whiteKingside: boolean;
  whiteQueenside: boolean;
  blackKingside: boolean;
  blackQueenside: boolean;
}

// ── Serialized board for LLM injection ─────────────────────────
// This is the key insight: every turn, the full board gets serialized
// and injected into the LLM prompt. The LLM never reconstructs state.
export interface InjectedBoardState {
  /** Human-readable 8x8 grid with unicode pieces */
  grid: string;
  /** Whose turn */
  turn: Color;
  /** Move number */
  moveNumber: number;
  /** Last move in algebraic notation */
  lastMove: string | null;
  /** Captured pieces summary */
  captured: string;
  /** Check/mate/draw status */
  status: string;
  /** Legal moves available (algebraic) */
  legalMoves: string[];
  /** Castling availability */
  castling: string;
  /** En passant target square if any */
  enPassant: string | null;
}
