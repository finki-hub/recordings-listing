/* eslint-disable security/detect-non-literal-fs-filename -- reads and writes only the build's own source and output directories */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

// A machine-readable summary of every course page, published as
// /recordings.json so other FINKI Hub services (the chat-bot) can say which
// recordings a course has and link to its page.

const origin = 'https://recordings.finki-hub.com';
const collator = new Intl.Collator('en');
const extraSections = new Set(['Белешки', 'Дополнителна содржина']);

const frontmatterPattern = /^---\n(?<frontmatter>[\s\S]*?)\n---/u;
const titlePattern = /^title:(?<title>.+)$/mu;
const quotesPattern = /^(?<quote>["'])(?<text>.*)\k<quote>$/u;
const anchorPattern = /\{#[^}]*\}$/u;
const recordingPattern = /^\d+\.\s+\[(?<label>[^\]]*)\]\(https?:\/\/[^)]+\)/u;
const linkPattern = /\]\(https?:\/\/[^)]+\)/gu;
const datePattern = /\((?<day>\d{2})\.(?<month>\d{2})\.(?<year>\d{4})\)/u;
const semesterPattern = /^courses\/semester-(?<number>\d+)\//u;
const markdownExtensionPattern = /\.md$/u;

export type CourseRecordings = {
  course: string;
  extras: number;
  sections: RecordingSection[];
  semester?: number;
  url: string;
};

export type RecordingGroup = {
  from?: string;
  label?: string;
  recordings: number;
  to?: string;
};

export type RecordingSection = {
  groups: RecordingGroup[];
  section: string;
};

type PageState = {
  extras: number;
  group: RecordingGroup | undefined;
  inExtras: boolean;
  section: RecordingSection | undefined;
  sections: RecordingSection[];
};

const isoDate = (label: string): string | undefined => {
  const parts = datePattern.exec(label)?.groups;
  if (!parts) return undefined;
  const { day = '', month = '', year = '' } = parts;
  return `${year}-${month}-${day}`;
};

const headingText = (line: string, marker: string): string | undefined =>
  line.startsWith(marker)
    ? line.slice(marker.length).replace(anchorPattern, '').trim()
    : undefined;

const startSection = (state: PageState, text: string) => {
  state.inExtras = extraSections.has(text);
  state.group = undefined;
  state.section = state.inExtras ? undefined : { groups: [], section: text };
  if (state.section) state.sections.push(state.section);
};

const startGroup = (state: PageState, label: string) => {
  if (!state.section) return;
  state.group = { label, recordings: 0 };
  state.section.groups.push(state.group);
};

const addRecording = (state: PageState, label: string) => {
  if (!state.section) return;
  if (!state.group) {
    state.group = { recordings: 0 };
    state.section.groups.push(state.group);
  }
  const { group } = state;
  group.recordings += 1;
  const date = isoDate(label);
  if (date === undefined) return;
  if (group.from === undefined || date < group.from) group.from = date;
  if (group.to === undefined || date > group.to) group.to = date;
};

const readLine = (state: PageState, line: string) => {
  const section = headingText(line, '## ');
  if (section !== undefined) {
    startSection(state, section);
    return;
  }
  const group = headingText(line, '### ');
  if (group !== undefined) {
    startGroup(state, group);
    return;
  }
  if (state.inExtras) {
    state.extras += line.match(linkPattern)?.length ?? 0;
    return;
  }
  const recording = recordingPattern.exec(line)?.groups;
  if (recording) addRecording(state, recording['label'] ?? '');
};

// One course page: its numbered recording links grouped by section ("Предавања")
// and by the heading under it (teacher and year); other links count as extras.
export const parseCoursePage = (
  markdown: string,
  relativePath: string,
): CourseRecordings | undefined => {
  const frontmatter =
    frontmatterPattern.exec(markdown.replaceAll('\r\n', '\n'))?.groups?.[
      'frontmatter'
    ] ?? '';
  const title = titlePattern.exec(frontmatter)?.groups?.['title']?.trim();
  const course = title?.replace(quotesPattern, '$<text>');
  if (!course) return undefined;

  const state: PageState = {
    extras: 0,
    group: undefined,
    inExtras: false,
    section: undefined,
    sections: [],
  };
  for (const line of markdown.split('\n')) readLine(state, line.trimEnd());

  const semester = semesterPattern.exec(relativePath)?.groups?.['number'];
  return {
    course,
    extras: state.extras,
    sections: state.sections
      .map((s) => ({ ...s, groups: s.groups.filter((g) => g.recordings > 0) }))
      .filter((s) => s.groups.length > 0),
    ...(semester !== undefined && { semester: Number(semester) }),
    url: `${origin}/${relativePath.replace(markdownExtensionPattern, '')}`,
  };
};

const coursePages = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith('.md') &&
        entry.name !== 'index.md',
    )
    .map((entry) => join(entry.parentPath, entry.name))
    .sort(collator.compare);
};

export const buildRecordingsIndex = async (
  srcDir: string,
): Promise<CourseRecordings[]> => {
  const courses: CourseRecordings[] = [];
  const files = await coursePages(resolve(srcDir, 'courses'));
  for (const file of files) {
    const path = relative(srcDir, file).replaceAll('\\', '/');
    const page = parseCoursePage(await readFile(file, 'utf8'), path);
    if (page) courses.push(page);
  }
  return courses;
};

export const writeRecordingsIndex = async (
  srcDir: string,
  outDir: string,
): Promise<void> => {
  const courses = await buildRecordingsIndex(srcDir);
  await writeFile(
    join(outDir, 'recordings.json'),
    `${JSON.stringify({ courses })}\n`,
  );
};
