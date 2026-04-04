# EduQuestAI Prep - Architecture Documentation

EduQuestAI Prep is a modern, full-stack web application built with React, TypeScript, and Vite. Its architecture is designed to be modular, resilient, and highly interactive.

## Core Architecture Principles

### 1. Client-Side First
The application is primarily client-side (SPA), ensuring a fast and responsive user interface. All AI interactions occur directly from the browser to the respective AI provider APIs, minimizing latency and server-side overhead.

### 2. Multi-Provider AI Abstraction
A central `aiService.ts` acts as the abstraction layer for all AI interactions. It handles:
- **Provider Selection:** Dynamically chooses the correct SDK (Google GenAI, OpenAI, Anthropic, Mistral) based on user preferences.
- **Smart Key Rotation:** Manages a pool of API keys and rotates them upon encountering quota or authentication errors.
- **Error Normalization:** Standardizes error messages across different providers for consistent UI feedback.

### 3. State Management
The application uses React's built-in `useState`, `useReducer`, and `useContext` (via props) for state management:
- **User Preferences:** Managed at the root (`App.tsx`) and persisted to `localStorage`.
- **Quiz State:** Managed within the `Quiz.tsx` component, tracking questions, scores, and user answers.
- **Interview Session:** Maintains a chat history and session state for real-time interaction.

### 4. Data Layer (Firebase)
The application uses Firebase for user-related data and global rankings:
- **Authentication:** Google Login for secure student identity.
- **Score Tracking:** Saves quiz results (score, accuracy, exam type) to Firestore.
- **Global Percentile:** A sophisticated logic in `firebase.ts` calculates a student's rank by comparing their accuracy with up to 1000 other users in the same exam category. It uses a weighted blend of rank and accuracy for small sample sizes to ensure a high-quality user experience from the first user.

### 5. High-Performance Text Layout (Pretext.js)
The application integrates **Pretext.js** for text rendering in performance-critical areas (Dashboard, Quiz, Interview). This allows for:
- **Zero Layout Thrashing:** Text dimensions are calculated using font metrics before DOM insertion.
- **Fluid AI Streaming:** Smooth rendering of dynamic AI content without page jumps.

### 6. Defensive Rendering (safeRender)
A specialized `safeRender` utility in `lib/renderUtils.tsx` ensures that complex objects returned by AI models (e.g., objects with `summary` or `changes` keys) are rendered safely as strings or structured blocks, preventing React Error #31.

## System Components

### Frontend Layer (React + Tailwind CSS)
- **App.tsx:** The root component that orchestrates the overall flow (Setup -> Dashboard -> Quiz/Interview).
- **ModelSelector.tsx:** A specialized component for managing AI configurations and API keys.
- **Dashboard.tsx:** The main hub for students to view their syllabus and start practice sessions. Uses `PretextText` for smooth topic rendering.
- **Quiz.tsx:** A dynamic question engine with section switching and real-time status tracking.
- **InterviewSession.tsx:** A real-time chat interface with voice support (STT/TTS). Uses `PretextText` for fluid chat bubbles.
- **ReviewScreen.tsx:** A detailed scorecard with Global Percentile display and PDF report generation using `jspdf` and `html2canvas`.

### Service Layer (TypeScript)
- **aiService.ts:** The "brain" of the application. It contains the logic for:
  - `fetchDynamicSyllabus`: Uses Google Search grounding to research and generate syllabi.
  - `generateQuestions`: Creates practice questions based on syllabus topics.
  - `generateImageForQuestion`: Uses Gemini Image generation for visual aids.
  - `callAI`: A resilient wrapper for all AI calls with key rotation and retry logic.

### Data Persistence (Local Storage)
The application uses the browser's `localStorage` for all persistent data:
- `edu_quest_user_prefs`: Stores language, class, and exam type.
- `edu_quest_ai_config`: Stores the primary AI provider and model.
- `edu_quest_all_keys`: Stores the pool of API keys for all providers.
- `edu_quest_mastered_topics`: Tracks the student's progress through the syllabus.

## Data Flow Diagram

1. **User Input:** The student selects an exam and provides API keys.
2. **Configuration:** `App.tsx` saves these to `localStorage` and updates the global `prefs` state.
3. **Syllabus Generation:**
   - `Dashboard` calls `fetchDynamicSyllabus`.
   - `aiService` uses `callAI` to select a Gemini key and call the model with search grounding.
   - The generated syllabus is returned and displayed.
4. **Practice Session:**
   - The student selects a topic and starts a Quiz.
   - `Quiz` calls `generateQuestions`.
   - `aiService` uses `callAI` to rotate through available keys and generate content.
5. **Interview Session:**
   - The student starts an Interview.
   - `InterviewSession` initializes a chat session with the selected provider.
   - Voice input is converted to text (STT) and AI responses are converted to audio (TTS) using Gemini.

## API Key Management & Rotation Logic

The `callAI` function in `aiService.ts` is the core of the rotation logic:
1. **Key Selection:** `getBestKey` looks for an active user-provided key for the provider. If none are found, it falls back to system environment variables.
2. **Execution:** The AI operation is attempted with the selected key.
3. **Error Handling:**
   - If a `429` (Quota Exceeded) or `401` (Unauthorized) error occurs:
     - The current key is marked as `exhausted` or `invalid` in the `keyStates` map.
     - The function recursively calls itself to try the next available key.
4. **Retry Limit:** The system will attempt to rotate through all available keys before finally returning an error to the UI.

## Security Considerations
- **Client-Side Keys:** API keys are stored only in the user's browser (`localStorage`). They are never sent to a central server.
- **Environment Variables:** System-level keys are exposed to the browser via Vite's `define` block, allowing the app to function even if the user provides no keys.
- **Masking:** The UI masks API keys by default to prevent shoulder-surfing.

## Conclusion
The architecture of EduQuestAI Prep is built for the modern student: fast, resilient, and cost-effective. By abstracting the complexities of multiple AI providers and managing API keys intelligently, it provides a seamless and powerful learning platform.
