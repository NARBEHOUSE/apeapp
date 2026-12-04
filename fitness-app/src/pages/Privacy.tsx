import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export function Privacy() {
  let navigate: ReturnType<typeof useNavigate> | null = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    navigate = useNavigate();
  } catch {
    // Rendered outside a router (no-profile view) — back button uses history API
  }

  const handleBack = () => {
    if (navigate) {
      navigate(-1);
    } else {
      window.history.back();
    }
  };

  return (
    <div className="min-h-screen bg-bg text-text-primary max-w-2xl mx-auto">
      <div className="sticky top-0 bg-bg border-b border-border px-4 py-3 flex items-center gap-3 z-10">
        <button onClick={handleBack} className="p-1.5 -ml-1.5 rounded-xl hover:bg-surface transition-colors">
          <ArrowLeft size={18} />
        </button>
        <h1 className="text-base font-semibold">Privacy Policy</h1>
      </div>
      <div className="px-6 py-6 space-y-6">
      <p className="text-xs text-text-muted">Last updated: December 4, 2026</p>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Overview</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          Aesthetic Physique Enthusiast Application (APE) is a fitness tracking application developed by NARBE LLC. This policy describes how the app collects, uses, and protects your information. Your fitness data is stored locally on your device or in your personal Google Drive account, never on NARBE LLC servers. The app uses a few small NARBE LLC services on Cloudflare: one relays food searches, one delivers coach invitations, and one moves AI keys saved by earlier versions of the app onto your device (see "Food Lookups", "Coach Sharing", and "AI API Keys" below). NARBE LLC does not collect, store, or access your fitness data.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Health &amp; Fitness Disclaimer</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          APE is a personal fitness and nutrition tracking tool only. The information recorded in this app — including macros, workout logs, measurements, and coach recommendations — does not constitute medical advice, diagnosis, or treatment. Always consult a qualified healthcare or medical professional before starting any diet, exercise, or supplementation program. NARBE LLC is not responsible for any health outcomes resulting from use of the app.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Data Storage</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          <strong>Local storage:</strong> Workout logs, nutrition entries, measurements, progress photos, profile information, saved meals, food history, and application settings are stored in your browser's local storage (IndexedDB and localStorage). This data never leaves your device unless you choose to sign in with Google, or you choose to use an optional AI feature — see "AI Features &amp; Your Data" below.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed">
          <strong>Google Drive storage:</strong> If you sign in with Google, the app stores a backup of your data in your personal Google Drive account — specifically in a hidden app-specific data folder and an "APE App" folder visible in your Drive. This data is stored in your Drive, not on any NARBE LLC server. Only you (and anyone you explicitly share access with, such as a coach) can access this data.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">AI API Keys</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          If you choose to use AI features, APE requires you to provide your own API key from a third-party AI provider (such as Anthropic, OpenAI, OpenRouter, Groq, or Google). Your API key is stored only on the device where you add it, encrypted with a key that your browser creates and does not let any website copy out. It is never sent to NARBE LLC, never included in Google Drive sync data or backup files, and never logged or shared. API calls made using your key go directly from your device to the provider's servers. NARBE LLC has no visibility into those calls. Add your key on each device you use. Signing out keeps it encrypted on that device for your next sign-in; remove it at any time in Settings, and deleting all your data removes it too. You are responsible for your own API usage costs and for complying with your provider's terms of service.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed">
          Earlier versions of APE kept an encrypted copy of your key on a NARBE LLC key server so it could follow your Google account between devices. The next time you open the app while signed in, it moves that copy onto your device and deletes it from the server.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">AI Features &amp; Your Data</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          APE's AI features are optional. They require you to supply your own API key, do nothing until you start them, and are unavailable entirely if you never add a key. When you use one, the app sends the data that feature needs directly from your browser to the AI provider your API key belongs to. NARBE LLC never receives or stores that data.
        </p>
        <ul className="text-sm text-text-secondary space-y-2 list-disc pl-5">
          <li>
            <strong>AI Coach</strong> — sends a summary of your recent training, nutrition, weight, and check-in numbers.
          </li>
          <li>
            <strong>AI Food Scanner</strong> — sends the food photo you capture.
          </li>
          <li>
            <strong>AI Progress Photo Review</strong> — sends the two progress photos you select, along with your goal, calorie and protein targets, weight change, and measurement changes over the period between them. The two photos you pick are the only images sent; your other progress photos are never uploaded. Optionally, and only if you tick the box for it, the app also sends the <em>dates</em> of your other photos so the review can comment on how consistently you take them — never those images. Nothing is sent until you tap Analyze, and only after you accept an in-app consent prompt explaining this.
          </li>
        </ul>
        <p className="text-sm text-text-secondary leading-relaxed">
          Data sent to an AI provider is handled under that provider's terms of service, privacy policy, and data-retention practices, which you should review before enabling these features. AI-generated feedback in APE is informational only and is not medical, dietary, or professional advice. You can turn any AI feature off, or remove your API key entirely, in Settings.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Third-Party AI Providers</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          APE is compatible with third-party AI services including Anthropic, OpenAI, OpenRouter, Groq, and Google. Use of these services is subject to their respective terms of service and privacy policies. NARBE LLC is not affiliated with, endorsed by, or responsible for any of these third-party providers. All trademarks belong to their respective owners.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Google API Usage &amp; Scopes</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          APE uses Google Sign-In for authentication and the Google Drive API for data synchronization. The app may request the following permissions depending on how you use it:
        </p>
        <ul className="text-sm text-text-secondary space-y-2 list-disc pl-5">
          <li>
            <strong>openid, email, profile</strong> — To identify your Google account and display your name and profile picture within the app. Your profile picture may be included in coach-to-client push notifications so clients can see which coach sent changes.
          </li>
          <li>
            <strong>drive.appdata</strong> — To read and write app-specific sync data in a hidden folder in your Google Drive that is not visible to you or other apps.
          </li>
          <li>
            <strong>drive.file</strong> — To create and manage files the app creates in your Google Drive, such as the "APE App" folder, progress photos, and coach sharing files. Under this scope, the app can only access files it has created.
          </li>
          <li>
            <strong>drive (full Google Drive access)</strong> — Requested only when you use the app in coach mode to view or push changes to a client's shared file. This broader scope is required because the client's shared file was created under their own Google account. This permission is used solely to read and write the specific client-shared files you have been granted access to, and to save backups of them in your own Drive. APE does not scan, read, index, or access any other files in your Google Drive under this scope.
          </li>
        </ul>
        <p className="text-sm text-text-secondary leading-relaxed">
          APE's use of Google API data adheres to the{' '}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" className="text-accent-blue underline" target="_blank" rel="noopener noreferrer">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. The app does not transfer Google user data to third parties, does not use Google user data for advertising, and does not use Google user data to train machine learning or AI models.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Coach Sharing</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          If you choose to share your data with a coach, the app creates a file in your Google Drive containing your profile, workout, nutrition, measurement, and check-in data. This file is shared with your coach's specific Google account using Google Drive's built-in sharing permissions. You control this sharing and can revoke access at any time from within the app, which deletes the shared file from your Drive.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed">
          When a coach pushes changes or notifications to you, the coach's Google profile name and profile picture URL may be included in those changes and stored temporarily in your browser's local storage. This is used only to display the coach's identity in the notification card within the app and is not transmitted anywhere else.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed">
          Progress photos shared with a coach are stored as individual files in your Google Drive's "APE App/Progress Photos" folder. The coach can only access these photos through authenticated Google Drive API calls using their own Google account.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed">
          Coaches may back up client data to their own Google Drive for safekeeping. This backup is stored in the coach's personal Drive, not on any NARBE LLC server.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed">
          <strong>Coach invitations:</strong> When a coach invites someone by email, the invitation goes through a small NARBE LLC service on Cloudflare so the invited person's app can find it. The service holds the coach's name and email address and the invited email address, and the app shows the invitation only to the invited Google account. An invitation is deleted when it is accepted or declined. Everything the service holds for an email address is deleted 30 days after the latest invitation to that address or answer from it. To confirm which account is asking, the app sends the service a Google sign-in token, which the service checks with Google and does not keep.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Food Lookups</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          Food searches and barcode lookups use the USDA FoodData Central database through a small relay run by NARBE LLC on Cloudflare, so the app does not need its own USDA key. Only the words you search for, or the barcode you scan, are sent through it, without your account details or any other data. Barcode lookups may also go directly from your browser to Open Food Facts. Results may be kept on your device for a day so repeat searches work offline. Your use of those services is subject to their respective terms and privacy policies.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Data Collection</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          Apart from what the services described above receive, NARBE LLC does not collect any personal data, usage analytics, telemetry, crash reports, or behavioral data from APE users. Cloudflare, which runs those services, may keep a record of each request, such as the IP address and what was asked for, for a few days for security and troubleshooting. The app itself runs entirely in your browser. There are no tracking pixels, analytics scripts, or third-party data collection tools embedded in the application.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Data Deletion</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          You can delete all your data at any time from within the app (Settings → Data Management → Delete Account &amp; All Data). This removes all data the app stores in your browser and, if signed in with Google, also deletes the "APE App" folder and all app-specific data from your Google Drive. Backup files you saved yourself, such as exports or files in a folder you chose for automatic backups, are yours and stay where you put them; delete them yourself if you no longer want them.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Children's Privacy</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          APE is not directed at children under the age of 13. We do not knowingly collect personal information from children under 13. The only personal information NARBE LLC's services handle is described above, such as the email addresses in a coach invitation. If you believe we hold information about a child under 13, contact us and we will delete it.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Limitation of Liability</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          To the maximum extent permitted by applicable law, NARBE LLC shall not be liable for any indirect, incidental, special, consequential, or punitive damages, including but not limited to loss of data, loss of fitness progress, personal injury, or any health outcome arising from the use or inability to use APE. Your use of this application is at your own risk.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Changes to This Policy</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          We may update this Privacy Policy from time to time. Changes will be reflected in the "Last updated" date at the top of this page. Continued use of the app after changes constitutes acceptance of the updated policy.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Contact</h2>
        <p className="text-sm text-text-secondary leading-relaxed">
          If you have questions about this Privacy Policy, contact NARBE LLC at{' '}
          <a href="mailto:narbehousellc@gmail.com" className="text-accent-blue underline">narbehousellc@gmail.com</a>.
        </p>
      </section>

      <div className="pt-4 border-t border-border">
        <p className="text-[0.625rem] text-text-muted text-center">
          APE — Aesthetic Physique Enthusiast · NARBE LLC · &copy; 2024–2026
        </p>
      </div>
      </div>
    </div>
  );
}
