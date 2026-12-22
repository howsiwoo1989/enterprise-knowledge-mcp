// Offline fixture authoring only. No MCP handlers or external dependencies.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const id = (prefix, n) => `${prefix}-${String(n).padStart(3, '0')}`;
const nodes = [];
function node(prefix, type, n, title, description, status = 'active', tags = []) {
  const key = id(prefix, n);
  nodes.push({ id: key, type, title, description, status, tags, source: { provider: 'mock', externalId: key } });
}
['로그인', '권한 관리', '알림'].forEach((title, i) => {
  node('FEAT', 'Feature', i + 1, title, `합성 기능: ${title}`);
  node('SPEC', 'Spec', i + 1, `${title} 정책서`, `합성 기획서: ${title}의 동작 규칙`);
});
const requirements = [
  ['잠금 임계값', '연속 인증 실패 5회에 계정을 잠근다', ['auth', 'lock']],
  ['잠금 해제', '가상 대기 시간이 지나면 잠금을 해제한다', ['auth']],
  ['세션 만료', '가상 유휴 시간이 지나면 세션을 만료한다', ['auth']],
  ['세션 종료', '종료 요청 시 가상 세션을 폐기한다', ['auth']],
  ['역할 부여', '가상 역할을 자원에 부여한다', ['access']],
  ['권한 회수', '회수된 역할로 자원에 접근할 수 없다', ['access']],
  ['권한 확인', '접근 전에 가상 권한을 확인한다', ['access']],
  ['권한 감사', '권한 변경의 합성 이벤트를 기록한다', ['access']],
  ['알림 수신', '가상 이벤트 발생 시 알림을 표시한다', ['notice']],
  ['알림 중복 제거', '같은 가상 이벤트의 알림을 중복 표시하지 않는다', ['notice']],
  ['알림 보관', '가상 보관 기간이 지나면 알림을 숨긴다', ['notice']],
  ['분류 대기', '아직 기능과 연결되지 않은 합성 요구사항', ['orphan']],
];
requirements.forEach(([title, description, tags], i) => node('REQ', 'Requirement', i + 1, title, description, 'active', tags));
['인증 정책 구현', '세션 정책 구현', '역할 부여 구현', '권한 확인 구현', '알림 수신 구현', '알림 보관 구현'].forEach((title, i) =>
  node('ISS', 'Issue', i + 1, title, `합성 작업: ${title}`, i === 4 ? 'resolved' : i === 5 ? 'draft' : 'active'));
['임계값 경계 검증', '인증 실패 누적 검증', '대기 후 해제 검증', '유휴 만료 검증', '종료 요청 검증', '역할 부여 검증', '역할 회수 검증', '권한 확인 검증', '이벤트 표시 검증', '중복 이벤트 검증', '구형 보관 검증', '연결 대기 검증'].forEach((title, i) =>
  node('TC', 'TestCase', i + 1, title, `합성 테스트 정의: ${title}`, i === 10 ? 'retired' : i === 11 ? 'draft' : 'active'));
nodes.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const edges = [];
function edge(type, source, target, rationale) {
  edges.push({ id: id('EDGE', edges.length + 1), type, source, target, rationale });
}
for (let f = 1; f <= 3; f++) edge('DEFINES', id('FEAT', f), id('SPEC', f), '합성 기능의 기획서'); // 001~003
for (let r = 1; r <= 11; r++) edge('DEFINES', id('SPEC', Math.ceil(r / 4)), id('REQ', r), '합성 정책의 요구사항 정의'); // 004~014
[[1,1],[1,2],[2,3],[2,4],[3,5],[3,6],[4,7],[5,9],[6,10],[6,11]].forEach(([i,r]) =>
  edge('IMPLEMENTS', id('ISS', i), id('REQ', r), '합성 요구사항 구현 작업')); // 015~024
[[1,1],[2,1],[3,2],[4,3],[5,4],[6,5],[7,6],[8,7],[9,9],[10,10],[11,11],[7,5]].forEach(([t,r]) =>
  edge('VERIFIES', id('TC', t), id('REQ', r), '합성 요구사항 검증 정의')); // 025~036
edge('BLOCKS', 'ISS-003', 'ISS-004', '역할 부여 선행 작업이 권한 확인 작업을 차단'); // 037
edge('BLOCKS', 'ISS-003', 'FEAT-002', '역할 부여 선행 작업이 권한 기능을 차단'); // 038
edge('BLOCKS', 'ISS-005', 'TC-009', '해결된 차단 이력: 영향 분석에서는 제외'); // 039
edge('BLOCKS', 'ISS-006', 'ISS-005', '합성 후속 변경이 알림 작업을 차단'); // 040
edge('IMPACTS', 'REQ-001', 'ISS-001', '기획 변경이 인증 구현 작업에 전파'); // 041
edge('IMPACTS', 'ISS-001', 'TC-006', '인증 구현 변경 시 역할 부여 회귀 검증 필요'); // 042
edge('IMPACTS', 'REQ-001', 'REQ-002', '잠금 임계값 변경이 해제 정책에 영향'); // 043
edge('IMPACTS', 'REQ-002', 'REQ-001', '해제 정책 변경이 임계값 정책에 영향'); // 044 cycle
edge('IMPACTS', 'ISS-002', 'REQ-004', '세션 작업의 명시적 영향'); // 045
edge('IMPACTS', 'ISS-004', 'REQ-008', '권한 구현 변경이 감사 기록에 영향'); // 046
edge('IMPACTS', 'ISS-006', 'REQ-011', '알림 작업의 명시적 영향'); // 047
edge('IMPACTS', 'ISS-006', 'SPEC-003', '알림 작업 변경에 따른 기획서 검토'); // 048
const graph = { schemaVersion: '1.0', datasetVersion: 'synthetic-v2.0', projectId: 'SYNTH-QA', nodes, edges };
const nodeById = new Map(nodes.map(n => [n.id, n]));
const edgeById = new Map(edges.map(e => [e.id, e]));
const sorted = values => [...values].sort();
const E = n => id('EDGE', n);
const range = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
const meta = (warnings = []) => ({ schemaVersion: '1.0', datasetVersion: graph.datasetVersion, truncated: warnings.some(w => w !== 'FEATURE_SCOPE_EXCLUDES_ORPHANS'), warnings });
const success = (data, warnings = []) => ({ ok: true, data, meta: meta(warnings) });

// Hand-authored paths/edge sets below are the oracle. No graph traversal computes them.
function path(start, hops) {
  const nodeIds = [start], steps = [];
  for (const [n, direction, target] of hops) { steps.push({ edgeId: E(n), direction }); nodeIds.push(target); }
  return { nodeIds, steps };
}
function traversal(tool, start, routes, edgeNumbers, warnings = []) {
  const ids = sorted([start, ...Object.keys(routes)]);
  const paths = Object.entries(routes).map(([targetId, hops]) => ({ targetId, path: path(start, hops) }));
  const data = { rootId: start, nodes: ids.map(x => nodeById.get(x)), edges: edgeNumbers.map(n => edgeById.get(E(n))).sort((a,b) => a.id < b.id ? -1 : 1) };
  if (tool === 'analyze_impact') {
    data.impacts = paths.map(p => ({ nodeId: p.targetId, distance: p.path.steps.length, path: p.path })).sort((a,b) => a.distance - b.distance || (a.nodeId < b.nodeId ? -1 : 1));
    data.activeBlockerEdgeIds = data.edges.filter(e => e.type === 'BLOCKS' && ['active','draft'].includes(nodeById.get(e.source).status)).map(e => e.id);
  } else {
    data.paths = paths.sort((a,b) => a.targetId < b.targetId ? -1 : 1);
    data.evidenceStatus = warnings.length ? 'PARTIAL' : paths.length ? 'CONNECTED' : 'NO_LINKS';
  }
  return success(data, warnings);
}
const f = (n, target) => [n, 'forward', target];
const r = (n, target) => [n, 'reverse', target];
const specRoutes = {
  'REQ-001': [f(4,'REQ-001')], 'REQ-002': [f(5,'REQ-002')],
  'REQ-003': [f(6,'REQ-003')], 'REQ-004': [f(7,'REQ-004')],
  'ISS-001': [f(4,'REQ-001'), f(41,'ISS-001')],
  'TC-001': [f(4,'REQ-001'), r(25,'TC-001')],
  'TC-002': [f(4,'REQ-001'), r(26,'TC-002')],
  'TC-003': [f(5,'REQ-002'), r(27,'TC-003')],
  'TC-004': [f(6,'REQ-003'), r(28,'TC-004')],
  'TC-005': [f(7,'REQ-004'), r(29,'TC-005')],
  'TC-006': [f(4,'REQ-001'), f(41,'ISS-001'), f(42,'TC-006')],
};
const cycleRoutes = {
  'ISS-001': [f(41,'ISS-001')], 'REQ-002': [f(43,'REQ-002')],
  'TC-001': [r(25,'TC-001')], 'TC-002': [r(26,'TC-002')],
  'TC-003': [f(43,'REQ-002'), r(27,'TC-003')],
  'TC-006': [f(41,'ISS-001'), f(42,'TC-006')],
};
const blockedRoutes = {
  'FEAT-002': [f(38,'FEAT-002')], 'ISS-004': [f(37,'ISS-004')],
  'REQ-005': [f(19,'REQ-005')], 'REQ-006': [f(20,'REQ-006')],
  'SPEC-002': [f(38,'FEAT-002'), f(2,'SPEC-002')],
  'REQ-007': [f(37,'ISS-004'), f(21,'REQ-007')],
  'REQ-008': [f(37,'ISS-004'), f(46,'REQ-008')],
  'TC-006': [f(19,'REQ-005'), r(30,'TC-006')],
  'TC-007': [f(19,'REQ-005'), r(36,'TC-007')],
  'TC-008': [f(37,'ISS-004'), f(21,'REQ-007'), r(32,'TC-008')],
};
const traceRoutes = {
  'ISS-001': [r(15,'ISS-001')], 'SPEC-001': [r(4,'SPEC-001')],
  'TC-001': [r(25,'TC-001')], 'TC-002': [r(26,'TC-002')],
  'FEAT-001': [r(4,'SPEC-001'), r(1,'FEAT-001')],
  'REQ-002': [r(15,'ISS-001'), f(16,'REQ-002')],
  'REQ-003': [r(4,'SPEC-001'), f(6,'REQ-003')],
  'REQ-004': [r(4,'SPEC-001'), f(7,'REQ-004')],
};
const rules = ['SPEC_DEFINES_REQUIREMENT', 'TEST_VERIFIES_REQUIREMENT', 'ISSUE_IMPLEMENTS_REQUIREMENT'];
function gap(req, reasons, specIds, testIds, activeTests, issueIds) {
  return { requirement: nodeById.get(req), reasons, evidence: { checkedRules: rules, linkedSpecIds: specIds, activeSpecIds: specIds, linkedTestCaseIds: testIds, activeTestCaseIds: activeTests, linkedIssueIds: issueIds, implementingIssueIds: issueIds } };
}
const gap8 = gap('REQ-008', ['NO_ACTIVE_TEST','NO_IMPLEMENTING_ISSUE'], ['SPEC-002'], [], [], []);
const gap11 = gap('REQ-011', ['NO_ACTIVE_TEST'], ['SPEC-003'], ['TC-011'], [], ['ISS-006']);
const gap12 = gap('REQ-012', ['NO_ACTIVE_SPEC','NO_ACTIVE_TEST','NO_IMPLEMENTING_ISSUE'], [], [], [], []);
const globalSummary = { requirements:12, withActiveSpec:11, withActiveTest:9, withImplementingIssue:10, missingSpec:1, missingTest:3, missingImplementation:2, requirementsWithGaps:3 };
const coverage = (featureId, summary, gaps, total, nextOffset = null) => success({ scope:{featureId}, summary, gaps, total, nextOffset }, featureId ? ['FEATURE_SCOPE_EXCLUDES_ORPHANS'] : []);
const cases = [];
const add = (caseId, tool, input, expected) => cases.push({ caseId, tool, input, expected });
const req1 = nodeById.get('REQ-001'), req2 = nodeById.get('REQ-002');
add('search-lock-page-1', 'search_knowledge', { query:'잠금', types:['Requirement'], limit:1 }, success({items:[{node:req1,matchedFields:['title']}],total:2,nextOffset:1}));
add('search-lock-page-2', 'search_knowledge', { query:'잠금', types:['Requirement'], limit:1, offset:1 }, success({items:[{node:req2,matchedFields:['title','description']}],total:2,nextOffset:null}));
add('search-normalized-tag', 'search_knowledge', { query:' ＡＵＴＨ ', types:['Requirement'], statuses:['active'] }, success({items:[1,2,3,4].map(n => ({node:nodeById.get(id('REQ',n)),matchedFields:['tags']})),total:4,nextOffset:null}));
add('search-empty', 'search_knowledge', { query:'존재하지않는합성문구' }, success({items:[],total:0,nextOffset:null}));
add('impact-spec-chain', 'analyze_impact', {nodeId:'SPEC-001'}, traversal('analyze_impact','SPEC-001',specRoutes,[...range(4,7),15,16,...range(25,29),41,42,43,44]));
add('impact-depth-limit', 'analyze_impact', {nodeId:'SPEC-001',maxDepth:1}, traversal('analyze_impact','SPEC-001',Object.fromEntries(Object.entries(specRoutes).filter(([key]) => key.startsWith('REQ'))),[4,5,6,7,43,44],['DEPTH_LIMIT']));
add('impact-cycle', 'analyze_impact', {nodeId:'REQ-001',maxDepth:6}, traversal('analyze_impact','REQ-001',cycleRoutes,[15,16,25,26,27,41,42,43,44]));
add('impact-active-blockers', 'analyze_impact', {nodeId:'ISS-003'}, traversal('analyze_impact','ISS-003',blockedRoutes,[2,...range(8,11),19,20,21,30,31,32,36,37,38,46]));
add('impact-resolved-blocker', 'analyze_impact', {nodeId:'ISS-005'}, traversal('analyze_impact','ISS-005',{'REQ-009':[f(22,'REQ-009')],'TC-009':[f(22,'REQ-009'),r(33,'TC-009')]},[22,33]));
add('coverage-global', 'find_coverage_gaps', {}, coverage(null,globalSummary,[gap8,gap11,gap12],3));
add('coverage-page', 'find_coverage_gaps', {limit:1,offset:1}, coverage(null,globalSummary,[gap11],3,2));
add('coverage-feature', 'find_coverage_gaps', {featureId:'FEAT-002'}, coverage('FEAT-002',{requirements:4,withActiveSpec:4,withActiveTest:3,withImplementingIssue:3,missingSpec:0,missingTest:1,missingImplementation:1,requirementsWithGaps:1},[gap8],1));
add('coverage-complete-feature', 'find_coverage_gaps', {featureId:'FEAT-001'}, coverage('FEAT-001',{requirements:4,withActiveSpec:4,withActiveTest:4,withImplementingIssue:4,missingSpec:0,missingTest:0,missingImplementation:0,requirementsWithGaps:0},[],0));
add('trace-tc-evidence', 'get_traceability', {nodeId:'REQ-001',maxDepth:2,edgeTypes:['DEFINES','IMPLEMENTS','VERIFIES']}, traversal('get_traceability','REQ-001',traceRoutes,[1,...range(4,7),15,16,25,26],['DEPTH_LIMIT']));
add('trace-cycle', 'get_traceability', {nodeId:'REQ-001',maxDepth:6,edgeTypes:['IMPACTS']}, traversal('get_traceability','REQ-001',{'ISS-001':[f(41,'ISS-001')],'REQ-002':[f(43,'REQ-002')],'TC-006':[f(41,'ISS-001'),f(42,'TC-006')]},[41,42,43,44]));
add('trace-orphan', 'get_traceability', {nodeId:'REQ-012'}, traversal('get_traceability','REQ-012',{},[]));
add('trace-resolved-history', 'get_traceability', {nodeId:'ISS-005',edgeTypes:['BLOCKS']}, traversal('get_traceability','ISS-005',{'ISS-006':[r(40,'ISS-006')],'TC-009':[f(39,'TC-009')]},[39,40]));
const manifest = {
  datasetVersion:graph.datasetVersion,
  missingVerifiesRequirementIds:['REQ-008','REQ-012'],
  missingImplementsRequirementIds:['REQ-008','REQ-012'],
  retiredTestOnlyRequirementIds:['REQ-011'],
  missingActiveSpecRequirementIds:['REQ-012'],
  activeBlockerEdgeIds:[E(37),E(38),E(40)],
  inactiveBlockerEdgeIds:[E(39)],
  cycleEdgeIds:[E(43),E(44)],
  isolatedNodeIds:['REQ-012','TC-012'],
  impactChain:{nodeIds:['SPEC-001','REQ-001','ISS-001','TC-006'],edgeIds:[E(4),E(41),E(42)]},
  verificationChain:{nodeIds:['SPEC-001','REQ-001','TC-001'],edgeIds:[E(4),E(25)],directions:['forward','reverse']},
};
function write(relative, value) {
  const path = join(root, relative);
  mkdirSync(join(path,'..'), {recursive:true});
  writeFileSync(path, JSON.stringify(value,null,2)+'\n','utf8');
}
write('data/mock/knowledge.json',graph);
write('fixtures/edge-cases.json',manifest);
for (const tool of ['search_knowledge','analyze_impact','find_coverage_gaps','get_traceability'])
  write(`fixtures/expected/${tool}.json`, {fixtureVersion:'1.0',datasetVersion:graph.datasetVersion,comparison:'deep-equal-json-objects-unordered-arrays-ordered',cases:cases.filter(c => c.tool === tool)});
console.log(`Generated ${nodes.length} nodes, ${edges.length} edges, ${cases.length} golden cases.`);
