# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e.spec.ts >> EduQuestAI Prep E2E >> should navigate through setup
- Location: tests/e2e.spec.ts:10:3

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('h2')
Expected substring: "AI Research in Progress"
Received string:    "API Key Management"
Timeout: 10000ms

Call log:
  - Expect "toContainText" with timeout 10000ms
  - waiting for locator('h2')
    13 × locator resolved to <h2 class="text-2xl font-black uppercase tracking-tight">API Key Management</h2>
       - unexpected value "API Key Management"

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - banner [ref=e4]:
    - generic [ref=e6]:
      - generic [ref=e7] [cursor=pointer]:
        - img [ref=e9]
        - generic [ref=e11]: EduQuestAI
      - navigation [ref=e12]:
        - generic [ref=e13]: "|"
        - generic [ref=e14]: SOF IMO (Math)
        - button "Dashboard" [ref=e15] [cursor=pointer]
        - button "Review Paper" [disabled] [ref=e16]
        - button "Sign In" [ref=e17] [cursor=pointer]
  - main [ref=e18]:
    - generic [ref=e19]:
      - generic [ref=e20]:
        - img [ref=e22]
        - generic [ref=e24]:
          - heading "System Error" [level=3] [ref=e25]
          - paragraph [ref=e26]: "Authentication Error: Your API key is invalid or has expired. (Details: API key not valid. Please pass a valid API key.). Please check your AI Core settings."
        - button [ref=e27] [cursor=pointer]:
          - img [ref=e28]
      - generic [ref=e31]:
        - generic [ref=e32]:
          - generic [ref=e33]:
            - generic [ref=e34]:
              - img [ref=e35]
              - text: Intelligence Hub
            - heading "Configure AI Core" [level=1] [ref=e38]
            - paragraph [ref=e39]: Maximize your free daily tokens by providing multiple API keys. We'll automatically switch when limits are reached.
          - generic [ref=e40]:
            - generic [ref=e41]:
              - generic [ref=e42]:
                - img [ref=e43]
                - text: Primary Provider
              - generic [ref=e45]:
                - button "Select Google Gemini as primary provider" [ref=e46] [cursor=pointer]:
                  - img [ref=e47]
                  - generic [ref=e50]: Google Gemini
                - button "Select OpenAI GPT as primary provider" [ref=e51] [cursor=pointer]:
                  - img [ref=e52]
                  - generic [ref=e54]: OpenAI GPT
                - button "Select Anthropic Claude as primary provider" [ref=e55] [cursor=pointer]:
                  - img [ref=e56]
                  - generic [ref=e59]: Anthropic Claude
                - button "Select DeepSeek as primary provider" [ref=e60] [cursor=pointer]:
                  - img [ref=e61]
                  - generic [ref=e64]: DeepSeek
                - button "Select Meta Llama (Groq) as primary provider" [ref=e65] [cursor=pointer]:
                  - img [ref=e66]
                  - generic [ref=e69]: Meta Llama (Groq)
                - button "Select Mistral AI as primary provider" [ref=e70] [cursor=pointer]:
                  - img [ref=e71]
                  - generic [ref=e73]: Mistral AI
            - generic [ref=e74]:
              - generic [ref=e75]:
                - img [ref=e76]
                - text: Default Architecture
              - generic [ref=e79]:
                - combobox [ref=e80] [cursor=pointer]:
                  - option "Gemini 3.1 Pro" [selected]
                  - option "Gemini 3 Flash"
                  - option "Gemini 3.1 Flash Lite"
                - generic:
                  - img
        - generic [ref=e83]:
          - generic [ref=e84]:
            - generic [ref=e85]:
              - heading "API Key Management" [level=2] [ref=e86]
              - paragraph [ref=e87]: Enter multiple keys to enable auto-switching & limit optimization.
            - generic [ref=e88]:
              - img [ref=e89]
              - text: Smart Routing Enabled
          - generic [ref=e92]:
            - generic [ref=e93]:
              - generic [ref=e94]: Provider Name
              - generic [ref=e95]: Access Key (Value)
              - generic [ref=e96]: Status
            - generic [ref=e97]:
              - generic [ref=e98]:
                - generic [ref=e99]:
                  - img [ref=e101]
                  - generic [ref=e104]:
                    - paragraph [ref=e105]: Google Gemini
                    - link "Get Key" [ref=e106] [cursor=pointer]:
                      - /url: https://aistudio.google.com/app/apikey
                - generic [ref=e107]:
                  - textbox "Using system secret key" [ref=e108]
                  - button "Show API Key" [ref=e109] [cursor=pointer]:
                    - img [ref=e110]
              - generic [ref=e115]:
                - generic [ref=e116]:
                  - img [ref=e118]
                  - generic [ref=e120]:
                    - paragraph [ref=e121]: OpenAI GPT
                    - link "Get Key" [ref=e122] [cursor=pointer]:
                      - /url: https://platform.openai.com/api-keys
                - generic [ref=e123]:
                  - textbox "Secret value" [ref=e124]
                  - button "Show API Key" [ref=e125] [cursor=pointer]:
                    - img [ref=e126]
              - generic [ref=e131]:
                - generic [ref=e132]:
                  - img [ref=e134]
                  - generic [ref=e137]:
                    - paragraph [ref=e138]: Anthropic Claude
                    - link "Get Key" [ref=e139] [cursor=pointer]:
                      - /url: https://console.anthropic.com/settings/keys
                - generic [ref=e140]:
                  - textbox "Secret value" [ref=e141]
                  - button "Show API Key" [ref=e142] [cursor=pointer]:
                    - img [ref=e143]
              - generic [ref=e148]:
                - generic [ref=e149]:
                  - img [ref=e151]
                  - generic [ref=e154]:
                    - paragraph [ref=e155]: DeepSeek
                    - link "Get Key" [ref=e156] [cursor=pointer]:
                      - /url: https://platform.deepseek.com/api_keys
                - generic [ref=e157]:
                  - textbox "Secret value" [ref=e158]
                  - button "Show API Key" [ref=e159] [cursor=pointer]:
                    - img [ref=e160]
              - generic [ref=e165]:
                - generic [ref=e166]:
                  - img [ref=e168]
                  - generic [ref=e171]:
                    - paragraph [ref=e172]: Meta Llama (Groq)
                    - link "Get Key" [ref=e173] [cursor=pointer]:
                      - /url: https://console.groq.com/keys
                - generic [ref=e174]:
                  - textbox "Secret value" [ref=e175]
                  - button "Show API Key" [ref=e176] [cursor=pointer]:
                    - img [ref=e177]
              - generic [ref=e182]:
                - generic [ref=e183]:
                  - img [ref=e185]
                  - generic [ref=e187]:
                    - paragraph [ref=e188]: Mistral AI
                    - link "Get Key" [ref=e189] [cursor=pointer]:
                      - /url: https://console.mistral.ai/api-keys/
                - generic [ref=e190]:
                  - textbox "Using system secret key" [ref=e191]
                  - button "Show API Key" [ref=e192] [cursor=pointer]:
                    - img [ref=e193]
          - generic [ref=e198]:
            - img [ref=e199]
            - generic [ref=e201]:
              - heading "Shared Link & Privacy" [level=4] [ref=e202]
              - paragraph [ref=e203]: API keys are stored locally in your browser. When you share this app via a link, other users will NOT see your keys.
              - paragraph [ref=e204]: To allow others to use the app without entering their own keys, you must set the keys as Environment Variables in the AI Studio settings.
          - generic [ref=e205]:
            - img [ref=e206]
            - generic [ref=e208]:
              - heading "Student Token Optimization" [level=4] [ref=e209]
              - paragraph [ref=e210]: By providing multiple keys, you can bypass daily free limits. Our system will cycle through your keys (e.g., 100k + 100k + 100k...) to provide up to 800k+ free tokens daily.
          - button "Initialize Intelligence Core" [ref=e211] [cursor=pointer]:
            - text: Initialize Intelligence Core
            - img [ref=e212]
  - contentinfo [ref=e214]:
    - paragraph [ref=e216]: © 2026 EduQuestAI Pro. Smart Search-Grounded AI Prep.
```

# Test source

```ts
  1  | 
  2  | import { test, expect } from '@playwright/test';
  3  | 
  4  | test.describe('EduQuestAI Prep E2E', () => {
  5  |   test('should load the model selector', async ({ page }) => {
  6  |     await page.goto('http://localhost:3000');
  7  |     await expect(page.locator('h1')).toContainText('Configure AI Core');
  8  |   });
  9  | 
  10 |   test('should navigate through setup', async ({ page }) => {
  11 |     await page.goto('http://localhost:3000');
  12 |     
  13 |     // Select Google Gemini (it's the first one, but let's be explicit)
  14 |     await page.click('button[aria-label*="Google Gemini"]');
  15 |     
  16 |     // Click "Initialize Intelligence Core"
  17 |     await page.click('text=Initialize Intelligence Core');
  18 |     
  19 |     // Should be on Setup Screen - wait for it
  20 |     await expect(page.locator('h1')).toContainText('EduQuestAI Pro', { timeout: 10000 });
  21 |     
  22 |     // Click "Research My Syllabus"
  23 |     await page.click('text=Research My Syllabus');
  24 |     
  25 |     // Should show loading - wait for it
> 26 |     await expect(page.locator('h2')).toContainText('AI Research in Progress', { timeout: 10000 });
     |                                      ^ Error: expect(locator).toContainText(expected) failed
  27 |   });
  28 | });
  29 | 
```