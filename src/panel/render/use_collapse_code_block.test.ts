import { useCollapseCodeBlock } from '@/panel/render/use_collapse_code_block';
import type { CollapseCodeBlock } from '@/type/settings';
import { afterEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';

const host = vi.hoisted(() => {
  const listeners = new Map<string, () => void>();
  return {
    chat: [{}],
    events: {
      MESSAGE_RECEIVED: 'received',
      GENERATION_ENDED: 'ended',
      GENERATION_STOPPED: 'stopped',
      CHAT_CHANGED: 'changed',
      STREAM_TOKEN_RECEIVED: 'token',
      MORE_MESSAGES_LOADED: 'more',
      CHARACTER_MESSAGE_RENDERED: 'character',
      USER_MESSAGE_RENDERED: 'user',
      MESSAGE_UPDATED: 'updated',
      MESSAGE_SWIPED: 'swiped',
    },
    listeners,
  };
});
vi.mock('@sillytavern/script', () => ({
  chat: host.chat,
  event_types: host.events,
  eventSource: { on: (event: string, callback: () => void) => host.listeners.set(event, callback) },
}));

const scopes: ReturnType<typeof effectScope>[] = [];
afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop());
  host.listeners.clear();
  vi.unstubAllGlobals();
});

function setup(mode: CollapseCodeBlock, streaming: boolean) {
  const state = { hidden: false, buttons: 0, messageReady: true };
  const observed = { isConnected: true };
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe = observe;
      disconnect = disconnect;
    },
  );
  vi.stubGlobal('_', { isEqual: (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b) });
  const wrapper = {
    length: 1,
    children: (selector: string) => ({ length: selector === 'iframe' ? 0 : state.buttons }),
  };
  const pre = {
    parent: () => wrapper,
    closest: () => ({ length: 0 }),
    text: () => 'hello',
    addClass: () => {
      state.hidden = true;
    },
  };
  const preList = {
    each(callback: (this: object) => void) {
      callback.call(pre);
    },
    filter: () => ({
      removeClass: () => {
        state.hidden = false;
      },
    }),
  };
  const button = {
    text: () => button,
    on: () => button,
    prependTo: () => {
      state.buttons++;
      return button;
    },
  };
  vi.stubGlobal('$', (selector: unknown) => {
    if (selector === pre) {
      return pre;
    }
    if (selector === '#chat') {
      return { find: () => preList };
    }
    if (selector === '.TH-collapse-code-block-button') {
      return {
        remove: () => {
          state.buttons = 0;
        },
      };
    }
    if (selector === '<div class="TH-collapse-code-block-button">') {
      return button;
    }
    if (selector === '#chat > .mes[mesid=0]') {
      return { find: (query: string) => (query === '.mes_text' ? (state.messageReady ? [observed] : []) : preList) };
    }
    throw new Error(`unexpected selector: ${String(selector)}`);
  });
  const collapse = ref(mode);
  const allowStreaming = ref(streaming);
  const scope = effectScope();
  scopes.push(scope);
  scope.run(() => useCollapseCodeBlock(collapse, allowStreaming));
  return { state, collapse, allowStreaming, observe, disconnect };
}

it('updates existing code blocks when the collapse setting changes', async () => {
  const { state, collapse } = setup('none', false);
  expect(state).toMatchObject({ hidden: false, buttons: 0 });
  collapse.value = 'all';
  await nextTick();
  expect(state).toMatchObject({ hidden: true, buttons: 1 });
  collapse.value = 'none';
  await nextTick();
  expect(state).toMatchObject({ hidden: false, buttons: 0 });
  collapse.value = 'all';
  await nextTick();
  expect(state).toMatchObject({ hidden: true, buttons: 1 });
});

it('disconnects a bound observer on setting changes and keeps late-node/rebind behavior', async () => {
  const { state, collapse, allowStreaming, observe, disconnect } = setup('all', true);
  const emit = (name: string) => host.listeners.get(name)?.();
  state.messageReady = false;
  emit('token');
  expect(observe).not.toHaveBeenCalled();
  state.messageReady = true;
  emit('token');
  expect(observe).toHaveBeenCalledTimes(1);
  emit('token');
  expect(observe).toHaveBeenCalledTimes(1);
  disconnect.mockClear();
  allowStreaming.value = false;
  await nextTick();
  expect(disconnect).toHaveBeenCalledTimes(1);
  allowStreaming.value = true;
  await nextTick();
  emit('token');
  expect(observe).toHaveBeenCalledTimes(2);
  disconnect.mockClear();
  collapse.value = 'none';
  await nextTick();
  expect(disconnect).toHaveBeenCalledTimes(1);
  emit('token');
  expect(observe).toHaveBeenCalledTimes(2);
  collapse.value = 'all';
  await nextTick();
  emit('token');
  expect(observe).toHaveBeenCalledTimes(3);
  disconnect.mockClear();
  emit('stopped');
  expect(disconnect).toHaveBeenCalledTimes(1);
});
