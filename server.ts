import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

const DISCHEM_CATEGORIES = [
  'Vitamins & Supplements',
  'Skincare & Beauty',
  'Health & Pharmacy',
  'Baby & Toddler',
  'Personal Care',
  'Sports Nutrition',
];

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateWithRetry(
  ai: GoogleGenAI,
  contents: unknown,
  config: Record<string, unknown>,
) {
  const attemptModels = ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: unknown = null;

  for (let i = 0; i < attemptModels.length; i++) {
    try {
      return await ai.models.generateContent({
        model: attemptModels[i],
        contents: contents as never,
        config: config as never,
      });
    } catch (err: unknown) {
      lastError = err;
      const errStr = err instanceof Error ? err.message : String(err);
      const isTransient =
        errStr.includes('503') ||
        errStr.includes('UNAVAILABLE') ||
        errStr.includes('429') ||
        errStr.includes('high demand');
      if (!isTransient || i === attemptModels.length - 1) {
        throw err;
      }
      const delayMs = 800 * Math.pow(2, i);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError ?? new Error('AI service did not return a response.');
}

function formatErrorResponse(error: unknown) {
  const rawMessage =
    error instanceof Error ? error.message : 'Unexpected error while calling Gemini API.';
  let cleanMessage = rawMessage;
  let statusCode = 500;
  try {
    const maybeJson = JSON.parse(rawMessage);
    if (maybeJson?.error?.message) cleanMessage = maybeJson.error.message;
    if (typeof maybeJson?.error?.code === 'number') statusCode = maybeJson.error.code;
  } catch {
    if (rawMessage.includes('503') || rawMessage.includes('UNAVAILABLE')) {
      statusCode = 503;
      cleanMessage =
        'The AI model is temporarily busy due to high demand. Please retry in a few seconds.';
    } else if (rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED')) {
      statusCode = 429;
      cleanMessage = 'AI rate limit reached temporarily. Please wait a moment and try again.';
    }
  }
  return { statusCode, cleanMessage };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/parse-guardrail', async (req, res) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured in the server environment. Please configure it in Settings > Secrets.',
        });
      }

      const { pdfBase64 } = req.body as { pdfBase64?: string };
      if (!pdfBase64) {
        return res.status(400).json({ error: 'Missing pdfBase64 payload.' });
      }

      const response = await generateWithRetry(
        ai,
        {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: pdfBase64,
              },
            },
            {
              text: 'Extract all product enrichment rules, forbidden guessing rules, formatting standards, and output field requirements from this guardrail PDF as clear, concise bullet points.',
            },
          ],
        },
        {
          systemInstruction:
            'Extract exact rules from the provided PDF without omitting constraints.',
        },
      );

      return res.json({ guardrailText: (response.text ?? '').trim() });
    } catch (error: unknown) {
      const { statusCode, cleanMessage } = formatErrorResponse(error);
      return res.status(statusCode).json({ error: cleanMessage });
    }
  });

  app.post('/api/enrich', async (req, res) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured in the server environment. Please configure it in Settings > Secrets.',
        });
      }

      const {
        product,
        catalogSummary,
        imageBase64,
        imageMimeType,
        guardrailText,
        submissionFormatFields,
      } = req.body as {
        product?: Record<string, unknown>;
        catalogSummary?: Array<Record<string, unknown>>;
        imageBase64?: string;
        imageMimeType?: string;
        guardrailText?: string;
        submissionFormatFields?: string[];
      };

      if (!product) {
        return res.status(400).json({ error: 'Missing product payload.' });
      }

      const doNotPredict = Array.isArray(product.do_not_predict_fields)
        ? (product.do_not_predict_fields as string[])
        : [];

      const promptText = `You are a strict Dis-Chem Catalog Standardization & Verification Specialist.

STRICT ANTI-HALLUCINATION RULES (MANDATORY):
1. ONLY use facts explicitly verifiable from:
   - name: ${JSON.stringify(product.name ?? '')}
   - brand: ${JSON.stringify(product.brand ?? '')}
   - category: ${JSON.stringify(product.category ?? '')}
   - sourceDescription: ${JSON.stringify(product.sourceDescription ?? '')}
   - specs: ${JSON.stringify(product.specs ?? {})}
   - rawPackSize: ${JSON.stringify(product.rawPackSize ?? '')}
   - AND the attached product image (if provided).
2. IF A DETAIL CANNOT BE VERIFIED from the inputs or image above, LEAVE THAT FIELD BLANK (""). DO NOT GUESS. DO NOT INVENT ingredients, dosages, or warnings. DO NOT COPY from any similar product.
3. RESPECT do_not_predict_fields: ${JSON.stringify(doNotPredict)}. Any field listed here MUST be returned as "" (blank).
4. PRESERVE record_id strictly: article_id = ${JSON.stringify(product.record_id ?? '')}.
${guardrailText ? `\nUPLOADED GUARDRAIL PDF RULES:\n${guardrailText}\n` : ''}
${
  submissionFormatFields?.length
    ? `\nTARGET OUTPUT FIELDS (submission_format.json): ${submissionFormatFields.join(', ')}\n`
    : ''
}
EXISTING CATALOG SUMMARY (for duplicate detection — exclude id=${JSON.stringify(product.id)}):
${JSON.stringify(catalogSummary ?? [], null, 2)}

TASK:
- standardizedTitle: Format verifiable product name in Title Case ("Brand Product Name Strength/Variant - Pack Size"). Never ALL CAPS.
- standardizedCategory: Map to one of: ${DISCHEM_CATEGORIES.join(', ')} (or keep existing if already standard).
- packSize: Normalize pack size ONLY using verifiable count/volume/weight (e.g. "90s" -> "90 Softgels" if image/specs confirm Softgels, "200ml" -> "200 ml", "10pk" -> "10 Sachets"). Leave "" if unverified or in do_not_predict_fields.
- description: Factual summary strictly grounded in verified source text, specs, or image text. Leave "" if insufficient facts or in do_not_predict_fields.
- ingredients: Comma-separated active/key ingredients ONLY if present in source text, specs, or legible on the product image. Otherwise "".
- usage: Usage/directions ONLY if present in source text, specs, or legible on the product image. Otherwise "".
- warnings: Safety/storage warnings ONLY if present in source text, specs, or legible on the product image. Otherwise "".
- seoTitle: <= 60 chars factual title ("... | Dis-Chem") if title verified, else "".
- seoDescription: <= 155 chars factual meta description from verified facts only, else "".
- aiShoppingSummary: 1 concise factual sentence from verified facts only, else "".
- imageConflict: true ONLY if the attached product image visually contradicts the source text/specs (e.g., different pack size, flavour, shade, weight, or variant); otherwise false.
- imageConflictReason: Clear explanation of the exact mismatch if imageConflict is true, else "".
- duplicateMatches: Flag matching GTIN or near-identical Brand + Product + Pack Size from EXISTING CATALOG SUMMARY.
- validationIssues: Report ONLY unresolved human verification checks or missing verifiable facts (e.g., "ingredients: Not found in source text, specs, or image — left blank per guardrail"). Do NOT report completed normalizations.`;

      const contents =
        imageBase64 && imageMimeType
          ? {
              parts: [
                {
                  inlineData: {
                    mimeType: imageMimeType,
                    data: imageBase64,
                  },
                },
                { text: promptText },
              ],
            }
          : promptText;

      const response = await generateWithRetry(ai, contents, {
        systemInstruction:
          'You are a strict zero-hallucination pharmaceutical catalog verifier for Dis-Chem. Never invent or guess unverified product facts. Leave unverified fields blank.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            standardizedTitle: { type: Type.STRING },
            standardizedCategory: { type: Type.STRING },
            packSize: { type: Type.STRING },
            description: { type: Type.STRING },
            ingredients: { type: Type.STRING },
            usage: { type: Type.STRING },
            warnings: { type: Type.STRING },
            seoTitle: { type: Type.STRING },
            seoDescription: { type: Type.STRING },
            aiShoppingSummary: { type: Type.STRING },
            imageConflict: { type: Type.BOOLEAN },
            imageConflictReason: { type: Type.STRING },
            duplicateMatches: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  matchedId: { type: Type.STRING },
                  matchedRecordId: { type: Type.STRING },
                  matchedTitle: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  confidence: { type: Type.STRING },
                },
              },
            },
            validationIssues: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  field: { type: Type.STRING },
                  severity: { type: Type.STRING },
                  message: { type: Type.STRING },
                },
              },
            },
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);

      // Server-side deterministic enforcement of do_not_predict_fields
      const protectedLower = new Set(doNotPredict.map((f) => f.trim().toLowerCase()));
      if (protectedLower.has('description') || protectedLower.has('product_description')) {
        parsed.description = '';
      }
      if (protectedLower.has('ingredients') || protectedLower.has('active_ingredients')) {
        parsed.ingredients = '';
      }
      if (protectedLower.has('usage') || protectedLower.has('directions')) {
        parsed.usage = '';
      }
      if (protectedLower.has('warnings') || protectedLower.has('safety_warnings')) {
        parsed.warnings = '';
      }
      if (
        protectedLower.has('pack_size') ||
        protectedLower.has('packsize') ||
        protectedLower.has('units')
      ) {
        parsed.packSize = '';
      }
      if (protectedLower.has('standardized_title') || protectedLower.has('title')) {
        parsed.standardizedTitle = '';
      }
      if (protectedLower.has('category')) {
        parsed.standardizedCategory = '';
      }
      if (
        protectedLower.has('seo') ||
        protectedLower.has('seo_metadata') ||
        protectedLower.has('json_ld')
      ) {
        parsed.seoTitle = '';
        parsed.seoDescription = '';
        parsed.aiShoppingSummary = '';
      }

      if (Array.isArray(parsed.validationIssues)) {
        parsed.validationIssues = parsed.validationIssues
          .filter(
            (issue: { message?: string }) =>
              issue?.message && !/normalized\s+to/i.test(issue.message),
          )
          .map((issue: { field?: string; severity?: string; message?: string }) => ({
            field: issue.field || 'catalog',
            severity: issue.severity === 'error' ? 'error' : 'warning',
            message: issue.message || '',
          }));
      }

      return res.json({ enriched: parsed });
    } catch (error: unknown) {
      console.error('[/api/enrich error]', error);
      const { statusCode, cleanMessage } = formatErrorResponse(error);
      return res.status(statusCode).json({ error: cleanMessage });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dis-Chem Catalog AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
