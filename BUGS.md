# EduQuest AI - Bug Report & Analysis

## 1. Accessibility Issues
- **Status:** Fixed
- **Details:** Form controls in `ModelSelector` are fully associated with their labels (`htmlFor` and `id` are present), providing excellent support for screen readers and automated tests.

## 2. Brittle JSON Parsing
- **Status:** Fixed
- **Details:** The `aiService.ts` implements a multi-stage `extractJSON` utility which trims code blocks (json, ```), locates braces & brackets, handles unquoted keys, and strips trailing commas before parsing. This ensures compatibility with talkative LLM responses.

## 3. Hardcoded Image Generation Key
- **Status:** Fixed
- **Details:** `generateImageForQuestion` utilizes the resilient `callAI('google', prefs, ...)` flow, retrieving keys from the optimized `getBestKey` rotation logic rather than hardcoding. It fails silently or recovers cleanly if no Google keys are available.

## 4. Meta Llama Endpoint
- **Status:** Fixed
- **Details:** Selecting 'Meta Llama' or 'DeepSeek' correctly uses the derived `baseURL` local variable in `aiService.ts` and falls back gracefully to standard defaults like `https://api.groq.com/openai/v1` and `https://api.deepseek.com` if not manually set, enabling smooth third-party integration.

## 5. Interview Session TTS Fallback
- **Status:** Fixed
- **Details:** Implemented a robust system voice fallback path using standard `speechSynthesis` in context of browser restrictions when the modern Google TTS API is unavailable.

## 6. Race Conditions in Quiz/Interview
- **Status:** Analyzed & Mitigated
- **Details:** State-locking and single-session initialization on load prevent multiple API calls during rapid view toggles.


---

## Proposed Test Plan

### Unit Tests
- `aiService.ts`: Test `extractJSON` with various malformed AI responses.
- `ModelSelector.tsx`: Test persistence and state management (Done).

### Integration Tests
- `App.tsx`: Test the flow from configuration to syllabus generation.
- `Quiz.tsx`: Test scoring logic and state transitions.

### End-to-End Tests
- Full flow: Config -> Setup -> Syllabus -> Quiz -> Results.
- Full flow: Config -> Setup -> Syllabus -> Interview -> Feedback.
