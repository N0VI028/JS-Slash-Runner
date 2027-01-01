import { generate, generateRaw } from '@/function/generate';
import type { RolePrompt } from '@/function/generate/types';
import { afterAll, afterEach, expect, it, vi } from 'vitest';

const emit = vi.hoisted(() => {
  // The module binds the stop button at import time.
  vi.stubGlobal('document', { createElement: vi.fn() });
  vi.stubGlobal('$', () => ({ off: () => ({ on: vi.fn() }) }));
  return vi.fn();
});

vi.mock('@sillytavern/script', () => ({
  event_types: { GENERATION_AFTER_COMMANDS: 'commands', GENERATE_AFTER_DATA: 'data' },
  eventSource: { emit },
  deactivateSendButtons: vi.fn(),
}));
vi.mock('@sillytavern/scripts/utils', () => ({ uuidv4: () => 'test' }));
vi.mock('@sillytavern/scripts/openai', () => ({}));
vi.mock('@/function/preset', () => ({}));
vi.mock('@/function/util', () => ({}));
vi.mock('@/function/generate/utils', () => ({ unblockGeneration: vi.fn() }));
vi.mock('@/function/generate/inputProcessor', () => ({ processUserInputWithImages: () => ({}) }));
vi.mock('@/function/generate/dataProcessor', () => ({ prepareAndOverrideData: () => ({}) }));
vi.mock('@/function/generate/generate', () => ({ handlePresetPath: () => ({ prompt: [] }) }));
vi.mock('@/function/generate/generateRaw', () => ({ handleCustomPath: () => ({ prompt: [] }) }));
vi.mock('@/function/generate/responseGenerator', () => ({ generateResponse: () => 'ok' }));

afterEach(() => {
  emit.mockReset();
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const persona: RolePrompt = { role: 'system', content: '  <mvu_persona>…</mvu_persona>' };
const delivery: RolePrompt = { role: 'system', content: '<mvu_delivery>…</mvu_delivery>' };
const flag = '_acu_bypass_vector_wait_gate';

it('identifies an MVU update before recall and marks only its local data event', async () => {
  await generateRaw({ ordered_prompts: [delivery, 'chat_history', persona] });

  expect(emit).toHaveBeenCalledWith('commands', 'quiet', { automatic_trigger: true }, false);
  const data = emit.mock.calls.find(([event]) => event === 'data')![1];
  expect(data[flag]).toBe(true);
  expect(JSON.stringify(data)).toBe('{"prompt":[]}');
});

it.each([
  [],
  [persona],
  [delivery],
  [persona, { ...delivery, role: 'user' }],
  [delivery, { ...persona, role: 'assistant' }],
  [delivery, { ...persona, content: 'example: <mvu_persona>' }],
] as RolePrompt[][])('keeps partial or quoted markers on the normal path (%#)', async (...prompts) => {
  await generateRaw({ ordered_prompts: prompts, should_silence: true });

  expect(emit).toHaveBeenCalledWith('commands', 'normal', {}, false);
  expect(emit.mock.calls.find(([event]) => event === 'data')![1]).not.toHaveProperty(flag);
});

it('lets only the MVU update proceed while story recall is pending', async () => {
  let pending = true;
  emit.mockImplementation((event, data) => {
    if (event === 'data' && pending && !data[flag]) {
      throw new DOMException('Recall pending', 'AbortError');
    }
  });

  await expect(generateRaw({ ordered_prompts: [persona, delivery] })).resolves.toBe('ok');
  await expect(generate({})).rejects.toMatchObject({ name: 'AbortError' });
  pending = false;
  await expect(generate({})).resolves.toBe('ok');
});
