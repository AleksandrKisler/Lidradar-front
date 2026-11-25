import { readdirSync } from 'node:fs'

/** Compact, injective build IDs; IDs only identify Vue's isolated CSS scope. */
export function componentIds(paths: readonly string[]) {
  const normalize = (path: string) => path.replaceAll('\\', '/')
  const names = [...new Set(paths.map(normalize))].sort()
  const ids = new Map(names.map((path, index) => [path, `l${index.toString(36)}`]))
  const owners = new Map<string, string>()
  return (
    path: string,
    source: string,
    production: boolean | undefined,
    hash: (s: string) => string,
  ) => {
    if (!production) return hash(path)
    const normalized = normalize(path)
    // External SFCs use a disjoint namespace and retain the default full hash.
    const id = ids.get(normalized) ?? `x${hash(path + source)}`
    const owner = owners.get(id)
    if (owner !== undefined && owner !== normalized) {
      throw new Error(`Vue scope collision: ${owner} / ${normalized}`)
    }
    owners.set(id, normalized)
    return id
  }
}

export function runtimeComponentIds(root: URL) {
  const paths = readdirSync(new URL('./src/', root), { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.vue'))
    .map((path) => `src/${path}`)
  return componentIds(paths)
}
