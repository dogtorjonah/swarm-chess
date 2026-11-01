import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../board.js';

const create = vi.fn();

vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create };
  },
}));

const textReply = (text: string) => ({ content: [{ type: 'text', text }] });
const thinkingOnlyReply = { content: [{ type: 'thinking', thinking: '', signature: 'sig' }] };

async function loadEngine() {
  vi.resetModules();
  return import('../engine.js');
}

describe('AIPlayer requests', () => {
  beforeEach(() => {
    create.mockReset();
    vi.stubEnv('SWARM_CHESS_MODEL', '');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('sends the supported default model with no sampling parameters', async () => {
    const { AIPlayer } = await loadEngine();
    create.mockResolvedValue(textReply('{"move":"e4","reason":"Takes the centre."}'));

    await new AIPlayer({ color: 'white' }, 'key').getMove(createInitialState());

    const request = create.mock.calls[0][0];
    expect(request.model).toBe('claude-sonnet-5-5');
    expect(request).not.toHaveProperty('temperature');
    expect(request).not.toHaveProperty('top_p');
    expect(request).not.toHaveProperty('top_k');
    expect(request).not.toHaveProperty('thinking');
  });

  it('leaves room for thinking on every reply style', async () => {
    const { AIPlayer } = await loadEngine();
    create.mockResolvedValue(textReply('e4'));

    await new AIPlayer({ color: 'white', explainMoves: false }, 'key').getMove(createInitialState());
    await new AIPlayer({ color: 'white', explainMoves: true }, 'key').getMove(createInitialState());

    expect(create.mock.calls[0][0].max_tokens).toBeGreaterThanOrEqual(4096);
    expect(create.mock.calls[1][0].max_tokens).toBeGreaterThanOrEqual(4096);
  });

  it('lets an explicit player model and temperature win', async () => {
    vi.stubEnv('SWARM_CHESS_MODEL', 'env-model');
    const { AIPlayer } = await loadEngine();
    create.mockResolvedValue(textReply('{"move":"e4","reason":"Takes the centre."}'));

    await new AIPlayer({ color: 'white', model: 'player-model', temperature: 0.7 }, 'key')
      .getMove(createInitialState());

    expect(create.mock.calls[0][0]).toMatchObject({ model: 'player-model', temperature: 0.7 });
  });

  it('keeps an explicit temperature of zero', async () => {
    const { AIPlayer } = await loadEngine();
    create.mockResolvedValue(textReply('e4'));

    await new AIPlayer({ color: 'white', temperature: 0 }, 'key').getMove(createInitialState());

    expect(create.mock.calls[0][0].temperature).toBe(0);
  });

  it('lets SWARM_CHESS_MODEL replace the default', async () => {
    vi.stubEnv('SWARM_CHESS_MODEL', 'env-model');
    const { AIPlayer } = await loadEngine();
    create.mockResolvedValue(textReply('e4'));

    await new AIPlayer({ color: 'white' }, 'key').getMove(createInitialState());

    expect(create.mock.calls[0][0].model).toBe('env-model');
  });

  it('reads the move from the text block after a thinking block', async () => {
    const { AIPlayer } = await loadEngine();
    create.mockResolvedValue({
      content: [
        ...thinkingOnlyReply.content,
        { type: 'text', text: '{"move":"Nf3","reason":"Develops a knight."}' },
      ],
    });

    const result = await new AIPlayer({ color: 'white' }, 'key').getMove(createInitialState());

    expect(result.raw).toContain('Nf3');
    expect(result.thinking).toBe('Develops a knight.');
    expect(result.raw).not.toContain('[FALLBACK]');
  });

  it('retries a reply with no text without sending an empty assistant turn', async () => {
    const { AIPlayer } = await loadEngine();
    create
      .mockResolvedValueOnce(thinkingOnlyReply)
      .mockResolvedValueOnce(textReply('{"move":"e4","reason":"Takes the centre."}'));

    const result = await new AIPlayer({ color: 'white' }, 'key').getMove(createInitialState());

    expect(create).toHaveBeenCalledTimes(2);
    const { messages } = create.mock.calls[1][0];
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe('user');
    expect(result.raw).not.toContain('[FALLBACK]');
  });

  it('plays a legal fallback when every reply has no text', async () => {
    const { AIPlayer } = await loadEngine();
    create.mockResolvedValue(thinkingOnlyReply);

    const result = await new AIPlayer({ color: 'white' }, 'key').getMove(createInitialState());

    expect(create).toHaveBeenCalledTimes(3);
    expect(result.raw).toContain('[FALLBACK]');
  });

  it('still corrects an illegal move with the reply kept in the conversation', async () => {
    const { AIPlayer } = await loadEngine();
    create
      .mockResolvedValueOnce(textReply('Ke5'))
      .mockResolvedValueOnce(textReply('e4'));

    await new AIPlayer({ color: 'white', explainMoves: false }, 'key').getMove(createInitialState());

    const { messages } = create.mock.calls[1][0];
    expect(messages.map((message: { role: string }) => message.role)).toEqual(['user', 'assistant', 'user']);
    expect(messages[1].content).toBe('Ke5');
    expect(messages[2].content).toContain('not a legal move');
  });
});
