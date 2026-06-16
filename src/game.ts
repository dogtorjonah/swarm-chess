import { createInitialState, applyMove, moveToAlgebraic, serializeBoardForInjection, getLegalMoves } from './board.js';
import type { AIPlayer, RandomPlayer } from './engine.js';
import type { GameState, Color } from './types.js';

// ── Game Event Types ───────────────────────────────────────────
export interface GameEvent {
  type: 'move' | 'state' | 'error' | 'result';
  state: GameState;
  message: string;
  moveNotation?: string;
  player?: Color;
}

export type GameEventHandler = (event: GameEvent) => void;

export type Player = AIPlayer | RandomPlayer | HumanPlayer;

export interface HumanPlayer {
  human: true;
  getMove: (state: GameState) => Promise<{ move: any; raw: string }>;
}

// ── Game Loop ──────────────────────────────────────────────────
// The dental chart merge loop:
// 1. Serialize full state → inject into player prompt
// 2. Player returns a move
// 3. Apply move → produce NEW complete state
// 4. Repeat from 1 with the new state
//
// The AI never accumulates state. Every turn is a clean snapshot.

export class Game {
  private state: GameState;
  private players: Record<Color, Player>;
  private onEvent: GameEventHandler;
  private maxMoves: number;

  constructor(
    white: Player,
    black: Player,
    onEvent: GameEventHandler = () => {},
    maxMoves = 200,
  ) {
    this.state = createInitialState();
    this.players = { white, black };
    this.onEvent = onEvent;
    this.maxMoves = maxMoves;
  }

  getState(): GameState {
    return this.state;
  }

  async play(): Promise<GameState> {
    // Emit initial state
    this.onEvent({
      type: 'state',
      state: this.state,
      message: serializeBoardForInjection(this.state),
    });

    while (!this.state.isCheckmate && !this.state.isStalemate && !this.state.isDraw) {
      if (this.state.moveNumber > this.maxMoves) {
        this.onEvent({
          type: 'result',
          state: this.state,
          message: `Game drawn — exceeded ${this.maxMoves} moves.`,
        });
        break;
      }

      const player = this.players[this.state.turn];

      try {
        const result = await player.getMove(this.state);
        const { move, raw } = result;
        const thinking = (result as any).thinking ?? '';

        // Generate algebraic notation BEFORE applying the move
        const notation = moveToAlgebraic(this.state, move);

        const movingPlayer = this.state.turn;

        // THE MERGE: apply move → produce complete new state
        this.state = applyMove(this.state, move);

        // Record in history
        this.state.moveHistory.push(notation);

        if (!this.state.moveRecords) {
          this.state.moveRecords = [];
        }
        this.state.moveRecords.push({
          notation,
          player: movingPlayer,
          move,
          thinking,
          raw,
          timestamp: Date.now(),
        });

        this.onEvent({
          type: 'move',
          state: this.state,
          message: `${this.state.turn === 'white' ? 'Black' : 'White'} played: ${notation} (raw: "${raw}")`,
          moveNotation: notation,
          player: this.state.turn === 'white' ? 'black' : 'white',
        });

      } catch (err) {
        this.onEvent({
          type: 'error',
          state: this.state,
          message: `Error from ${this.state.turn}: ${err instanceof Error ? err.message : String(err)}`,
        });
        break;
      }
    }

    // Final result
    if (this.state.isCheckmate) {
      const winner = this.state.turn === 'white' ? 'Black' : 'White';
      this.onEvent({
        type: 'result',
        state: this.state,
        message: `CHECKMATE — ${winner} wins!`,
      });
    } else if (this.state.isStalemate) {
      this.onEvent({
        type: 'result',
        state: this.state,
        message: 'STALEMATE — Draw!',
      });
    } else if (this.state.isDraw) {
      this.onEvent({
        type: 'result',
        state: this.state,
        message: 'DRAW — 50-move rule.',
      });
    }

    return this.state;
  }
}
