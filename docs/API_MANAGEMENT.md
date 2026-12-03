# EduQuestAI Prep - API Key Management & Token Optimization

EduQuestAI Prep is designed to be a student-friendly platform that maximizes the utility of free-tier AI services. This document explains the sophisticated API key management system implemented in the application.

## The Problem: Free Tier Limitations
Most AI providers (Google, OpenAI, Anthropic, etc.) offer a free tier with a limited number of tokens or requests per day. For a student preparing for a comprehensive exam, these limits can be reached quickly, interrupting their study flow.

## The Solution: Multi-Key Rotation
EduQuestAI Prep solves this by allowing users to provide multiple API keys for each provider. The application then intelligently manages these keys to ensure a continuous and free learning experience.

### Key Management Features

#### 1. Multi-Provider Support
The application supports a wide range of AI providers, each with its own API key:
- **Google Gemini:** `GEMINI_API_KEY`
- **OpenAI:** `OPENAI_API_KEY`
- **Anthropic:** `ANTHROPIC_API_KEY`
- **OpenRouter:** `OPENROUTER_API_KEY` (free models via `openrouter/free`)
- **Mistral AI:** `MISTRAL_API_KEY`
- **DeepSeek:** `DEEPSEEK_API_KEY`
- **Groq (Meta Llama):** `GROQ_API_KEY`

#### 2. Key Pool Management
In the `ModelSelector` component, students can enter one or more API keys for any of the supported providers. These keys are stored in a pool within the application state and persisted to `localStorage`.

#### 3. Intelligent Key Selection (`getBestKey`)
When an AI call is made, the `getBestKey` function in `aiService.ts` selects the best available key for the requested provider:
- **Priority 1:** Active user-provided keys that have not been marked as exhausted or invalid.
- **Priority 2:** System-level environment variables (if no user keys are available).
- **Usage Tracking:** The system tracks the `usageCount` for each key to provide feedback to the user.

#### 4. Automatic Rotation & Resilience (`callAI`)
The `callAI` wrapper function is the heart of the rotation logic. It handles the following scenarios:
- **Quota Exceeded (429):** If a key returns a quota error, it is marked as `exhausted` in the `keyStates` map. The system then automatically selects the next available key and retries the operation.
- **Authentication Error (401):** If a key is invalid, it is marked as `invalid` and the system rotates to the next key.
- **Retry Logic:** The system will continue to rotate through all available keys for the provider before finally returning an error to the user.

### Student Token Optimization Strategy
The application encourages students to:
1. **Gather Multiple Keys:** Create multiple free accounts across different AI providers.
2. **Input All Keys:** Enter all these keys into the `ModelSelector`.
3. **Combined Daily Limit:** By doing so, a student can effectively combine the daily free limits of all their keys (e.g., 100k tokens from Key A + 100k from Key B + 100k from Key C = 300k tokens per day).

### Visual Feedback in the UI
The `ModelSelector` provides clear feedback to the student:
- **Status Indicators:** A green dot indicates a detected and active key, while a gray dot indicates no key is available.
- **System Secret Detection:** The UI explicitly shows when a system-level secret key is being used.
- **Optimization Section:** A dedicated section explains the benefits of providing multiple keys to maximize free daily token usage.

## Implementation Details

### `AIKeyEntry` Interface
```typescript
export interface AIKeyEntry {
  provider: AIProvider;
  key: string;
  status: 'active' | 'exhausted' | 'invalid';
  lastUsed?: number;
  usageCount: number;
}
```

### `KeyState` Management
The `aiService.ts` maintains a `keyStates` Map to track the status of each key in real-time during the application's lifecycle.

### Error Normalization
The `formatError` function ensures that errors from different providers are parsed correctly to identify quota and authentication issues, triggering the rotation logic.

## Conclusion
By implementing this intelligent API key management system, EduQuestAI Prep empowers students to leverage the full power of modern AI for free, ensuring their preparation is never limited by a single provider's quota.
