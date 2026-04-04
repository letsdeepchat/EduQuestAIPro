# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e.spec.ts >> EduQuestAI Prep E2E >> should load the model selector
- Location: tests/e2e.spec.ts:5:3

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('h1')
Expected substring: "Select Your AI Brain"
Received string:    "Configure AI Core"
Timeout: 5000ms

Call log:
  - Expect "toContainText" with timeout 5000ms
  - waiting for locator('h1')
    8 × locator resolved to <h1 class="text-5xl font-black tracking-tighter leading-[0.9] uppercase">…</h1>
      - unexpected value "Configure AI Core"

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
        - generic [ref=e14]: Intelligent Prep
        - button "Dashboard" [ref=e15] [cursor=pointer]
        - button "Review Paper" [disabled] [ref=e16]
        - button "Sign In" [ref=e17] [cursor=pointer]
  - main [ref=e18]:
    - generic [ref=e21]:
      - generic [ref=e22]:
        - generic [ref=e23]:
          - generic [ref=e24]:
            - img [ref=e25]
            - text: Intelligence Hub
          - heading "Configure AI Core" [level=1] [ref=e28]
          - paragraph [ref=e29]: Maximize your free daily tokens by providing multiple API keys. We'll automatically switch when limits are reached.
        - generic [ref=e30]:
          - generic [ref=e31]:
            - generic [ref=e32]:
              - img [ref=e33]
              - text: Primary Provider
            - generic [ref=e35]:
              - button "Select Google Gemini as primary provider" [ref=e36] [cursor=pointer]:
                - img [ref=e37]
                - generic [ref=e40]: Google Gemini
              - button "Select OpenAI GPT as primary provider" [ref=e41] [cursor=pointer]:
                - img [ref=e42]
                - generic [ref=e44]: OpenAI GPT
              - button "Select Anthropic Claude as primary provider" [ref=e45] [cursor=pointer]:
                - img [ref=e46]
                - generic [ref=e49]: Anthropic Claude
              - button "Select DeepSeek as primary provider" [ref=e50] [cursor=pointer]:
                - img [ref=e51]
                - generic [ref=e54]: DeepSeek
              - button "Select Meta Llama (Groq) as primary provider" [ref=e55] [cursor=pointer]:
                - img [ref=e56]
                - generic [ref=e59]: Meta Llama (Groq)
              - button "Select Mistral AI as primary provider" [ref=e60] [cursor=pointer]:
                - img [ref=e61]
                - generic [ref=e63]: Mistral AI
          - generic [ref=e64]:
            - generic [ref=e65]:
              - img [ref=e66]
              - text: Default Architecture
            - generic [ref=e69]:
              - combobox [ref=e70] [cursor=pointer]:
                - option "Gemini 3.1 Pro" [selected]
                - option "Gemini 3 Flash"
                - option "Gemini 3.1 Flash Lite"
              - generic:
                - img
      - generic [ref=e73]:
        - generic [ref=e74]:
          - generic [ref=e75]:
            - heading "API Key Management" [level=2] [ref=e76]
            - paragraph [ref=e77]: Enter multiple keys to enable auto-switching & limit optimization.
          - generic [ref=e78]:
            - img [ref=e79]
            - text: Smart Routing Enabled
        - generic [ref=e82]:
          - generic [ref=e83]:
            - generic [ref=e84]: Provider Name
            - generic [ref=e85]: Access Key (Value)
            - generic [ref=e86]: Status
          - generic [ref=e87]:
            - generic [ref=e88]:
              - generic [ref=e89]:
                - img [ref=e91]
                - generic [ref=e94]:
                  - paragraph [ref=e95]: Google Gemini
                  - link "Get Key" [ref=e96] [cursor=pointer]:
                    - /url: https://aistudio.google.com/app/apikey
              - generic [ref=e97]:
                - textbox "Using system secret key" [ref=e98]
                - button "Show API Key" [ref=e99] [cursor=pointer]:
                  - img [ref=e100]
            - generic [ref=e105]:
              - generic [ref=e106]:
                - img [ref=e108]
                - generic [ref=e110]:
                  - paragraph [ref=e111]: OpenAI GPT
                  - link "Get Key" [ref=e112] [cursor=pointer]:
                    - /url: https://platform.openai.com/api-keys
              - generic [ref=e113]:
                - textbox "Secret value" [ref=e114]
                - button "Show API Key" [ref=e115] [cursor=pointer]:
                  - img [ref=e116]
            - generic [ref=e121]:
              - generic [ref=e122]:
                - img [ref=e124]
                - generic [ref=e127]:
                  - paragraph [ref=e128]: Anthropic Claude
                  - link "Get Key" [ref=e129] [cursor=pointer]:
                    - /url: https://console.anthropic.com/settings/keys
              - generic [ref=e130]:
                - textbox "Secret value" [ref=e131]
                - button "Show API Key" [ref=e132] [cursor=pointer]:
                  - img [ref=e133]
            - generic [ref=e138]:
              - generic [ref=e139]:
                - img [ref=e141]
                - generic [ref=e144]:
                  - paragraph [ref=e145]: DeepSeek
                  - link "Get Key" [ref=e146] [cursor=pointer]:
                    - /url: https://platform.deepseek.com/api_keys
              - generic [ref=e147]:
                - textbox "Secret value" [ref=e148]
                - button "Show API Key" [ref=e149] [cursor=pointer]:
                  - img [ref=e150]
            - generic [ref=e155]:
              - generic [ref=e156]:
                - img [ref=e158]
                - generic [ref=e161]:
                  - paragraph [ref=e162]: Meta Llama (Groq)
                  - link "Get Key" [ref=e163] [cursor=pointer]:
                    - /url: https://console.groq.com/keys
              - generic [ref=e164]:
                - textbox "Secret value" [ref=e165]
                - button "Show API Key" [ref=e166] [cursor=pointer]:
                  - img [ref=e167]
            - generic [ref=e172]:
              - generic [ref=e173]:
                - img [ref=e175]
                - generic [ref=e177]:
                  - paragraph [ref=e178]: Mistral AI
                  - link "Get Key" [ref=e179] [cursor=pointer]:
                    - /url: https://console.mistral.ai/api-keys/
              - generic [ref=e180]:
                - textbox "Using system secret key" [ref=e181]
                - button "Show API Key" [ref=e182] [cursor=pointer]:
                  - img [ref=e183]
        - generic [ref=e188]:
          - img [ref=e189]
          - generic [ref=e191]:
            - heading "Shared Link & Privacy" [level=4] [ref=e192]
            - paragraph [ref=e193]: API keys are stored locally in your browser. When you share this app via a link, other users will NOT see your keys.
            - paragraph [ref=e194]: To allow others to use the app without entering their own keys, you must set the keys as Environment Variables in the AI Studio settings.
        - generic [ref=e195]:
          - img [ref=e196]
          - generic [ref=e198]:
            - heading "Student Token Optimization" [level=4] [ref=e199]
            - paragraph [ref=e200]: By providing multiple keys, you can bypass daily free limits. Our system will cycle through your keys (e.g., 100k + 100k + 100k...) to provide up to 800k+ free tokens daily.
        - button "Initialize Intelligence Core" [ref=e201] [cursor=pointer]:
          - text: Initialize Intelligence Core
          - img [ref=e202]
  - contentinfo [ref=e204]:
    - paragraph [ref=e206]: © 2026 EduQuestAI Pro. Smart Search-Grounded AI Prep.
```

# Test source

```ts
  1  | 
  2  | import { test, expect } from '@playwright/test';
  3  | 
  4  | test.describe('EduQuestAI Prep E2E', () => {
  5  |   test('should load the model selector', async ({ page }) => {
  6  |     await page.goto('http://localhost:3000');
> 7  |     await expect(page.locator('h1')).toContainText('Select Your AI Brain');
     |                                      ^ Error: expect(locator).toContainText(expected) failed
  8  |   });
  9  | 
  10 |   test('should navigate through setup', async ({ page }) => {
  11 |     await page.goto('http://localhost:3000');
  12 |     
  13 |     // Select Gemini Flash
  14 |     await page.click('text=Gemini Flash');
  15 |     
  16 |     // Fill setup form
  17 |     await page.fill('input[placeholder*="e.g. UPSC"]', 'UPSC');
  18 |     await page.fill('input[placeholder*="e.g. History"]', 'History');
  19 |     
  20 |     // Submit
  21 |     await page.click('button:has-text("Start Research")');
  22 |     
  23 |     // Should show loading
  24 |     await expect(page.locator('h2')).toContainText('AI Research in Progress');
  25 |   });
  26 | });
  27 | 
```