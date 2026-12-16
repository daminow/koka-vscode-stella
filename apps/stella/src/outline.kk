module outline

import std/num/int32
import vscode/bridge
import vscode/session

pub type tree-response
pub type wire-identity

extern schema(identity: wire-identity) : int32
  js inline "(#1).schema"
extern uri(identity: wire-identity) : string
  js inline "(#1).uri"
extern version(identity: wire-identity) : int32
  js inline "(#1).version"
extern digest(identity: wire-identity) : string
  js inline "(#1).digest"
extern session-id(identity: wire-identity) : string
  js inline "(#1).session"

pub fun label(kind: string, name: string): string {
  if name == "" then kind else kind ++ " " ++ name
}

pub fun current(expected: wire-identity, response: wire-identity, expected-session: string): bool
  response.schema == 1.int32 && response.uri == expected.uri && response.version == expected.version &&
    response.digest == expected.digest && response.session-id == expected-session

pub fun valid-kind(kind: string): bool
  match kind.list
    Cons(first, rest) -> first.is-alpha && rest.all(fn(c) { c.is-alpha-num || c == '_' })
    Nil -> False

pub fun valid-span(start: int32, end: int32, parent-start: int32, parent-end: int32): bool
  parent-start <= start && start <= end && end <= parent-end

pub fun within-budget(nodes: int32, depth: int32): bool
  nodes <= 10000.int32 && depth <= 128.int32

pub fun recovery-delay(attempt: int32): int32
  retry-delay(attempt, [150.int32, 400.int32, 1000.int32].vector)

pub fun request-tree(operation: host-operation<tree-response>, cancellation: signal,
                     resolve: (tree-response) -> ioc (), reject: (host-error) -> ioc ()) : ioc ()
  finish(fn() {
    await-host(operation, cancellation)
  }, resolve, reject)

pub fun view-message(state: string): string
  match state
    "loading" -> "Loading the current syntax tree…"
    "partial" -> "This file has syntax errors. The tree shows the recovered syntax."
    "invalid" -> "The language server returned an invalid syntax tree."
    "modified" -> "The syntax tree is unavailable for the current text. Try refreshing."
    "failed" -> "The syntax tree could not be loaded. Try refreshing or restarting the language server."
    "unsupported" -> "Open a Stella file from the selected local workspace."
    "oversized" -> "The document exceeds the syntax tree size or encoding limits."
    "unavailable" -> "The Stella language server is unavailable."
    _ -> ""
