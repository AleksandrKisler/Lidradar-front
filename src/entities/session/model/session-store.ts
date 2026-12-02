/**
 * Хранилище сессии: пользователь, членства и выбранная организация.
 *
 * Здесь нет данных API кроме ответа `/auth/me`: риски, переписки и прочее
 * живут в TanStack Query. Хранилище не знает о маршрутизаторе и кеше
 * запросов — реакцию на смену состояния (переход на вход, очистку кеша)
 * выполняют слои `app` и `features`.
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { isApiError } from '@/shared/api'
import { fetchMe, logout as logoutRequest } from '../api/auth-api'
import { permissionsForRole, type Permission } from './permissions'
import {
  forgetPreferredTenant,
  readPreferredTenant,
  rememberPreferredTenant,
} from './tenant-preference'
import type { AuthMeResponse, MembershipSummary, SessionStatus, SignOutReason, User } from './types'

export const useSessionStore = defineStore('session', () => {
  const status = ref<SessionStatus>('idle')
  /** Первичная загрузка завершилась (успехом, гостем или ошибкой). */
  const booted = ref(false)
  const user = ref<User | null>(null)
  const memberships = ref<MembershipSummary[]>([])
  /**
   * Вправе ли пользователь создать организацию (ADR 0057). В закрытой регистрации
   * это право даёт код платформы; без членства и без права путь один — принять код сотрудника.
   */
  const canCreateOrganization = ref(false)
  const sandboxEnabled = ref(false)
  const tenantId = ref<string | null>(null)
  /** Ошибка загрузки `/auth/me`, если это не отсутствие сессии. */
  const bootError = ref<unknown>(null)
  /** Причина выхода — подсказка экрану входа; сбрасывается при следующем входе. */
  const signOutReason = ref<SignOutReason | null>(null)

  let inflight: Promise<void> | null = null
  // A self-role refresh must never restore an identity invalidated by logout,
  // a newer login or an explicit workspace selection while that read was pending.
  let identityVersion = 0
  let logoutVersion: number | null = null
  const isLoggingOut = ref(false)
  const workspaceContextVersion = ref(0)

  // Ordinary identity refreshes must not invalidate a workspace retry in the same context.
  function getIdentityVersion(): number {
    return workspaceContextVersion.value
  }

  const isAuthenticated = computed(() => status.value === 'authenticated')
  /**
   * Адрес почты не подтверждён (ADR 0058). Подтверждение мягкое и ничего не блокирует: признак нужен только
   * для напоминания. Отсутствие поля в ответе не считается «не подтверждён».
   */
  const emailUnverified = computed(() => user.value !== null && user.value.emailVerifiedAt === null)
  /**
   * Срок обезличивания учётной записи, если пользователь запросил закрытие (ADR 0059); `null` — не запрошено.
   * До срока вход и работа не ограничены: признак нужен для напоминания и отмены.
   */
  const deletionDueAt = computed(() => user.value?.deletionDueAt ?? null)
  /** Членство в выбранной организации либо `null`, если выбор не сделан. */
  const membership = computed(
    () => memberships.value.find((item) => item.tenantId === tenantId.value) ?? null,
  )
  const role = computed(() => membership.value?.role ?? null)
  const permissions = computed(() => permissionsForRole(role.value))
  const hasTenant = computed(() => membership.value !== null)

  /** Есть ли у текущей роли право; без выбранной организации всегда `false`. */
  function can(permission: Permission): boolean {
    return permissions.value.has(permission)
  }

  /**
   * Применяет ответ `/auth/me` и выбирает организацию: сохраняет текущий
   * выбор, если он ещё действителен; единственное членство выбирает
   * автоматически; иначе восстанавливает проверенный запомненный выбор.
   */
  function applyIdentity(me: AuthMeResponse): void {
    const previousUserId = user.value?.id
    const previousTenantId = tenantId.value
    user.value = me.user
    memberships.value = me.memberships
    canCreateOrganization.value = me.canCreateOrganization === true
    sandboxEnabled.value = me.sandbox === true
    const isValid = (id: string | null): id is string =>
      id !== null && me.memberships.some((item) => item.tenantId === id)
    const stored = readPreferredTenant(me.user.id)
    if (stored && !isValid(stored)) forgetPreferredTenant(me.user.id)
    let next: string | null = null
    if (isValid(tenantId.value)) next = tenantId.value
    else if (me.memberships.length === 1) next = me.memberships[0]!.tenantId
    else if (isValid(stored)) next = stored
    tenantId.value = next
    if (previousUserId !== me.user.id || previousTenantId !== next) workspaceContextVersion.value++
    if (next) rememberPreferredTenant(me.user.id, next)
    status.value = 'authenticated'
    bootError.value = null
    signOutReason.value = null
  }

  function becomeGuest(reason: SignOutReason | null): void {
    identityVersion++
    workspaceContextVersion.value++
    user.value = null
    memberships.value = []
    canCreateOrganization.value = false
    sandboxEnabled.value = false
    tenantId.value = null
    status.value = 'guest'
    bootError.value = null
    signOutReason.value = reason
  }

  /**
   * Загружает `/auth/me`. Отсутствие сессии (`401`) — штатное состояние
   * гостя; любая другая ошибка пробрасывается вызывающему.
   */
  async function load(): Promise<void> {
    const version = ++identityVersion
    try {
      const identity = await fetchMe()
      if (version === identityVersion) applyIdentity(identity)
    } catch (error) {
      if (version !== identityVersion) return
      if (isApiError(error) && error.isUnauthenticated) {
        becomeGuest(null)
        return
      }
      throw error
    }
  }

  /**
   * Первичная загрузка при старте приложения. Повторные вызовы во время
   * загрузки возвращают тот же промис; после ошибки вызов повторяет запрос.
   * Не бросает исключений: результат виден в `status` и `bootError`.
   */
  function bootstrap(): Promise<void> {
    if (status.value === 'authenticated' || status.value === 'guest') return Promise.resolve()
    if (!inflight) {
      status.value = 'loading'
      inflight = load()
        .catch((error: unknown) => {
          bootError.value = error
          status.value = 'error'
        })
        .finally(() => {
          booted.value = true
          inflight = null
        })
    }
    return inflight
  }

  /**
   * Перечитывает `/auth/me` после входа, регистрации или создания
   * организации. Ошибки пробрасываются: форма покажет их пользователю.
   */
  async function refresh(): Promise<void> {
    await load()
  }

  /** Выбирает организацию из списка членств; чужой идентификатор отклоняется. */
  function selectTenant(id: string): boolean {
    if (
      isLoggingOut.value ||
      !user.value ||
      !memberships.value.some((item) => item.tenantId === id)
    ) {
      return false
    }
    identityVersion++
    workspaceContextVersion.value++
    tenantId.value = id
    rememberPreferredTenant(user.value.id, id)
    return true
  }

  /** Снимает выбор организации, не трогая запомненное предпочтение. */
  function clearTenant(): void {
    identityVersion++
    workspaceContextVersion.value++
    tenantId.value = null
  }

  /** Сервер сообщил, что сессии больше нет (401 на защищённом пути). */
  function markExpired(): void {
    becomeGuest('expired')
  }

  /**
   * Сервер завершил все сессии пользователя сам (сброс пароля, ADR 0058): локальное состояние
   * очищается без запроса `logout` и без пометки «сессия истекла» — человек входит новым паролем.
   */
  function markSessionsEnded(): void {
    becomeGuest(null)
  }

  /**
   * Выход. Локальное состояние очищается в любом случае, включая
   * запомненную организацию; `confirmed=false` означает, что сервер не
   * подтвердил отзыв сессии (сеть) и интерфейс должен об этом сказать.
   */
  async function logout(): Promise<{ confirmed: boolean }> {
    const userId = user.value?.id
    const version = ++identityVersion
    logoutVersion = version
    workspaceContextVersion.value++
    isLoggingOut.value = true
    let confirmed = true
    try {
      await logoutRequest()
    } catch {
      confirmed = false
    } finally {
      if (userId) forgetPreferredTenant(userId)
      if (version === identityVersion) becomeGuest('manual')
      if (logoutVersion === version) {
        logoutVersion = null
        isLoggingOut.value = false
      }
    }
    return { confirmed }
  }

  return {
    status,
    booted,
    user,
    memberships,
    canCreateOrganization,
    sandboxEnabled,
    tenantId,
    bootError,
    signOutReason,
    isAuthenticated,
    isLoggingOut: computed(() => isLoggingOut.value),
    getIdentityVersion,
    emailUnverified,
    deletionDueAt,
    membership,
    role,
    permissions,
    hasTenant,
    can,
    bootstrap,
    refresh,
    selectTenant,
    clearTenant,
    markSessionsEnded,
    markExpired,
    logout,
  }
})

export type SessionStore = ReturnType<typeof useSessionStore>
