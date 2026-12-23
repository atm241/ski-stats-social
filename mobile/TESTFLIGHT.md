# TestFlight

`.github/workflows/testflight.yml` builds the iPhone app on a GitHub Mac and uploads it to TestFlight
each time main changes `mobile/` or `src/lib/`. It can also be started by hand from the Actions tab.
Builds last 90 days in TestFlight.

If a run ends with "The job was not acquired by Runner", GitHub had no Mac free. Run it again.

## One-time setup

1. **App ID.** At developer.apple.com, Certificates, Identifiers & Profiles, Identifiers: register an
   App ID with the explicit bundle ID `app.gapr.mobile` and the HealthKit capability.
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
