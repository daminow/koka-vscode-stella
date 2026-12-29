# Koka / Stella

## Todo Studio — все возможности в одном расширении

[Исходники, SDK и два файла с задачами](outputs/release/Todo-Studio.zip) · [Установить из VSIX](outputs/release/todo-studio-0.1.1.vsix) · [Как написать своё расширение](packages/vscode-sdk/README.md#одно-расширение-со-всеми-возможностями)

В папке `Todo-Studio` запусти `node package/command.mjs --list` и `node package/command.mjs --test`. Для первого изменения открой [command.kk](examples/todo-studio/command.kk). В файле один импорт и общие правила для выделений, сохранения, диагностики, дополнения, наведения и навигации. [Как пройти весь сценарий](examples/todo-studio/README.md#пройти-весь-сценарий).

## Первая команда без запуска редактора

1. Распакуй [Koka Starter](outputs/release/Koka-Starter.zip) или используй корень проекта. Нужны Node.js 22 и Koka 3.2.9.
2. Выполни `node preview.mjs`. Ожидаемый ответ — `lesson.kk`. Установка пакетов npm для этого не нужна.
3. В [lesson.kk](examples/editor-effect/lesson.kk) замени `file-name-or` на `first-line-or`. Сохрани файл. Запусти `node preview.mjs --line "Привет"`. Получишь `Привет`.

[Как работает пример](examples/editor-effect/README.md) · [Рабочая область для VS Code](koka-stella.code-workspace)

## Перейти к определению, найти использования и переименовать проект

[Todo Projects с исходниками и SDK](outputs/release/Todo-Projects.zip) · [Установочный файл](outputs/release/todo-projects-0.1.0.vsix) · [Минимальный пример](packages/vscode-sdk/README.md#переход-к-определению-поиск-использований-и-переименование)

В папке рабочей области помести `project +work` в файл `projects.todo.txt` и `[ ] Отправить счёт +work` в `today.todo.txt`. Для обоих файлов выбери Plain Text. На имени `work` в задаче вызови **Go to Definition**, **Find All References** или **Rename Symbol**. Введи новое имя без знака `+`. [Как проверить в терминале](examples/todo-projects/README.md#try-it-in-a-terminal).

## Дополнять слова и показывать подсказки

[Todo Tags с исходниками и SDK](outputs/release/Todo-Tags.zip) · [Установочный файл](outputs/release/todo-tags-0.1.0.vsix) · [Минимальный пример](packages/vscode-sdk/README.md#автодополнение-и-подсказки-при-наведении)

Из папки `Todo-Tags` выполни `node package/command.mjs --complete "[ ] Позвонить @w"`. Получишь `work` и `waiting`. В файле `week.todo.txt` в режиме Plain Text набери `[ ] Позвонить @`, выбери `phone` и наведи мышь на `@phone`. После `#` можно выбрать приоритет.

## Подсвечивать ошибки при вводе

[Todo Doctor с исходниками и SDK](outputs/release/Todo-Doctor.zip) · [Установочный файл](outputs/release/todo-doctor-0.1.0.vsix) · [Минимальный пример](packages/vscode-sdk/README.md#подсвечивать-ошибки-и-предлагать-исправления)

В папке `Todo-Doctor` выполни `node package/command.mjs --check "[]Купить чай"`. Установленное расширение проверяет файлы вида `shopping.todo.txt` в режиме Plain Text без сохранения. Поставь курсор на `[]` и выбери **Quick Fix**. Результат — `[ ] Купить чай`. Чтобы отключить проверку, выключи `stella-koka.todo-doctor.diagnostics`.

## Форматировать при сохранении

[Todo Format с исходниками и SDK](outputs/release/Todo-Format.zip) · [Установочный файл](outputs/release/todo-format-0.1.0.vsix) · [Минимальный пример](packages/vscode-sdk/README.md#форматировать-документ-при-сохранении)

В папке `Todo-Format` запусти `node package/command.mjs --document "[X]   Купить чай"`. Результат — `[x] Купить чай`. Установленное расширение обрабатывает файлы вида `shopping.todo.txt` в режиме Plain Text при сохранении. Чтобы приостановить его, отключи `stella-koka.todo-format.formatOnSave`.

## Изменить выделенный текст

[Markdown Tools с исходниками и SDK](outputs/release/Markdown-Tools.zip) · [Установочный файл](outputs/release/markdown-tools-0.1.0.vsix) · [Пример функции](packages/vscode-sdk/README.md#редактировать-выделенный-текст)

В папке `Markdown-Tools` запусти `node package/command.mjs --command strong --selection Hello`. Получишь `**Hello**`. В редакторе команда заменит каждый выделенный фрагмент. Начни с функции `strong` в `command.kk`. После изменения запусти `node package/command.mjs --test` и `node package/command.mjs --pack`.

## Собрать своё расширение

В [SDK 0.10.1](outputs/release/koka-vscode-sdk-0.10.1.tgz) можно собрать несколько команд с аргументами из `command.kk` и `command.json`. [Пошаговая инструкция](packages/vscode-sdk/README.md) включает проверку и сборку VSIX без открытия VS Code. [Git Helper](examples/git-helper/README.md) показывает четыре команды для черновика коммита.

[Скачать Git Helper с SDK](outputs/release/Git-Helper.zip) · [Установочный файл](outputs/release/git-helper-0.1.0.vsix)

Из папки `Git-Helper` выполни `node package/command.mjs --list`. Чтобы получить `feat(api)!: Добавить поиск`, запусти

```sh
node package/command.mjs --command format --arg feat --arg api --arg true --line "Добавить поиск"
```

[Пример с исходниками и SDK](outputs/release/Commit-Subject.zip) проверяет первую строку сообщения коммита. Распакуй архив, перейди в папку `Commit-Subject` и запусти `node package/command.mjs --test`. Измени правила в `command.kk` и примеры в `cases.json`. Команда `node package/command.mjs --pack` соберёт расширение. [Установочный файл](outputs/release/commit-subject-0.1.0.vsix).

## Дальше

- [Я изучаю Stella](docs/ru/stella/README.md). Шесть задач в браузере, первая программа и короткие уроки в VS Code.
- [Я веду занятие](docs/ru/teachers/README.md). Подготовка класса и проверка первого урока.
- [Я пишу расширение на Koka](docs/ru/koka/README.md). Задачи на типы и эффекты, первая команда и примеры SDK.

[Предыдущая опубликованная сборка 0.4.2 RC1](https://github.com/daminow/koka-vscode-stella/releases/tag/v0.4.2-rc.1)

## Поставка и разработка

После `npm ci --ignore-scripts` запусти `npm test` для проверки готовых пакетов без окон VS Code. Для проверки с компиляцией примеров установи зависимости `apps/stella`, подготовь Koka 3.2.9 и запусти `npm run test:headless`. [Подробности и отдельные проверки в редакторе](tools/installed-checks.md).

[Установка и сборка](DELIVERY.md) · [Результаты проверок](STATUS.md) · [Клиентский SDK](packages/vscode-sdk/README.md) · [Серверный SDK](packages/stella-server-sdk/README.md)
