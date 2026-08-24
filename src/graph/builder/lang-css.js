// CSS / SCSS / LESS extractor (web reference graph, not a call graph — orchestrator skips pass 2 for it).
// Symbols: class/id selectors (indexed in selectorIndex so HTML class/id usage can reference the file).
// Imports: `@import`, and in SCSS also `@use` / `@forward`.
//
// Backed by weavatrix-parse rather than a tree-sitter grammar, which is why this module is textOnly and
// declares no grammar: the css WASM is no longer loaded for a repository that contains stylesheets.
// tree-sitter-wasms ships no SCSS grammar at all, so nested SCSS was previously under-captured; the
// parser resolves the parent selector, so `.card { &__title { … } }` now yields `.card__title` owned by
// `.card` instead of nothing. `@use`/`@forward` and `@import url("x.css")` were likewise invisible to the
// `(import_statement (string_value))` query and are captured now.
//
// Loaded via createRequire because weavatrix-parse publishes a CommonJS entry point, matching how
// internal-builder.langs.js loads its own native dependency.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { extract } = require("weavatrix-parse");

export default {
  family: "css",
  grammars: [],
  // The value is the weavatrix-parse language, not a tree-sitter grammar. LESS shares SCSS lexical rules.
  exts: { ".css": "css", ".scss": "scss", ".less": "less" },
  isWeb: true,
  textOnly: true,
  calls: "",
  heritage: [],

  pass1(ctx) {
    const { grammar, code, fileRel, addNode, links, nodeIds, syms, selectorIndex, addImportEdge, resolveHref } = ctx;
    const addSel = (label, line) => {
      const id = `${fileRel}#${label}@${line}`;
      if (nodeIds.has(id)) return;
      addNode({ id, label, file_type: "code", source_file: fileRel, source_location: `L${line}` });
      links.push({ source: fileRel, target: id, relation: "contains", confidence: "EXTRACTED" });
      syms.push({ id, name: label, start: line });
      let s = selectorIndex.get(label); if (!s) selectorIndex.set(label, (s = new Set())); s.add(fileRel);
    };

    let facts;
    // A stylesheet the tokenizer cannot ground must not sink the file node the builder already added.
    try { facts = extract(code, grammar); } catch { return; }

    // Only class and id selectors are graph-addressable; element, attribute, and pseudo selectors are not
    // reported as declarations, so nothing filters them out here.
    for (const declaration of facts.declarations) {
      if (declaration.kind === "selector") addSel(declaration.name, declaration.span.line);
    }
    for (const imported of facts.imports) {
      // Built-in Sass modules (`@use "sass:math"`) resolve to no file, which resolveHref reports by
      // returning nothing — the same path a broken relative href takes.
      const target = resolveHref(fileRel, imported.specifier);
      if (target) addImportEdge(target);
    }
  },
};
