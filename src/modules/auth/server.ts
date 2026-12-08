import "server-only";

export { AUTH_COOKIE_NAME, getAuthenticatedUser } from "./services/session-server";
export {
  findUserById,
  findUserByEmail,
  findStudentIdByUserId,
  mapDbRoleToUserRole,
  type DbUserRecord,
} from "./repositories/user-repo";
export {
  buildActionPolicies,
  checkPolicyRole,
  BOT_PROTECTED_ACTIONS,
  type RoleRequirement,
  type ActionPolicy,
  type RpcServiceMap,
} from "./policies/rpc-policies";
export {
  isPrivilegedStaffRole,
  type UserRole,
  type AuthenticatedUser,
  type ResolvedSessionProfile,
} from "./types";
