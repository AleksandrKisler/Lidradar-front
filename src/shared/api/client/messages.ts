/**
 * Безопасные подписи ошибок для интерфейса.
 *
 * Серверное `message` не выводится напрямую: оно может измениться, быть на
 * другом языке или содержать технические детали. Текст выбирается по коду,
 * а для неизвестного кода — по классу HTTP-статуса.
 */
import { ApiError, CLIENT_ERROR_CODES } from './api-error'

export interface ApiErrorDescription {
  /** Короткий заголовок состояния. */
  title: string
  /** Что произошло и что можно сделать дальше. */
  description: string
}

const byCode: Record<string, ApiErrorDescription> = {
  INVALID_ARGUMENT: {
    title: 'Данные не приняты',
    description: 'Проверьте заполненные поля и повторите отправку.',
  },
  TENANT_REQUIRED: {
    title: 'Организация не выбрана',
    description: 'Выберите рабочее пространство и повторите действие.',
  },
  INVALID_TENANT: {
    title: 'Организация не выбрана',
    description: 'Выберите рабочее пространство и повторите действие.',
  },
  UNAUTHENTICATED: {
    title: 'Сессия завершена',
    description: 'Войдите снова, чтобы продолжить работу.',
  },
  INVALID_CREDENTIALS: {
    title: 'Не удалось войти',
    description: 'Проверьте электронную почту и пароль.',
  },
  FORBIDDEN: {
    title: 'Раздел недоступен',
    description:
      'У вашей роли нет доступа к этому действию. Обратитесь к владельцу рабочего пространства.',
  },
  ORIGIN_NOT_ALLOWED: {
    title: 'Запрос отклонён',
    description: 'Приложение открыто с неразрешённого адреса. Обратитесь к администратору.',
  },
  NOT_FOUND: {
    title: 'Не найдено',
    description: 'Объект отсутствует или недоступен в этой организации.',
  },
  ROUTE_NOT_FOUND: {
    title: 'Не найдено',
    description: 'Запрошенный адрес не существует.',
  },
  CONFLICT: {
    title: 'Конфликт данных',
    description: 'Состояние изменилось. Обновите данные и примите решение заново.',
  },
  CHANNEL_CREDENTIALS_REJECTED: {
    title: 'Telegram не принял токен',
    description:
      'Скопируйте токен из @BotFather целиком. Если токен перевыпускали командой /revoke, нужен новый. Подключение не создано.',
  },
  CHANNEL_ALREADY_CONNECTED: {
    title: 'Этот бот уже подключён',
    description:
      'Бот работает в другом подключении, возможно, в другой организации. Отключите его там или подключите другого бота.',
  },
  // Отказ регистрации (ADR 0068) и прежний код того же отказа: одинаковый нейтральный текст,
  // который не раскрывает, существует ли аккаунт с этим адресом.
  REGISTRATION_FAILED: {
    title: 'Не удалось создать аккаунт',
    description: 'Проверьте данные или попробуйте позже.',
  },
  EMAIL_ALREADY_REGISTERED: {
    title: 'Не удалось создать аккаунт',
    description: 'Проверьте данные или попробуйте позже.',
  },
  INVALID_STAGE_TRANSITION: {
    title: 'Переход невозможен',
    description: 'Этап сделки изменился. Обновите данные и выберите допустимый переход.',
  },
  IDEMPOTENCY_CONFLICT: {
    title: 'Повтор с другим содержимым',
    description:
      'Сверьте исходную отправку и историю. Новый ключ не должен создавать повтор прежнего действия или оплаты.',
  },
  IDEMPOTENCY_KEY_EXPIRED: {
    title: 'Срок ответа по ключу истёк',
    description:
      'Сверьте историю действия или оплаты. Повтор с этим ключом невозможен; новая отправка требует вашего решения после сверки.',
  },
  UNRESOLVED_COMMAND: {
    title: 'Предыдущая отправка не завершена',
    description:
      'Сначала установите результат исходной отправки. Изменённые данные пока не отправляются.',
  },
  PENDING_COMMAND_UNAVAILABLE: {
    title: 'Не удалось восстановить отправку',
    description:
      'Проверьте доступность хранилища браузера и историю операции. Новая отправка заблокирована, чтобы избежать дубля.',
  },
  PAYMENT_COMMAND_BUSY: {
    title: 'Оплата проверяется в другой вкладке',
    description: 'Дождитесь завершения отправки и проверьте её результат.',
  },
  PAYMENT_COMMAND_CHANGED: {
    title: 'Состояние отправки изменилось',
    description: 'Сверьте результат в другой вкладке. Для отдельной оплаты откройте форму заново.',
  },
  RISK_CLOSED: {
    title: 'Риск закрыт',
    description: 'Новые действия недоступны. История ранее записанных действий сохранена.',
  },
  RECOVERED_ALREADY_ATTRIBUTED: {
    title: 'Возвращённая выручка уже учтена',
    description:
      'У этой сделки уже есть подтверждение с типом «возвращённая». Дополнительные оплаты подтверждаются как обычные.',
  },
  LAST_OWNER: {
    title: 'Последний владелец',
    description: 'В организации должен остаться хотя бы один активный владелец.',
  },
  MEMBER_DISABLED: {
    title: 'Доступ участника отозван',
    description: 'Роль отозванного участника изменить нельзя. Пригласите его заново.',
  },
  INVITATION_EXPIRED: {
    title: 'Срок приглашения истёк',
    description: 'Попросите владельца выпустить новый код.',
  },
  INVITATION_REVOKED: {
    title: 'Приглашение отозвано',
    description: 'Попросите владельца выпустить новый код.',
  },
  INVITATION_USED: {
    title: 'Приглашение уже использовано',
    description: 'Код действует один раз. Попросите владельца выпустить новый.',
  },
  ALREADY_MEMBER: {
    title: 'Вы уже участник',
    description: 'Эта организация уже доступна в списке ваших рабочих пространств.',
  },
  PAYLOAD_TOO_LARGE: {
    title: 'Слишком большой запрос',
    description: 'Сократите объём данных и повторите отправку.',
  },
  RATE_LIMITED: {
    title: 'Слишком много попыток',
    description: 'Подождите указанное время и повторите попытку.',
  },
  INVALID_CURRENT_PASSWORD: {
    title: 'Текущий пароль не подошёл',
    description: 'Проверьте текущий пароль. Если его сменили в другом окне, введите новый.',
  },
  RESET_TOKEN_INVALID: {
    title: 'Ссылка недействительна',
    description: 'Ссылка устарела или уже использована. Запросите новое письмо.',
  },
  VERIFICATION_TOKEN_INVALID: {
    title: 'Ссылка недействительна',
    description: 'Ссылка устарела или уже использована. Запросите новое письмо в настройках.',
  },
  ACCOUNT_DELETION_BLOCKED: {
    title: 'Аккаунт пока нельзя удалить',
    description: 'Сначала снимите причины, перечисленные ниже, и запросите удаление снова.',
  },
  EXPORT_BUSY: {
    title: 'Выгрузка уже выполняется',
    description: 'Сервер готовит другую выгрузку. Повторите попытку через минуту.',
  },
  MAIL_UNAVAILABLE: {
    title: 'Отправка писем недоступна',
    description: 'Почта на сервере не настроена. Обратитесь к администратору.',
  },
  SERVICE_NOT_READY: {
    title: 'Сервис недоступен',
    description: 'Сервер ещё не готов принимать запросы. Повторите попытку позже.',
  },
  CONNECTOR_UNAVAILABLE: {
    title: 'Подключение недоступно',
    description: 'Внешний сервис не настроен или временно недоступен.',
  },
  UNAVAILABLE: {
    title: 'Обновления временно недоступны',
    description: 'Поток сигналов не работает. Данные обновляются по запросу.',
  },
  INTERNAL_ERROR: {
    title: 'Внутренняя ошибка сервера',
    description:
      'Повторите попытку. Если ошибка повторяется, сообщите идентификатор из технических деталей.',
  },
  [CLIENT_ERROR_CODES.network]: {
    title: 'Нет связи с сервером',
    description: 'Проверьте подключение к интернету и повторите попытку. Данные не изменены.',
  },
  [CLIENT_ERROR_CODES.malformed]: {
    title: 'Неожиданный ответ сервера',
    description: 'Ответ не удалось разобрать. Повторите попытку позже.',
  },
  [CLIENT_ERROR_CODES.tenantRequired]: {
    title: 'Организация не выбрана',
    description: 'Выберите рабочее пространство и повторите действие.',
  },
  [CLIENT_ERROR_CODES.tenantMismatch]: {
    title: 'Организация изменилась',
    description: 'Данные запрошены для другой организации. Обновите страницу.',
  },
}

function byStatus(status: number): ApiErrorDescription {
  if (status === 0) return byCode[CLIENT_ERROR_CODES.network]!
  if (status === 401) return byCode.UNAUTHENTICATED!
  if (status === 403) return byCode.FORBIDDEN!
  if (status === 404) return byCode.NOT_FOUND!
  if (status === 429) return byCode.RATE_LIMITED!
  if (status >= 500) {
    return {
      title: 'Сервер временно недоступен',
      description: 'Повторите попытку через несколько секунд.',
    }
  }
  return { title: 'Запрос не выполнен', description: 'Проверьте данные и повторите попытку.' }
}

/** Подпись состояния для любой ошибки, включая неизвестные. */
export function describeError(error: unknown): ApiErrorDescription {
  if (error instanceof ApiError) {
    const known = byCode[error.code]
    if (known) return known
    return byStatus(error.httpStatus)
  }
  return {
    title: 'Что-то пошло не так',
    description: 'Повторите попытку. Если ошибка повторяется, обновите страницу.',
  }
}
