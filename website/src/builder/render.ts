// Turns a RenderCV `cv:` object into the Typst source RenderCV itself would
// generate, for any built-in RenderCV theme. Theme settings and templates come
// from themes.json, which scripts/gen-themes.py generates from RenderCV. The
// output imports @preview/rendercv, exactly like `rendercv render`, so the
// browser and the GitHub workflow produce the same PDF.
//
// Ports the relevant parts of rendercv/renderer/templater/*:
// entry_templates_from_input.py, string_processor.py, date.py, connections.py,
// footer_and_top_note.py.

import { parsePhoneNumberFromString } from 'libphonenumber-js/min';
import { markdownToTypst } from './markdown';
import themeData from './themes.json';

export const RENDERCV_TYPST_VERSION = '0.3.0'; // bundled with RenderCV 2.8

type EntryTemplates = Record<string, string | null>;
export interface Theme {
  id: string;
  label: string;
  blurb: string;
  design: Record<string, unknown>;
  locale: Record<string, unknown>;
  lastUpdated: string;
  settings: string;
  fonts: string[];
  icons: boolean;
  connections: { hyperlink: boolean; showIcons: boolean; displayUrls: boolean; phoneFormat: string };
  showTimeSpansIn: string[];
  shortSecondRow: boolean;
  templates: {
    footer: string;
    top_note: string;
    single_date: string;
    date_range: string;
    time_span: string;
    one_line_entry: EntryTemplates;
    education_entry: EntryTemplates;
    normal_entry: EntryTemplates;
    experience_entry: EntryTemplates;
    publication_entry: EntryTemplates;
  };
  pdfTitle: string;
}

export const THEMES = themeData.themes as Theme[];
export const DEFAULT_THEME = 'engineeringresumes';
export const FONT_FILES = themeData.fontFiles as Record<string, string[]>;
const LOCALE = themeData.locale;
export const getTheme = (id?: string) => THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAULT_THEME)!;

export type CvEntry = string | Record<string, any>;
export interface Cv {
  name?: string;
  headline?: string;
  location?: string;
  email?: string | string[];
  phone?: string | string[];
  website?: string | string[];
  social_networks?: { network: string; username: string }[];
  custom_connections?: { placeholder: string; url?: string | null; fontawesome_icon?: string }[];
  sections?: Record<string, CvEntry[]>;
  [k: string]: any;
}

// ---------- strings ----------

const UPPER_WORD = /\b[A-Z_]+\b/g;
const isPlaceholder = (t: string) => /^[A-Z_]+$/.test(t) && /\b[A-Z_]+\b/.test(t);
const CONNECTOR_WORD = /(?<=\s)(?![A-Z])\p{L}\S*(?=\s)/gu;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function substitute(template: string, fields: Record<string, string>): string {
  const keys = Object.keys(fields).sort((a, b) => b.length - a.length);
  if (!keys.length) return template;
  const re = new RegExp('(' + keys.map(escapeRe).join('|') + ')', 'g');
  return template.replace(re, (m) => fields[m]).trim();
}

export function cleanUrl(url: string): string {
  let u = url.replace('https://', '').replace('http://', '');
  if (u.endsWith('/')) u = u.slice(0, -1);
  return u;
}

function removeConnectors(template: string, missing: Set<string>): string {
  const tokens = template.split(/(\b[A-Z_]+\b)/);
  const ph = (t: string) => isPlaceholder(t);
  return tokens
    .map((tok, i) => {
      if (ph(tok)) return tok;
      let prev: string | undefined;
      for (let j = i - 1; j >= 0; j--) if (ph(tokens[j])) { prev = tokens[j]; break; }
      let next: string | undefined;
      for (let j = i + 1; j < tokens.length; j++) if (ph(tokens[j])) { next = tokens[j]; break; }
      if (prev && next && (missing.has(prev) || missing.has(next))) return tok.replace(CONNECTOR_WORD, '');
      return tok;
    })
    .join('');
}

function cleanTrailing(text: string): string {
  return text
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l !== '')
    .map((l) => l.replace(/[^A-Za-z0-9.!?\[\]()*_%]+$/, '').trimEnd())
    .join('\n');
}

function removeMissing(templates: Record<string, string>, fields: Record<string, string>) {
  const used = new Set(Object.values(templates).join(' ').match(UPPER_WORD) ?? []);
  const missing = new Set([...used].filter((p) => !(p in fields)));
  if (!missing.size) return templates;
  const out: Record<string, string> = {};
  const re = new RegExp('\\S*(?:' + [...missing].map(escapeRe).join('|') + ')\\S*', 'g');
  for (const [k, v] of Object.entries(templates)) {
    const noConnectors = removeConnectors(v, missing).replace(/ {2,}/g, ' ');
    out[k] = cleanTrailing(noConnectors.replace(re, '').replace(/ {2,}/g, ' '));
  }
  return out;
}

// ---------- dates ----------

/** RenderCV's get_date_object: [year, month, day], with "present" = today. */
function dateObject(d: string | number, today?: Date): [number, number, number] | null {
  if (typeof d === 'number') return [d, 1, 1];
  if (d === 'present' && today) return [today.getFullYear(), today.getMonth() + 1, today.getDate()];
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (m) return [+m[1], +m[2], +m[3]];
  m = /^(\d{4})-(\d{2})$/.exec(d);
  if (m) return [+m[1], +m[2], 1];
  m = /^(\d{4})$/.exec(d);
  if (m) return [+m[1], 1, 1];
  return null;
}

function datePlaceholders([year, month, day]: [number, number, number]): Record<string, string> {
  return {
    MONTH_NAME: LOCALE.monthNames[month - 1],
    MONTH_ABBREVIATION: LOCALE.monthAbbreviations[month - 1],
    MONTH: String(month),
    MONTH_IN_TWO_DIGITS: String(month).padStart(2, '0'),
    DAY: String(day),
    DAY_IN_TWO_DIGITS: String(day).padStart(2, '0'),
    YEAR: String(year),
    YEAR_IN_TWO_DIGITS: String(year).slice(-2),
  };
}

const dateString = (o: [number, number, number], t: Theme) => substitute(t.templates.single_date, datePlaceholders(o));

function formatSingleDate(d: string | number, t: Theme): string {
  if (typeof d === 'number') return String(d);
  if (d === 'present') return LOCALE.present;
  const o = dateObject(String(d));
  return o ? dateString(o, t) : String(d);
}

function formatRangeSide(d: string | number, t: Theme): string {
  if (typeof d === 'number') return String(d);
  if (d === 'present') return LOCALE.present;
  return formatSingleDate(d, t);
}

function timeSpan(start: string | number, end: string | number, t: Theme, today: Date): string {
  const a = dateObject(start, today);
  const b = dateObject(end, today);
  if (!a || !b) return '';
  if (typeof start === 'number' || typeof end === 'number') {
    const years = b[0] - a[0];
    return substitute(t.templates.time_span, {
      HOW_MANY_YEARS: years < 2 ? '1' : String(years),
      YEARS: years < 2 ? LOCALE.year : LOCALE.years,
      HOW_MANY_MONTHS: '',
      MONTHS: '',
    });
  }
  const days = Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
  let years = Math.floor(days / 365);
  let months = Math.floor((days % 365) / 30) + 1;
  years += Math.floor(months / 12);
  months %= 12;
  return substitute(t.templates.time_span, {
    HOW_MANY_YEARS: years === 0 ? '' : String(years),
    YEARS: years === 0 ? '' : years === 1 ? LOCALE.year : LOCALE.years,
    HOW_MANY_MONTHS: months === 0 ? '' : String(months),
    MONTHS: months === 0 ? '' : months === 1 ? LOCALE.month : LOCALE.months,
  });
}

/** RenderCV's check_and_adjust_dates: returns the normalised {date,start,end}. */
export function normaliseDates(e: Record<string, any>) {
  let { date, start_date: start, end_date: end } = e;
  const has = (v: any) => v !== undefined && v !== null && v !== '';
  if (has(date)) {
    start = end = undefined;
  } else if (!has(start) && has(end)) {
    date = end;
    start = end = undefined;
  } else if (has(start) && !has(end)) {
    end = 'present';
  }
  return { date: has(date) ? date : undefined, start: has(start) ? start : undefined, end: has(end) ? end : undefined };
}

export function dateOrder(start: any, end: any): boolean {
  if (start === undefined || end === undefined || end === 'present') return true;
  const a = dateObject(String(start));
  const b = dateObject(String(end));
  if (!a || !b) return true;
  return a[0] * 400 + a[1] * 31 + a[2] <= b[0] * 400 + b[1] * 31 + b[2];
}

// ---------- entries ----------

type EntryKind = 'text' | 'bullet' | 'one_line' | 'experience' | 'education' | 'normal';

export function entryKind(e: CvEntry): EntryKind | null {
  if (typeof e === 'string') return 'text';
  if ('bullet' in e) return 'bullet';
  if ('label' in e && 'details' in e) return 'one_line';
  if ('company' in e && 'position' in e) return 'experience';
  if ('institution' in e && 'area' in e) return 'education';
  if ('name' in e) return 'normal';
  return null;
}

type TemplatedKind = 'one_line_entry' | 'experience_entry' | 'education_entry' | 'normal_entry';

interface RenderCtx {
  theme: Theme;
  today: Date;
  showTimeSpan: boolean;
}

function renderEntryTemplates(kind: TemplatedKind, raw: Record<string, any>, ctx: RenderCtx) {
  const t = ctx.theme;
  const e = { ...raw };
  if (kind !== 'one_line_entry') {
    const { date, start, end } = normaliseDates(e);
    e.date = date;
    e.start_date = start;
    e.end_date = end;
  }

  let templates: Record<string, string> = {};
  for (const [k, v] of Object.entries(t.templates[kind])) if (typeof v === 'string') templates[k] = v;
  for (const [name, txt] of Object.entries(LOCALE.phrases as Record<string, string>)) {
    for (const k of Object.keys(templates)) templates[k] = templates[k].replaceAll(name.toUpperCase(), txt);
  }

  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(e)) {
    if (v === undefined || v === null || v === '') continue;
    fields[k.toUpperCase()] = Array.isArray(v) ? v.join(', ') : String(v);
  }

  if (fields.HIGHLIGHTS && Array.isArray(e.highlights)) {
    fields.HIGHLIGHTS = e.highlights.map((h: string) => '- ' + String(h).replaceAll(' - ', '\n  - ')).join('\n');
  }
  if (fields.DATE || fields.START_DATE || fields.END_DATE) {
    if (e.date !== undefined && !(e.start_date || e.end_date)) fields.DATE = formatSingleDate(e.date, t);
    else if (e.start_date !== undefined && e.end_date !== undefined) {
      const range = substitute(t.templates.date_range, { START_DATE: formatRangeSide(e.start_date, t), END_DATE: formatRangeSide(e.end_date, t) });
      fields.DATE = ctx.showTimeSpan ? `${range}\n\n${timeSpan(e.start_date, e.end_date, t, ctx.today)}` : range;
    }
    if (e.start_date !== undefined) fields.START_DATE = formatSingleDate(e.start_date, t);
    if (e.end_date !== undefined) fields.END_DATE = formatSingleDate(e.end_date, t);
  }
  if (fields.URL) fields.URL = `[${cleanUrl(fields.URL)}](${fields.URL})`;
  if (fields.SUMMARY) {
    const standalone = Object.values(templates).some((tpl) => tpl.split('\n').some((l) => l.trim() === 'SUMMARY'));
    if (standalone) {
      const indented = fields.SUMMARY.split('\n').map((l) => (l.trim() ? '    ' + l : l)).join('\n');
      fields.SUMMARY = `!!! summary\n${indented}`;
    }
  }

  templates = removeMissing(templates, fields);
  const result: Record<string, string> = {};
  for (const [k, tpl] of Object.entries(templates)) result[k] = markdownToTypst(substitute(tpl, fields));
  return result;
}

function columnEntry(fn: 'regular-entry' | 'education-entry', cols: Record<string, string>, t: Theme): string {
  const main = cols.main_column ?? '';
  const dateCol = cols.date_and_location_column ?? '';
  const mainLines = main ? main.split('\n') : [];
  const dateLines = dateCol ? dateCol.split('\n') : [];
  const firstRow = t.shortSecondRow ? mainLines.length : Math.max(dateLines.length, 1);
  const block = (ls: string[]) => ls.map((l) => `    ${l}\n\n`).join('');
  let out = `#${fn}(\n  [\n${block(mainLines.slice(0, firstRow))}  ],\n  [\n${block(dateLines)}  ],\n`;
  if (fn === 'education-entry' && typeof t.templates.education_entry.degree_column === 'string') {
    out += `  degree-column: [\n    ${cols.degree_column ?? ''}\n  ],\n`;
  }
  if (!t.shortSecondRow) out += `  main-column-second-row: [\n${block(mainLines.slice(firstRow))}  ],\n`;
  return out + ')';
}

export function renderEntry(e: CvEntry, ctx: RenderCtx): string | null {
  const kind = entryKind(e);
  if (kind === null) return null;
  if (kind === 'text') return markdownToTypst(e as string);
  const obj = e as Record<string, any>;
  if (kind === 'bullet') return `- ${markdownToTypst(String(obj.bullet))}`;
  if (kind === 'one_line') return renderEntryTemplates('one_line_entry', obj, ctx).main_column;
  const cols = renderEntryTemplates(`${kind}_entry`, obj, ctx);
  return columnEntry(kind === 'education' ? 'education-entry' : 'regular-entry', cols, ctx.theme);
}

// ---------- header ----------

const SMALL_WORDS = new Set('a and as at but by for from if in into like near nor of off on onto or over so than that to upon when with yet'.split(' '));

export function sectionTitle(key: string): string {
  if (key.includes(' ') || /[A-Z]/.test(key)) return key;
  return key
    .replaceAll('_', ' ')
    .split(' ')
    .map((w) => (SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
}

const SOCIAL_URLS: Record<string, string> = {
  LinkedIn: 'https://linkedin.com/in/',
  GitHub: 'https://github.com/',
  GitLab: 'https://gitlab.com/',
  Instagram: 'https://instagram.com/',
  ORCID: 'https://orcid.org/',
  StackOverflow: 'https://stackoverflow.com/users/',
  ResearchGate: 'https://researchgate.net/profile/',
  YouTube: 'https://youtube.com/@',
  'Google Scholar': 'https://scholar.google.com/citations?user=',
  Telegram: 'https://t.me/',
  WhatsApp: 'https://wa.me/',
  Leetcode: 'https://leetcode.com/u/',
  X: 'https://x.com/',
  Bluesky: 'https://bsky.app/profile/',
  Reddit: 'https://reddit.com/user/',
  IMDB: 'https://imdb.com/name/',
};

const asList = <T,>(v: T | T[] | undefined): T[] => (v === undefined || v === null || v === ('' as any) ? [] : Array.isArray(v) ? v : [v]);

/** pydantic's HttpUrl adds a trailing slash to bare domains. */
export function normaliseUrl(url: string): string {
  let u = url.trim();
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const p = new URL(u);
    return p.pathname === '/' && !p.search && !p.hash ? `${p.protocol}//${p.host}/` : u;
  } catch {
    return u;
  }
}

export function formatPhone(phone: string, format = 'national'): { body: string; url: string } {
  const p = parsePhoneNumberFromString(phone);
  if (!p) return { body: phone, url: `tel:${phone.replace(/\s+/g, '')}` };
  // phonenumbers' RFC3966 output: tel:+CC-AAA-BBB (groups from the international format)
  const groups = p.formatInternational().replace(/^\+\d+\s?/, '').split(/[\s-]+/);
  const body = format === 'international' ? p.formatInternational() : format === 'e164' ? p.format('E.164') : p.formatNational();
  return { body, url: `tel:+${p.countryCallingCode}-${groups.join('-')}` };
}

const ICONS: Record<string, string> = {
  LinkedIn: 'linkedin', GitHub: 'github', GitLab: 'gitlab', IMDB: 'imdb', Instagram: 'instagram', Mastodon: 'mastodon',
  ORCID: 'orcid', StackOverflow: 'stack-overflow', ResearchGate: 'researchgate', YouTube: 'youtube',
  'Google Scholar': 'graduation-cap', Telegram: 'telegram', WhatsApp: 'whatsapp', Leetcode: 'code', X: 'x-twitter',
  Bluesky: 'bluesky', Reddit: 'reddit', location: 'location-dot', email: 'envelope', phone: 'phone', website: 'link',
};

function connections(cv: Cv, t: Theme): string[] {
  const c = t.connections;
  const conns: { icon: string; url: string | null; body: string }[] = [];
  for (const key of Object.keys(cv)) {
    switch (key) {
      case 'email':
        for (const e of asList(cv.email)) conns.push({ icon: ICONS.email, url: `mailto:${e}`, body: String(e) });
        break;
      case 'phone':
        for (const p of asList(cv.phone)) {
          const f = formatPhone(String(p), c.phoneFormat);
          conns.push({ icon: ICONS.phone, url: f.url, body: f.body });
        }
        break;
      case 'website':
        for (const w of asList(cv.website)) {
          const url = normaliseUrl(String(w));
          conns.push({ icon: ICONS.website, url, body: cleanUrl(url) });
        }
        break;
      case 'location':
        if (cv.location) conns.push({ icon: ICONS.location, url: null, body: String(cv.location) });
        break;
      case 'social_networks':
        for (const s of cv.social_networks ?? []) {
          const url = (SOCIAL_URLS[s.network] ?? '') + s.username;
          const body = c.displayUrls ? cleanUrl(url) : s.network === 'Google Scholar' ? 'Google Scholar' : s.username;
          conns.push({ icon: ICONS[s.network] ?? 'link', url, body });
        }
        break;
      case 'custom_connections':
        for (const cc of cv.custom_connections ?? []) conns.push({ icon: cc.fontawesome_icon ?? 'link', url: cc.url ? String(cc.url) : null, body: cc.placeholder });
        break;
    }
  }
  return conns.map((x) => {
    const body = markdownToTypst(x.body);
    const inner = c.showIcons ? `#connection-with-icon("${x.icon}")[${body}]` : body;
    return x.url && c.hyperlink ? `#link("${x.url}", icon: false, if-underline: false, if-color: false)[${inner}]` : inner;
  });
}

// ---------- document ----------

const typstString = (s: string) => '"' + s.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';

function preamble(cv: Cv, t: Theme, today: Date): string {
  const plainName = cv.name ?? '';
  const name = markdownToTypst(plainName);
  const todayObj: [number, number, number] = [today.getFullYear(), today.getMonth() + 1, today.getDate()];
  const common = { CURRENT_DATE: dateString(todayObj, t), NAME: name, ...datePlaceholders(todayObj) };
  const topNote = markdownToTypst(substitute(t.templates.top_note, { ...common, LAST_UPDATED: t.lastUpdated }));
  const footer = markdownToTypst(
    substitute(t.templates.footer, { ...common, PAGE_NUMBER: '#str(here().page())', TOTAL_PAGES: '#str(counter(page).final().first())' }),
  );
  const title = substitute(t.pdfTitle, { CURRENT_DATE: dateString(todayObj, t), NAME: plainName, ...datePlaceholders(todayObj) });
  return `// Import the rendercv function and all the refactored components
#import "@preview/rendercv:${RENDERCV_TYPST_VERSION}": *

// Apply the rendercv template with custom configuration
#show: rendercv.with(
  name: ${typstString(plainName)},
  title: ${typstString(title)},
  footer: context { [${footer}] },
  top-note: [ ${topNote} ],
${t.settings}
  date: datetime(
    year: ${today.getFullYear()},
    month: ${today.getMonth() + 1},
    day: ${today.getDate()},
  ),
)

`;
}

export function renderTypst(cv: Cv, themeId: string = DEFAULT_THEME, today = new Date()): string {
  const theme = getTheme(themeId);
  let out = preamble(cv, theme, today) + '\n';
  if (cv.name) out += `= ${markdownToTypst(cv.name)}\n\n`;
  if (cv.headline) out += `  #headline([${markdownToTypst(cv.headline)}])\n\n`;
  out += `#connections(\n${connections(cv, theme).map((c) => `  [${c}],\n`).join('')})\n\n\n`;

  for (const [key, entries] of Object.entries(cv.sections ?? {})) {
    const title = sectionTitle(key);
    const ctx: RenderCtx = { theme, today, showTimeSpan: theme.showTimeSpansIn.includes(title.toLowerCase().replaceAll(' ', '_')) };
    const rendered = (entries ?? []).map((e) => renderEntry(e, ctx)).filter((x): x is string => x !== null);
    if (!rendered.length) continue;
    out += `== ${markdownToTypst(title)}\n\n${rendered.join('\n\n')}\n\n`;
  }
  return out;
}
