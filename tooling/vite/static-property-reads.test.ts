import { describe, expect, it } from 'vitest'
import vm from 'node:vm'
import ts from 'typescript'
import { hasStaticImportCycle, poolStaticPropertyReads } from './static-property-reads'

const repeat = (value: string) => Array.from({ length: 12 }, () => value).join(',')
function equivalent(code: string) {
  const pooled = poolStaticPropertyReads(code)
  expect(pooled).toBeTruthy()
  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  vm.runInNewContext(code, before)
  vm.runInNewContext(pooled!, after)
  expect(JSON.stringify(after.output)).toBe(JSON.stringify(before.output))
  return pooled!
}
describe('static property string pooling', () => {
  it('preserves observable getter order and Proxy keys without renaming serialized keys', () => {
    equivalent(`const log=[];let count=0;const target={get propertyWithLongName(){return ++count}};
      const object=new Proxy(target,{get(t,k,r){log.push(k);return Reflect.get(t,k,r)}});
      globalThis.output=[${repeat('object.propertyWithLongName')},log,Object.keys(target),JSON.stringify(target)];`)
  })
  it('preserves method and tagged-template receivers', () => {
    equivalent(`const object={value:7,propertyWithLongName(){return this.value}};
      globalThis.output=[${repeat('object.propertyWithLongName()')},${repeat('object.propertyWithLongName`text`')}];`)
  })
  it('preserves nullish optional chains and short-circuit side effects', () => {
    equivalent(`let effects=0;const empty=null;const object={propertyWithLongName:()=>++effects};
      globalThis.output=[${repeat('empty?.propertyWithLongName(++effects).nested')},${repeat('object?.propertyWithLongName?.()')},effects];`)
  })
  it('preserves assignment, update and delete reference semantics', () => {
    equivalent(`const object={propertyWithLongName:0};globalThis.output=[${repeat('object.propertyWithLongName++')},
      object.propertyWithLongName+=2,delete object.propertyWithLongName,Object.keys(object)];`)
  })
  it('preserves super access, private fields and computed keys', () => {
    const pooled = equivalent(`class Base{get propertyWithLongName(){return 5}};
      class Child extends Base{#propertyWithLongName=9;read(){return [this.#propertyWithLongName,${repeat('super.propertyWithLongName')}]}};
      globalThis.output=new Child().read();`)
    expect(pooled).toContain('this.#propertyWithLongName')
  })
  it('handles comments, escaped names and Unicode property names', () => {
    equivalent(`const object={propertyWithLongName:3,длинноеИмяСвойства:5};
      globalThis.output=[${repeat('object /* comment */ . propertyWithLongName')},${repeat('object.\\u0070ropertyWithLongName')},${repeat('object.длинноеИмяСвойства')}];`)
  })
  it('avoids collisions across nested scopes and leaves directives first', () => {
    const pooled = equivalent(`"use strict";const $a=13;const object={propertyWithLongName:3};
      function read($b){return [$b,${repeat('object.propertyWithLongName')}]}globalThis.output=[$a,read(9)];`)
    expect(pooled.startsWith('"use strict";')).toBe(true)
    expect(pooled).not.toContain('const $a="propertyWithLongName"')
  })
  it('keeps import/export paths and prototype syntax literal and retains the exact key value', () => {
    const path = './propertyWithLongName.js'
    const code = `import object from '${path}';export{object};
      const record={propertyWithLongName:1,__proto__:null};export const result=[${repeat('object.propertyWithLongName')},record.__proto__];`
    const pooled = poolStaticPropertyReads(code)!
    expect(pooled).toContain(`from '${path}'`)
    expect(pooled).toContain('"propertyWithLongName"')
    expect(pooled).toMatch(/\[\$\w+\]:1,__proto__:null/)
    expect(pooled).toContain('record.__proto__')
    expect(pooled).toContain('export{object}')
  })
  it('preserves data-property order, descriptors, duplicate keys, spreads and prototypes', () => {
    equivalent(`let effects=0;const prototype={inherited:1};
      const rows=[${repeat('{propertyWithLongName:++effects, "escaped\\u004beyWithLongName":effects}')}];
      const record={__proto__:prototype,...rows[0],propertyWithLongName:99,other:2};
      globalThis.output=[rows, effects, Object.keys(record), Object.getOwnPropertyDescriptors(record),
      JSON.stringify(record),Object.getPrototypeOf(record)===prototype];`)
  })
  it('leaves shorthand, accessors, method names and computed expressions unchanged', () => {
    const pooled = equivalent(`let calls=0;const propertyWithLongName=7;
      const record={propertyWithLongName, get accessorWithLongName(){return ++calls},
      methodWithLongName(){return this.propertyWithLongName}, ['computedWithLongName']:9};
      const rows=[${repeat('{propertyWithLongName:7}')}];
      globalThis.output=[Object.keys(record),record.methodWithLongName(),record.accessorWithLongName,rows,calls];`)
    expect(pooled).toContain('{propertyWithLongName, get accessorWithLongName()')
    expect(pooled).toContain('methodWithLongName(){')
    expect(pooled).toContain("['computedWithLongName']")
  })
  it.each(['eval', '(eval)', '((eval))'])(
    'does not introduce bindings visible to direct %s',
    (callee) => {
      const code = `const object={propertyWithLongName:1};globalThis.output=[${repeat('object.propertyWithLongName')},${callee}('typeof $a')];`
      expect(poolStaticPropertyReads(code)).toBeNull()
    },
  )
  it('handles more aliases than a two-character namespace and skips non-savings', () => {
    const alphabet = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ']
    const occupied = [...alphabet, ...alphabet.flatMap((a) => alphabet.map((b) => a + b))]
    const code = `const ${occupied.map((suffix) => `$${suffix}=0`).join(',')};const object={};globalThis.output=[${repeat('object.propertyWithLongName')}];`
    const pooled = poolStaticPropertyReads(code)!
    expect(pooled).not.toContain('undefined=')
    expect(pooled).toContain('$aaa="propertyWithLongName"')
    const parsed = ts.createSourceFile('pooled.js', pooled, ts.ScriptTarget.Latest, true)
    expect(
      (parsed as ts.SourceFile & { parseDiagnostics: readonly unknown[] }).parseDiagnostics,
    ).toHaveLength(0)
    expect(poolStaticPropertyReads('const object={};object.short;')).toBeNull()
  })
})

describe('ESM initialization safety', () => {
  it('accepts a diamond DAG but excludes static cycles and unknown externals', () => {
    expect(
      hasStaticImportCycle('a', {
        a: { imports: ['b', 'c'] },
        b: { imports: ['d'] },
        c: { imports: ['d'] },
        d: { imports: [] },
      }),
    ).toBe(false)
    expect(hasStaticImportCycle('a', { a: { imports: ['b'] }, b: { imports: ['a'] } })).toBe(true)
    expect(hasStaticImportCycle('a', { a: { imports: ['external'] } })).toBe(true)
  })
})
