import 'server-only';
import {
  findStudentProjectsByStudentId,
  insertStudentProject,
  updateStudentProjectById,
  deleteStudentProjectById,
} from '../repositories/student-repo';

export async function getStudentProjects(studentId: string) {
  return findStudentProjectsByStudentId(studentId);
}

export async function createStudentProject(payload: Record<string, unknown>) {
  return insertStudentProject(payload);
}

export async function updateStudentProject(id: string, payload: Record<string, unknown>) {
  return updateStudentProjectById(id, payload);
}

export async function deleteStudentProject(id: string) {
  return deleteStudentProjectById(id);
}
