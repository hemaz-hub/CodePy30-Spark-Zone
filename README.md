# HemaZHub portal + free interest registration

## 1. Configure Firebase
1. Open https://console.firebase.google.com/ and create/select your Firebase project.
2. Add a Web app and copy its config into `firebase-config.js` (replace every placeholder).
3. In Authentication > Sign-in method, enable **Email/Password**.
4. In Firestore Database, create a database and publish the contents of `firestore.rules`.
5. Create your own admin Authentication user. In Firestore, create collection `admins` with a document ID equal to your admin email in lowercase (for example `you@example.com`). Add a field such as `role: owner`.

## 2. Publish the website
Upload the contents of this folder to a GitHub repository. Enable GitHub Pages from the repository's Settings > Pages. The public interest form is `interest.html`; the private admin dashboard is `admin.html`; the student learning portal is `index.html`.

After GitHub Pages is enabled, your form URL will look like:
`https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/interest.html`

Use the actual published URL to create a QR code. Print that QR code on the poster. Anyone scanning it opens the interest form on their phone. The QR code is a link, not a separate scanner app.

## 3. Check registrations
1. Open the published `admin.html` URL.
2. Sign in with your admin email/password.
3. Open **Interest Registrations**.
4. View the total count, branch/year breakdown and student details. Search records or export them as CSV.

Only an authenticated email listed in the Firestore `admins` collection can read the registration records. The public form can create a registration but cannot read, edit or delete records.

## 4. Important notes
- Interest registration is free. The Python course is paid; discuss the fee and enrollment personally. This form does not collect payment.
- The form validates email format and asks the student to type the email twice. This catches many typing mistakes, but it does **not** prove mailbox ownership. Do not describe the email as OTP-verified.
- `firebase-config.js` already holds the real Firebase Web App config for this project. Keep it that way when you upload files.
- Add your real admin account before testing the dashboard.
- For production, enable Firebase App Check and consider rate limiting / bot protection to reduce spam submissions.
- The student learning portal and mentor backend have separate setup requirements; this interest form is independent of paid-student account creation.

## CodePy 30 homepage update
- Student homepage now includes the welcome name from `allowed/{email}.name`, course progress display, live classroom, calendar, daily learning task cards, personal analytics shell, and the five illustrated CodePy Skill Labs.
- Admin > Live & Recordings lets the admin set each day's topic, Google Meet URL, 16:9 thumbnail, YouTube Private recording URL, publication time, notes URL, and recording publication status.
- A thumbnail can be uploaded in the admin page. The browser resizes/compresses it and stores the small image data with that day's Firestore `schedule/{day}` document. Keep the compressed thumbnail under the built-in size limit.
- The live class runs 6:30–8:30 PM India time. The student's Attend Live button opens only between 6:30 PM and 8:30 PM, and only when a Meet URL is published. It opens Google Meet in a new tab.
- Recording availability is calculated from the admin publication time for 72 hours. The portal then shows that the session is closed. The admin must still manually remove invited Google accounts in YouTube Studio; the portal cannot revoke YouTube permissions.
- The registration page explains why accurate name, mobile and email details are required.

## Testing before the course starts (preview mode)
1. In Admin > Paid Students, create a student and tick **Test account** (or press **Make test account** next to an existing student). This sets `tester: true` on that student's `allowed` record.
2. Sign in to `index.html` as that student, then open the same page with a pretend date and time (India time), for example:
   - `index.html?preview=2026-12-28T19:10` (Day 2, live button open)
   - `index.html?preview=2026-12-31T19:10` (holiday)
   - `index.html?preview=2027-01-31T19:10` (Day 30)
3. A banner shows that preview mode is on. Normal students ignore `?preview=` completely.
4. Test accounts save real marks and submissions under the day you preview. Before 27 December: press **Remove access** for the test student, delete that student's `progress/{uid}` document, and delete their documents in `submissions` and `doubts` (Firebase console), and clear any test Meet links / recording times from the schedule.
5. There is no Day 0 any more. The course is Days 1–30 starting 27 December 2026. Old `schedule/0` documents (if you made one) are ignored and can be deleted in the console.

## The code workspace (assignments and challenge)
- **Open Assignments** / **Open Challenge** on the Home page opens a full-screen workspace in the portal theme (dark and light). The problem is on the left (title, difficulty and topic tags, description, sample input and output, constraints, and the "Test Cases Passed: x/N" result). The code editor is on the right, with line numbers, Tab to indent and auto-indent after a colon. Press Esc, then Tab, to leave the editor with the keyboard. The console and the **Run Code** and **Submit** buttons are at the bottom.
- On a phone the workspace has two tabs, **Problem** and **Code**. Numbered buttons at the top switch between assignments 1 to 8, and each assignment keeps your draft while you switch.
- The first two test cases of an assignment are shown to students as the samples. The others stay hidden but still count for marks.
- Optional per-assignment details: `difficulty` (Easy/Medium/Hard), `topic` (comma-separated tags, max 5) and `constraints`. Set them in the admin builder or as CSV columns. The challenge has the same three optional fields.
- **python-check.html** is a one-click test page (not linked from the site). Open it once on your published website and press "Run the check". It downloads the Python engine and runs 7 checks. If all show a green tick, assignments will work for students.

## How assignments, quiz and challenge are marked
- **Quiz** (up to 15 questions, 1 mark each): the student's **first attempt is official**. Retakes show their own score but never change the official score.
- **Assignments** (up to 8 per day, 5 marks each): the student's Python is *really run* in their browser (Pyodide, free, no server) against your test cases. **Run** is a free practice run and is never marked. The student's **first Check & Submit is official**: marks = 5 × test cases passed ÷ total. Later checks are practice only. After a check the student sees pass/fail for each test and, for the first failed test, the input, expected output and what their code printed. Your optional `explanation` is shown after the first check.
- **Challenge** (10 marks): one locked attempt, marked by you in Admin > Challenge Grading. Students can use **Run** to practise before submitting.
- How output is compared: the text passed to `input()` is not part of the output; only `print()` output counts. Line endings, spaces at the end of a line and blank lines at the start/end are ignored; everything else must match exactly (so `5` and `5.0` differ). Each test has a 5 second limit; an endless loop fails that test.
- First load of the Python engine downloads about 10 MB from the jsDelivr CDN (then cached). Students need internet.
- Limits to know: marks are calculated in the student's browser and test cases are stored where a determined student could read them, so this suits a learning course, not a formal exam.

## Skill Labs (clickable practice labs)
- Each lab card on the student portal opens a practice page. Students pick a unit and answer multiple-choice questions with instant feedback and an explanation. Practice scores are not saved.
- All questions live in `skilllabs.js`. To add questions, copy an existing question block into the right lab and unit (u1 Intro to Python ... u9 OOP Concepts). A unit with no questions shows as "soon". No Firebase change is needed.
- Lab styles: Code Sprint = complete the code, Bug Hunter = find the bug, Code Detective = predict the output, Logic Lab = order the steps, Brain Gym = thinking puzzles.
- The file holds 900 questions: 20 per lab in each of the 9 units. The code-based answers were checked by actually running the Python code. Questions are shuffled each time a student starts a unit, and the file is loaded only when a lab is opened.

## Ask a Doubt (mentor inbox, free)
- Students open **Ask a Doubt**, type any question and send it. They see their own doubts and your replies there, and a "new" badge appears on the menu when you reply.
- Admin > **Student Doubts** lists students who asked something. Open a student to see each doubt with the day and exact time asked. Type a reply and press **Send reply**. Use **Unanswered only** to filter.
- Doubts are stored in the Firestore `doubts` collection (re-publish `firestore.rules` once: the doubts rule now also stops a student creating a doubt with a pre-filled reply). No Cloud Function, API key or paid plan is used. The old AI tutor (`functions/`, `askDoubt`) was removed. If you deployed it earlier, delete it from the Firebase console (Functions) so it stops running.
- There are no email or phone notifications; students see replies when they open the portal.

## Admin: import Quiz / Assignments / Challenge from CSV
Admin > Quiz · Tasks · Challenge > **Import from CSV**. Pick the type, press **Download template**, fill it in a spreadsheet, save as CSV, then **Check file** and **Import**. The whole file is validated first; if any row has a problem nothing is saved and the exact row numbers are listed. Quiz max 15 per day, assignments max 8 per day (each needs at least one test with an expected output), one challenge per day. A `day` column (1-30) lets one file fill many days. Assignments can also have optional `explanation`, `difficulty`, `topic` and `constraints` columns, and the challenge can have `difficulty`, `topic` and `constraints`. "Replace" overwrites a day's items, "Add" appends and skips repeats. Optional tests: `node tests/csvimport.test.js`.

## Admin: Student Analytics
- Admin > **Student Analytics** shows every student's official marks, with search, sorting, a day-by-day view and CSV export. Test accounts are hidden unless you tick **Include test accounts**.
- Students still see only their own numbers under **My Analytics**. `firestore.rules` already enforces this, so there is nothing to re-publish.
- Upload `analytics.js` along with `admin.html` and `index.html`; both pages need it.
- A student's progress is linked to their name and email when they next open the portal (or earlier, if they have a challenge submission or doubt).
