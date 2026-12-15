module lesson

import vscode/bridge
import vscode/editor
import vscode/document

pub fun current-file-label() : vscode string
  match active-document()
    Nothing -> "Нет открытого файла"
    Just(doc) -> doc.name

fun show-file-name() : vscode string
  val label = current-file-label()
  write-line(label)
  label

pub fun run(host : editor-host, cancellation : signal, resolve : (string) -> ioc (),
            reject : (host-error) -> ioc ()) : ioc ()
  run-vscode(host, cancellation, show-file-name, resolve, reject)
