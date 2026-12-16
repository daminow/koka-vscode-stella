module document-report

import vscode/bridge
import vscode/document

pub fun describe(name: string, first-line: string): string {
  "Koka document " ++ name ++ ": " ++ first-line
}

pub fun describe-active(snapshot : document-snapshot, cancellation : signal,
                        prepare : host-operation<host-void>,
                        resolve : (string) -> ioc (), reject : (host-error) -> ioc ()) : ioc ()
  finish(fn() {
    match await-void(prepare, cancellation)
      Succeeded(_) -> Succeeded(describe(snapshot.name, snapshot.first-line))
      Failed(error) -> Failed(error)
  }, resolve, reject)
