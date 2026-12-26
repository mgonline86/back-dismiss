# Changelog

## [0.3.3](https://github.com/mgonline86/back-dismiss/compare/v0.3.2...v0.3.3) (2026-12-26)


### Bug Fixes

* don't undo navigations made just after an overlay closes ([24b60f8](https://github.com/mgonline86/back-dismiss/commit/24b60f83f8013bfd345e37fc040b638eed4b0630))
* don't undo navigations made just after an overlay closes ([cbddd10](https://github.com/mgonline86/back-dismiss/commit/cbddd10041bbb0b9d33231f40d8b410b55970f2d))

## [0.3.2](https://github.com/mgonline86/back-dismiss/compare/v0.3.1...v0.3.2) (2026-12-26)


### Bug Fixes

* make the package easier to find on npm ([6a019a7](https://github.com/mgonline86/back-dismiss/commit/6a019a7f2c312371d2fa8fc87db838b11d79a647))

## [0.3.1](https://github.com/mgonline86/back-dismiss/compare/v0.3.0...v0.3.1) (2026-12-25)


### Bug Fixes

* make back-button handling reliable and switch to npm trusted publishing ([d121473](https://github.com/mgonline86/back-dismiss/commit/d12147340ad50944be237a69a9b5504f3d699957))
* make history cleanup reliable and keep working after onClose errors ([c6e52d2](https://github.com/mgonline86/back-dismiss/commit/c6e52d222879679852ef2c822cf1d5a8d9a5d847))
* share one overlay stack between all package entry points ([6b499e7](https://github.com/mgonline86/back-dismiss/commit/6b499e736a754b05110b7217cbf56a23a946fb6a))
* use the History API on iPhone and iPad ([6d639d2](https://github.com/mgonline86/back-dismiss/commit/6d639d20477a05cbb6bf8a3b223d12f869b959a4))

## [0.3.0](https://github.com/mgonline86/back-dismiss/compare/v0.2.6...v0.3.0) (2026-10-19)


### Features

* add Vue 3 composable support (v0.2.0) ([fea1469](https://github.com/mgonline86/back-dismiss/commit/fea1469a11f359acf457bcff15c6c03b660e0429))
* initial release of back-dismiss v0.1.0 ([f5d29ea](https://github.com/mgonline86/back-dismiss/commit/f5d29eaac95141bfd27fba7d4794341ea15e6c21))
* **svelte:** add Svelte action for back-dismiss support ([517cc31](https://github.com/mgonline86/back-dismiss/commit/517cc31feb8c2c3853d26cc4d1a0e778f1f90309))


### Bug Fixes

* correct CDN build filename to match docs ([538962a](https://github.com/mgonline86/back-dismiss/commit/538962a718e81e6ae85567a51d07db675e43a304))
* trigger initial automated release ([156103a](https://github.com/mgonline86/back-dismiss/commit/156103a8c655ce7a5935fa3da891933ccb18f258))
* trigger release for v0.2.6 ([0844e41](https://github.com/mgonline86/back-dismiss/commit/0844e41912b0267985f8ae79e1f81487889038cc))
* trigger release please after permission fix ([92838fc](https://github.com/mgonline86/back-dismiss/commit/92838fced64acf23333b2a030263db78845370b9))

## [0.2.5](https://github.com/mgonline86/back-dismiss/compare/v0.2.4...v0.2.5) (2026-10-03)


### Bug Fixes

* trigger initial automated release ([156103a](https://github.com/mgonline86/back-dismiss/commit/156103a8c655ce7a5935fa3da891933ccb18f258))
* trigger release for v0.2.6 ([0844e41](https://github.com/mgonline86/back-dismiss/commit/0844e41912b0267985f8ae79e1f81487889038cc))
* trigger release please after permission fix ([92838fc](https://github.com/mgonline86/back-dismiss/commit/92838fced64acf23333b2a030263db78845370b9))

## [0.2.4](https://github.com/mgonline86/back-dismiss/compare/v0.2.3...v0.2.4) (2026-10-03)


### Bug Fixes

* trigger initial automated release ([156103a](https://github.com/mgonline86/back-dismiss/commit/156103a8c655ce7a5935fa3da891933ccb18f258))
* trigger release please after permission fix ([92838fc](https://github.com/mgonline86/back-dismiss/commit/92838fced64acf23333b2a030263db78845370b9))

## [0.2.4](https://github.com/mgonline86/back-dismiss/compare/v0.2.0...v0.2.4) (2026-10-03)

### Documentation
* **angular:** add standalone directive recipe to documentation for Angular support

## [0.2.0](https://github.com/mgonline86/back-dismiss/compare/v0.1.1...v0.2.0) (2026-10-03)

### Features
* **vue:** add Vue 3 `useBackDismiss` composable support

## [0.1.1](https://github.com/mgonline86/back-dismiss/compare/v0.1.0...v0.1.1) (2026-10-03)

### Bug Fixes
* **cdn:** correct CDN build filename output to exactly match documentation

## 0.1.0 (2026-10-03)

### Features
* **core:** initial release of back-dismiss interceptor using `CloseWatcher` and History API
* **react:** add `useBackDismiss` React hook
* **cdn:** add IIFE support for vanilla HTML integration
