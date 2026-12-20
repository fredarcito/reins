// Runs SpannerCG's local (SQLite) index on a copy of impact-bench/app and asks, per case:
// file-level impact (file node), symbol-level impact (changed symbol, depth 1 and 3) and direct callers.
// Not part of reins' tests; needs a SpannerCG checkout outside this repo, no Google Cloud service:
//   git clone https://github.com/cloudspannerecosystem/spannercg && cd spannercg   (measured at b4f3013)
//   npm ci --ignore-scripts && npx tsc -p .   then copy src/db/*.sql, src/registry/*.sql and src/extraction/wasm/*.wasm into dist/
//   cp -R <this folder>/app /tmp/scg-app
//   SPANNERCG_NO_UPDATE_CHECK=1 node spannercg-driver.mjs <spannercg>/dist/index.js /tmp/scg-app <this folder>/cases.json
// argv: <spannercg dist/index.js> <app copy> <cases.json>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [distIndex, appDir, casesFile] = process.argv.slice(2);
const { CodeGraph } = await import(pathToFileURL(distIndex).href);
const { cases } = JSON.parse(readFileSync(casesFile, 'utf8'));
const SYMBOL_OF = { C06: 'Chart', C07: 'messages' };

const graph = await CodeGraph.init(appDir, { index: false });
const indexed = await graph.indexAll();
console.log('index:', JSON.stringify({ files: indexed.filesIndexed ?? indexed.files, nodes: indexed.nodesCreated, edges: indexed.edgesCreated, errors: indexed.errors?.length }));

const filesOf = async (subgraph, exclude) =>
  [...new Set([...subgraph.nodes.values()].map((node) => node.filePath))].filter((file) => file !== exclude).sort();

const out = [];
for (const benchCase of cases) {
  const nodes = await graph.getNodesInFile(benchCase.target);
  const fileNode = nodes.find((node) => node.kind === 'file');
  const wanted = SYMBOL_OF[benchCase.id] ? [SYMBOL_OF[benchCase.id]] : benchCase.changedSymbols;
  const symbolNodes = nodes.filter((node) => wanted.includes(node.name) && !['import', 'export', 'file'].includes(node.kind));
  const fileImpact = fileNode ? await filesOf(await graph.getImpactRadius(fileNode.id, 3), benchCase.target) : null;
  const symbolImpact = new Set();
  const symbolImpactDepth1 = new Set();
  const callers = new Set();
  for (const symbol of symbolNodes) {
    for (const file of await filesOf(await graph.getImpactRadius(symbol.id, 3), benchCase.target)) symbolImpact.add(file);
    for (const file of await filesOf(await graph.getImpactRadius(symbol.id, 1), benchCase.target)) symbolImpactDepth1.add(file);
    for (const { node } of await graph.getCallers(symbol.id, 1)) if (node.filePath !== benchCase.target) callers.add(node.filePath);
  }
  out.push({
    id: benchCase.id,
    symbols: symbolNodes.map((node) => `${node.kind}:${node.name}`),
    fileImpactDepth3: fileImpact,
    symbolImpactDepth1: [...symbolImpactDepth1].sort(),
    symbolImpactDepth3: [...symbolImpact].sort(),
    callers: [...callers].sort(),
  });
}
console.log(JSON.stringify(out, null, 2));
graph.close();
