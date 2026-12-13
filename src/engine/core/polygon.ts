/** Every polygon function in one module, exposed as the `Poly` namespace by core/index.ts. */
export * from './poly';
export { triangulate } from './triangulate';
export { decompose } from './decompose';
export { boolean, difference, intersect, simplify, union, unionAll, xor } from './boolean';
