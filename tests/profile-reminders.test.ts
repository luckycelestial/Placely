import test from 'node:test';
import assert from 'node:assert/strict';
import { getMissingProfileItems, hasProvidedUrl } from '../src/modules/students/utils/profile-reminders';

test('hasProvidedUrl rejects placeholders and short strings', () => {
  assert.equal(hasProvidedUrl(null), false);
  assert.equal(hasProvidedUrl(''), false);
  assert.equal(hasProvidedUrl('—'), false);
  assert.equal(hasProvidedUrl('https://—'), false);
  assert.equal(hasProvidedUrl('abc'), false);
  assert.equal(hasProvidedUrl('https://github.com/student'), true);
});

test('getMissingProfileItems returns only missing recommended optional fields', () => {
  const missing = getMissingProfileItems({
    cgpa: 0,
    has_resume: false,
    projects_count: 0,
    specializations: [],
    linkedin_url: '',
    github_url: 'https://github.com/student',
  });

  assert.deepEqual(
    missing.map((m) => m.key),
    ['resume', 'skills', 'linkedin', 'projects']
  );
  assert.equal(missing[0].href, '/documents');
  assert.equal(missing[1].href, '/profile#preferences');
});

test('getMissingProfileItems returns empty array when all optional fields are filled', () => {
  const missing = getMissingProfileItems({
    cgpa: 8.6,
    has_resume: true,
    projects_count: 2,
    specializations: ['Fullstack'],
    linkedin_url: 'https://linkedin.com/in/student',
    github_url: 'https://github.com/student',
  });

  assert.deepEqual(missing, []);
});

test('getMissingProfileItems recognizes semester_cgpa and resume_url fallback', () => {
  const missing = getMissingProfileItems(
    {
      cgpa: null,
      semester_cgpa: { s1: 8.2 },
      has_resume: false,
      resume_url: '/api/upload?fileId=abc123',
      specializations: ['AI/ML'],
      linkedin_url: 'https://linkedin.com/in/student',
      github_url: 'https://github.com/student',
    },
    { includeProjects: false }
  );

  assert.deepEqual(missing, []);
});
