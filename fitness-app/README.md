# APE — Aesthetic Physique Enthusiast Application

> **The only fitness app that lets you bring your own AI.**

APE is a free, ad-free PWA fitness tracker built for bodybuilders and physique athletes.
Track macros, log workouts, monitor progress, and get AI-powered coaching — using
whichever AI provider you already have.

No subscription. No ads. No data sold. **Your key. Your data. Your gains.**

🔗 [Live App](https://narbehouse.github.io/apeapp) · [Privacy Policy](https://narbehouse.github.io/apeapp/#/privacy) · [Support APE ☕](https://streamelements.com/bigbroacro/tip)

---

## Features

- **Macro & Nutrition Tracking** — USDA FoodData Central search, barcode scanning, AI food photo recognition, voice entry, recipe builder, meal plans
- **Workout Logging** — Built-in program library, custom program creator, auto-progression, rest timers, full history
- **AI Food Scanner** — Point your camera at any meal for instant macro estimates (uses your own API key)
- **AI Coach** — Weekly training and nutrition suggestions generated from your actual logged data (uses your own API key)
- **Coach Mode** — Share your data with a real coach via Google Drive; coaches can push macro targets and programs directly to your app
- **Progress Tracking** — Body measurements, progress photos with pose tagging and scheduled reminders, time-lapse comparisons, trend charts
- **AI Progress Photo Review** — Compare two progress photos against your goal and tracked numbers, with consent before any photo is sent (uses your own API key)
- **Google Drive Sync** — All data syncs to your personal Google Drive. NARBE LLC never touches your data.
- **PWA** — Install on any device. Works fully offline. No app store required.
- **Free & Ad-Free** — Always.

---

## Bring Your Own AI Key

APE is the only fitness app that lets you supply your own AI API key. This means:

- **No AI subscription** — pay your provider directly, only for what you use
- **No lock-in** — switch providers anytime from Settings
- **Direct calls** — requests go straight from your browser to the provider, never through an APE server
- **Encrypted key storage** — your key is encrypted in your browser, and only the encrypted copy is stored (in APE's key service, under your Google account) so it is there on your other devices. It is never included in Google Drive sync or backup files
- **Provider choice** — Claude, GPT-4o, or Gemini, directly or through OpenRouter

### Supported Providers

| Provider | Key Prefix | Vision/Image Support | Default Model |
|---|---|---|---|
| Anthropic (Claude) | `sk-ant-` | ✅ | claude-sonnet-4-6 |
| OpenAI | `sk-` | ✅ | gpt-4o |
| OpenRouter | `sk-or-` | ✅ | anthropic/claude-sonnet-4-6 |
| Google Gemini | `AIza` | ✅ | gemini-2.0-flash |

APE auto-detects your provider from the key prefix — no dropdown needed. Sign in with Google, then paste your key in Settings → API Keys. Each provider uses the default model above.

Get a key: [Anthropic](https://console.anthropic.com) · [OpenAI](https://platform.openai.com) · [OpenRouter](https://openrouter.ai) · [Google AI Studio](https://aistudio.google.com)

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | React 19 + TypeScript + Vite |
| Styling | Tailwind CSS |
| Local data | IndexedDB via idb, localStorage |
| Cloud sync | Google OAuth 2.0 + Google Drive API |
| AI proxy | None — direct browser-to-provider calls |
| AI key storage | Encrypted in the browser (AES-GCM); ciphertext stored via Cloudflare Worker |
| Food data | USDA FoodData Central via Cloudflare Worker proxy |
| Hosting | GitHub Pages |
| PWA | Vite PWA plugin (Workbox) |

---

## Privacy

APE has no application server and no database of your fitness data. Everything you log lives in your browser's local storage (IndexedDB / localStorage) or your own Google Drive account. NARBE LLC does not collect, store, or access it.

Two small Cloudflare Workers support the app: a proxy for USDA food search, and a key service that holds the encrypted copy of your AI API key. The key is encrypted in your browser before it is sent, and it is excluded from Google Drive sync data and backup files.

→ [Full Privacy Policy](https://narbehouse.github.io/apeapp/#/privacy)

---

## Support

APE is free and ad-free. If it's helping your gains, a tip keeps it that way.

👉 **[Tip the creator](https://streamelements.com/bigbroacro/tip)**

---

## License

```
APE App — Source Available License
Copyright © 2025–2026 NARBE LLC. All rights reserved.
```

Source code is available for personal, non-commercial use and transparency.
Commercial use, redistribution, or derivative commercial products require written permission.

→ See [LICENSE](./LICENSE) for full terms
→ Commercial licensing: [narbehousellc@gmail.com](mailto:narbehousellc@gmail.com)

---

## Legal

APE is a personal fitness and nutrition tracking tool only. Nothing in this application
constitutes medical advice, diagnosis, or treatment. Always consult a qualified healthcare
professional before starting any diet, exercise, or supplementation program. NARBE LLC is
not responsible for any health outcomes resulting from use of the app.

AI-generated nutrition estimates and coaching suggestions are for informational purposes only
and do not replace professional dietary or medical guidance.

APE is not affiliated with, endorsed by, or sponsored by Anthropic, OpenAI, Google, Groq,
or OpenRouter. All third-party trademarks are the property of their respective owners.

---

*Built by Ari Rosenberg / [NARBE LLC](mailto:narbehousellc@gmail.com)*
