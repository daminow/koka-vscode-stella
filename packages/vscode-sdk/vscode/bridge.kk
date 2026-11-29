module vscode/bridge

import std/async
import std/async/internal

// These host types are opaque in Koka. Applications receive them at the JS boundary.
pub type signal
pub type host-error
pub type host-void

pub alias host-dispose = () -> ioc ()
pub alias host-operation<a> = (signal, (a) -> ioc (), (host-error) -> ioc ()) -> ioc host-dispose

pub type host-result<a>
  Succeeded(value : a)
  Failed(error : host-error)

pub extern make-host-error(message : string) : ioc host-error
  js inline "new Error(#1)"

pub fun await-host(operation : host-operation<a>, cancellation : signal) : <async,exn> host-result<a>
  val result = setup/await-error("VS Code host operation") fn(_, resume) {
    Ok(operation(cancellation, fn(value) { resume(Succeeded(value)) },
                               fn(error) { resume(Failed(error)) }))
  }
  result.untry

// The host decoder supplies undefined. Construct Koka's unit after the boundary.
pub fun await-void(operation : host-operation<host-void>, cancellation : signal) : <async,exn> host-result<()>
  match await-host(operation, cancellation)
    Succeeded(_) -> Succeeded(())
    Failed(error) -> Failed(error)

// Each activation, command, or delayed event invokes this with a fresh async handler.
pub fun finish(action : () -> <async,exn> host-result<a>,
               resolve : (a) -> ioc (), reject : (host-error) -> ioc ()) : ioc ()
  async fn() {
    with try fn(error) { async-ioc(fn() { reject(make-host-error(error.message)) }) }
    val result = action()
    async-ioc fn() {
      match result
        Succeeded(value) -> resolve(value)
        Failed(error) -> reject(error)
    }
  }
