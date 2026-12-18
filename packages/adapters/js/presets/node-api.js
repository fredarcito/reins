// Preset for a Node.js server (Express, Fastify, Koa, Hono…), plain JS or TypeScript, with or without src/: routes
// call controllers, controllers call services, services use the data layer. Nest has its own preset (`nest`).
// `reins init` uses `layers` as a starting point, keeps only the folders that exist and orders them by their imports.
import { CONVENTIONS } from '../src/conventions.js';

export default {
  ...CONVENTIONS,
  description: 'Node.js server (Express, Fastify, Koa, Hono)',

  layers: [
    { name: 'routes', paths: ['routes/**', 'src/routes/**', 'routers/**', 'src/routers/**'] },
    { name: 'controllers', paths: ['{controllers,handlers,middlewares,middleware,validations,validators}/**', 'src/{controllers,handlers,middlewares,middleware,validations,validators}/**'] },
    { name: 'services', paths: ['services/**', 'src/services/**', 'jobs/**', 'src/jobs/**'] },
    { name: 'data', paths: ['{models,repositories,db,database,entities,schemas}/**', 'src/{models,repositories,db,database,entities,schemas}/**'] },
    { name: 'shared', paths: ['{lib,utils,helpers,config,constants,types}/**', 'src/{lib,utils,helpers,config,constants,types}/**'] },
  ],

  domains_from: ['modules/*', 'src/modules/*', 'features/*', 'src/features/*'],
  // Replaces the default: a server's routes/v1 is an API version, not an area of the code.
  route_domains_from: [],

  // The process starts here, and scripts, migrations and seeds run on their own: never reported as orphans.
  entries: [
    '{,src/}{index,server,app,main}.{js,mjs,cjs,ts,mts,cts}',
    '{bin,scripts}/**',
    '{,src/}{migrations,seeds,seeders}/**',
    '**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts}',
  ],
};
