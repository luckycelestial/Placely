# Google Drive Setup Guide

Placely stores all student documents, resumes, and avatars privately in **Google Drive API v3** through the server-side `src/infrastructure/storage/` module.

---

## Option 1: Service Account + Shared Drive *(Recommended for Institutions)*

> **Important**: Service accounts do **not** have personal My Drive storage quota. You must use a **Google Workspace Shared Drive** (or OAuth2 with an institution-owned Google account — see Option 2).

### 1. Create a Google Cloud Project & Enable Drive API
1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (e.g., `placely-storage`).
2. Navigate to **APIs & Services -> Library**, search for **Google Drive API**, and click **Enable**.

### 2. Create a Service Account
1. Go to **IAM & Admin -> Service Accounts -> Create Service Account**.
2. Name it `placely-drive-storage` and create it (no project-wide IAM role needed).
3. Open the service account -> **Keys -> Add Key -> Create new key -> JSON** and save the downloaded JSON securely.
   - `client_email` -> `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - `private_key` -> `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` (keep `\n` escaped in `.env` / Vercel).

### 3. Create an Institutional Shared Drive & Root Folder
1. In Google Drive (Google Workspace), create a **Shared Drive** named `Placely`.
2. Add `placely-drive-storage@...iam.gserviceaccount.com` as a **Content Manager** (minimum permission needed to create folders, upload, rename, move, and trash/delete files).
3. Copy the Shared Drive ID from the browser URL (`https://drive.google.com/drive/folders/<SHARED_DRIVE_ID>`):
   - Set `GOOGLE_DRIVE_SHARED_DRIVE_ID="<SHARED_DRIVE_ID>"`
   - Set `GOOGLE_DRIVE_ROOT_FOLDER_ID="<SHARED_DRIVE_ID>"` (or a subfolder ID inside the Shared Drive).

---

## Option 2: OAuth 2.0 with Institution Google Account *(When Shared Drives Are Unavailable)*

1. In Google Cloud Console -> **APIs & Services -> Credentials -> Create Credentials -> OAuth client ID** (Web application).
2. Obtain a `refresh_token` with scope `https://www.googleapis.com/auth/drive` for the institution-owned Google account (e.g., via Google OAuth Playground using your own Client ID & Secret).
3. Create a root folder `Placely` in that account's Google Drive and copy its folder ID from the URL.
4. Set environment variables:
   ```env
   GOOGLE_DRIVE_AUTH_MODE="oauth"
   GOOGLE_DRIVE_ROOT_FOLDER_ID="<ROOT_FOLDER_ID>"
   GOOGLE_CLIENT_ID="..."
   GOOGLE_CLIENT_SECRET="..."
   GOOGLE_REFRESH_TOKEN="..."
   ```

---

## Environment Variables Reference

| Variable | Required | Description |
|---|---|---|
| `GOOGLE_DRIVE_AUTH_MODE` | Yes | `"service_account"` or `"oauth"` |
| `GOOGLE_DRIVE_ROOT_FOLDER_ID` | Yes | Root folder ID where `Placely/<Institution>/...` is created |
| `GOOGLE_DRIVE_SHARED_DRIVE_ID` | Service Account | Shared Drive ID (`supportsAllDrives=true`) |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Service Account | Service account `client_email` |
| `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | Service Account | Service account PEM private key (`\n` escaped) |
| `GOOGLE_CLIENT_ID` | OAuth | OAuth2 client ID |
| `GOOGLE_CLIENT_SECRET` | OAuth | OAuth2 client secret |
| `GOOGLE_REFRESH_TOKEN` | OAuth | Long-lived OAuth2 refresh token |
| `GOOGLE_DRIVE_DELETE_MODE` | Optional | `"trash"` (default) or `"delete"` |
| `PLACELY_INSTITUTION_NAME` | Optional | Default institution folder name (e.g., `"SECE"`) |

---

## Quotas, Credential Rotation & Troubleshooting

- **API Quotas**: Google Drive API allows ~12,000 queries/min per project; Placely caches folder IDs in PostgreSQL (`drive_folder_cache` and `students.drive_folder_id`) and retries transient `429`/`5xx` errors with exponential backoff.
- **Credential Rotation**: Create a new service account key (or OAuth refresh token), update Vercel env vars, redeploy, then revoke the old key in Google Cloud Console.
- **Backup & Recovery**: With `GOOGLE_DRIVE_DELETE_MODE="trash"`, deleted files stay in Google Drive Trash for 30 days. Run `npx tsx --conditions=react-server scripts/reconcile-drive-storage.ts` to verify DB-to-Drive consistency.
- **Common Errors**:
  - `storageQuotaExceeded`: You used a service account on a regular My Drive folder instead of a Shared Drive or OAuth account.
  - `404 File not found` on Shared Drive: Ensure `GOOGLE_DRIVE_SHARED_DRIVE_ID` is set and the service account is a member of the Shared Drive.
