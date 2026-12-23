import { chat, event_types, eventSource, is_send_press } from '@sillytavern/script';
import { is_group_generating } from '@sillytavern/scripts/group-chats';

// TODO: extract out
type Runtime = { message_id: number; reload_memo: string; elements: HTMLElement[] };
export const REQUEST_RENDER_MESSAGE_EVENT = 'TH_REQUEST_RENDER_MESSAGE';

export function useMessageRecovery(enabled: Readonly<Ref<boolean>>, runtimes: Readonly<Ref<Runtime[]>>) {
  const chat_element = document.getElementById('chat');
  if (!chat_element) {
    return;
  }

  /**
   * 取消 swipe 生成等情况下, 酒馆可能直接替换楼层 DOM 而不发送任何渲染事件, 导致前端界面等变回代码块
   * 因此监听 `#chat` 直接子节点的替换: 同一 mesid 的楼层被移除又被添加时, 发送 `TH_REQUEST_RENDER_MESSAGE` 请求重新渲染该楼层.
   */
  const cancel_observer = new MutationObserver(records => {
    const getMessageId = (node: Node): number | undefined => {
      if (node.nodeType !== Node.ELEMENT_NODE) {
        return undefined;
      }
      const element = node as HTMLElement;
      if (!element.classList.contains('mes')) {
        return undefined;
      }
      const mesid = element.getAttribute('mesid');
      return mesid === null ? undefined : Number(mesid);
    };

    const collect = (key: 'removedNodes' | 'addedNodes') =>
      records.flatMap(record => Array.from(record[key], getMessageId)).filter(id => id !== undefined);
    _.intersection(collect('removedNodes'), collect('addedNodes')).forEach(message_id => {
      eventSource.emit(REQUEST_RENDER_MESSAGE_EVENT, message_id);
    });
  });
  watch(
    enabled,
    value => {
      cancel_observer.disconnect();
      if (value) {
        cancel_observer.observe(chat_element, { childList: true });
      }
    },
    { immediate: true },
  );

  /**
   * 外部插件用 updateMessageBlock 或直接 $('mes_text').html(...) 等会替换 .mes_text DOM 而不发送任何渲染事件, 导致前端界面等变回代码块
   * 因此监听已经有前端界面的楼层的 .mes_text 情况
   */
  const pending = new Map<HTMLElement, number>();
  let flush_timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    flush_timer = undefined;
    for (const [body, id] of pending) {
      const row = body.closest('#chat > .mes');
      if (!row || row.getAttribute('mesid') !== String(id)) {
        pending.delete(body);
        continue;
      }
      if (id === chat.length - 1 && (is_send_press || is_group_generating)) {
        continue;
      }
      pending.delete(body);
      const runtime = runtimes.value.find(item => item.message_id === id);
      if (!runtime || !runtime.elements.some(element => !element.isConnected)) {
        continue;
      }
      eventSource.emit(REQUEST_RENDER_MESSAGE_EVENT, row.getAttribute('mesid'));
    }
  };
  const scheduleFlush = () => {
    if (enabled.value && pending.size && flush_timer === undefined) {
      flush_timer = setTimeout(flush, 0);
    }
  };
  const replace_observer = new MutationObserver(records => {
    for (const record of records) {
      if (!record.removedNodes.length) {
        continue;
      }
      const body = record.target as HTMLElement;
      const row = body.closest('#chat > .mes');
      if (row) {
        pending.set(body, Number(row.getAttribute('mesid')));
      }
    }
    scheduleFlush();
  });
  watchEffect(() => {
    if (!enabled.value) {
      replace_observer.disconnect();
      clearTimeout(flush_timer);
      pending.clear();
      return;
    }
    replace_observer.disconnect();
    const bodies = new Set<HTMLElement>();
    for (const runtime of runtimes.value) {
      for (const element of runtime.elements) {
        const body = element.closest<HTMLElement>('.mes_text');
        if (body) {
          bodies.add(body);
        }
      }
    }
    for (const body of bodies) {
      replace_observer.observe(body, { childList: true });
    }
    for (const body of pending.keys()) {
      if (!bodies.has(body)) {
        pending.delete(body);
      }
    }
  });
  [event_types.GENERATION_ENDED, event_types.GENERATION_STOPPED].forEach(event => eventSource.on(event, scheduleFlush));
}
