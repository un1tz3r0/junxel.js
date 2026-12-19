/**
 * Data model: entities, components, queries, systems, prefabs (docs/SPEC.md §4).
 */
export {
  type Entity,
  EntityAllocator,
  MAX_ENTITIES,
  NO_ENTITY,
  entityGeneration,
  entityIndex,
} from './entity';
export {
  assignDeep,
  componentByName,
  createValue,
  defineComponent,
  defineTag,
  type ComponentSerializer,
  type ComponentType,
  type ComponentValue,
  type Tag,
} from './component';
export { SparseSet } from './store';
export { Query, type ComponentValues, type QueryCallback, type QuerySource } from './query';
export {
  FRAME_PHASES,
  PHASES,
  TICK_PHASES,
  sortSystems,
  type Phase,
  type System,
  type SystemContext,
} from './system';
export { PrefabError, PrefabRegistry, type PrefabComponents, type PrefabDef } from './prefab';
export { World, type WorldEvents } from './world';
