module vscode/workbench

import std/num/int32
import vscode/bridge
import vscode/document

pub type workbench
pub type disposable
pub type output-channel
pub type status-item
pub type tree-view
pub type tree-item
pub type highlight
type optional-string
type optional-document

pub extern register-string-command(host : workbench, id : string,
                                  run : (vector<string>) -> ioc string) : ioc disposable
  js inline "(#1).stringCommand(#2, #3)"

extern read-setting(host : workbench, section : string, key : string) : ioc optional-string
  js inline "(#1).stringSetting(#2, #3)"
extern is-missing(value : optional-string) : bool
  js inline "(#1) === undefined"
extern as-string(value : optional-string) : string
  js inline "#1"

pub fun string-setting(host : workbench, section : string, key : string) : ioc maybe<string>
  val value = read-setting(host, section, key)
  if value.is-missing then Nothing else Just(value.as-string)

extern listen-document(host : workbench, select : (optional-document) -> ioc (),
                       on-error : (host-error) -> ioc ()) : ioc disposable
  js inline "(#1).activeDocument(#2, #3)"
extern is-inactive(value : optional-document) : bool
  js inline "(#1) === undefined"
extern as-document(value : optional-document) : document-snapshot
  js inline "#1"

pub fun on-active-document(host : workbench, listener : (maybe<document-snapshot>) -> ioc (),
                          on-error : (host-error) -> ioc ()) : ioc disposable
  listen-document(host, fn(value) {
    listener(if value.is-inactive then Nothing else Just(value.as-document))
  }, on-error)

pub extern create-output(host : workbench, title : string) : ioc output-channel
  js inline "(#1).output(#2)"
pub extern create-status(host : workbench) : ioc status-item
  js inline "(#1).status()"
pub extern create-tree(host : workbench, view-id : string, select : (string) -> ioc ()) : ioc tree-view
  js inline "(#1).tree(#2, #3)"
pub extern create-highlight(host : workbench) : ioc highlight
  js inline "(#1).highlight({opacity: '0.75'})"
pub extern tree-item(id : string, label : string, children : vector<tree-item>) : tree-item
  js inline "({ id: #1, label: #2, children: #3 })"

extern append(channel : output-channel, text : string) : ioc host-void
  js inline "(#1).appendLine(#2)"
extern show(status : status-item, text : string) : ioc host-void
  js inline "(#1).setText(#2)"
extern replace(view : tree-view, items : vector<tree-item>) : ioc host-void
  js inline "(#1).publish(#2)"
extern decorate(item : highlight, snapshot : document-snapshot, start : int32, end : int32) : ioc host-void
  js inline "(#1).set(#2, #3, #4)"
extern release<a>(resource : a) : ioc host-void
  js inline "(#1).dispose()"

pub fun append-line(channel : output-channel, text : string) : ioc ()
  append(channel, text)
  ()
pub fun show-status(status : status-item, text : string) : ioc ()
  show(status, text)
  ()
pub fun publish(view : tree-view, items : vector<tree-item>) : ioc ()
  replace(view, items)
  ()
pub fun set-highlight(item : highlight, snapshot : document-snapshot, start : int32, end : int32) : ioc ()
  decorate(item, snapshot, start, end)
  ()
pub fun disposable/dispose(command : disposable) : ioc ()
  release(command)
  ()
pub fun output-channel/dispose(channel : output-channel) : ioc ()
  release(channel)
  ()
pub fun status-item/dispose(status : status-item) : ioc ()
  release(status)
  ()
pub fun tree-view/dispose(view : tree-view) : ioc ()
  release(view)
  ()
pub fun highlight/dispose(item : highlight) : ioc ()
  release(item)
  ()
