import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

import {
  buildRecordingsIndex,
  parseCoursePage,
} from '../.vitepress/recordings-index.ts';

const page = `---
title: Дискретни структури 1
---

# Дискретни структури 1

## Предавања

### проф. Тојтовска, 2020/2021 {#предавања-тојтовска-2020-2021}

1. [Снимка 1 (06.10.2020)](https://bbb.example/1)
2. [Снимка 2 (15.10.2020)](https://bbb.example/2)

## Аудиториски вежби

1. [Вежби 1](https://bbb.example/3)

## Предавања + Аудиториски вежби

## Дополнителна содржина

- [Playlist](https://youtube.example/a)
- [Задачи](https://drive.example/b)

## Белешки

- **Нема**
`;

void test('summarises a course page by section, teacher and dates', () => {
  assert.deepEqual(
    parseCoursePage(page, 'courses/semester-1/diskretni-strukturi-1.md'),
    {
      course: 'Дискретни структури 1',
      extras: 2,
      sections: [
        {
          groups: [
            {
              from: '2020-10-06',
              label: 'проф. Тојтовска, 2020/2021',
              recordings: 2,
              to: '2020-10-15',
            },
          ],
          section: 'Предавања',
        },
        { groups: [{ recordings: 1 }], section: 'Аудиториски вежби' },
      ],
      semester: 1,
      url: 'https://recordings.finki-hub.com/courses/semester-1/diskretni-strukturi-1',
    },
  );
});

void test('reads a quoted title from the frontmatter only', () => {
  const quoted = '---\ntitle: "Веб: програмирање"\n---\n\ntitle: other\n';
  assert.equal(
    parseCoursePage(quoted, 'courses/semester-5/veb.md')?.course,
    'Веб: програмирање',
  );
});

void test('indexes every course page in the repository', async () => {
  const courses = await buildRecordingsIndex(
    resolve(import.meta.dirname, '..'),
  );

  const entries = await readdir(resolve(import.meta.dirname, '../courses'), {
    recursive: true,
  });
  const pages = entries.filter(
    (entry) => entry.endsWith('.md') && !entry.endsWith('index.md'),
  );
  assert.equal(courses.length, pages.length);
  assert.ok(courses.every((course) => course.url.startsWith('https://')));
  assert.ok(
    courses.some((course) => course.course === 'Дискретни структури 1'),
  );
});
