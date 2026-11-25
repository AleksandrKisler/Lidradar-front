/** Собственный черновик Интеграций: только память сессии, без write-only ключа. */
import type { SessionStore } from '@/entities/session'
export interface IntegrationDraft {
  name: string
  locationId: string
}
const drafts = new WeakMap<SessionStore, { scope: string; draft: IntegrationDraft | null }>()
const scope = (session: SessionStore) =>
  JSON.stringify([
    session.user?.id,
    session.tenantId,
    session.role,
    session.isAuthenticated,
    [...session.permissions].sort(),
  ])
function memory(session: SessionStore) {
  let entry = drafts.get(session)
  if (!entry) {
    entry = { scope: scope(session), draft: null }
    const owned = entry
    session.$subscribe(
      () => {
        const next = scope(session)
        if (next !== owned.scope) {
          owned.scope = next
          owned.draft = null
        }
      },
      { detached: true, flush: 'sync' },
    )
    drafts.set(session, entry)
  }
  return entry
}
export function saveIntegrationDraft(
  session: SessionStore,
  tenantId: string,
  draft: IntegrationDraft,
) {
  if (
    !session.isAuthenticated ||
    session.tenantId !== tenantId ||
    !session.can('integration.manage')
  )
    return
  // Копируем только разрешённые поля, даже если вызывающий передал больше.
  memory(session).draft = { name: draft.name, locationId: draft.locationId }
}
export function takeIntegrationDraft(
  session: SessionStore,
  tenantId: string,
): IntegrationDraft | null {
  const entry = memory(session)
  const draft =
    session.isAuthenticated &&
    session.tenantId === tenantId &&
    session.can('integration.manage') &&
    entry.scope === scope(session)
      ? entry.draft
      : null
  entry.draft = null
  return draft
}
