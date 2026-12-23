import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeProjectProgress,
  computeWorkspaceOverview,
  filterWorkspaceProjects,
  getWorkspaceMeta,
  isMilestoneOverdue,
  mergeWorkspaceMeta,
} from './workspaceEngine.ts';
import type { AgentRunState, AuditLog, ResearchDocument, ResearchProject } from '../types/research.ts';

const baseProject: ResearchProject = {
  projectId: 'proj-1',
  ownerId: 'user-1',
  title: 'AI Tumor Detection',
  researchQuestion: 'Does CNN transfer learning improve MRI tumor classification accuracy?',
  objectives: 'Compare baseline vs ResNet on balanced MRI slices.',
  constraints: 'Must run within 8GB VRAM.',
  domain: 'Biomedical AI',
  status: 'completed',
  targetVariable: 'label',
  predictorVariables: ['entropy', 'contrast'],
  revisionCount: 2,
  humanApproved: false,
  reportTitle: 'AI Tumor Detection Report',
  reportMarkdown: 'Abstract findings and methodology overview across MRI slices.',
  humanNotes: '',
  isDemo: false,
  createdAt: null,
  updatedAt: null,
};

function makeAgent(agentId: AgentRunState['agentId'], status: AgentRunState['status'], outputData: Record<string, unknown> = {}): AgentRunState {
  return {
    agentId,
    projectId: 'proj-1',
    ownerId: 'user-1',
    agentName: agentId,
    role: '',
    status,
    summary: '',
    outputData,
    errorMessage: '',
    durationMs: 0,
    attempt: 1,
    updatedAt: null,
  };
}

test('getWorkspaceMeta normalizes missing/malformed data and seeds owner collaborator', () => {
  const lead = makeAgent('lead', 'completed', {
    existingKey: 'keep-me',
    workspaceMeta: {
      startDate: '2026-01-01',
      milestones: [
        { id: 'm1', title: 'Draft protocol', dueDate: '2026-01-10', status: 'invalid', ownerAgent: 'experiment' },
        { id: 'bad', title: '   ' },
      ],
    },
  });

  const meta = getWorkspaceMeta(lead, 'lead@lab.edu', 'Dr. Rao');
  assert.equal(meta.startDate, '2026-01-01');
  assert.equal(meta.milestones.length, 1);
  assert.equal(meta.milestones[0].status, 'todo');
  assert.equal(meta.milestones[0].ownerAgent, 'experiment');
  assert.equal(meta.collaborators.length, 1);
  assert.equal(meta.collaborators[0].email, 'lead@lab.edu');

  const merged = mergeWorkspaceMeta(lead.outputData, { scope: 'Single-center cohort' }, meta);
  assert.equal(merged.existingKey, 'keep-me');
  assert.equal((merged.workspaceMeta as Record<string, unknown>).scope, 'Single-center cohort');
});

test('computeProjectProgress calculates real 11-stage readiness strictly from loaded data', () => {
  const agents = [
    makeAgent('lead', 'completed'),
    makeAgent('literature', 'completed', { sources: [{ title: 'Paper A', url: 'https://example.org' }] }),
    makeAgent('data', 'waiting'),
    makeAgent('hypothesis', 'waiting', { savedHypotheses: [{ id: 'H1' }] }),
    makeAgent('experiment', 'waiting'),
    makeAgent('critic', 'revision_required'),
    makeAgent('report', 'completed'),
  ];
  const docs: ResearchDocument[] = [
    {
      docId: 'd1',
      projectId: 'proj-1',
      ownerId: 'user-1',
      name: 'cohort.csv',
      fileType: 'csv',
      sizeBytes: 1200,
      rowCount: 120,
      columnNames: ['label', 'entropy'],
      extractedText: '',
      analysisMap: {},
      createdAt: null,
    },
  ];

  const progress = computeProjectProgress(baseProject, agents, docs, null);
  // Done: brief, docs, literature, dataset, hypothesis, report => 6 / 11
  assert.equal(progress.completedSteps, 6);
  assert.equal(progress.totalSteps, 11);
  assert.equal(progress.percent, Math.round((6 / 11) * 100));
});

test('isMilestoneOverdue, overview KPIs, and project filtering behave deterministically', () => {
  assert.equal(
    isMilestoneOverdue({ id: '1', title: 'Review', dueDate: '2026-01-01', status: 'in_progress', ownerAgent: 'critic' }, '2026-02-01'),
    true
  );
  assert.equal(
    isMilestoneOverdue({ id: '2', title: 'Done task', dueDate: '2026-01-01', status: 'done', ownerAgent: 'lead' }, '2026-02-01'),
    false
  );

  const archived: ResearchProject = { ...baseProject, projectId: 'proj-2', title: 'Climate Shift', domain: 'Earth Science', status: 'archived', reportMarkdown: '', revisionCount: 0 };
  const approved: ResearchProject = { ...baseProject, projectId: 'proj-3', title: 'Battery Aging', domain: 'Materials', status: 'approved', humanApproved: true, revisionCount: 5 };
  const projects = [baseProject, archived, approved];

  const meta = getWorkspaceMeta(undefined, 'me@lab.edu');
  meta.milestones = [
    { id: 'm1', title: 'Literature pass', dueDate: '2026-05-01', status: 'done', ownerAgent: 'literature' },
    { id: 'm2', title: 'Validation check', dueDate: '2026-06-01', status: 'todo', ownerAgent: 'critic' },
  ];

  const overview = computeWorkspaceOverview(
    projects,
    [makeAgent('lead', 'completed'), makeAgent('critic', 'waiting')],
    meta,
    55,
    [{ logId: 'l1' } as AuditLog]
  );

  assert.equal(overview.totalProjects, 3);
  assert.equal(overview.activeProjects, 1);
  assert.equal(overview.completedProjects, 1);
  assert.equal(overview.archivedProjects, 1);
  assert.equal(overview.totalReports, 2);
  assert.equal(overview.approvedReports, 1);
  assert.equal(overview.pendingTasks, 2); // 1 waiting agent + 1 unfinished milestone
  assert.equal(overview.activeProgress, 55);

  const byRevisions = filterWorkspaceProjects(projects, '', 'all', 'all', 'revisions');
  assert.equal(byRevisions[0].projectId, 'proj-3');

  const onlyActive = filterWorkspaceProjects(projects, 'tumor', 'active', 'Biomedical AI', 'recent');
  assert.equal(onlyActive.length, 1);
  assert.equal(onlyActive[0].projectId, 'proj-1');
});
