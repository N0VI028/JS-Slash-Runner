declare namespace Mvu {
  type MvuData = {
    /** 已被 mvu 初始化 initvar 条目的世界书列表 */
    initialized_lorebooks: Record<string, any[]>;

    /** 实际的变量数据 */
    stat_data: Record<string, any>;

    [key: string]: any;
  };

  type CommandInfo = SetCommandInfo | InsertCommandInfo | DeleteCommandInfo | AddCommandInfo | MoveCommandInfo;
  type SetCommandInfo = {
    type: 'set';
    full_match: string;
    args:
      | [path: string, new_value_literal: string]
      | [path: string, expected_old_value_literal: string, new_value_literal: string];
    reason: string;
  };
  type InsertCommandInfo = {
    type: 'insert';
    full_match: string;
    args:
      | [path: string, value_literal: string] // 在尾部追加值
      | [path: string, index_or_key_literal: string, value_literal: string]; // 在指定索引/键处插入值
    reason: string;
  };
  type DeleteCommandInfo = {
    type: 'delete';
    full_match: string;
    args: [path: string] | [path: string, index_or_key_or_value_literal: string];
    reason: string;
  };
  type AddCommandInfo = {
    type: 'add';
    full_match: string;
    args: [path: string, delta_or_toggle_literal: string];
    reason: string;
  };
  type MoveCommandInfo = {
    type: 'move';
    full_match: string;
    args: [from: string, to: string];
    reason: string;
  };

  type ExtraModelInvocationOptions = {
    /** 替换内置完整更新任务，保留对已有调用方的兼容。 */
    task?: string;
    /** 在选定任务末尾追加约束；未指定 task 时保留内置更新任务。 */
    task_suffix?: string;
    /** 替换发给额外模型的简短用户提示。 */
    user_input?: string;
    /** 接管应答格式提取后的文本校验，替代默认更新块解析；返回接受的文本，抛错使尝试失败。 */
    validate_result?: (result: string) => string | Promise<string>;
  };
  type UpdateContext = {
    variables: MvuData;
    message_id: number;
    swipe_id: number;
    message_content: string;
  };
}

/**
 * mvu 变量框架脚本提供的额外功能, 必须额外安装 mvu 变量框架脚本, 具体内容见于 https://github.com/MagicalAstrogy/MagVarUpdate/blob/master/src/export_globals.ts
 * **在使用它之前, 你应该先通过 `await waitGlobalInitialized('Mvu')` 来等待 Mvu 初始化完毕**
 * 你也可以在酒馆页面按 f12, 在控制台中输入 `window.Mvu` 来查看当前 Mvu 变量框架所提供的接口
 */
declare const Mvu: {
  events: {
    /** 新开聊天对变量初始化时触发的事件  */
    VARIABLE_INITIALIZED: 'mag_variable_initiailized';

    /** 某轮变量更新开始时触发的事件 */
    VARIABLE_UPDATE_STARTED: 'mag_variable_update_started';

    /**
     * 某轮变量更新过程中, 对文本成功解析了所有更新命令时触发的事件
     *
     * @example
     * // 修复 gemini 在中文间加入的 '-'', 如将 '角色.络-络' 修复为 '角色.神乐光'
     * eventOn(Mvu.events.COMMAND_PARSED, (_variables, commands) => {
     *   commands.forEach(command => {
     *     command.args[0] = command.args[0].replace(/-/g, '');
     *   });
     * });
     *
     * @example
     * // 修复繁体字, 如将 '神樂光' 修复为 '神乐光'
     * eventOn(Mvu.events.COMMAND_PARSED, (_variables, commands) => {
     *   commands.forEach(command => {
     *     command.args[0] = command.args[0].replaceAll('絡絡', '神乐光');
     *   });
     * });
     *
     * @example
     * // 添加新的更新命令
     * eventOn(Mvu.events.COMMAND_PARSED, (_variables, commands) => {
     *   commands.push({
     *     type: 'set',
     *     full_match: `_.set('神乐光.好感度', '5')`,
     *     args: ['神乐光.好感度', '5'],
     *     reason: '脚本强行更新',
     *   });
     * });
     */
    COMMAND_PARSED: 'mag_command_parsed';

    /**
     * 某轮变量更新结束时触发的事件
     *
     * @example
     * // 保持好感度不低于 0
     * eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => {
     *   if (_.get(variables, 'stat_data.角色.神乐光.好感度') < 0) {
     *     _.set(variables, 'stat_data.角色.神乐光.好感度', 0);
     *   }
     * })
     *
     * @example
     * // 保持好感度增幅不超过 3
     * eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, (variables, variables_before_update) => {
     *   const old_value = _.get(variables_before_update, 'stat_data.角色.神乐光.好感度');
     *   const new_value = _.get(variables, 'stat_data.角色.神乐光.好感度');
     *
     *   // 新的好感度必须在 旧好感度-3 和 旧好感度+3 之间
     *   _.set(variables, 'stat_data.角色.神乐光.好感度', _.clamp(new_value, old_value - 3, old_value + 3));
     * });
     */
    VARIABLE_UPDATE_ENDED: 'mag_variable_update_ended';

    /** 即将用更新后的变量更新楼层时触发的事件  */
    BEFORE_MESSAGE_UPDATE: 'mag_before_message_update';
  };

  /**
   * 获取变量表, 并将其视为包含 mvu 数据的 MvuData
   *
   * @param  可选选项
   *   - `type?:'message'|'chat'|'character'|'global'`: 对某一楼层的聊天变量 (`message`)、聊天变量表 (`'chat'`)、角色卡变量 (`'character'`) 或全局变量表 (`'global'`) 进行操作, 默认为 `'chat'`
   *   - `message_id?:number|'latest'`: 当 `type` 为 `'message'` 时, 该参数指定要获取的消息楼层号, 如果为负数则为深度索引, 例如 `-1` 表示获取最新的消息楼层; 默认为 `'latest'`
   *   - `script_id?:string`: 当 `type` 为 `'script'` 时, 该参数指定要获取的脚本 ID; 如果在脚本内调用, 则你可以用 `getScriptId()` 获取该脚本 ID
   *
   * @returns MvuData 数据表
   *
   * @example
   * // 获取最新消息楼层的 mvu 数据
   * const message_data = Mvu.getMvuData({ type: 'message', message_id: 'latest' });
   *
   * // 在消息楼层 iframe 内获取该 iframe 所在楼层的 mvu 数据
   * const message_data = Mvu.getMvuData({ type: 'message', message_id: getCurrentMessageId() });
   */
  getMvuData: (options: VariableOption) => Mvu.MvuData;

  /**
   * 完全替换变量表为包含 mvu 数据的 `mvu_data` (但如果没用 `parseMessages` 自行处理变量, 则更建议监听 mvu 事件来修改 mvu 数据!)
   *
   * @param variables 要用于替换的变量表
   * @param option 可选选项
   *   - `type?:'message'|'chat'|'character'|'global'`: 对某一楼层的聊天变量 (`message`)、聊天变量表 (`'chat'`)、角色卡变量 (`'character'`) 或全局变量表 (`'global'`) 进行操作, 默认为 `'chat'`
   *   - `message_id?:number|'latest'`: 当 `type` 为 `'message'` 时, 该参数指定要获取的消息楼层号, 如果为负数则为深度索引, 例如 `-1` 表示获取最新的消息楼层; 默认为 `'latest'`
   *   - `script_id?:string`: 当 `type` 为 `'script'` 时, 该参数指定要获取的脚本 ID; 如果在脚本内调用, 则你可以用 `getScriptId()` 获取该脚本 ID
   *
   * @example
   * // 修改神乐光好感度为 30
   * const mvu_data = Mvu.getMvuData({ type: 'message', message_id: 'latest' });
   * _.set(mvu_data, 'stat_data.角色.神乐光.好感度', 30);
   * await Mvu.replaceMvuData(mvu_data, { type: 'message', message_id: 'latest' });
   */
  replaceMvuData: (mvu_data: Mvu.MvuData, options: VariableOption) => Promise<void>;

  /**
   * 解析包含变量更新命令 (`_.set`) 的消息 `message`, 根据它更新 `old_data` 中的 mvu 变量数据
   *
   * @param message 包含 _.set() 命令的消息字符串
   * @param old_data 当前的 MvuData 数据
   *
   * @returns 如果有变量被更新则返回新的 MvuData, 否则返回 `undefined`
   *
   * @example
   * // 修改神乐光好感度为 30
   * const old_data = Mvu.getMvuData({ type: 'message', message_id: 'latest' });
   * const new_data = await Mvu.parseMessage("_.set('角色.神乐光.好感度', 30); // 强制修改", old_data);
   * await Mvu.replaceMvuData(new_data, { type: 'message', message_id: 'latest' });
   */
  parseMessage: (message: string, old_data: Mvu.MvuData) => Promise<Mvu.MvuData>;

  /**
   * 按照 MVU 设置中的额外模型解析配置 (模型来源、串行/并发策略、重试次数等) 调用额外模型, 并返回首个被接受的回复
   *
   * 同一时间只允许一次额外模型解析; 如果已有解析正在进行, 会直接返回 `null`
   *
   * @param options 可选选项
   *   - `task?:string`: 任务提示词; 默认使用内置的变量更新任务
   *   - `task_suffix?:string`: 在末尾追加约束任务的提示词, 如 `'本次只允许更新 `角色.神乐光` 下的变量。'`
   *   - `user_input?:string`: 替换发给额外模型的简短用户提示
   *   - `validate_result?:(result:string)=>string|Promise<string>`: 校验回复是否正确, 如果失败则按配置策略重试; 默认是校验 AI 返回的是不是变量更新块
   *
   * @returns 首个被接受的回复文本 (默认情况下为变量更新块); 已有解析正在进行、被手动取消或所有尝试均失败时返回 `null`
   *
   * @throws Pi 来源下预检失败、不可重试错误或尝试耗尽后的最后一次错误
   *
   * @example
   * // 使用内置更新任务让额外模型生成变量更新块, 并应用到最新楼层
   * const update_block = await Mvu.invokeExtraModelWithStrategy();
   * if (update_block !== null) {
   *     const old_data = Mvu.getMvuData({ type: 'message', message_id: 'latest' });
   *     const new_data = await Mvu.parseMessage(update_block, old_data);
   *     await Mvu.replaceMvuData(new_data, { type: 'message', message_id: 'latest' });
   * }
   *
   * @example
   * // 在内置更新任务后追加额外约束
   * const update_block = await Mvu.invokeExtraModelWithStrategy({
   *     task_suffix: '本次只允许更新 `角色.神乐光` 下的变量。',
   * });
   *
   * @example
   * // 自定义任务并自行校验回复; 例如, 利用 MVU 已经配置好的额外模型进行剧情总结
   * const summary = await Mvu.invokeExtraModelWithStrategy({
   *     task: '请用一句话总结最近一轮剧情, 并用 <summary></summary> 包裹。',
   *     user_input: '请开始总结。',
   *     validate_result: result => {
   *         const matched = result.match(/<summary>([\s\S]*?)<\/summary>/);
   *         if (!matched) {
   *             throw new Error('回复中缺少 <summary> 标签');
   *         }
   *         return matched[1].trim();
   *     },
   * });
   */
  invokeExtraModelWithStrategy: (options: Mvu.ExtraModelInvocationOptions) => Promise<string | null>;

  /**
   * 酒馆是否正在进行额外模型解析
   */
  isDuringExtraAnalysis: () => boolean;
};

interface ListenerType {
  [Mvu.events.VARIABLE_INITIALIZED]: (variables: Mvu.MvuData, swipe_id: number) => void;

  [Mvu.events.VARIABLE_UPDATE_STARTED]: (variables: Mvu.MvuData) => void;

  [Mvu.events.COMMAND_PARSED]: (variables: Mvu.MvuData, commands: Mvu.CommandInfo[], message_content: string) => void;

  [Mvu.events.VARIABLE_UPDATE_ENDED]: (variables: Mvu.MvuData, variables_before_update: Mvu.MvuData) => void;

  [Mvu.events.BEFORE_MESSAGE_UPDATE]: (context: Mvu.UpdateContext) => void;
}
