import Anthropic from '@anthropic-ai/sdk';
import { serializeBoardForInjection, parseAlgebraicMove, getLegalMoves, moveToAlgebraic } from './board.js';
import type { GameState, Move, Color } from './types.js';

// ── AI Player ──────────────────────────────────────────────────
// The dental chart pattern: every turn, inject FULL board state.
// The AI is stateless — the system holds all state.

export interface PlayerConfig {
  color: Color;
  model?: string;
  systemPrompt?: string;
  temperature?: number;
  /** If true, this is a human player (CLI input) */
  human?: boolean;
}

const DEFAULT_SYSTEM_PROMPT = `You are a chess grandmaster. You will be shown the complete board state and must choose the best move.

Rules:
1. You receive the FULL board state every turn — never try to remember previous positions.
2. Analyze the position shown to you RIGHT NOW. That is the only truth.
3. Reply with ONLY your move in standard algebraic notation (e.g., e4, Nf3, Bb5, O-O, exd5, Qxf7#).
4. Do not explain your reasoning unless asked. Just the move.
5. The move MUST be from the legal moves list provided.

You play to WIN. Be aggressive but sound.`;

export class AIPlayer {
  private client: Anthropic;
  private config: PlayerConfig;
  private conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;

  constructor(config: PlayerConfig, apiKey?: string) {
    this.client = new Anthropic({ apiKey });
    this.config = config;
    this.conversationHistory = [];
  }

  async getMove(state: GameState): Promise<{ move: Move; raw: string }> {
    // THE INJECTION: full board state, every single turn
    const boardPrompt = serializeBoardForInjection(state);

    // We keep a sliding window of the last few exchanges for continuity,
    // but the board state injection means the AI never needs history to know the position.
    this.conversationHistory.push({ role: 'user', content: boardPrompt });

    // Keep only last 10 exchanges to manage token usage
    if (this.conversationHistory.length > 20) {
      this.conversationHistory = this.conversationHistory.slice(-20);
    }

    const maxRetries = 3;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const response = await this.client.messages.create({
        model: this.config.model ?? 'claude-sonnet-4-20250514',
        max_tokens: 50,
        temperature: this.config.temperature ?? 0.3,
        system: this.config.systemPrompt ?? DEFAULT_SYSTEM_PROMPT,
        messages: this.conversationHistory,
      });

      const raw = response.content
        .filter(b => b.type === 'text')
        .map(b => b.text)
        .join('')
        .trim();

      // Extract the move from the response — handle cases where the AI adds commentary
      const moveStr = extractMoveFromResponse(raw);

      const move = parseAlgebraicMove(state, moveStr);
      if (move) {
        // Record the assistant response
        this.conversationHistory.push({ role: 'assistant', content: raw });
        return { move, raw };
      }

      // Invalid move — tell the AI and retry
      const legal = getLegalMoves(state);
      const legalStr = legal.map(m => {
        const p = state.board[m.from.rank][m.from.file];
        if (!p) return '?';
        const prefix = p.kind === 'P' ? '' : p.kind;
        return prefix + String.fromCharCode(97 + m.to.file) + (m.to.rank + 1);
      });
      const correction = `"${moveStr}" is not a legal move. Legal moves are: ${[...new Set(legalStr)].join(', ')}. Reply with ONLY a legal move.`;
      this.conversationHistory.push({ role: 'assistant', content: raw });
      this.conversationHistory.push({ role: 'user', content: correction });
    }

    // Fallback: pick a random legal move
    const legal = getLegalMoves(state);
    const fallback = legal[Math.floor(Math.random() * legal.length)];
    return { move: fallback, raw: `[FALLBACK] ${moveToAlgebraic(state, fallback)}` };
  }
}

// ── Extract move string from potentially chatty AI response ────
function extractMoveFromResponse(response: string): string {
  // Try to find a move pattern in the response
  const lines = response.split('\n').map(l => l.trim()).filter(Boolean);

  // If the response is just a move, use it directly
  if (lines.length === 1 && lines[0].length <= 10) {
    return lines[0];
  }

  // Look for common patterns like "My move: e4" or "I play Nf3"
  for (const line of lines) {
    const patterns = [
      /^(?:my move|i (?:play|choose|move)):?\s*(.+)/i,
      /^(?:move|playing):?\s*(.+)/i,
      /^\*\*(.+)\*\*$/,  // **e4**
      /^`(.+)`$/,         // `e4`
    ];
    for (const pat of patterns) {
      const m = line.match(pat);
      if (m) return m[1].trim();
    }
  }

  // Last resort: first line
  return lines[0] ?? response;
}

// ── Random Player (for testing) ────────────────────────────────
export class RandomPlayer {
  getMove(state: GameState): { move: Move; raw: string } {
    const legal = getLegalMoves(state);
    const move = legal[Math.floor(Math.random() * legal.length)];
    return { move, raw: moveToAlgebraic(state, move) };
  }
}
