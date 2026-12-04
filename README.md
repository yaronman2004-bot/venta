# VENTA — מדריך הקמה

מה יש בפרויקט:
- `launcher/` — אפליקציית VENTA (התחברות, חנות, תשלום, התקנה ועדכון של FIVE O'CLOCK ו‑KILL ENGINE)
- `site/` — האתר + השרת (חשבונות, מייל ברוכים הבאים, תשלומים)
- `.github/workflows/` — בונה את `VENTA-Setup.exe` אוטומטית ב‑GitHub

השירותים (לכולם יש תוכנית חינמית להתחלה):
| מה | שירות | בשביל |
|---|---|---|
| קוד + בניית ההתקנה | GitHub | `VENTA-Setup.exe` |
| אתר + שרת | Netlify | האתר, ה‑API |
| התחברות | Firebase | Google / מייל וסיסמה, מסד נתונים של רכישות |
| מיילים | Resend | מייל ברוכים הבאים |
| תשלום באשראי | Paddle | גביית $33 (עובד עם עסקים מישראל, מטפל במע"מ וחשבוניות) |

---

## 1. GitHub — להעלות את הקוד
1. פתח חשבון ב‑github.com → **New repository** → שם: `venta` → Create.
2. **uploading an existing file** → גרור את **כל התוכן** של תיקיית `VENTA` (כולל התיקייה `.github`) → Commit.

## 2. Firebase — התחברות
1. console.firebase.google.com → **Create project**.
2. **Build → Authentication → Get started** → Sign-in method → הפעל **Email/Password** ו‑**Google**.
3. **Build → Firestore Database → Create database** (Production mode). בלשונית Rules הדבק את התוכן של `firestore.rules` → Publish.
4. ⚙️ **Project settings → General → Add app → Web (</>)** → העתק את `apiKey`, `authDomain`, `projectId`:
   - הדבק ב‑`site/public/firebase-config.js`
   - הדבק את `apiKey` גם ב‑`launcher/config.json` (בשדה `firebaseApiKey`)
5. ⚙️ **Project settings → Service accounts → Generate new private key** → יורד קובץ JSON. שמור אותו (סודי!) — תדביק אותו ב‑Netlify בשלב 5.

## 3. Resend — מייל ברוכים הבאים
1. resend.com → פתח חשבון → **API Keys → Create** → שמור את המפתח (`re_...`).
2. כדי לשלוח לכל משתמש צריך דומיין משלך: **Domains → Add domain** ועקוב אחרי ההוראות (רשומות DNS).
   בלי דומיין, Resend שולח רק לכתובת המייל שלך (טוב לבדיקה).

## 4. Paddle — תשלום באשראי
1. התחל ב‑**sandbox** (בדיקות, בלי כסף אמיתי): sandbox-vendors.paddle.com → פתח חשבון.
2. **Catalog → Products → New product**: `FIVE O'CLOCK` → הוסף **Price**: `33 USD`, One-time → שמור והעתק את ה‑Price ID (`pri_...`).
3. **Developer tools → Authentication**:
   - צור **API key** → שמור (`pdl_...`)
   - צור **Client-side token** → הדבק ב‑`site/public/paddle-config.js`
4. **Checkout → Checkout settings → Default payment link**: `https://<האתר-שלך>.netlify.app/pay.html`
5. **Developer tools → Notifications → New destination**:
   - URL: `https://<האתר-שלך>.netlify.app/api/paddle-webhook`
   - Events: `transaction.completed`, `transaction.paid`, `adjustment.created`, `adjustment.updated`
   - שמור והעתק את ה‑**Secret key**
6. כשהכול עובד: פתח חשבון אמיתי ב‑vendors.paddle.com, עבור את האימות של Paddle (פרטי עסק + חשבון בנק), וחזור על 2–5 שם. ב‑Netlify שנה `PADDLE_ENV` ל‑`live` וב‑`paddle-config.js` את `environment` ל‑`production`.
   כרטיס לבדיקה ב‑sandbox: `4242 4242 4242 4242`, תוקף עתידי כלשהו, CVC `100`.

## 5. Netlify — האתר והשרת
1. app.netlify.com → **Add new project → Import an existing project → GitHub** → בחר `venta` → Deploy.
   (ההגדרות נקראות אוטומטית מ‑`netlify.toml`.)
2. **Project configuration → Environment variables** → הוסף:
   | שם | ערך |
   |---|---|
   | `FIREBASE_SERVICE_ACCOUNT` | כל התוכן של קובץ ה‑JSON משלב 2.5 |
   | `RESEND_API_KEY` | `re_...` |
   | `EMAIL_FROM` | `VENTA <hello@הדומיין-שלך>` (בבדיקה: `VENTA <onboarding@resend.dev>`) |
   | `PADDLE_API_KEY` | `pdl_...` |
   | `PADDLE_WEBHOOK_SECRET` | ה‑Secret key משלב 4.5 |
   | `PADDLE_PRICE_ID` | `pri_...` |
   | `PADDLE_ENV` | `sandbox` (אחר כך `live`) |
   | `SITE_URL` | `https://<האתר-שלך>.netlify.app` |
3. **Deploys → Trigger deploy**.
4. ב‑Firebase: **Authentication → Settings → Authorized domains → Add** → `<האתר-שלך>.netlify.app` (בלי זה התחברות עם Google לא תעבוד).

## 6. לחבר את VENTA לשרת
ב‑`launcher/config.json` שים את כתובת האתר שלך ב‑`apiBase` וב‑`manifestUrl`, ואת `firebaseApiKey`.
ב‑`site/public/index.html` וב‑`site/public/manifest.json` החלף את `yaronman2004-bot` בשם המשתמש שלך ב‑GitHub.
העלה את השינויים ל‑GitHub (Netlify מתעדכן לבד).

## 7. לבנות את VENTA-Setup.exe
ב‑GitHub: **Releases → Draft a new release** → Tag: `v1.0.0` → **Publish release**.
אחרי כמה דקות (לשונית Actions) הקובץ `VENTA-Setup.exe` מופיע ב‑Release, וכפתור ההורדה באתר עובד.
גרסה חדשה של VENTA = Release חדש (`v1.0.1`...) + עדכון `launcher.version` ב‑`manifest.json`.

## 8. המשחק והמנוע
העלה את ה‑zip של FIVE O'CLOCK ושל KILL ENGINE לאחסון קבצים (Cloudflare R2 / GitHub Releases לקבצים עד 2GB),
ועדכן את הקישורים והגרסאות ב‑`site/public/manifest.json`. עדכון למשחק = zip חדש + מספר גרסה חדש ב‑manifest.

---

### איך זה עובד לשחקן
פותח VENTA → מתחבר עם Google או מייל/סיסמה (בהרשמה מקבל מייל ברוכים הבאים) → Buy now → נפתח דף תשלום מאובטח של Paddle →
משלם באשראי → Paddle מודיע לשרת → המשחק נפתח בספרייה תוך שניות → Install → Launch.

### לפני השקה — לשים לב
- **חתימת קוד:** בלי תעודת Code Signing, Windows יציג אזהרת SmartScreen בהתקנה.
- **הגנה על קבצי המשחק:** כרגע הקישור ל‑zip ב‑manifest ציבורי. השלב הבא: שהשרת ייתן קישור הורדה זמני רק למי שקנה.
- **פרטיות:** כשאוספים מיילים צריך מדיניות פרטיות ותנאי שימוש באתר (Paddle גם יבקש אותם באישור החשבון).
