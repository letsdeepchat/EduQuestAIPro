import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
    // Keys from a local .env are only read by the dev server. Every build (the
    // APK bundle and any web deployment) ships with none: a bundle is public,
    // so each student brings their own key, stored on their device.
    const env = mode === 'development' ? loadEnv(mode, '.', '') : {} as Record<string, string>;
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        hmr: false,
      },
      plugins: [react(), tailwindcss()],
      // Workers load code on demand (the unzipper), which needs ES modules.
      worker: { format: 'es' },
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY || env.GOOGLE_MAPS_PLATFORM_KEY || ''),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY || ''),
        'process.env.GOOGLE_MAPS_PLATFORM_KEY': JSON.stringify(env.GOOGLE_MAPS_PLATFORM_KEY || ''),
        'process.env.OPENAI_API_KEY': JSON.stringify(env.OPENAI_API_KEY || ''),
        'process.env.ANTHROPIC_API_KEY': JSON.stringify(env.ANTHROPIC_API_KEY || ''),
        'process.env.OPENROUTER_API_KEY': JSON.stringify(env.OPENROUTER_API_KEY || ''),
        'process.env.MISTRAL_API_KEY': JSON.stringify(env.MISTRAL_API_KEY || ''),
        'process.env.DEEPSEEK_API_KEY': JSON.stringify(env.DEEPSEEK_API_KEY || ''),
        'process.env.GROQ_API_KEY': JSON.stringify(env.GROQ_API_KEY || ''),
        'process.env.META_API_KEY': JSON.stringify(env.META_API_KEY || '')
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
