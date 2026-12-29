/**
 * Plugin host and registries (docs/SPEC.md §19).
 */
export { Registry } from './registry';
export { createRegistries, type Registries } from './registries';
export {
  PluginHost,
  definePlugin,
  type Plugin,
  type PluginModule,
  type PluginSource,
} from './plugin';
