// ── Swarm Chess — Public API ───────────────────────────────────
// State-injection chess engine inspired by the dental chart pattern:
// Full board state injected every turn. AI is stateless. System holds state.

export { createInitialState, applyMove, getLegalMoves, parseAlgebraicMove, moveToAlgebraic, serializeBoardForInjection } from './board.js';
export { AIPlayer, RandomPlayer } from './engine.js';
export { Game } from './game.js';
export type { PlayerConfig } from './engine.js';
export type { GameEvent, GameEventHandler, Player, HumanPlayer } from './game.js';
export type { Board, CastlingRights, Color, Coords, GameState, InjectedBoardState, Move, Piece, PieceKind, Square } from './types.js';
