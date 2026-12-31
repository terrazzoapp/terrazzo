## Reply to drwpow's review comment

The change is acceptable and has been implemented following the existing test structure.

**What was changed:**
- Tailwind plugin template paths now resolve relative to the project root (cwd) instead of relative to `outDir`, matching how other parser config paths are resolved
- Added `cwd` to `PluginHookContext` in `packages/parser/src/types.ts`
- Updated `packages/plugin-tailwind/src/index.ts` to use `contextCwd` for template resolution
- Added `cwd` parameter passing in `packages/parser/src/config.ts`

**Test structure compliance:**
All new and modified tests follow the existing repository patterns:
- `packages/plugin-tailwind/test/template-path.test.ts` - 4 tests using `describe`, `test`, `new URL()`, `execaNode`, and `toMatchFileSnapshot`, consistent with `packages/plugin-tailwind/test/cli.test.ts`
- `packages/parser/test/plugin-context.test.ts` - 1 test using `describe`, `it`, and vitest patterns, consistent with other parser tests like `packages/parser/test/config.test.ts`

**Tests included:**
1. Template resolution relative to project cwd when outDir differs
2. Missing template error reported relative to project cwd
3. Fallback to outDir when plugin context has no cwd (backward compatibility)
4. File URL cwd treated as its containing directory
5. PluginHookContext provides cwd to config() hooks

**How to review:**
- The changes maintain backward compatibility by falling back to `outDir` when no `cwd` is provided (for older parser versions)
- Template paths like `./templates/tailwind.template.css` are now resolved from the project root rather than from `outDir`
- See the test file `packages/plugin-tailwind/test/template-path.test.ts` for detailed test cases

This PR closes #718.

---

## Reply to changeset-bot[bot]

### 🦋 Changeset detected

This changeset was generated as part of PR #939 to fix issue #718. It includes patch-level version bumps for the packages affected by the template path resolution fix:

| Name                             | Type  |
| -------------------------------- | ----- |
| @terrazzo/parser                 | Patch |
| @terrazzo/plugin-tailwind        | Patch |

**What this changeset does:**
The changeset records that the plugin-tailwind template path resolution was changed to consistently resolve relative to the project root (`cwd`) instead of relative to `outDir`. This ensures consistent behavior regardless of where `outDir` is located. The resolution now uses `contextCwd ?? config.outDir` to resolve templates relative to the project root, with fallback to `outDir` for backward compatibility with older parser versions.

**Packages affected:**
- `@terrazzo/parser` - Updated `config.ts` to pass `cwd` to plugin `config()` hooks, and updated `types.ts` to add `cwd?: URL` to `PluginHookContext`
- `@terrazzo/plugin-tailwind` - Updated `src/index.ts` to use `contextCwd` for template resolution, and updated `src/lib.ts` to document that template paths are resolved relative to the project root

**How to review the changes:**
- The template path resolution now uses `contextCwd ?? config.outDir` to resolve templates relative to the project root, with fallback to `outDir` for backward compatibility with older parser versions
- All new tests in `packages/plugin-tailwind/test/template-path.test.ts` and `packages/parser/test/plugin-context.test.ts` follow the existing test structure patterns
- Tests can be run with `pnpm test --filter @terrazzo/plugin-tailwind` and `pnpm test --filter @terrazzo/parser`
- Lint can be checked with `pnpm run lint`

This changeset was generated as part of the fix for issue #718, which resolved the inconsistent template path resolution in the plugin-tailwind integration.