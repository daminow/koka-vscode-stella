module session-api

import vscode/bridge
import vscode/session

pub fun exercise(manager : language-session, target : session-target, cancel : signal,
                 resolve : (string) -> ioc (), reject : (host-error) -> ioc ()) : ioc ()
  finish(fn() {
    match await-host(start-operation(manager, target), cancel)
      Failed(error) -> Failed(error)
      Succeeded(_) -> match await-void(stop-operation(manager), cancel)
        Failed(error) -> Failed(error)
        Succeeded(_) -> Succeeded("started-and-stopped")
  }, resolve, reject)
pub fun fail-later(operation : host-operation<host-void>, cancel : signal,
                   resolve : (string) -> ioc (), reject : (host-error) -> ioc ()) : ioc ()
  finish(fn() {
    match await-void(operation, cancel)
      Failed(error) -> Failed(error)
      Succeeded(_) -> throw("late Koka exception")
  }, resolve, reject)
