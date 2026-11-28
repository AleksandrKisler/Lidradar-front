/** Проверенное состояние VK: ACTIVE без READY не доказывает готовность Long Poll. */
import type { ChannelConnection } from '@/entities/integration'

export function sourceView(connection: ChannelConnection) {
  if (connection.provider !== 'VK_COMMUNITY') {
    return connection.status === 'ACTIVE'
      ? {
          tone: 'success' as const,
          title: 'Подключено',
          text: 'Бот подключён. Выберите его в автоматизации чатов Telegram.',
        }
      : {
          tone: 'warning' as const,
          title: 'Подключение требует внимания',
          text: 'Проверьте токен бота и настройки автоматизации чатов Telegram.',
        }
  }
  if (connection.vk?.phase === 'READY' && connection.status === 'ACTIVE') {
    return {
      tone: 'success' as const,
      title: 'Подключено',
      text: 'Настройки сообщества проверены. VK ответил на первый запрос.',
    }
  }
  if (connection.lastErrorCode === 'VK_LONG_POLL_DISABLED') {
    return {
      tone: 'warning' as const,
      title: 'Long Poll API выключен',
      text: 'В управлении сообществом VK откройте «Работа с API» → «Long Poll API».',
    }
  }
  if (
    connection.vk?.nextAction === 'REPLACE_ACCESS_TOKEN' ||
    ['VK_PERMISSIONS_REQUIRED', 'VK_CREDENTIALS_REJECTED'].includes(connection.lastErrorCode ?? '')
  ) {
    return {
      tone: 'warning' as const,
      title: 'Ключу не хватает прав',
      text: 'В VK создайте ключ того же сообщества с правами «Сообщения сообщества» и «Управление сообществом».',
    }
  }
  if (connection.vk?.nextAction === 'CHECK_VK_SETTINGS') {
    return {
      tone: 'warning' as const,
      title: 'Проверьте настройки VK',
      text: 'Включите сообщения сообщества, Long Poll API и события message_new и message_reply.',
    }
  }
  if (connection.vk?.nextAction === 'SEND_TEST_MESSAGES') {
    return {
      tone: 'info' as const,
      title: 'Отправьте тестовые сообщения',
      text: 'Напишите сообществу и ответьте от имени сообщества, чтобы проверить приём сообщений.',
    }
  }
  return {
    tone: 'info' as const,
    title: 'Проверяем подключение',
    text: 'Подключение создано. Проверяем настройки сообщества и ждём первого ответа VK.',
  }
}
export function sourceReady(connection: ChannelConnection | null): boolean {
  return connection !== null && sourceView(connection).tone === 'success'
}
export function sourceRepair(connection: ChannelConnection | null): 'replace' | 'settings' | null {
  if (connection?.provider !== 'VK_COMMUNITY' || sourceReady(connection)) return null
  if (connection.vk?.nextAction === 'REPLACE_ACCESS_TOKEN') return 'replace'
  if (connection.vk?.nextAction === 'CHECK_VK_SETTINGS') return 'settings'
  return null
}
export function sourceFailure(code: string): string {
  const messages: Record<string, string> = {
    VK_LONG_POLL_DISABLED: 'Long Poll выключен. Включите его в настройках сообщества.',
    VK_PERMISSIONS_REQUIRED:
      'У ключа нет нужных прав. Нужны «Сообщения сообщества» и «Управление сообществом».',
    VK_CREDENTIALS_REJECTED: 'VK не принял ключ. Создайте новый ключ сообщества.',
    CHANNEL_CREDENTIALS_REJECTED:
      'Telegram не принял токен. Проверьте токен бота и Secretary Mode.',
    SOURCE_SLOT_LIMIT_REACHED:
      'Все слоты источников заняты. Управляйте подключениями в «Интеграциях».',
    TARIFF_SOURCE_LIMIT: 'Достигнут лимит источников выбранного тарифа.',
    CHANNEL_ALREADY_CONNECTED: 'Этот источник уже подключён. Обновите список подключений.',
    CONNECTOR_UNAVAILABLE:
      'Поставщик временно недоступен. Проверьте сохранённый результат перед повтором.',
    IDEMPOTENCY_CONFLICT:
      'Команда уже использована с другими данными. Проверьте состояние подключения.',
    IDEMPOTENCY_KEY_EXPIRED: 'Срок команды истёк. Проверьте состояние подключения в «Интеграциях».',
  }
  return (
    messages[code] ?? 'Не удалось подключить источник. Проверьте состояние и повторите попытку.'
  )
}
