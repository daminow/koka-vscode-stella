# Stella 0.4.0 RC и Koka Learning 0.2.0

- **Практикум Stella.** Пять задач от первой функции до проверки двух входов. Код, черновики и прогресс остаются в браузере. В Chrome, Firefox и WebKit проверены решения, неверный ответ, переходы по ошибкам, сохранение, скачивание, мобильная ширина и работа без сетевых запросов. [Chrome](outputs/release/playground-browser.json) · [Firefox](outputs/release/playground-firefox.json) · [WebKit](outputs/release/playground-webkit.json)
- **VS Code.** Парсер ограничивает размер входного документа. Быстрые исправления формируются для актуального снимка и проверяются на принадлежность открытому файлу. Матрица содержит семь профилей VS Code 1.110.1 и 1.150.0 на macOS arm64. [Протокол приёмки](outputs/release/acceptance.json)
- **Koka Learning.** Три упражнения на вычисление, вывод в консоль и пользовательский эффект. Проверены исходные заготовки, решения и установленные расширения в двух версиях VS Code на macOS arm64. [Задачи Koka](apps/koka-learning/README.md)
- **Курс.** [Путь студента](docs/ru/stella/README.md) и [план занятия](docs/ru/teachers/README.md) идут от браузера к VS Code. Справочники [клиентского](packages/vscode-sdk/README.md) и [серверного SDK](packages/stella-server-sdk/README.md) доступны по-русски.

## Открытые проверки

- Установочный прогон Windows x64 требуется для стабильного релиза. [Предыдущий запуск GitHub Actions](https://github.com/daminow/koka-vscode-stella/actions/runs/48983019157)
- Практикум исполняет учебное подмножество Stella. Диагностика общая с VS Code. Для программы с расширением `#predecessor` сочетание `if` и `Nat::pred` ещё может давать ложную ошибку типа в текущем анализаторе.
- Наблюдений за прохождением студентами пока нет. Нативный Safari отдельно не проверен.
