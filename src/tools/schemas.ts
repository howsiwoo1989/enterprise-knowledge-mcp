import { z } from 'zod';
import { edgeSchema, edgeTypes, idSchema, nodeSchema, nodeTypes, statuses } from '../domain/graph.js';

const unique = <T>(a: T[]) => new Set(a).size === a.length;
const limit = z.number().int().min(1).max(50).optional();
const offset = z.number().int().min(0).max(1000).optional();
const depth = z.number().int().min(1).max(6).optional();
export const inputSchemas = {
  search_knowledge: z.strictObject({ query: z.string().trim().min(1).max(200), types: z.array(z.enum(nodeTypes)).min(1).max(5).refine(unique).optional(), statuses: z.array(z.enum(statuses)).min(1).max(4).refine(unique).optional(), limit, offset }),
  analyze_impact: z.strictObject({ nodeId: idSchema, maxDepth: depth }),
  find_coverage_gaps: z.strictObject({ featureId: idSchema.optional(), limit, offset, includeBlocked: z.boolean().optional() }),
  get_traceability: z.strictObject({ nodeId: idSchema, maxDepth: depth, edgeTypes: z.array(z.enum(edgeTypes)).min(1).max(5).refine(unique).optional(), includeEvidence: z.boolean().optional() }),
};
export type ToolName = keyof typeof inputSchemas;
export type SearchInput = z.infer<typeof inputSchemas.search_knowledge>;
export type ImpactInput = z.infer<typeof inputSchemas.analyze_impact>;
export type CoverageInput = z.infer<typeof inputSchemas.find_coverage_gaps>;
export type TraceInput = z.infer<typeof inputSchemas.get_traceability>;
export const warningSchema = z.enum(['DEPTH_LIMIT', 'NODE_LIMIT', 'FEATURE_SCOPE_EXCLUDES_ORPHANS']);
export type Warning = z.infer<typeof warningSchema>;
export const pathSchema = z.strictObject({ nodeIds: z.array(idSchema).min(1).max(7), steps: z.array(z.strictObject({ edgeId: idSchema, direction: z.enum(['forward', 'reverse']) })).max(6) });
export type EvidencePath = z.infer<typeof pathSchema>;
export const gapReasonSchema = z.enum(['NO_ACTIVE_SPEC', 'NO_ACTIVE_TEST', 'NO_IMPLEMENTING_ISSUE']);
export type GapReason = z.infer<typeof gapReasonSchema>;
const ids = z.array(idSchema).max(1000);
export const coverageEvidenceSchema = z.strictObject({
  checkedRules: z.array(z.enum(['SPEC_DEFINES_REQUIREMENT', 'TEST_VERIFIES_REQUIREMENT', 'ISSUE_IMPLEMENTS_REQUIREMENT'])).length(3),
  linkedSpecIds: ids, activeSpecIds: ids, linkedTestCaseIds: ids, activeTestCaseIds: ids, linkedIssueIds: ids, implementingIssueIds: ids,
});
export type CoverageEvidence = z.infer<typeof coverageEvidenceSchema>;
const count = z.number().int().nonnegative();
const next = count.nullable();
const graphFields = { rootId: idSchema, nodes: z.array(nodeSchema).max(100), edges: z.array(edgeSchema).max(5000) };
export const dataSchemas = {
  search_knowledge: z.strictObject({ items: z.array(z.strictObject({ node: nodeSchema, matchedFields: z.array(z.enum(['title', 'description', 'tags'])).min(1).max(3) })).max(50), total: count, nextOffset: next }),
  analyze_impact: z.strictObject({ ...graphFields, impacts: z.array(z.strictObject({ nodeId: idSchema, distance: z.number().int().min(1).max(6), path: pathSchema })).max(99), activeBlockerEdgeIds: z.array(idSchema).max(5000) }),
  find_coverage_gaps: z.strictObject({
    scope: z.strictObject({ featureId: idSchema.nullable() }),
    summary: z.strictObject({ requirements: count, withActiveSpec: count, withActiveTest: count, withImplementingIssue: count, missingSpec: count, missingTest: count, missingImplementation: count, requirementsWithGaps: count }),
    gaps: z.array(z.strictObject({ requirement: nodeSchema, reasons: z.array(gapReasonSchema).min(1).max(3), evidence: coverageEvidenceSchema })).max(50), total: count, nextOffset: next,
    blocked: z.strictObject({ items: z.array(z.strictObject({ node: nodeSchema, reason: z.literal('BLOCKED_BY_UNRESOLVED_ISSUE'), blockerIssues: z.array(nodeSchema).max(1000), edges: z.array(edgeSchema).max(5000) })).max(50), total: count, nextOffset: next }).optional(),
  }),
  get_traceability: z.strictObject({ ...graphFields,
    paths: z.array(z.strictObject({ targetId: idSchema, path: pathSchema })).max(99), evidenceStatus: z.enum(['CONNECTED', 'NO_LINKS', 'PARTIAL']),
    evidence: z.strictObject({
      basis: z.literal('RETURNED_SUBGRAPH'),
      requirements: z.array(z.strictObject({
        requirementId: idSchema, specIds: ids, issueIds: ids, testCaseIds: ids,
        verificationPoints: z.array(z.strictObject({ sourceNodeId: idSchema, field: z.literal('description'), text: z.string().max(4000) })).max(101),
        missingReasons: z.array(gapReasonSchema).max(3),
        omittedLinkedNodeIds: ids,
      })).max(100),
    }).optional(),
  }),
};
export type ToolData<K extends ToolName> = z.infer<(typeof dataSchemas)[K]>;
export const metaSchema = z.strictObject({ schemaVersion: z.literal('1.0'), datasetVersion: z.string().min(1).max(4000), truncated: z.boolean(), warnings: z.array(warningSchema).max(3) });
export const errorResponseSchema = z.strictObject({ ok: z.literal(false), error: z.strictObject({ code: z.enum(['INVALID_ARGUMENT','NOT_FOUND','DATA_UNAVAILABLE','INTERNAL_ERROR','RESPONSE_TOO_LARGE']), message: z.string().max(4000) }) });
export function responseSchema<K extends ToolName>(tool: K) {
  return z.union([z.strictObject({ ok: z.literal(true), data: dataSchemas[tool], meta: metaSchema }), errorResponseSchema]);
}
