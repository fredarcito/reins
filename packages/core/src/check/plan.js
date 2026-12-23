// What the plan really covers. A folder that was renamed or moved leaves its layer or domain without files, and a rule
// without files never fails: `check` has to say it, or it passes without having looked.
import { classifier } from './shared.js';

/**
 * @typedef {{ kind: 'layer' | 'domain', name: string, paths: string[] }} PlanPart
 * @typedef {object} PlanFit
 * @property {boolean} active     true when a rule that uses layers or domains is on
 * @property {number} covered     layers and domains with at least one file
 * @property {PlanPart[]} empty   the ones without files: nothing in them is checked
 */

/**
 * A file belongs to the first layer and the first domain whose paths match it, as in the rules: a part whose files all
 * belong to an earlier one is empty too.
 * @param {import('../config/index.js').Config} config
 * @param {string[]} files every file the adapters read
 * @returns {PlanFit}
 */
export function planFit(config, files) {
  const isOn = (ruleId) => Boolean(config.rules[ruleId]) && config.rules[ruleId].severity !== 'off';
  const layersOn = isOn('layer-direction');
  const domainsOn = isOn('domain-boundary');
  const belongsTo = classifier(config);
  const usedLayers = new Set(layersOn ? files.map((file) => belongsTo.layerIndex(file)) : []);
  const usedDomains = new Set(domainsOn ? files.map((file) => belongsTo.domain(file)) : []);
  const parts = [
    ...(layersOn ? config.layers.map((layer, index) => ({ kind: /** @type {const} */ ('layer'), ...layer, used: usedLayers.has(index) })) : []),
    ...(domainsOn ? config.domains.map((domain) => ({ kind: /** @type {const} */ ('domain'), ...domain, used: usedDomains.has(domain) })) : []),
  ];
  const empty = parts.filter((part) => !part.used).map(({ kind, name, paths }) => ({ kind, name, paths }));
  return { active: layersOn || domainsOn, covered: parts.length - empty.length, empty };
}
