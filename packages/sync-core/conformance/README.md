# Sync conformance vectors

`vectors/` and `vector.schema.json` are copies of `specs/sync/conformance/` from meadowboard/server, at the revision in `SPECS_REF`. `src/conformance/conformance.test.ts` runs every vector against the engine and the optimistic effects. Don't edit the copies; if a vector looks wrong, report it against the specs.

To update them, copy the directory from the revision you want and write its commit to `SPECS_REF`:

```sh
REF=<commit or specs tag>
git -C ../server fetch origin "$REF"
git -C ../server archive FETCH_HEAD specs/sync/conformance | tar -x --strip-components=3 --exclude=README.md --exclude=access-revoked-purges.json -C conformance/
mv conformance/*.json conformance/vectors/ && mv conformance/vectors/vector.schema.json conformance/
git -C ../server rev-parse FETCH_HEAD > conformance/SPECS_REF
```

Once the specs are published as `specs-v*` releases, the vectors come from the pinned release instead.

`access-revoked-purges.json` is not copied yet: discarding queued mutations after `access.revoked` lands separately.
