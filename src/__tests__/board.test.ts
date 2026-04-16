import { describe, it, expect } from 'vitest';
import {
  createInitialState,
  applyMove,
  getLegalMoves,
  parseAlgebraicMove,
  moveToAlgebraic,
  serializeBoardForInjection,
  getPiece,
  isInCheck,
  toAlgebraic,
  fromAlgebraic,
} from '../board.js';

describe('board basics', () => {
  it('creates initial board with 32 pieces', () => {
    const state = createInitialState();
    let count = 0;
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        if (state.board[r][f]) count++;
      }
    }
    expect(count).toBe(32);
  });

  it('white has 20 legal moves at start', () => {
    const state = createInitialState();
    const moves = getLegalMoves(state);
    expect(moves.length).toBe(20);
  });

  it('coordinate conversion roundtrips', () => {
    expect(toAlgebraic({ file: 0, rank: 0 })).toBe('a1');
    expect(toAlgebraic({ file: 4, rank: 4 })).toBe('e5');
    expect(toAlgebraic({ file: 7, rank: 7 })).toBe('h8');
    expect(fromAlgebraic('e4')).toEqual({ file: 4, rank: 3 });
  });
});

describe('move application', () => {
  it('e4 moves white pawn to e4', () => {
    const state = createInitialState();
    const move = parseAlgebraicMove(state, 'e4');
    expect(move).not.toBeNull();

    const next = applyMove(state, move!);
    expect(next.turn).toBe('black');
    expect(next.moveNumber).toBe(1); // still move 1 until black moves
    expect(getPiece(next.board, { file: 4, rank: 3 })).toEqual({ color: 'white', kind: 'P' });
    expect(getPiece(next.board, { file: 4, rank: 1 })).toBeNull();
  });

  it('en passant target set after double pawn push', () => {
    const state = createInitialState();
    const move = parseAlgebraicMove(state, 'e4')!;
    const next = applyMove(state, move);
    expect(next.enPassantTarget).toEqual({ file: 4, rank: 2 });
  });

  it('move number increments after black moves', () => {
    let state = createInitialState();
    state = applyMove(state, parseAlgebraicMove(state, 'e4')!);
    expect(state.moveNumber).toBe(1);
    state = applyMove(state, parseAlgebraicMove(state, 'e5')!);
    expect(state.moveNumber).toBe(2);
  });
});

describe('parse algebraic', () => {
  it('parses pawn moves', () => {
    const state = createInitialState();
    expect(parseAlgebraicMove(state, 'e4')).not.toBeNull();
    expect(parseAlgebraicMove(state, 'd3')).not.toBeNull();
    expect(parseAlgebraicMove(state, 'e5')).toBeNull(); // can't reach e5 in one move
  });

  it('parses knight moves', () => {
    const state = createInitialState();
    expect(parseAlgebraicMove(state, 'Nf3')).not.toBeNull();
    expect(parseAlgebraicMove(state, 'Nc3')).not.toBeNull();
    expect(parseAlgebraicMove(state, 'Ne2')).toBeNull(); // blocked by pawn
  });

  it('parses castling', () => {
    // Scholar's setup to clear kingside
    let state = createInitialState();
    state = applyMove(state, parseAlgebraicMove(state, 'e4')!);   // 1. e4
    state = applyMove(state, parseAlgebraicMove(state, 'e5')!);   // 1... e5
    state = applyMove(state, parseAlgebraicMove(state, 'Nf3')!);  // 2. Nf3
    state = applyMove(state, parseAlgebraicMove(state, 'Nc6')!);  // 2... Nc6
    state = applyMove(state, parseAlgebraicMove(state, 'Bc4')!);  // 3. Bc4
    state = applyMove(state, parseAlgebraicMove(state, 'Bc5')!);  // 3... Bc5

    // Now white can castle kingside
    const castleMove = parseAlgebraicMove(state, 'O-O');
    expect(castleMove).not.toBeNull();
    const afterCastle = applyMove(state, castleMove!);
    expect(getPiece(afterCastle.board, { file: 6, rank: 0 })).toEqual({ color: 'white', kind: 'K' });
    expect(getPiece(afterCastle.board, { file: 5, rank: 0 })).toEqual({ color: 'white', kind: 'R' });
  });
});

describe('state injection serialization', () => {
  it('produces a non-empty string with board grid', () => {
    const state = createInitialState();
    const serialized = serializeBoardForInjection(state);
    expect(serialized).toContain('BOARD STATE');
    expect(serialized).toContain('WHITE to play');
    expect(serialized).toContain('Legal moves (20)');
    expect(serialized).toContain('♔'); // white king
    expect(serialized).toContain('♚'); // black king
  });

  it('serialization changes after a move', () => {
    const state = createInitialState();
    const before = serializeBoardForInjection(state);
    const next = applyMove(state, parseAlgebraicMove(state, 'e4')!);
    const after = serializeBoardForInjection(next);
    expect(before).not.toBe(after);
    expect(after).toContain('BLACK to play');
  });
});

describe('check detection', () => {
  it('scholar\'s mate', () => {
    let state = createInitialState();
    state = applyMove(state, parseAlgebraicMove(state, 'e4')!);   // 1. e4
    state = applyMove(state, parseAlgebraicMove(state, 'e5')!);   // 1... e5
    state = applyMove(state, parseAlgebraicMove(state, 'Bc4')!);  // 2. Bc4
    state = applyMove(state, parseAlgebraicMove(state, 'Nc6')!);  // 2... Nc6
    state = applyMove(state, parseAlgebraicMove(state, 'Qh5')!);  // 3. Qh5
    state = applyMove(state, parseAlgebraicMove(state, 'Nf6')!);  // 3... Nf6
    state = applyMove(state, parseAlgebraicMove(state, 'Qxf7')!); // 4. Qxf7#

    expect(state.isCheckmate).toBe(true);
    expect(state.isCheck).toBe(true);
  });
});

describe('immutability — dental chart pattern', () => {
  it('applyMove does not mutate original state', () => {
    const original = createInitialState();
    const originalBoard = JSON.stringify(original.board);

    const move = parseAlgebraicMove(original, 'e4')!;
    const next = applyMove(original, move);

    // Original must be unchanged
    expect(JSON.stringify(original.board)).toBe(originalBoard);
    expect(original.turn).toBe('white');
    expect(next.turn).toBe('black');
  });
});
