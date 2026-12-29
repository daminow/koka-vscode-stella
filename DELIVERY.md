# Установка и сборка Koka / Stella

## Koka / Stella 0.4.4

Готовые файлы лежат в `outputs/release`. Начни с [Koka Starter](outputs/release/Koka-Starter.zip), если хочешь написать свою команду. В [релизе 0.4.4](https://github.com/daminow/koka-vscode-stella/releases/tag/v0.4.4) доступны полный комплект `Koka-Stella-0.4.4.zip`, учебный архив `Stella-Classroom-0.4.4.zip` и отдельные файлы. Сверь скачанные файлы с `SHA256SUMS.txt`.

| Задача | Файл |
| --- | --- |
| Пользоваться всеми функциями для .todo.txt в одном расширении | `Todo-Studio.zip`, `todo-studio-0.1.1.vsix` |
| Найти и переименовать проекты в .todo.txt | `Todo-Projects.zip`, `todo-projects-0.1.0.vsix` |
| Дополнять метки и показывать подсказки в .todo.txt | `Todo-Tags.zip`, `todo-tags-0.1.0.vsix` |
| Подсвечивать ошибки и исправлять флажки в .todo.txt | `Todo-Doctor.zip`, `todo-doctor-0.1.0.vsix` |
| Форматировать списки .todo.txt при сохранении | `Todo-Format.zip`, `todo-format-0.1.0.vsix` |
| Редактировать выделения в Markdown | `Markdown-Tools.zip`, `markdown-tools-0.1.0.vsix` |
| Проверить первую строку сообщения Git | `Commit-Subject.zip`, `commit-subject-0.1.0.vsix` |
| Четыре команды Git Helper с аргументами | `Git-Helper.zip`, `git-helper-0.1.0.vsix` |
| Собрать своё расширение VS Code на Koka | `koka-vscode-sdk-0.10.1.tgz` |
| Запустить первую команду и увидеть имя открытого файла | `editor-effect-example-0.1.3.vsix` |
| Написать обработчики языкового сервера | `stella-server-sdk-0.2.2.tar.gz` |
| Поставить Stella в VS Code | `stella-koka-0.4.4.vsix` |
| Поставить подсказки для Koka | `koka-learning-0.2.2.vsix` |
| Попробовать пример второго языка | `koka-terms-0.2.2.vsix` |
| Решить задачи Stella в браузере | `stella-playground.html` |

## Начать за пять минут

1. Скачай `stella-playground.html` из релиза и открой его в браузере. Внутри шесть задач, подсказки, проверка типов и кнопка сохранения файла.
2. Для работы в VS Code установи `stella-koka-0.4.4.vsix` через **Extensions → … → Install from VSIX** и открой распакованную учебную папку. [Уроки Stella](docs/ru/stella/README.md)
3. Для задач на эффекты установи отдельно официальный Koka Language, компилятор Koka 3.2.9 и `koka-learning-0.2.2.vsix`. [Упражнения Koka](apps/koka-learning/README.md)

Преподаватель может раздать учебный ZIP целиком. Подсветка Stella работает в VS Code Desktop в ограниченном режиме. Семантические возможности требуют доверенной локальной папки. Протоколы и проверенные версии редакторов перечислены в [статусе поставки](STATUS.md).

## Сборка из исходников

Для примера открой [рабочую область](koka-stella.code-workspace) и нажми F5. Для полной сборки смотри [команды и установочные проверки](tools/installed-checks.md).

После `npm test` выполни `node tools/pack-release.mjs release-files` из корня проекта. Команда создаст новую папку с комплектами и контрольными суммами. Если папка уже существует, выбери другое имя.

## Проверка из терминала

С Node.js 22 или выше запусти упакованный проверяющий скрипт из корня проекта.

```sh
node outputs/release/stella-check-0.4.4.cjs docs/ru/stella/lessons/01-first.stella
```

Передай `--json` до путей для структурированного вывода. Каждый файл — отдельная программа. Коды завершения: `0` — проверка прошла, `1` — ошибка в программе, `2` — ошибка запуска или чтения.

## Примеры SDK

- [Клиентский SDK](packages/vscode-sdk/README.md) и [первая команда VS Code](examples/document-command/README.md). Поменяй форматирование в `document-report.kk`, затем пересобери VSIX и вызови команду повторно.
- [Серверный SDK](packages/stella-server-sdk/README.md) и [обработчик hover](examples/server-consumer/README.md). [Расширение Terms](examples/terms/README.md) показывает использование двух SDK для отдельного языка.

Актуальные проверки установленной версии перечислены в [инструкции](tools/installed-checks.md). [Матрица и ограничения](apps/stella/VERIFICATION.md)

## Совместимость с версией 0.1.3

В пользовательских настройках VS Code задай `stellaKoka.definitionEngine` значение `reference-0.1.3` и перезапусти сервер Stella. F12 использует оригинальный сервер в VSIX. Типы под курсором, диагностику и дерево по-прежнему даёт встроенный анализатор. [Архивный протокол Stella 0.4.1](outputs/release/acceptance.json)
