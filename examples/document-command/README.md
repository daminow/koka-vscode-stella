# Команда VS Code на Koka

Команда **Pilot: Describe Active Document** читает имя и первую строку открытого файла через клиентский SDK. Koka получает результат асинхронно и форматирует отчёт. Без открытого редактора команда возвращает `NO_ACTIVE_DOCUMENT`. Смена редактора или правка файла до завершения делает результат устаревшим.

## Собрать и проверить

Понадобятся Koka 3.2.9, Node.js 22, npm, Python 3.12 или выше и настольный VS Code. Запусти из папки примера, подставив свои пути.

```sh
python3 -B run.py \
  --compiler /path/to/koka \
  --code '/Applications/Visual Studio Code.app/Contents/MacOS/Code' \
  --checkout /path/to/koka-vscode-stella \
  --sdk-archive /path/to/koka-vscode-sdk-0.1.0.tgz \
  --work-dir /path/to/writable-scratch \
  --evidence /path/to/new-result.json \
  --installed
```

Сценарий собирает исходный и изменённый вариант из одного архива SDK, устанавливает их в разные профили и сравнивает результат команды. `--artifact-dir /path/to/artifacts` сохраняет проверенные VSIX. Без `--code` запускаются только компилятор и Node.js, результат обозначается `node-passed-host-unchecked`. Без `--sdk-archive` сценарий один раз упаковывает клиентский SDK из исходников.

Для своей команды возьми [document-report.kk](document-report.kk), измени строку отчёта, повтори сборку и проверь вывод в редакторе.

Тест также проверяет отмену асинхронных запросов, сохранение исходной ошибки, смену редактора, повторное открытие, двойное завершение и откат регистрации.
