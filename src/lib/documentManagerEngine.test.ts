import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDocumentAnalytics,
  filterDocuments,
  getDocMetadata,
  mergeDocMetadata,
  validateUploadFile,
} from './documentManagerEngine';
import { ResearchDocument } from '../types/research';

const csvDoc: ResearchDocument = {
  docId: 'd1',
  projectId: 'p1',
  ownerId: 'u1',
  name: 'cohort_study.csv',
  fileType: 'csv',
  sizeBytes: 2048,
  rowCount: 120,
  columnNames: ['hours', 'score'],
  extractedText: 'hours,score\n5,80',
  analysisMap: { rowCount: 120, columnCount: 2 },
  createdAt: new Date('2026-12-01'),
};

const pdfDoc: ResearchDocument = {
  docId: 'd2',
  projectId: 'p1',
  ownerId: 'u1',
  name: 'brain_tumor_mri.pdf',
  fileType: 'pdf',
  sizeBytes: 512000,
  rowCount: 0,
  columnNames: [],
  extractedText: 'Abstract: MRI tumor detection using deep learning achieves strong recall.',
  analysisMap: {
    docMeta: {
      folder: 'Literature Review',
      tags: ['AI', 'Healthcare'],
      authors: 'Lee, K.',
      archived: false,
      trashed: false,
      processingStatus: 'processed',
    },
  },
  createdAt: new Date('2026-12-02'),
};

test('validateUploadFile accepts supported formats including DOCX and rejects oversized or unsafe files', () => {
  assert.deepEqual(validateUploadFile({ name: 'paper.pdf', size: 1024 }), {
    ok: true,
    fileType: 'pdf',
  });
  assert.deepEqual(validateUploadFile({ name: 'draft.docx', size: 1024 }), {
    ok: true,
    fileType: 'txt',
    isDocx: true,
  });
  assert.equal(validateUploadFile({ name: 'malware.exe', size: 1024 }).ok, false);
  assert.equal(validateUploadFile({ name: 'huge.csv', size: 14 * 1024 * 1024 }).ok, false);
});

test('mergeDocMetadata preserves DatasetAnalysis keys on CSV documents', () => {
  const merged = mergeDocMetadata(
    csvDoc.analysisMap as Record<string, unknown>,
    csvDoc,
    { tags: ['Dataset', 'AI'], authors: 'Lab Team' },
    { action: 'Tagged', detail: 'Added AI tag' }
  );
  assert.equal(merged.rowCount, 120);
  const meta = getDocMetadata({ ...csvDoc, analysisMap: merged });
  assert.deepEqual(meta.tags, ['Dataset', 'AI']);
  assert.equal(meta.accessLog.length, 1);
});

test('filterDocuments and computeDocumentAnalytics handle folders, tags, and archive state', () => {
  const filtered = filterDocuments([csvDoc, pdfDoc], {
    search: 'lee',
    folder: 'Literature Review',
    fileType: 'pdf',
    tag: 'Healthcare',
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].docId, 'd2');

  const archivedPdf = {
    ...pdfDoc,
    analysisMap: mergeDocMetadata(
      pdfDoc.analysisMap as Record<string, unknown>,
      pdfDoc,
      { archived: true }
    ),
  };
  const stats = computeDocumentAnalytics([csvDoc, archivedPdf]);
  assert.equal(stats.total, 2);
  assert.equal(stats.active, 1);
  assert.equal(stats.archived, 1);
  assert.equal(stats.totalBytes, 514048);
});
