import { z } from "zod";
import { preview, previewFeedback } from "@/lib/preview";
import { admin, Fail } from "@/lib/server";
import { exitFeedback, saveExitFeedback } from "@/lib/sources";

export const maxDuration = 60;

const settings = z.object({
  enabled: z.boolean(),
  min_turns: z.number().int().min(1).max(999),
  rollout_pct: z.number().int().min(0).max(100),
});

const fake = () => preview(process.env.POSTHOG_PERSONAL_API_KEY);

export const GET = admin(async () =>
  Response.json(fake() ? previewFeedback : await exitFeedback()),
);

export const PUT = admin(async (request) => {
  const body = settings.safeParse(await request.json().catch(() => null));
  if (!body.success)
    throw new Fail(
      "invalid_input",
      422,
      body.error.issues.map((issue) => ({
        field: issue.path.join("."),
        reason: issue.code,
      })),
    );
  if (fake()) Object.assign(previewFeedback, body.data);
  else await saveExitFeedback(body.data);
  return new Response(null, { status: 204 });
});
