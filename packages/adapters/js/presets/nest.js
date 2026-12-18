// Preset for a NestJS server. Layers come from Nest's file names, not folders: each module folder holds its own
// controller, service and entities, and is a domain.
// `reins init` uses `layers` as a starting point, keeps only the ones with files and orders them by their imports.
import { CONVENTIONS } from '../src/conventions.js';

export default {
  ...CONVENTIONS,
  description: 'NestJS server',

  layers: [
    { name: 'app', paths: ['src/main.ts', '**/*.module.ts'] },
    { name: 'controllers', paths: ['**/*.{controller,resolver,gateway}.ts', '**/*.{guard,interceptor,pipe,filter,middleware,decorator,strategy}.ts'] },
    { name: 'services', paths: ['**/*.service.ts'] },
    { name: 'data', paths: ['**/*.{entity,repository,schema,model,dto,interface}.ts', '**/{dto,entities,interfaces}/**'] },
  ],

  domains_from: ['src/modules/*'],
  // With no src/modules/, each folder of src/ is a module (src/user/, src/article/): folders with very few files,
  // such as src/config/, are left out.
  route_domains_from: ['src/*'],

  // Nest starts at main.ts; the CLI and the tests load the rest: never reported as orphans.
  entries: [
    'src/main.ts',
    '{bin,scripts}/**',
    '{,src/}{migrations,seeds}/**',
    '**/*.{test,spec,e2e-spec}.ts',
  ],
};
