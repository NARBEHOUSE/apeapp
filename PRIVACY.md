# Privacy Policy — Aesthetic Physique Enthusiast Application (APE)

**Last updated:** December 4, 2026  
**Developer:** NARBE LLC

## Overview

Aesthetic Physique Enthusiast Application (APE) is a fitness tracking application that runs in your browser. Your fitness data is stored locally on your device or in your personal Google Drive account, never on NARBE LLC servers. The app uses a few small NARBE LLC services on Cloudflare: one relays food searches, one delivers coach invitations, and one moves AI keys saved by earlier versions of the app onto your device (see "Food Lookups", "Coach Sharing", and "AI API Keys" below). NARBE LLC does not collect, store, or access your fitness data.

## Data Storage

**Local storage:** Workout logs, nutrition entries, measurements, progress photos, profile information, and application settings are stored in your browser's local storage (IndexedDB and localStorage). This data never leaves your device unless you choose to sign in with Google, or you choose to use an optional AI feature (see "AI Features and Your Data" below).

**Google Drive storage:** If you sign in with Google, the app stores a backup of your data in your personal Google Drive account — specifically in a hidden app-specific data folder and an "APE App" folder visible in your Drive. This data is stored in your Drive, not on any NARBE LLC server. Only you (and anyone you explicitly share access with, such as a coach) can access this data.

## Google API Usage & Scopes

APE uses Google Sign-In for authentication and the Google Drive API for data synchronization. The app may request the following permissions, depending on how you use it:

- **openid, email, profile** — To identify your Google account and display your name and profile picture within the app.
- **drive.appdata** — To read and write app-specific sync data in a hidden folder in your Google Drive that is not visible to you or other apps.
- **drive.file** — To create and manage files the app creates in your Google Drive, such as the "APE App" folder, progress photos, and coach sharing files. The app can only access files it has created — it cannot read, modify, or delete any other files in your Drive.
- **drive** (coach mode only) — Requested only when you use the app as a coach, to view or push changes to a client's shared file. This broader scope is needed because the client's file was created under the client's own Google account. The app uses it only to read and write the client-shared files you have been given access to, and to save backups of them in your own Drive. It does not scan, read, index, or access any other files in your Google Drive.

APE's use of Google API data adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements:

- The app does **not** transfer Google user data to third parties.
- The app does **not** use Google user data for serving advertisements.
- The app does **not** use Google user data to train machine learning or artificial intelligence models.
- The app accesses only the minimum data necessary to provide its features.
- The app does **not** allow humans to read user data, except where the user has given explicit consent (e.g., coach sharing), or where required by law.

## Coach Sharing

If you choose to share your data with a coach, the app creates a file in your Google Drive containing your profile, workout, nutrition, measurement, and check-in data. This file is shared with your coach's specific Google account using Google Drive's built-in sharing permissions. You control this sharing and can revoke access at any time from within the app, which deletes the shared file from your Drive.

Progress photos shared with a coach are stored as individual files in your Google Drive's "APE App/Progress Photos" folder. The coach can only access these photos through authenticated Google Drive API calls using their own Google account.

Coaches may back up client data to their own Google Drive for safekeeping. This backup is stored in the coach's personal Drive, not on any NARBE LLC server.

**Coach invitations:** When a coach invites someone by email, the invitation goes through a small NARBE LLC service on Cloudflare so the invited person's app can find it. The service holds the coach's name and email address and the invited email address, and the app shows the invitation only to the invited Google account. An invitation is deleted when it is accepted or declined. Everything the service holds for an email address is deleted 30 days after the latest invitation to that address or answer from it. To confirm which account is asking, the app sends the service a Google sign-in token, which the service checks with Google and does not keep.

## AI API Keys

If you add an API key from an AI provider (such as Anthropic, OpenAI, OpenRouter, or Google), it is stored only on the device where you add it, encrypted with a key that your browser creates and does not let any website copy out. It is never synced to Google Drive, included in backup files, sent to NARBE LLC, or shared with any third party. AI requests that use it go directly from your browser to that provider. Add your key on each device you use. Signing out keeps it encrypted on that device for your next sign-in; you can remove it at any time in Settings, and deleting all your data removes it too.

Earlier versions of APE kept an encrypted copy of your key on a NARBE LLC key server so it could follow your Google account between devices. The next time you open the app while signed in, it moves that copy onto your device and deletes it from the server.

## Food Lookups

Food searches and barcode lookups use the USDA FoodData Central database through a small relay run by NARBE LLC on Cloudflare, so the app does not need its own USDA key. Only the words you search for, or the barcode you scan, are sent through it, without your account details or any other data. Barcode lookups may also go directly from your browser to Open Food Facts. Results may be kept on your device for a day so repeat searches work offline.

## AI Features and Your Data

APE's AI features are optional. They require you to supply your own API key, do nothing until you start them, and are unavailable entirely if you never add a key. When you use one, the app sends the data that feature needs directly from your browser to the AI provider your API key belongs to. NARBE LLC never receives or stores that data.

- **AI Coach** sends a summary of your recent training, nutrition, weight, and check-in numbers.
- **AI Food Scanner** sends the food photo you capture.
- **AI Progress Photo Review** sends the two progress photos you select, along with your goal, calorie and protein targets, weight change, and measurement changes over the period between them. The two photos you pick are the only images sent; your other progress photos are never uploaded. Optionally, and only if you tick the box for it, the app also sends the *dates* of your other photos so the review can comment on how consistently you take them — never those images. Nothing is sent until you tap Analyze, and only after you have accepted an in-app consent prompt explaining this.

Data sent to an AI provider is handled under that provider's terms of service, privacy policy, and data-retention practices, which you should review before enabling these features. AI-generated feedback in APE is informational only and is not medical, dietary, or professional advice. You can turn any AI feature off, or remove your API key entirely, in Settings.

## Data Collection

Apart from what the services described above receive, NARBE LLC does not collect any personal data, usage analytics, telemetry, crash reports, or behavioral data from APE users. Cloudflare, which runs those services, may keep a record of each request, such as the IP address and what was asked for, for a few days for security and troubleshooting. The app itself runs entirely in your browser. There are no tracking pixels, analytics scripts, or third-party data collection tools embedded in the application.

## Data Deletion

You can delete all your data at any time from within the app (Settings > Data Management > Delete Account & All Data). This removes all data the app stores in your browser and, if signed in with Google, also deletes the "APE App" folder and all app-specific data from your Google Drive. Backup files you saved yourself, such as exports or files in a folder you chose for automatic backups, are yours and stay where you put them; delete them yourself if you no longer want them.

## Children's Privacy

APE is not directed at children under the age of 13. We do not knowingly collect personal information from children under 13. The only personal information NARBE LLC's services handle is described above, such as the email addresses in a coach invitation. If you believe we hold information about a child under 13, contact us and we will delete it.

## Changes to This Policy

We may update this Privacy Policy from time to time. Changes will be reflected in the "Last updated" date at the top of this page. Continued use of the app after changes constitutes acceptance of the updated policy.

## Contact

If you have questions about this Privacy Policy, contact NARBE LLC at narbehousellc@gmail.com.
