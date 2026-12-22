// Four real MCP calls; summarize only returned fields, without an LLM.
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const client = new Client({ name: 'portfolio-demo', version: '1.0.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('../dist/server.js', import.meta.url))],
  stderr: 'inherit',
});
const scenarios = [
  {
    name: 'impact', tool: 'analyze_impact', input: { nodeId: 'SPEC-001', maxDepth: 3 },
    summarize: data => ({ rootId: data.rootId, impactCount: data.impacts.length, chainTarget: data.impacts.find(item => item.nodeId === 'TC-006') }),
  },
  {
    name: 'gaps', tool: 'find_coverage_gaps', input: {},
    summarize: data => ({ summary: data.summary, gaps: data.gaps.map(item => ({ requirementId: item.requirement.id, reasons: item.reasons })) }),
  },
  {
    name: 'blockers', tool: 'find_coverage_gaps', input: { includeBlocked: true },
    summarize: data => ({ blocked: { total: data.blocked.total, items: data.blocked.items.map(item => ({ nodeId: item.node.id, reason: item.reason, blockerIssueIds: item.blockerIssues.map(n => n.id), edgeIds: item.edges.map(e => e.id) })) } }),
  },
  {
    name: 'tc-evidence', tool: 'get_traceability',
    input: { nodeId: 'TC-001', maxDepth: 2, edgeTypes: ['DEFINES', 'IMPLEMENTS', 'VERIFIES'], includeEvidence: true },
    summarize: data => ({ rootId: data.rootId, evidenceStatus: data.evidenceStatus, evidence: data.evidence }),
  },
];
try {
  await client.connect(transport);
  await client.listTools();
  for (const scenario of scenarios) {
    const result = await client.callTool({ name: scenario.tool, arguments: scenario.input }, undefined, { timeout: 5000 });
    const response = result.structuredContent;
    if (result.isError || !response?.ok) throw new Error(`Demo failed: ${scenario.name}`);
    console.log(JSON.stringify({ scenario: scenario.name, tool: scenario.tool, input: scenario.input, outputSummary: scenario.summarize(response.data), meta: response.meta }, null, 2));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Demo failed');
  process.exitCode = 1;
} finally { await client.close(); }
