import { LEARN_HEAD, NOTHING_YET, REASONS } from './learn';
import { blankTab } from './sheetcfg';
import { COLUMNS, STATUSES } from './tracker';
import { guideMarkdown, GUIDE } from './guide';

export { guideMarkdown };
export const REVIEW_HEAD = ['Ref', 'Job', 'Company', 'Location', 'Link', 'Why it needs you', 'Your answer', 'Your reason (optional)', 'Or paste the job description (double-click the cell first)', 'Result'];
export const WIDTHS = { settings: [220, 420, 420, 90], review: [60, 240, 140, 140, 220, 280, 120, 200, 260, 280], learn: [300, 300, 300, 120, 220, 60] };
export const ANSWERS = ['Interested', 'Not for me'], CHOICES = ['Yes, do it', 'No', 'Undo'];
/** The tabs of the master file, as data. The build writes them to template/Job kit.xlsx. */
export const tabs = () => {
  const apps = Object.keys(COLUMNS).map((k) => COLUMNS[k]), status = String.fromCharCode(65 + apps.indexOf('Status')), top = (i: number) => !i;
  return [
    { name: 'Settings', rows: blankTab(), widths: WIDTHS.settings, freeze: 1, bold: (i: number, r: string[]) => !i || !r[3] },
    { name: 'Applications', rows: [apps], widths: apps.map(() => 140), freeze: 1, bold: top, lists: [[`${status}2:${status}1000`, STATUSES]] },
    { name: 'Manual review', rows: [REVIEW_HEAD], widths: WIDTHS.review, freeze: 1, bold: top, lists: [['G2:G1000', ANSWERS], ['H2:H1000', REASONS]] },
    { name: 'Learning', rows: [[NOTHING_YET], LEARN_HEAD], widths: WIDTHS.learn, freeze: 2, bold: (i: number) => i < 2, lists: [['D3:D1000', CHOICES.map((c) => c.replace(',', ''))]] },
    { name: 'Guide for AI', rows: GUIDE.map((l) => [l]), widths: [900], freeze: 0, bold: top },
  ];
};
