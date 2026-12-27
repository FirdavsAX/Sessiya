import { z } from 'zod';

/** The parts of a Telegram Bot API update that the login uses. */
export const telegramUserSchema = z.object({
  id: z.number().int().positive(),
  is_bot: z.boolean().optional(),
  first_name: z.string(),
  last_name: z.string().optional(),
  username: z.string().optional(),
});

export const telegramUpdateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      message_id: z.number().int(),
      chat: z.object({ id: z.number().int(), type: z.string() }),
      from: telegramUserSchema.optional(),
      text: z.string().optional(),
    })
    .optional(),
  callback_query: z
    .object({
      id: z.string(),
      from: telegramUserSchema,
      data: z.string().optional(),
      message: z.object({ message_id: z.number().int(), chat: z.object({ id: z.number().int() }) }).optional(),
    })
    .optional(),
});

export type TelegramUpdate = z.infer<typeof telegramUpdateSchema>;
export type TelegramUser = z.infer<typeof telegramUserSchema>;

/**
 * The same bot deep link for Telegram Web (D110): the t.me link needs the
 * Telegram app, so a student signed in only on web.telegram.org gets this one.
 * Telegram Web K reads `#?tgaddr=` and opens the bot with its Start button,
 * which sends `/start <code>` just like the app.
 */
export function telegramWebLink(botUsername: string, startCode: string): string {
  const address = `tg://resolve?domain=${botUsername}&start=${startCode}`;
  return `https://web.telegram.org/k/#?tgaddr=${encodeURIComponent(address)}`;
}

type InlineButton = { text: string } & ({ callback_data: string } | { url: string } | { web_app: { url: string } });
export type InlineKeyboard = { inline_keyboard: InlineButton[][] };

/** A login and the webhook's answer wait for these calls, so a silent Telegram must not hold them for minutes. */
const CALL_TIMEOUT_MS = 10_000;

/** Minimal Bot API client: plain HTTPS calls, no library. */
export class TelegramBot {
  constructor(
    private readonly token: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  sendMessage(chatId: number, text: string, replyMarkup?: InlineKeyboard): Promise<void> {
    return this.call('sendMessage', { chat_id: chatId, text, reply_markup: replyMarkup });
  }

  editMessageText(chatId: number, messageId: number, text: string, replyMarkup?: InlineKeyboard): Promise<void> {
    return this.call('editMessageText', { chat_id: chatId, message_id: messageId, text, reply_markup: replyMarkup });
  }

  answerCallbackQuery(id: string, text?: string): Promise<void> {
    return this.call('answerCallbackQuery', { callback_query_id: id, text });
  }

  setWebhook(url: string, secretToken: string): Promise<void> {
    return this.call('setWebhook', {
      url,
      secret_token: secretToken,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true,
    });
  }

  /** The button beside the message field, in every private chat: opens the Mini App (D137). */
  setMenuButton(text: string, url: string): Promise<void> {
    return this.call('setChatMenuButton', { menu_button: { type: 'web_app', text, web_app: { url } } });
  }

  setCommands(commands: { command: string; description: string }[]): Promise<void> {
    return this.call('setMyCommands', { commands });
  }

  private async call(method: string, body: object): Promise<void> {
    const res = await this.fetchFn(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Telegram ${method} failed: ${res.status} ${await res.text()}`);
  }
}
