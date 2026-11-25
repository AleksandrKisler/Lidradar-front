/** Позиция хранится только в памяти вкладки, отдельно для организации и query. */
const positions = new Map<string, number>()
export function saveFeedPosition(tenantId: string, path: string, top: number): void {
  positions.set(JSON.stringify([tenantId, path]), top)
}
export function readFeedPosition(tenantId: string, path: string): number | undefined {
  return positions.get(JSON.stringify([tenantId, path]))
}
