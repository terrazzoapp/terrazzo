## Changes

_What does this PR change? Link to any related issue(s)._
Closes #718

This PR fixes issue #718: The plugin-tailwind template path resolves inconsistently. Template paths are now resolved relative to the project root (cwd) instead of relative to `outDir`, matching how other parser config paths are resolved. This ensures consistent behavior regardless of where `outDir` is located.

## How to Review

_How can a reviewer review your changes? What should be kept in mind for this review?_

- The template path resolution now uses `contextCwd ?? config.outDir` to resolve templates relative to the project root, with fallback to `outDir` for backward compatibility with older parser versions
- All new tests in `packages/plugin-tailwind/test/template-path.test.ts` and `packages/parser/test/plugin-context.test.ts` follow the existing test structure patterns used throughout the repository
- Tests can be run with `pnpm test --filter @terrazzo/plugin-tailwind` and `pnpm test --filter @terrazzo/parser`
- Lint can be checked with `pnpm run lint`
- A changeset has been added in `.changeset/fix-tailwind-template-cwd.md` affecting `@terrazzo/parser` and `@terrazzo/plugin-tailwind` (patch)

### Checklist

- [x] References the issue it will close on merging (Closes #718)
- [x] Tests added for the bugfix/feature (tests are always required!)
- [x] All existing tests passing
- [x] Lint passing
- [x] A changeset added (`patch` or `minor`, `major` changes may only be made by a maintainer)