import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { jsPDF } from 'jspdf';
import { ensureDraftStatusBanner } from './agentOrchestration';

function stripMarkdown(line: string): string {
  return line
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`(.*?)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function safeFileBase(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 60) || 'researchx_report'
  );
}

export function exportReportMarkdown(
  title: string,
  markdown: string,
  meta?: { author?: string; approved?: boolean; domain?: string }
) {
  const stamped = ensureDraftStatusBanner(markdown, {
    approved: Boolean(meta?.approved),
    author: meta?.author,
    domain: meta?.domain,
  });
  const blob = new Blob([stamped], { type: 'text/markdown;charset=utf-8' });
  triggerDownload(blob, `${safeFileBase(title)}${meta?.approved ? '_approved' : '_draft'}.md`);
}

export function exportReportPDF(
  title: string,
  markdown: string,
  meta: { author?: string; approved?: boolean; domain?: string }
) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 52;
  const maxWidth = pageWidth - margin * 2;
  let y = margin;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - margin) {
      pdf.addPage();
      y = margin;
    }
  };

  // Header band
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(29, 78, 216);
  pdf.text('AXYYM (AXIOM) · RESEARCHX AI REPORT', margin, y);
  y += 18;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.setTextColor(15, 23, 42);
  const titleLines = pdf.splitTextToSize(title, maxWidth);
  pdf.text(titleLines, margin, y);
  y += titleLines.length * 22 + 6;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  if (meta.approved) {
    pdf.setTextColor(5, 150, 105);
    pdf.text('STATUS: HUMAN-APPROVED RESEARCH REPORT', margin, y);
  } else {
    pdf.setTextColor(190, 18, 60);
    pdf.text('STATUS: DRAFT — NOT YET HUMAN APPROVED', margin, y);
  }
  y += 14;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(100, 116, 139);
  const metaText = [
    meta.domain ? `Domain: ${meta.domain}` : '',
    meta.author ? `Reviewer: ${meta.author}` : '',
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
  ]
    .filter(Boolean)
    .join('   |   ');
  pdf.text(metaText, margin, y);
  y += 14;

  pdf.setDrawColor(226, 232, 240);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 18;

  const lines = markdown.split('\n');
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      y += 6;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      ensureSpace(28);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.setTextColor(15, 23, 42);
      const wrapped = pdf.splitTextToSize(stripMarkdown(trimmed.slice(2)), maxWidth);
      pdf.text(wrapped, margin, y);
      y += wrapped.length * 18 + 6;
    } else if (trimmed.startsWith('## ')) {
      ensureSpace(24);
      y += 6;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      pdf.setTextColor(15, 23, 42);
      const wrapped = pdf.splitTextToSize(stripMarkdown(trimmed.slice(3)), maxWidth);
      pdf.text(wrapped, margin, y);
      y += wrapped.length * 15 + 4;
      pdf.setDrawColor(226, 232, 240);
      pdf.line(margin, y - 2, pageWidth - margin, y - 2);
      y += 6;
    } else if (trimmed.startsWith('### ')) {
      ensureSpace(20);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10.5);
      pdf.setTextColor(30, 41, 59);
      const wrapped = pdf.splitTextToSize(stripMarkdown(trimmed.slice(4)), maxWidth);
      pdf.text(wrapped, margin, y);
      y += wrapped.length * 14 + 3;
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(51, 65, 85);
      const wrapped = pdf.splitTextToSize(`• ${stripMarkdown(trimmed.slice(2))}`, maxWidth - 10);
      ensureSpace(wrapped.length * 13);
      pdf.text(wrapped, margin + 8, y);
      y += wrapped.length * 13 + 2;
    } else if (trimmed.startsWith('|')) {
      if (/^\|[\s-:|]+\|$/.test(trimmed)) continue;
      pdf.setFont('courier', 'normal');
      pdf.setFontSize(7.5);
      pdf.setTextColor(51, 65, 85);
      const wrapped = pdf.splitTextToSize(trimmed.replace(/\|/g, ' | ').trim(), maxWidth);
      ensureSpace(wrapped.length * 11);
      pdf.text(wrapped, margin, y);
      y += wrapped.length * 11 + 1;
    } else {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(51, 65, 85);
      const wrapped = pdf.splitTextToSize(stripMarkdown(trimmed), maxWidth);
      ensureSpace(wrapped.length * 13);
      pdf.text(wrapped, margin, y);
      y += wrapped.length * 13 + 4;
    }
  }

  // Footer page numbers
  const totalPages = pdf.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    pdf.setPage(i);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(148, 163, 184);
    pdf.text(
      `ResearchX AI · ${meta.approved ? 'HUMAN-APPROVED' : 'DRAFT — PENDING APPROVAL'} · Page ${i} of ${totalPages}`,
      margin,
      pageHeight - 24
    );
  }

  pdf.save(`${safeFileBase(title)}${meta.approved ? '_approved' : '_draft'}.pdf`);
}

export async function exportReportDOCX(
  title: string,
  markdown: string,
  meta: { author?: string; approved?: boolean; domain?: string }
) {
  const children: Paragraph[] = [
    new Paragraph({
      children: [
        new TextRun({
          text: 'AXYYM (AXIOM) · RESEARCHX AI',
          bold: true,
          color: '1D4ED8',
          size: 18,
        }),
      ],
      spacing: { after: 120 },
    }),
    new Paragraph({
      text: title,
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: meta.approved
            ? 'DOCUMENT STATUS: HUMAN-APPROVED RESEARCH REPORT'
            : 'DOCUMENT STATUS: DRAFT — NOT YET HUMAN APPROVED',
          bold: true,
          color: meta.approved ? '059669' : 'BE123C',
          size: 20,
        }),
      ],
      spacing: { after: 80 },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: [
            meta.domain ? `Domain: ${meta.domain}` : '',
            meta.author ? `Reviewer: ${meta.author}` : '',
            `Date: ${new Date().toISOString().slice(0, 10)}`,
          ]
            .filter(Boolean)
            .join('  |  '),
          color: '64748B',
          size: 18,
        }),
      ],
      spacing: { after: 280 },
    }),
  ];

  for (const rawLine of markdown.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('# ')) {
      children.push(
        new Paragraph({
          text: stripMarkdown(trimmed.slice(2)),
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 100 },
        })
      );
    } else if (trimmed.startsWith('## ')) {
      children.push(
        new Paragraph({
          text: stripMarkdown(trimmed.slice(3)),
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 220, after: 80 },
        })
      );
    } else if (trimmed.startsWith('### ')) {
      children.push(
        new Paragraph({
          text: stripMarkdown(trimmed.slice(4)),
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 160, after: 60 },
        })
      );
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      children.push(
        new Paragraph({
          text: stripMarkdown(trimmed.slice(2)),
          bullet: { level: 0 },
          spacing: { after: 60 },
        })
      );
    } else if (!/^\|[\s-:|]+\|$/.test(trimmed)) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: stripMarkdown(trimmed), size: 22 })],
          spacing: { after: 100 },
        })
      );
    }
  }

  const doc = new Document({
    sections: [{ children }],
  });
  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${safeFileBase(title)}${meta.approved ? '_approved' : '_draft'}.docx`);
}
