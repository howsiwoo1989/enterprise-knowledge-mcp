import { z } from 'zod';

export const nodeTypes = ['Feature', 'Spec', 'Requirement', 'Issue', 'TestCase'] as const;
export const edgeTypes = ['DEFINES', 'IMPLEMENTS', 'VERIFIES', 'BLOCKS', 'IMPACTS'] as const;
export const statuses = ['draft', 'active', 'resolved', 'retired'] as const;
export const idSchema = z.string().min(1).max(100);
const text = z.string().max(4000);
export const nodeSchema = z.strictObject({
  id: idSchema, type: z.enum(nodeTypes), title: text.min(1), description: text,
  status: z.enum(statuses), tags: z.array(text).max(100).refine(a => new Set(a).size === a.length),
  source: z.strictObject({ provider: z.enum(['mock', 'jira', 'confluence', 'database']), externalId: text.min(1) }),
});
export const edgeSchema = z.strictObject({
  id: idSchema, type: z.enum(edgeTypes), source: idSchema, target: idSchema, rationale: text.min(1),
});
export const snapshotSchema = z.strictObject({
  schemaVersion: z.literal('1.0'), datasetVersion: text.min(1), projectId: text.min(1),
  nodes: z.array(nodeSchema).max(1000), edges: z.array(edgeSchema).max(5000),
}).superRefine((g, ctx) => {
  const ids = [...g.nodes, ...g.edges].map(x => x.id);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'Duplicate ID' });
  const nodes = new Map(g.nodes.map(n => [n.id, n]));
  const triples = new Set<string>();
  for (const n of g.nodes) {
    if (n.type !== 'Issue' && n.status === 'resolved') ctx.addIssue({ code: 'custom', message: 'Invalid status for node type' });
  }
  for (const e of g.edges) {
    const from = nodes.get(e.source)?.type, to = nodes.get(e.target)?.type;
    const permitted = {
      DEFINES: (from === 'Feature' && to === 'Spec') || (from === 'Spec' && to === 'Requirement'),
      IMPLEMENTS: from === 'Issue' && to === 'Requirement',
      VERIFIES: from === 'TestCase' && to === 'Requirement',
      BLOCKS: from === 'Issue' && (['Feature', 'Issue', 'Requirement', 'TestCase'] as unknown[]).includes(to),
      IMPACTS: from === 'Issue' || (from === 'Requirement' && (to === 'Requirement' || to === 'Issue')),
    };
    if (!from || !to || !permitted[e.type] || e.source === e.target) ctx.addIssue({ code: 'custom', message: 'Invalid edge reference or type' });
    const key = JSON.stringify([e.type, e.source, e.target]);
    if (triples.has(key)) ctx.addIssue({ code: 'custom', message: 'Duplicate relationship' });
    triples.add(key);
  }
});
export type KnowledgeNode = z.infer<typeof nodeSchema>;
export type KnowledgeEdge = z.infer<typeof edgeSchema>;
export type GraphSnapshot = z.infer<typeof snapshotSchema>;
export const compareIds = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export const byId = <T extends { id: string }>(a: T, b: T) => compareIds(a.id, b.id);
export const sortedIds = (values: Iterable<string>) => [...new Set(values)].sort(compareIds);
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
