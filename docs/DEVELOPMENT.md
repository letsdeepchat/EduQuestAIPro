# EduQuestAI Prep - Development Documentation

EduQuestAI Prep is a modern web application built with a focus on developer productivity and code quality. This document details the setup, scripts, and development guidelines for the project.

## Tech Stack

### Frontend
- **React 18+:** The core UI library.
- **TypeScript:** For type safety and better developer experience.
- **Vite:** The build tool and development server.
- **Tailwind CSS:** For utility-first styling.
- **Lucide React:** For a comprehensive set of icons.
- **Motion (Framer Motion):** For animations and transitions.

### AI Integration
- **@google/generative-ai:** SDK for Google Gemini models.
- **OpenAI:** SDK for OpenAI models.
- **@anthropic-ai/sdk:** SDK for Anthropic models.
- **@mistralai/mistralai:** SDK for Mistral models.

## Project Structure

```
/
├── App.tsx             # Root application component
├── components/         # Reusable UI components
│   ├── Dashboard.tsx
│   ├── InterviewSession.tsx
│   ├── ModelSelector.tsx
│   ├── Quiz.tsx
│   └── ...
├── services/           # Business logic and AI integration
│   └── aiService.ts    # Central AI service
├── types.ts            # Global TypeScript types and interfaces
├── constants.ts        # Global constants and configuration
├── index.tsx           # Entry point for the React application
├── index.html          # Main HTML file
├── package.json        # Project dependencies and scripts
└── tsconfig.json       # TypeScript configuration
```

## Setup & Installation

### 1. Clone the Repository
```bash
git clone <repository-url>
cd edu-quest-ai
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Environment Variables
Create a `.env` file in the root directory and add your API keys:
```env
GEMINI_API_KEY=your_gemini_key
OPENAI_API_KEY=your_openai_key
ANTHROPIC_API_KEY=your_anthropic_key
MISTRAL_API_KEY=your_mistral_key
DEEPSEEK_API_KEY=your_deepseek_key
GROQ_API_KEY=your_groq_key
```
Note: These keys are also exposed to the browser via Vite's `define` block in `vite.config.ts`.

### 4. Start the Development Server
```bash
npm run dev
```
The application will be available at `http://localhost:3000`.

## Available Scripts

- `npm run dev`: Starts the Vite development server.
- `npm run build`: Builds the application for production.
- `npm run preview`: Previews the production build locally.
- `npm run lint`: Runs ESLint to check for code quality issues.
- `npm run type-check`: Runs TypeScript's `tsc` to check for type errors.

## Development Guidelines

### 1. Type Safety
Always use TypeScript interfaces and types for all data structures. Define global types in `types.ts`.

### 2. Component Design
- Keep components small and focused on a single responsibility.
- Use Tailwind CSS for all styling.
- Use `motion` for all animations and transitions.
- Use `lucide-react` for all icons.

### 3. AI Integration
- All AI calls should flow through the `callAI` function in `aiService.ts`.
- Use the `getBestKey` logic to ensure resilience and maximize free usage.
- Always handle AI errors gracefully and provide helpful feedback to the user.

### 4. State Management
- Use React's built-in hooks (`useState`, `useEffect`, `useMemo`, `useCallback`) for state management.
- Persist critical user data to `localStorage`.

### 5. Code Quality
- Run `npm run lint` and `npm run type-check` before committing changes.
- Write clean, readable, and well-documented code.

## Conclusion
EduQuestAI Prep is built with modern tools and practices to ensure a high-quality and maintainable codebase. By following these guidelines, you can contribute to the project's success and help students achieve their academic goals.
