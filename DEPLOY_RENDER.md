# Deploy To Render (Cloud)

## 1. Push project to GitHub
Upload this folder as a repository.

## 2. Create services from render.yaml
In Render dashboard, choose "Blueprint" and point to your repo.
It will create two web services:
- `budget-web`
- `budget-ai`

## 3. Set environment variables
After first sync, set these values:

### On `budget-ai`
- `GEMINI_API_KEY`
- `GROK_API_KEY` (optional fallback)
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `APP_URL` = public URL of `budget-web` (for example `https://budget-web.onrender.com`)
- Optional SMTP vars if you want email reset flow
- `GOOGLE_CLIENT_ID` (for Gmail connect)
- `GOOGLE_CLIENT_SECRET` (for Gmail connect)
- `GOOGLE_OAUTH_REDIRECT_URI` = public callback URL of `budget-ai`
  - Example: `https://budget-ai.onrender.com/api/google/callback`

### WhatsApp (optional; see server/whatsapp.js)
- `WHATSAPP_TOKEN`: a permanent System User token with `whatsapp_business_messaging`
- `WHATSAPP_PHONE_NUMBER_ID`: from Meta → WhatsApp → API Setup
- `WHATSAPP_APP_SECRET`: Meta app → Settings → Basic → App secret
- `WHATSAPP_VERIFY_TOKEN`: any long random word; the same word goes in the webhook setup
- `WHATSAPP_PHONE_KEY`: a long random secret (phone numbers are stored only as an HMAC with it; never change it, or every link breaks)
- `WHATSAPP_DISPLAY_PHONE`: the number people write to, digits only (for the wa.me link)
- `WHATSAPP_OPEN=1`: offer it to everyone, not only the owner
- Webhook URL in Meta: `https://<server>/api/whatsapp/webhook`, subscribed to `messages`

### Google OAuth Console (required when deploying cloud)
- Add authorized redirect URI for local:
  - `http://localhost:8787/api/google/callback`
- Add authorized redirect URI for cloud:
  - `https://budget-ai.onrender.com/api/google/callback`

### On `budget-web`
- `AI_BASE_URL` = public URL of `budget-ai` (for example `https://budget-ai.onrender.com`)

## 4. Redeploy both services
Trigger manual deploy for both services after env vars are set.

## 5. Validate
- Open `budget-web` URL
- In browser, open `/api/health` on both services:
  - `https://budget-web.onrender.com/api/health`
  - `https://budget-ai.onrender.com/api/health`
- In app, go to AI import and run one test file.

## Notes
- App UI runs on `budget-web`.
- AI parsing/reset endpoints run on `budget-ai`.
- Data is still stored in Supabase cloud.
