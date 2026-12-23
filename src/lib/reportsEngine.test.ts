import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkReportCompleteness,
  compileStructuredReport,
  computeReportStats,
  formatCitation,
  ReferenceItem,
  ReportSectionKey,
} from './reportsEngine';
import { AgentRunState, ResearchProject } from '../types/research';

const baseProject: ResearchProject = {
  projectId: 'p1',
  ownerId: 'u1',
  title: 'AI-Based Brain Tumor Detection Using MRI Images',
  domain: 'Biomedical AI',
  researchQuestion: 'How accurately do regularized classifiers detect tumors from MRI features?',
  objectives: 'Benchmark baseline and regularized models without data leakage.',
  constraints: 'Small cohort size.',
  targetVariable: 'tumor',
  predictorVariables: ['texture', 'intensity'],
  status: 'completed',
  isDemo: false,
  revisionCount: 1,
  reportTitle: 'Brain Tumor MRI Detection Study',
  reportMarkdown: '',
  humanApproved: false,
  humanNotes: '',
  createdAt: null,
  updatedAt: null,
};

const allSections: Record<ReportSectionKey, boolean> = {
  executive_summary: true,
  literature_review: true,
  hypothesis: true,
  experiment_planning: true,
  data_analysis: true,
  model_evaluation: true,
  validation: true,
  agent_activity: true,
  research_analytics: true,
  conclusion_future: true,
  references: true,
};

test('reportsEngine compiles all 11 content sections without inventing experiment metrics', () => {
  const agents: AgentRunState[] = [
    {
      agentId: 'lead',
      projectId: 'p1',
      ownerId: 'u1',
      agentName: 'Research Lead',
      role: 'Coordinator',
      status: 'completed',
      summary: 'Coordinated seven-agent workflow.',
      outputData: {},
      errorMessage: '',
      durationMs: 1200,
      attempt: 1,
      updatedAt: null,
    },
  ];
  const ref: ReferenceItem = {
    id: 'r1',
    title: 'MRI Classification Benchmarks',
    authors: 'Patel, R.',
    year: '2025',
    venue: 'IEEE TMI',
    doi: '10.1109/TMI.2025.12345',
    url: '',
    verified: true,
    sourceType: 'manual',
  };

  const md = compileStructuredReport({
    project: baseProject,
    agents,
    documents: [],
    auditLogs: [],
    primaryAnalysis: null,
    references: [ref],
    template: 'ieee',
    citationStyle: 'IEEE',
    includeSections: allSections,
    authorName: 'Dr. Researcher',
    institution: 'ResearchX Lab',
  });

  const checks = checkReportCompleteness(md);
  assert.equal(checks.length, 11);
  assert.equal(checks.every((c) => c.present), true);
  assert.match(md, /No completed ML experiment run found/i);
  assert.match(md, /\[1\] Patel, R\./);
});

test('formatCitation and computeReportStats behave deterministically', () => {
  const ref: ReferenceItem = {
    id: 'r2',
    title: 'Deep Learning in Radiology',
    authors: 'Kim, S.',
    year: '2024',
    venue: 'Nature Medicine',
    doi: '10.1038/s41591-024-00001',
    url: '',
    verified: true,
    sourceType: 'literature_agent',
  };

  assert.match(formatCitation(ref, 'APA', 0), /Kim, S\. \(2024\)/);
  assert.match(formatCitation(ref, 'IEEE', 0), /^\[1\] Kim, S\./);
  assert.match(formatCitation(ref, 'Vancouver', 0), /^1\. Kim, S\./);

  const stats = computeReportStats([
    { ...baseProject, projectId: 'a', reportMarkdown: '', humanApproved: false },
    { ...baseProject, projectId: 'b', reportMarkdown: '# Report', humanApproved: false, status: 'completed' },
    { ...baseProject, projectId: 'c', reportMarkdown: '# Final', humanApproved: true, status: 'approved' },
  ]);
  assert.deepEqual(stats, {
    total: 3,
    drafts: 1,
    completed: 2,
    pendingApproval: 1,
    approved: 1,
  });
});
