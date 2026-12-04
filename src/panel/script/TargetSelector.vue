<template>
  <Popup :buttons="[{ name: t`确认`, shouldEmphasize: true, onClick: submit }, { name: t`取消` }]" width="fit">
    <Selector v-model="target" :title="t`选择创建目标`" :options="options" />
  </Popup>
</template>

<script setup lang="ts">
import type { ScriptTarget } from '@/type/scripts';
import { useCharacterSettingsStore } from '@/store/settings';
import { useWorldbookScriptsStore } from '@/store/scripts_worldbook';

const emit = defineEmits<{
  submit: [target: ScriptTarget];
}>();
function submit(close: () => void) {
  emit('submit', target.value);
  close();
}

const props = withDefaults(
  defineProps<{
    target?: ScriptTarget;
  }>(),
  {
    target: 'global',
  },
);

const target = ref<ScriptTarget>(props.target);

const options = computed(() => {
  let result = _<{ label: string; value: ScriptTarget }>([]);
  result = result.push({ label: t`全局脚本库`, value: 'global' });
  if (useCharacterSettingsStore().avatar !== undefined) {
    result = result.push({ label: t`角色脚本库`, value: 'character' });
  }
  result = result.push({ label: t`预设脚本库`, value: 'preset' });
  const worldbook_name = useWorldbookScriptsStore().selected_name;
  if (worldbook_name !== undefined) {
    result = result.push({ label: t`世界书脚本库` + ` (${worldbook_name})`, value: 'worldbook' });
  }
  return result.value();
});
</script>
