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