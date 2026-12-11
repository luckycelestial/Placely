import 'server-only';
import { AppError } from '@/shared/errors/api-error';
import {
  findStudentProjectsByStudentId,
  insertStudentProject,
  updateStudentProjectById,
  deleteStudentProjectById,
} from '../repositories/student-repo';

const GITHUB_REPO_URL_RE = /^https:\/\/github\.com\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\/?$/;

function assertValidGithubRepoUrl(url: unknown): void {
  const raw = typeof url === 'string' ? url.trim() : '';
  if (!raw || !GITHUB_REPO_URL_RE.test(raw)) {
    throw new AppError(
      'Projects must be imported from a valid GitHub repository URL (https://github.com/owner/repo).',
      400,
      'GITHUB_REPO_REQUIRED'
    );
  }
}

export async function getStudentProjects(studentId: string) {
  return findStudentProjectsByStudentId(studentId);
}

export async function createStudentProject(payload: Record<string, unknown>) {
  assertValidGithubRepoUrl(payload.github_url ?? payload.githubUrl);
  return insertStudentProject(payload);
}

export async function updateStudentProject(id: string, payload: Record<string, unknown>) {
  if (payload.github_url !== undefined || payload.githubUrl !== undefined) {
    assertValidGithubRepoUrl(payload.github_url ?? payload.githubUrl);
  }
  return updateStudentProjectById(id, payload);
}

export async function deleteStudentProject(id: string) {
  return deleteStudentProjectById(id);
}
