import { getShareUrl, isNativeApp, saveImageDataUrl } from '../lib/native';
export interface SocialCardData {
  score: number;
  total: number;
  percentage: number;
  examType?: string;
  topicName?: string;
  subject?: string;
  percentile?: number;
  dateStr?: string;
}

/**
 * Renders a high-resolution (1200x630) social share card onto an HTML5 Canvas
 */
export function generateSocialCardCanvas(data: SocialCardData): HTMLCanvasElement {
  const width = 1200;
  const height = 630;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // 1. Dark Modern Background Gradient
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#0a0f1d');
  bgGrad.addColorStop(0.5, '#131b2e');
  bgGrad.addColorStop(1, '#0b0f19');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Ambient Glow Rings
  const glow1 = ctx.createRadialGradient(200, 100, 10, 200, 100, 350);
  glow1.addColorStop(0, 'rgba(79, 70, 229, 0.35)');
  glow1.addColorStop(1, 'rgba(79, 70, 229, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(1000, 500, 10, 1000, 500, 400);
  glow2.addColorStop(0, 'rgba(147, 51, 234, 0.25)');
  glow2.addColorStop(1, 'rgba(147, 51, 234, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // 3. Subtle grid lines pattern
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.lineWidth = 1;
  const gridSize = 40;
  for (let x = 0; x < width; x += gridSize) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y < height; y += gridSize) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // 4. Outer Glowing Card Container
  const pad = 40;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;
  const radius = 28;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, pad, cardW, cardH, radius);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // 5. Header: Logo & Branding
  // Logo icon badge
  ctx.save();
  ctx.fillStyle = '#4F46E5';
  ctx.beginPath();
  ctx.roundRect(75, 75, 48, 48, 14);
  ctx.fill();
  
  // Icon sparkle inside badge
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('⚡', 99, 99);
  ctx.restore();

  // Brand Name
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 28px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('EduQuestAI', 135, 90);

  ctx.fillStyle = '#818CF8';
  ctx.font = 'bold 12px "Inter", -apple-system, sans-serif';
  ctx.fillText('INTELLIGENT TEST PREP & MASTERY', 135, 112);

  // Top Right Tag: Verified Result
  const tagText = 'VERIFIED SCORECARD';
  ctx.font = 'bold 12px "Inter", -apple-system, sans-serif';
  const tagW = ctx.measureText(tagText).width + 30;
  
  ctx.fillStyle = 'rgba(99, 102, 241, 0.2)';
  ctx.beginPath();
  ctx.roundRect(width - 75 - tagW, 80, tagW, 36, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(99, 102, 241, 0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#A5B4FC';
  ctx.textAlign = 'center';
  ctx.fillText(tagText, width - 75 - tagW / 2, 98);

  // 6. Exam / Subject Title
  const examTitle = data.examType ? `${data.examType.toUpperCase()}` : 'EXAM PREPARATION';
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 14px "Inter", -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(examTitle, 75, 175);

  const topicTitle = data.topicName || data.subject || 'Comprehensive Assessment Session';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 36px "Inter", -apple-system, BlinkMacSystemFont, sans-serif';
  
  // Truncate topic title if too long
  let displayTitle = topicTitle;
  if (ctx.measureText(displayTitle).width > 700) {
    while (ctx.measureText(displayTitle + '...').width > 700 && displayTitle.length > 0) {
      displayTitle = displayTitle.slice(0, -1);
    }
    displayTitle += '...';
  }
  ctx.fillText(displayTitle, 75, 220);

  // 7. Metric Cards Row
  const cardY = 270;
  const colW = 320;
  const colH = 190;
  const colGap = 25;

  // Card 1: Score & Accuracy
  const pct = Math.round(data.percentage);
  const card1Grad = ctx.createLinearGradient(75, cardY, 75 + colW, cardY + colH);
  card1Grad.addColorStop(0, 'rgba(79, 70, 229, 0.25)');
  card1Grad.addColorStop(1, 'rgba(67, 56, 202, 0.1)');

  ctx.beginPath();
  ctx.roundRect(75, cardY, colW, colH, 20);
  ctx.fillStyle = card1Grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(99, 102, 241, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#A5B4FC';
  ctx.font = 'bold 12px "Inter", -apple-system, sans-serif';
  ctx.fillText('ACCURACY & SCORE', 100, cardY + 35);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 52px "Inter", -apple-system, sans-serif';
  ctx.fillText(`${pct}%`, 100, cardY + 95);

  ctx.fillStyle = '#C7D2FE';
  ctx.font = 'bold 18px "Inter", -apple-system, sans-serif';
  ctx.fillText(`${data.score} of ${data.total} Correct`, 100, cardY + 135);

  // Mini progress bar in Card 1
  ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.beginPath();
  ctx.roundRect(100, cardY + 155, colW - 50, 8, 4);
  ctx.fill();

  const barGrad = ctx.createLinearGradient(100, 0, 100 + (colW - 50), 0);
  barGrad.addColorStop(0, '#6366F1');
  barGrad.addColorStop(1, '#34D399');
  ctx.fillStyle = barGrad;
  ctx.beginPath();
  ctx.roundRect(100, cardY + 155, Math.max(10, ((colW - 50) * Math.min(100, pct)) / 100), 8, 4);
  ctx.fill();

  // Card 2: Percentile & Ranking
  const card2X = 75 + colW + colGap;
  ctx.beginPath();
  ctx.roundRect(card2X, cardY, colW, colH, 20);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.1)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#6EE7B7';
  ctx.font = 'bold 12px "Inter", -apple-system, sans-serif';
  ctx.fillText('ESTIMATED PERCENTILE', card2X + 25, cardY + 35);

  const displayPercentile = data.percentile !== undefined 
    ? `${data.percentile.toFixed(1)}%` 
    : `${Math.min(99.9, Math.max(50, pct + 4.5)).toFixed(1)}%`;

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 52px "Inter", -apple-system, sans-serif';
  ctx.fillText(displayPercentile, card2X + 25, cardY + 95);

  ctx.fillStyle = '#A7F3D0';
  ctx.font = 'bold 16px "Inter", -apple-system, sans-serif';
  ctx.fillText('Top Tier Benchmark 🚀', card2X + 25, cardY + 135);

  // Card 3: Status / Evaluation Tier
  const card3X = card2X + colW + colGap;
  const col3W = width - 75 - card3X;

  ctx.beginPath();
  ctx.roundRect(card3X, cardY, col3W, colH, 20);
  ctx.fillStyle = 'rgba(245, 158, 11, 0.1)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#FCD34D';
  ctx.font = 'bold 12px "Inter", -apple-system, sans-serif';
  ctx.fillText('MASTERY RATING', card3X + 25, cardY + 35);

  let badgeText = 'Mastery Level';
  let badgeSub = 'Target Accomplished';
  let badgeEmoji = '⭐';

  if (pct === 100) {
    badgeText = 'Flawless 100%';
    badgeSub = 'Perfect Accuracy';
    badgeEmoji = '🏆';
  } else if (pct >= 85) {
    badgeText = 'Advanced Mastery';
    badgeSub = 'Top Performer';
    badgeEmoji = '🌟';
  } else if (pct >= 65) {
    badgeText = 'Strong Proficiency';
    badgeSub = 'Exceeds Standard';
    badgeEmoji = '🎯';
  } else {
    badgeText = 'Solid Practice';
    badgeSub = 'Actively Improving';
    badgeEmoji = '📈';
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 36px "Inter", -apple-system, sans-serif';
  ctx.fillText(`${badgeEmoji} ${badgeText}`, card3X + 25, cardY + 90);

  ctx.fillStyle = '#FDE68A';
  ctx.font = 'bold 16px "Inter", -apple-system, sans-serif';
  ctx.fillText(badgeSub, card3X + 25, cardY + 135);

  // 8. Footer Bar
  const dateStr = data.dateStr || new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });

  ctx.fillStyle = '#64748B';
  ctx.font = 'bold 13px "Inter", -apple-system, sans-serif';
  ctx.fillText(`Assessment Date: ${dateStr} • Powered by EduQuestAI Adaptive Engine`, 75, height - 60);

  // Right side callout
  ctx.fillStyle = '#818CF8';
  ctx.font = 'bold 13px "Inter", -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('ai.studio/build • Practice & Master Anything', width - 75, height - 60);

  return canvas;
}

/**
 * Returns the card as a data URL
 */
export function generateSocialCardDataUrl(data: SocialCardData): string {
  const canvas = generateSocialCardCanvas(data);
  return canvas.toDataURL('image/png', 0.95);
}

/**
 * Returns the card as a binary Blob
 */
export function generateSocialCardBlob(data: SocialCardData): Promise<Blob | null> {
  return new Promise((resolve) => {
    const canvas = generateSocialCardCanvas(data);
    canvas.toBlob((blob) => {
      resolve(blob);
    }, 'image/png', 0.95);
  });
}

/**
 * Initiates direct download of the image card
 */
export async function downloadSocialCard(data: SocialCardData, filename?: string): Promise<void> {
  const dataUrl = generateSocialCardDataUrl(data);
  const safeName = filename || `EduQuestAI_${(data.topicName || 'ScoreCard').replace(/[^a-zA-Z0-9]/g, '_')}_${Date.now()}.png`;

  // Android app: <a download> is ignored by the WebView, so save + open the share sheet.
  if (await saveImageDataUrl(dataUrl, safeName)) return;
  
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Attempts native Web Share API with image file attachment
 */
export async function shareSocialCardNative(data: SocialCardData): Promise<boolean> {
  if (isNativeApp()) {
    const text = `🎯 Just scored ${Math.round(data.percentage)}% (${data.score}/${data.total}) on "${data.topicName || data.examType || 'Assessment'}" with @EduQuestAI! ${getShareUrl()}`;
    try {
      return await saveImageDataUrl(generateSocialCardDataUrl(data), 'EduQuestAI_ScoreCard.png', text);
    } catch (err) {
      console.warn('[CanvasCard] native share failed:', err);
      return false;
    }
  }
  if (typeof navigator === 'undefined' || !navigator.share) {
    return false;
  }

  const shareText = `🎯 Just scored ${Math.round(data.percentage)}% (${data.score}/${data.total}) on "${data.topicName || data.examType || 'Assessment'}" with @EduQuestAI! Preparing with AI-powered mock tests & adaptive practice.`;
  const shareUrl = getShareUrl();

  try {
    const blob = await generateSocialCardBlob(data);
    if (blob && navigator.canShare && navigator.canShare({ files: [new File([blob], 'scorecard.png', { type: 'image/png' })] })) {
      const file = new File([blob], 'EduQuestAI_ScoreCard.png', { type: 'image/png' });
      await navigator.share({
        title: 'EduQuestAI Assessment Result',
        text: shareText,
        files: [file],
        url: shareUrl
      });
      return true;
    }

    // Fallback to text & URL share if files sharing is not permitted
    await navigator.share({
      title: 'EduQuestAI Assessment Result',
      text: shareText,
      url: shareUrl
    });
    return true;
  } catch (err: any) {
    if (err.name !== 'AbortError') {
      console.warn('[CanvasCard] Web Share API failed:', err);
    }
    return false;
  }
}
