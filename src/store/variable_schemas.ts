import { useCharacterSettingsStore, usePresetSettingsStore } from '@/store/settings';

export const useVariableSchemasStore = defineStore('variable_schemas', () => {
  // Zod schema 实例不能被 Vue 深度代理。
  const global = shallowRef<z.ZodType<any>>();

  const preset = shallowRef<z.ZodType<any>>();
  const preset_settings = usePresetSettingsStore();
  watch(
    () => preset_settings.name,
    () => {
      preset.value = undefined;
    },
  );

  const character = shallowRef<z.ZodType<any>>();
  const chat = shallowRef<z.ZodType<any>>();
  const message = shallowRef<z.ZodType<any>>();
  const character_settings = useCharacterSettingsStore();
  watch(
    () => character_settings.avatar,
    () => {
      character.value = undefined;
      chat.value = undefined;
      message.value = undefined;
    },
  );

  return { global, preset, character, chat, message };
});
