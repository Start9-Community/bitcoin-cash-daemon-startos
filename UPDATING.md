# Updating the upstream version

This package builds [BCHD](https://github.com/gcash/bchd/releases) from the release commit pinned in `upstream-project`.

1. Fetch the release tag in `upstream-project`, check out its commit, and stage the submodule pointer.
2. Review each patch in `patches/` against its retirement condition. The Dockerfile refuses to build if a remaining patch does not apply.
3. Compare the `go` line in `upstream-project/go.mod` with the `golang:` image in `Dockerfile` and the toolchain recommended in the upstream release notes.
4. Update the package version and release notes in `startos/versions/current.ts`.
