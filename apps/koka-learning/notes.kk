module notes

import vscode/bridge
import vscode/editor
import vscode/guide

pub fun explain(effect-name : string) : string {
  match effect-name {
    "console" -> "Функция может взаимодействовать с консолью."
    "exn" -> "Функция может завершиться исключением."
    "div" -> "Для завершения функции нет гарантии."
    _ -> ""
  }
}

pub fun open-guide-command(host : editor-host, cancellation : signal,
                          resolve : (()) -> ioc (), reject : (host-error) -> ioc ()) : ioc ()
  run-vscode(host, cancellation, show-guide, resolve, reject)
