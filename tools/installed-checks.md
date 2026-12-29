# Проверка сборки

**Без окон редактора** — запусти `npm test` из корня после `npm ci --ignore-scripts`. Эта команда проверяет SDK, архивы и сервер из VSIX.

Для полной проверки без запуска VS Code установи зависимости корня и `apps/stella`, укажи Koka 3.2.9 в PATH или `KOKA_COMPILER` и запусти `npm run test:headless`. Группы выполняются последовательно. Например, `npm run test:headless -- extensions` проверяет семь прежних примеров на текущем SDK и Todo Studio. Группа `core` проверяет готовые архивы и сервер, `learning` проверяет упражнения и подсказки компилятора, `sdk` компилирует примеры и проверяет обработку ошибок. Установочные проверки описаны отдельно ниже.

В репозитории `npm run test:starter` распаковывает архив во временную папку, меняет урок, проверяет ошибку компиляции и восстановление. Рабочие файлы пользователя не меняются. Нужен Koka 3.2.9. Проверка не открывает окна.

`npm run test:multi` проверяет четыре команды Git Helper через CLI и установленный во временную папку VSIX с имитацией API редактора. Нужен Koka 3.2.9.

`npm run test:selection` компилирует Markdown Tools из архива SDK, сверяет ZIP и VSIX и проверяет правки на модели текстового редактора в Node.js. Нужен Koka 3.2.9.

`npm run test:save` собирает Todo Format, проверяет повторные сохранения, смену версии документа, фильтры и обработку ошибок через имитацию API редактора. Нужен Koka 3.2.9.

`npm run test:diagnostics` собирает Todo Doctor, сверяет сообщения, диапазоны и замены, проверяет устаревшие исправления и очистку подписок через имитацию API редактора. Нужен Koka 3.2.9.

`npm run test:assist` собирает Todo Tags, проверяет список дополнений, диапазоны замены и наведения, отмену и очистку подписок через имитацию API редактора. Нужен Koka 3.2.9.

`npm run test:symbols` собирает Todo Projects. Проверяет переход, ссылки и предложения правок на временных файлах с имитацией API VS Code в Node.js. Нужен Koka 3.2.9.

`npm run test:suite` собирает Todo Studio и проверяет все функции на одних и тех же несохранённых документах с имитацией API VS Code в Node.js. Нужен Koka 3.2.9.

Для проверки старых примеров с текущим SDK запусти `node tools/test-command.mjs --current`, `node tools/test-multi.mjs --current`, `node tools/test-selection.mjs --current`, `node tools/test-save.mjs --current`, `node tools/test-diagnostics.mjs --current`, `node tools/test-assist.mjs --current` и `node tools/test-symbols.mjs --current`. Эти команды собирают временные VSIX и проверяют их поведение. Без флага используются исходные версии SDK и сверяются байты архивов.

**С окнами редактора** — `test-installed.mjs`, `host-matrix.mjs`, `run-lifecycle.mjs` и проверка команды с путём к редактору запускают реальные окна VS Code. Матрица последовательно открывает 13 тестовых профилей. Для повседневной проверки они не нужны.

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
node tools/test-installed.mjs "/Applications/Visual Studio Code.app" outputs/release/editor-effect-example-0.1.3.vsix editor
node tools/test-installed.mjs "/Applications/Visual Studio Code.app" outputs/release/koka-terms-0.2.2.vsix terms
node tools/test-installed.mjs "/Applications/Visual Studio Code.app" outputs/release/stella-koka-0.4.4.vsix stella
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

`npm run build:delivery` выполняет сборку комплекта от упаковки SDK до проверки содержимого готовых VSIX. Для повторной проверки обеих версий редактора используй `node tools/host-matrix.mjs LOWER_APP TARGET_APP REPORT_DIRECTORY`. Версии редактора зафиксированы в матрице. У каждого прогона отдельная папка профиля. При ошибке установочного прогона временный профиль сохраняется для диагностики.

`node verification/check-release.mjs MAC_REPORTS [WINDOWS_REPORTS]` сверяет установочные отчёты, архивы SDK и учебные примеры. Для результата macOS и Windows укажи обе папки. У браузерных отчётов в первой папке имена `playground-chromium.json`, `playground-firefox.json` и `playground-webkit.json`; остальные отчёты — `packaged-server.json`, `document-command.json`, `lifecycle.json` и файлы матрицы редакторов.
