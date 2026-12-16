import { backend } from "@/lib/backend";
import { preview, previewModels } from "@/lib/preview";
import { admin } from "@/lib/server";

export const PATCH = admin(
  async (request, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;
    if (preview(process.env.BACKEND_URL)) {
      const body = await request.json();
      if (body.is_default)
        for (const model of previewModels) model.is_default = false;
      Object.assign(previewModels.find((model) => model.id === id) ?? {}, body);
      return new Response(null, { status: 204 });
    }
    return backend(`/chat-models/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: await request.text(),
    });
  },
);
