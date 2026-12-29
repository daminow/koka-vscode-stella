module vscode/editor

import std/async
import std/async/internal
import vscode/document
import vscode/bridge

pub effect vscode
  fun active-document() : maybe<document-snapshot>
  fun write-line(text : string) : ()
  ctl open-guide() : ()

// The extension host supplies this context once for each command invocation.
pub type editor-host
type js-document
type js-void

extern read-document(host : editor-host) : ioc js-document
  js inline "(#1).activeDocument()"
extern is-absent(value : js-document) : bool
  js inline "#1 === undefined"
extern to-snapshot(value : js-document) : document-snapshot
  js inline "#1"
extern write-output(host : editor-host, text : string) : ioc js-void
  js inline "(#1).writeLine(#2)"

extern guide-operation(host : editor-host) : ioc host-operation<host-void>
  js inline "(#1).guideOperation()"

pub fun run-vscode(host : editor-host, cancellation : signal, action : () -> vscode a,
                   resolve : (a) -> ioc (), reject : (host-error) -> ioc ()) : ioc ()
  finish(fn() {
    with handler<vscode>
      fun active-document()
        async-ioc fn() {
          val current = read-document(host)
          if is-absent(current) then Nothing else Just(to-snapshot(current))
        }
      fun write-line(text)
        async-ioc fn() {
          write-output(host, text)
          ()
        }
      ctl open-guide()
        val operation = async-ioc(fn() { guide-operation(host) })
        match await-void(operation, cancellation)
          Succeeded(_) -> resume(())
          Failed(error) -> Failed(error)
    Succeeded(action())
  }, resolve, reject)

// These helpers preserve empty strings. Only a missing editor uses the fallback.
pub fun file-name-or(fallback : string) : vscode string
  match active-document()
    Nothing -> fallback
    Just(doc) -> doc.name

pub fun first-line-or(fallback : string) : vscode string
  match active-document()
    Nothing -> fallback
    Just(doc) -> doc.first-line

// A label command returns its result and writes that same value once.
pub fun run-label(host : editor-host, cancellation : signal, action : () -> vscode string,
                  resolve : (string) -> ioc (), reject : (host-error) -> ioc ()) : ioc ()
  run-vscode(host, cancellation, fn() {
    val label = action()
    write-line(label)
    label
  }, resolve, reject)
