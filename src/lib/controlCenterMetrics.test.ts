import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAlerts,
  buildCommunicationLogs,
  buildPerformanceMetrics,
  buildTaskRows,
  deriveAgentStatus,
  estimateAgentTokens,
  findFirstFailedAgent,
  findNextRunnableAgent,
  getRealAgentMetrics,
} from './controlCenterMetrics';
import { AgentId, AgentRunState, AuditLog, ResearchDocument, SEVEN_AGENTS } from '../types/research';

function makeAgent(agentId: AgentId, overrides: Partial<AgentRunState> = {}): AgentRunState {
  const def = SEVEN_AGENTS.find((a) => a.id === agentId)!;
  return {
    agentId,
    projectId: 'proj_1',
    ownerId: 'user_1',
    agentName: def.name,
    role: def.role,
    status: 'waiting',
    summary: '',
    outputData: {},
    errorMessage: '',
    durationMs: 0,
    attempt: 0,
    updatedAt: null,
    ...overrides,
  };
}

test('deriveAgentStatus returns running, completed, failed, needs_review, pending, and idle accurately', () => {
  const map = new Map<AgentId, AgentRunState>([
    ['lead', makeAgent('lead', { status: 'completed', summary: 'Done' })],
    ['literature', makeAgent('literature', { status: 'running', attempt: 1 })],
    ['data', makeAgent('data', { status: 'waiting' })],
    ['hypothesis', makeAgent('hypothesis', { status: 'waiting' })],
    ['experiment', makeAgent('experiment', { status: 'failed', errorMessage: 'Timeout' })],
    ['critic', makeAgent('critic', { status: 'revision_required', summary: 'Needs edit' })],
    ['report', makeAgent('report', { status: 'approved', summary: 'Signed off' })],
  ]);

  assert.equal(deriveAgentStatus(SEVEN_AGENTS[0], map.get('lead'), map).progress, 100);
  assert.equal(deriveAgentStatus(SEVEN_AGENTS[1], map.get('literature'), map).key, 'running');
  assert.equal(deriveAgentStatus(SEVEN_AGENTS[2], map.get('data'), map).key, 'pending');
  assert.equal(deriveAgentStatus(SEVEN_AGENTS[3], map.get('hypothesis'), map).key, 'idle');
  assert.equal(deriveAgentStatus(SEVEN_AGENTS[4], map.get('experiment'), map).key, 'failed');
  assert.equal(deriveAgentStatus(SEVEN_AGENTS[5], map.get('critic'), map).key, 'needs_review');
  assert.equal(deriveAgentStatus(SEVEN_AGENTS[6], map.get('report'), map).label, 'Completed · Approved');
});

test('getRealAgentMetrics returns exact counts from outputData and documents with zero fabricated values', () => {
  const lit = makeAgent('literature', {
    status: 'completed',
    outputData: {
      sources: [{ title: 'Paper A', url: 'https://a.example' }, { title: 'Paper B', url: 'https://b.example' }],
      researchGaps: ['Gap 1'],
    },
  });
  const docs: ResearchDocument[] = [
    {
      docId: 'd1',
      projectId: 'proj_1',
      ownerId: 'user_1',
      name: 'cohort.csv',
      fileType: 'csv',
      sizeBytes: 1200,
      rowCount: 120,
      columnNames: ['a', 'b'],
      extractedText: '',
      analysisMap: {},
      createdAt: null,
    },
  ];
  const litMetrics = getRealAgentMetrics('literature', lit, docs, []);
  assert.equal(litMetrics.primaryValue, '2');
  assert.equal(litMetrics.secondaryValue, '1');

  const dataMetrics = getRealAgentMetrics('data', makeAgent('data'), docs, []);
  assert.equal(dataMetrics.primaryValue, '120');
  assert.equal(dataMetrics.secondaryValue, '0');
});

test('buildAlerts surfaces failed agents, critic warnings, and missing CSV notice', () => {
  const map = new Map<AgentId, AgentRunState>([
    ['lead', makeAgent('lead', { status: 'failed', errorMessage: 'API error 429' })],
    [
      'critic',
      makeAgent('critic', {
        status: 'completed',
        outputData: {
          warnings: [{ severity: 'high', area: 'Leakage', issue: 'Target leak risk', recommendation: 'Split early' }],
        },
      }),
    ],
  ]);
  const alerts = buildAlerts(map, [], []);
  assert.ok(alerts.some((a) => a.severity === 'error' && a.message.includes('429')));
  assert.ok(alerts.some((a) => a.title.includes('Leakage')));
  assert.ok(alerts.some((a) => a.actionType === 'upload'));
});

test('buildTaskRows, buildCommunicationLogs, buildPerformanceMetrics, and resume/retry selectors work deterministically', () => {
  const map = new Map<AgentId, AgentRunState>([
    ['lead', makeAgent('lead', { status: 'completed', summary: 'Planned 6 subtasks', durationMs: 2400, attempt: 1, outputData: { subtasks: [{ agent: 'Literature', objective: 'Read papers' }] } })],
    ['literature', makeAgent('literature', { status: 'failed', errorMessage: 'Rate limit', attempt: 1 })],
    ['data', makeAgent('data', { status: 'waiting' })],
  ]);
  const logs: AuditLog[] = [
    {
      logId: 'l1',
      projectId: 'proj_1',
      ownerId: 'user_1',
      agentId: 'lead',
      action: 'Agent Completed',
      status: 'completed',
      detail: 'Decomposed brief',
      modelUsed: 'gemini-helium',
      createdAt: null,
    },
  ];

  const rows = buildTaskRows(map, 'Student Performance');
  assert.equal(rows.length, 7);
  assert.equal(rows[1].objective, 'Read papers');

  const comms = buildCommunicationLogs(map, logs);
  assert.ok(comms.some((c) => c.fromAgent === 'Lead' && c.toAgent.includes('Literature')));

  const perf = buildPerformanceMetrics(map, logs);
  assert.equal(perf[0].durationSec, 2.4);
  assert.ok(estimateAgentTokens(map.get('lead')) > 0);
  assert.equal(estimateAgentTokens(map.get('data')), 0);

  assert.equal(findFirstFailedAgent(map), 'literature');
  assert.equal(findNextRunnableAgent(map), 'literature');
});
