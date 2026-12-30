# @terrazzo/token-types

## 2.11.1

### Patch Changes

- [#927](https://github.com/terrazzoapp/terrazzo/pull/927) [`2306ac3`](https://github.com/terrazzoapp/terrazzo/commit/2306ac33982abc97a51619665e217942143b2910) Thanks [@Sidnioulz](https://github.com/Sidnioulz)! - Fix the position of tokens when using a resolver. Lint and parser errors showed unrelated code or wrong line numbers, because `token.source` had positions in the merged tokens along with the filename of the resolver. It now has the file and positions where the value of the token was set. The new `token.source.pointer` is the JSON pointer to the token within that file, and `sources` includes all files of the resolver.

## 2.11.0

No changes in this release.

## 2.10.0

No changes in this release.

## 2.9.0

### Minor Changes

- [#867](https://github.com/terrazzoapp/terrazzo/pull/867) [`6e91ba8`](https://github.com/terrazzoapp/terrazzo/commit/6e91ba829dc39281c2a3616f362352e05507db00) Thanks [@mrginglymus](https://github.com/mrginglymus)! - Update shadow token types and css processing to allow lists of aliases

## 2.8.0

## 2.7.1

## 2.7.0

## 2.6.0

## 2.5.0

### Patch Changes

- [#791](https://github.com/terrazzoapp/terrazzo/pull/791) [`2a7bb89`](https://github.com/terrazzoapp/terrazzo/commit/2a7bb898033ffbf5d4d1c5a120aa60a78dfca7ed) Thanks [@mrginglymus](https://github.com/mrginglymus)! - Upgrade to tsgo/TypeScript 7

- [#782](https://github.com/terrazzoapp/terrazzo/pull/782) [`f694aa2`](https://github.com/terrazzoapp/terrazzo/commit/f694aa25ff2636e4d0c21c141d51b1756c47e767) Thanks [@mrginglymus](https://github.com/mrginglymus)! - Don't ship src files for @terrazzo/token-types

## 2.4.0

### Minor Changes

- [#778](https://github.com/terrazzoapp/terrazzo/pull/778) [`bdca3be`](https://github.com/terrazzoapp/terrazzo/commit/bdca3be143f7d7a1f06e4ca50e652c85f1d12a24) Thanks [@drwpow](https://github.com/drwpow)! - Feat: add orthogonality detection in resolver API (minus $extends)

### Patch Changes

- [#767](https://github.com/terrazzoapp/terrazzo/pull/767) [`84b1dba`](https://github.com/terrazzoapp/terrazzo/commit/84b1dbacc0fe1aa3331d90e61d308eb91f96f8d5) Thanks [@heddendorp](https://github.com/heddendorp)! - Add a dependency-free `@terrazzo/token-types` package and use it for generated JS plugin declarations so published token packages do not require consumers to install `@terrazzo/parser`.
