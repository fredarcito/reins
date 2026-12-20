// Which exports of a file carry a change to what it imports from another file: the second hop of
// `reins impact --export`. Parses only the files asked about, with the TypeScript parser (no program, no type
// checking). A top-level declaration that mentions an affected binding is affected, then every declaration that
// mentions an affected one, until nothing changes. Shadowing is not tracked, so the answer can be broader than
// needed, never narrower; anything it can't follow (a top-level statement that isn't a declaration and mentions an
// affected binding) makes the answer null: every export.
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { lastAnalysis } from './graph.js';

const SCRIPT_KINDS = { '.ts': 'TS', '.mts': 'TS', '.cts': 'TS', '.tsx': 'TSX', '.js': 'JS', '.mjs': 'JS', '.cjs': 'JS', '.jsx': 'JSX' };

/** @type {Promise<any> | null} */
let typescriptModule = null;
/** The `typescript` package, or null when the repo doesn't have it (plain JS repos may not). */
function loadTypeScript() {
  typescriptModule ??= import('typescript').then((module) => module.default ?? module).catch(() => null);
  return typescriptModule;
}

/**
 * What the file's imports and re-exports bind from the target.
 * @param {any} ts
 * @param {any} sourceFile
 * @param {(spec: string) => ((name: string) => boolean) | null} reaches for an import specifier, a test "is this
 *   export of that module one of the changed exports of the target", or null when the module doesn't reach it
 * @param {string[]} names the changed exports of the target
 */
function bindingsFromTarget(ts, sourceFile, reaches, names) {
  /** @type {Set<string>} local names bound to a changed export */
  const affected = new Set();
  /** @type {Map<string, (member: string) => boolean>} namespace bindings: which members are changed exports */
  const namespaces = new Map();
  /** @type {Set<string>} names this file re-exports from the target (`export *` passes the changed names through) */
  const reexported = new Set();
  for (const statement of sourceFile.statements) {
    const spec = statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : null;
    const isChanged = spec ? reaches(spec) : null;
    if (!isChanged) continue;
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (!clause) continue;
      if (clause.name && isChanged('default')) affected.add(clause.name.text);
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, isChanged);
      else if (bindings) {
        for (const element of bindings.elements) if (isChanged((element.propertyName ?? element.name).text)) affected.add(element.name.text);
      }
    } else if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (!clause) {
        for (const name of names) if (name !== 'default' && isChanged(name)) reexported.add(name);
      } else if (ts.isNamespaceExport(clause)) {
        reexported.add(clause.name.text);
      } else {
        for (const element of clause.elements) if (isChanged((element.propertyName ?? element.name).text)) reexported.add(element.name.text);
      }
    }
  }
  return { affected, namespaces, reexported };
}

/** Names a top-level statement declares (functions, classes, variables, types, enums); `default` for an anonymous
 * `export default function () {}` or class. */
function declaredNames(ts, statement) {
  if (ts.isVariableStatement(statement)) {
    const names = [];
    const collect = (binding) => {
      if (ts.isIdentifier(binding)) names.push(binding.text);
      else for (const element of binding.elements) if (!ts.isOmittedExpression(element)) collect(element.name);
    };
    for (const declaration of statement.declarationList.declarations) collect(declaration.name);
    return names;
  }
  if (statement.name && ts.isIdentifier(statement.name)) return [statement.name.text];
  return hasModifier(ts, statement, ts.SyntaxKind.DefaultKeyword) ? ['default'] : [];
}

const hasModifier = (ts, statement, kind) => Boolean(statement.modifiers?.some((modifier) => modifier.kind === kind));

/**
 * The exports of one parsed file that carry a change, or null when it can't tell.
 * @param {any} ts
 * @param {any} sourceFile
 * @param {(spec: string) => ((name: string) => boolean) | null} reaches
 * @param {string[]} names the changed exports of the target (for `export *` pass-through)
 * @returns {string[] | null}
 */
function carriedExports(ts, sourceFile, reaches, names) {
  const { affected, namespaces, reexported } = bindingsFromTarget(ts, sourceFile, reaches, names);
  const carried = new Set(reexported);

  /** Does `node` mention an affected binding, a changed member of a namespace, or load the target dynamically? */
  const mentions = (node) => {
    let found = false;
    const visit = (child) => {
      if (found) return;
      if (ts.isIdentifier(child)) {
        if (affected.has(child.text)) found = true;
        else if (namespaces.has(child.text)) {
          const parent = child.parent;
          const member = parent && (ts.isPropertyAccessExpression(parent) ? parent.expression === child && parent.name.text : ts.isQualifiedName(parent) ? parent.left === child && parent.right.text : null);
          found = member ? /** @type {(member: string) => boolean} */ (namespaces.get(child.text))(member) : true; // used whole: any member
        }
        return;
      }
      if (ts.isCallExpression(child) && child.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const argument = child.arguments[0];
        if (argument && ts.isStringLiteralLike(argument) && reaches(argument.text)) {
          found = true;
          return;
        }
      }
      ts.forEachChild(child, visit);
    };
    visit(node);
    return found;
  };

  const statements = sourceFile.statements.filter((statement) => !ts.isImportDeclaration(statement) && !(ts.isExportDeclaration(statement) && statement.moduleSpecifier));
  const tainted = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const statement of statements) {
      if (tainted.has(statement) || !mentions(statement)) continue;
      const declared = declaredNames(ts, statement);
      const isExportList = ts.isExportDeclaration(statement) || ts.isExportAssignment(statement);
      if (!declared.length && !isExportList) return null; // module-level code that uses the change: every export
      tainted.add(statement);
      for (const name of declared) if (!affected.has(name)) {
        affected.add(name);
        changed = true;
      }
    }
  }

  for (const statement of statements) {
    if (ts.isExportAssignment(statement)) {
      if (tainted.has(statement)) carried.add('default');
    } else if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) if (affected.has((element.propertyName ?? element.name).text)) carried.add(element.name.text);
    } else if (tainted.has(statement) && hasModifier(ts, statement, ts.SyntaxKind.ExportKeyword)) {
      if (hasModifier(ts, statement, ts.SyntaxKind.DefaultKeyword)) carried.add('default');
      else for (const name of declaredNames(ts, statement)) carried.add(name);
    }
  }
  return [...carried].sort();
}

/**
 * For each request, the exports of `file` that carry a change to the exports `names` of `target`.
 * Needs the graph of the same repo built first in this process (import specifiers and barrels).
 * @param {string} repoPath
 * @param {{ file: string, target: string, names: string[] }[]} requests
 * @returns {Promise<{ file: string, target: string, exports: string[] | null }[]>}
 */
export async function exportsCarrying(repoPath, requests) {
  const root = realpathSync(path.resolve(repoPath));
  const analysis = lastAnalysis.get(root);
  const ts = await loadTypeScript();
  return requests.map((request) => {
    const kind = SCRIPT_KINDS[path.extname(request.file)];
    if (!analysis || !ts || !kind) return { ...request, exports: null };
    let source;
    try {
      source = readFileSync(path.join(root, request.file), 'utf8');
    } catch {
      return { ...request, exports: null };
    }
    const specs = analysis.specs.get(request.file) ?? new Map();
    /** @type {(spec: string) => ((name: string) => boolean) | null} */
    const reaches = (spec) => {
      const module = specs.get(spec);
      if (!module) return null;
      if (module === request.target) return (name) => request.names.includes(name);
      if (!analysis.barrels.has(module)) return null;
      return (name) => {
        const reached = analysis.resolveName(module, name);
        return Boolean(reached && reached.file === request.target && request.names.includes(reached.name));
      };
    };
    const sourceFile = ts.createSourceFile(request.file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind[kind]);
    return { ...request, exports: carriedExports(ts, sourceFile, reaches, request.names) };
  });
}
