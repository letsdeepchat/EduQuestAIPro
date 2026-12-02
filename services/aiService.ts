
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { Mistral } from "@mistralai/mistralai";
import { Question, Topic, UserPreferences, SyllabusData, AIConfig, AIKeyEntry, AIProvider } from "../types";

// --- API Key Management Logic ---

export interface LastAIUsage {
  provider: AIProvider;
  model: string;
  keyMasked: string;
  timestamp: number;
}

let lastAIUsage: LastAIUsage | null = null;

export const getLastAIUsage = () => lastAIUsage;

interface KeyState {
  usageCount: number;
  isExhausted: boolean;
  isInvalid: boolean;
}

const keyStates = new Map<string, KeyState>();

export const resetKeyStates = () => {
  keyStates.clear();
};

const getKeyState = (key: string): KeyState => {
  if (!keyStates.has(key)) {
    keyStates.set(key, { usageCount: 0, isExhausted: false, isInvalid: false });
  }
  return keyStates.get(key)!;
};

const markKeyExhausted = (key: string) => {
  const state = getKeyState(key);
  state.isExhausted = true;
  console.warn(`API Key exhausted: ${key.slice(0, 8)}...`);
};

const markKeyInvalid = (key: string) => {
  const state = getKeyState(key);
  state.isInvalid = true;
  console.error(`API Key invalid: ${key.slice(0, 8)}...`);
};

const incrementUsage = (key: string) => {
  const state = getKeyState(key);
  state.usageCount++;
};

const getEnvValue = (key: string): string | undefined => {
  try {
    // This static access will be replaced by Vite if defined in vite.config.ts
    if (key === 'GEMINI_API_KEY') return process.env.GEMINI_API_KEY;
    if (key === 'GOOGLE_MAPS_PLATFORM_KEY') return process.env.GOOGLE_MAPS_PLATFORM_KEY;
    if (key === 'API_KEY') return process.env.API_KEY;
    if (key === 'OPENAI_API_KEY') return process.env.OPENAI_API_KEY;
    if (key === 'ANTHROPIC_API_KEY') return process.env.ANTHROPIC_API_KEY;
    if (key === 'MISTRAL_API_KEY') return process.env.MISTRAL_API_KEY;
    if (key === 'DEEPSEEK_API_KEY') return process.env.DEEPSEEK_API_KEY;
    if (key === 'GROQ_API_KEY') return process.env.GROQ_API_KEY;
    if (key === 'META_API_KEY') return process.env.META_API_KEY;
  } catch (e) {}

  try {
    // Fallback to dynamic access if process is polyfilled or available globally
    const proc = (window as any).process;
    if (proc?.env && typeof proc.env === 'object') {
      return proc.env[key];
    }
  } catch (e) {}

  return undefined;
};

/**
 * Validates an API key by making a minimal request to the provider.
 */
export const validateKey = async (provider: AIProvider, key: string, model: string): Promise<{ valid: boolean; error?: string }> => {
  try {
    if (provider === 'google') {
      const ai = new GoogleGenAI({ apiKey: key });
      await ai.models.generateContent({
        model,
        contents: 'hi'
      });
      return { valid: true };
    }
    
    if (provider === 'openai') {
      // Retrieving the model authenticates the key without spending credits
      // (and avoids max_tokens, which newer OpenAI models reject).
      const client = new OpenAI({ apiKey: key, dangerouslyAllowBrowser: true });
      await client.models.retrieve(model);
      return { valid: true };
    }

    if (provider === 'deepseek' || provider === 'meta') {
      const baseURL = provider === 'deepseek' ? 'https://api.deepseek.com' : 
                      provider === 'meta' ? 'https://api.groq.com/openai/v1' : undefined;
      const client = new OpenAI({ apiKey: key, baseURL, dangerouslyAllowBrowser: true });
      await client.chat.completions.create({
        model,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 1
      });
      return { valid: true };
    }

    if (provider === 'anthropic') {
      // Listing models authenticates the key without spending tokens/credits.
      const anthropic = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
      await anthropic.models.retrieve(model);
      return { valid: true };
    }

    if (provider === 'mistral') {
      const mistral = new Mistral({ apiKey: key });
      await mistral.chat.complete({
        model,
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 1
      });
      return { valid: true };
    }

    return { valid: false, error: 'Unsupported provider' };
  } catch (err: any) {
    return { valid: false, error: formatError(err) };
  }
};

/**
 * Gets the best available API key for a provider.
 * Prioritizes user-provided keys that aren't exhausted/invalid.
 * Falls back to system environment variables.
 */
export const getBestKey = (provider: AIProvider, prefs: UserPreferences): string | undefined => {
  const userKeys = prefs.apiKeys?.filter(k => k.provider === provider && k.key) || [];
  
  // 1. Try active user keys
  for (const entry of userKeys) {
    const state = getKeyState(entry.key);
    if (!state.isExhausted && !state.isInvalid) {
      return entry.key;
    }
  }

  // 2. Fallback to system environment variables (if not ignored)
  if (prefs.ignoreSystemKeys) {
    return undefined;
  }

  const envVars: Record<AIProvider, string | undefined> = {
    google: getEnvValue('GEMINI_API_KEY') || getEnvValue('GOOGLE_MAPS_PLATFORM_KEY') || getEnvValue('API_KEY'),
    openai: getEnvValue('OPENAI_API_KEY'),
    anthropic: getEnvValue('ANTHROPIC_API_KEY'),
    mistral: getEnvValue('MISTRAL_API_KEY'),
    deepseek: getEnvValue('DEEPSEEK_API_KEY'),
    meta: getEnvValue('GROQ_API_KEY') || getEnvValue('META_API_KEY')
  };

  const envKey = envVars[provider];
  if (envKey) {
    const state = getKeyState(envKey);
    if (!state.isExhausted && !state.isInvalid) {
      return envKey;
    }
  }

  return undefined;
};

/**
 * True when at least one provider has a usable key (user-supplied, or a
 * build-time env key unless the user opted out). The Android build ships with
 * no env keys, so this is false on first launch.
 */
export const hasAnyUsableKey = (apiKeys: AIKeyEntry[] = [], ignoreSystemKeys = false): boolean => {
  const providers: AIProvider[] = ['google', 'openai', 'anthropic', 'meta', 'mistral', 'deepseek'];
  const prefs = { apiKeys, ignoreSystemKeys } as UserPreferences;
  return providers.some(p => !!getBestKey(p, prefs));
};

/**
 * Wrapper for AI calls that handles key rotation on quota/auth errors.
 */
async function callAI<T>(
  provider: AIProvider,
  prefs: UserPreferences,
  operation: (apiKey: string) => Promise<T>
): Promise<T> {
  let lastError: any = null;
  const maxRetries = (prefs.apiKeys?.filter(k => k.provider === provider).length || 0) + 1;
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const apiKey = getBestKey(provider, prefs);
    if (!apiKey) {
      throw lastError || new Error(`No available API keys for ${provider}`);
    }

    try {
      const result = await operation(apiKey);
      incrementUsage(apiKey);
      
      // Track last usage for debugging
      lastAIUsage = {
        provider,
        model: prefs.aiConfig?.model || 'unknown',
        keyMasked: apiKey.length > 8 ? `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}` : '****',
        timestamp: Date.now()
      };
      
      return result;
    } catch (err: any) {
      lastError = err;
      const errorMsg = err.message?.toLowerCase() || "";
      
      // Check for quota/exhaustion
      if (errorMsg.includes("quota") || errorMsg.includes("429") || errorMsg.includes("limit exceeded") ||
          errorMsg.includes("credit balance") || errorMsg.includes("insufficient") || errorMsg.includes("billing")) {
        markKeyExhausted(apiKey);
        continue; // Try next key
      }
      
      // Check for invalid key
      if (errorMsg.includes("api key") || errorMsg.includes("401") || errorMsg.includes("403") || errorMsg.includes("unauthorized")) {
        markKeyInvalid(apiKey);
        continue; // Try next key
      }

      // Other errors should probably be thrown immediately
      throw err;
    }
  }

  throw lastError || new Error(`All API keys for ${provider} are exhausted or invalid.`);
}

// --- End API Key Management Logic ---

// --- Cross-provider failover ---------------------------------------------
//
// Students can add keys for Google Gemini, Anthropic Claude and OpenAI.
// Within a provider, callAI() rotates through that provider's keys. When the
// whole provider fails (every key out of quota/credits, invalid, refused, or
// any other error), the request is retried on the next provider that has a
// key, using that provider's default model. Order: the student's primary
// provider first, then FAILOVER_ORDER.

export const FAILOVER_ORDER: AIProvider[] = ['google', 'anthropic', 'openai'];

export const PROVIDER_LABELS: Record<AIProvider, string> = {
  google: 'Google Gemini',
  anthropic: 'Anthropic Claude',
  openai: 'OpenAI',
  meta: 'Meta Llama (Groq)',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
};

export const DEFAULT_MODELS: Record<AIProvider, string> = {
  google: 'gemini-3-flash-preview',
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-5-mini',
  meta: 'llama-3.3-70b-versatile',
  mistral: 'mistral-small-latest',
  deepseek: 'deepseek-chat',
};

const ALL_PROVIDERS_FAILED = 'All configured AI providers failed.';

export const getProviderChain = (prefs: UserPreferences): AIConfig[] => {
  const primary = prefs.aiConfig;
  const chain: AIConfig[] = primary ? [primary] : [];
  for (const provider of FAILOVER_ORDER) {
    if (chain.some(c => c.provider === provider)) continue;
    chain.push({ provider, model: DEFAULT_MODELS[provider] });
  }
  return chain.filter(c => !!getBestKey(c.provider, prefs));
};

export async function withProviderFailover<T>(
  prefs: UserPreferences,
  operation: (providerPrefs: UserPreferences) => Promise<T>
): Promise<T> {
  const chain = getProviderChain(prefs);
  if (chain.length === 0) {
    throw new Error('No AI key found. Add a Google Gemini, Claude or OpenAI key in AI Core settings.');
  }
  const failures: string[] = [];
  for (const config of chain) {
    try {
      return await operation({ ...prefs, aiConfig: config });
    } catch (err: any) {
      const label = PROVIDER_LABELS[config.provider];
      console.warn(`[AI failover] ${label} failed, trying next provider:`, err);
      failures.push(`${label}: ${String(err?.message || err).slice(0, 160)}`);
    }
  }
  throw new Error(`${ALL_PROVIDERS_FAILED} ${failures.join(' | ')}`);
}

// --- Claude (Anthropic) -------------------------------------------------------

// Server-side refusal fallback is available on these models; Haiku has none.
const CLAUDE_SERVER_FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

type ClaudeMessage = { role: 'user' | 'assistant'; content: string };

/**
 * One Claude request, returning the concatenated text blocks. Current Claude
 * models always think, so content[0] can be a thinking block: never read
 * content[0].text directly. A refusal is thrown so failover moves on.
 */
async function claudeText(
  apiKey: string,
  model: string,
  messages: ClaudeMessage[],
  options: { system?: string; effort?: 'low' | 'medium' | 'high' } = {}
): Promise<string> {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const params: any = {
    model,
    max_tokens: 16000,
    messages,
    output_config: { effort: options.effort || 'medium' },
  };
  if (options.system) params.system = options.system;

  const response: any = CLAUDE_SERVER_FALLBACK_MODELS.has(model)
    ? await client.beta.messages.create({
        ...params,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      })
    : await client.messages.create(params);

  if (response.stop_reason === 'refusal') {
    throw new Error(`Claude declined this request (${response.stop_details?.category || 'policy'})`);
  }
  return (response.content || [])
    .filter((b: any) => b.type === 'text')
    .map((b: any) => b.text)
    .join('');
}

// --- Multi-turn chat (AI interview) ---------------------------------------------

export interface ChatTurn { role: 'user' | 'model'; text: string }

/**
 * Stateless chat completion used by the interview screen. The full history is
 * sent each turn, which is what makes switching provider mid-interview work.
 */
export async function chatComplete(prefs: UserPreferences, system: string, history: ChatTurn[]): Promise<string> {
  return withProviderFailover(prefs, (p) => {
    const config = p.aiConfig!;
    return callAI(config.provider, p, async (apiKey) => {
      if (config.provider === 'google') {
        const ai = new GoogleGenAI({ apiKey });
        const response = await ai.models.generateContent({
          model: config.model,
          contents: history.map(t => ({ role: t.role, parts: [{ text: t.text }] })),
          config: { systemInstruction: system },
        });
        if (!response.text) throw new Error('Gemini returned an empty reply');
        return response.text;
      }
      if (config.provider === 'anthropic') {
        const text = await claudeText(
          apiKey,
          config.model,
          history.map(t => ({ role: t.role === 'model' ? 'assistant' : 'user', content: t.text })),
          { system, effort: 'low' }
        );
        if (!text) throw new Error('Claude returned an empty reply');
        return text;
      }
      const baseURL = config.baseURL || (
        config.provider === 'meta' ? 'https://api.groq.com/openai/v1' :
        config.provider === 'deepseek' ? 'https://api.deepseek.com' : undefined
      );
      if (config.provider === 'mistral') {
        const mistral = new Mistral({ apiKey });
        const response = await mistral.chat.complete({
          model: config.model,
          messages: [{ role: 'system', content: system }, ...history.map(t => ({ role: (t.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user', content: t.text }))],
        });
        return (response.choices?.[0]?.message?.content as string) || '';
      }
      const client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true });
      const response = await client.chat.completions.create({
        model: config.model,
        messages: [
          { role: 'system', content: system },
          ...history.map(t => ({ role: (t.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user', content: t.text })),
        ],
      });
      const text = response.choices[0]?.message?.content;
      if (!text) throw new Error('OpenAI returned an empty reply');
      return text;
    });
  });
}



export const extractJSON = (text: string, defaultValue?: any): any => {
  if (!text && defaultValue !== undefined) return defaultValue;
  try {
    // Try direct parse first
    return JSON.parse(text);
  } catch (e) {
    // Try to find JSON block
    let cleanedText = text.trim();
    
    // Remove markdown code blocks if present
    cleanedText = cleanedText.replace(/```json\n?|```\n?/g, "").replace(/\n?```/g, "");

    // Find the first { or [ and the last } or ]
    const firstBrace = cleanedText.indexOf('{');
    const firstBracket = cleanedText.indexOf('[');
    const lastBrace = cleanedText.lastIndexOf('}');
    const lastBracket = cleanedText.lastIndexOf(']');

    let start = -1;
    let end = -1;

    if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
      start = firstBrace;
      end = lastBrace;
    } else if (firstBracket !== -1) {
      start = firstBracket;
      end = lastBracket;
    }

    if (start !== -1 && end !== -1 && end > start) {
      const jsonStr = cleanedText.substring(start, end + 1);
      try {
        return JSON.parse(jsonStr);
      } catch (e2) {
        // One last attempt: try to fix trailing commas or common issues
        try {
          const fixed = jsonStr
            .replace(/,\s*([\]\}])/g, '$1') // remove trailing commas
            .replace(/(\w+):/g, '"$1":'); // quote unquoted keys
          return JSON.parse(fixed);
        } catch (e3) {
          if (defaultValue !== undefined) return defaultValue;
          console.error("Failed to parse extracted JSON:", e2);
          throw new Error("Invalid JSON structure in AI response");
        }
      }
    }
    if (defaultValue !== undefined) return defaultValue;
    throw new Error("No JSON found in AI response");
  }
};

export const formatError = (error: any): string => {
  if (!error) return "An unknown error occurred.";
  
  let errorMsg = typeof error === 'string' ? error : (error.message || JSON.stringify(error));
  if (typeof errorMsg === 'string' && errorMsg.startsWith(ALL_PROVIDERS_FAILED)) return errorMsg;
  
  // Try to parse if it's a JSON string
  try {
    const parsed = typeof errorMsg === 'string' ? JSON.parse(errorMsg) : errorMsg;
    
    // Handle Gemini/Google API error structure
    if (parsed.error) {
      const code = parsed.error.code;
      const message = parsed.error.message || "";
      
      if (code === 429 || message.includes("quota")) {
        return "Quota Exceeded: You have reached the limit for this AI model. Please try again later or switch to a different model/API key.";
      }
      if (code === 401 || code === 403 || message.includes("API key")) {
        return `Authentication Error: Your API key is invalid or has expired. (Details: ${message || 'Unauthorized'}). Please check your AI Core settings.`;
      }
      return message || errorMsg;
    }

    // Handle OpenAI error structure
    if (parsed.error && typeof parsed.error === 'object') {
      return parsed.error.message || errorMsg;
    }
  } catch (e) {
    // Not JSON or failed to parse, continue with string checks
  }

  // Fallback string-based checks
  const lowerMsg = errorMsg.toLowerCase();
  
  if (lowerMsg.includes("quota") || lowerMsg.includes("429") || lowerMsg.includes("limit exceeded")) {
    return "Quota Exceeded: You have reached the limit for this AI model. Please try again later or switch to a different model/API key.";
  }
  
  if (lowerMsg.includes("api key") || lowerMsg.includes("401") || lowerMsg.includes("403") || lowerMsg.includes("unauthorized")) {
    return `Authentication Error: Your API key is invalid or has expired. (Details: ${errorMsg}). Please check your AI Core settings.`;
  }

  if (lowerMsg.includes("entity was not found") || lowerMsg.includes("not found")) {
    return "Resource Not Found: The requested AI resource or project was not found. Please check your settings.";
  }

  if (lowerMsg.includes("network") || lowerMsg.includes("fetch") || lowerMsg.includes("failed to execute")) {
    return "Network Error: Could not connect to the AI service. Please check your internet connection.";
  }

  return errorMsg;
};

async function fetchDynamicSyllabusOnce(prefs: UserPreferences): Promise<SyllabusData> {
  const config = prefs.aiConfig;
  if (!config) throw new Error("AI Configuration missing");

  const subjectStr = prefs.subject ? `Subject: ${prefs.subject}` : "";
  const stateStr = prefs.state ? `State: ${prefs.state}` : "";
  const currentYear = new Date().getFullYear();
  const prevYear = currentYear - 1;

  const prompt = `SEARCH GROUNDING REQUIRED: You are a world-class academic researcher. 
  Perform an exhaustive web search for the OFFICIAL and CURRENT year (${prevYear}-${currentYear}) examination pattern, chapters, and marking scheme for:
  - Exam: ${prefs.examType}
  - Class: ${prefs.className}
  - ${stateStr}
  - ${subjectStr}
  - Language: ${prefs.language}

  Based on search results, provide:
  1. A specific title reflecting the exam, class, and year (e.g., "Delhi Police Constable 2025-26 Official Syllabus").
  2. A summary of the latest marking scheme or exam changes found in OFFICIAL notifications.
  3. Total Questions (e.g., "100 Questions").
  4. Total Marks for the exam (e.g., "100 Marks").
  5. Duration of the exam (e.g., "90 Minutes").
  6. Negative Marking details (e.g., "0.25 per wrong answer").
  7. Cutoff Trends: Provide the latest expected or previous year's cutoff marks for different categories.
  8. Exam Pattern: Describe the EXACT structure (e.g., "CBT with 4 sections: Reasoning, GK, Math, Computer").
  9. Rank Analysis: Provide a concise summary of AIR (All India Rank) or State Rank trends.
  10. A breakdown of 5-7 core units/modules as they appear in the LATEST OFFICIAL SYLLABUS.
  11. 3-4 specific topics per unit. Each topic MUST have a unique 'id' (e.g., 'unit1-topic1').
  12. A concise, high-impact "Mastery Study Plan" (3-4 sentences) for this specific exam.
  13. Interview Eligibility: Determine if this exam has a personality test, interview, or document verification stage.
  14. Section-wise Question Distribution: For each unit/section, provide the approximate number of questions asked in the actual exam (e.g., "Reasoning: 25 questions").

  CRITICAL INSTRUCTIONS:
  - DO NOT use generic descriptions. Use data from OFFICIAL sources (SSC, UPSC, State Boards, etc.).
  - ICONS: For the 'icon' field in sections, use ONLY a single relevant EMOJI (e.g., "🧠", "📊", "💻"). DO NOT use image URLs or dummy links.
  - OFFICIAL LINKS: Ensure the search grounding identifies the official notification URL or official board website.
  - DYNAMIC EXAM: The 'questionCount' for each section MUST accurately reflect the official exam pattern.
  - If the exam has specific sections (like Delhi Police Constable has 4 sections), you MUST reflect that in the 'sections' array.
  - Translate everything accurately into ${prefs.language}.
  - Use ONLY valid JSON.`;

  if (config.provider === 'google') {
    return callAI('google', prefs, async (apiKey) => {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: config.model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              examInfo: { type: Type.STRING },
              studyPlan: { type: Type.STRING },
              totalQuestions: { type: Type.STRING },
              duration: { type: Type.STRING },
              totalMarks: { type: Type.STRING },
              negativeMarking: { type: Type.STRING },
              cutoff: { type: Type.STRING },
              examPattern: { type: Type.STRING },
              rankAnalysis: { type: Type.STRING },
              hasInterview: { type: Type.BOOLEAN },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    icon: { type: Type.STRING },
                    description: { type: Type.STRING },
                    topics: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          name: { type: Type.STRING },
                          description: { type: Type.STRING },
                          section: { type: Type.STRING }
                        }
                      }
                    }
                  }
                }
              }
            },
            required: ['title', 'examInfo', 'sections', 'totalMarks', 'negativeMarking', 'rankAnalysis', 'totalQuestions', 'duration', 'cutoff', 'examPattern']
          }
        }
      });

      const data = extractJSON(response.text || '{}');
      
      // FALLBACK: If search failed to provide sections, try again without search grounding
      if (!data.sections || data.sections.length === 0) {
        console.warn("Search grounding failed to find syllabus sections, falling back to general knowledge.");
        const fallbackResponse = await ai.models.generateContent({
          model: config.model,
          contents: prompt + "\nNOTE: If you couldn't find specific web results, use your internal knowledge to generate a standard, realistic syllabus for this exam.",
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                examInfo: { type: Type.STRING },
                studyPlan: { type: Type.STRING },
                totalQuestions: { type: Type.STRING },
                totalMarks: { type: Type.STRING },
                negativeMarking: { type: Type.STRING },
                cutoff: { type: Type.STRING },
                examPattern: { type: Type.STRING },
                rankAnalysis: { type: Type.STRING },
                hasInterview: { type: Type.BOOLEAN },
                sections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      icon: { type: Type.STRING },
                      description: { type: Type.STRING },
                      questionCount: { type: Type.INTEGER },
                      topics: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            id: { type: Type.STRING },
                            name: { type: Type.STRING },
                            description: { type: Type.STRING },
                            section: { type: Type.STRING }
                          }
                        }
                      }
                    }
                  }
                }
              },
              required: ['title', 'examInfo', 'sections', 'totalMarks', 'negativeMarking', 'rankAnalysis', 'totalQuestions', 'duration', 'cutoff', 'examPattern']
            }
          }
        });
        const fallbackData = extractJSON(fallbackResponse.text || '{}');
        
        if (!fallbackData.sections || fallbackData.sections.length === 0) {
          throw new Error("Failed to generate syllabus sections even with fallback.");
        }
        
        return { ...fallbackData, sources: [] };
      }

      const sources = response.candidates?.[0]?.groundingMetadata?.groundingChunks
        ?.map(chunk => ({ title: chunk.web?.title || 'Source', uri: chunk.web?.uri || '' }))
        .filter(s => s.uri) || [];
      
      return { ...data, sources };
    });
  } else {
    return callAI(config.provider, prefs, async (apiKey) => {
      let client;
      const baseURL = config.baseURL || (
        config.provider === 'meta' ? 'https://api.groq.com/openai/v1' :
        config.provider === 'deepseek' ? 'https://api.deepseek.com' :
        undefined
      );

      const jsonSchemaPrompt = `
      Return the data in the following JSON format:
      {
        "title": "string",
        "examInfo": "string",
        "studyPlan": "string",
        "totalQuestions": "string",
        "totalMarks": "string",
        "duration": "string",
        "negativeMarking": "string",
        "cutoff": "string",
        "examPattern": "string",
        "rankAnalysis": "string",
        "hasInterview": boolean,
        "sections": [
          {
            "name": "string",
            "icon": "string",
            "description": "string",
            "questionCount": number,
            "topics": [
              {
                "id": "string",
                "name": "string",
                "description": "string",
                "section": "string"
              }
            ]
          }
        ]
      }
      `;

      const finalPrompt = prompt + "\n" + jsonSchemaPrompt + "\nReturn ONLY JSON.";

      if (config.provider === 'openai') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true });
      } else if (config.provider === 'anthropic') {
        const text = await claudeText(apiKey, config.model, [{ role: 'user', content: finalPrompt }]);
        const data = extractJSON(text || '{}');
        
        if (!data.sections || data.sections.length === 0) {
          const fallbackText = await claudeText(apiKey, config.model, [{ role: 'user', content: finalPrompt + "\nNOTE: Use your internal knowledge to generate a standard syllabus." }]);
          return { ...extractJSON(fallbackText || '{}'), sources: [] };
        }
        return { ...data, sources: [] };
      } else if (config.provider === 'deepseek') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true });
      } else if (config.provider === 'mistral') {
        const mistral = new Mistral({ apiKey });
        const response = await mistral.chat.complete({
          model: config.model,
          messages: [{ role: 'user', content: finalPrompt }],
          responseFormat: { type: 'json_object' }
        });
        const data = extractJSON(response.choices?.[0]?.message?.content as string || '{}');
        
        if (!data.sections || data.sections.length === 0) {
          const fallbackResponse = await mistral.chat.complete({
            model: config.model,
            messages: [{ role: 'user', content: finalPrompt + "\nNOTE: Use your internal knowledge to generate a standard syllabus." }],
            responseFormat: { type: 'json_object' }
          });
          return { ...extractJSON(fallbackResponse.choices?.[0]?.message?.content as string || '{}'), sources: [] };
        }
        return { ...data, sources: [] };
      } else if (config.provider === 'meta') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true });
      }

      if (client) {
        const response = await client.chat.completions.create({
          model: config.model,
          messages: [{ role: 'user', content: finalPrompt }],
          response_format: { type: 'json_object' }
        });
        const data = extractJSON(response.choices[0].message.content || '{}');
        
        if (!data.sections || data.sections.length === 0) {
          const fallbackResponse = await client.chat.completions.create({
            model: config.model,
            messages: [{ role: 'user', content: finalPrompt + "\nNOTE: Use your internal knowledge to generate a standard syllabus." }],
            response_format: { type: 'json_object' }
          });
          return { ...extractJSON(fallbackResponse.choices[0].message.content || '{}'), sources: [] };
        }
        return { ...data, sources: [] };
      }
      throw new Error("Unsupported provider configuration");
    });
  }
}

export async function fetchDynamicSyllabus(prefs: UserPreferences): Promise<SyllabusData> {
  return withProviderFailover(prefs, fetchDynamicSyllabusOnce);
}

export async function generateQuestions(
  topic: Topic,
  prefs: UserPreferences,
  count: number = 5,
  syllabus?: SyllabusData | null,
  sectionName?: string
): Promise<Question[]> {
  const questions = await withProviderFailover(prefs, (p) =>
    generateQuestionsOnce(topic, p, count, syllabus, sectionName)
  );

  // Generate images for questions that need them (best-effort, Gemini only)
  return Promise.all(questions.map(async (q) => {
    if (q.needsImage) {
      const imageUrl = await generateImageForQuestion(q.text, prefs);
      return { ...q, imageUrl };
    }
    return q;
  }));
}

async function generateQuestionsOnce(
  topic: Topic, 
  prefs: UserPreferences, 
  count: number,
  syllabus?: SyllabusData | null,
  sectionName?: string
): Promise<(Question & { needsImage: boolean })[]> {
  const config = prefs.aiConfig;
  if (!config) throw new Error("AI Configuration missing");

  const currentYear = new Date().getFullYear();
  const prevYear = currentYear - 1;
  const subjectContext = prefs.subject ? `for ${prefs.subject}` : "";
  const stateContext = prefs.state ? `in ${prefs.state}` : "";
  
  const syllabusContext = syllabus ? `
  OFFICIAL SYLLABUS CONTEXT:
  - Exam Pattern: ${syllabus.examPattern}
  - Marking Scheme: ${syllabus.negativeMarking}
  - Exam Info: ${syllabus.examInfo}
  - Cutoff Trends: ${syllabus.cutoff}
  ` : "";

  const sectionContext = sectionName ? `
  TARGET SECTION: "${sectionName}"
  Focus ONLY on questions relevant to this section of the ${prefs.examType} exam.
  ` : "";

  const prompt = `SEARCH GROUNDING REQUIRED: You are an elite question designer for ${prefs.examType}.
  Research the ACTUAL level and type of questions asked in recent (${prevYear}-${currentYear}) papers for:
  - Exam: ${prefs.examType} ${stateContext}
  - Class: ${prefs.className}
  - Chapter/Topic: "${topic.name}" ${subjectContext}
  - Language: ${prefs.language}
  ${syllabusContext}
  ${sectionContext}

  Generate ${count} original, high-difficulty questions matching the target exam's standard.
  
  CRITICAL: 
  - Ensure the questions align with the OFFICIAL SYLLABUS and EXAM PATTERN provided above.
  - If the exam is for a specific level (e.g., Graduation level), the questions MUST reflect that difficulty.
  - For ${prefs.examType}, focus on the specific sub-topics and trends found in recent years.

  STRICT CONTENT RULES:
  1. CONCEPTUAL FOCUS: Prioritize logic, calculations, and multi-step reasoning.
  2. LANGUAGE: All text and explanations MUST be in ${prefs.language}.
  3. EXPLANATIONS: Provide a concise explanation for the correct answer (between 10 to 40 words).
  4. IMAGE NEED: For each question, indicate if an illustration would be helpful (needsImage: true/false).

  Format as JSON array of questions.`;

  let questions: (Question & { needsImage: boolean })[] = [];

  if (config.provider === 'google') {
    questions = await callAI('google', prefs, async (apiKey) => {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: config.model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                text: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING }, minItems: 4, maxItems: 4 },
                correctAnswer: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
                difficulty: { type: Type.STRING },
                needsImage: { type: Type.BOOLEAN }
              },
              required: ['id', 'text', 'options', 'correctAnswer', 'explanation', 'difficulty', 'needsImage']
            }
          }
        }
      });
      return extractJSON(response.text || '[]');
    });
  } else {
    questions = await callAI(config.provider, prefs, async (apiKey) => {
      let client;
      const baseURL = config.baseURL || (
        config.provider === 'meta' ? 'https://api.groq.com/openai/v1' :
        config.provider === 'deepseek' ? 'https://api.deepseek.com' :
        undefined
      );

      if (config.provider === 'openai') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true });
      } else if (config.provider === 'anthropic') {
        const text = await claudeText(apiKey, config.model, [{ role: 'user', content: prompt + "\nReturn ONLY JSON array." }]);
        const result = extractJSON(text || '{}');
        return Array.isArray(result) ? result : (result.questions || []);
      } else if (config.provider === 'deepseek') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true });
      } else if (config.provider === 'mistral') {
        const mistral = new Mistral({ apiKey });
        const response = await mistral.chat.complete({
          model: config.model,
          messages: [{ role: 'user', content: prompt + "\nReturn ONLY JSON array." }],
          responseFormat: { type: 'json_object' }
        });
        const result = extractJSON(response.choices?.[0]?.message?.content as string || '{}');
        return Array.isArray(result) ? result : (result.questions || []);
      } else if (config.provider === 'meta') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true });
      }

      if (client) {
        const response = await client.chat.completions.create({
          model: config.model,
          messages: [{ role: 'user', content: prompt + "\nReturn ONLY JSON array." }],
          response_format: { type: 'json_object' }
        });
        const result = extractJSON(response.choices[0].message.content || '{}');
        return Array.isArray(result) ? result : (result.questions || []);
      }
      return [];
    });
  }

  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error(`${PROVIDER_LABELS[config.provider]} returned no questions`);
  }
  return questions;
}

let imageGenUnavailable = false;

async function generateImageForQuestion(text: string, prefs: UserPreferences): Promise<string | undefined> {
  // Image generation is optional garnish and is usually NOT included in free
  // tiers. Call it directly instead of via callAI(): a 429 here must not mark
  // the student's (often only) Gemini key as exhausted for text generation.
  const apiKey = getBestKey('google', prefs);
  if (!apiKey || imageGenUnavailable) return undefined;
  try {
    return await (async () => {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            {
              text: `Generate a clear, educational illustration for the following question in ${prefs.language}: "${text}". 
              The illustration should be simple, clean, and helpful for a student in ${prefs.className}. 
              CRITICAL: DO NOT reveal the answer in the image. The image should provide context, a diagram, or a visual representation of the problem, NOT the solution or the final answer.
              Avoid text in the image. Focus on diagrams, shapes, or objects mentioned in the question.`,
            },
          ],
        },
        config: {
          imageConfig: {
            aspectRatio: "1:1",
            imageSize: "512px"
          }
        }
      });

      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
          return `data:image/png;base64,${part.inlineData.data}`;
        }
      }
      return undefined;
    })();
  } catch (error: any) {
    const msg = String(error?.message || error).toLowerCase();
    if (msg.includes('429') || msg.includes('quota') || msg.includes('403') || msg.includes('permission')) {
      // Don't retry (and burn latency) for every remaining question this session.
      imageGenUnavailable = true;
    }
    console.warn("Image generation skipped:", error);
    return undefined;
  }
}
