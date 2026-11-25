import { describe, expect, it } from 'vitest'
import { compileStyle } from '@vue/compiler-sfc'
import { pathToFileURL } from 'node:url'
import { readdirSync } from 'node:fs'
import { componentIds, runtimeComponentIds } from './scoped-component-ids'

const hash = (value: string) => `original-${value}`
describe('Vue scope identifiers', () => {
  it('is injective and independent of file traversal or transform order', () => {
    const paths = Array.from({ length: 300 }, (_, i) => `src/${i}.vue`)
    const first = componentIds(paths)
    const second = componentIds([...paths].reverse())
    const ids = paths.map((path) => first(path, '', true, hash))
    expect(new Set(ids).size).toBe(paths.length)
    expect(Math.max(...ids.map((id) => id.length))).toBe(3)
    for (const path of [...paths].reverse()) {
      expect(second(path, '', true, hash)).toBe(first(path, 'updated', true, hash))
    }
    expect(first('src\\0.vue', '', true, hash)).toBe(first('src/0.vue', '', true, hash))
  })
  it('preserves the default dev ID and isolates external scopes with collision rejection', () => {
    const id = componentIds(['src/a.vue'])
    expect(id('src/a.vue', 'source', false, hash)).toBe(hash('src/a.vue'))
    expect(id('src/a.vue', 'source', undefined, hash)).toBe(hash('src/a.vue'))
    expect(id('external.vue', 'source', true, () => 'l0')).toBe('xl0')
    expect(() => id('other.vue', 'source', true, () => 'l0')).toThrow('Vue scope collision')
  })
  it('changes only the scope token in scoped/deep/slotted styles', () => {
    const source =
      '.card { color: red } .card :deep(button) { width: 46px } :slotted(p) { margin: 0 }'
    const old = compileStyle({ source, filename: 'test.vue', id: 'data-v-a1b2c3d4', scoped: true })
    const next = compileStyle({ source, filename: 'test.vue', id: 'data-v-l0', scoped: true })
    expect(old.errors).toEqual([])
    expect(next.errors).toEqual([])
    expect(next.code.replaceAll('data-v-l0', 'data-v-a1b2c3d4')).toBe(old.code)
  })
  it('registers every runtime SFC without falling back to the external namespace', () => {
    const id = runtimeComponentIds(pathToFileURL(`${process.cwd()}/`))
    const paths = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((path) =>
      path.endsWith('.vue'),
    )
    const ids = paths.map((path) => id(`src/${path}`, '', true, hash))
    expect(paths.length).toBeGreaterThan(100)
    expect(new Set(ids).size).toBe(paths.length)
    for (const scope of ids) expect(scope).toMatch(/^l[0-9a-z]+$/)
  })
})
