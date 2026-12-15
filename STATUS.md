# Stella 0.4.2 и клиентский SDK 0.2.0

В VS Code 1.150.0 на macOS установлены два отдельно собранных VSIX примера. После изменения строки в Koka команда вывела новый текст. Проверены отмена и устаревшие снимки после редактирования, переключения и повторного открытия файла. [Результаты по вариантам](verification/0.4.2/document-command.json)

Эффект редактора используется в [первом примере](examples/editor-effect/README.md), [Terms](examples/terms/README.md) и [Koka Learning](apps/koka-learning/README.md). [Как повторить проверки](tools/installed-checks.md).

## Предыдущая поставка — Stella 0.4.1 и Koka Learning 0.2.0

- **Библиотека.** SDK VS Code 0.1.0 собирает Stella и пример команды из одного архива. Исходная и изменённая версии команды проверены в установленных VSIX. Серверный SDK 0.2.0 проверен через stdio LSP с исходным и изменённым обработчиком на Koka. [Результаты приёмки](outputs/release/acceptance.json)
- **Анализатор Stella.** Условие с `Nat::pred` и `Nat::iszero` корректно сохраняет тип веток. Проверено, что неправильный аргумент, разные типы веток и отключённое расширение языка дают ошибки.
- **Практикум.** Шесть задач на числа, условия, типы и функции. Добавилась задача про движение робота к базе. В Chrome, Firefox и WebKit проверены решения, черновики, скачивание, мобильная ширина и работа без сети. [Chrome](outputs/release/playground-browser.json) · [Firefox](outputs/release/playground-firefox.json) · [WebKit](outputs/release/playground-webkit.json)
- **Koka Learning.** Три упражнения на обычные функции, консоль и собственные эффекты. Заготовки и решения выполнены компилятором Koka 3.2.9. Расширение проверено в VS Code 1.110.1 и 1.150.0 на macOS arm64. [Задачи Koka](apps/koka-learning/README.md)
- **Документация.** [Путь студента](docs/ru/stella/README.md), [план занятия](docs/ru/teachers/README.md), [примеры и справочники SDK](DELIVERY.md) доступны по-русски.

## Проверки платформ

Stella прошла семь установочных профилей на macOS arm64. В тестовом сценарии Windows исправлен поиск CLI в архивах VS Code с каталогом версии. Для подтверждения Windows нужны результаты установки VSIX. GitHub Actions блокировал запуск заданий из-за биллинга. [Запуск Windows](https://github.com/daminow/koka-vscode-stella/actions/runs/48990959952)
