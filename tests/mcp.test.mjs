import assert from 'node:assert/strict';
import { describe, before, after, it } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = name => JSON.parse(readFileSync(join(root,'fixtures/expected',name),'utf8'));
const graphPath = join(root,'data/mock/knowledge.json');
const original = readFileSync(graphPath);

describe('actual MCP stdio server', { timeout: 30000 }, () => {
  const client = new Client({name:'regression-client',version:'1.0.0'});
  const transport = new StdioClientTransport({command:process.execPath,args:['--import',pathToFileURL(join(root,'tests/no-network.mjs')).href,join(root,'dist/server.js')],cwd:root,stderr:'pipe'});
  let stderr = '';
  before(async () => {
    const connection = client.connect(transport);
    transport.stderr?.on('data',chunk => { stderr += chunk.toString(); });
    await connection;
  });
  after(async () => {
    await client.close();
    assert.equal(stderr,'','server must not log payloads or use the network');
    assert.deepStrictEqual(readFileSync(graphPath),original,'read-only fixture');
  });
  async function call(name,args) {
    const result = await client.callTool({name,arguments:args},undefined,{timeout:3000});
    assert.deepStrictEqual(JSON.parse(result.content[0].text),result.structuredContent,'text/structured output agree');
    assert.equal(result.isError,!result.structuredContent.ok);
    return result.structuredContent;
  }
  it('advertises exactly four read-only tools and strict input/output schemas',async () => {
    const {tools} = await client.listTools();
    assert.deepStrictEqual(tools.map(t => t.name).sort(),['analyze_impact','find_coverage_gaps','get_traceability','search_knowledge']);
    for (const tool of tools) {
      assert.deepStrictEqual(tool.annotations,{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false});
      assert.equal(tool.inputSchema.additionalProperties,false);
      assert(tool.outputSchema);
    }
  });
  for (const file of readdirSync(join(root,'fixtures/expected')).filter(f => f.endsWith('.json')).sort()) {
    for (const c of fixture(file).cases) it(`golden: ${c.caseId}`,async () => {
      assert.deepStrictEqual(await call(c.tool,c.input),c.expected);
    });
  }
  const invalidCases = [
    ['analyze_impact',{nodeId:'MISSING'},'NOT_FOUND'],
    ['get_traceability',{nodeId:'MISSING'},'NOT_FOUND'],
    ['find_coverage_gaps',{featureId:'MISSING'},'NOT_FOUND'],
    ['find_coverage_gaps',{featureId:'REQ-001'},'INVALID_ARGUMENT'],
    ...[0,7,-1,1.5,'3'].map(maxDepth => ['analyze_impact',{nodeId:'REQ-001',maxDepth},'INVALID_ARGUMENT']),
    ['get_traceability',{nodeId:'REQ-001',maxDepth:7},'INVALID_ARGUMENT'],
    ['get_traceability',{nodeId:'REQ-001',edgeTypes:['IMPACTS','IMPACTS']},'INVALID_ARGUMENT'],
    ['search_knowledge',{query:'  '},'INVALID_ARGUMENT'],
    ['search_knowledge',{query:'x',types:['Unknown']},'INVALID_ARGUMENT'],
    ['search_knowledge',{query:'x',types:['Issue','Issue']},'INVALID_ARGUMENT'],
    ['search_knowledge',{query:'x',limit:51},'INVALID_ARGUMENT'],
    ['search_knowledge',{query:'x',offset:1001},'INVALID_ARGUMENT'],
    ['search_knowledge',{query:'x',path:'C:/secret'},'INVALID_ARGUMENT'],
    ['find_coverage_gaps',{includeBlocked:'true'},'INVALID_ARGUMENT'],
    ['find_coverage_gaps',{url:'https://invalid.example'},'INVALID_ARGUMENT'],
  ];
  invalidCases.forEach(([name,input,code],index) => it(`structured error ${index+1}: ${code}`,async () => {
    const result = await call(name,input);
    assert.equal(result.ok,false); assert.equal(result.error.code,code);
    assert.deepStrictEqual(Object.keys(result.error).sort(),['code','message']);
    assert(!result.error.message.includes(root));
  }));
  it('detects active blocked Features and Issues with reasons and evidence',async () => {
    const result = await call('find_coverage_gaps',{includeBlocked:true});
    assert.equal(result.ok,true);
    assert.deepStrictEqual(result.data.blocked.items.map(x => [x.node.id,x.reason,x.edges.map(e => e.id)]),[
      ['FEAT-002','BLOCKED_BY_UNRESOLVED_ISSUE',['EDGE-038']],
      ['ISS-004','BLOCKED_BY_UNRESOLVED_ISSUE',['EDGE-037']],
      ['ISS-005','BLOCKED_BY_UNRESOLVED_ISSUE',['EDGE-040']],
    ]);
    assert.equal(result.data.blocked.total,3);
    assert(!result.data.blocked.items.some(x => x.node.id === 'TC-009'));
  });
  it('scopes and paginates blockers without changing gap counts',async () => {
    const result = await call('find_coverage_gaps',{featureId:'FEAT-002',includeBlocked:true,limit:1,offset:1});
    assert.equal(result.data.blocked.total,2);
    assert.deepStrictEqual(result.data.blocked.items.map(x => x.node.id),['ISS-004']);
    assert.equal(result.data.blocked.nextOffset,null);
    assert.equal(result.data.total,1);
    assert.deepStrictEqual(result.data.gaps,[]);
  });
  it('provides source-backed verification points with actual requirement/spec links',async () => {
    const result = await call('get_traceability',{nodeId:'TC-001',maxDepth:2,edgeTypes:['DEFINES','IMPLEMENTS','VERIFIES'],includeEvidence:true});
    assert.equal(result.ok,true);
    assert.equal(result.data.evidence.basis,'RETURNED_SUBGRAPH');
    const requirement = result.data.evidence.requirements.find(r => r.requirementId === 'REQ-001');
    assert.deepStrictEqual(requirement.specIds,['SPEC-001']);
    assert.deepStrictEqual(requirement.issueIds,['ISS-001']);
    assert.deepStrictEqual(requirement.testCaseIds,['TC-001','TC-002']);
    assert.deepStrictEqual(requirement.missingReasons,[]);
    assert.deepStrictEqual(requirement.omittedLinkedNodeIds,[]);
    assert(requirement.verificationPoints.some(p => p.sourceNodeId === 'REQ-001' && p.text === '연속 인증 실패 5회에 계정을 잠근다'));
    for (const p of requirement.verificationPoints) assert.equal(p.text,result.data.nodes.find(n => n.id === p.sourceNodeId).description);
  });
  it('distinguishes nonexistent evidence from depth/filter omissions',async () => {
    const isolated = await call('get_traceability',{nodeId:'REQ-012',includeEvidence:true});
    assert.deepStrictEqual(isolated.data.evidence.requirements[0].missingReasons,['NO_ACTIVE_SPEC','NO_ACTIVE_TEST','NO_IMPLEMENTING_ISSUE']);
    assert.equal(isolated.data.evidenceStatus,'NO_LINKS');
    const filtered = await call('get_traceability',{nodeId:'REQ-001',edgeTypes:['IMPACTS'],maxDepth:1,includeEvidence:true});
    const r = filtered.data.evidence.requirements.find(r => r.requirementId === 'REQ-001');
    assert.deepStrictEqual(r.missingReasons,[]);
    assert.deepStrictEqual(r.omittedLinkedNodeIds,['ISS-001','SPEC-001','TC-001','TC-002']);
    assert.equal(filtered.data.evidenceStatus,'PARTIAL');
  });
  it('measures exact global gap precision/recall for each rule',async () => {
    const actual = await call('find_coverage_gaps',{});
    const expected = fixture('find_coverage_gaps.json').cases.find(c => c.caseId === 'coverage-global').expected;
    for (const reason of ['NO_ACTIVE_SPEC','NO_ACTIVE_TEST','NO_IMPLEMENTING_ISSUE']) {
      const truth = new Set(expected.data.gaps.filter(g => g.reasons.includes(reason)).map(g => g.requirement.id));
      const found = new Set(actual.data.gaps.filter(g => g.reasons.includes(reason)).map(g => g.requirement.id));
      const tp = [...found].filter(id => truth.has(id)).length;
      assert.equal(tp / found.size,1,`${reason} precision`); assert.equal(tp / truth.size,1,`${reason} recall`);
    }
  });
});
