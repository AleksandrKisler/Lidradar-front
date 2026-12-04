import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { isApiError, type Schema } from '@/shared/api'
import { createUuid } from '@/shared/lib'
import {
  confirmPreview,
  readOperation,
  readPreview,
  uploadPrice,
  type ImportOperation,
  type ImportPreview,
} from '../api/import-api'
import {
  nextSelection,
  presentPreview,
  presentResult,
  presentSelection,
  resultCounts,
} from './import-presentation'
import {
  forgetIntent,
  latestOperation,
  operationIdPattern,
  readIntent,
  storeIntent,
  waitForRead,
  type ImportIntent,
} from './import-recovery'
import type { ServiceImportPresentation } from './presentation'

interface ImportOptions {
  context: () => { userId: string; tenantId: string } | null
  linkedId?: () => string | null
  linkToResult: (operationId: string) => string
  clearLink?: () => void
  refreshCatalog: () => void
}

type Context = { scope: string; tenantId: string }
type RequestContext = Context & { signal: AbortSignal }
type Selection = Schema<'ImportSelection'>
type Choice = Schema<'ImportSelectionRequired'>
type Terminal = Exclude<ImportOperation, Schema<'ImportPending'>>

const pollInterval = 1500
const denied = (error: unknown) => isApiError(error) && [401, 403].includes(error.httpStatus)
const beforeExpiry = (intent: ImportIntent) => Date.now() < Date.parse(intent.expiresAt)
const delay = (seconds?: number) => (seconds === undefined ? pollInterval : seconds * 1000)
const fileErrors: Record<string, string> = {
  IMPORT_FILE_TOO_LARGE: 'Выберите файл размером до 5 МБ.',
  IMPORT_MULTIPART_LIMIT: 'Запрос превышает допустимый размер. Выберите другой файл.',
  IMPORT_FORMAT_UNSUPPORTED: 'Выберите файл XLSX, XLS, ODS или CSV.',
  IMPORT_FILE_UNREADABLE: 'Проверьте, что файл открывается без пароля и содержит прайс.',
  IMPORT_ROW_LIMIT_EXCEEDED: 'Сократите прайс до 1 000 строк данных.',
  IMPORT_COMPLEXITY_LIMIT: 'Упростите таблицу или выберите другой файл.',
  INVALID_ARGUMENT: 'Проверьте файл и параметры разбора.',
}

export function useServiceImport(options: ImportOptions) {
  const open = ref(false)
  const presentation = shallowRef<ServiceImportPresentation>()
  const terminal = shallowRef<Terminal>()
  const banner = ref('')
  const copied = ref(false)
  const canRetryPreview = ref(false)
  const canStartNew = ref(false)
  const replacement = computed(() =>
    terminal.value?.status === 'STALE' ? terminal.value.replacementPreview : undefined,
  )
  const resultLink = computed(() =>
    terminal.value ? options.linkToResult(terminal.value.operationId) : undefined,
  )
  const context = computed(() => {
    const active = options.context()
    return active
      ? { scope: JSON.stringify([active.userId, active.tenantId]), tenantId: active.tenantId }
      : null
  })
  let controller: AbortController | undefined
  let ready: Extract<ImportPreview, { state: 'READY' }> | undefined
  let file: File | undefined
  let choice: Choice | undefined
  let selection: Selection | undefined
  let candidateId: string | undefined
  let readAfter = 0
  let uploadAfter = 0
  let previewReadAfter = 0
  let acceptedInView = false
  let isFresh = false
  let isLink = false
  let refreshedId: string | undefined
  let redirecting = false

  function begin(): RequestContext | undefined {
    if (!context.value) return undefined
    controller?.abort()
    controller = new AbortController()
    return { ...context.value, signal: controller.signal }
  }

  function resetView() {
    controller?.abort()
    ready = file = choice = selection = candidateId = undefined
    presentation.value = terminal.value = undefined
    banner.value = ''
    copied.value = canRetryPreview.value = canStartNew.value = false
    readAfter = uploadAfter = previewReadAfter = 0
    acceptedInView = isFresh = isLink = false
  }

  function reopen() {
    const active = context.value
    const linkId = options.linkedId?.()
    if (!active) return
    if (linkId) {
      isLink = true
      if (operationIdPattern.test(linkId)) void recover(linkId)
      else presentation.value = { kind: 'unavailable' }
      return
    }
    try {
      const latest = latestOperation(active.scope)
      if (latest && operationIdPattern.test(latest)) void recover(latest)
    } catch {
      banner.value = 'Не удалось прочитать сохранённое состояние импорта.'
    }
  }

  watch(
    open,
    (value) => {
      if (value) reopen()
      else {
        resetView()
        if (options.linkedId?.() && !redirecting) options.clearLink?.()
      }
    },
    { flush: 'sync' },
  )
  watch(
    [() => context.value?.scope, () => options.linkedId?.()],
    ([scope, link]) => {
      resetView()
      refreshedId = undefined
      redirecting = true
      open.value = false
      redirecting = false
      if (scope && link) open.value = true
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => controller?.abort())

  function showUnavailable() {
    ready = undefined
    presentation.value = { kind: 'unavailable' }
  }

  function refreshOnce(id: string) {
    if (refreshedId === id) return
    refreshedId = id
    options.refreshCatalog()
  }

  async function preview(selectedFile: File, next?: Selection) {
    const request = begin()
    if (!request) return
    file = selectedFile
    selection = next
    ready = choice = undefined
    isFresh = false
    banner.value = ''
    canRetryPreview.value = false
    presentation.value = { kind: 'checking' }
    if (Date.now() < uploadAfter) await waitForRead(uploadAfter - Date.now(), request.signal)
    if (request.signal.aborted) return
    try {
      const result = await uploadPrice(request.tenantId, selectedFile, next, request.signal)
      if (request.signal.aborted) return
      uploadAfter = 0
      if (result.state === 'NEEDS_SELECTION') {
        choice = result
        presentation.value = presentSelection(result)
      } else {
        ready = result.state === 'READY' ? result : undefined
        presentation.value = presentPreview(result, false)
        if (result.state === 'NO_CHANGES') options.refreshCatalog()
      }
    } catch (error) {
      if (request.signal.aborted) return
      if (denied(error) || (isApiError(error) && error.httpStatus === 404)) {
        showUnavailable()
        return
      }
      const apiError = isApiError(error) ? error : undefined
      if (apiError?.code === 'IMPORT_UNAVAILABLE') {
        showUnavailable()
        return
      }
      if (apiError?.httpStatus === 410) {
        presentation.value = { kind: 'preview-expired' }
        return
      }
      const temporary =
        !apiError?.httpStatus || apiError.httpStatus === 429 || apiError.httpStatus >= 500
      if (temporary && apiError?.retryAfterSeconds)
        uploadAfter = Date.now() + delay(apiError.retryAfterSeconds)
      canRetryPreview.value = temporary
      presentation.value = {
        kind: 'file-error',
        issue: {
          title: temporary
            ? 'Повторите проверку прайса'
            : (fileErrors[apiError?.code ?? ''] ?? 'Выберите другой файл'),
        },
      }
    }
  }

  function select(values: Readonly<Record<string, string>>) {
    if (!file || !choice) return
    const next = nextSelection(choice, values, selection)
    if (next) void preview(file, next)
  }

  function statusFailure(id: string, description?: string) {
    candidateId = id
    presentation.value = {
      kind: 'connection-lost',
      ...(description ? { issue: { title: description } } : {}),
    }
  }

  function showTerminal(operation: Terminal, request: RequestContext) {
    terminal.value = operation
    canStartNew.value = true
    ready = undefined
    if (operation.status === 'SUCCEEDED') {
      presentation.value = presentResult(operation.result)
      refreshOnce(operation.operationId)
    } else {
      presentation.value = {
        kind: operation.status === 'STALE' ? 'stale' : 'failed',
        counts: resultCounts(operation.result),
        ...(operation.status === 'FAILED' ? { issue: { title: operation.failure.message } } : {}),
      }
    }
    // Keep the most recent terminal pointer so the owner can reopen or copy the result.
    try {
      const intent = readIntent(request.scope, operation.operationId)
      if (intent) storeIntent(request.scope, { ...intent, accepted: true })
    } catch {
      // A response already proved acceptance. A storage error must not replace it.
    }
  }

  function remember(intent: ImportIntent, request: RequestContext, latest = false) {
    try {
      storeIntent(request.scope, intent, latest)
      return true
    } catch {
      return false
    }
  }

  async function send(intent: ImportIntent, request: RequestContext) {
    presentation.value = { kind: 'sending' }
    candidateId = intent.operationId
    try {
      const reply = await confirmPreview(
        request.tenantId,
        intent.operationId,
        intent.planHash,
        intent.key,
        request.signal,
      )
      if (request.signal.aborted) return
      acceptedInView = true
      if (reply.operation.status !== 'PENDING') {
        showTerminal(reply.operation, request)
        return
      }
      readAfter = Date.now() + delay(reply.retryAfter)
      const accepted = { ...intent, accepted: true, waitUntil: readAfter }
      remember(accepted, request)
      if (reply.location !== `/api/v1/services/imports/operations/${intent.operationId}`) {
        statusFailure(intent.operationId, 'Сервер вернул некорректный адрес проверки.')
        return
      }
      await poll(request, intent.operationId, accepted, true)
    } catch (error) {
      if (request.signal.aborted) return
      if (denied(error)) {
        remember({ ...intent, replayed: true }, request)
        showUnavailable()
        return
      }
      const apiError = isApiError(error) ? error : undefined
      const code = apiError?.code
      if (
        code === 'IMPORT_PLAN_MISMATCH' ||
        code === 'IMPORT_NOT_CONFIRMABLE' ||
        code === 'IMPORT_PREVIEW_EXPIRED'
      ) {
        try {
          forgetIntent(request.scope, intent.operationId)
        } catch {
          // Confirmation remains disabled even if browser storage is unavailable.
        }
        ready = undefined
        presentation.value = {
          kind: 'preview-expired',
          ...(code !== 'IMPORT_PREVIEW_EXPIRED'
            ? {
                issue: { title: 'Этот план нельзя подтвердить. Проверьте прайс заново.' },
              }
            : {}),
        }
      } else if (code === 'IMPORT_ALREADY_CONFIRMED') {
        acceptedInView = true
        const accepted = { ...intent, accepted: true }
        remember(accepted, request)
        await poll(request, intent.operationId, accepted)
      } else if (code === 'IMPORT_RESULT_EXPIRED') {
        remember({ ...intent, accepted: true }, request)
        presentation.value = { kind: 'result-expired' }
        canStartNew.value = true
      } else if (code === 'IDEMPOTENCY_CONFLICT' || code === 'IDEMPOTENCY_KEY_EXPIRED') {
        remember({ ...intent, replayed: true }, request)
        statusFailure(
          intent.operationId,
          code === 'IDEMPOTENCY_CONFLICT'
            ? 'Сохранённое подтверждение конфликтует с ранее отправленной командой.'
            : 'Срок подтверждения истёк. Можно проверить итог или начать новый импорт.',
        )
        canStartNew.value = code === 'IDEMPOTENCY_KEY_EXPIRED'
      } else if (
        !apiError?.httpStatus ||
        apiError.httpStatus === 429 ||
        apiError.httpStatus >= 500
      ) {
        readAfter =
          Date.now() + (apiError?.retryAfterSeconds ? delay(apiError.retryAfterSeconds) : 0)
        const saved = { ...intent, waitUntil: readAfter }
        remember(saved, request)
        await poll(request, intent.operationId, saved)
      } else {
        // Definitive rejection: do not silently retry this write.
        remember({ ...intent, replayed: true }, request)
        statusFailure(intent.operationId, 'Подтверждение отклонено. Проверьте состояние операции.')
        canStartNew.value = true
      }
    }
  }

  async function poll(
    request: RequestContext,
    operationId: string,
    saved?: ImportIntent,
    submitting = false,
  ) {
    candidateId = operationId
    presentation.value = { kind: submitting ? 'sending' : 'recovering' }
    let intent = saved
    let notBefore = Math.max(readAfter, intent?.waitUntil ?? 0)
    while (!request.signal.aborted) {
      if (notBefore > Date.now()) {
        await waitForRead(notBefore - Date.now(), request.signal)
        if (request.signal.aborted) return
      }
      try {
        const reply = await readOperation(request.tenantId, operationId, request.signal)
        if (request.signal.aborted) return
        if (reply.operation.status !== 'PENDING') {
          showTerminal(reply.operation, request)
          return
        }
        acceptedInView = true
        notBefore = readAfter = Date.now() + delay(reply.retryAfter)
        if (intent) {
          intent = { ...intent, accepted: true, waitUntil: notBefore }
          remember(intent, request)
        }
      } catch (error) {
        if (request.signal.aborted) return
        if (denied(error)) {
          if (intent) remember({ ...intent, replayed: true }, request)
          showUnavailable()
          return
        }
        const status = isApiError(error) ? error.httpStatus : 0
        if (status === 429 || status === 503) {
          notBefore = readAfter =
            Date.now() + delay(isApiError(error) ? error.retryAfterSeconds : undefined)
          if (intent) remember({ ...intent, waitUntil: notBefore }, request)
          continue
        }
        if (status === 410) {
          if (intent) remember({ ...intent, accepted: true }, request)
          presentation.value = { kind: 'result-expired' }
          canStartNew.value = true
          return
        }
        if (
          status === 404 &&
          intent &&
          !acceptedInView &&
          !intent.accepted &&
          !intent.replayed &&
          beforeExpiry(intent)
        ) {
          const replay = { ...intent, replayed: true }
          if (remember(replay, request)) await send(replay, request)
          else statusFailure(operationId, 'Не удалось сохранить данные для безопасного повтора.')
          return
        }
        if (status === 404 && isLink) showUnavailable()
        else statusFailure(operationId)
        canStartNew.value = Boolean(
          intent && !intent.accepted && !beforeExpiry(intent) && status === 404,
        )
        return
      }
    }
  }

  async function recover(id = candidateId) {
    if (!id) return
    const request = begin()
    if (!request) return
    let intent: ImportIntent | undefined
    try {
      if (!isLink) intent = readIntent(request.scope, id)
    } catch {
      // The visible ID can still be checked without a replay.
    }
    await poll(request, id, intent)
  }

  async function confirm() {
    const plan = ready
    if (!plan || !context.value) return
    const request = begin()
    if (!request) return
    const intent: ImportIntent = {
      operationId: plan.previewId,
      key: createUuid(),
      planHash: plan.planHash,
      expiresAt: plan.expiresAt,
      accepted: false,
      replayed: false,
    }
    if (!remember(intent, request, true)) {
      banner.value = 'Не удалось сохранить подтверждение в браузере. Попробуйте ещё раз.'
      return
    }
    banner.value = ''
    ready = undefined
    terminal.value = undefined
    acceptedInView = isLink = false
    readAfter = 0
    await send(intent, request)
  }

  async function showReplacement() {
    const target = replacement.value
    const request = target && !isFresh ? begin() : undefined
    if (!target || !request) return
    isFresh = true
    presentation.value = { kind: 'checking' }
    if (previewReadAfter > Date.now()) {
      await waitForRead(previewReadAfter - Date.now(), request.signal)
      if (request.signal.aborted) return
    }
    try {
      const result = await readPreview(request.tenantId, target.previewId, request.signal)
      if (request.signal.aborted) return
      previewReadAfter = 0
      ready = result.state === 'READY' ? result : undefined
      presentation.value = presentPreview(result, true)
      if (result.state === 'NO_CHANGES') options.refreshCatalog()
    } catch (error) {
      if (request.signal.aborted) return
      isFresh = false
      if (isApiError(error) && error.retryAfterSeconds) {
        previewReadAfter = Date.now() + delay(error.retryAfterSeconds)
      }
      if (denied(error)) showUnavailable()
      else if (isApiError(error) && [404, 410].includes(error.httpStatus)) {
        presentation.value = { kind: 'preview-expired' }
      } else {
        presentation.value = {
          kind: 'stale',
          issue: { title: 'Не удалось прочитать свежий предпросмотр.' },
        }
      }
    }
  }

  async function copyResultLink() {
    if (!resultLink.value) return
    const scope = context.value?.scope
    const link = new URL(resultLink.value, window.location.href).href
    try {
      await navigator.clipboard.writeText(link)
      if (context.value?.scope === scope && open.value) copied.value = true
    } catch {
      if (context.value?.scope === scope && open.value)
        banner.value = 'Не удалось скопировать ссылку.'
    }
  }

  return {
    open,
    presentation,
    banner,
    copied,
    resultLink,
    canRetryPreview,
    canStartNew,
    replacement,
    preview,
    select,
    confirm,
    recover,
    showReplacement,
    copyResultLink,
    retryPreview: (selectedFile: File) =>
      preview(selectedFile, canRetryPreview.value ? selection : undefined),
    startNew: resetView,
  }
}
