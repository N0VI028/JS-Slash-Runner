<template>
  <Item type="box" gap="0.25">
    <div class="flex flex-col gap-0.5">
      <Toolbar class="flex flex-wrap gap-0.5" />
      <SearchBar
        v-model="search_input"
        class="flex flex-wrap items-center gap-0.5"
        :placeholder="t`搜索（支持普通和/正则/）`"
        clearable
      />
    </div>
    <Divider />
    <Container v-model="global_scripts" :title="t`全局脚本`" :description="t`酒馆全局可用`" target="global" />

    <template v-if="character_avatar !== undefined">
      <Divider />
      <Container
        v-model="character_scripts"
        :title="t`角色脚本`"
        :description="t`绑定到角色卡` + ` '${character_name}'`"
        target="character"
      />
    </template>

    <Divider />
    <Container
      v-model="preset_scripts"
      :title="t`预设脚本`"
      :description="t`绑定到预设` + ` '${preset_name}'`"
      target="preset"
    />

    <Divider />
    <div class="mt-0.5 flex flex-col gap-0.25">
      <div class="font-bold">{{ t`世界书脚本` }}</div>
      <select v-model="worldbook_selected_name" class="text_pole">
        <option :value="undefined">{{ t`未选择世界书` }}</option>
        <template v-for="group in worldbook_groups" :key="group.label">
          <optgroup v-if="group.names.length > 0" :label="group.label">
            <option v-for="name in group.names" :key="name" :value="name">
              {{ formatWorldbookOption(name, group.inactive) }}
            </option>
          </optgroup>
        </template>
      </select>
    </div>
    <Container
      v-if="worldbook_selected_name !== undefined"
      :key="worldbook_selected_name"
      v-model="scripts_worldbook"
      :title="t`世界书脚本`"
      :description="t`绑定到世界书` + ` '${worldbook_selected_name}'`"
      target="worldbook"
    />

    <Teleport to="body">
      <Iframe
        v-for="script in runtimes"
        :id="script.id"
        :key="script.source + script.id + script.reload_memo"
        :name="script.name"
        :content="script.content"
        :use-blob-url="use_blob_url"
        :use-cleanup-protector="use_cleanup_protector"
      />
    </Teleport>

    <Teleport v-if="!!button_element" defer :to="button_element">
      <div
        v-for="(buttons, script_id) in button_map"
        :id="`script_container_${script_id}`"
        :key="script_id"
        class="qr--buttons flex gap-[5px]"
      >
        <div
          v-for="button in buttons"
          :key="button.button_id"
          class="qr--button menu_button interactable"
          @click.stop.prevent="eventSource.emit(button.button_id)"
          @pointerdown.prevent
        >
          {{ button.button_name }}
        </div>
      </div>
    </Teleport>
  </Item>
</template>

<script setup lang="ts">
import Container from '@/panel/script/Container.vue';
import Iframe from '@/panel/script/Iframe.vue';
import Toolbar from '@/panel/script/Toolbar.vue';
import { useButtonDestinationElement } from '@/panel/script/use_button_destination_element';
import { useCheckEnablementPopup } from '@/panel/script/use_check_enablement_popup';
import { useResolveIdConflict } from '@/panel/script/use_resolve_id_conflict';
import { useScriptIframeRuntimesStore } from '@/store/iframe_runtimes';
import { useCharacterScriptsStore, useGlobalScriptsStore, usePresetScriptsStore } from '@/store/scripts';
import { useCharacterSettingsStore, useGlobalSettingsStore, usePresetSettingsStore } from '@/store/settings';
import { useWorldbookScriptsStore } from '@/store/scripts_worldbook';
import { eventSource } from '@sillytavern/script';

const search_input = ref<RegExp | null>(null);
provide('search_input', search_input);
provide('during_sorting_item', ref(false));

const { name: preset_name } = storeToRefs(usePresetSettingsStore());
const { avatar: character_avatar, name: character_name } = storeToRefs(useCharacterSettingsStore());

const global_settings = useGlobalSettingsStore();
const global_scripts = useGlobalScriptsStore();
const preset_scripts = usePresetScriptsStore();
const character_scripts = useCharacterScriptsStore();

const scripts_worldbook = useWorldbookScriptsStore();
const { selected_name: worldbook_selected_name } = storeToRefs(scripts_worldbook);
function formatWorldbookOption(name: string, inactive: boolean): string {
  const count = scripts_worldbook.script_counts[name];
  if (count === undefined) {
    return `${name} (${t`未加载`})`;
  }
  return `${name} (${count.enabled}/${count.total})` + (inactive ? ` (${t`未启用`})` : '');
}
const worldbook_groups = computed(() => [
  { label: t`当前启用的全局世界书`, names: scripts_worldbook.categories.global, inactive: false },
  { label: t`角色卡世界书`, names: scripts_worldbook.categories.character, inactive: false },
  { label: t`聊天世界书`, names: scripts_worldbook.categories.chat, inactive: false },
  { label: t`user人设世界书`, names: scripts_worldbook.categories.persona, inactive: false },
  { label: t`未启用的世界书`, names: scripts_worldbook.categories.others, inactive: true },
]);

useResolveIdConflict(
  preset_name,
  character_avatar,
  global_scripts,
  preset_scripts,
  character_scripts,
  scripts_worldbook,
);
useCheckEnablementPopup(
  preset_name,
  character_avatar,
  global_settings,
  preset_scripts,
  character_scripts,
  scripts_worldbook,
);

const { runtimes, button_map } = toRefs(useScriptIframeRuntimesStore());
const { use_blob_url, use_cleanup_protector } = toRefs(useGlobalSettingsStore().settings.render);

const button_element = useButtonDestinationElement();
</script>
