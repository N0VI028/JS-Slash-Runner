import { collectExportSummaryItems, showExportSummaryToast } from '@/panel/script/export_by';
import { useGlobalSettingsStore } from '@/store/settings/global';
import { flattenScriptTree, isScript, Script, ScriptTree } from '@/type/scripts';
import { setting_field } from '@/type/settings';
import { reloadEditorDebounced } from '@/util/compatibility';
import { getBindingEntries, readBinding, WorldbookBinding, writeBinding } from '@/util/worldbook_binding';
import { characters, chat_metadata, event_types, eventSource, this_chid } from '@sillytavern/script';
import { power_user } from '@sillytavern/scripts/power-user';
import { download } from '@sillytavern/scripts/utils';
import {
  loadWorldInfo,
  METADATA_KEY,
  saveWorldInfo,
  selected_world_info,
  world_info,
  world_names,
} from '@sillytavern/scripts/world-info';

/** 按类别划分的世界书名称; 一本世界书只会出现在第一个匹配的类别中 */
type WorldbookCategories = {
  global: string[];
  character: string[];
  chat: string[];
  persona: string[];
  others: string[];
};

/** 决定世界书分类的原始输入; 只引用酒馆中的现有数据, 不做复制 */
type CategoryInputs = {
  names: readonly string[];
  global: readonly string[];
  character_primary: string | undefined;
  character_extra: readonly string[] | undefined;
  chat: string | undefined;
  persona: string | undefined;
};

function readCategoryInputs(): CategoryInputs {
  const character = characters?.[this_chid as unknown as number];
  let character_extra: string[] | undefined;
  if (character) {
    const filename = String(character.avatar ?? '').replace(/\.[^/.]+$/, '');
    const extra = (world_info as { charLore?: { name: string; extraBooks: string[] }[] }).charLore?.find(
      entry => entry.name === filename,
    )?.extraBooks;
    character_extra = Array.isArray(extra) ? extra : undefined;
  }
  return {
    names: world_names ?? [],
    global: selected_world_info ?? [],
    character_primary: character ? _.get(character, 'data.extensions.world') : undefined,
    character_extra,
    chat: _.get(chat_metadata, METADATA_KEY) as string | undefined,
    persona: _.get(power_user, 'persona_description_lorebook') as string | undefined,
  };
}

// 逐个元素比较数组, 相较 _.isEqual 不分配新对象
function isSameArray(lhs: readonly unknown[] | undefined, rhs: readonly unknown[] | undefined): boolean {
  if (lhs === rhs) {
    return true;
  }
  if (lhs === undefined || rhs === undefined || lhs.length !== rhs.length) {
    return false;
  }
  for (let i = 0; i < lhs.length; ++i) {
    if (lhs[i] !== rhs[i]) {
      return false;
    }
  }
  return true;
}

function isSameCategoryInputs(lhs: CategoryInputs, rhs: CategoryInputs): boolean {
  return (
    lhs.character_primary === rhs.character_primary &&
    lhs.chat === rhs.chat &&
    lhs.persona === rhs.persona &&
    isSameArray(lhs.global, rhs.global) &&
    isSameArray(lhs.character_extra, rhs.character_extra) &&
    isSameArray(lhs.names, rhs.names)
  );
}

// 复制一份输入作为快照, 以免酒馆原地修改数组后无法察觉
function snapshotCategoryInputs(inputs: CategoryInputs): CategoryInputs {
  return {
    ...inputs,
    names: [...inputs.names],
    global: [...inputs.global],
    character_extra: inputs.character_extra ? [...inputs.character_extra] : undefined,
  };
}

function collectCategories(inputs: CategoryInputs = readCategoryInputs()): WorldbookCategories {
  const all_names = new Set<string>(inputs.names);
  const used = new Set<string>();
  const take = (names: readonly (string | null | undefined)[]) => {
    const result = _(names)
      .filter((name): name is string => typeof name === 'string' && name !== '' && all_names.has(name))
      .uniq()
      .filter(name => !used.has(name))
      .sort()
      .value();
    result.forEach(name => used.add(name));
    return result;
  };

  const global = take(inputs.global);
  const character = take([inputs.character_primary, ...(inputs.character_extra ?? [])]);
  const chat = take([inputs.chat]);
  const persona = take([inputs.persona]);
  const others = take(inputs.names);

  return { global, character, chat, persona, others };
}

function flattenEnabledScripts(script_trees: ScriptTree[]): Script[] {
  return _(script_trees)
    .filter(item => item.enabled)
    .flatMap(item => (isScript(item) ? item : item.scripts.filter(script => script.enabled)))
    .value();
}

function countScripts(script_trees: ScriptTree[] | undefined): number {
  return _.sumBy(script_trees ?? [], item => (isScript(item) ? 1 : item.scripts.length));
}

export const useWorldbookScriptsStore = defineStore('scripts_worldbook', () => {
  const global_settings = useGlobalSettingsStore();

  /** 脚本界面当前选中的世界书, 默认不选中 */
  const selected_name = ref<string | undefined>(undefined);

  /** 已读取的世界书名称 -> 绑定数据; 值为 undefined 表示已读取但没有绑定数据, 没有键表示尚未读取 */
  const bindings = ref<Record<string, WorldbookBinding | undefined>>({});
  const isLoaded = (name: string) => _.has(bindings.value, name);

  /** 世界书名称 -> 最后一次读取/保存时世界书中的绑定数据条目 */
  const synced_entries: Record<string, Record<string, any>[]> = {};
  const getSyncedBinding = (name: string): WorldbookBinding | undefined | null => {
    const entries = synced_entries[name] ?? [];
    if (entries.length > 1) {
      return null;
    }
    return _.get(entries[0], ['extra', setting_field]);
  };
  const toStored = (binding: WorldbookBinding | undefined) =>
    // 没有脚本的绑定数据不会写入世界书
    binding !== undefined && binding.scripts.length > 0 ? binding : undefined;
  const isModified = (name: string) => !_.isEqual(toStored(toRaw(bindings.value[name])), getSyncedBinding(name));

  /** 有尚未保存到文件的修改的世界书 */
  const dirty_names = new Set<string>();
  const markDirty = (name: string) => {
    if (isLoaded(name) && isModified(name)) {
      dirty_names.add(name);
      saveDebounced();
    }
  };
  // 与预设脚本一致, 防抖保存到文件; 值没有真正改变时不保存
  const saveDebounced = _.debounce(async () => {
    const names = [...dirty_names];
    dirty_names.clear();
    for (const name of names) {
      // 世界书可能已被删除或重命名, 此时不应以旧名称重新创建它
      if (!isLoaded(name) || !world_names.includes(name) || !isModified(name)) {
        continue;
      }
      try {
        // 酒馆读取世界书缓存时会复制, 因此这里得到的是可以修改的最新副本
        const data = await loadWorldInfo(name);
        if (!data) {
          continue;
        }
        writeBinding(data as Parameters<typeof writeBinding>[0], klona(toRaw(bindings.value[name])));
        synced_entries[name] = getBindingEntries(data as Parameters<typeof getBindingEntries>[0]);
        await saveWorldInfo(name, data, true);
        reloadEditorDebounced(name);
      } catch (error) {
        console.error(`[酒馆助手] 保存世界书 '${name}' 的绑定数据失败`, error);
      }
    }
  }, 1000);

  const unloadBook = (name: string) => {
    dirty_names.delete(name);
    delete synced_entries[name];
    delete bindings.value[name];
  };

  // 从世界书数据刷新绑定数据; 绑定数据条目没有变化或有尚未保存的修改时跳过
  const refreshFromData = (name: string, data: any) => {
    if (!data) {
      return;
    }
    const entries = getBindingEntries(data);
    if (isLoaded(name) && (dirty_names.has(name) || isSameArray(entries, synced_entries[name]))) {
      return;
    }
    synced_entries[name] = entries;
    bindings.value[name] = readBinding(data);
    promoteDraft();
  };
  const loadBook = async (name: string) => {
    if (isLoaded(name)) {
      return;
    }
    try {
      refreshFromData(name, await loadWorldInfo(name));
    } catch (error) {
      console.warn(`[酒馆助手] 读取世界书 '${name}' 的绑定数据失败`, error);
    }
  };

  /** 未绑定脚本的世界书在选中后使用的草稿, 只有添加了脚本后才会成为真正的绑定数据 */
  const draft = ref<WorldbookBinding>(WorldbookBinding.parse({}));
  watch(selected_name, name => {
    draft.value = WorldbookBinding.parse({});
    if (name !== undefined) {
      loadBook(name);
    }
  });
  // 草稿中有脚本且选中的世界书已读取完毕时, 将草稿转为真正的绑定数据
  function promoteDraft() {
    const name = selected_name.value;
    if (
      draft.value.scripts.length === 0 ||
      name === undefined ||
      !isLoaded(name) ||
      bindings.value[name] !== undefined
    ) {
      return;
    }
    // 用户亲自添加的脚本, 默认启用
    if (!global_settings.settings.script.enabled.worldbooks.includes(name)) {
      global_settings.settings.script.enabled.worldbooks.push(name);
    }
    bindings.value[name] = draft.value;
    draft.value = WorldbookBinding.parse({});
  }
  watch(() => draft.value.scripts.length, promoteDraft);

  const current = computed<WorldbookBinding | undefined>(() =>
    selected_name.value === undefined ? undefined : (bindings.value[selected_name.value] ?? draft.value),
  );
  const enabled = computed<boolean>({
    get: () =>
      selected_name.value !== undefined &&
      global_settings.settings.script.enabled.worldbooks.includes(selected_name.value),
    set: value => {
      const name = selected_name.value;
      if (name === undefined) {
        return;
      }
      _.pull(global_settings.settings.script.enabled.worldbooks, name);
      if (value) {
        global_settings.settings.script.enabled.worldbooks.push(name);
      }
    },
  });
  const script_trees = computed<ScriptTree[]>({
    get: () => current.value?.scripts ?? [],
    set: value => {
      if (current.value !== undefined) {
        current.value.scripts = value;
      }
    },
  });

  /** 世界书列表与启用情况; 部分改变没有对应事件, 因此同时使用事件和轮询 */
  let last_inputs = snapshotCategoryInputs(readCategoryInputs());
  const categories = ref<WorldbookCategories>(collectCategories(last_inputs));
  const recompute = async () => {
    const inputs = readCategoryInputs();
    if (isSameCategoryInputs(inputs, last_inputs)) {
      return;
    }
    const old_names = last_inputs.names;
    last_inputs = snapshotCategoryInputs(inputs);
    const new_categories = collectCategories(last_inputs);
    if (!_.isEqual(new_categories, categories.value)) {
      categories.value = new_categories;
    }

    // 被删除或重命名的世界书: 不再保留其数据; 重命名后的世界书视为新的世界书, 启用和询问记录都不继承
    _.difference(old_names, last_inputs.names).forEach(name => {
      if (selected_name.value === name) {
        selected_name.value = undefined;
      }
      unloadBook(name);
    });
  };
  const recomputeDebounced = _.debounce(recompute, 100);
  [
    event_types.WORLDINFO_SETTINGS_UPDATED,
    event_types.CHAT_CHANGED,
    event_types.SETTINGS_UPDATED,
    event_types.PERSONA_UPDATED,
    event_types.CHARACTER_EDITED,
  ].forEach(event => eventSource.on(event, recomputeDebounced));
  eventSource.on(event_types.WORLDINFO_UPDATED, (name: string, data: any) => {
    refreshFromData(name, data);
    recomputeDebounced();
  });
  setInterval(recompute, 5000);

  const active_names = computed(() => [
    ...categories.value.global,
    ...categories.value.character,
    ...categories.value.chat,
    ...categories.value.persona,
  ]);

  // 进入酒馆时清理一次已经不存在的世界书的启用和询问记录
  const pruneSettings = () => {
    const { enabled: enabled_list, popuped: popuped_list } = global_settings.settings.script;
    _.remove(enabled_list.worldbooks, name => !world_names.includes(name));
    _.remove(popuped_list.worldbooks, name => !world_names.includes(name));
  };
  if (global_settings.app_ready) {
    pruneSettings();
  } else {
    const stop = watch(
      () => global_settings.app_ready,
      ready => {
        if (ready) {
          stop();
          pruneSettings();
        }
      },
    );
  }

  // 只读取正在使用的世界书 (以运行其脚本); 其他世界书只在被选中或被修改时才读取
  watch(
    [() => global_settings.app_ready, active_names],
    async ([ready, names]) => {
      if (!ready) {
        return;
      }
      await recompute();
      for (const name of names) {
        await loadBook(name);
      }
    },
    { immediate: true },
  );

  /** 世界书名称 -> 该世界书中真正在运行的脚本 (正在使用、已启用, 且不与其他世界书中的脚本重复) */
  const running_scripts = computed(() => {
    const seen = new Set<string>();
    const result: Record<string, Script[]> = {};
    active_names.value.forEach(name => {
      const binding = bindings.value[name];
      if (!binding || !global_settings.settings.script.enabled.worldbooks.includes(name)) {
        return;
      }
      const scripts = flattenEnabledScripts(binding.scripts).filter(
        script => !seen.has(script.id) && seen.add(script.id),
      );
      if (scripts.length > 0) {
        result[name] = scripts;
      }
    });
    return result;
  });
  const enabled_scripts_with_source = computed(() =>
    _.flatMap(running_scripts.value, (scripts, name) =>
      scripts.map(script => ({ source: `worldbook:${name}`, script })),
    ),
  );

  /**
   * 监听绑定数据, 有修改时保存 (包括脚本运行时修改的按钮、数据):
   * - 下拉框中选中的世界书: 监听整个绑定数据, 因为用户可能编辑其中任何内容
   * - 其他世界书: 只监听其中已开启的脚本, 因为只有它们会在运行时修改自己;
   *   不依赖 running_scripts, 以免一本世界书变化时连带触发其他世界书的监听
   * 每本世界书单独监听, 以便修改时只遍历该世界书的数据; 切换选中、从文件刷新等引起的触发会因值没有改变而在 markDirty 中被跳过
   */
  const watchers = new Map<string, () => void>();
  const watched_names = computed(() =>
    _.uniq([...(selected_name.value === undefined ? [] : [selected_name.value]), ..._.keys(running_scripts.value)]),
  );
  watch(
    watched_names,
    names => {
      watchers.forEach((stop, name) => {
        if (!names.includes(name)) {
          stop();
          watchers.delete(name);
        }
      });
      names
        .filter(name => !watchers.has(name))
        .forEach(name => {
          watchers.set(
            name,
            watch(
              () =>
                name === selected_name.value
                  ? bindings.value[name]
                  : flattenEnabledScripts(bindings.value[name]?.scripts ?? []),
              () => markDirty(name),
              { deep: true },
            ),
          );
        });
    },
    { immediate: true },
  );

  /**
   * 导出世界书时按脚本的导出设置清理脚本变量和按钮.
   * 酒馆的导出按钮直接下载其闭包中的世界书数据且每次显示世界书时都会 `.off('click')` 重新绑定,
   * 因此在捕获阶段拦截点击, 自行生成导出数据
   */
  document.addEventListener(
    'click',
    event => {
      if (!(event.target instanceof Element) || event.target.closest('#world_popup_export') === null) {
        return;
      }
      const name = world_names[Number($('#world_editor_select').val())];
      if (!name) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();

      (async () => {
        const data = (await loadWorldInfo(name)) as Parameters<typeof writeBinding>[0] | null;
        if (!data) {
          return;
        }
        // 优先使用内存中的绑定数据, 它可能包含尚未保存到文件的修改
        const binding = klona(isLoaded(name) ? toRaw(bindings.value[name]) : readBinding(data));
        const original_scripts = klona(binding?.scripts ?? []);
        if (binding) {
          binding.scripts.flatMap(flattenScriptTree).forEach(script => {
            if (!script.export_with.data) {
              script.data = {};
            }
            if (!script.export_with.button) {
              script.button.buttons = [];
            }
          });
        }
        if (binding !== undefined || getBindingEntries(data).length > 0) {
          writeBinding(data, binding);
        }
        // 导入角色卡世界书时留下的原始数据, 导出时无用
        _.unset(data, 'originalData');
        download(JSON.stringify(data), `${name}.json`, 'application/json');
        showExportSummaryToast(t`世界书`, collectExportSummaryItems(original_scripts, binding?.scripts ?? []));
      })().catch(error => {
        console.error(`导出世界书 '${name}' 失败`, error);
        toastr.error(String(error), t`导出世界书失败`);
      });
    },
    true,
  );

  /** 已读取的世界书的脚本数量; 未读取的世界书不在其中 */
  const script_counts = computed(() =>
    _.mapValues(bindings.value, (binding, name) => ({
      enabled: global_settings.settings.script.enabled.worldbooks.includes(name)
        ? flattenEnabledScripts(binding?.scripts ?? []).length
        : 0,
      total: countScripts(binding?.scripts),
    })),
  );

  return {
    selected_name,
    active_names,
    bindings,
    categories,
    script_counts,
    enabled,
    script_trees,
    enabled_scripts_with_source,
  };
});
