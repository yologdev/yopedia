import { getProviderInfo } from "@/lib/llm";
import { getCommonsStats } from "@/lib/commons-stats";
import { logger } from "@/lib/logger";

export async function GET() {
  try {
    const info = getProviderInfo();
    const commons = await getCommonsStats();
    return Response.json({ ...info, commons });
  } catch (err) {
    logger.error("status", "provider/stats check failed:", err);
    const detail =
      process.env.NODE_ENV !== "production" ? String(err) : "Internal error";
    return Response.json(
      { configured: false, provider: null, model: null, embeddingSupport: false, error: detail },
      { status: 500 },
    );
  }
}
