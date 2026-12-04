import { ScriptTree } from '@/type/scripts';
import { setting_field } from '@/type/settings';

/** 世界书条目 uid 上限; 酒馆助手绑定数据条目固定使用该值作为 order */
export const MAX_UID = 1_000_000 as const;
/** 酒馆助手绑定数据条目的 uid, 在普通条目 uid 范围之外 */
export const BINDING_UID = MAX_UID + 1;

/** 酒馆助手绑定数据条目的名称 (comment) */
export const BINDING_ENTRY_NAME = '酒馆助手绑定数据（勿删）';

/** 酒馆助手绑定数据条目的内容 */
export const BINDING_ENTRY_CONTENT = [
  '这里故意没有填写内容, 不用管它. 这个条目保存着酒馆助手绑定在这本世界书上的数据, 请不要删除这个条目.',
  'This entry is intentionally left empty, just ignore it. It stores the Tavern Helper data bound to this worldbook, please do not delete it.',
].join('\n');

export const WorldbookBinding = z
  .object({
    scripts: z.array(ScriptTree).default([]).catch([]),
  })
  .prefault({});
export type WorldbookBinding = z.infer<typeof WorldbookBinding>;

type RawEntry = Record<string, any>;
type RawWorldbook = { entries: Record<string | number, RawEntry> };

// 判断原始条目 (酒馆内部格式, 或 WorldbookEntry 格式) 是否为酒馆助手绑定数据条目
export function isBindingEntry(entry: RawEntry | undefined | null): boolean {
  if (!entry) {
    return false;
  }
  return _.has(entry, ['extra', setting_field]);
}

/**
 * 合并多个绑定数据 (条目可能被用户复制/移动而产生多个):
 * - 脚本按顺序拼接, 按 id 去重 (保留先出现的)
 */
export function mergeBindings(entries: RawEntry[]): WorldbookBinding | undefined {
  const binding_entries = _.sortBy(entries.filter(isBindingEntry), entry => (entry.uid === BINDING_UID ? 0 : 1));
  if (binding_entries.length === 0) {
    return undefined;
  }

  const parsed = binding_entries.map(entry => {
    const result = WorldbookBinding.safeParse(_.get(entry, ['extra', setting_field], {}));
    return result.success ? result.data : WorldbookBinding.parse({});
  });

  const seen = new Set<string>();
  const scripts = parsed
    .flatMap(binding => binding.scripts)
    .filter(tree => {
      if (seen.has(tree.id)) {
        return false;
      }
      seen.add(tree.id);
      return true;
    });

  return { scripts };
}

// 从酒馆原始世界书数据中读取 (并合并) 绑定数据
export function readBinding(data: RawWorldbook | null | undefined): WorldbookBinding | undefined {
  if (!data?.entries) {
    return undefined;
  }
  return mergeBindings(Object.values(data.entries));
}

// 生成酒馆原始格式的绑定数据条目; 它处于禁用状态、激活策略为向量化、触发概率为 0, 永远不会被激活
export function makeRawBindingEntry(binding: WorldbookBinding, display_index: number): RawEntry {
  return {
    uid: BINDING_UID,
    key: [],
    keysecondary: [],
    comment: BINDING_ENTRY_NAME,
    content: BINDING_ENTRY_CONTENT,
    constant: false,
    vectorized: true,
    selective: true,
    selectiveLogic: 0,
    addMemo: true,
    order: MAX_UID,
    position: 0,
    disable: true,
    excludeRecursion: true,
    preventRecursion: true,
    delayUntilRecursion: false,
    probability: 0,
    useProbability: true,
    depth: 4,
    group: '',
    groupOverride: false,
    groupWeight: 100,
    scanDepth: null,
    caseSensitive: null,
    matchWholeWords: null,
    useGroupScoring: null,
    automationId: '',
    role: 0,
    sticky: null,
    cooldown: null,
    delay: null,
    displayIndex: display_index,
    extra: { [setting_field]: klona(binding) },
  };
}

// 获取世界书中的所有绑定数据条目 (原始对象引用)
export function getBindingEntries(data: RawWorldbook | null | undefined): RawEntry[] {
  return data?.entries ? Object.values(data.entries).filter(isBindingEntry) : [];
}

// 原地改写酒馆原始世界书数据: 移除所有绑定数据条目, 若 binding 含有脚本则在最末尾追加唯一一个绑定数据条目.
export function writeBinding(data: RawWorldbook, binding: WorldbookBinding | undefined): void {
  for (const [key, entry] of Object.entries(data.entries)) {
    if (isBindingEntry(entry)) {
      delete data.entries[key];
    }
  }

  if (binding && binding.scripts.length > 0) {
    const max_display_index = _.max(Object.values(data.entries).map(entry => Number(entry.displayIndex) || 0)) ?? -1;
    data.entries[BINDING_UID] = makeRawBindingEntry(binding, max_display_index + 1);
  }
}

/**
 * 规范化酒馆原始世界书数据: 合并所有绑定数据条目为一个, 并放在最末尾 (uid 为 BINDING_UID, order 为 MAX_UID).
 * 用于 worldbook.ts / lorebook_entry.ts 写入前.
 */
export function normalizeBinding(data: RawWorldbook): void {
  writeBinding(data, readBinding(data));
}
