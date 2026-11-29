export type FeedPosition = {
  anchorId: string
  anchorTop: number
  scrollTop: number
  orderedIds: readonly string[]
  pageCount: number
}

/** Позиции пригодны только во вкладке и в исходном контексте выдачи. */
const positions = new Map<string, FeedPosition>()

export function saveFeedPosition(context: string, position: FeedPosition): void {
  positions.set(context, position)
}

export function takeFeedPosition(context: string): FeedPosition | undefined {
  const position = positions.get(context)
  positions.delete(context)
  return position
}

export function findFeedAnchor(
  position: FeedPosition,
  available: ReadonlySet<string>,
): string | undefined {
  if (available.has(position.anchorId)) return position.anchorId
  const index = position.orderedIds.indexOf(position.anchorId)
  if (index === -1) return undefined

  // При равном расстоянии выбираем следующую карточку в прежней выдаче.
  for (let distance = 1; distance < position.orderedIds.length; distance++) {
    const next = position.orderedIds[index + distance]
    if (next && available.has(next)) return next
    const previous = position.orderedIds[index - distance]
    if (previous && available.has(previous)) return previous
  }
  return undefined
}
