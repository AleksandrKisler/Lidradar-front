import { describe, expect, it } from 'vitest'
import {
  findFeedAnchor,
  saveFeedPosition,
  takeFeedPosition,
} from '@/pages/radar/model/feed-position'

const position = {
  anchorId: 'B',
  anchorTop: 18,
  scrollTop: 420,
  orderedIds: ['A', 'B', 'C', 'D'],
  pageCount: 2,
}

describe('возврат к позиции ленты D4', () => {
  it('использует сохранённую позицию один раз и только в исходном контексте', () => {
    const context = 'actor-a/org-a/HIGH'
    saveFeedPosition(context, position)
    for (const other of ['actor-b/org-a/HIGH', 'actor-a/org-b/HIGH', 'actor-a/org-a/LOW']) {
      expect(takeFeedPosition(other)).toBeUndefined()
    }
    expect(takeFeedPosition(context)).toEqual(position)
    expect(takeFeedPosition(context)).toBeUndefined()
  })

  it('выбирает ближайшую карточку в прежней выдаче, начиная со следующей', () => {
    expect(findFeedAnchor(position, new Set(['C', 'A', 'B']))).toBe('B')
    expect(findFeedAnchor(position, new Set(['C', 'A']))).toBe('C')
    expect(findFeedAnchor(position, new Set(['D', 'A']))).toBe('A')
    expect(findFeedAnchor(position, new Set(['new']))).toBeUndefined()
  })
})
