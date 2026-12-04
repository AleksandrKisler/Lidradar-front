import { apiClient, parseRetryAfter, unwrap, type Schema } from '@/shared/api'

const previews = '/api/v1/services/imports/previews'
const previewPath = '/api/v1/services/imports/previews/{previewId}'
const operationPath = '/api/v1/services/imports/operations/{operationId}'

type Operation = Schema<'ImportPending' | 'ImportSucceeded' | 'ImportStale' | 'ImportFailed'>
export type ImportOperation = Operation
type UploadedPreview = Awaited<ReturnType<typeof uploadPrice>>
export type ImportPreview =
  Exclude<UploadedPreview, { state: 'NEEDS_SELECTION' }> | Awaited<ReturnType<typeof readPreview>>

const headers = (tenantId: string) => ({ 'X-Tenant-ID': tenantId })

export function uploadPrice(
  tenantId: string,
  file: File,
  selection: Schema<'ImportSelection'> | undefined,
  signal: AbortSignal,
) {
  return unwrap(
    apiClient.POST(previews, {
      params: { header: headers(tenantId) },
      body: { file: file.name, ...(selection ? { selection } : {}) },
      bodySerializer() {
        const form = new FormData()
        form.append('file', file)
        if (selection) {
          form.append(
            'selection',
            new Blob([JSON.stringify(selection)], { type: 'application/json' }),
          )
        }
        return form
      },
      signal,
    }),
  )
}

export function readPreview(tenantId: string, previewId: string, signal: AbortSignal) {
  return unwrap(
    apiClient.GET(previewPath, {
      params: { header: headers(tenantId), path: { previewId } },
      signal,
      cache: 'no-store',
    }),
  )
}

async function readOperationReply(
  reply: Promise<
    | { data: Operation; error?: never; response: Response }
    | { data?: never; error: unknown; response: Response }
  >,
) {
  let responseHeaders: Headers | undefined
  const operation = await unwrap<Operation>(
    reply.then((value) => {
      responseHeaders = value.response.headers
      return value
    }),
  )
  if (!operation) throw new Error('Missing import operation')
  return {
    operation,
    retryAfter: parseRetryAfter(responseHeaders?.get('Retry-After') ?? null),
    location: responseHeaders?.get('Location'),
  }
}

export function confirmPreview(
  tenantId: string,
  previewId: string,
  planHash: string,
  key: string,
  signal: AbortSignal,
) {
  return readOperationReply(
    apiClient.POST('/api/v1/services/imports/previews/{previewId}/confirm', {
      params: { header: { ...headers(tenantId), 'Idempotency-Key': key }, path: { previewId } },
      body: { planHash },
      signal,
    }),
  )
}

export function readOperation(tenantId: string, operationId: string, signal: AbortSignal) {
  return readOperationReply(
    apiClient.GET(operationPath, {
      params: { header: headers(tenantId), path: { operationId } },
      signal,
      cache: 'no-store',
    }),
  )
}
