import {
  loadConfig,
  saveConfig,
  getEffectiveSettings,
  isValidProvider,
  isReadOnly,
  _resetConfigCache,
  type AppConfig,
} from "@/lib/config";
import { getEffectiveProvider } from "@/lib/config";
import {
  PROVIDER_INFO,
  EMBEDDING_PROVIDERS,
  isEmbeddingProvider,
} from "@/lib/providers";
import { safeErrorMessage } from "@/lib/errors";

// ---------------------------------------------------------------------------
// GET /api/settings — return effective settings with source annotations
// ---------------------------------------------------------------------------

export async function GET() {
  const settings = getEffectiveSettings();
  return Response.json(settings);
}

// ---------------------------------------------------------------------------
// PUT /api/settings — update the config file
// ---------------------------------------------------------------------------

export async function PUT(request: Request) {
  // Block writes in read-only mode (cloud deployments)
  if (isReadOnly()) {
    return Response.json(
      { error: "Settings are read-only in this deployment. Configure via environment variables instead." },
      { status: 403 },
    );
  }

  try {
    const body = (await request.json()) as Partial<AppConfig>;

    // Validate provider if provided
    if (body.provider !== undefined && body.provider !== null) {
      if (typeof body.provider !== "string" || !isValidProvider(body.provider)) {
        const valid = PROVIDER_INFO.map((p) => p.value).join(", ");
        return Response.json(
          { error: `Invalid provider: "${body.provider}". Must be one of: ${valid}` },
          { status: 400 },
        );
      }
    }

    // Validate embeddingProvider if provided
    if (body.embeddingProvider !== undefined && body.embeddingProvider !== null) {
      if (
        typeof body.embeddingProvider !== "string" ||
        !isEmbeddingProvider(body.embeddingProvider)
      ) {
        return Response.json(
          {
            error: `Invalid embeddingProvider: "${body.embeddingProvider}". Must be one of: ${EMBEDDING_PROVIDERS.join(", ")}`,
          },
          { status: 400 },
        );
      }
    }

    // Validate model if provided
    if (body.model !== undefined && body.model !== null) {
      if (typeof body.model !== "string" || body.model.trim().length === 0) {
        return Response.json(
          { error: "Model must be a non-empty string" },
          { status: 400 },
        );
      }
    }

    // Validate ollamaBaseUrl if provided
    if (body.ollamaBaseUrl !== undefined && body.ollamaBaseUrl !== null) {
      if (typeof body.ollamaBaseUrl !== "string") {
        return Response.json(
          { error: "ollamaBaseUrl must be a string" },
          { status: 400 },
        );
      }
    }

    // Load existing config and merge with provided fields
    const existing = await loadConfig();
    const updated: AppConfig = { ...existing };

    if (body.provider !== undefined) {
      if (body.provider === null) {
        delete updated.provider;
      } else {
        updated.provider = body.provider as AppConfig["provider"];
      }
    }

    if (body.model !== undefined) {
      if (body.model === null || body.model === "") {
        delete updated.model;
      } else {
        updated.model = body.model;
      }
    }

    if (body.ollamaBaseUrl !== undefined) {
      if (body.ollamaBaseUrl === null || body.ollamaBaseUrl === "") {
        delete updated.ollamaBaseUrl;
      } else {
        updated.ollamaBaseUrl = body.ollamaBaseUrl;
      }
    }

    if (body.embeddingModel !== undefined) {
      if (body.embeddingModel === null || body.embeddingModel === "") {
        delete updated.embeddingModel;
      } else {
        updated.embeddingModel = body.embeddingModel;
      }
    }

    if (body.embeddingProvider !== undefined) {
      if (body.embeddingProvider === null) {
        delete updated.embeddingProvider;
      } else {
        updated.embeddingProvider = body.embeddingProvider;
      }
    }

    await saveConfig(updated);

    // Reset the sync cache so the next read picks up the new config
    _resetConfigCache();

    // Return updated effective settings
    const effective = getEffectiveProvider();
    return Response.json({
      saved: true,
      effective,
    });
  } catch (err) {
    return Response.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}
