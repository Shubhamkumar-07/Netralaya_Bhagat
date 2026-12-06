# Bhagat Netralaya website remake

A responsive remake of the clinic's public site. It uses Python's standard library to generate the HTML and a Cloudflare Worker with R2 storage for the gallery.

## Run locally

To run the site with Netlify's local runtime, open a terminal in the
repository root and run:

```sh
npm install
npm run dev
```

The first run downloads the pinned Netlify CLI if needed. Saving local
`.env` restarts the preview so its admin credentials are reloaded. Open the local URL
printed in the terminal. Python 3 and Node.js are required. Local Netlify runs
use sandbox storage.

For the Cloudflare Worker version:

```sh
npm install
npm run build
npx wrangler@4 dev --config dist/server/wrangler.json --local --ip 127.0.0.1
```

Open the local URL printed by Wrangler. The production site uses Sites sign-in and its own R2 bucket. The local instance has separate storage.

## Deploy the full site to Netlify

Connect the Netlify project to this GitHub repository on branch `main`. Leave the
base directory at the repository root. The included `netlify.toml` runs
`python3 build.py`, publishes `dist/client`, and routes the homepage, gallery,
appointment requests, and admin panel through a Netlify Edge Function.
Deploy from Git so Netlify builds the function and installs its dependency.

In the Netlify project's environment variables, add these two secrets for the
production context and the Functions scope:

- `NETLIFY_OWNER_PASSWORD` — a randomly generated password, 32–128 characters
  using letters, digits, underscores, or hyphens. For example,
  `openssl rand -hex 32` generates a suitable password.
- `ADMIN_INITIAL_KEY` — the initial key for unlocking the admin panel. The
  bundled default is `admin123`; change it after the first sign-in. Use at
  least 8 characters. The admin panel stores subsequent key changes
  in Netlify Blobs.

Redeploy after setting the secrets. Open `/admin-controls`, sign in with the
owner password, then unlock it with the admin key. Netlify stores new
gallery changes and uploaded video in the project's `clinic` blob store.
Appointments use Cloud Firestore as described below. Preview deployments use a separate blob store. Existing
appointment records and uploads are in the original Sites R2 bucket and
require a separate transfer. Keep the original deployment accessible to
staff for historical records until any transfer is complete.

## Admin controls

Open `/admin-controls` while signed in as the site owner, then enter `admin123`. Use **Change admin key** to replace it and invalidate older sessions. Set `GALLERY_OWNER_EMAIL` and `ADMIN_INITIAL_KEY` as Sites runtime secrets for the initial configuration. The existing R2 bucket stores gallery changes, appointments, the rotated key hash and admin sessions. Redeploy after changing runtime variables on a hosted site.

The dashboard shows website appointment requests in the last seven days. A green notification lists the number of new requests at sign-in.

Use **Gallery photos** to upload or delete pictures. Visitors see the public Gallery. Uploads accept JPEG, PNG or WebP up to 8 MB.

Use **Appointments** to review requests and update them to Confirmed, Rejected, Completed or Cancelled. Download the CSV and import it in Google Sheets using **File → Import**. Select **Open PDF report**, then choose **Print report** or **Download PDF**.

## Patient and contact flows

The appointment form opens a review dialog before sending the request and gives the patient a reference. Patients can track their requests in **My appointments**. Status changes made in the admin panel appear there automatically while the page is open. Requests made through WhatsApp or email are outside the site’s appointment list.

## Add a surgery video

Unlock Admin Controls and open `/admin-controls/video`. Enter an optional title and either upload an MP4 up to 20 MB or paste a YouTube link that allows embedding. Choose **Publish video**. The 9:16 player appears to the right of the homepage headline at `/#surgery-video`. Use clinic-approved portrait footage.

Publishing a different video replaces the current one. To take it down, select **Remove video** and confirm. These actions are saved in the site's R2 storage.

## Configure a surgery video in source

A video set in source is the default until the owner changes it from the homepage.

- **MP4.** Save a browser-compatible MP4 as `public/assets/surgery.mp4` and leave `youtube_id` empty in `surgery-video.json`.
- **YouTube.** Set `youtube_id` in `surgery-video.json` to the 11-character video ID. In a watch URL, this is the value after `v=`. The video must allow embedding. The configured YouTube source takes precedence over a local MP4.

Set the displayed procedure title in `surgery-video.json`, run `python3 build.py`, and redeploy the Worker build in `dist`. [YouTube player documentation](https://developers.google.com/youtube/player_parameters)

The featured clinic photos and retained gallery images come from the original hospital site. The new layout, styling, markup and behavior are implemented in this project.

## Patient accounts and appointment storage

Login and sign-up open in separate dialogs. Firebase provides email/password and Google authentication. New customers provide name, age, gender, and an optional phone number. Website appointment requests require a signed-in patient and the five-digit CAPTCHA. Patients pay at their clinic visit.

1. In Firebase project `bhagat-netralya`, enable Email/Password and Google under
   Authentication. Add the hosted website hostname (and `localhost` for local
   testing) to Authorized domains.
2. Use the default Firestore database and apply `firestore.rules`. Set
   `FIREBASE_SERVICE_ACCOUNT` to a dedicated service-account JSON credential
   with the **Cloud Datastore User** IAM role. In Netlify, save it as a secret
   for **Production**, with the **Functions** scope if scoping is available.
   Redeploy after saving the variable. For local Firestore testing, use an
   ignored `.env` file. Local runs without the variable use sandbox storage
   for profiles and bookings. Netlify production requires Firestore for profile and appointment writes.
3. Optionally enable Firebase Analytics with `FIREBASE_ANALYTICS=true`.

Firestore creates the collections after their first writes:

- `customers/{uid}` stores the profile name, age, gender, account email,
  optional phone number, and creation and update timestamps. Existing area values are preserved. A profile from
  the previous `patients` collection is copied on the owner's next profile check.
- `appointments/{id}` stores the reference, customer UID and account email,
  patient name, age, gender and booking phone, preferred date and time (IST),
  optional concern, status, and creation and update timestamps. Staff status
  changes update the same document. Earlier bookings remain visible and are
  copied to Firestore when staff next update their status.

The homepage adds all saved website booking references to the 50,000 baseline.
Retries of the same booking reference count once.
