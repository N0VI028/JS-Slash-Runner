import '@/panel/render/use_collapse_code_block.scss';
import { CollapseCodeBlock } from '@/type/settings';
import { isFrontend } from '@/util/is_frontend';
import { chat, event_types, eventSource } from '@sillytavern/script';

function collapseCodeBlock(
  $pre: JQuery<HTMLPreElement>,
  collapse_code_block: CollapseCodeBlock,
  allow_streaming: boolean,
) {
  const $possible_div = $pre.parent('div.TH-render');
  if ($possible_div.children('div.TH-collapse-code-block-button').length > 0) {
    return;
  }

  if (allow_streaming && $pre.closest('.mes_text, .TH-streaming').length > 0) {
    return;
  }

  const is_frontend = isFrontend($pre.text());
  if (collapse_code_block === 'frontend_only' && !is_frontend) {
    return;
  }

  if ($possible_div.length === 0) {
    $pre.wrap('<div class="TH-render">');
  }
  const $div = $pre.parent('div.TH-render');

  const $button = $('<div class="TH-collapse-code-block-button">')
    .text(is_frontend ? '显示前端代码块' : '显示代码块')
    .on('click', function () {
      const is_visible = $pre.is(':visible');
      if (is_visible) {
        $pre.addClass('hidden!');
        $(this).text(is_frontend ? '显示前端代码块' : '显示代码块');
      } else {
        $pre.removeClass('hidden!');
        $(this).text(is_frontend ? '隐藏前端代码块' : '隐藏代码块');
      }
    })
    .prependTo($div);
  if ($div.children('iframe').length > 0) {
    $button.addClass('hidden!');
  }
  $pre.addClass('hidden!');
}

export function collapseCodeBlocksInContent(content: HTMLElement, collapse_code_block: CollapseCodeBlock) {
  for (const pre of content.querySelectorAll<HTMLPreElement>('pre')) {
    collapseCodeBlock($(pre), collapse_code_block, false);
  }
}

function collapseCodeBlockForMessageId(
  message_id: number,
  collapse_code_block: CollapseCodeBlock,
  allow_streaming: boolean,
) {
  $(`#chat > .mes[mesid=${message_id}]`)
    .find('pre')
    .each(function () {
      collapseCodeBlock($(this), collapse_code_block, allow_streaming);
    });
}

function collapseCodeBlockForAll(collapse_code_block: CollapseCodeBlock, allow_streaming: boolean) {
  $('#chat')
    .find('pre')
    .each(function () {
      collapseCodeBlock($(this), collapse_code_block, allow_streaming);
    });
}

function uncollapseCodeBlockForAll() {
  $('.TH-collapse-code-block-button').remove();
  $('#chat')
    .find('pre')
    .filter((_index, pre) => $(pre).siblings('iframe').length === 0)
    .removeClass('hidden!');
}

export function useCollapseCodeBlock(
  collapse_code_block: Readonly<Ref<CollapseCodeBlock>>,
  allow_streaming: Readonly<Ref<boolean>>,
) {
  watch(
    [collapse_code_block.value, allow_streaming.value] as const,
    (value, old_value) => {
      if (!_.isEqual(value, old_value)) {
        uncollapseCodeBlockForAll();
      }
      if (value[0] !== 'none') {
        collapseCodeBlockForAll(value[0], value[1]);
      }
    },
    { immediate: true },
  );

  // 流式过程监听变化并应用折叠代码块功能
  const observer = new MutationObserver(() => {
    const chat_length = chat.length;
    if (observed?.isConnected && observedId === chat_length - 1 && chat_length > 0) {
      collapseCodeBlockForMessageId(chat_length - 1, collapse_code_block.value, allow_streaming.value);
    }
  });
  let observed: HTMLElement | undefined;
  let observedId = -1;
  const stop = () => {
    observer.disconnect();
    observed = undefined;
    observedId = -1;
  };
  watch([collapse_code_block.value, allow_streaming.value] as const, value => {
    if (value[0] === 'none' || value[1] === false) {
      stop();
    }
  });

  [
    event_types.MESSAGE_RECEIVED,
    event_types.GENERATION_ENDED,
    event_types.GENERATION_STOPPED,
    event_types.CHAT_CHANGED,
  ].forEach(event => {
    eventSource.on(event, stop);
  });

  eventSource.on(event_types.STREAM_TOKEN_RECEIVED, () => {
    if (collapse_code_block.value === 'none') {
      return;
    }
    if (observed?.isConnected && observedId === chat.length - 1) {
      return;
    }
    stop();
    const $mes_text = $(`#chat > .mes[mesid=${chat.length - 1}]`).find('.mes_text');
    if ($mes_text.length === 0) {
      return;
    }
    observed = $mes_text[0];
    observedId = chat.length - 1;
    observer.observe(observed, { childList: true });
  });

  ['chatLoaded', event_types.MORE_MESSAGES_LOADED].forEach(event => {
    eventSource.on(event, () => {
      if (collapse_code_block.value !== 'none') {
        collapseCodeBlockForAll(collapse_code_block.value, allow_streaming.value);
      }
    });
  });

  [
    event_types.CHARACTER_MESSAGE_RENDERED,
    event_types.USER_MESSAGE_RENDERED,
    event_types.MESSAGE_UPDATED,
    event_types.MESSAGE_SWIPED,
  ].forEach(event => {
    eventSource.on(event, (message_id: number | string) => {
      if (collapse_code_block.value !== 'none') {
        collapseCodeBlockForMessageId(Number(message_id), collapse_code_block.value, allow_streaming.value);
      }
    });
  });
}
