import { describe, expect, it } from 'vitest'
import { readFeedPosition, saveFeedPosition } from '@/pages/radar/model/feed-position'

describe('возврат к позиции ленты D4', () => {
  it('отделяет организацию и query, сохраняя нулевую позицию', () => {
    saveFeedPosition('org-a', '/radar?severity=HIGH', 420)
    saveFeedPosition('org-a', '/radar', 0)
    expect(readFeedPosition('org-a', '/radar?severity=HIGH')).toBe(420)
    expect(readFeedPosition('org-a', '/radar')).toBe(0)
    expect(readFeedPosition('org-b', '/radar?severity=HIGH')).toBeUndefined()
    expect(readFeedPosition('org-a', '/radar?severity=LOW')).toBeUndefined()
  })
})
