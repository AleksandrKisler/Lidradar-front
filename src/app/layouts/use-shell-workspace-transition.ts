import {
  computed,
  nextTick,
  onScopeDispose,
  ref,
  shallowRef,
  toValue,
  type MaybeRefOrGetter,
} from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { isNavigationFailure, NavigationFailureType, useRouter } from 'vue-router'
import { useSessionStore } from '@/entities/session'
import { confirmWorkspaceSwitch } from '@/features/select-workspace'
import { tenantScope } from '@/shared/api'
import { workspacesLocation } from '@/shared/lib'

interface WorkspaceContext {
  userId: string
  identityVersion: number
  tenantId: string
}

interface CommittedSwitch {
  context: WorkspaceContext
  accountComparison: boolean
}

export function useShellWorkspaceTransition({
  accountComparison,
}: {
  accountComparison: MaybeRefOrGetter<boolean>
}) {
  const router = useRouter()
  const session = useSessionStore()
  const queryClient = useQueryClient()
  const busy = ref(false)
  const outletBlocked = ref(false)
  const failedRoute = shallowRef<{ error: unknown; operation: CommittedSwitch } | null>(null)
  const routeError = computed(() => {
    const failure = failedRoute.value
    return failure && current(failure.operation.context) ? failure.error : null
  })
  let disposed = false
  onScopeDispose(() => {
    disposed = true
  })

  function hasMembership(tenantId: string): boolean {
    return session.memberships.some((item) => item.tenantId === tenantId)
  }

  function hasContext({ userId, tenantId }: WorkspaceContext): boolean {
    return (
      session.isAuthenticated &&
      !session.isLoggingOut &&
      session.user?.id === userId &&
      session.tenantId === tenantId &&
      hasMembership(tenantId)
    )
  }

  function current(context: WorkspaceContext): boolean {
    return hasContext(context) && session.getIdentityVersion() === context.identityVersion
  }

  async function openWorkspace(operation: CommittedSwitch): Promise<boolean> {
    if (!current(operation.context) || disposed) return false
    const destination = operation.accountComparison ? workspacesLocation : { name: 'radar' }
    const destinationPath = router.resolve(destination).fullPath
    failedRoute.value = null
    try {
      const failure = await router.replace(destination)
      if (!current(operation.context)) return false
      const duplicate = isNavigationFailure(failure, NavigationFailureType.duplicated)
      if ((failure && !duplicate) || router.currentRoute.value.fullPath !== destinationPath) {
        throw failure ?? new Error('Workspace navigation was redirected')
      }
      if (disposed) return true
      if (duplicate) window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      outletBlocked.value = false
      await nextTick()
      if (!disposed && current(operation.context)) {
        document.getElementById('main')?.focus({ preventScroll: true })
      }
      return true
    } catch (error) {
      if (!disposed && current(operation.context)) {
        failedRoute.value = {
          error: error ?? new Error('Workspace navigation failed'),
          operation,
        }
      }
      return false
    }
  }

  async function selectWorkspace(tenantId: string): Promise<boolean> {
    if (busy.value || outletBlocked.value || session.isLoggingOut || !session.isAuthenticated) {
      return false
    }
    const userId = session.user?.id
    const previous = session.tenantId
    if (!userId || !previous || !hasMembership(tenantId)) return false
    if (previous === tenantId) return true

    const source: WorkspaceContext = {
      userId,
      tenantId: previous,
      identityVersion: session.getIdentityVersion(),
    }
    const sourcePath = router.currentRoute.value.fullPath
    const fromComparison = toValue(accountComparison)
    const canCommit = () =>
      !disposed &&
      current(source) &&
      hasMembership(tenantId) &&
      router.currentRoute.value.fullPath === sourcePath

    busy.value = true
    let committed = false
    try {
      if (!(await confirmWorkspaceSwitch()) || !canCommit()) return false
      outletBlocked.value = true
      await nextTick()
      if (!canCommit()) return false
      const oldQueries = { queryKey: tenantScope(previous) }
      await queryClient.cancelQueries(oldQueries)
      if (!canCommit()) return false
      queryClient.removeQueries(oldQueries)
      if (!session.selectTenant(tenantId)) return false
      committed = true
      return await openWorkspace({
        context: { userId, tenantId, identityVersion: session.getIdentityVersion() },
        accountComparison: fromComparison,
      })
    } catch {
      return false
    } finally {
      // The old URL may contain tenant-bound IDs. Reveal it only in its original context.
      if (!committed && !disposed && hasContext(source)) outletBlocked.value = false
      busy.value = false
    }
  }

  async function retry(): Promise<boolean> {
    const failure = failedRoute.value
    if (busy.value || !failure || !current(failure.operation.context)) return false
    busy.value = true
    try {
      return await openWorkspace(failure.operation)
    } finally {
      busy.value = false
    }
  }

  return { busy, outletBlocked, routeError, selectWorkspace, retry }
}
