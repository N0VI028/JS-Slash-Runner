import Popup from '@/panel/component/Popup.vue';
import { useCharacterScriptsStore, usePresetScriptsStore } from '@/store/scripts';
import { useGlobalSettingsStore } from '@/store/settings';
import { useWorldbookScriptsStore } from '@/store/scripts_worldbook';
import { preset_manager, version } from '@/util/tavern';
import { event_types, eventSource } from '@sillytavern/script';
import { v1CharData } from '@sillytavern/scripts/char-data';
import { compare } from 'compare-versions';

export function useCheckEnablementPopup(
  preset_name: Readonly<Ref<string>>,
  character_avatar: Readonly<Ref<string | undefined>>,
  global_settings: ReturnType<typeof useGlobalSettingsStore>,
  preset_scripts: ReturnType<typeof usePresetScriptsStore>,
  character_scripts: ReturnType<typeof useCharacterScriptsStore>,
  scripts_worldbook: ReturnType<typeof useWorldbookScriptsStore>,
) {
  // TODO: Don't Repeat
  eventSource.once(event_types.SETTINGS_UPDATED, () => {
    const existing_presets = new Set(preset_manager.getAllPresets());
    _.remove(global_settings.settings.script.popuped.presets, preset => !existing_presets.has(preset));
    _.remove(global_settings.settings.script.enabled.presets, preset => !existing_presets.has(preset));
    watch(
      preset_name,
      new_name => {
        if (!new_name || preset_scripts.script_trees.length === 0 || preset_scripts.enabled) {
          return;
        }

        if (!global_settings.settings.script.popuped.presets.includes(new_name)) {
          global_settings.settings.script.popuped.presets.push(new_name);
          useModal({
            component: Popup,
            attrs: {
              buttons: [
                {
                  name: t`确认`,
                  shouldEmphasize: true,
                  onClick: close => {
                    preset_scripts.enabled = true;
                    close();
                  },
                },
                { name: t`取消` },
              ],
            },
            slots: {
              default: t`<div><h4>预设 '${new_name}' 中包含酒馆助手可用的嵌入式脚本</h4><h4>是否现在就启用它们?</h4><small>您可以选择否, 稍后在“酒馆助手-脚本库-预设脚本”中手动启用它们</small></div>`,
            },
          }).open();
        }
      },
      { immediate: true, flush: 'post' },
    );
  });
  if (compare(version, '1.13.5', '>=')) {
    eventSource.on(event_types.PRESET_RENAMED_BEFORE, ({ oldName, newName }: { oldName: string; newName: string }) => {
      if (global_settings.settings.script.popuped.presets.includes(oldName)) {
        _.pull(global_settings.settings.script.popuped.presets, oldName);
        global_settings.settings.script.popuped.presets.push(newName);
      }
      if (global_settings.settings.script.enabled.presets.includes(oldName)) {
        _.pull(global_settings.settings.script.enabled.presets, oldName);
        global_settings.settings.script.enabled.presets.push(newName);
      }
    });
    eventSource.on(event_types.PRESET_DELETED, ({ name }: { name: string }) => {
      _.pull(global_settings.settings.script.popuped.presets, name);
      _.pull(global_settings.settings.script.enabled.presets, name);
    });
  } else {
    eventSource.on(
      event_types.OAI_PRESET_CHANGED_AFTER,
      _.throttle(
        () => {
          const names = new Set(preset_manager.getAllPresets());
          _.remove(global_settings.settings.script.popuped.presets, item => !names.has(item));
          _.remove(global_settings.settings.script.enabled.presets, item => !names.has(item));
        },
        1000,
        { trailing: false },
      ),
    );
  }

  eventSource.once('chatLoaded', () => {
    watch(
      character_avatar,
      new_avatar => {
        if (!new_avatar || character_scripts.script_trees.length === 0 || character_scripts.enabled) {
          return;
        }

        if (!global_settings.settings.script.popuped.characters.includes(new_avatar)) {
          global_settings.settings.script.popuped.characters.push(new_avatar);
          useModal({
            component: Popup,
            attrs: {
              buttons: [
                {
                  name: t`确认`,
                  shouldEmphasize: true,
                  onClick: close => {
                    character_scripts.enabled = true;
                    close();
                  },
                },
                { name: t`取消` },
              ],
            },
            slots: {
              default: t`<div><h4>角色卡 '${new_avatar}' 中包含酒馆助手可用的嵌入式脚本</h4><h4>是否现在就启用它们?</h4><small>您可以选择否, 稍后在“酒馆助手-脚本库-角色脚本”中手动启用它们</small></div>`,
            },
          }).open();
        }
      },
      { immediate: true, flush: 'post' },
    );
  });
  eventSource.on(event_types.CHARACTER_RENAMED, (old_avatar: string, new_avatar: string) => {
    if (global_settings.settings.script.popuped.characters.includes(old_avatar)) {
      _.pull(global_settings.settings.script.popuped.characters, old_avatar);
      global_settings.settings.script.popuped.characters.push(new_avatar);
    }
    if (global_settings.settings.script.enabled.characters.includes(old_avatar)) {
      _.pull(global_settings.settings.script.enabled.characters, old_avatar);
      global_settings.settings.script.enabled.characters.push(new_avatar);
    }
  });
  eventSource.on(event_types.CHARACTER_DELETED, ({ character }: { character: v1CharData }) => {
    _.pull(global_settings.settings.script.popuped.characters, character.avatar);
    _.pull(global_settings.settings.script.enabled.characters, character.avatar);
  });

  /** 世界书第一次被启用 (全局/角色卡/聊天/persona) 时, 若其中绑定了尚未启用的脚本, 询问是否启用 */
  const pending_worldbooks = computed(() =>
    _(scripts_worldbook.active_names)
      .map(name => ({ name, binding: scripts_worldbook.bindings[name] }))
      .filter(
        (item): item is { name: string; binding: NonNullable<typeof item.binding> } =>
          item.binding !== undefined &&
          item.binding.scripts.length > 0 &&
          !global_settings.settings.script.enabled.worldbooks.includes(item.name) &&
          !global_settings.settings.script.popuped.worldbooks.includes(item.name),
      )
      .value(),
  );
  watch(
    pending_worldbooks,
    items => {
      items.forEach(({ name }) => {
        global_settings.settings.script.popuped.worldbooks.push(name);
        useModal({
          component: Popup,
          attrs: {
            buttons: [
              {
                name: t`确认`,
                shouldEmphasize: true,
                onClick: close => {
                  if (!global_settings.settings.script.enabled.worldbooks.includes(name)) {
                    global_settings.settings.script.enabled.worldbooks.push(name);
                  }
                  close();
                },
              },
              { name: t`取消` },
            ],
          },
          slots: {
            default: t`<div><h4>世界书 '${name}' 中包含酒馆助手可用的嵌入式脚本</h4><h4>是否现在就启用它们?</h4><small>您可以选择否, 稍后在“酒馆助手-脚本库-世界书脚本”中选择该世界书手动启用它们</small></div>`,
          },
        }).open();
      });
    },
    { immediate: true, flush: 'post' },
  );
}
