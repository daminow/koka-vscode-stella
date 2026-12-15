# Проверка сборки

Команды выполняются из корня репозитория. Для полной сборки нужны Node.js 22, npm и компилятор Koka 3.2.9. Если компилятор установлен вне PATH, задай `KOKA_COMPILER` в окружении. Для редактирования и запуска первого примера достаточно [инструкции F5](../examples/editor-effect/README.md).

```sh
npm ci --ignore-scripts
npm ci --prefix apps/stella --ignore-scripts
node tools/pack-sdk.mjs
node apps/stella/scripts/build.cjs
node apps/stella/scripts/package.mjs
node tools/build-companion.mjs terms
node tools/build-companion.mjs learning
npm run build:example
npm run test:example
npm run package:example
node examples/editor-effect/negative-test.mjs
node tools/verify-bridge.mjs
node apps/koka-learning/test/practice.mjs
```

Контрольные суммы одобренных клиентских SDK находятся в `tools/sdk-pins.json`. Изменение состава SDK требует проверки нового архива и обновления пина. Для проверки внешнего потребителя укажи `KOKA_SDK_DIR`, ведущую к распакованному каталогу `package`.

Для проверки установленного VSIX передай путь к приложению VS Code на Mac или к распакованной папке редактора на Windows. Отчёт содержит SHA-256 конкретного VSIX.

```sh
node tools/test-installed.mjs "/Applications/Visual Studio Code.app" outputs/release/editor-effect-example-0.1.0.vsix editor
node tools/test-installed.mjs "/Applications/Visual Studio Code.app" outputs/release/koka-terms-0.2.0.vsix terms
node tools/test-installed.mjs "/Applications/Visual Studio Code.app" outputs/release/stella-koka-0.4.2.vsix stella
```

У Stella также есть профили `restricted`, `reference-definitions` и `old-server`. Первый открывает недоверенную папку, второй выбирает упакованный исторический обработчик определений, третий подставляет эталонный сервер в отдельную установку. Все проверки используют отдельный профиль редактора.

## Дополнительные проверки

```sh
node tools/verify-archive.mjs
node tools/verify-artifacts.mjs
node apps/stella/test/sdk-surface.mjs
node examples/server-consumer/check.mjs
node examples/document-command/check.mjs "/Applications/Visual Studio Code.app"
node apps/stella/test/run-lifecycle.mjs "/Applications/Visual Studio Code.app"
node apps/koka-learning/test/compiler-hover.mjs
node apps/stella/playground/test-browser.mjs outputs/release/stella-playground.html chromium
```

Проверку практикума можно повторить с `firefox` и `webkit`. Для уже установленного совместимого браузера укажи `PLAYGROUND_BROWSER`. Для установочной проверки Koka Learning нужны официальный VSIX `koka.language-koka` 3.2.3 (`KOKA_OFFICIAL_VSIX`) и полный путь к компилятору (`KOKA_COMPILER`).

`npm run build:delivery` выполняет сборку комплекта от упаковки SDK до проверки содержимого четырёх VSIX. Для повторной проверки обеих версий редактора используй `node tools/host-matrix.mjs LOWER_APP TARGET_APP REPORT_DIRECTORY`. Версии редактора зафиксированы в матрице. У каждого прогона отдельная папка профиля. При ошибке установочного прогона временный профиль сохраняется для диагностики.

`node verification/check-release.mjs MAC_REPORTS [WINDOWS_REPORTS]` сверяет установочные отчёты, архивы SDK и учебные примеры. Для результата macOS и Windows укажи обе папки. У браузерных отчётов в первой папке имена `playground-chromium.json`, `playground-firefox.json` и `playground-webkit.json`; остальные отчёты — `packaged-server.json`, `document-command.json`, `lifecycle.json` и файлы матрицы редакторов.
