# Sports & Society Exhibition Survey Web Application

A highly polished, responsive, and real-time opinion survey designed for physical exhibitions. Visitors scan a QR code, complete a 5-question survey (with optional demographics), and submit. Organizers can view live-updating visual charts, statistics, and export responses to CSV from a secure, presentation-ready admin dashboard.

---

## Features

- **Mobile-First & Ultra-Fast**: Optimized to load in under 2 seconds on crowded exhibition Wi-Fi (under 150KB bundle).
- **Dual-Mode System (Instant Testing)**: Automatically runs in **Mock Mode** using `localStorage` if Firebase is not configured, complete with a "Simulate 100 Responses" button to demonstrate live animations and charts immediately.
- **Robust Offline Resilience**: Powered by Firestore IndexedDB persistence. Submissions are cached locally during connection drops and automatically synced when the network recovers, showing live connection badges (`🟢 Connected` / `🟠 Offline`).
- **Secure Append-Only Database**: Strictly locks client permissions using Firestore Rules. Responses and Starts are immutable (`allow update, delete: if false`), preventing any accidental data loss from the client side.
- **Secure Admin Portal**: Protects real-time metrics and CSV exports behind secure Firebase Email/Password Authentication.
- **Presentation Mode**: Fullscreen projection mode featuring batched/throttled chart animations (1.5s windows) and a "Pause Live Updates" presenter toggle to halt visual updates during talks.
- **A11y Compliant**: Minimum 48px touch targets, high color contrast, visible keyboard outlines, and full support for `prefers-reduced-motion` settings.

---

## Quick Start

1. **Install Dependencies**:
   ```bash
   npm install
   ```

2. **Start Development Server**:
   ```bash
   npm run dev
   ```
   *Note: Vite will host the app locally and display your local network IP (e.g., `http://192.168.1.50:5173`). Open this IP on your phone's browser or scan the generated QR code from the admin dashboard to test on mobile!*

3. **Explore Mock Mode**:
   - Open the survey at `http://localhost:5173/index.html` and the admin panel at `http://localhost:5173/admin.html`.
   - On the Admin login screen, enter **any email and password** to enter (credentials are bypassed in Mock Mode).
   - Click **"Simulate 100 Responses"** to instantly generate realistic data. Watch the stat cards, conversion funnel, and 7 visual charts animate in real-time!
   - Open a survey in another window, submit it, and watch the admin dashboard update instantly (powered by synchronized storage events).

---

## Going Live: Firebase Configuration

Follow these steps to connect your survey to a live, production-grade Firebase database:

### 1. Create a Firebase Project
1. Go to the [Firebase Console](https://console.firebase.google.com/).
2. Click **Add Project** and name it (e.g., `sports-survey`).
3. (Optional) Enable Google Analytics and click **Create Project**.

### 2. Register Your Web App
1. In your project home dashboard, click the **Web icon (`</>`)** to register a new application.
2. Name the app, leave "Firebase Hosting" unchecked, and click **Register App**.
3. Copy the `firebaseConfig` credentials object shown on the screen.
4. Open the project file [config.js](file:///C:/Users/Acer/.gemini/antigravity/scratch/sports-survey/config.js) and paste the credentials into the `firebaseConfig` block, replacing the placeholders.

### 3. Create the Firestore Database
1. In the Firebase left menu, click **Firestore Database**, then click **Create Database**.
2. Select **Start in production mode** (all reads and writes will be blocked initially, which is correct).
3. Select a database region closest to your exhibition location and click **Enable**.

### 4. Apply Secure Firestore Rules
1. Go to the **Rules** tab in your Cloud Firestore dashboard.
2. Delete the default rules and paste the following secure, append-only validation rules:
   ```javascript
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       
       // Public write rules for survey submissions
       match /responses/{responseId} {
         // Allow anyone to write, but validate the schema strictly
         allow create: if 
           // Verify answers
           request.resource.data.answers.q1 in ['Yes', 'No', 'Not Sure'] &&
           request.resource.data.answers.q2 in ['Health & Fitness', 'National Pride', 'Jobs & Economy', 'Entertainment'] &&
           request.resource.data.answers.q3 in ['Yes', 'No', 'Maybe'] &&
           request.resource.data.answers.q4 in ['My Country', 'My State/Region', 'Favorite Players', 'Family/Friends Support It'] &&
           request.resource.data.answers.q5 in ['Yes', 'No', 'Sometimes'] &&
           
           // Verify optional demographics are present or skipped
           request.resource.data.demographics.ageGroup in ['Under 18', '18-24', '25-34', '35-50', '50+', 'Skipped'] &&
           request.resource.data.demographics.gender in ['Female', 'Male', 'Non-binary', 'Prefer not to say', 'Skipped'] &&
           request.resource.data.demographics.occupation in ['Student', 'Working Professional', 'Sports Enthusiast/Athlete', 'Educator', 'Other', 'Skipped'] &&
           
           // Verify metadata types
           request.resource.data.metadata.surveyVersion == 'v1' &&
           request.resource.data.metadata.completionTime is number &&
           request.resource.data.metadata.completionTime >= 2 &&
           request.resource.data.metadata.completionTime <= 600 &&
           request.resource.data.metadata.deviceType in ['Mobile', 'Tablet', 'Desktop'] &&
           request.resource.data.metadata.submittedAt is timestamp;
           
         // Read access only for authenticated admins, no client-side updates or deletions
         allow read: if request.auth != null;
         allow update, delete: if false;
       }
       
       // Public write rules for starting the survey (funnel tracking)
       match /starts/{startId} {
         allow create: if
           request.resource.data.startedAt is timestamp &&
           request.resource.data.metadata.deviceType in ['Mobile', 'Tablet', 'Desktop'];
           
         // Read access only for authenticated admins, no client-side updates or deletions
         allow read: if request.auth != null;
         allow update, delete: if false;
       }
     }
   }
   ```
3. Click **Publish** to deploy the rules.

### 5. Setup Admin Credentials
1. In the left menu of the Firebase Console, click **Authentication**, then click **Get Started**.
2. Under **Sign-in method**, select **Email/Password**, enable it, and click **Save**.
3. Go to the **Users** tab, click **Add User**, and enter an email and password for the exhibition organizer (e.g., `admin@exhibition.com` and a strong password).
4. Use these credentials on your `admin.html` dashboard page to log in.

---

## Deployment

Since this is an extremely lightweight static application, you can host it for free in under 5 minutes:
- **Vercel / Netlify**: Simply link your GitHub repository. It will detect the static structure and host it instantly.
- **GitHub Pages**: Go to your repository settings ➔ Pages, select `main` branch, and save.

### Vercel + Railway Deployment Pattern

This project is designed to serve the static frontend from Vercel while the secured Firestore-backed API runs from Railway.

1. Deploy the frontend to Vercel. In Vercel, configure these environment variables:
   - `VITE_API_BASE` = `https://your-project.up.railway.app/api`
   - `VITE_WS_BASE` = `wss://your-project.up.railway.app`
   - `VITE_RAILWAY_BASE` = `https://your-project.up.railway.app`
   - `VITE_RAILWAY_WS_BASE` = `wss://your-project.up.railway.app`

2. Deploy the backend to Railway using `server.js` and ensure the Railway service has:
   - `FIREBASE_SERVICE_ACCOUNT` set to your service account JSON string
   - `FIREBASE_WEB_API_KEY` set to your Firebase Web API key
   - `PORT` left to Railway's default or set by Railway automatically

3. Confirm the backend health endpoint:
   - `https://your-project.up.railway.app/api/health`

4. Confirm the admin login route:
   - `https://your-project.up.railway.app/api/dashboard-auth`

> Important: Do not let the frontend attempt WebSocket connections directly to Vercel. The admin dashboard will only work when `VITE_WS_BASE`/`VITE_RAILWAY_WS_BASE` points at the Railway host.

*Once deployed, paste your live production URL into the Admin Dashboard's QR input to automatically render and print your physical exhibition banners!*
# Exhibition
# Exhibition
# Exhibition
