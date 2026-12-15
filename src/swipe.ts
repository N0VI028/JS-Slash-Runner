import { version } from '@/util/tavern';
import { chat, event_types, eventSource } from '@sillytavern/script';
import { compare } from 'compare-versions';

export function registerSwipeEvent() {
  if (compare(version, '1.13.5', '>=')) {
    eventSource.on(
      event_types.MESSAGE_SWIPE_DELETED,
      (data: { messageId?: number; swipeId?: number; message_id?: number; swipe_id?: number }) => {
        const messageId = data.messageId ?? data.message_id;
        const swipeId = data.swipeId ?? data.swipe_id;
        if (messageId == null || swipeId == null || !Number.isInteger(swipeId) || swipeId < 0) {
          return;
        }
        const message = chat[messageId];
        const variables = message?.variables;
        if (_.isArray(variables)) {
          // Other listeners may have already aligned this shared array with the remaining swipes.
          if (variables.length > (message.swipes?.length ?? 0)) {
            variables.splice(swipeId, 1);
          }
        } else if (_.isPlainObject(variables)) {
          _.unset(variables, swipeId);
          message.variables = _.mapKeys(variables, (_, key) => (Number(key) > swipeId ? String(Number(key) - 1) : key));
        }
      },
    );
  }
}
