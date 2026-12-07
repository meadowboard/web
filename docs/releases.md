# Releases

The web client is released as a versioned archive of its production build. The Meadowboard server pins one release and embeds it in its binary, so a server release always serves the client it was built and tested with.

## Versions

| Tag           | Published as         |
| ------------- | -------------------- |
| `vX.Y.Z`      | a GitHub release     |
| `vX.Y.Z-rc.N` | a GitHub pre-release |

Versions follow semantic versioning, independently of the server and the specs.

## What a release holds

| Asset                                  | Contents                                                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meadowboard-web-vX.Y.Z.tar.gz`        | The contents of `apps/meadowboard/dist`: `index.html` at the root of the archive, hashed assets under `assets/`, the service worker and the web app manifest. |
| `meadowboard-web-vX.Y.Z.tar.gz.sha256` | The archive's SHA-256 checksum, in `sha256sum` format.                                                                                                        |

The archive is reproducible: entries are sorted, owned by `0:0` and dated with the release commit's time, so building the same commit again gives the same checksum. Consumers pin the checksum along with the version and refuse an archive that doesn't match.

## Cutting a release

Open a pull request that sets `VERSION` to the new version (without the `v` prefix, e.g. `0.2.0`). When it is merged into `main`, `.github/workflows/release.yml` checks, tests and builds that commit, creates the `v0.2.0` tag on it and publishes the release. A version that is already released is skipped.

Pushing a tag by hand publishes the same way:

```sh
git tag -s v0.2.0 -m "v0.2.0"
git push origin v0.2.0
```

Keep `VERSION` equal to the latest released version so the two routes agree.
