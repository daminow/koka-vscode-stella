# Todo Studio

Одно расширение для списков задач в файлах `*.todo.txt` режима Plain Text. Для начала открой вместе `projects.todo.txt` и `today.todo.txt` из архива исходников. Оба файла должны находиться в одной папке рабочей области. Если у тебя включены отдельные Todo Format, Todo Doctor, Todo Tags или Todo Projects, отключи их в этой папке, чтобы избежать повторных подсказок и обработчиков.

## Попробовать без редактора

Нужны Node.js 22 и Koka 3.2.9. Перейди в распакованную папку `Todo-Studio`, где лежат `command.kk` и `package`. Устанавливать зависимости через npm не нужно. Если взял пример из репозитория, распакуй в него `koka-vscode-sdk-0.10.1.tgz`.

```sh
node package/command.mjs --list
node package/command.mjs --command task --selection "Позвонить +work" --arg 1 --arg false
node package/command.mjs --command tag --selection "[ ] Позвонить +work #high" --arg phone
node package/command.mjs --check "[]Позвонить"
node package/command.mjs --complete "[ ] Позвонить @w"
node package/command.mjs --hover "[ ] Позвонить @phone"
node package/command.mjs --test
node package/command.mjs --pack
```

Команда `task` вернёт `[ ] Позвонить +work #high`. Команда `tag` добавит `@phone`. Последняя команда соберёт `todo-studio-0.1.1.vsix`. Установи через **Extensions → … → Install from VSIX**.

## Пройти весь сценарий

1. В `today.todo.txt` наведи курсор на ошибку в `[]Позвонить`. Выбери **Quick Fix**. Сохрани файл, чтобы привести остальные флажки к одному виду. Строка без описания требует ручного ввода.
2. Выдели целиком одну или несколько строк задач. В палитре введи `Todo:`. Измени статус или выбери метку из списка. Одна отмена возвращает все выделения. Команда преобразования обычных строк в задачи принимает приоритет от 1 до 3 или 0 без приоритета, затем признак выполнения.
3. После пробела набери `@` для контекста или `#` для приоритета. Наведи мышь на готовую метку. Если список скрыт, вызови **Trigger Suggest**.
4. На имени `work` в `+work` вызови **Go to Definition**, **Find All References** или **Rename Symbol**. Введи `office` без плюса. Проверь предложенные изменения. Метка `@work` и упоминание в заметке останутся прежними.

## Изменить правила

В `command.kk` начни с `toggle`. Общая функция `format-line` используется и при сохранении, и для быстрого исправления. Для новой метки добавь `suggest` в `suggestions` и такое же слово в `choices` команды `tag` в `command.json`. Обнови ожидания в `cases.json` и повтори `--test` и `--pack`.

Отдельные функции можно отключить в настройках `stella-koka.todo-studio` через `formatOnSave`, `diagnostics`, `assist` и `symbols`. Поиск символов работает в текущей папке рабочей области, без неё — в документе. Одно имя должно иметь одно объявление вида `project +work`. Терминал проверяет один переданный текст. Пределы SDK приведены в `package/README.md`.
