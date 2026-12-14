# SnipDock Privacy

SnipDock is local-first. Clipboard text, settings, exports, and backups stay on the device unless the user explicitly moves an exported file elsewhere, or configures a cloud backup destination.

Private and sensitive records are marked for redaction and protected workflows. Private records cannot leave the local export boundary.

Automatic capture and **Save item** both mark recognized high-risk secrets as private. History shows a fixed mask until you choose **Reveal**. Copy still returns the original text. The local database is unencrypted and holds the original value. Automatic capture still honors the ignored-app, pattern, and content-type settings.

Environment variables live in the same local database as the history. A variable marked secret is masked on screen and left out of the page until it is revealed; it is not encrypted at rest, so the database file holds it as readably as it holds clipboard history. Copying a variable from the Env page writes it to the clipboard without filing it into the history. Variables are included in encrypted backups and never in JSON, Markdown, CSV, or HTML exports, which carry history items only. See [environment variables](env-vars.md).

Cloud backup is off by default and does nothing until an S3 or R2 bucket and its credentials are entered in Settings. Once configured, SnipDock uploads database snapshots to that bucket on the schedule set there. Snapshots are sealed with the configured backup password on the device before any request is made, so the bucket receives ciphertext and the password never leaves the machine. Credentials are stored in the local settings database and are excluded from exports and from the backups themselves. See the [backup model](backup-restore.md).

Normal production launches contact GitHub Releases over HTTPS to check for and download signed SnipDock updates. Hidden sign-in launches do not check for updates. Update requests contain application version and platform metadata, never clipboard text, settings, exports, or backups.
