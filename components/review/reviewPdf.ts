import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { savePdf } from '../../lib/native';
import type { Question } from '../../types';

export interface ReviewPdfData {
  questions: Question[];
  answers: (number | null)[];
  score: number;
  total: number;
  accuracy: number;
  examType?: string;
  topicName?: string;
}

/** Plain-text PDF, used when the page snapshot cannot be taken. */
export async function textReviewPdf({ questions, answers, score, total, accuracy, examType, topicName }: ReviewPdfData) {
  try {
    const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
    let y = 15;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(18);
    pdf.text('EduQuestAI Solutions & Explanations Report', 15, y);
    y += 8;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);
    pdf.text(`Score: ${score} / ${total} (${accuracy}%) | Date: ${new Date().toLocaleDateString()}`, 15, y);
    y += 6;
    if (topicName || examType) {
      pdf.setFontSize(10);
      pdf.text(`Curriculum: ${examType || ''} ${topicName ? `- ${topicName}` : ''}`, 15, y);
      y += 6;
    }
    pdf.line(15, y, 195, y);
    y += 10;

    const newPageIfNeeded = () => {
      if (y > 265) {
        pdf.addPage();
        y = 15;
      }
    };

    questions.forEach((q, idx) => {
      newPageIfNeeded();
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      const textLines = pdf.splitTextToSize(`${idx + 1}. ${q.text || (q as any).question || 'Question'}`, 180);
      pdf.text(textLines, 15, y);
      y += textLines.length * 5 + 3;

      const ansIdx = answers[idx];
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10);
      q.options.forEach((opt, optIdx) => {
        let suffix = '';
        if (optIdx === q.correctAnswer) suffix += ' (✓ Correct)';
        if (optIdx === ansIdx && optIdx !== q.correctAnswer) suffix += ' (✗ Your Response)';
        else if (optIdx === ansIdx) suffix += ' (Your Response)';
        const optLines = pdf.splitTextToSize(`${String.fromCharCode(65 + optIdx)}) ${opt}${suffix}`, 175);
        newPageIfNeeded();
        pdf.text(optLines, 20, y);
        y += optLines.length * 5 + 1;
      });

      if (q.explanation) {
        y += 2;
        newPageIfNeeded();
        pdf.setFont('helvetica', 'italic');
        const expLines = pdf.splitTextToSize(`Explanation: ${q.explanation}`, 175);
        pdf.text(expLines, 20, y);
        y += expLines.length * 5 + 4;
      }
      y += 4;
    });

    await savePdf(pdf, `EduQuestAI_Solutions_Report_${Date.now()}.pdf`);
  } catch (error) {
    console.error('Text fallback PDF generation failed:', error);
    alert('Failed to generate PDF. Please use browser print (Ctrl+P / Cmd+P).');
  }
}

/** Snapshot of the off-screen print sheet as a multi-page A4 PDF; falls back to the text PDF. */
export async function downloadReviewPdf(sheet: HTMLElement | null, data: ReviewPdfData) {
  if (!sheet) return textReviewPdf(data);
  try {
    window.scrollTo(0, 0);
    const canvas = await html2canvas(sheet, {
      scale: 1.5,
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
      windowWidth: sheet.scrollWidth || 1024,
      windowHeight: sheet.scrollHeight || 1000,
      allowTaint: false,
      imageTimeout: 10000,
    });
    const imgData = canvas.toDataURL('image/jpeg', 0.85);
    if (!imgData || imgData === 'data:,' || imgData.length < 100) throw new Error('Canvas capture returned empty image data');

    const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
    const imgProps = pdf.getImageProperties(imgData);
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
    const pageHeight = pdf.internal.pageSize.getHeight();
    let heightLeft = pdfHeight;
    pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
    heightLeft -= pageHeight;
    while (heightLeft > 0) {
      pdf.addPage();
      pdf.addImage(imgData, 'JPEG', 0, heightLeft - pdfHeight, pdfWidth, pdfHeight, undefined, 'FAST');
      heightLeft -= pageHeight;
    }
    await savePdf(pdf, `EduQuestAI_Solutions_${Date.now()}.pdf`);
  } catch (error) {
    console.warn('Screenshot-based PDF failed, falling back to text PDF generator:', error);
    await textReviewPdf(data);
  }
}
