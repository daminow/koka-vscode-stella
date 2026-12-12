# Koka для VS Code и Stella

Переносимая поставка, установка и сборка из этого каталога описаны в [DELIVERY.md](DELIVERY.md).

Цель проекта — выпустить библиотеку для написания расширений VS Code на Koka и показать её в редакторе Stella. В командный вариант входит также прототип пакета для авторов языковых серверов.

Установите [Stella для VS Code](outputs/release/stella-koka-0.2.0.vsix) через **Extensions → … → Install from VSIX**. Откройте локальную папку с файлом [identity.stella](apps/stella/test/fixtures/identity.stella). Наведите курсор на параметр, перейдите к определению `identity` клавишей F12 или выберите выражение в **Stella syntax tree**. Команда **Find All References** показывает использования выбранного имени в открытом файле, включая несохранённые правки.

Поставка проверена на macOS arm64 в VS Code 1.110.1 и 1.150.0. Все пакеты для установки находятся в локальном каталоге `outputs/release`. Совместимость, результаты испытаний и сценарий показа приведены в [STATUS.md](STATUS.md).

Для разработки расширений доступны [архив SDK](outputs/release/koka-vscode-sdk-0.1.0.tgz), [публичный интерфейс](packages/vscode-sdk/README.md) и [пример команды](examples/document-command/README.md). Для авторов серверов есть [архив серверного SDK](outputs/release/stella-server-sdk-0.1.0.tar.gz) и [пример обработчика на Koka](examples/server-consumer/README.md). Версии инструментов и сверка установленного Koka с официальным архивом записаны в [паспорте сборки](outputs/release/toolchain.json).

## Исходники и сборка

Скачайте [переносимый архив](https://github.com/daminow/koka-vscode-stella/releases/tag/v0.2.0-rc.1) или клонируйте приватный репозиторий командой `gh repo clone daminow/koka-vscode-stella`. [Руководство поставки](DELIVERY.md) описывает установку пакета, сборку с Koka 3.2.9 и проверку обоих SDK. Готовый VSIX устанавливается без Koka и npm.

Для проверки со старым сервером задайте настройку `stellaKoka.definitionEngine` в значение `reference-0.1.3` и выполните **Stella: Restart Language Server**. Обычная установка использует поставляемый сервер для всех функций.

## Что находится в репозитории

| Материал | Назначение |
| --- | --- |
| [Итоговый план](outputs/koka-stella-implementation-plan-final.md) | Действующий объём, этапы, зависимости, приёмка и сценарий защиты. |
| [Инструкции проекта](AGENTS.md) и [состояние этапов](STATUS.md) | Точка входа для новой сессии и продолжение между компьютерами. |
| [Проектные скиллы](.agents/skills) | Исходники трёх скиллов, примеры Koka и проверки toolchain. Их можно читать прямо из клона. |
| [Исследование опубликованного Stella VSIX](work/stella-planning/stella-package-evidence.json) | Хеш исследованного пакета, manifest и фрагменты исходников. Рядом находится [лицензия Stella](work/stella-planning/Stella-LICENSE.txt). |
| [Исторический отчёт о проверках](outputs/koka-skills-validation.json) | Версии, выполненные пробы и ограничения проверки от 16 ноября. |
| [Предыдущие планы](outputs) и [рабочий архив](work) | История решений и предыдущие представления документов. Для реализации используется итоговый план. |
