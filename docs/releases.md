# Releases

The web client is released as a versioned archive of its production build. The Meadowboard server pins one release and embeds it in its binary, so a server release always serves the client it was built and tested with.

## Versions

Versions follow semantic versioning, independently of the server and the specs. Each release is tagged `vX.Y.Z` and published as a GitHub release; a version with a pre-release suffix, such as `v0.4.0-rc.1`, is published as a GitHub pre-release.

The version follows from the [Conventional Commits](https://www.conventionalcommits.org/) on `main` since the last `vX.Y.Z` tag (`scripts/release/next-version.sh`). Pull requests are squash-merged, so each commit is one pull request title:

| Commits since the last release                                          | Bump                         |
| ----------------------------------------------------------------------- | ---------------------------- |
| a breaking change (`feat!:`, `fix!:`, … or a `BREAKING CHANGE:` footer) | major, or minor before 1.0.0 |
| at least one `feat:`                                                    | minor                        |
| anything else (`fix:`, `docs:`, `chore:`, …)                            | patch                        |

## What a release holds

| Asset                                  | Contents                                                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meadowboard-web-vX.Y.Z.tar.gz`        | The contents of `apps/meadowboard/dist`: `index.html` at the root of the archive, hashed assets under `assets/`, the service worker and the web app manifest. |
| `meadowboard-web-vX.Y.Z.tar.gz.sha256` | The archive's SHA-256 checksum, in `sha256sum` format.                                                                                                        |

The archive is reproducible: entries are sorted, owned by `0:0` and dated with the release commit's time, so building the same commit again gives the same checksum. Consumers pin the checksum along with the version and refuse an archive that doesn't match.

## Cutting a release

Run the manual `Release` workflow on `main` (Actions → Release → Run workflow), or from the command line:

```sh
gh workflow run release.yml -R meadowboard/web                     # the computed version
gh workflow run release.yml -R meadowboard/web -f dry_run=true     # only show it
```

The workflow:

1. Works out the version and the notes, and refuses to go on when the tag exists, when it doesn't run on the tip of `main`, or when any workflow that ran for that commit on `main` hasn't passed. With `dry_run` it stops here; the version and the notes are in the run's summary.
2. Checks, tests and builds the commit and packs the archive.
3. Tags the commit and publishes the release with the archive and its checksum. Its notes are the ones GitHub generates: every pull request with its author and number, new contributors and a link to the full changelog.
