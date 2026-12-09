import { collectExportSummaryItems, showExportSummaryToast } from '@/panel/script/export_by';
import { useGlobalSettingsStore } from '@/store/settings/global';
import { flattenScriptTree, ScriptTree } from '@/type/scripts';
import { PresetSettings, setting_field } from '@/type/settings';
import { preset_manager, version } from '@/util/tavern';
import { event_types, eventSource, saveSettingsDebounced } from '@sillytavern/script';
import { oai_settings } from '@sillytavern/scripts/openai';
import { compare } from 'compare-versions';

function getSettings(id: string): PresetSettings {
  const settings = _.get(preset_manager.getPresetList().presets[Number(id)], `extensions.${setting_field}`, {});
  const parsed = PresetSettings.safeParse(settings);
  if (!parsed.success) {
    toastr.warning(parsed.error.message, t`[酒馆助手]读取预设数据失败, 将使用空数据`);
    return PresetSettings.parse({});
  }
  return PresetSettings.parse(parsed.data);
}

function saveSettingsToMemoryDebounced(id: string, name: string, settings: PresetSettings) {
  if (id === String(preset_manager.getSelectedPreset()) && name === String(preset_manager.getSelectedPresetName())) {
    _.set(oai_settings, `extensions.${setting_field}`, settings);
    saveSettingsDebounced();
  }
}

async function saveSettingsToFile(_id: string, name: string, settings: PresetSettings) {
  const preset_list = preset_manager.getPresetList();
  const index = _.get(preset_list.preset_names, name, -1);
  if (index === -1) {
    return;
  }

  const preset = preset_list.presets[index];
  _.set(preset, `extensions.${setting_field}`, settings);
  await preset_manager.savePreset(name, preset, { skipUpdate: true });
}
const saveSettingsToFileDebounced = _.debounce(saveSettingsToFile, 1000);

function addMigratedPresetName(list: string[], old_name: string, new_name: string): boolean {
  if (!list.includes(old_name)) {
    return false;
  }
  if (!list.includes(new_name)) {
    list.push(new_name);
  }
  return true;
}

export const usePresetSettingsStore = defineStore('preset_settings', () => {
  const global_store = useGlobalSettingsStore();
  const id = ref<string>(String(preset_manager.getSelectedPreset()));
  const name = ref<string>(String(preset_manager.getSelectedPresetName()));
  const settings = ref<PresetSettings>(getSettings(id.value));

  const { ignoreUpdates, ignorePrevAsyncUpdates } = watchIgnorable(
    settings,
    new_settings => {
      saveSettingsToMemoryDebounced(id.value, name.value, klona(new_settings));
      saveSettingsToFileDebounced(id.value, name.value, klona(new_settings));
    },
    { deep: true },
  );

  function refreshPreset(
    new_id = String(preset_manager.getSelectedPreset()),
    new_name = String(preset_manager.getSelectedPresetName()),
  ) {
    ignorePrevAsyncUpdates();
    ignoreUpdates(() => {
      id.value = new_id;
      name.value = new_name;
      settings.value = getSettings(new_id);
    });
  }

  // 一次性跳过标记: SillyTavern 1.13.5+ 改名时会先创建空壳预设触发 OAI_PRESET_CHANGED_AFTER, 再写回 extensions 并触发 PRESET_RENAMED
  let renaming_to: string | null = null;

  eventSource.makeFirst(event_types.OAI_PRESET_CHANGED_AFTER, () => {
    const new_id = String(preset_manager.getSelectedPreset());
    const new_name = String(preset_manager.getSelectedPresetName());
    if (renaming_to !== null) {
      const should_skip = new_name === renaming_to;
      renaming_to = null;
      if (should_skip) {
        return;
      }
    }
    if (id.value !== new_id || name.value !== new_name) {
      refreshPreset(new_id, new_name);
    }
  });

  if (compare(version, '1.13.5', '>=')) {
    eventSource.on(
      event_types.PRESET_RENAMED_BEFORE,
      async ({ apiId, oldName, newName }: { apiId: string; oldName: string; newName: string }) => {
        if (apiId !== 'openai') {
          return;
        }
        if (oldName === name.value) {
          renaming_to = newName;
          await saveSettingsToFileDebounced.flush();
        }
      },
    );

    eventSource.on(
      event_types.PRESET_RENAMED,
      ({ apiId, oldName, newName }: { apiId: string; oldName: string; newName: string }) => {
        if (apiId !== 'openai') {
          return;
        }
        renaming_to = null;
        // 先加入新名再刷新预设并移除旧名, 确保同步与异步监听器在改名全程都不会短暂看到未启用态
        const popuped_presets = global_store.settings.script.popuped.presets;
        const enabled_presets = global_store.settings.script.enabled.presets;
        const had_popuped = addMigratedPresetName(popuped_presets, oldName, newName);
        const had_enabled = addMigratedPresetName(enabled_presets, oldName, newName);
        refreshPreset();
        if (had_popuped) {
          _.pull(popuped_presets, oldName);
        }
        if (had_enabled) {
          _.pull(enabled_presets, oldName);
        }
      },
    );

    eventSource.on(event_types.PRESET_DELETED, ({ apiId, name: deleted_name }: { apiId: string; name: string }) => {
      if (apiId !== 'openai') {
        return;
      }
      _.pull(global_store.settings.script.popuped.presets, deleted_name);
      _.pull(global_store.settings.script.enabled.presets, deleted_name);
    });
  }

  // 导出预设前清理预设脚本变量
  eventSource.on(event_types.OAI_PRESET_EXPORT_READY, (preset: any) => {
    const script_trees = _.get(preset, `extensions.${setting_field}.scripts`, []) as ScriptTree[];
    const original_script_trees = klona(script_trees);
    script_trees.flatMap(flattenScriptTree).forEach(script => {
      if (!script.export_with.data) {
        script.data = {};
      }
      if (!script.export_with.button) {
        script.button.buttons = [];
      }
    });
    showExportSummaryToast(t`预设`, collectExportSummaryItems(original_script_trees, script_trees));
  });

  // 监听 id 不能正确反映导入新预设时的情况, 在外应该监听 name
  return { id: readonly(id), name: readonly(name), settings };
});
