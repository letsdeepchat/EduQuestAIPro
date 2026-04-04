# EduQuestAI Prep - Feature Documentation

EduQuestAI Prep is a feature-rich application designed to provide a comprehensive and interactive exam preparation experience. This document details each feature and how it benefits the student.

## Core Features

### 1. Dynamic Syllabus Generation
The application generates a detailed syllabus for any exam type, subject, and language.
- **Official Syllabus Research:** Uses deep search grounding to research the latest official notifications (SSC, UPSC, State Boards, etc.) for the current year.
- **State-Specific Selection:** For "State Police Constable" exams, students can select their specific Indian state (e.g., Uttar Pradesh, Maharashtra, Delhi) to get a localized syllabus and exam pattern.
- **Structured Content:** The generated syllabus is organized into sections, each with a set of specific topics.
- **Study Plan:** Provides a high-level study plan to guide the student's preparation.
- **Exam Info:** Includes key details like total marks, questions, negative marking, and cutoff trends.
- **Sources:** Lists the sources used to generate the syllabus for transparency.

### 2. Interactive Practice Quizzes
Students can test their knowledge with AI-generated practice quizzes that simulate real exam environments.
- **Topic-Specific:** Quizzes are generated based on the specific topics within the syllabus.
- **Exam-Specific Alignment:** Questions are generated using the researched official syllabus context, ensuring they match the target exam's difficulty and pattern.
- **Section Switching:** For combined papers, students can switch between sections (e.g., English, Quant, Reasoning, GA) using a dropdown menu.
- **Question Palette:** A real-time status tracker shows which questions are Attempted (Green), Touched (Yellow), or Not Touched (Gray).
- **Smart Time Management:** Calculates a target time per question and provides visual color-coded alerts (Green/Yellow/Red) based on the student's speed.
- **AI-Generated Questions:** Each question is created on-the-fly, ensuring a fresh set of challenges every time.
- **Visual Aids:** Uses Gemini Image generation to create relevant images for each question, enhancing the learning experience.
- **Detailed Explanations:** Provides a thorough explanation for each answer, helping students learn from their mistakes.
- **Difficulty Levels:** Questions are categorized by difficulty (Easy, Medium, Hard).
- **Scorecard:** A detailed review screen shows the student's performance, including a score and a review of all questions.
- **Global Percentile:** Calculates a dynamic "Global Percentile" based on the student's accuracy compared to other users in the same exam category, blended with their actual score for a more intuitive feel.
- **PDF Report Generation:** Students can download a professional PDF report containing the full list of questions, their selected answers, correct answers, and detailed AI-generated explanations for offline review.

### 3. AI Interview Sessions
A unique feature that prepares students for the personality test or interview stage of their exams.
- **Realistic Simulation:** Conducts a mock interview in the student's chosen language (English or Hindi).
- **Voice Support:** Full support for Speech-to-Text (STT) and high-quality Text-to-Speech (TTS) using Gemini.
- **Accuracy Matching:** Analyzes the student's responses for factual accuracy, communication quality, and relevance.
- **Response Scoring:** Provides a "Response Accuracy Score" (out of 100%) and brief feedback after every response.
- **Mentor Mode:** Students can ask for guidance (e.g., "How should I answer this?") and receive expert advice without breaking the interview flow.
- **Professional Tone:** The AI maintains a professional and encouraging tone throughout the session.

### 4. Progress Tracking
The application helps students stay organized and motivated.
- **Mastered Topics:** Students can mark topics as "Mastered" to track their progress through the syllabus.
- **Visual Indicators:** The dashboard shows which topics have been completed.
- **Persistent Progress:** Progress is saved to `localStorage`, ensuring it's remembered across sessions.

### 5. Multi-Language Support
EduQuestAI Prep is accessible to a wider audience with support for:
- **English:** The primary language for most competitive exams.
- **Hindi:** A crucial language for many state-level and national exams in India.
- **Dynamic Translation:** The AI adapts its responses and content generation to the student's selected language.

### 6. AI Configuration & Key Management
A powerful dashboard for managing AI providers and API keys.
- **Multi-Provider Support:** Gemini, OpenAI, Anthropic, Mistral, DeepSeek, and Groq.
- **Smart Key Rotation:** Automatically rotates through multiple API keys to maximize free usage.
- **System Secret Detection:** Indicates when a system-level secret key is being used.
- **Optimization Section:** Explains how to maximize free daily token usage.

## User Experience (UX) Features

### 1. Intuitive Setup
A simple setup screen guides the student through selecting their language, class, and exam type.

### 2. Responsive Design
The application is built with Tailwind CSS, ensuring it works seamlessly on desktops, tablets, and mobile devices.

### 7. High-Performance Text Rendering (Pretext.js)
The application uses **Pretext.js** to deliver a "next-level" user experience.
- **Instant Layouts:** Pre-calculates text dimensions to prevent "jank" or layout shifts during content loading.
- **Fluid AI Streaming:** Ensures that as AI responses stream in, the UI remains stable and responsive.

### 8. Defensive UI & Error Resilience
- **React Error #31 Prevention:** Uses `safeRender` to handle complex AI data structures gracefully.
- **Smart Retries:** Automatically retries AI calls with different keys upon failure.
- **Global Error Boundary:** Catches and displays unexpected application errors with a user-friendly recovery system.

### 4. Accessibility
- **Voice Interaction:** Enables students to interact with the app using their voice.
- **Clear Typography:** Uses Inter and JetBrains Mono for high legibility.
- **High Contrast:** Designed with sufficient color contrast for readability.

## Conclusion
EduQuestAI Prep is more than just a prep app; it's a personalized AI tutor that adapts to the student's needs, providing a comprehensive and engaging learning journey.
