import ts from 'typescript'
import { minifySync } from 'rolldown/utils'
import type { Plugin } from 'vite'

/** Share property-name strings; observable property names and JSON keys never change. */
export function poolStaticPropertyReads(code: string): string | null {
  const source = ts.createSourceFile(
    'chunk.js',
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  )
  const groups = new Map<string, { start: number; end: number }[]>()
  const used = new Set<string>()
  let directEval = false
  function visit(node: ts.Node) {
    if (ts.isIdentifier(node)) {
      used.add(node.text)
      // Parenthesized (eval)(...) is also direct eval. Conservatively exclude
      // every eval identifier rather than relying on a particular call shape.
      if (node.text === 'eval') directEval = true
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text !== '__proto__'
    ) {
      const nodes = groups.get(node.name.text) ?? []
      nodes.push({ start: node.questionDotToken?.end ?? node.expression.end, end: node.name.end })
      groups.set(node.name.text, nodes)
    }
    // A computed constant key has the same name, order and descriptor as a
    // static data-property key. Methods/accessors/shorthand are left intact.
    // __proto__ must stay literal: its object-initializer semantics differ.
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      node.name.text !== '__proto__'
    ) {
      const nodes = groups.get(node.name.text) ?? []
      nodes.push({ start: node.name.getStart(source), end: node.name.end })
      groups.set(node.name.text, nodes)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  // Direct eval can observe newly introduced lexical names.
  if (directEval) return null
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
  let index = 0
  function nextName(): string {
    for (;;) {
      let value = index++
      let suffix = ''
      do {
        suffix = alphabet[value % alphabet.length] + suffix
        value = Math.floor(value / alphabet.length) - 1
      } while (value >= 0)
      const name = `$${suffix}`
      if (!used.has(name) && !code.includes(name)) {
        used.add(name)
        return name
      }
    }
  }
  const declarations: string[] = []
  const edits: { start: number; end: number; text: string }[] = []
  for (const [key, nodes] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
    if (nodes.length < 2 || key.length < 4) continue
    const name = nextName()
    const literal = JSON.stringify(key)
    const before = nodes.reduce(
      (size, node) => size + Buffer.byteLength(code.slice(node.start, node.end)),
      0,
    )
    const after = nodes.length * (name.length + 2) + name.length + Buffer.byteLength(literal) + 3
    if (before - after < 16) continue
    declarations.push(`${name}=${literal}`)
    nodes.forEach((node) => edits.push({ ...node, text: `[${name}]` }))
  }
  if (!edits.length) return null
  let insertion = source.statements[0]?.getStart(source) ?? 0
  for (const statement of source.statements) {
    if (
      ts.isImportDeclaration(statement) ||
      (ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression))
    )
      insertion = statement.end
    else break
  }
  edits.push({ start: insertion, end: insertion, text: `\nconst ${declarations.join(',')};\n` })
  const pooled = edits
    .sort((a, b) => b.start - a.start)
    .reduce(
      (result, edit) => result.slice(0, edit.start) + edit.text + result.slice(edit.end),
      code,
    )
  const parsed = ts.createSourceFile(
    'pooled.js',
    pooled,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  )
  if (
    (parsed as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics
      .length
  )
    throw new Error('Invalid static property pooling output')
  return pooled
}

/** Cyclic ESM imports can invoke exported functions before module constants initialize. */
export function hasStaticImportCycle(
  entry: string,
  chunks: Record<string, { imports: readonly string[] }>,
): boolean {
  const visiting = new Set<string>()
  const visited = new Set<string>()
  function walk(file: string): boolean {
    if (visiting.has(file)) return true
    if (visited.has(file)) return false
    // Unknown external dependencies may themselves import this module.
    const chunk = chunks[file]
    if (!chunk) return true
    visiting.add(file)
    if (chunk.imports.some(walk)) return true
    visiting.delete(file)
    visited.add(file)
    return false
  }
  return walk(entry)
}

export function staticPropertyReads(): Plugin {
  return {
    name: 'lidradar:static-property-reads',
    apply: 'build',
    enforce: 'post',
    renderChunk: {
      order: 'post',
      handler(code, chunk, options, meta) {
        // Development keeps the original private maps and native minification pipeline.
        if (options.sourcemap) return null
        const result = minifySync(chunk.fileName, code, {
          module: true,
          compress: { target: 'es2022' },
          mangle: true,
        })
        if (result.errors.length) throw new Error(JSON.stringify(result.errors))
        const pooled = hasStaticImportCycle(chunk.fileName, meta.chunks)
          ? null
          : poolStaticPropertyReads(result.code)
        return { code: pooled ?? result.code, map: null }
      },
    },
  }
}
