# Troubleshooting

Every episode page has an **Activity** list with the exact error from each stage. Start there.

| Problem | Cause and fix |
|---|---|
| The app shows the setup page | A Supabase variable is missing. Add it in Vercel and redeploy |
| "This page could not load" | The Supabase project may be paused. Resume it in the Supabase dashboard |
| "This dashboard is private" | Your email is not in `ALLOWED_EMAILS` |
| Sign-up says to confirm your email | Open the link Supabase sent, then sign in |
| "Cross-site request blocked" | A proxy or browser extension removes the `Origin` header. Open the app directly, without it |
| "No AI provider is set up" | Add a key on the AI Providers page |
| "This model is currently experiencing high demand" | Google's free model is overloaded. The app switches to Gemini Flash-Lite with the same key. If both fail, try again in a few minutes or add Groq as a second provider |
| AI quota or rate limit | Wait, or add a second provider. The app tries them in order |
| The story was rejected three times | The model is too weak for the format. Choose another model, or generate again |
| "The episode is ...s long but must be 30 to 60s" | The app already stretched pauses and adjusted speech speed. Edit the script or generate a new one |
| Voice model does not download | Kokoro loads about 90 MB from Hugging Face once. Check your connection or content blocker, or switch provider |
| "Cannot render" or very slow rendering | Use current Chrome or Edge on a computer. **Application Settings** shows what your browser supports |
| Rendering stopped when I closed the tab | Expected. The job returns to the queue after three minutes without a heartbeat |
| `redirect_uri_mismatch` from Google | The redirect URI in Google Cloud must equal `{APP_URL}/api/youtube/callback` exactly |
| YouTube disconnects every week | The OAuth app is still in "Testing". Publish it (setup step 5.4) |
| "A saved credential can no longer be read" | `TOKEN_ENCRYPTION_KEY` changed. Reconnect YouTube and enter your AI keys again |
| The upload waits with a quota message | It resumes after midnight Pacific time, when the daily job or renderer next runs, or when you press **Continue upload** |
| A public video is still private | A scheduled video stays private until its release time. After that, open it in YouTube Studio to see why, and read [Publishing publicly](../README.md#publishing-publicly) |
| Daily job did not run | Check `CRON_SECRET`, then **Cron Jobs** in Vercel. Hobby runs it at any time within the hour |
| Cloud renderer "not ready" | Open the latest run under **Actions** in GitHub. A 401 means `WORKER_SECRET` differs between GitHub and Vercel |
| Cloud renderer runs stopped | GitHub disables schedules in quiet public repositories. Enable the workflow again in **Actions** |
| Storage is nearly full | Published videos are deleted from storage after upload. Lower **Keep rejected videos for**, or delete old episodes |
