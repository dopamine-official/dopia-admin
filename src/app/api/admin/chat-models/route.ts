import { backend } from "@/lib/backend";
import { preview, previewModels } from "@/lib/preview";
import { admin } from "@/lib/server";

export const GET = admin(async () =>
  preview(process.env.BACKEND_URL)
    ? Response.json({ models: previewModels })
    : backend("/chat-models"),
);
