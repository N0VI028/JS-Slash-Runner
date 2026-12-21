import { useVariableSchemasStore } from '@/store/variable_schemas';
import { createPinia } from 'pinia';
import { expect, it, vi } from 'vitest';
import { watch } from 'vue';
import { z } from 'zod';

vi.mock('@/store/settings', () => ({
  useCharacterSettingsStore: () => ({ avatar: 'character.png' }),
  usePresetSettingsStore: () => ({ name: 'preset' }),
}));

it('validates variables with a registered Zod schema', () => {
  const store = useVariableSchemasStore(createPinia());
  store.chat = z.object({ stats: z.object({ count: z.number() }) });

  expect(store.chat.safeParse({ stats: { count: 1 } }).success).toBe(true);
  const result = store.chat.safeParse({ stats: { count: '1' } });
  expect(result.error?.issues).toMatchObject([{ path: ['stats', 'count'] }]);
});

it('notifies consumers when a schema is replaced or cleared', () => {
  const store = useVariableSchemasStore(createPinia());
  const onSchemaChange = vi.fn();
  const stop = watch(() => store.chat, onSchemaChange, { flush: 'sync' });
  const first = z.object({ count: z.number() });
  const second = z.object({ count: z.string() });

  store.chat = first;
  store.chat = second;
  store.chat = undefined;
  stop();

  expect(onSchemaChange.mock.calls.map(([schema]) => schema)).toEqual([first, second, undefined]);
});
