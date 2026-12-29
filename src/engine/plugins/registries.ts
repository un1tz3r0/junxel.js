import { ImporterRegistry, registerBuiltinImporters } from '../assets/importer';
import { Registry } from './registry';

/**
 * The engine's extension points by name (docs/SPEC.md §19). Those typed `unknown` are empty
 * until the milestone that uses them, which also gives them their real type.
 */
export function createRegistries() {
  const importers = new ImporterRegistry();
  registerBuiltinImporters(importers);
  return {
    importers,
    renderers: new Registry<unknown>('renderer'),
    postEffects: new Registry<unknown>('post effect'),
    cameraBehaviours: new Registry<unknown>('camera behaviour'),
    inputDevices: new Registry<unknown>('input device'),
    mapObjects: new Registry<unknown>('map object'),
    materials: new Registry<unknown>('material'),
    emitters: new Registry<unknown>('emitter'),
    affectors: new Registry<unknown>('affector'),
    brains: new Registry<unknown>('brain'),
    scripts: new Registry<unknown>('script'),
  };
}

export type Registries = Readonly<ReturnType<typeof createRegistries>>;
