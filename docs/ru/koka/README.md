# Первая команда VS Code на Koka
## Первая команда без запуска редактора

1. Распакуй [Koka Starter](../../../outputs/release/Koka-Starter.zip) или используй корень проекта. Нужны Node.js 22 и Koka 3.2.9.
2. Выполни `node preview.mjs`. Ожидаемый ответ — `lesson.kk`. Установка пакетов npm для этого не нужна.
3. В [lesson.kk](../../../examples/editor-effect/lesson.kk) замени `file-name-or` на `first-line-or`. Сохрани файл. Запусти `node preview.mjs --line "Привет"`. Получишь `Привет`.

[Как работает пример](../../../examples/editor-effect/README.md) · [Рабочая область для VS Code](../../../koka-stella.code-workspace)

## Одно приложение для списков задач

Распакуй [Todo Studio](../../../outputs/release/Todo-Studio.zip). В папке `Todo-Studio` выполни

```sh
node package/command.mjs --command toggle --selection "[ ] Позвонить +work"
node package/command.mjs --check "[]Позвонить +work"
node package/command.mjs --test
```

Первая команда отмечает задачу выполненной. Вторая показывает, что исправить в записи. В `command.kk` найди `format-line` и посмотри, как она используется в `check-line`. [Как собрать расширение с одним импортом](../../../packages/vscode-sdk/README.md#одно-расширение-со-всеми-возможностями).

## Несколько команд с аргументами

Распакуй [Git Helper с SDK](../../../outputs/release/Git-Helper.zip). В папке `Git-Helper` выполни

```sh
node package/command.mjs --list
node package/command.mjs --command branch --arg fix --arg 42 --line "Исправить вход"
node package/command.mjs --test
```

Вторая команда предложит имя `fix/42-исправить-вход`. Ветка не создаётся. Найди функцию `branch` в `command.kk` и её параметры в `command.json`. [Как добавить команду](../../../packages/vscode-sdk/README.md#добавить-вторую-команду-и-аргументы).

## Изменить выделенный текст

Распакуй [Markdown Tools](../../../outputs/release/Markdown-Tools.zip). Из папки `Markdown-Tools` выполни

```sh
node package/command.mjs --command heading --arg 3 --selection "## Введение"
node package/command.mjs --test
```

Первая команда вернёт `### Введение`. В редакторе она заменяет текст каждого выделения. [Минимальный пример](../../../packages/vscode-sdk/README.md#редактировать-выделенный-текст) показывает, как написать свою команду с нуля.

## Как найти и переименовать символ

Распакуй [Todo Projects](../../../outputs/release/Todo-Projects.zip). В папке `Todo-Projects` выполни

```sh
sample='project +work
[ ] Чай +work'
node package/command.mjs --definition "$sample" --row 1
node package/command.mjs --references "$sample"
node package/command.mjs --rename "$sample" --to office
```

В терминале переименование только печатает изменённый текст. В `command.kk` найди функцию `symbol-role` и посмотри, как она различает объявление и ссылку. [Минимальный пример](../../../packages/vscode-sdk/README.md#переход-к-определению-поиск-использований-и-переименование).

## Как предложить слово и показать его значение

Распакуй [Todo Tags](../../../outputs/release/Todo-Tags.zip). В папке `Todo-Tags` выполни

```sh
node package/command.mjs --complete "[ ] Чай @w"
node package/command.mjs --hover "[ ] Чай @work"
```

Первая команда покажет варианты, вторая — описание. Найди вызов `suggest("work", "Рабочая задача.")` в `command.kk`. Измени описание там и в `cases.json`. Проверь результат командой `node package/command.mjs --test`. [Как добавить поддержку автодополнения](../../../packages/vscode-sdk/README.md#автодополнение-и-подсказки-при-наведении).

## Как показать ошибку и предложить исправление

Распакуй [Todo Doctor](../../../outputs/release/Todo-Doctor.zip). В папке `Todo-Doctor` выполни `node package/command.mjs --check "[x]Купить чай"`. В ответе будут границы флажка, сообщение о пропущенном пробеле и замена. Найди вызов `fix` в `command.kk`. Измени сообщение, обнови ожидаемый результат в `cases.json` и запусти `node package/command.mjs --test`. [Как подключить проверку](../../../packages/vscode-sdk/README.md#подсвечивать-ошибки-и-предлагать-исправления).

## Форматировать при сохранении

Распакуй [Todo Format](../../../outputs/release/Todo-Format.zip). В папке `Todo-Format` выполни `node package/command.mjs --document "[]Купить чай"`. Получишь `[ ] Купить чай`. В `command.kk` найди функцию `format-document`. Для проверки примеров из `cases.json` выполни `node package/command.mjs --test`. [Как подключить функцию к сохранению](../../../packages/vscode-sdk/README.md#форматировать-документ-при-сохранении).

## Прочитать содержимое файла

Следующий пример читает имя активного файла и первую строку. Логику ответа можно изменить в Koka и увидеть новый результат в VS Code.

1. Открой [document-report.kk](../../../examples/document-command/document-report.kk). Найди функцию, которая собирает текст отчёта.
2. Собери и запусти пример с архивом SDK из релиза. Команда запуска и версии инструментов перечислены в [инструкции примера](../../../examples/document-command/README.md).
3. В установленном примере открой текстовый файл и вызови **Pilot: Describe Active Document**.
4. Измени текст в `.kk`, пересобери пример и повтори команду. Новый ответ показывает, что обработка прошла через изменённый код Koka.

В [справочнике клиентского SDK](../../../packages/vscode-sdk/README.md) ищи работу со снимками документа, асинхронными операциями и регистрацией команд. Для серверной части начни с [примера hover по LSP](../../../examples/server-consumer/README.md).

Когда освоишь команду, попробуй [Terms](../../../examples/terms/README.md). Это небольшой второй язык с hover, F12 и сообщением об использовании необъявленного слова. Найди правила в [model.kk](../../../examples/terms/model.kk), измени текст сообщения и повтори запуск.

## Разобрать эффекты в редакторе

[Koka Learning](../../../apps/koka-learning/README.md) добавляет команду **Explain Type and Effects** к официальному расширению Koka. С ней можно сравнить обычную функцию, функцию с `console` и пользовательский эффект `ask` в одном упражнении. Ещё три задачи посвящены доставке, табло очков и диспетчеру дрона. [Пошаговое упражнение](../../../apps/koka-learning/README.md)
