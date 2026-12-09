import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import {
  applyAuthCookiesToResponse,
  resolveRequestAuth,
  type ResolvedRequestAuth,
} from "@/modules/auth/server";

export const runtime = "nodejs";

const LEETCODE_GRAPHQL_ENDPOINT = "https://leetcode.com/graphql";
const MAX_RESPONSE_BYTES = 64 * 1024;
const FIXED_LEETCODE_QUERY = `
  query getUserProfile($username: String!) {
    matchedUser(username: $username) {
      submitStats {
        acSubmissionNum {
          difficulty
          count
        }
      }
    }
  }
`;

const leetcodeRequestSchema = z.object({
  variables: z.object({
    username: z
      .string({ error: "LeetCode username is required." })
      .trim()
      .regex(/^[a-zA-Z0-9_-]{1,40}$/, "Invalid LeetCode username format."),
  }),
  query: z.string().max(2000).optional(),
});

export async function POST(req: Request) {
  let authResult: ResolvedRequestAuth | null = null;
  const finalize = (res: NextResponse): NextResponse =>
    authResult ? applyAuthCookiesToResponse(res, authResult) : res;

  try {
    authResult = await resolveRequestAuth(req);
    const { authUser } = authResult;
    if (!authUser) {
      return finalize(
        NextResponse.json(
          { success: false, error: "Unauthorized: Authentication required." },
          { status: 401 }
        )
      );
    }

    const rl = checkRateLimit({
      key: `leetcode:${authUser.id}:${getClientIp(req)}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return finalize(rateLimitExceededResponse(rl.retryAfterSeconds));
    }

    const rawBody = await req.json();
    const parsed = leetcodeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return finalize(
        NextResponse.json(
          {
            success: false,
            error: parsed.error.issues[0]?.message || "Invalid LeetCode sync request.",
          },
          { status: 400 }
        )
      );
    }

    const upstreamRes = await fetch(LEETCODE_GRAPHQL_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "Placely-Stats-Sync/1.0",
      },
      body: JSON.stringify({
        query: FIXED_LEETCODE_QUERY,
        variables: { username: parsed.data.variables.username },
      }),
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });

    if (!upstreamRes.ok) {
      return finalize(
        NextResponse.json(
          { success: false, error: "LeetCode stats service is temporarily unavailable." },
          { status: 502 }
        )
      );
    }

    const contentLength = Number(upstreamRes.headers.get("content-length") || "0");
    if (contentLength > MAX_RESPONSE_BYTES) {
      await upstreamRes.body?.cancel();
      return finalize(
        NextResponse.json(
          { success: false, error: "Upstream response exceeded size limit." },
          { status: 502 }
        )
      );
    }

    const text = await upstreamRes.text();
    if (text.length > MAX_RESPONSE_BYTES) {
      return finalize(
        NextResponse.json(
          { success: false, error: "Upstream response exceeded size limit." },
          { status: 502 }
        )
      );
    }

    const data = JSON.parse(text) as {
      data?: { matchedUser?: { submitStats?: { acSubmissionNum?: unknown } } | null };
      errors?: Array<{ message?: string }>;
    };

    if (Array.isArray(data.errors) && data.errors.length > 0) {
      return finalize(
        NextResponse.json(
          { success: false, error: "Unable to retrieve LeetCode profile statistics." },
          { status: 502 }
        )
      );
    }

    return finalize(
      NextResponse.json({
        data: {
          matchedUser: data?.data?.matchedUser ?? null,
        },
      })
    );
  } catch (error: unknown) {
    return finalize(handleApiError(error, "LeetCode Proxy Error"));
  }
}
