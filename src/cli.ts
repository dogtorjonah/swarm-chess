#!/usr/bin/env tsx
import { createInterface } from 'readline';
import { Game, type GameEventHandler } from './game.js';
import { AIPlayer, RandomPlayer } from './engine.js';
import { serializeBoardForInjection, parseAlgebraicMove } from './board.js';
import type { GameState, Color } from './types.js';

// ── CLI Chess Interface ────────────────────────────────────────
// Modes:
//   ai-vs-ai    — Two AI players, full state injection each turn
//   human-vs-ai — You play against the AI
//   ai-vs-random — AI vs random (for testing)

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = (q: string): Promise<string> => new Promise(r => rl.question(q, r));

async function main() {
  console.log('╔═══════════════════════════════════════╗');
  console.log('║     SWARM CHESS — State Injection     ║');
  console.log('║  Full board injected every turn.      ║');
  console.log('║  AI is stateless. System holds state. ║');
  console.log('╚═══════════════════════════════════════╝');
  console.log('');

  const mode = await ask('Mode? [1] AI vs AI  [2] Human vs AI  [3] AI vs Random: ');

  const eventHandler: GameEventHandler = (event) => {
    switch (event.type) {
      case 'state':
        console.log(event.message);
        break;
      case 'move':
        console.log(`\n→ ${event.message}`);
        console.log(serializeBoardForInjection(event.state));
        break;
      case 'error':
        console.error(`\n⚠ ${event.message}`);
        break;
      case 'result':
        console.log(`\n${'═'.repeat(50)}`);
        console.log(`  ${event.message}`);
        console.log(`${'═'.repeat(50)}`);
        console.log(`\nFull game: ${event.state.moveHistory.join(' ')}`);
        break;
    }
  };

  let game: Game;

  switch (mode.trim()) {
    case '1': {
      // AI vs AI
      const whiteModel = await ask('White model (default: claude-sonnet-4-20250514): ') || undefined;
      const blackModel = await ask('Black model (default: claude-sonnet-4-20250514): ') || undefined;

      const white = new AIPlayer({ color: 'white', model: whiteModel });
      const black = new AIPlayer({ color: 'black', model: blackModel });
      game = new Game(white, black, eventHandler);
      break;
    }

    case '2': {
      // Human vs AI
      const humanColor = (await ask('Your color? [w]hite / [b]lack: ')).trim().toLowerCase();
      const isWhite = humanColor !== 'b';
      const aiModel = await ask('AI model (default: claude-sonnet-4-20250514): ') || undefined;

      const humanPlayer = {
        human: true as const,
        getMove: async (state: GameState) => {
          console.log(serializeBoardForInjection(state));
          while (true) {
            const input = await ask('\nYour move: ');
            const move = parseAlgebraicMove(state, input.trim());
            if (move) return { move, raw: input.trim() };
            console.log('Invalid move. Try again.');
          }
        },
      };

      const ai = new AIPlayer({ color: isWhite ? 'black' : 'white', model: aiModel });

      game = isWhite
        ? new Game(humanPlayer, ai, eventHandler)
        : new Game(ai, humanPlayer, eventHandler);
      break;
    }

    case '3': {
      // AI vs Random
      const ai = new AIPlayer({ color: 'white' });
      const random = new RandomPlayer();
      game = new Game(ai, random, eventHandler);
      break;
    }

    default:
      console.log('Invalid mode.');
      rl.close();
      return;
  }

  console.log('\nGame starting...\n');
  await game.play();
  rl.close();
}

main().catch(err => {
  console.error(err);
  rl.close();
  process.exit(1);
});
