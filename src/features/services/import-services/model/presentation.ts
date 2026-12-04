export interface ServiceImportRow {
  rowNumber: number
  name: string
  price: string
  action: string
  tone: 'success' | 'neutral' | 'danger'
  detail?: string
  previousPrice?: string
  issues?: { location?: string; description: string }[]
}

export interface ServiceImportCount {
  label: string
  value: number
}

export interface ServiceImportPlan {
  kind: 'preview' | 'fresh' | 'no-changes' | 'result'
  source: string
  counts: ServiceImportCount[]
  rows: ServiceImportRow[]
  canConfirm?: boolean
  fresh?: boolean
  confirmationCounts?: ServiceImportCount[]
  issue?: { title: string; description: string }
}

export type ServiceImportPresentation =
  ServiceImportPlan | ServiceImportSelection | ServiceImportStatusPresentation

export function isServiceImportPlan(
  view: ServiceImportPresentation | undefined,
): view is ServiceImportPlan {
  return (
    view?.kind === 'preview' ||
    view?.kind === 'fresh' ||
    view?.kind === 'no-changes' ||
    view?.kind === 'result'
  )
}

export interface ServiceImportChoice {
  value: string
  label: string
  description?: string
}

export interface ServiceImportChoiceField {
  name: string
  label: string
  options: ServiceImportChoice[]
}

export interface ServiceImportSelection {
  kind: 'selection'
  title: string
  source: string
  description: string
  fields: ServiceImportChoiceField[]
  note?: { title: string; description: string }
}

export type ServiceImportStatusKind =
  | 'checking'
  | 'sending'
  | 'recovering'
  | 'connection-lost'
  | 'file-error'
  | 'failed'
  | 'stale'
  | 'preview-expired'
  | 'result-expired'
  | 'unavailable'

export interface ServiceImportStatusPresentation {
  kind: ServiceImportStatusKind
  issue?: { title: string; description?: string }
  counts?: ServiceImportCount[]
}
