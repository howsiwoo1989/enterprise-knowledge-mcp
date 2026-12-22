import { byId, compareIds, sortedIds, type GraphSnapshot, type KnowledgeEdge, type KnowledgeNode } from '../domain/graph.js';
import { failure, KnowledgeError } from '../domain/errors.js';
import type { KnowledgeStore } from '../ports/knowledge-store.js';
import { inputSchemas, responseSchema, type CoverageEvidence, type CoverageInput, type EvidencePath, type GapReason, type ImpactInput, type SearchInput, type ToolData, type ToolName, type TraceInput, type Warning } from '../tools/schemas.js';

export const MAX_RESULT_NODES = 100;
export const MAX_RESPONSE_BYTES = 1024 * 1024;
const normal = (s: string) => s.normalize('NFKC').toLowerCase();
type Meta = { schemaVersion: '1.0'; datasetVersion: string; truncated: boolean; warnings: Warning[] };
export type LogicalResponse = { ok: true; data: Record<string, unknown>; meta: Meta } | ReturnType<typeof failure>;

/** Request-local view prevents mixing snapshots when future adapters refresh data. */
class GraphView {
  readonly nodes: KnowledgeNode[];
  readonly edges: KnowledgeEdge[];
  readonly nodeMap: Map<string, KnowledgeNode>;
  constructor(readonly snapshot: GraphSnapshot) {
    this.nodes = [...snapshot.nodes].sort(byId);
    this.edges = [...snapshot.edges].sort(byId);
    this.nodeMap = new Map(this.nodes.map(n => [n.id, n]));
  }
  node(id: string) {
    const n = this.nodeMap.get(id);
    if (!n) throw new KnowledgeError('NOT_FOUND', 'Knowledge node was not found.');
    return n;
  }
  activeBlock(e: KnowledgeEdge) { return e.type === 'BLOCKS' && ['draft','active'].includes(this.node(e.source).status); }
  incoming(id: string, type: KnowledgeEdge['type']) { return sortedIds(this.edges.filter(e => e.target === id && e.type === type).map(e => e.source)); }
  evidence(id: string): CoverageEvidence {
    const linkedSpecIds = this.incoming(id, 'DEFINES');
    const linkedTestCaseIds = this.incoming(id, 'VERIFIES');
    const linkedIssueIds = this.incoming(id, 'IMPLEMENTS');
    return {
      checkedRules: ['SPEC_DEFINES_REQUIREMENT', 'TEST_VERIFIES_REQUIREMENT', 'ISSUE_IMPLEMENTS_REQUIREMENT'],
      linkedSpecIds, activeSpecIds: linkedSpecIds.filter(id => this.node(id).status === 'active'),
      linkedTestCaseIds, activeTestCaseIds: linkedTestCaseIds.filter(id => this.node(id).status === 'active'),
      linkedIssueIds, implementingIssueIds: linkedIssueIds.filter(id => this.node(id).status !== 'retired'),
    };
  }
}
function missing(e: CoverageEvidence): GapReason[] {
  const reasons: GapReason[] = [];
  if (!e.activeSpecIds.length) reasons.push('NO_ACTIVE_SPEC');
  if (!e.activeTestCaseIds.length) reasons.push('NO_ACTIVE_TEST');
  if (!e.implementingIssueIds.length) reasons.push('NO_IMPLEMENTING_ISSUE');
  return reasons;
}
function page<T>(items: T[], input: {limit?: number; offset?: number}) {
  const offset = input.offset ?? 0, end = offset + (input.limit ?? 20);
  return { items: items.slice(offset, end), total: items.length, nextOffset: end < items.length ? end : null };
}

export class KnowledgeService {
  constructor(private readonly store: KnowledgeStore) {}

  async execute(name: string, args: unknown): Promise<LogicalResponse> {
    try {
      if (!Object.hasOwn(inputSchemas, name)) throw new KnowledgeError('INVALID_ARGUMENT', 'Unknown tool.');
      const tool = name as ToolName;
      const validation = inputSchemas[tool].safeParse(args);
      if (!validation.success) throw new KnowledgeError('INVALID_ARGUMENT', 'Tool arguments do not match the input schema.');
      const view = new GraphView(await this.store.getSnapshot());
      let data: Record<string, unknown>;
      let warnings: Warning[] = [];
      switch (tool) {
        case 'search_knowledge': data = this.search(view, validation.data as SearchInput); break;
        case 'find_coverage_gaps': {
          const input = validation.data as CoverageInput;
          data = this.coverage(view, input);
          if (input.featureId) warnings = ['FEATURE_SCOPE_EXCLUDES_ORPHANS'];
          break;
        }
        case 'analyze_impact': {
          const result = this.traverse(view, validation.data as ImpactInput, false);
          data = result.data; warnings = result.warnings; break;
        }
        case 'get_traceability': {
          const input = validation.data as TraceInput;
          const result = this.traverse(view, input, true);
          data = result.data; warnings = result.warnings;
          if (input.includeEvidence) (data as ToolData<'get_traceability'>).evidence = this.traceEvidence(view, data as ToolData<'get_traceability'>);
          break;
        }
      }
      const response = {
        ok: true as const, data,
        meta: { schemaVersion: view.snapshot.schemaVersion, datasetVersion: view.snapshot.datasetVersion, truncated: warnings.some(w => w !== 'FEATURE_SCOPE_EXCLUDES_ORPHANS'), warnings },
      };
      // Validate complete output before it reaches the transport.
      responseSchema(tool).parse(response);
      return response;
    } catch (error) { return failure(error); }
  }

  private search(view: GraphView, input: SearchInput): ToolData<'search_knowledge'> {
    const query = normal(input.query);
    const results = view.nodes
      .filter(n => (!input.types || input.types.includes(n.type)) && (!input.statuses || input.statuses.includes(n.status)))
      .map(node => ({ node, matchedFields: (['title','description','tags'] as const).filter(field => {
        const values = field === 'tags' ? node.tags : [node[field]];
        return values.some(s => normal(s).includes(query));
      }) }))
      .filter(item => item.matchedFields.length);
    return page(results, input);
  }

  private coverage(view: GraphView, input: CoverageInput): ToolData<'find_coverage_gaps'> {
    let requirements = view.nodes.filter(n => n.type === 'Requirement' && n.status === 'active');
    let scopeIds: Set<string> | undefined;
    if (input.featureId) {
      if (view.node(input.featureId).type !== 'Feature') throw new KnowledgeError('INVALID_ARGUMENT', 'featureId must identify a Feature.');
      const specs = view.edges.filter(e => e.type === 'DEFINES' && e.source === input.featureId).map(e => e.target);
      const reqIds = new Set(view.edges.filter(e => e.type === 'DEFINES' && specs.includes(e.source)).map(e => e.target));
      requirements = requirements.filter(n => reqIds.has(n.id));
      // Include all states for scope membership; only active requirements enter coverage counts.
      scopeIds = new Set([input.featureId, ...specs, ...reqIds]);
      for (const e of view.edges) if (reqIds.has(e.target) && (e.type === 'IMPLEMENTS' || e.type === 'VERIFIES')) scopeIds.add(e.source);
    }
    const summary = { requirements: requirements.length, withActiveSpec: 0, withActiveTest: 0, withImplementingIssue: 0, missingSpec: 0, missingTest: 0, missingImplementation: 0, requirementsWithGaps: 0 };
    const gaps: ToolData<'find_coverage_gaps'>['gaps'] = [];
    for (const requirement of requirements) {
      const evidence = view.evidence(requirement.id), reasons = missing(evidence);
      if (evidence.activeSpecIds.length) summary.withActiveSpec++; else summary.missingSpec++;
      if (evidence.activeTestCaseIds.length) summary.withActiveTest++; else summary.missingTest++;
      if (evidence.implementingIssueIds.length) summary.withImplementingIssue++; else summary.missingImplementation++;
      if (reasons.length) gaps.push({ requirement, reasons, evidence });
    }
    summary.requirementsWithGaps = gaps.length;
    const result = page(gaps, input);
    const data: ToolData<'find_coverage_gaps'> = { scope: { featureId: input.featureId ?? null }, summary, gaps: result.items, total: result.total, nextOffset: result.nextOffset };
    if (input.includeBlocked) {
      const blockers = view.edges.filter(e => view.activeBlock(e) && (!scopeIds || scopeIds.has(e.target)));
      const items = sortedIds(blockers.map(e => e.target)).map(id => {
        const edges = blockers.filter(e => e.target === id);
        return { node: view.node(id), reason: 'BLOCKED_BY_UNRESOLVED_ISSUE' as const, blockerIssues: sortedIds(edges.map(e => e.source)).map(id => view.node(id)), edges };
      });
      data.blocked = page(items, input);
    }
    return data;
  }

  private traverse(view: GraphView, input: ImpactInput | TraceInput, trace: boolean): { data: ToolData<'analyze_impact'> | ToolData<'get_traceability'>; warnings: Warning[] } {
    view.node(input.nodeId);
    const selected = 'edgeTypes' in input ? input.edgeTypes : undefined;
    const edges = view.edges.filter(e => trace ? !selected || selected.includes(e.type) : e.type !== 'BLOCKS' || view.activeBlock(e));
    type Next = { id: string; edge: KnowledgeEdge; direction: 'forward' | 'reverse' };
    const adjacent = new Map<string, Next[]>();
    const add = (id: string, next: Next) => { const list = adjacent.get(id) ?? []; list.push(next); adjacent.set(id, list); };
    for (const edge of edges) {
      if (trace || edge.type !== 'VERIFIES') add(edge.source, { id: edge.target, edge, direction: 'forward' });
      if (trace || edge.type === 'VERIFIES') add(edge.target, { id: edge.source, edge, direction: 'reverse' });
    }
    for (const list of adjacent.values()) list.sort((a,b) => compareIds(a.id, b.id) || compareIds(a.edge.id,b.edge.id));
    const visited = new Set<string>([input.nodeId]);
    const paths = new Map<string, EvidencePath>([[input.nodeId, { nodeIds: [input.nodeId], steps: [] }]]);
    const queue = [input.nodeId], depth = input.maxDepth ?? 3;
    let nodeLimit = false;
    for (let index = 0; index < queue.length; index++) {
      const current = queue[index]!, path = paths.get(current)!;
      if (path.steps.length >= depth) continue;
      for (const next of adjacent.get(current) ?? []) {
        if (visited.has(next.id)) continue;
        if (visited.size >= MAX_RESULT_NODES) { nodeLimit = true; continue; }
        visited.add(next.id);
        paths.set(next.id, { nodeIds: [...path.nodeIds, next.id], steps: [...path.steps, { edgeId: next.edge.id, direction: next.direction }] });
        queue.push(next.id);
      }
    }
    const depthLimit = queue.some(id => paths.get(id)!.steps.length === depth && (adjacent.get(id) ?? []).some(next => !visited.has(next.id)));
    const warnings: Warning[] = [];
    if (depthLimit) warnings.push('DEPTH_LIMIT');
    if (nodeLimit) warnings.push('NODE_LIMIT');
    const returnedEdges = edges.filter(e => visited.has(e.source) && visited.has(e.target));
    const base = { rootId: input.nodeId, nodes: sortedIds(visited).map(id => view.node(id)), edges: returnedEdges };
    const targets = sortedIds([...visited].filter(id => id !== input.nodeId));
    if (trace) return { data: { ...base, paths: targets.map(targetId => ({ targetId, path: paths.get(targetId)! })), evidenceStatus: warnings.length ? 'PARTIAL' : targets.length ? 'CONNECTED' : 'NO_LINKS' }, warnings };
    return { data: { ...base, impacts: targets.map(nodeId => ({ nodeId, distance: paths.get(nodeId)!.steps.length, path: paths.get(nodeId)! })).sort((a,b) => a.distance - b.distance || compareIds(a.nodeId,b.nodeId)), activeBlockerEdgeIds: returnedEdges.filter(e => view.activeBlock(e)).map(e => e.id) }, warnings };
  }

  private traceEvidence(view: GraphView, data: ToolData<'get_traceability'>): NonNullable<ToolData<'get_traceability'>['evidence']> {
    const returned = new Set(data.nodes.map(n => n.id));
    return { basis: 'RETURNED_SUBGRAPH', requirements: data.nodes.filter(n => n.type === 'Requirement').map(requirement => {
      const global = view.evidence(requirement.id);
      const incoming = (type: KnowledgeEdge['type']) => sortedIds(data.edges.filter(e => e.target === requirement.id && e.type === type).map(e => e.source));
      const specIds = incoming('DEFINES'), issueIds = incoming('IMPLEMENTS'), testCaseIds = incoming('VERIFIES');
      const points = [requirement, ...testCaseIds.map(id => view.node(id)).filter(n => n.status === 'active')];
      return {
        requirementId: requirement.id, specIds, issueIds, testCaseIds,
        verificationPoints: points.filter(n => n.description.length > 0).map(n => ({ sourceNodeId: n.id, field: 'description' as const, text: n.description })),
        missingReasons: missing(global),
        // Include omitted IDs only: do not return hidden text outside the bounded subgraph.
        omittedLinkedNodeIds: sortedIds([...global.linkedSpecIds,...global.linkedIssueIds,...global.linkedTestCaseIds].filter(id => !returned.has(id) || !data.edges.some(e => e.source === id && e.target === requirement.id && ['DEFINES','IMPLEMENTS','VERIFIES'].includes(e.type)))),
      };
    }) };
  }
}
