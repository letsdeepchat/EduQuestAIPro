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
Expected substring: "Configure AI Core"
Received string:    "EduQuestAI DashboardLive Core"
Timeout: 5000ms

Call log:
  - Expect "toContainText" with timeout 5000ms
  - waiting for locator('h1')
    8 × locator resolved to <h1 class="text-3xl font-black text-gray-900 tracking-tight flex items-center justify-center gap-2">…</h1>
      - unexpected value "EduQuestAI DashboardLive Core"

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
        - button "Dashboard" [ref=e15]
        - button "Review Paper" [disabled] [ref=e16]
  - main [ref=e17]:
    - generic [ref=e19]:
      - generic [ref=e20]:
        - heading "EduQuestAI Dashboard Live Core" [level=1] [ref=e21]:
          - img [ref=e22]
          - generic [ref=e25]: EduQuestAI Dashboard
          - generic [ref=e26]: Live Core
        - paragraph [ref=e27]: Real-time Search-grounded adaptive syllabus research engine
      - generic [ref=e28]:
        - generic [ref=e29]:
          - generic [ref=e30]:
            - generic [ref=e31]:
              - img [ref=e32]
              - generic [ref=e35]: Study Language
            - combobox "Study Language" [ref=e36]:
              - option "English" [selected]
              - option "Hindi"
              - option "Bengali"
              - option "Telugu"
              - option "Marathi"
              - option "Tamil"
              - option "Gujarati"
              - option "Urdu"
              - option "Kannada"
              - option "Odia"
              - option "Punjabi"
              - option "Malayalam"
              - option "Spanish"
              - option "French"
              - option "German"
              - option "Chinese"
              - option "Japanese"
              - option "Arabic"
              - option "Russian"
          - generic [ref=e37]:
            - generic [ref=e38]:
              - img [ref=e39]
              - generic [ref=e41]: Current Class
            - combobox "Current Class" [ref=e42]:
              - option "Class 1"
              - option "Class 2"
              - option "Class 3" [selected]
              - option "Class 4"
              - option "Class 5"
              - option "Class 6"
              - option "Class 7"
              - option "Class 8"
              - option "Class 9"
              - option "Class 10"
              - option "Class 11"
              - option "Class 12"
              - option "Graduation"
              - option "Post-Graduation"
              - option "Interview Practice"
          - generic [ref=e43]:
            - generic [ref=e44]:
              - img [ref=e45]
              - generic [ref=e48]: Target Examination
            - combobox "Target Examination" [ref=e49]:
              - option "SOF IMO (Math)" [selected]
              - option "SOF NSO (Science)"
              - option "SilverZone iOM (Math)"
              - option "CREST CMO (Math)"
              - option "Other / Custom Exam (Type Prompt Below)"
        - generic [ref=e50]:
          - generic [ref=e52]: Any Not-in-List Exam? Write Prompts to research directly
          - textbox "e.g. Cambridge IGCSE Biology Exam 2026, Tokyo Prep Chemistry, Australian NSW Higher School Certificate Math..." [ref=e54]
        - generic [ref=e55]:
          - generic [ref=e56]: "Try Sandbox Prompts:"
          - generic [ref=e57]:
            - button "🇬🇧 AQA A-Level Biology" [ref=e58] [cursor=pointer]
            - button "🇺🇸 MCAT Phys" [ref=e59] [cursor=pointer]
            - button "🇯🇵 Tokyo Univ Physics" [ref=e60] [cursor=pointer]
            - button "🌍 IB chemistry HL" [ref=e61] [cursor=pointer]
        - generic [ref=e62]:
          - button "Research & Create Exam Paper" [ref=e63]:
            - img [ref=e64]
            - generic [ref=e66]: Research & Create Exam Paper
            - img [ref=e67]
          - button "AI model & Token settings" [ref=e69]:
            - img [ref=e70]
      - generic [ref=e73]:
        - generic [ref=e76]: "Global Search Grounding: Active"
        - paragraph [ref=e77]: Sourced dynamically from current year state boards, universities & official records
  - contentinfo [ref=e78]:
    - paragraph [ref=e80]: © 2026 EduQuestAI Pro. Smart Search-Grounded AI Prep.
```

# Test source

```ts
  1  | 
  2  | import { test, expect } from '@playwright/test';
  3  | 
  4  | test.describe('EduQuestAI Prep E2E', () => {
  5  |   test('should load the model selector', async ({ page }) => {
  6  |     await page.goto('http://localhost:3000');
> 7  |     await expect(page.locator('h1')).toContainText('Configure AI Core');
     |                                      ^ Error: expect(locator).toContainText(expected) failed
  8  |   });
  9  | 
  10 |   test('should navigate through setup', async ({ page }) => {
  11 |     await page.goto('http://localhost:3000');
  12 |     
  13 |     // Select Google Gemini (it's the first one, but let's be explicit)
  14 |     await page.click('button[aria-label*="Google Gemini"]');
  15 |     
  16 |     // Fill a dummy key
  17 |     await page.fill('input[placeholder="Secret value"] >> nth=0', 'dummy-key');
  18 |     
  19 |     // Click "Initialize Intelligence Core"
  20 |     await page.click('text=Initialize Intelligence Core');
  21 |     
  22 |     // Should be on Setup Screen - wait for it
  23 |     await expect(page.locator('h1')).toContainText('EduQuestAI Pro', { timeout: 10000 });
  24 |     
  25 |     // Click "Research My Syllabus"
  26 |     await page.click('text=Research My Syllabus');
  27 |     
  28 |     // Should show loading - wait for it
  29 |     await expect(page.locator('h2')).toContainText('AI Research in Progress', { timeout: 10000 });
  30 |   });
  31 | });
  32 | 
```