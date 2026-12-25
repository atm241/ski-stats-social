# TestFlight

`.github/workflows/testflight.yml` builds the iPhone app, with the watch app inside, on a GitHub Mac and uploads it to TestFlight
each time main changes `mobile/` or `src/lib/`. It can also be started by hand from the Actions tab.
Builds last 90 days in TestFlight.

If a run ends with "The job was not acquired by Runner", GitHub had no Mac free. Run it again.

## One-time setup

1. **App ID.** At developer.apple.com, Certificates, Identifiers & Profiles, Identifiers: register an
   App ID with the explicit bundle ID `app.gapr.mobile` and the HealthKit and Push Notifications capabilities.
2. **App record.** In App Store Connect, Apps, add a new iOS app with that bundle ID.
3. **API key.** In App Store Connect, Users and Access, Integrations: generate a **team** key with
   **Admin** access. Signing in the cloud doesn't work with a lesser role. It downloads once.
4. **GitHub.** In the repository's Settings, Environments: create `testflight`, limit its deployment
   branches to `main`, and add these environment secrets:
   - `ASC_KEY`: the whole contents of the `.p8` file
   - `ASC_KEY_ID` and `ASC_ISSUER_ID`: shown next to the key
   - `APPLE_TEAM_ID`: on developer.apple.com under Membership details
5. In Settings, Secrets and variables, Actions, Variables: add `TESTFLIGHT` with the value `on`.

The key can manage the whole Apple account, so never put it in a file in this repository or in a chat.
If it leaks, revoke it in App Store Connect.

## Inviting people outside your team

Apple reviews the first build an outside tester gets, and the reviewer can't open an emailed sign-in link.
Set `REVIEW_EMAIL` and `REVIEW_CODE` in the server's `.env` (see `.env.example`) and restart the site. In App Store
Connect, TestFlight, Test Information, tick sign-in required and give that address as the user name and the code as
the password. In the app, that address is asked for the code instead of getting an email. Remove both once the
review is over, and revoke the account's "App review" sign-in.

Once there's a public link, put it in `IPHONE_APP_URL` and the website shows it on invites, the welcome page and Support.

## Notifications

The server sends notifications straight to Apple, for free, with its own key: at developer.apple.com, Keys,
add one with **Apple Push Notifications service**, environment **Production**. It goes in the server's `.env`
(`APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`; see `.env.example`), not in GitHub. `/api/health` says
`"pushConfigured": true` when the server can read it. Builds run from Xcode don't get notifications.

## The watch app

It ships inside the iPhone app, so testers get both from one invite. After installing Gapr on the iPhone, they
open it in TestFlight and install it on the watch from the app's page there. To turn it on:

1. At developer.apple.com, Identifiers: register an App ID with the explicit bundle ID
   `app.gapr.mobile.watchkitapp` and the HealthKit capability. It needs no record of its own in App Store Connect.
2. In GitHub, Settings, Secrets and variables, Actions, Variables: add `WATCH_APP` with the value `on`.
3. Run the TestFlight workflow.

If that upload fails, delete the variable and iPhone uploads go on as before. Once people have the watch app, leave
it on: a build without it can take the app off their watches, along with days that haven't uploaded yet.
