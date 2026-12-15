# Установка и сборка Koka / Stella

## Что скачать

В [релизе](https://github.com/daminow/koka-vscode-stella/releases/tag/v0.4.2-rc.1) выбери переносимый архив Koka / Stella. В его корне лежат инструкции и примеры, а в папке `outputs/release` находятся готовые файлы.

| Задача | Файл |
| --- | --- |
| Собрать своё расширение VS Code на Koka | `koka-vscode-sdk-0.2.0.tgz` |
| Запустить первую команду и увидеть имя открытого файла | `editor-effect-example-0.1.0.vsix` |
| Написать обработчики языкового сервера | `stella-server-sdk-0.2.0.tar.gz` |
| Поставить Stella в VS Code | `stella-koka-0.4.2.vsix` |
| Поставить подсказки для Koka | `koka-learning-0.2.1.vsix` |
| Попробовать пример второго языка | `koka-terms-0.2.0.vsix` |
| Решить задачи Stella в браузере | `stella-playground.html` |

## Начать за пять минут

1. Скачай `stella-playground.html` из релиза и открой его в браузере. Внутри шесть задач, подсказки, проверка типов и кнопка сохранения файла.
2. Для работы в VS Code установи `stella-koka-0.4.2.vsix` через **Extensions → … → Install from VSIX** и открой распакованную учебную папку. [Уроки Stella](docs/ru/stella/README.md)
3. Для задач на эффекты установи отдельно официальный Koka Language, компилятор Koka 3.2.9 и `koka-learning-0.2.1.vsix`. [Упражнения Koka](apps/koka-learning/README.md)

Преподаватель может раздать учебный ZIP целиком. Подсветка Stella работает в VS Code Desktop в ограниченном режиме. Семантические возможности требуют доверенной локальной папки. Протоколы и проверенные версии редакторов перечислены в [статусе поставки](STATUS.md).

## Сборка из исходников

Для примера открой [рабочую область](koka-stella.code-workspace) и нажми F5. Для полной сборки смотри [команды и установочные проверки](tools/installed-checks.md).

## Проверка из терминала

С Node.js 22 или выше запусти упакованный проверяющий скрипт из корня проекта.

```sh
node outputs/release/stella-check-0.4.2.cjs docs/ru/stella/lessons/01-first.stella
```

Передай `--json` до путей для структурированного вывода. Каждый файл — отдельная программа. Коды завершения: `0` — проверка прошла, `1` — ошибка в программе, `2` — ошибка запуска или чтения.

## Примеры SDK

- [Клиентский SDK](packages/vscode-sdk/README.md) и [первая команда VS Code](examples/document-command/README.md). Поменяй форматирование в `document-report.kk`, затем пересобери VSIX и вызови команду повторно.
- [Серверный SDK](packages/stella-server-sdk/README.md) и [обработчик hover](examples/server-consumer/README.md). [Расширение Terms](examples/terms/README.md) показывает использование двух SDK для отдельного языка.

Актуальные проверки установленной версии перечислены в [инструкции](tools/installed-checks.md). [Матрица и ограничения](apps/stella/VERIFICATION.md)

## Совместимость с версией 0.1.3

В пользовательских настройках VS Code задай `stellaKoka.definitionEngine` значение `reference-0.1.3` и перезапусти сервер Stella. F12 использует оригинальный сервер в VSIX. Типы под курсором, диагностику и дерево по-прежнему даёт встроенный анализатор. [Протокол приёмки](outputs/release/acceptance.json)
