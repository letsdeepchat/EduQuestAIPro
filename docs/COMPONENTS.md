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
- **Loading State:** Displays a detailed loading screen while the syllabus is being researched and generated.

### 5. `Quiz.tsx`
A dynamic question engine that generates and evaluates practice tests.
- **Question Generation:** Calls `generateQuestions` to create topic-specific questions.
- **Timer:** Tracks the time taken for each quiz.
- **Interactive UI:** Allows students to select answers and view immediate feedback.
- **Visual Aids:** Displays AI-generated images for each question.
- **Score Tracking:** Keeps track of the student's score and progress through the quiz.

### 6. `InterviewSession.tsx`
A real-time chat interface with voice support for mock interviews.
- **Chat History:** Displays the conversation between the student and the AI interviewer.
- **Voice Support:** Integrates Speech-to-Text (STT) and Text-to-Speech (TTS).
- **Mentor Mode Toggle:** Allows students to switch between "Interviewer" and "Mentor" modes.
- **Accuracy Scoring:** Displays a score and feedback for each student response.
- **Professional UI:** Designed to simulate a formal interview environment.

### 7. `ReviewScreen.tsx`
A detailed scorecard that shows the student's performance after a quiz.
- **Score Summary:** Displays the final score and time taken.
- **Question Review:** Shows each question, the student's answer, the correct answer, and the AI-generated explanation.
- **Action Buttons:** Allows students to "Retake Quiz" or "Back to Dashboard."

### 8. `ErrorBoundary.tsx`
A global error boundary that catches and displays unexpected application errors.
- **User-Friendly UI:** Provides a clear error message and a "Try Again" button.
- **Error Logging:** Logs the error to the console for debugging.

## UI Library & Styling

### Tailwind CSS
The application uses Tailwind CSS for all styling, ensuring a clean, modern, and responsive UI.

### Lucide React
All icons in the application are imported from the `lucide-react` library.

### Motion (Framer Motion)
The application uses `motion` from `motion/react` for smooth transitions and animations.

## Conclusion
The component architecture of EduQuestAI Prep is designed for maintainability and scalability, allowing for easy updates and the addition of new features in the future.
