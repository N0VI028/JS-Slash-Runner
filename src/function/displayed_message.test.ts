import { refreshOneMessage } from '@/function/displayed_message';
import { afterEach, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
  chat: [{ mes: 'message', name: 'Character', is_user: false, is_system: false }],
  format: vi.fn(),
  highlight: vi.fn(),
  emit: vi.fn(),
}));

vi.mock('@sillytavern/script', () => ({
  chat: host.chat,
  system_avatar: '',
  this_chid: undefined,
  event_types: { CHARACTER_MESSAGE_RENDERED: 'character' },
  eventSource: { emit: host.emit },
  messageFormatting: host.format,
}));
vi.mock('@sillytavern/scripts/macros', () => ({}));
vi.mock('@/tauritavern_chat_surface', () => ({ usesManagedChatSurface: false }));
vi.mock('@/util/is_frontend', () => ({}));
vi.mock('@/util/message', () => ({}));
vi.mock('@/util/tavern', () => ({ highlight_code: host.highlight }));

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mockMessage(codeBlocks: object[] = []) {
  const body = { innerHTML: '<p>Previous message</p>' };
  const bodySelection = {
    each: (callback: (index: number, element: typeof body) => void) => callback(0, body),
    empty: () => {
      body.innerHTML = '';
      return bodySelection;
    },
    append: vi.fn((html: string) => {
      body.innerHTML += html;
    }),
  };
  const css = vi.fn();
  vi.stubGlobal('$', () => ({ is: () => true, css }));
  const message = {
    length: 1,
    attr: vi.fn(),
    find: (selector: string) => {
      if (selector === '.mes_text') {
        return bodySelection;
      }
      if (selector === 'pre code') {
        return {
          each: (callback: (index: number, element: object) => void) =>
            codeBlocks.forEach((block, index) => callback(index, block)),
        };
      }
      return { attr: vi.fn(), text: vi.fn() };
    },
  } as unknown as JQuery<HTMLElement>;
  return { body, message, css, append: bodySelection.append };
}

it('preserves the displayed body when formatting throws', async () => {
  const { body, message } = mockMessage();
  host.format.mockImplementationOnce(() => {
    throw new Error('formatting failed');
  });

  await expect(refreshOneMessage(0, message)).rejects.toThrow('formatting failed');
  expect(body.innerHTML).toBe('<p>Previous message</p>');
  expect(host.emit).not.toHaveBeenCalled();
});

it('falls back to native insertion when jQuery fails and isolates code highlighting errors', async () => {
  const first = {};
  const second = {};
  const { body, message, css, append } = mockMessage([first, second]);
  const formatted = `<p>${'x'.repeat(550_000)}</p>`;
  host.format.mockReturnValueOnce(formatted);
  const insertionError = new Error('jQuery insertion failed');
  append.mockImplementationOnce(() => {
    throw insertionError;
  });
  const error = new Error('highlighting failed');
  host.highlight.mockImplementationOnce(() => {
    throw error;
  });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

  await refreshOneMessage(0, message);

  expect(append).toHaveBeenCalledWith(formatted);
  expect(body.innerHTML).toBe(formatted);
  expect(warn).toHaveBeenCalledWith(expect.any(String), insertionError);
  expect(warn).toHaveBeenCalledWith(expect.any(String), error);
  expect(host.highlight).toHaveBeenNthCalledWith(2, second);
  expect(css).toHaveBeenCalledWith('position', 'relative');
  expect(host.emit).toHaveBeenCalledWith('character', 0);
});

it.each(['<p>Updated message</p>', ''])('replaces the body through jQuery with %j', async formatted => {
  const { body, message, append } = mockMessage();
  host.format.mockReturnValueOnce(formatted);

  await refreshOneMessage(0, message);

  expect(append).toHaveBeenCalledWith(formatted);
  expect(body.innerHTML).toBe(formatted);
  expect(host.emit).toHaveBeenCalledWith('character', 0);
});
