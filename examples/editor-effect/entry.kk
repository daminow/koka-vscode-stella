module entry

import lesson
import vscode/bridge
import vscode/editor

pub fun run(host : editor-host, cancellation : signal, resolve : (string) -> ioc (),
            reject : (host-error) -> ioc ()) : ioc ()
  run-label(host, cancellation, current-file-label, resolve, reject)
