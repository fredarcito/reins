// Reading JavaScript/TypeScript source as text, without a parser: only for the few places where the import graph
// is not enough (the next-server-client markers, re-export files).

/**
 * The source without its comments, strings kept as they are (they hold the module names). Not a full parser:
 * a regex literal containing a quote can confuse it, at worst up to the end of that line.
 * @param {string} source
 */
export function stripComments(source) {
  let out = '';
  let index = 0;
  const length = source.length;
  while (index < length) {
    const char = source[index];
    const nextChar = source[index + 1];
    if (char === '/' && nextChar === '/') {
      while (index < length && source[index] !== '\n') index++;
    } else if (char === '/' && nextChar === '*') {
      const end = source.indexOf('*/', index + 2);
      index = end === -1 ? length : end + 2;
      out += ' ';
    } else if (char === '"' || char === "'" || char === '`') {
      let close = index + 1;
      while (close < length && source[close] !== char && (char === '`' || source[close] !== '\n')) close += source[close] === '\\' ? 2 : 1;
      out += source.slice(index, close + 1);
      index = close + 1;
    } else {
      out += char;
      index++;
    }
  }
  return out;
}

const LOADER_CALL = /(?<![.\w$])(?:import|require)\s*\(\s*/g;

/**
 * The fixed start of every `import()`/`require()` whose path is computed from a string: a template with `${…}`
 * (`` import(`../locales/${locale}`) `` → `../locales/`) or a string followed by `+` (`require('./plugins/' + name)`
 * → `./plugins/`). dependency-cruiser drops these calls without a trace, so the files they load lose their edges.
 * A call whose argument doesn't start with a string (`import(url)`) is left out: nothing says it loads a repo file.
 * @param {string} source
 * @returns {string[]}
 */
export function computedImportPrefixes(source) {
  const code = stripComments(source);
  const prefixes = [];
  for (const match of code.matchAll(LOADER_CALL)) {
    const start = /** @type {number} */ (match.index) + match[0].length;
    const quote = code[start];
    if (quote !== '`' && quote !== '"' && quote !== "'") continue;
    let end = start + 1;
    while (end < code.length && code[end] !== quote) end += code[end] === '\\' ? 2 : 1;
    const body = code.slice(start + 1, end);
    if (quote === '`' && body.includes('${')) prefixes.push(body.slice(0, body.indexOf('${')));
    else if (/^\s*\+/.test(code.slice(end + 1))) prefixes.push(body);
  }
  return prefixes;
}
