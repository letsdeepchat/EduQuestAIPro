# EduQuestAI Prep - Component Documentation

EduQuestAI Prep is built with a modular and reusable component architecture. This document details the key components and their roles in the application.

## Core Components

### 1. `App.tsx`
The root component that orchestrates the overall application flow.
- **State Management:** Manages the global `prefs` (UserPreferences), `aiConfig` (AIConfig), and `apiKeys` (AIKeyEntry[]) states.
- **Navigation:** Handles switching between the `SetupScreen`, `Dashboard`, `Quiz`, `InterviewSession`, and `ReviewScreen`.
- **Persistence:** Loads and saves user preferences and API keys to `localStorage`.

### 2. `SetupScreen.tsx`
The initial screen that guides the student through the setup process.
- **Language Selection:** Allows students to choose between English and Hindi.
- **Class Selection:** Provides a list of classes (Class 6 - 12, Graduate, Professional).
- **Exam Type Selection:** Categorizes exams into Olympiad, Entrance, and Competitive.
- **State Selection:** Dynamically prompts for an Indian state when "State Police Constable" is selected.
- **Form Validation:** Ensures all required fields are filled before proceeding.

### 3. `ModelSelector.tsx`
A specialized dashboard for managing AI configurations and API keys.
- **Provider Selection:** Allows students to choose a primary AI provider (Gemini, OpenAI, etc.).
- **Multi-Key Input:** Provides input fields for multiple API keys for each provider.
- **Status Indicators:** Shows the status of each provider's key (Active, Exhausted, Invalid).
- **Optimization Section:** Explains how to maximize free daily token usage.
- **System Secret Detection:** Indicates when a system-level secret key is being used.

### 4. `Dashboard.tsx`
The main hub for students to view their syllabus and start practice sessions.
- **Syllabus Display:** Shows the generated syllabus organized into sections and topics.
- **Progress Tracking:** Allows students to mark topics as "Mastered."
- **Action Buttons:** Provides buttons to start a "Practice Quiz" or an "Interview Session."
- **Loading State:** Displays a detailed loading screen with reassuring messages while the syllabus is being researched and generated.

### 5. `Quiz.tsx` and `components/exam/`
The AI returns question data only (JSON); the layout is a fixed set of components.
- **`Quiz.tsx`:** plans the paper (`services/examPlan.ts`), streams questions in
  batches of five, two at a time (`services/questionStream.ts`), and shows the
  loading, error or exam view. The first batch to finish is shown at once; later
  batches are appended in paper order as low-priority updates.
- **`ExamPaperView`:** the exam screen: top bar, one question, bottom navigation
  (Previous, Mark for Review, Next / Submit), palette and submit check.
- **`ExamTimerHeader`:** title, subject badge, `Q n/N`, countdown (the only part
  that re-renders every second) and the palette button.
- **`QuestionCard`:** MCQ, numerical, assertion-reason, passage and step-by-step
  questions; also used by `ReviewScreen`.
- **`OptionList`:** A–D rows with selected / correct / wrong states.
- **`ReasoningExplanationDrawer`:** collapsible solution labelled by subject
  (working for maths, steps for reasoning, explanation for science and GK).
- **`DiagramAssetSlot`:** draws a figure only when a question needs one, after
  the text is on screen; shows the figure description if it can't be drawn.
- **`QuestionPaletteGrid`** and **`ScoreSummaryView`:** all questions by section,
  and the answered / unanswered / marked summary before submitting.
- **`mathText`:** turns LaTeX the model slips in into readable Unicode maths.

### 6. `InterviewSession.tsx`
A real-time chat interface with voice support for mock interviews.
- **Chat History:** Displays the conversation between the student and the AI interviewer.
- **Voice Support:** Integrates Speech-to-Text (STT) and Text-to-Speech (TTS).
- **Mentor Mode Toggle:** Allows students to switch between "Interviewer" and "Mentor" modes.
- **Accuracy Scoring:** Displays a score and feedback for each student response.

### 7. `ReviewScreen.tsx`
A detailed scorecard that shows the student's performance after a quiz.
- **Score Summary:** Displays the final score, time taken, and Global Percentile.
- **Question Review:** Shows each question, the student's answer, the correct answer, and the AI-generated explanation.
- **PDF Generation:** Integrates `jspdf` and `html2canvas` to allow students to download their results as a professional PDF report.
- **Action Buttons:** Allows students to "Retake Quiz" or "Back to Dashboard."

### 8. `ErrorBoundary.tsx`
A global error boundary that catches and displays unexpected application errors.
- **User-Friendly UI:** Provides a clear error message and a "Try Again" button.
- **Error Logging:** Logs the error to the console for debugging.

### 9. `PretextText.tsx`
A high-performance text component using **Pretext.js**.
- **Layout Calculation:** Pre-calculates text dimensions using font metrics.
- **Performance:** Prevents layout thrashing in dynamic content areas.

### 10. `renderUtils.tsx`
A utility library for defensive rendering.
- **safeRender:** A robust function that handles potentially complex AI-generated objects, preventing React Error #31 by ensuring all data is rendered as valid React children.

## UI Library & Styling

### Tailwind CSS
The application uses Tailwind CSS for all styling, ensuring a clean, modern, and responsive UI.

### Lucide React
All icons in the application are imported from the `lucide-react` library.

### Motion (Framer Motion)
The application uses `motion` from `motion/react` for smooth transitions and animations.

## Conclusion
The component architecture of EduQuestAI Prep is designed for maintainability and scalability, allowing for easy updates and the addition of new features in the future.
