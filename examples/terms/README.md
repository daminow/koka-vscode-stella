# Пример второго языка Terms

Установи Terms VSIX из релиза и открой `sample.terms` в доверенной локальной папке.

1. Наведи курсор на `planet` и посмотри подсказку.
2. Нажми F12 на `use planet`. Редактор перейдёт к `let planet`.
3. Добавь `let comet` перед использованием `comet`. Ошибка исчезнет после правки.

`let NAME` объявляет имя. `use NAME` ищет ближайшее предыдущее объявление. Имена состоят из латинских букв, цифр и подчёркиваний. Между командой и именем нужен один пробел. Предельный размер учебного файла — 200 строк.

Правила находятся в [model.kk](model.kk). Обмен со встроенным сервером идёт через [серверный SDK](../../packages/stella-server-sdk/README.md). Клиент использует архив [SDK для VS Code](../../packages/vscode-sdk/README.md).

Из корня репозитория запусти с Koka 3.2.9, Python 3.12 или выше и установленными зависимостями `apps/stella`:

```sh
python3 examples/terms/build.py \
  --client-sdk outputs/release/koka-vscode-sdk-0.1.0.tgz \
  --server-sdk outputs/release/stella-server-sdk-0.2.0.tar.gz \
  --out /path/to/empty/output
```
