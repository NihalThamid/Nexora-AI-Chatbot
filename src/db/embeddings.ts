import { GoogleGenAI } from '@google/genai';

const EMBEDDING_MODEL = 'gemini-embedding-2';
export const EMBEDDING_DIMENSIONS = 768;

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI | null {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) return null;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

/**
 * Generates a 768-dimension embedding vector via gemini-embedding-2.
 * Returns null if GEMINI_API_KEY is not set or the upstream embedding request fails.
 */
export async function generateEmbedding768(text: string): Promise<number[] | null> {
  const ai = getClient();
  if (!ai) return null;
  const trimmed = text.trim().slice(0, 8000);
  if (!trimmed) return null;

  try {
    const result = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: trimmed,
      config: { outputDimensionality: EMBEDDING_DIMENSIONS },
    });
    const values = result.embeddings?.[0]?.values;
    if (!Array.isArray(values) || values.length !== EMBEDDING_DIMENSIONS) {
      return null;
    }
    return values;
  } catch (err) {
    console.error('Embedding generation failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}
