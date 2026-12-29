module guide-command

import vscode/editor
import vscode/bridge

fun guide-command() : vscode ()
  open-guide()

pub fun run(host : editor-host, cancellation : signal,
            resolve : (()) -> ioc (), reject : (host-error) -> ioc ()) : ioc ()
  run-vscode(host, cancellation, guide-command, resolve, reject)
