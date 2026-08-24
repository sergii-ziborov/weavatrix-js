# 0003 — Replacing web-tree-sitter with weavatrix-parse

**Status:** assessed, not started. This records what the graph builder actually
depends on, what a replacement would and would not buy, and where it is
blocked, so the decision is made against evidence rather than an estimate.

## What depends on tree-sitter today

The dependency is narrow at the top and wide at the bottom.

`src/graph/internal-builder.langs.js` is the only file that imports
`web-tree-sitter`. It owns parser init, lazy grammar loading, and the language
registry. `src/graph/parser-artifact-boundary.js` pins and trusts the WASM
artifacts.

Everything below it is coupled to the *concrete grammar*, not to the parser
API:

| Module | Lines | Couples to |
| --- | ---: | --- |
| `builder/lang-js.js` | 280 | `export_statement`, `statement_block`, `class_body`, `method_definition`, `class_heritage`, `call_expression`, `node.parent`, `field(node, "name")` |
| `builder/lang-rust.js` | 285 | Rust grammar node types, `lang-rust-calls.js` |
| `builder/lang-sql.js` | 247 | nothing — **no SQL grammar ships**, so it is regex-only |
| `builder/lang-python.js` | 225 | Python grammar node types |
| `builder/lang-java.js` | 202 | Java grammar node types, `lang-java-calls.js` |
| `builder/lang-go.js` | 132 | Go grammar node types, `go-receiver-resolution.js` |
| `builder/lang-solidity.js` | 117 | Solidity grammar node types |
| `builder/lang-csharp.js` | 38 | C# grammar node types |
| `builder/lang-css.js` | 28 | CSS grammar; **no SCSS grammar**, so nesting is approximated |
| `builder/lang-html.js` | 28 | HTML grammar node types |

The per-language modules also embed tree-sitter **Query** S-expressions, for
example `(call_expression function: (identifier) @callee)` and
`(class_heritage (identifier) @super)`.

## What it costs

`tree-sitter-wasms` ships 36 grammar WebAssembly modules totalling **49.4 MB**;
the builder loads 11 of them, **11.3 MB**, with `c_sharp` alone at 3.8 MB. The
`web-tree-sitter` runtime adds another 0.20 MB. Grammar loading had to be made
lazy specifically because compiling the heavy WASMs "cost seconds" — a tax the
code comments describe as one "a JS-only repo must never pay".

`weavatrix-parse` covers 25 languages in a single 0.62 MB native binding per
platform, with no WebAssembly, no grammar files, and no compile step at
startup.

## What maps cleanly

`weavatrix-parse` returns the facts these modules currently derive by walking
the tree:

| Hand-derived today | Provided directly |
| --- | --- |
| Exported-ness via a bounded climb to `export_statement` | `declaration.exported` |
| Enclosing class or module via a parent walk | `declaration.owner` |
| `class X extends Y` via a `class_heritage` query | `reference.kind === 'inherits'` |
| `foo()` via a `call_expression` query | `reference.kind === 'call'` |
| ESM / CJS / re-export handling per language | `imports[]` with `typeOnly`, `reexport`, and lossless `bindings` |
| Declaration head versus full body | `declaration.span` and `declaration.extent` |

Two of the sharpest edges in `lang-js.js` disappear with the tree. The file
documents that `node.parent` is O(depth) in web-tree-sitter, which made an
unbounded ancestor walk O(depth³) and "HUNG the build for minutes/hours on
deeply-nested / minified / bundled JS". Every hop cap and early-out written to
contain that becomes unnecessary when the facts arrive flat.

## What does not map, and blocks a full swap

`weavatrix-parse` deliberately does not build a syntax tree. There is no
`node.parent`, no `namedChildren`, no `childForFieldName`. That blocks:

1. **`weavatrix-refactor-js/src/engines/js-call-sites.js`.** `change_signature`
   needs per-argument byte ranges inside a call and the formal parameter list
   of a declaration, including spread detection. Facts carry
   `stringArguments` and `nameArguments`, not argument spans. This engine keeps
   needing a tree.
2. **Member visibility.** `lang-js.js` derives `private` / `protected` by
   matching the raw method text; facts do not expose modifiers.
3. **Anything that reasons about a node's shape** rather than its identity.

Path-alias resolution, barrel chasing, and dynamic-import bounding are graph
builder logic, not parser logic, and are unaffected either way.

## Conclusion

A full removal of `web-tree-sitter` from `weavatrix-js` is possible only if all
ten language modules move, and `weavatrix-refactor-js` would still need a tree
for `change_signature`. That is a large change to a published product whose
language parity is a release gate, so it is not a single step.

**The first step should be SQL and CSS/SCSS.** Those are the two languages
where tree-sitter contributes nothing today: no SQL grammar ships at all, so
`lang-sql.js` is 247 lines of regex, and there is no SCSS grammar, so nesting
is approximated. `weavatrix-parse` tokenizes all three properly and reports
`table`, `view`, `procedure`, and `selector` declarations. Replacing those two
modules is a strict improvement with no grammar-derived behaviour to regress,
and it proves the integration end to end before anything with parity risk is
touched.

## Not applicable: mcport

`mcport` is the tokio-free MCP stdio transport crate. It frames and moves
protocol messages and has no parsing concern of any kind, so there is nothing
for `weavatrix-parse` to replace there. Adding it would be a dependency without
a use.
