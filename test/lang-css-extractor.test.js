// The CSS/SCSS/LESS extractor is exercised directly through pass1 with a stub context, so the
// selector and import contract is pinned without building a whole repository graph.
import assert from 'node:assert/strict'
import test from 'node:test'
import LANG_CSS from '../src/graph/builder/lang-css.js'

function run(code, grammar, { resolves = () => 'resolved.css' } = {}) {
  const nodes = []
  const links = []
  const syms = []
  const selectorIndex = new Map()
  const imports = []
  LANG_CSS.pass1({
    grammar,
    code,
    fileRel: 'src/styles.css',
    nodeIds: new Set(),
    addNode: (node) => nodes.push(node),
    links,
    syms,
    selectorIndex,
    addImportEdge: (target) => imports.push(target),
    resolveHref: (_from, spec) => resolves(spec),
  })
  return { nodes, links, syms, selectorIndex, imports }
}

test('declares no tree-sitter grammar and reads source text directly', () => {
  assert.deepEqual(LANG_CSS.grammars, [])
  assert.equal(LANG_CSS.textOnly, true)
  assert.equal(LANG_CSS.isWeb, true)
  assert.deepEqual(LANG_CSS.exts, { '.css': 'css', '.scss': 'scss', '.less': 'less' })
})

test('captures class and id selectors with one-based lines', () => {
  const { syms, selectorIndex, links, nodes } = run('.card { color: red }\n#main { margin: 0 }\n', 'css')
  assert.deepEqual(syms.map((s) => [s.name, s.start]), [['.card', 1], ['#main', 2]])
  assert.deepEqual([...selectorIndex.keys()], ['.card', '#main'])
  assert.deepEqual([...selectorIndex.get('.card')], ['src/styles.css'])
  assert.equal(nodes.length, 2)
  assert.ok(links.every((l) => l.relation === 'contains' && l.source === 'src/styles.css'))
  assert.equal(nodes[0].source_location, 'L1')
})

test('ignores selectors that are not graph-addressable', () => {
  const source = [
    'div { margin: 0 }',
    'a:hover { color: red }',
    'input[type="text"] { border: 0 }',
    '*, ::before { box-sizing: border-box }',
    ':root { --tok: 1px }',
    '@font-face { font-family: X }',
    '',
  ].join('\n')
  assert.deepEqual(run(source, 'css').syms, [])
})

test('resolves nested SCSS, including the parent selector', () => {
  const source = [
    '.card {',
    '  &__title { font-weight: 700 }',
    '  .inner { color: blue }',
    '  @media (min-width: 600px) { .wide { display: flex } }',
    '}',
    '',
  ].join('\n')
  const { syms } = run(source, 'scss')
  assert.deepEqual(syms.map((s) => s.name), ['.card', '.card__title', '.inner', '.wide'])
})

test('captures @import, @use, and @forward as import edges', () => {
  const css = run('@import "a.css";\n@import url("b.css");\n', 'css')
  assert.equal(css.imports.length, 2)

  const scss = run('@use "./tokens" as t;\n@forward "./mixins";\n@import "legacy";\n', 'scss')
  assert.equal(scss.imports.length, 3)

  const less = run('@import "theme.less";\n', 'less')
  assert.equal(less.imports.length, 1)
})

test('drops imports that resolve to no file', () => {
  const { imports } = run('@use "sass:math";\n@import "./missing";\n', 'scss', { resolves: () => null })
  assert.deepEqual(imports, [])
})

test('a stylesheet the tokenizer rejects never sinks the build', () => {
  assert.doesNotThrow(() => run('.a { color: red', 'css'))
  assert.deepEqual(run('', 'css').syms, [])
})
