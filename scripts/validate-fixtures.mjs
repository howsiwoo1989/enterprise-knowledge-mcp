// Offline reference checks only; does not start an MCP server or modify files.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root,path),'utf8').replace(/^\uFEFF/, '');
function jsonFiles(dir) {
  return readdirSync(join(root,dir),{withFileTypes:true}).flatMap(e => e.isDirectory() ? jsonFiles(`${dir}/${e.name}`) : e.name.endsWith('.json') ? [`${dir}/${e.name}`] : []);
}
const files = [...jsonFiles('data'),...jsonFiles('fixtures')];
const parsed = new Map(files.map(p => [p,JSON.parse(read(p))]));
const graph = parsed.get('data/mock/knowledge.json');
const schema = JSON.parse([...read('docs/ONTOLOGY.md').matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)][0][1]);

// Strict validator for the exact JSON Schema subset currently used in ONTOLOGY.
// Fail closed if a future schema introduces a keyword this validator cannot handle.
const supported = new Set(['$schema','title','$defs','$ref','type','additionalProperties','required','properties','const','enum','minLength','items','uniqueItems']);
function checkKeywords(s) {
  for (const key of Object.keys(s)) assert(supported.has(key),`Unsupported schema keyword: ${key}`);
  for (const sub of Object.values(s.properties ?? {})) checkKeywords(sub);
  for (const sub of Object.values(s.$defs ?? {})) checkKeywords(sub);
  if (s.items) checkKeywords(s.items);
  if (s.$ref) assert(/^#\/\$defs\/[^/]+$/.test(s.$ref) && schema.$defs[s.$ref.split('/').at(-1)],'Unsupported reference');
}
function validate(value,s,path='$') {
  if (s.$ref) return validate(value,schema.$defs[s.$ref.split('/').at(-1)],path);
  if (s.const !== undefined) assert.deepStrictEqual(value,s.const,`${path}: const`);
  if (s.enum) assert(s.enum.includes(value),`${path}: enum`);
  if (s.type === 'object') {
    assert(value !== null && typeof value === 'object' && !Array.isArray(value),`${path}: object`);
    for (const key of s.required ?? []) assert(Object.hasOwn(value,key),`${path}: missing ${key}`);
    for (const [key,v] of Object.entries(value)) {
      if (s.additionalProperties === false) assert(Object.hasOwn(s.properties ?? {},key),`${path}: extra ${key}`);
      if (s.properties?.[key]) validate(v,s.properties[key],`${path}.${key}`);
    }
  } else if (s.type === 'array') {
    assert(Array.isArray(value),`${path}: array`);
    if (s.uniqueItems) assert.equal(new Set(value.map(v => JSON.stringify(v))).size,value.length,`${path}: uniqueItems`);
    value.forEach((v,i) => validate(v,s.items,`${path}[${i}]`));
  } else if (s.type === 'string') {
    assert.equal(typeof value,'string',`${path}: string`);
    if (s.minLength !== undefined) assert([...value].length >= s.minLength,`${path}: minLength`);
  } else if (s.type) throw new Error(`Unsupported schema type ${s.type}`);
}
checkKeywords(schema);
function validateGraph(g) {
  validate(g,schema);
  assert(g.nodes.length <= 1000 && g.edges.length <= 5000,'snapshot size');
  const allIds = [...g.nodes,...g.edges].map(x => x.id);
  assert.equal(new Set(allIds).size,allIds.length,'duplicate ID');
  const nodes = new Map(g.nodes.map(n => [n.id,n]));
  const triples = new Set();
  for (const n of g.nodes) {
    assert(n.type === 'Issue' || n.status !== 'resolved','status/type');
    assert.equal(n.source.provider,'mock','synthetic provider');
    assert.equal(n.source.externalId,n.id,'synthetic external ID');
  }
  for (const e of g.edges) {
    assert(nodes.has(e.source) && nodes.has(e.target),`${e.id}: source/target (from/to) reference`);
    assert.notEqual(e.source,e.target,'self-reference');
    const from = nodes.get(e.source).type, to = nodes.get(e.target).type;
    const allowed = {
      DEFINES:(from === 'Feature' && to === 'Spec') || (from === 'Spec' && to === 'Requirement'),
      IMPLEMENTS:from === 'Issue' && to === 'Requirement',
      VERIFIES:from === 'TestCase' && to === 'Requirement',
      BLOCKS:from === 'Issue' && ['Feature','Issue','Requirement','TestCase'].includes(to),
      IMPACTS:(from === 'Issue') || (from === 'Requirement' && ['Requirement','Issue'].includes(to)),
    };
    assert(allowed[e.type],`${e.id}: relationship types`);
    const triple = JSON.stringify([e.type,e.source,e.target]);
    assert(!triples.has(triple),'duplicate relationship'); triples.add(triple);
  }
}
validateGraph(graph);
assert.equal(graph.nodes.length,36);
assert(graph.edges.length >= 45 && graph.edges.length <= 65);
const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const sortIds = a => [...a].sort(cmp);
const byId = new Map(graph.nodes.map(n => [n.id,n]));
const edgeById = new Map(graph.edges.map(e => [e.id,e]));
const reqs = graph.nodes.filter(n => n.type === 'Requirement' && n.status === 'active');
const incoming = (id,type) => sortIds([...new Set(graph.edges.filter(e => e.target === id && e.type === type).map(e => e.source))]);
const activeBlock = e => e.type === 'BLOCKS' && ['draft','active'].includes(byId.get(e.source).status);
const selectReq = predicate => sortIds(reqs.filter(predicate).map(n => n.id));
const manifest = parsed.get('fixtures/edge-cases.json');
assert.equal(manifest.datasetVersion,graph.datasetVersion);
assert.deepStrictEqual(selectReq(n => incoming(n.id,'VERIFIES').length === 0),manifest.missingVerifiesRequirementIds);
assert.deepStrictEqual(selectReq(n => incoming(n.id,'IMPLEMENTS').length === 0),manifest.missingImplementsRequirementIds);
assert.deepStrictEqual(selectReq(n => { const tests = incoming(n.id,'VERIFIES'); return tests.length > 0 && tests.every(t => byId.get(t).status === 'retired'); }),manifest.retiredTestOnlyRequirementIds);
assert.deepStrictEqual(selectReq(n => !incoming(n.id,'DEFINES').some(s => byId.get(s).status === 'active')),manifest.missingActiveSpecRequirementIds);
assert.deepStrictEqual(sortIds(graph.edges.filter(activeBlock).map(e => e.id)),manifest.activeBlockerEdgeIds);
assert.deepStrictEqual(sortIds(graph.edges.filter(e => e.type === 'BLOCKS' && !activeBlock(e)).map(e => e.id)),manifest.inactiveBlockerEdgeIds);
assert(graph.edges.some(e => activeBlock(e) && byId.get(e.target).type === 'Feature'));
assert(graph.edges.some(e => activeBlock(e) && byId.get(e.target).type === 'Issue'));
const cycle = manifest.cycleEdgeIds.map(id => edgeById.get(id));
assert.equal(cycle.length,2);
assert(cycle.every(e => e?.type === 'IMPACTS'));
assert.equal(cycle[0].source,cycle[1].target); assert.equal(cycle[0].target,cycle[1].source);
assert.deepStrictEqual(sortIds(graph.nodes.filter(n => !graph.edges.some(e => e.source === n.id || e.target === n.id)).map(n => n.id)),manifest.isolatedNodeIds);
function checkChain(chain) {
  assert.equal(chain.edgeIds.length,chain.nodeIds.length - 1);
  chain.edgeIds.forEach((id,i) => {
    const e = edgeById.get(id), reverse = chain.directions?.[i] === 'reverse';
    assert(e,`missing chain edge ${id}`);
    assert.equal(reverse ? e.target : e.source,chain.nodeIds[i]);
    assert.equal(reverse ? e.source : e.target,chain.nodeIds[i+1]);
  });
}
checkChain(manifest.impactChain); checkChain(manifest.verificationChain);
assert.deepStrictEqual(manifest.impactChain.nodeIds.map(id => byId.get(id).type),['Spec','Requirement','Issue','TestCase']);

// Synthetic provenance: content is authored in generate-fixtures.mjs, with no reads
// from connected services. Reject URLs, emails, phone-like strings in all payloads.
for (const [file,payload] of parsed) {
  const text = JSON.stringify(payload);
  assert(!/(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{2,3}[- ]\d{3,4}[- ]\d{4}\b)/i.test(text),`${file}: unexpected contact/URL`);
}

const success = (data,warnings=[]) => ({ok:true,data,meta:{schemaVersion:graph.schemaVersion,datasetVersion:graph.datasetVersion,truncated:warnings.some(w => w !== 'FEATURE_SCOPE_EXCLUDES_ORPHANS'),warnings}});
const normalize = s => s.normalize('NFKC').toLowerCase();
function search(input) {
  const query = normalize(input.query.trim());
  const all = graph.nodes.filter(n => (!input.types || input.types.includes(n.type)) && (!input.statuses || input.statuses.includes(n.status)))
    .map(node => ({node,matchedFields:['title','description','tags'].filter(key => (Array.isArray(node[key]) ? node[key] : [node[key]]).some(s => normalize(s).includes(query)))}))
    .filter(x => x.matchedFields.length).sort((a,b) => cmp(a.node.id,b.node.id));
  const offset = input.offset ?? 0, end = offset + (input.limit ?? 20);
  return success({items:all.slice(offset,end),total:all.length,nextOffset:end < all.length ? end : null});
}
function coverage(input) {
  let targets = reqs;
  if (input.featureId) {
    const specs = graph.edges.filter(e => e.type === 'DEFINES' && e.source === input.featureId).map(e => e.target);
    const scoped = new Set(graph.edges.filter(e => e.type === 'DEFINES' && specs.includes(e.source)).map(e => e.target));
    targets = reqs.filter(n => scoped.has(n.id));
  }
  const summary = {requirements:targets.length,withActiveSpec:0,withActiveTest:0,withImplementingIssue:0,missingSpec:0,missingTest:0,missingImplementation:0,requirementsWithGaps:0};
  const gaps = [];
  for (const requirement of targets) {
    const linkedSpecIds = incoming(requirement.id,'DEFINES'), activeSpecIds = linkedSpecIds.filter(id => byId.get(id).status === 'active');
    const linkedTestCaseIds = incoming(requirement.id,'VERIFIES'), activeTestCaseIds = linkedTestCaseIds.filter(id => byId.get(id).status === 'active');
    const linkedIssueIds = incoming(requirement.id,'IMPLEMENTS'), implementingIssueIds = linkedIssueIds.filter(id => byId.get(id).status !== 'retired');
    const reasons = [];
    for (const [values,present,missing,reason] of [[activeSpecIds,'withActiveSpec','missingSpec','NO_ACTIVE_SPEC'],[activeTestCaseIds,'withActiveTest','missingTest','NO_ACTIVE_TEST'],[implementingIssueIds,'withImplementingIssue','missingImplementation','NO_IMPLEMENTING_ISSUE']]) {
      if (values.length) summary[present]++; else { summary[missing]++; reasons.push(reason); }
    }
    if (reasons.length) gaps.push({requirement,reasons,evidence:{checkedRules:['SPEC_DEFINES_REQUIREMENT','TEST_VERIFIES_REQUIREMENT','ISSUE_IMPLEMENTS_REQUIREMENT'],linkedSpecIds,activeSpecIds,linkedTestCaseIds,activeTestCaseIds,linkedIssueIds,implementingIssueIds}});
  }
  gaps.sort((a,b) => cmp(a.requirement.id,b.requirement.id)); summary.requirementsWithGaps = gaps.length;
  const offset = input.offset ?? 0, end = offset + (input.limit ?? 20);
  return success({scope:{featureId:input.featureId ?? null},summary,gaps:gaps.slice(offset,end),total:gaps.length,nextOffset:end < gaps.length ? end : null},input.featureId ? ['FEATURE_SCOPE_EXCLUDES_ORPHANS'] : []);
}
function traverse(tool,input) {
  const trace = tool === 'get_traceability';
  const allowed = graph.edges.filter(e => trace ? !input.edgeTypes || input.edgeTypes.includes(e.type) : e.type !== 'BLOCKS' || activeBlock(e));
  const adjacent = id => allowed.flatMap(e => {
    const list = [];
    if (e.source === id && (trace || e.type !== 'VERIFIES')) list.push({id:e.target,edge:e,direction:'forward'});
    if (e.target === id && (trace || e.type === 'VERIFIES')) list.push({id:e.source,edge:e,direction:'reverse'});
    return list;
  }).sort((a,b) => cmp(a.id,b.id) || cmp(a.edge.id,b.edge.id));
  const paths = new Map([[input.nodeId,{nodeIds:[input.nodeId],steps:[]}]]);
  const queue = [input.nodeId];
  const maxDepth = input.maxDepth ?? 3;
  let nodeLimit = false;
  for (let index = 0; index < queue.length; index++) {
    assert(index < 100,'visit budget exceeded');
    const current = queue[index], path = paths.get(current);
    if (path.steps.length >= maxDepth) continue;
    for (const next of adjacent(current)) {
      if (paths.has(next.id)) continue;
      if (paths.size === 100) { nodeLimit = true; continue; }
      paths.set(next.id,{nodeIds:[...path.nodeIds,next.id],steps:[...path.steps,{edgeId:next.edge.id,direction:next.direction}]});
      queue.push(next.id);
    }
  }
  const depthLimit = queue.some(id => paths.get(id).steps.length === maxDepth && adjacent(id).some(next => !paths.has(next.id)));
  const warnings = [...(depthLimit ? ['DEPTH_LIMIT'] : []),...(nodeLimit ? ['NODE_LIMIT'] : [])];
  const data = {rootId:input.nodeId,nodes:sortIds(paths.keys()).map(id => byId.get(id)),edges:allowed.filter(e => paths.has(e.source) && paths.has(e.target)).sort((a,b) => cmp(a.id,b.id))};
  const targets = sortIds([...paths.keys()].filter(id => id !== input.nodeId));
  if (trace) {
    data.paths = targets.map(targetId => ({targetId,path:paths.get(targetId)}));
    data.evidenceStatus = warnings.length ? 'PARTIAL' : targets.length ? 'CONNECTED' : 'NO_LINKS';
  } else {
    data.impacts = targets.map(nodeId => ({nodeId,distance:paths.get(nodeId).steps.length,path:paths.get(nodeId)})).sort((a,b) => a.distance-b.distance || cmp(a.nodeId,b.nodeId));
    data.activeBlockerEdgeIds = data.edges.filter(activeBlock).map(e => e.id);
  }
  return success(data,warnings);
}
function validateEmbedded(value) {
  if (Array.isArray(value)) { value.forEach(validateEmbedded); return; }
  if (!value || typeof value !== 'object') return;
  if (Object.hasOwn(value,'id') && Object.hasOwn(value,'title')) {
    validate(value,schema.$defs.Node); assert.deepStrictEqual(value,byId.get(value.id),'embedded node');
  } else if (Object.hasOwn(value,'id') && Object.hasOwn(value,'rationale')) {
    validate(value,schema.$defs.Edge); assert.deepStrictEqual(value,edgeById.get(value.id),'embedded edge');
  }
  Object.values(value).forEach(validateEmbedded);
}
const tools = ['search_knowledge','analyze_impact','find_coverage_gaps','get_traceability'];
const caseIds = new Set(); let count = 0;
for (const tool of tools) {
  const fixture = parsed.get(`fixtures/expected/${tool}.json`);
  assert.equal(fixture.fixtureVersion,'1.0'); assert.equal(fixture.datasetVersion,graph.datasetVersion);
  assert.equal(fixture.comparison,'deep-equal-json-objects-unordered-arrays-ordered');
  assert(fixture.cases.length > 0);
  for (const c of fixture.cases) {
    assert.equal(c.tool,tool); assert(!caseIds.has(c.caseId),'duplicate case ID'); caseIds.add(c.caseId);
    validateEmbedded(c.expected);
    const actual = tool === 'search_knowledge' ? search(c.input) : tool === 'find_coverage_gaps' ? coverage(c.input) : traverse(tool,c.input);
    assert.deepStrictEqual(c.expected,actual,`${c.caseId}: golden output mismatch`);
    const data = c.expected.data;
    if (data.paths || data.impacts) {
      const nodeIds = new Set(data.nodes.map(n => n.id)), edgeIds = new Set(data.edges.map(e => e.id));
      for (const entry of data.paths ?? data.impacts) {
        const path = entry.path;
        assert.equal(new Set(path.nodeIds).size,path.nodeIds.length,'path cycle');
        assert.equal(path.nodeIds[0],data.rootId);
        assert.equal(path.nodeIds.at(-1),entry.targetId ?? entry.nodeId);
        assert(path.nodeIds.every(id => nodeIds.has(id)));
        assert(path.steps.every(s => edgeIds.has(s.edgeId)));
        checkChain({nodeIds:path.nodeIds,edgeIds:path.steps.map(s => s.edgeId),directions:path.steps.map(s => s.direction)});
      }
    }
    count++;
  }
}

// Negative probes ensure validation really rejects corrupt snapshots.
const probes = [
  g => { g.extra = true; },
  g => { g.nodes[0].title = ''; },
  g => { g.nodes[0].type = 'Unknown'; },
  g => { g.nodes[0].tags = ['x','x']; },
  g => { delete g.nodes[0].source; },
  g => { g.nodes[1].id = g.nodes[0].id; },
  g => { g.edges[0].id = g.nodes[0].id; },
  g => { g.edges[0].source = 'MISSING'; },
  g => { g.edges[0].target = 'MISSING'; },
  g => { g.edges[0].type = 'VERIFIES'; },
  g => { g.edges.push({...g.edges[0],id:'EDGE-999'}); },
  g => { g.nodes[0].status = 'resolved'; },
  g => { g.edges[0].target = g.edges[0].source; },
];
for (const mutate of probes) { const copy = structuredClone(graph); mutate(copy); assert.throws(() => validateGraph(copy)); }
const counts = (items,key) => Object.fromEntries(sortIds(new Set(items.map(x => x[key]))).map(type => [type,items.filter(x => x[key] === type).length]));
console.log(JSON.stringify({result:'PASS',jsonFiles:files.length,nodeCount:graph.nodes.length,edgeCount:graph.edges.length,nodesByType:counts(graph.nodes,'type'),edgesByType:counts(graph.edges,'type'),goldenCases:count,negativeProbes:probes.length,edgeCases:manifest},null,2));
