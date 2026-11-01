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
  /**
   * Sent only when set. Claude 4.7 and later models, including the default,
   * return a 400 for a non-default value, so use it only with an older model.
   */
  temperature?: number;
  /** If true, this is a human player (CLI input) */
  human?: boolean;
  /** If true, asks the AI to explain its move and records the rationale */
  explainMoves?: boolean;
}

/**
 * Model used when PlayerConfig.model is not set. SWARM_CHESS_MODEL overrides it
 * without a code change; the old pinned 'claude-3-5-sonnet-20241022' snapshot
 * was retired upstream, so every move request failed and the game stopped.
 */
export const DEFAULT_MODEL = process.env.SWARM_CHESS_MODEL || 'claude-sonnet-5-5';

/**
 * Upper limit on one reply, not a target. The default model thinks unless told
 * otherwise and max_tokens covers thinking plus text, so the old 50 and 150
 * limits could end a turn before it produced a move. The prompts keep the reply
 * itself short.
 */
const MOVE_MAX_TOKENS = 16_000;

const DEFAULT_SYSTEM_PROMPT = `You are a chess grandmaster. You will be shown the complete board state and must choose the best move.

Rules:
1. You receive the FULL board state every turn — never try to remember previous positions.
2. Analyze the position shown to you RIGHT NOW. That is the only truth.
3. Reply with standard algebraic notation (e.g., e4, Nf3, Bb5, O-O, exd5, Qxf7#).
4. The move MUST be from the legal moves list provided.

You play to WIN. Be aggressive but sound.`;

export const EXPLAIN_MOVES_PROMPT_SUFFIX = [
  'Explain moves is enabled for this turn.',
  'Reply with exactly one JSON object and no markdown:',
  '{"move":"<one legal move from the list>","reason":"<1-2 sentences: what alternative you considered and why this move is better>"}',
  'Use only the keys move and reason.',
  'The move value must match one legal move exactly; SAN preferred, UCI acceptable.',
  '',
  'Do not use brain icons.',
  'Keep reason short — do your analysis internally, externalize only the conclusion.',
].join('\n');

function renderStrategicMemoryGradient(state: GameState, viewerColor: Color): string {
  const records = state.moveRecords ?? [];
  if (records.length === 0) return '';

  const lines: string[] = [];
  lines.push('═══ MOVE HISTORY RATIONALE (oldest → newest; opponent rationale hidden) ═══');

  const rationaleThreshold = records.length - 8;

  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    const moveNumber = Math.floor(i / 2) + 1;
    const moveLabel = record.player === 'white'
      ? `${moveNumber}. White: ${record.notation}`
      : `${moveNumber}... Black: ${record.notation}`;

    const keepRationale = record.player === viewerColor && i >= rationaleThreshold && record.thinking;
    if (keepRationale) {
      lines.push(`${moveLabel} — rationale: ${record.thinking}`);
    } else {
      lines.push(moveLabel);
    }
  }

  lines.push('');
  return lines.join('\n');
}

export class AIPlayer {
  private client: Anthropic;
  private config: PlayerConfig;

  constructor(config: PlayerConfig, apiKey?: string) {
    this.client = new Anthropic({ apiKey });
    this.config = config;
    if (this.config.explainMoves === undefined) {
      this.config.explainMoves = true;
    }
  }

  async getMove(state: GameState): Promise<{ move: Move; raw: string; thinking?: string }> {
    const isExplainEnabled = this.config.explainMoves !== false;

    // Build the dynamic visual board representation (flipped for perspective)
    const boardPrompt = serializeBoardForInjection(state, this.config.color);

    // Build the strategic history rationale gradient
    const historyPrompt = renderStrategicMemoryGradient(state, this.config.color);

    // Assembly of the full state-injection prompt
    let fullPrompt = historyPrompt + boardPrompt;

    if (isExplainEnabled) {
      fullPrompt += '\n\n' + EXPLAIN_MOVES_PROMPT_SUFFIX;
    }

    // Temporary retry history array for the correction loop of this move
    const retryHistory: Array<{ role: 'user' | 'assistant'; content: string }> = [
      { role: 'user', content: fullPrompt }
    ];

    const maxRetries = 3;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const response = await this.client.messages.create({
        model: this.config.model ?? DEFAULT_MODEL,
        max_tokens: MOVE_MAX_TOKENS,
        ...(this.config.temperature === undefined ? {} : { temperature: this.config.temperature }),
        system: this.config.systemPrompt ?? DEFAULT_SYSTEM_PROMPT,
        messages: retryHistory,
      });

      const raw = response.content
        .filter(b => b.type === 'text')
        .map(b => b.text)
        .join('')
        .trim();

      // Thinking can use the whole limit and a refusal has no text. The API
      // rejects an empty assistant turn, so ask again without adding one.
      if (!raw) continue;

      let moveStr = '';
      let thinking = '';

      if (isExplainEnabled) {
        // Try parsing JSON
        try {
          const jsonMatch = raw.match(/\{[\s\S]*?\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            moveStr = parsed.move ? String(parsed.move).trim() : '';
            thinking = parsed.reason ? String(parsed.reason).trim() : '';
          } else {
            moveStr = extractMoveFromResponse(raw);
          }
        } catch {
          moveStr = extractMoveFromResponse(raw);
        }
      } else {
        moveStr = extractMoveFromResponse(raw);
      }

      if (!moveStr) {
        moveStr = extractMoveFromResponse(raw);
      }

      const move = parseAlgebraicMove(state, moveStr);
      if (move) {
        return { move, raw, thinking };
      }

      // Invalid move — tell the AI and retry with the list of legal moves
      const legal = getLegalMoves(state);
      const legalStr = legal.map(m => {
        const p = state.board[m.from.rank][m.from.file];
        if (!p) return '?';
        const prefix = p.kind === 'P' ? '' : p.kind;
        return prefix + String.fromCharCode(97 + m.to.file) + (m.to.rank + 1);
      });

      const correction = `"${moveStr}" is not a legal move. Legal moves are: ${[...new Set(legalStr)].join(', ')}. Reply with ONLY a legal move ${isExplainEnabled ? 'in the requested JSON format' : ''}.`;
      retryHistory.push({ role: 'assistant', content: raw });
      retryHistory.push({ role: 'user', content: correction });
    }

    // Fallback: pick a random legal move
    const legal = getLegalMoves(state);
    const fallback = legal[Math.floor(Math.random() * legal.length)];
    return {
      move: fallback,
      raw: `[FALLBACK] ${moveToAlgebraic(state, fallback)}`,
      thinking: 'Choosing random fallback due to invalid legal move generation.'
    };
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
