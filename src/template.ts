import { LEARN_HEAD, NOTHING_YET, REASONS } from './learn';
import { blankTab } from './sheetcfg';
import { COLUMNS, STATUSES } from './tracker';
import { guideMarkdown } from './guide';
import { ANSWERS, TODO, TODO_HEAD } from './todo';

export { guideMarkdown };
export const WIDTHS = { settings: [220, 420, 420, 90], review: [60, 240, 140, 140, 220, 280, 120, 200, 260, 280, 90], learn: [300, 300, 300, 120, 220, 60] };
export const CHOICES = ['Yes, do it', 'No', 'Undo'];
/** The tabs a new user starts from, as data. The build writes them to template/Job kit.xlsx. */
export const tabs = () => {
  const apps = Object.keys(COLUMNS).map((k) => COLUMNS[k]), status = String.fromCharCode(65 + apps.indexOf('Status')), top = (i: number) => !i;
  return [
    { name: 'Settings', rows: blankTab(), widths: WIDTHS.settings, freeze: 1, bold: (i: number, r: string[]) => !i || !r[3] },
    { name: 'Applications', rows: [apps], widths: apps.map(() => 140), freeze: 1, bold: top, lists: [[`${status}2:${status}1000`, STATUSES]] },
    { name: TODO, rows: [TODO_HEAD], widths: WIDTHS.review, freeze: 1, bold: top, lists: [['G2:G1000', ANSWERS], ['H2:H1000', REASONS]] },
    { name: 'Learning', rows: [[NOTHING_YET], LEARN_HEAD], widths: WIDTHS.learn, freeze: 2, bold: (i: number) => i < 2, lists: [['D3:D1000', CHOICES.map((c) => c.replace(',', ''))]] },
  ];
};
