import type { GraphSnapshot } from '../domain/graph.js';

/** A single immutable, validated snapshot per call. No mutation or provider API leaks. */
export interface KnowledgeStore {
  getSnapshot(): Promise<GraphSnapshot>;
}
