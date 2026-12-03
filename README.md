# EduQuestAI Prep - AI-Powered Exam Preparation

EduQuestAI Prep is a comprehensive, AI-powered examination preparation platform designed to provide students with a personalized and highly interactive learning experience.

## Quick Links
- **Documentation:** [docs/README.md](./docs/README.md)
- **App URL:** [https://ais-dev-j5hune7abfaypcbqb2do6y-416772042558.asia-east1.run.app](https://ais-dev-j5hune7abfaypcbqb2do6y-416772042558.asia-east1.run.app)
- **Shared App URL:** [https://ais-pre-j5hune7abfaypcbqb2do6y-416772042558.asia-east1.run.app](https://ais-pre-j5hune7abfaypcbqb2do6y-416772042558.asia-east1.run.app)

## Key Features
- **Dynamic Syllabus Generation:** Researches and generates detailed syllabi for any exam type, subject, and language using Google Search grounding.
- **Interactive Practice Quizzes:** Generates practice questions tailored to the specific syllabus sections, complete with AI-generated visual aids.
- **AI Interview Sessions:** Conducts personality tests and mock interviews with real-time feedback, accuracy scoring, and "Mentor Mode" for guidance.
- **Multi-Key API Management:** Intelligently manages multiple API keys per provider to maximize free usage and ensure resilience.

## Android App
A free Android app (Capacitor) is built from the same code. No API keys ship in the APK; students add their own Gemini (free tier), OpenRouter (free models only), Claude and/or OpenAI keys; one key is enough, and the app automatically switches to the next model or provider when one hits a limit, in an order the student can set in AI Core. Exams open in seconds: a few starter questions are written for every section in parallel and shown in pre-built exam components while the rest load in the background. The syllabus screen is pre-built too and fills in place from the research JSON. Download the APK from the latest GitHub Release or the "Android APK" workflow run. See [docs/ANDROID.md](./docs/ANDROID.md).

## Getting Started
To get started with development, please refer to the [Development Documentation](./docs/DEVELOPMENT.md).

---

## License
This project is licensed under the MIT License.
