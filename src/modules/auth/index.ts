export {
  isPrivilegedStaffRole,
  type UserRole,
  type AuthenticatedUser,
  type ResolvedSessionProfile,
} from "./types";

export {
  isValidUuid,
  getActiveStudentId,
  setLoggedStudentId,
} from "./utils/session-storage";

export {
  getAuthSession,
  syncAuthSessionCookies,
  subscribeToAuthStateChanges,
  signInWithGoogleOAuth,
  getLinkedGitHubUsername,
  linkGitHubIdentity,
  signOutSession,
} from "./utils/client-auth";

export {
  ALLOWED_EMAIL_DOMAIN,
  isAllowedInstitutionalEmail,
} from "./utils/domain-policy";

export { TurnstileWidget, type TurnstileWidgetRef } from "./components/TurnstileWidget";
